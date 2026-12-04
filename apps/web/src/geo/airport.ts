import type { LonLat } from '../../../../packages/geo/enu';
import osm from '../../../../assets/logan-osm.json';
import faa from '../../../../assets/logan-faa.json';

export type Layer = 'land' | 'park' | 'apron' | 'terminal' | 'building' | 'tower' | 'road' | 'taxi';
export interface Feature {
  id: string;
  layer: Layer;
  coordinates: number[][][];
  width?: number;
  height?: number;
  name?: string;
}

export interface Runway {
  ends: { id: string; point: number[]; displacedM: number }[];
  widthM: number;
  lengthM: number;
  lit: boolean;
}

export interface Airport {
  code: string;
  name: string;
  region: string;
  origin: LonLat;
  features: Feature[];
  runways: Runway[];
  home: { azimuth: number; span: number; focus: LonLat };
  places: { name: string; point: LonLat }[];
}

const features = osm as Feature[];
const terminalPlaces = ['A','B','C','E'].flatMap(letter => {
  const terminal = features.find(feature => feature.layer === 'terminal' && feature.name === 'Terminal ' + letter);
  if (!terminal) return [];
  const ring = terminal.coordinates[0];
  const center = ring.reduce(([x, y], [a, b]) => [x + a/ring.length, y + b/ring.length], [0, 0]);
  return [{ name: terminal.name!, point: center as unknown as LonLat }];
});

export const logan: Airport = {
  code: 'KBOS', name: 'Boston Logan', region: 'Boston Harbor',
  origin: [faa.origin[0], faa.origin[1]], features, runways: faa.runways,
  home: { azimuth: -0.78, span: 3900, focus: [-71.0075, 42.3635] },
  places: terminalPlaces,
};
