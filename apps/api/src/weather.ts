import { numberIn, record } from '../../../packages/contracts/aircraft';
import { CLOUD_CODES, isMetar, WEATHER_EXPIRES_MS, type MetarObservation } from '../../../packages/contracts/weather';
import { jsonTransport, ProviderError } from './provider';

const METAR_URL = 'https://aviationweather.gov/api/data/metar?ids=KBOS&format=json';
const POLL_MS = 5 * 60_000;

function precipitation(value: unknown): MetarObservation['precipitation'] {
  if (typeof value !== 'string') return null;
  let rain = false, snow = false, ice = false;
  for (const token of value.split(/\s+/)) {
    const match = /^[+-]?(?!VC)(?:MI|PR|BC|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP)+)$/.exec(token);
    if (!match) continue;
    rain ||= /RA|DZ/.test(match[1]);
    snow ||= /SN|SG/.test(match[1]);
    ice ||= /IC|PL|GR|GS/.test(match[1]);
  }
  if (Number(rain) + Number(snow) + Number(ice) > 1) return 'mixed';
  return rain ? 'rain' : snow ? 'snow' : ice ? 'ice' : null;
}

export function normalizeMetar(payload: unknown, now: number): MetarObservation | null {
  if (!Array.isArray(payload) || payload.length > 100) throw new ProviderError();
  let latest: MetarObservation | null = null;
  for (const row of payload) {
    if (!record(row) || row.icaoId !== 'KBOS' || !numberIn(row.obsTime, 1, (now + 120_000) / 1000)
      || !Number.isSafeInteger(row.obsTime)) continue;
    const covers = Array.isArray(row.clouds) ? row.clouds.filter(record).map(layer => layer.cover) : [];
    const cloud = [...CLOUD_CODES].reverse().find(code => covers.includes(code) || row.cover === code) ?? null;
    const observation = {
      station: 'KBOS' as const,
      observedAtMs: row.obsTime * 1000,
      cloud,
      visibilitySm: row.visib === '10+' ? 10 : numberIn(row.visib, 0, 100) ? row.visib : null,
      visibilityAtLeast: row.visib === '10+',
      windFromDeg: row.wdir === 'VRB' || numberIn(row.wdir, 0, 360) ? row.wdir : null,
      windKt: numberIn(row.wspd, 0, 300) ? row.wspd : null,
      gustKt: numberIn(row.wgst, 0, 300) ? row.wgst : null,
      precipitation: precipitation(row.wxString),
    };
    if (isMetar(observation) && (!latest || latest.observedAtMs < observation.observedAtMs)) latest = observation;
  }
  return latest;
}

export class WeatherCache {
  private observation: MetarObservation | null = null;
  private pending?: AbortController;
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private nextAt = 0;
  private lastSuccessAtMs: number | null = null;
  private failures = 0;

  constructor(private readonly read: (signal: AbortSignal) => Promise<unknown>, private readonly now = Date.now) {}

  start() {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      await this.poll();
      if (this.running) this.timer = setTimeout(tick, Math.min(86_400_000, Math.max(100, this.nextAt - this.now())));
    };
    void tick();
  }

  async poll() {
    if (this.pending || this.now() < this.nextAt) return;
    const controller = new AbortController();
    this.pending = controller;
    const deadline = setTimeout(() => controller.abort(), 8000);
    let delay = POLL_MS;
    try {
      const raw = await this.read(controller.signal);
      controller.signal.throwIfAborted();
      const next = normalizeMetar(raw, this.now());
      if (next && (!this.observation || next.observedAtMs >= this.observation.observedAtMs)) this.observation = next;
      this.lastSuccessAtMs = this.now();
    } catch (error) {
      this.failures++;
      if (error instanceof ProviderError) delay = Math.max(delay, error.retryAfterMs);
    } finally {
      this.nextAt = this.now() + delay;
      clearTimeout(deadline);
      this.pending = undefined;
    }
  }

  snapshot() {
    return this.observation && this.now() - this.observation.observedAtMs < WEATHER_EXPIRES_MS ? this.observation : null;
  }

  health() {
    return { observedAtMs: this.snapshot()?.observedAtMs ?? null, lastSuccessAtMs: this.lastSuccessAtMs, failures: this.failures };
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    this.pending?.abort();
  }
}

export function noaaMetarTransport(request = fetch) {
  return jsonTransport(METAR_URL, { 'user-agent': 'TinyBOS weather (https://tinybos.com)' }, async (url, init) => {
    // Workerd only supports follow or manual. jsonTransport rejects the returned 3xx.
    const response = await request(url, { ...init, redirect: 'manual' });
    return response.status === 204 ? new Response('[]') : response;
  });
}

export function noaaWeather(request = fetch) {
  return new WeatherCache(noaaMetarTransport(request));
}
