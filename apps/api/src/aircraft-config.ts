import { isAbsolute } from 'node:path';
import { adsbFiProvider } from './adsb-fi';
import { Ingestion } from './ingestion';
import { adsbLolPointTransport, adsbLolProvider } from './provider';
import { persistentQuota } from './quota';
import { replayFrame } from './replay';

export function integer(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number) {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error('Invalid ' + name);
  return value;
}

export function aircraftRuntime(env: NodeJS.ProcessEnv, now = Date.now) {
  const source = env.AIRCRAFT_PROVIDER ?? 'off';
  const upstream = source === 'adsb-fi' || source === 'adsb-lol';
  if (!upstream && source !== 'off' && source !== 'fixture') throw new Error('Invalid AIRCRAFT_PROVIDER');
  const intervalMs = integer(env, 'AIRCRAFT_POLL_MS', upstream ? 5000 : 4000, upstream ? 5000 : 1000, 600_000);
  const options = {
    intervalMs,
    timeoutMs: integer(env, 'AIRCRAFT_TIMEOUT_MS', 3000, 100, 30_000),
    maxRequestsPerDay: integer(env, 'AIRCRAFT_DAILY_QUOTA', upstream ? 0 : 25_000, 1, 100_000),
    retryLimit: integer(env, 'AIRCRAFT_RETRY_LIMIT', 2, 0, 8),
  };
  if (!upstream) {
    let frame = 0;
    const provider = source === 'fixture' ? adsbLolProvider(async () => replayFrame(frame++, now()), now, true) : undefined;
    return { feed: new Ingestion(provider, 'fixture', options, now) };
  }

  const delivery = env.AIRCRAFT_DELIVERY;
  const approval = env.AIRCRAFT_APPROVAL_REF?.trim();
  const expiry = env.AIRCRAFT_APPROVAL_EXPIRES ?? '';
  const expires = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(expiry) ? Date.parse(expiry) : NaN;
  const path = env.AIRCRAFT_QUOTA_DB;
  if ((delivery !== 'pilot' && delivery !== 'public') || !approval || !Number.isFinite(expires) || !path || !isAbsolute(path)) {
    throw new Error('Aircraft authorization, delivery scope, expiry and persistent quota database are required');
  }
  const token = env.AIRCRAFT_PILOT_TOKEN;
  const pilotId = env.AIRCRAFT_PILOT_ID;
  if (delivery === 'pilot' && (!token || token.length < 32 || !pilotId?.trim() || expires - now() > 7 * 86_400_000)) {
    throw new Error('Pilot requires a stable session ID, a strong private token and an expiry within seven days');
  }
  const window = delivery === 'pilot' ? {
    id: source + ':' + pilotId, endsAtMs: expires,
    attempts: integer(env, 'AIRCRAFT_PILOT_ATTEMPTS', 360, 1, 10_000),
  } : undefined;
  const identityEnabled = env.AIRCRAFT_IDENTITY_ENABLED === '1';
  const provider = source === 'adsb-fi'
    ? adsbFiProvider(undefined, now, identityEnabled)
    : adsbLolProvider(adsbLolPointTransport(env.ADSB_LOL_API_KEY ?? ''), now, false, identityEnabled);
  if (delivery === 'public' && (env.TINYBOS_ORIGIN_TOKEN?.length ?? 0) < 32) {
    throw new Error('Public aircraft delivery requires a strong origin token');
  }
  if (delivery === 'pilot' && token === env.TINYBOS_ORIGIN_TOKEN) {
    throw new Error('Pilot and origin tokens must be distinct');
  }
  const quota = persistentQuota(path, { source, daily: options.maxRequestsPerDay, intervalMs, window });
  return {
    feed: new Ingestion(provider, 'live', { ...options, stopAtMs: expires }, now, Math.random, quota),
    access: { pilotToken: delivery === 'pilot' ? token : undefined, expires, now },
    close: quota.close,
  };
}
