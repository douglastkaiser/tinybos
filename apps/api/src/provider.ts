import { EXPIRE_MS, isObservation, numberIn, record, type AircraftObservation } from '../../../packages/contracts/aircraft';

export interface ProviderResult {
  tracks: AircraftObservation[];
  rejected: number;
  empty: boolean;
}

export interface AircraftProvider {
  read(signal: AbortSignal): Promise<ProviderResult>;
}

export class ProviderError extends Error {
  constructor(readonly retryAfterMs = 0) {
    super('Aircraft provider request failed');
  }
}

/** Documented adsb.lol v2 point response. The envelope's now field is milliseconds. */
export function normalizeAdsbLol(payload: unknown, receivedAtMs: number, fixture: boolean): ProviderResult {
  if (!record(payload) || !Array.isArray(payload.ac) || payload.ac.length > 4096
    || !numberIn(payload.now, 1, 8.64e15) || !Number.isSafeInteger(payload.now)) throw new ProviderError();
  const sourceAtMs = payload.now;
  const tracks: AircraftObservation[] = [];
  for (const row of payload.ac) {
    if (!record(row) || typeof row.hex !== 'string' || !/^~?[0-9a-f]{6}$/i.test(row.hex)
      || !numberIn(row.seen_pos, 0, EXPIRE_MS / 1000)) continue;
    const positionAgeMs = Math.round(row.seen_pos * 1000);
    const callsign = typeof row.flight === 'string' ? row.flight.trim().toUpperCase() : '';
    const baro = numberIn(row.alt_baro, -3000, 78_000);
    const track = {
      id: (fixture ? 'fixture:' : 'adsb-lol:') + row.hex.toLowerCase(),
      callsign: /^[A-Z0-9 -]{1,16}$/.test(callsign) ? callsign : null,
      positionAtMs: sourceAtMs - positionAgeMs,
      sourceAtMs, receivedAtMs, positionAgeMs,
      coordinateRef: 'WGS84',
      latDeg: row.lat,
      lonDeg: row.lon,
      groundState: row.alt_baro === 'ground' ? 'ground' : baro ? 'air' : 'unknown',
      groundSpeedMps: numberIn(row.gs, 0, 874) ? row.gs * (1852 / 3600) : null,
      trueTrackDeg: numberIn(row.track, 0, 360) ? row.track % 360 : null,
      altitude: baro ? { meters: Number(row.alt_baro) * .3048, reference: 'barometric' }
        : numberIn(row.alt_geom, -3000, 78_000)
          ? { meters: row.alt_geom * .3048, reference: 'geometric-unspecified' } : null,
      method: fixture ? 'synthetic' : method(row.type),
    };
    if (isObservation(track)) tracks.push(track);
  }
  if (payload.ac.length && !tracks.length) throw new ProviderError();
  return { tracks, rejected: payload.ac.length - tracks.length, empty: payload.ac.length === 0 };
}

function method(value: unknown) {
  if (typeof value === 'string') {
    if (value.startsWith('adsb_')) return 'ads-b';
    if (value.startsWith('tisb_')) return 'tis-b';
    if (value === 'mlat') return 'mlat';
  }
  return 'unknown';
}

export type AdsbLolTransport = (signal: AbortSignal) => Promise<unknown>;

/** Access policy and credentials belong to the server-side transport. */
export function adsbLolProvider(transport: AdsbLolTransport, now: () => number, fixture: boolean): AircraftProvider {
  return {
    async read(signal) {
      const payload = await transport(signal);
      signal.throwIfAborted();
      return normalizeAdsbLol(payload, now(), fixture);
    },
  };
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/** Transport for a future authorized integration. The runtime never constructs it in M2A. */
export function adsbLolPointTransport(key: string, request: typeof fetch = fetch, now = Date.now): AdsbLolTransport {
  if (!key.trim()) throw new Error('An adsb.lol API key is required');
  return async signal => {
    const response = await request('https://api.adsb.lol/v2/point/42.364/-71.006/15', {
      signal, redirect: 'error',
      headers: { accept: 'application/json', 'x-api-key': key },
    });
    if (!response.ok || !response.body) {
      const retry = response.headers.get('retry-after');
      const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - now() : 0;
      await response.body?.cancel();
      throw new ProviderError(Number.isFinite(delay) ? Math.max(0, delay) : 0);
    }
    // Bound bytes after HTTP decompression and avoid logging upstream response bodies.
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parts: string[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new ProviderError();
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return JSON.parse(parts.join('')) as unknown;
  };
}
