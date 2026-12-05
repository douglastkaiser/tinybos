import { record } from '../../../packages/contracts/aircraft';
import { isTransitVehicle, TRANSIT_EXPIRES_MS, TRANSIT_MAX_VEHICLES, TRANSIT_POLL_MS, type TransitSnapshot, type TransitVehicle } from '../../../packages/contracts/transit';
import { jsonTransport, ProviderError } from './provider';

const URL = 'https://api-v3.mbta.com/vehicles?filter%5Broute%5D=741&fields%5Bvehicle%5D=latitude,longitude,bearing,updated_at,route';

export function normalizeSl1(payload: unknown, now: number): TransitVehicle[] {
  if (!record(payload) || !Array.isArray(payload.data) || payload.data.length > 256) throw new ProviderError();
  const latest = new Map<string, TransitVehicle>();
  for (const row of payload.data) {
    if (!record(row) || row.type !== 'vehicle' || !record(row.attributes) || !record(row.relationships)
      || !record(row.relationships.route) || !record(row.relationships.route.data)
      || row.relationships.route.data.id !== '741') continue;
    const { longitude, latitude, bearing, updated_at } = row.attributes;
    const observedAtMs = typeof updated_at === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(updated_at) ? Date.parse(updated_at) : NaN;
    const vehicle = { id: row.id, route: '741', longitude, latitude, bearing: bearing ?? null, observedAtMs };
    if (!isTransitVehicle(vehicle) || observedAtMs > now + TRANSIT_POLL_MS || now - observedAtMs >= TRANSIT_EXPIRES_MS) continue;
    // Show only the terminal-side loop, east of the tunnel approach.
    if (vehicle.longitude < -71.0235 || vehicle.longitude > -71.009
      || vehicle.latitude < 42.356 || vehicle.latitude > 42.375) continue;
    if ((latest.get(vehicle.id)?.observedAtMs ?? 0) < observedAtMs) latest.set(vehicle.id, vehicle);
  }
  return [...latest.values()].slice(0, TRANSIT_MAX_VEHICLES);
}

export function transitSnapshot(source: TransitSnapshot['source'], vehicles: TransitVehicle[],
  prior: TransitSnapshot | null, receivedAtMs: number): TransitSnapshot {
  const previous = new Map(prior?.vehicles.map(vehicle => [vehicle.id, vehicle]));
  return { source, receivedAtMs, vehicles: vehicles.map(vehicle => {
    const before = previous.get(vehicle.id);
    // A regressed fix must not move a model, and a missing fix removes it.
    return !before || before.observedAtMs < vehicle.observedAtMs ? vehicle : before;
  }) };
}

export function mbtaSl1Transport(key: string | undefined, fetcher = fetch) {
  return jsonTransport(URL, key ? { 'x-api-key': key } : {}, fetcher);
}

export class TransitCache {
  private value: TransitSnapshot | null = null;
  private running = false;
  private halted = false;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: AbortController;
  private retryAt = 0;
  private failures = 0;

  constructor(private readonly source: TransitSnapshot['source'],
    private readonly read: (signal: AbortSignal, now: number) => Promise<TransitVehicle[]>,
    private readonly now = Date.now) {}

  start() {
    if (this.running || this.halted) return;
    this.running = true;
    const tick = async () => {
      await this.poll();
      if (this.running && !this.halted) this.timer = setTimeout(tick, Math.min(86_400_000, Math.max(50, this.retryAt - this.now())));
    };
    void tick();
  }

  async poll() {
    if (this.pending || this.halted || this.now() < this.retryAt) return;
    const controller = new AbortController();
    this.pending = controller;
    const deadline = setTimeout(() => controller.abort(), 8000);
    let delay = TRANSIT_POLL_MS;
    try {
      const vehicles = await this.read(controller.signal, this.now());
      controller.signal.throwIfAborted();
      this.value = transitSnapshot(this.source, vehicles, this.value, this.now());
    } catch (error) {
      if (!controller.signal.aborted || this.running) this.failures++;
      if (error instanceof ProviderError) {
        if (error.status === 401 || error.status === 403) {
          this.halted = true;
          this.value = null;
        }
        delay = Math.max(delay, error.retryAfterMs);
      }
    } finally {
      this.retryAt = this.now() + delay;
      this.pending = undefined;
      clearTimeout(deadline);
    }
  }

  snapshot() {
    const now = this.now();
    if (!this.value || now - this.value.receivedAtMs >= TRANSIT_EXPIRES_MS) return null;
    return { ...this.value, vehicles: this.value.vehicles.filter(vehicle => now - vehicle.observedAtMs < TRANSIT_EXPIRES_MS) };
  }

  health() {
    return { source: this.source, lastSuccessAtMs: this.value?.receivedAtMs ?? null, failures: this.failures, halted: this.halted };
  }

  stop() {
    this.running = false;
    this.pending?.abort();
    clearTimeout(this.timer);
  }
}

export function transitRuntime(env: NodeJS.ProcessEnv) {
  const mode = env.TRANSIT_PROVIDER ?? 'off';
  if (mode === 'off') return;
  if (mode === 'fixture' && !env.FLY_APP_NAME) return new TransitCache('fixture', async (_, observedAtMs) => [
    { id: 'demo-sl1', route: '741', longitude: -71.01874, latitude: 42.36694, bearing: 76, observedAtMs },
    { id: 'demo-blue', route: 'Blue', longitude: -71.03104, latitude: 42.37423, bearing: 52, observedAtMs },
  ]);
  if (mode !== 'mbta') throw new Error('Invalid TRANSIT_PROVIDER');
  if (!env.MBTA_APPROVAL_REF?.trim() || (env.TINYBOS_ORIGIN_TOKEN?.length ?? 0) < 32) {
    throw new Error('MBTA delivery requires recorded license acceptance and a strong origin token');
  }
  const key = env.MBTA_API_KEY?.trim();
  const request = mbtaSl1Transport(key);
  return new TransitCache('mbta', async (signal, now) => normalizeSl1(await request(signal), now));
}
