import { EXPIRE_MS, FUTURE_SKEW_MS, type AircraftObservation, type AircraftSnapshot } from '../../../../packages/contracts/aircraft';
import { localFrame, type LonLat } from '../../../../packages/geo/enu';
import type { SceneAircraft, SceneTraffic } from './scene';

export const INTERPOLATION_DELAY_MS = 5000;
const HISTORY_SIZE = 12;

interface Fix {
  observation: AircraftObservation;
  east: number;
  south: number;
  trackDeg: number | null;
  discontinuity: boolean;
}

export function staleAfterMs(observation: AircraftObservation) {
  return observation.groundState === 'ground' ? 15_000 : 25_000;
}

function plausiblePosition(a: Fix, b: Fix) {
  const gap = (b.observation.positionAtMs - a.observation.positionAtMs) / 1000;
  const ground = a.observation.groundState === 'ground' && b.observation.groundState === 'ground';
  const maxSpeed = ground ? 110 : 380;
  return Math.hypot(b.east - a.east, b.south - a.south) <= 35 + maxSpeed * gap;
}

function angleBetween(a: number, b: number, fraction: number) {
  return (a + ((b - a + 540) % 360 - 180) * fraction + 360) % 360;
}

export class AircraftEngine implements SceneTraffic {
  private readonly history = new Map<string, Fix[]>();
  private readonly suspect = new Map<string, Fix>();
  private readonly project;
  private epoch?: string;
  private sequence = -1;

  constructor(origin: LonLat, private readonly now = Date.now) {
    this.project = localFrame(origin);
  }

  apply(snapshot: AircraftSnapshot, now = this.now()) {
    if (this.epoch === snapshot.epoch && snapshot.sequence <= this.sequence) return;
    if (this.epoch !== snapshot.epoch) {
      this.history.clear();
      this.suspect.clear();
    }
    this.epoch = snapshot.epoch;
    this.sequence = snapshot.sequence;
    const present = new Set(snapshot.tracks.map(track => track.id));
    for (const id of this.history.keys()) {
      if (!present.has(id)) {
        this.history.delete(id);
        this.suspect.delete(id);
      }
    }
    for (const observation of snapshot.tracks) {
      const at = observation.positionAtMs;
      if (at > now + FUTURE_SKEW_MS || now - at >= EXPIRE_MS) continue;
      const fixes = this.history.get(observation.id) ?? [];
      const last = fixes.at(-1);
      if (last && at <= last.observation.positionAtMs) continue;
      const [east, , south] = this.project([observation.lonDeg, observation.latDeg]);
      const fix: Fix = { observation, east, south, trackDeg: observation.trueTrackDeg, discontinuity: false };
      if (last) {
        const gap = at - last.observation.positionAtMs;
        const jump = !plausiblePosition(last, fix);
        if (jump) {
          const candidate = this.suspect.get(observation.id);
          if (candidate && at <= candidate.observation.positionAtMs) continue;
          if (!candidate || at - candidate.observation.positionAtMs > 14_000 || !plausiblePosition(candidate, fix)) {
            this.suspect.set(observation.id, fix);
            continue;
          }
        }
        fix.discontinuity = jump || gap > 14_000 || last.observation.groundState !== observation.groundState;
        if (!fix.discontinuity) fix.trackDeg ??= last.trackDeg;
      }
      this.suspect.delete(observation.id);
      fixes.push(fix);
      if (fixes.length > HISTORY_SIZE) fixes.shift();
      this.history.set(observation.id, fixes);
    }
  }

  measured(id: string, now = this.now()) {
    const observation = this.history.get(id)?.at(-1)?.observation;
    return observation && now - observation.positionAtMs < EXPIRE_MS ? observation : undefined;
  }

  active(now = this.now()) {
    for (const [id] of this.history) {
      if (!this.measured(id, now)) {
        this.history.delete(id);
        this.suspect.delete(id);
      }
    }
    return [...this.history.keys()];
  }

  sample(id: string): SceneAircraft | undefined {
    return this.pose(id, this.now());
  }

  pose(id: string, now: number): SceneAircraft | undefined {
    const fixes = this.history.get(id);
    const observation = this.measured(id, now);
    if (!fixes || !observation) return;
    const stale = now - observation.positionAtMs >= staleAfterMs(observation);
    const target = now - INTERPOLATION_DELAY_MS;
    const nextIndex = fixes.findIndex(fix => fix.observation.positionAtMs > target);
    const base = fixes[nextIndex === -1 ? fixes.length - 1 : Math.max(0, nextIndex - 1)];
    const next = nextIndex > 0 ? fixes[nextIndex] : undefined;
    let { east, south, trackDeg } = base;
    const altitude = base.observation.altitude;
    let altitudeM = altitude?.meters ?? 0;
    let positionKind: SceneAircraft['positionKind'] = stale ? 'held' : 'measured';
    if (next && !next.discontinuity) {
      const fraction = (target - base.observation.positionAtMs) / (next.observation.positionAtMs - base.observation.positionAtMs);
      east += (next.east - east) * fraction;
      south += (next.south - south) * fraction;
      if (trackDeg !== null && next.trackDeg !== null) trackDeg = angleBetween(trackDeg, next.trackDeg, fraction);
      const nextAltitude = next.observation.altitude;
      if (altitude && nextAltitude?.reference === altitude.reference) altitudeM += (nextAltitude.meters - altitudeM) * fraction;
      positionKind = 'interpolated';
    } else if (nextIndex === -1 && target > base.observation.positionAtMs) {
      const { groundSpeedMps, groundState, trueTrackDeg } = base.observation;
      const cap = groundState === 'ground' ? 2000 : groundState === 'air' ? 5000 : 0;
      const age = target - base.observation.positionAtMs;
      if (groundSpeedMps !== null && trueTrackDeg !== null && !base.discontinuity && cap) {
        const distance = Math.min(cap, age) / 1000 * groundSpeedMps;
        const radians = trueTrackDeg * Math.PI / 180;
        east += Math.sin(radians) * distance;
        south -= Math.cos(radians) * distance;
        positionKind = stale || age > cap ? 'held' : 'estimated';
      } else positionKind = 'held';
    } else if (next?.discontinuity) positionKind = 'held';
    const apparentAltitude = base.observation.groundState === 'ground' ? 0 : Math.max(0, altitudeM);
    return {
      callsign: observation.callsign ?? id,
      source: observation.method === 'synthetic' ? 'synthetic' : 'observation',
      position: [east, 4 + apparentAltitude * .27, south],
      headingRad: -(trackDeg ?? 0) * Math.PI / 180,
      altitudeM: apparentAltitude, stale, positionKind,
    };
  }
}
