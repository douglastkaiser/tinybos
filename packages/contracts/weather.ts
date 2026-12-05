import { numberIn, record } from './aircraft';

export const WEATHER_STALE_MS = 90 * 60_000;
export const WEATHER_EXPIRES_MS = 3 * 60 * 60_000;
export const CLOUD_CODES = ['SKC', 'CLR', 'NSC', 'NCD', 'FEW', 'SCT', 'BKN', 'OVC', 'VV'] as const;
export const PRECIPITATION = ['rain', 'snow', 'mixed', 'ice'] as const;

export interface MetarObservation {
  station: 'KBOS';
  observedAtMs: number;
  cloud: typeof CLOUD_CODES[number] | null;
  visibilitySm: number | null;
  visibilityAtLeast: boolean;
  windFromDeg: number | 'VRB' | null;
  windKt: number | null;
  gustKt: number | null;
  precipitation: typeof PRECIPITATION[number] | null;
}

export function isMetar(value: unknown): value is MetarObservation {
  return record(value) && value.station === 'KBOS' && numberIn(value.observedAtMs, 1, 8.64e15)
    && Number.isSafeInteger(value.observedAtMs)
    && (value.cloud === null || CLOUD_CODES.some(code => code === value.cloud))
    && (value.visibilitySm === null || numberIn(value.visibilitySm, 0, 100))
    && typeof value.visibilityAtLeast === 'boolean'
    && (!value.visibilityAtLeast || value.visibilitySm !== null)
    && (value.windFromDeg === null || value.windFromDeg === 'VRB' || numberIn(value.windFromDeg, 0, 360))
    && (value.windKt === null || numberIn(value.windKt, 0, 300))
    && (value.gustKt === null || numberIn(value.gustKt, 0, 300))
    && (value.precipitation === null || PRECIPITATION.some(kind => kind === value.precipitation));
}
