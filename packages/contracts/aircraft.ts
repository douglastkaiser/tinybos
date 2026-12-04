import type { ScenePoint } from '../geo/enu';

export interface Aircraft {
  id: string;
  callsign: string;
  position: ScenePoint;
  headingRad: number;
  speedMps: number;
  altitudeM: number;
  source: 'synthetic';
}

export interface AircraftProvider {
  ids: readonly string[];
  sample(id: string, elapsedSeconds: number): Aircraft | undefined;
}
