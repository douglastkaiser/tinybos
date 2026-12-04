export type LonLat = readonly [longitude: number, latitude: number];
export type ScenePoint = [east: number, up: number, south: number];
const radians = Math.PI / 180;
const eccentricitySquared = 6.6943799901413165e-3;

function ecef([lon, lat]: LonLat, height: number): ScenePoint {
  const a = lon * radians, b = lat * radians;
  const sin = Math.sin(b);
  const radius = 6378137 / Math.sqrt(1 - eccentricitySquared * sin * sin);
  return [(radius + height) * Math.cos(b) * Math.cos(a),
    (radius + height) * Math.cos(b) * Math.sin(a),
    (radius * (1 - eccentricitySquared) + height) * sin];
}

/** WGS84 geodetic → ECEF → local ENU → Three.js (E, U, -N), in meters. */
export function localFrame(origin: LonLat) {
  const [x0, y0, z0] = ecef(origin, 0);
  const [a, b] = origin.map(value => value * radians);
  const sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
  return (point: LonLat, height = 0): ScenePoint => {
    const [px, py, pz] = ecef(point, height);
    const x = px - x0, y = py - y0, z = pz - z0;
    return [-sa*x + ca*y, cb*ca*x + cb*sa*y + sb*z, sb*ca*x + sb*sa*y - cb*z];
  };
}
