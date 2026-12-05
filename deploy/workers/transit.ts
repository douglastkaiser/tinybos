import { bearerAccess } from './access';
import { approvalExpiry, boundedInteger, FeedLedger, wakeAt, type FeedStorage } from './ledger';
import { mbtaSl1Transport, normalizeSl1, transitSnapshot } from '../../apps/api/src/transit';
import { ProviderError } from '../../apps/api/src/provider';
import { isTransitSnapshot, TRANSIT_EXPIRES_MS, TRANSIT_POLL_MS, type TransitSnapshot } from '../../packages/contracts/transit';

const PATH = '/operator/transit';
const LEASE_MS = 90_000;
const headers = { 'cache-control': 'no-store' };

interface Env {
  TRANSIT: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  TRANSIT_PROVIDER?: string;
  MBTA_APPROVAL_REF?: string;
  MBTA_APPROVAL_EXPIRES?: string;
  MBTA_API_KEY?: string;
  TRANSIT_ATTEMPTS_PER_DAY?: string;
  TINYBOS_ORIGIN_TOKEN?: string;
}

function policy(env: Env, now: number) {
  const expires = approvalExpiry(env.MBTA_APPROVAL_REF, env.MBTA_APPROVAL_EXPIRES, now);
  const limit = boundedInteger(env.TRANSIT_ATTEMPTS_PER_DAY, 1, 2880);
  const token = env.TINYBOS_ORIGIN_TOKEN;
  return env.TRANSIT_PROVIDER === 'mbta' && expires && limit && token && token.length >= 32 && token.length <= 128
    ? { expires, limit } : null;
}

interface TransitState {
  lease: number;
  denied_until: number;
  snapshot: string | null;
}

export class Sl1Transit {
  private readonly ledger: FeedLedger;

  constructor(private readonly ctx: { storage: FeedStorage }, private readonly env: Env) {
    const { storage } = ctx;
    this.ledger = new FeedLedger(storage);
    storage.sql.exec(`CREATE TABLE IF NOT EXISTS transit (
      id INTEGER PRIMARY KEY CHECK (id=1), lease INTEGER NOT NULL, denied_until INTEGER NOT NULL, snapshot TEXT
    )`);
    storage.sql.exec('INSERT OR IGNORE INTO transit VALUES (1, 0, 0, NULL)');
  }

  private read() {
    return this.ctx.storage.sql.exec<TransitState>('SELECT lease, denied_until, snapshot FROM transit WHERE id=1').one();
  }

  private snapshot(body: string | null, now: number) {
    if (!body) return null;
    const snapshot: unknown = JSON.parse(body);
    if (!isTransitSnapshot(snapshot) || snapshot.source !== 'mbta') throw new Error('Invalid persisted transit snapshot');
    if (now - snapshot.receivedAtMs >= TRANSIT_EXPIRES_MS) return null;
    return { ...snapshot, vehicles: snapshot.vehicles.filter(vehicle => now - vehicle.observedAtMs < TRANSIT_EXPIRES_MS) };
  }

  async fetch(request: Request) {
    const now = Date.now();
    const active = policy(this.env, now);
    if (!active || new URL(request.url).pathname !== PATH) return new Response(null, { status: 404, headers });
    const state = this.read();
    if (state.denied_until > now) return new Response(null, { status: 404, headers });
    let lease = state.lease;
    if (lease <= now + LEASE_MS - TRANSIT_POLL_MS) {
      lease = Math.min(now + LEASE_MS, active.expires);
      this.ctx.storage.sql.exec('UPDATE transit SET lease=? WHERE id=1', lease);
    }
    const at = Math.max(now, this.ledger.read().due);
    if (at < lease) await wakeAt(this.ctx.storage, at);
    return Response.json({ snapshot: this.snapshot(state.snapshot, now) }, { headers });
  }

  async alarm() {
    const now = Date.now();
    const active = policy(this.env, now);
    if (!active) return;
    const state = this.read();
    if (state.lease <= now || state.denied_until > now) {
      if (state.snapshot) this.ctx.storage.sql.exec('UPDATE transit SET snapshot=NULL WHERE id=1');
      return;
    }
    const reservation = await this.ledger.reserve(now, TRANSIT_POLL_MS, active.limit);
    await wakeAt(this.ctx.storage, Math.min(reservation.due, state.lease, active.expires));
    const remaining = active.expires - Date.now();
    if (reservation.sequence === null || remaining <= 0) return;
    try {
      const signal = AbortSignal.timeout(Math.min(8000, remaining));
      const transport = mbtaSl1Transport(this.env.MBTA_API_KEY?.trim(), (url, init) => fetch(url, { ...init, redirect: 'manual' }));
      const payload = await transport(signal);
      signal.throwIfAborted();
      const received = Date.now();
      if (received >= active.expires) return;
      const previous: TransitSnapshot | null = this.snapshot(state.snapshot, received);
      const next = transitSnapshot('mbta', normalizeSl1(payload, received), previous, received);
      this.ctx.storage.sql.exec('UPDATE transit SET snapshot=? WHERE id=1', JSON.stringify(next));
    } catch (error) {
      if (error instanceof ProviderError) {
        if (error.status === 401 || error.status === 403) {
          this.ctx.storage.sql.exec('UPDATE transit SET denied_until=?, lease=0, snapshot=NULL WHERE id=1', active.expires);
        } else if (error.retryAfterMs > TRANSIT_POLL_MS) {
          await this.ledger.postpone(Math.min(active.expires, Date.now() + error.retryAfterMs));
        }
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname !== PATH || url.search || request.method !== 'GET' || !policy(env, Date.now())
      || !await bearerAccess(request, env.TINYBOS_ORIGIN_TOKEN)) return new Response(null, { status: 404, headers });
    return env.TRANSIT.getByName('transit:SL1:v1').fetch(request);
  },
};
