import { noaaMetarTransport, normalizeMetar } from '../../apps/api/src/weather';
import { ProviderError } from '../../apps/api/src/provider';
import { isMetar, WEATHER_EXPIRES_MS, type MetarObservation } from '../../packages/contracts/weather';
import { approvalExpiry, boundedInteger, FeedLedger, wakeAt, type FeedStorage } from './ledger';

const WEATHER_PATH = '/api/v1/weather';
const CACHE_VERSION = 'kbos-metar-v1';
const POLL_MS = 300_000;
const TIMEOUT_MS = 8000;
const TTL_SECONDS = 60;

interface Env {
  KBOS_WEATHER: { getByName(name: string): { fetch(url: string): Promise<Response> } };
  WEATHER_PROVIDER?: string;
  WEATHER_APPROVAL_REF?: string;
  WEATHER_APPROVAL_EXPIRES?: string;
  WEATHER_ATTEMPTS_PER_DAY?: string;
}

interface Execution {
  waitUntil(promise: Promise<unknown>): void;
}

function weatherPolicy(env: Env, now: number) {
  const expires = approvalExpiry(env.WEATHER_APPROVAL_REF, env.WEATHER_APPROVAL_EXPIRES, now);
  const limit = boundedInteger(env.WEATHER_ATTEMPTS_PER_DAY, 1, 300);
  return env.WEATHER_PROVIDER === 'noaa' && expires && limit ? { expires, limit } : null;
}

function report(observation: MetarObservation | null, method = 'GET', status = 200, ttl = 0) {
  return new Response(method === 'HEAD' ? null : JSON.stringify({ observation }), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': ttl ? `public, max-age=${ttl}, s-maxage=${ttl}` : 'no-store',
    },
  });
}

export class KbosWeather {
  private readonly ledger: FeedLedger;
  private observation: MetarObservation | null;

  constructor(private readonly ctx: { storage: FeedStorage }, private readonly env: Env) {
    this.ledger = new FeedLedger(ctx.storage);
    const { sql } = ctx.storage;
    sql.exec('CREATE TABLE IF NOT EXISTS weather (id INTEGER PRIMARY KEY CHECK (id = 1), observation TEXT)');
    sql.exec('INSERT OR IGNORE INTO weather VALUES (1, NULL)');
    const { observation } = sql.exec<{ observation: string | null }>('SELECT observation FROM weather WHERE id=1').one();
    const parsed: unknown = observation === null ? null : JSON.parse(observation);
    if (parsed !== null && !isMetar(parsed)) throw new Error('Invalid persisted METAR');
    this.observation = parsed;
  }

  private async arm(at: number, expires: number) {
    if (at < expires) await wakeAt(this.ctx.storage, at);
  }

  async fetch(request: Request) {
    const now = Date.now();
    const policy = weatherPolicy(this.env, now);
    if (!policy) return report(null);
    switch (new URL(request.url).pathname) {
      case '/arm':
        await this.arm(Math.max(now, this.ledger.read().due), policy.expires);
        return new Response(null, { status: 204 });
      case '/report':
        return report(this.observation);
      default:
        return new Response(null, { status: 404 });
    }
  }

  async alarm() {
    const now = Date.now();
    const policy = weatherPolicy(this.env, now);
    if (!policy) return;
    const reservation = await this.ledger.reserve(now, POLL_MS, policy.limit);
    await this.arm(reservation.due, policy.expires);
    const remaining = policy.expires - Date.now();
    if (reservation.sequence === null || remaining <= 0) return;

    let next: MetarObservation | null;
    try {
      const signal = AbortSignal.timeout(Math.min(TIMEOUT_MS, remaining));
      const payload = await noaaMetarTransport()(signal);
      signal.throwIfAborted();
      next = normalizeMetar(payload, Date.now());
    } catch (error) {
      if (error instanceof ProviderError && error.retryAfterMs > POLL_MS) {
        await this.ledger.postpone(Math.min(policy.expires, Date.now() + error.retryAfterMs));
      }
      next = null;
    }
    if (!weatherPolicy(this.env, Date.now())) return;
    const previous = this.observation;
    const latest = next && (!previous || next.observedAtMs > previous.observedAtMs) ? next : previous;
    const retained = latest && Date.now() - latest.observedAtMs < WEATHER_EXPIRES_MS ? latest : null;
    if (previous === retained) return;
    this.ctx.storage.sql.exec('UPDATE weather SET observation=? WHERE id=1', retained ? JSON.stringify(retained) : null);
    await this.ctx.storage.sync();
    this.observation = retained;
  }
}

const station = (env: Env) => env.KBOS_WEATHER.getByName('weather:KBOS:v1');

async function weather(request: Request, env: Env, ctx: Execution) {
  const url = new URL(request.url);
  if (url.pathname !== WEATHER_PATH || url.search) return new Response(null, { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' } });
  }
  const policy = weatherPolicy(env, Date.now());
  if (!policy) return report(null, request.method);
  const cache = (caches as CacheStorage & { default: Cache }).default;
  const key = new Request(`${url.origin}${WEATHER_PATH}?cache=${CACHE_VERSION}`);
  try {
    const cached = await cache.match(key).catch(() => undefined);
    const upstream = cached ?? await station(env).fetch('https://weather.internal/report');
    if (!upstream.ok) return report(null, request.method, 503);
    const { observation } = await upstream.json() as { observation: unknown };
    const now = Date.now();
    if (!isMetar(observation) || observation.observedAtMs > now + 120_000
      || now >= policy.expires || now - observation.observedAtMs >= WEATHER_EXPIRES_MS) return report(null, request.method);
    // Browsers always revalidate so a disabled deployment cannot continue serving from their cache.
    const ttl = Math.floor(Math.min(TTL_SECONDS * 1000, observation.observedAtMs + WEATHER_EXPIRES_MS - now, policy.expires - now) / 1000);
    if (!cached && ttl > 0) ctx.waitUntil(cache.put(key, report(observation, 'GET', 200, ttl)).catch(() => {}));
    const response = report(observation, request.method);
    response.headers.set('cache-control', 'no-cache');
    response.headers.set('x-tinybos-weather-cache', cached ? 'HIT' : 'MISS');
    return response;
  } catch {
    return report(null, request.method, 503);
  }
}

export default {
  fetch: weather,
  async scheduled(_event: unknown, env: Env) {
    if (!weatherPolicy(env, Date.now())) return;
    const result = await station(env).fetch('https://weather.internal/arm');
    if (!result.ok) throw new Error('Unable to arm KBOS weather');
  },
};
