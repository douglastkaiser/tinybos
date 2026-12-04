// Wire timestamps are Unix milliseconds in UTC. All distances and speeds are SI.
export const MAX_TRACKS = 256;
export const EXPIRE_MS = 60_000;
export const FUTURE_SKEW_MS = 2_000;
export type GroundState = 'ground' | 'air' | 'unknown';
export type AltitudeReference = 'barometric' | 'geometric-unspecified';
export type PositionMethod = 'ads-b' | 'mlat' | 'tis-b' | 'unknown' | 'synthetic';
export type FeedMode = 'off' | 'fixture' | 'live';
export type FeedHealth = 'ready' | 'delayed' | 'unavailable';

export interface AircraftObservation {
  id: string;
  callsign: string | null;
  positionAtMs: number;
  sourceAtMs: number;
  receivedAtMs: number;
  positionAgeMs: number;
  coordinateRef: 'WGS84';
  latDeg: number;
  lonDeg: number;
  groundState: GroundState;
  groundSpeedMps: number | null;
  trueTrackDeg: number | null;
  altitude: { meters: number; reference: AltitudeReference } | null;
  method: PositionMethod;
}

export interface AircraftSnapshot {
  v: 1;
  epoch: string;
  sequence: number;
  mode: FeedMode;
  health: FeedHealth;
  lastSuccessAtMs: number | null;
  lastValidPositionAtMs: number | null;
  tracks: AircraftObservation[];
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function numberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max;
}

function timestamp(value: unknown): value is number {
  return numberIn(value, 1, 8.64e15) && Number.isSafeInteger(value);
}

export function isObservation(value: unknown): value is AircraftObservation {
  if (!record(value)) return false;
  const { id, callsign, positionAtMs, sourceAtMs, receivedAtMs, positionAgeMs, altitude } = value;
  return typeof id === 'string' && /^[a-z0-9-]+:[~a-z0-9-]+$/.test(id) && id.length <= 64
    && (callsign === null || (typeof callsign === 'string' && /^[A-Z0-9 -]{1,16}$/.test(callsign)))
    && timestamp(positionAtMs) && timestamp(sourceAtMs) && timestamp(receivedAtMs)
    && numberIn(positionAgeMs, 0, EXPIRE_MS)
    && Math.abs(sourceAtMs - positionAtMs - positionAgeMs) <= 1
    && sourceAtMs <= receivedAtMs + FUTURE_SKEW_MS
    && value.coordinateRef === 'WGS84' && numberIn(value.latDeg, -90, 90) && numberIn(value.lonDeg, -180, 180)
    && (value.groundState === 'air' || value.groundState === 'ground' || value.groundState === 'unknown')
    && (value.groundSpeedMps === null || numberIn(value.groundSpeedMps, 0, 450))
    && (value.trueTrackDeg === null || (numberIn(value.trueTrackDeg, 0, 360) && value.trueTrackDeg < 360))
    && (altitude === null || (record(altitude) && numberIn(altitude.meters, -1000, 24000)
      && (altitude.reference === 'barometric' || altitude.reference === 'geometric-unspecified')))
    && (value.method === 'ads-b' || value.method === 'mlat' || value.method === 'tis-b'
      || value.method === 'unknown' || value.method === 'synthetic');
}

export function isSnapshot(value: unknown): value is AircraftSnapshot {
  if (!record(value)) return false;
  const { epoch, sequence, mode, health, lastSuccessAtMs, lastValidPositionAtMs, tracks } = value;
  return value.v === 1 && typeof epoch === 'string' && /^[a-z0-9-]{1,64}$/.test(epoch)
    && typeof sequence === 'number' && Number.isSafeInteger(sequence) && sequence >= 0
    && (mode === 'off' || mode === 'fixture' || mode === 'live')
    && (health === 'ready' || health === 'delayed' || health === 'unavailable')
    && (lastSuccessAtMs === null || timestamp(lastSuccessAtMs))
    && (lastValidPositionAtMs === null || timestamp(lastValidPositionAtMs))
    && Array.isArray(tracks) && tracks.length <= MAX_TRACKS && tracks.every(isObservation)
    && new Set(tracks.map(track => track.id)).size === tracks.length
    && (mode !== 'off' || (tracks.length === 0 && health === 'unavailable'))
    && tracks.every(track => (track.method === 'synthetic') === (mode === 'fixture'));
}
