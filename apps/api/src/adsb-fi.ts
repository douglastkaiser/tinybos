import { FUTURE_SKEW_MS, EXPIRE_MS, numberIn, record } from '../../../packages/contracts/aircraft';
import { jsonTransport, normalizeReadsbRows, ProviderError, type AircraftProvider } from './provider';

const BOSTON_LAT = 42.364;
const BOSTON_LON = -71.006;
const RADIUS_NM = 15;
const RAD = Math.PI / 180;
export const ADSB_FI_BOSTON = `https://opendata.adsb.fi/api/v3/lat/${BOSTON_LAT}/lon/${BOSTON_LON}/dist/${RADIUS_NM}`;

function insideBoston(lat: number, lon: number) {
  const chord = Math.sin((lat - BOSTON_LAT) * RAD / 2) ** 2
    + Math.cos(lat * RAD) * Math.cos(BOSTON_LAT * RAD) * Math.sin((lon - BOSTON_LON) * RAD / 2) ** 2;
  // Allow rounding differences at the radius boundary while rejecting out-of-scope coordinates.
  return 2 * 3440.07 * Math.asin(Math.sqrt(chord)) <= RADIUS_NM + .5;
}

export function normalizeAdsbFi(payload: unknown, receivedAtMs: number, identityEnabled = false) {
  // The v3 endpoint uses an ac envelope. now/ctime are epoch milliseconds; ptime is not a fix time.
  if (!record(payload) || payload.msg !== 'No error' || !Array.isArray(payload.ac) || payload.ac.length > 4096
    || payload.total !== payload.ac.length || !numberIn(payload.now, receivedAtMs - EXPIRE_MS, receivedAtMs + FUTURE_SKEW_MS)
    || !Number.isSafeInteger(payload.now)) throw new ProviderError();
  const parsed = normalizeReadsbRows(payload.ac, payload.now, receivedAtMs, 'adsb-fi', identityEnabled);
  const tracks = parsed.tracks.filter(track => insideBoston(track.latDeg, track.lonDeg));
  if (!parsed.empty && !tracks.length) throw new ProviderError();
  return { tracks, rejected: payload.ac.length - tracks.length, empty: parsed.empty };
}

export function adsbFiProvider(transport = jsonTransport(ADSB_FI_BOSTON), now = Date.now, identityEnabled = false): AircraftProvider {
  return {
    source: 'adsb-fi',
    async read(signal) {
      const payload = await transport(signal);
      signal.throwIfAborted();
      return normalizeAdsbFi(payload, now(), identityEnabled);
    },
  };
}
