import { bearerAccess } from './access';
import { approvalExpiry, boundedInteger, FeedLedger, wakeAt, type FeedStorage } from './ledger';
import { mbtaSl1Transport, normalizeSl1, transitSnapshot } from '../../apps/api/src/transit';
import { ProviderError } from '../../apps/api/src/provider';
import { isTransitSnapshot, TRANSIT_EXPIRES_MS, TRANSIT_POLL_MS, type TransitSnapshot } from '../../packages/contracts/transit';

const OPERATOR_PATH = '/operator/transit';
const PUBLIC_PATH = '/api/v1/transit';
const PRODUCTION_HOST = 'tinybos.com';
const CACHE_MS = 15_000;
const LEASE_MS = 90_000;
const headers = { 'cache-control': 'no-store' };

interface Env {
  TRANSIT: { getByName(name: string): { fetch(request: Request): Promise<Response> } };
  TRANSIT_PROVIDER?: string;
  TRANSIT_SURFACE?: string;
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
  const authorizedSurface = env.TRANSIT_SURFACE === 'production' || (!!token && token.length >= 32 && token.length <= 128);
  return env.TRANSIT_PROVIDER === 'mbta' && expires && limit && authorizedSurface ? { expires, limit } : null;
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
    const path = this.env.TRANSIT_SURFACE === 'production' ? PUBLIC_PATH : OPERATOR_PATH;
    if (!active || new URL(request.url).pathname !== path) return new Response(null, { status: 404, headers });
    const state = this.read();
    if (state.denied_until > now) return new Response(null, { status: 404, headers });
    let lease = state.lease;
    if (lease <= now + LEASE_MS - TRANSIT_POLL_MS) {
      lease = Math.min(now + LEASE_MS, active.expires);
      this.ctx.storage.sql.exec('UPDATE transit SET lease=? WHERE id=1', lease);
    }
    const snapshot = this.snapshot(state.snapshot, now);
    const due = this.ledger.read().due;
    await wakeAt(this.ctx.storage, Math.min(Math.max(now, due), lease,
      snapshot ? snapshot.receivedAtMs + TRANSIT_EXPIRES_MS : Infinity));
    return Response.json({ snapshot }, { headers });
  }

  async alarm() {
    const now = Date.now();
    const active = policy(this.env, now);
    const state = this.read();
    const usable = active && state.lease > now && state.denied_until <= now;
    const snapshot = usable ? this.snapshot(state.snapshot, now) : null;
    if (state.snapshot && !snapshot) this.ctx.storage.sql.exec('UPDATE transit SET snapshot=NULL WHERE id=1');
    if (!usable) return;

    const reservation = await this.ledger.reserve(now, TRANSIT_POLL_MS, active.limit);
    await wakeAt(this.ctx.storage, Math.min(reservation.due, this.read().lease, active.expires,
      snapshot ? snapshot.receivedAtMs + TRANSIT_EXPIRES_MS : Infinity));
    const remaining = Math.min(active.expires, this.read().lease) - Date.now();
    if (reservation.sequence === null || remaining <= 0) return;
    const production = this.env.TRANSIT_SURFACE === 'production';
    if (production) console.info({ event: 'sl1-attempt' });
    try {
      const signal = AbortSignal.timeout(Math.min(8000, remaining));
      const transport = mbtaSl1Transport(this.env.MBTA_API_KEY?.trim(), (url, init) => fetch(url, { ...init, redirect: 'manual' }));
      const payload = await transport(signal);
      signal.throwIfAborted();
      const received = Date.now();
      if (received >= Math.min(active.expires, this.read().lease)) return;
      const previous: TransitSnapshot | null = this.snapshot(state.snapshot, received);
      const next = transitSnapshot('mbta', normalizeSl1(payload, received), previous, received);
      this.ctx.storage.sql.exec('UPDATE transit SET snapshot=? WHERE id=1', JSON.stringify(next));
      if (production) console.info({ event: 'sl1-result', terminalFixes: next.vehicles.length });
    } catch (error) {
      if (production) console.warn({ event: 'sl1-failure', status: error instanceof ProviderError ? error.status ?? null : null });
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

interface Execution {
  waitUntil(promise: Promise<unknown>): void;
}

function publicReport(snapshot: TransitSnapshot | null, status = 200, head = false) {
  return new Response(head ? null : JSON.stringify({ snapshot }), {
    status,
    headers: { ...headers, 'content-type': 'application/json; charset=utf-8' },
  });
}

function cacheLifetime(snapshot: TransitSnapshot, now: number, expires: number) {
  return Math.floor(Math.min(CACHE_MS, expires - now, snapshot.receivedAtMs + TRANSIT_EXPIRES_MS - now,
    ...snapshot.vehicles.map(vehicle => vehicle.observedAtMs + TRANSIT_EXPIRES_MS - now)) / 1000);
}

async function production(request: Request, url: URL, env: Env, ctx: Execution) {
  if (url.protocol !== 'https:' || url.host !== PRODUCTION_HOST || url.pathname !== PUBLIC_PATH || url.search) {
    return new Response(null, { status: 404, headers });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { ...headers, allow: 'GET, HEAD' } });
  }
  const active = policy(env, Date.now());
  if (request.method === 'HEAD' || !active) {
    const response = publicReport(null, 200, request.method === 'HEAD');
    response.headers.set('x-tinybos-transit', active ? 'enabled' : 'disabled');
    return response;
  }

  // Only successful snapshots are cached, using one regional key per approval.
  const cache = (caches as CacheStorage & { default: Cache }).default;
  const key = new URL(PUBLIC_PATH, 'https://' + PRODUCTION_HOST);
  key.searchParams.set('cache', 'sl1-v1');
  key.searchParams.set('approval', env.MBTA_APPROVAL_REF ?? '');
  key.searchParams.set('expires', String(active.expires));
  try {
    const cached = await cache.match(key.href).catch(() => undefined);
    const upstream = cached ?? await env.TRANSIT.getByName('transit:SL1:v1').fetch(new Request('https://transit.internal' + PUBLIC_PATH));
    if (upstream.status === 404) return publicReport(null);
    if (!upstream.ok) return publicReport(null, 503);
    const { snapshot } = await upstream.json() as { snapshot: unknown };
    const now = Date.now();
    if (snapshot === null || now >= active.expires) return publicReport(null);
    if (!isTransitSnapshot(snapshot) || snapshot.source !== 'mbta') return publicReport(null, 503);
    if (now - snapshot.receivedAtMs >= TRANSIT_EXPIRES_MS) return publicReport(null);
    const current = { ...snapshot, vehicles: snapshot.vehicles.filter(vehicle => now - vehicle.observedAtMs < TRANSIT_EXPIRES_MS) };
    const ttl = cacheLifetime(current, now, active.expires);
    const response = publicReport(current);
    response.headers.set('x-tinybos-transit-cache', cached ? 'HIT' : 'MISS');
    if (!cached && ttl > 0) {
      const entry = response.clone();
      entry.headers.set('cache-control', `public, max-age=${ttl}`);
      ctx.waitUntil(cache.put(key.href, entry).catch(() => {}));
    }
    return response;
  } catch {
    return publicReport(null, 503);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: Execution) {
    const url = new URL(request.url);
    if (env.TRANSIT_SURFACE === 'production') return production(request, url, env, ctx);
    if (url.pathname !== OPERATOR_PATH || url.search || request.method !== 'GET' || !policy(env, Date.now())
      || !await bearerAccess(request, env.TINYBOS_ORIGIN_TOKEN)) return new Response(null, { status: 404, headers });
    return env.TRANSIT.getByName('transit:SL1:v1').fetch(request);
  },
};
