import { numberIn, record } from './aircraft';

export const TRANSIT_FRESH_MS = 90_000;
export const TRANSIT_EXPIRES_MS = 180_000;
export const TRANSIT_POLL_MS = 30_000;
export const TRANSIT_MAX_VEHICLES = 32;

// Terminal-side surface coverage, east of the Ted Williams Tunnel approach.
export function inSl1TerminalArea(longitude: number, latitude: number) {
  return longitude >= -71.0235 && longitude <= -71.009 && latitude >= 42.356 && latitude <= 42.375;
}

export interface TransitVehicle {
  id: string;
  route: '741' | 'Blue';
  longitude: number;
  latitude: number;
  bearing: number | null;
  observedAtMs: number;
}

export interface TransitSnapshot {
  source: 'fixture' | 'mbta';
  receivedAtMs: number;
  vehicles: TransitVehicle[];
}

export function isTransitVehicle(value: unknown): value is TransitVehicle {
  return record(value) && typeof value.id === 'string' && /^[a-z0-9_-]{1,64}$/i.test(value.id)
    && (value.route === '741' || value.route === 'Blue')
    && numberIn(value.longitude, -180, 180) && numberIn(value.latitude, -90, 90)
    && (value.bearing === null || numberIn(value.bearing, 0, 360))
    && numberIn(value.observedAtMs, 1, 8.64e15) && Number.isSafeInteger(value.observedAtMs);
}

export function isTransitSnapshot(value: unknown): value is TransitSnapshot {
  return record(value) && (value.source === 'fixture' || value.source === 'mbta')
    && numberIn(value.receivedAtMs, 1, 8.64e15) && Number.isSafeInteger(value.receivedAtMs)
    && Array.isArray(value.vehicles) && value.vehicles.length <= TRANSIT_MAX_VEHICLES
    && value.vehicles.every(vehicle => isTransitVehicle(vehicle)
      && vehicle.observedAtMs <= Number(value.receivedAtMs) + TRANSIT_POLL_MS
      && (value.source === 'fixture' || vehicle.route === '741'))
    && new Set(value.vehicles.map(vehicle => vehicle.id)).size === value.vehicles.length;
}
