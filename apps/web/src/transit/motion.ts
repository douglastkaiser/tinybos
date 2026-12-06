import { inSl1TerminalArea, TRANSIT_FRESH_MS, TRANSIT_POLL_MS, type TransitVehicle } from '../../../../packages/contracts/transit';

type Point = { east: number; south: number };
export const TRANSIT_BLEND_MS = 1500;

export function canBlendSl1(previous: TransitVehicle, next: TransitVehicle, distance: number, now: number) {
  const elapsed = next.observedAtMs - previous.observedAtMs;
  return previous.id === next.id && previous.route === '741' && next.route === '741'
    && inSl1TerminalArea(previous.longitude, previous.latitude) && inSl1TerminalArea(next.longitude, next.latitude)
    && elapsed > 0 && elapsed <= TRANSIT_POLL_MS * 1.5 && now - previous.observedAtMs < TRANSIT_FRESH_MS
    && distance > 0 && distance <= Math.min(60, 12 * elapsed / 1000);
}

export function blendTransitPoint(from: Point, to: Point, elapsed: number): Point {
  const fraction = Math.min(1, Math.max(0, elapsed / TRANSIT_BLEND_MS));
  const smooth = fraction * fraction * (3 - 2 * fraction);
  return { east: from.east + (to.east - from.east) * smooth, south: from.south + (to.south - from.south) * smooth };
}
