import type { ScenePoint } from '../../../../packages/geo/enu';

export interface SceneAircraft {
  callsign: string;
  source: "synthetic" | "observation";
  position: ScenePoint;
  headingRad: number;
  altitudeM: number;
  stale?: boolean;
  positionKind?: 'measured' | 'interpolated' | 'estimated' | 'held';
}

export interface SceneTraffic {
  sample(id: string, elapsedSeconds: number): SceneAircraft | undefined;
}
