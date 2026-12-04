import type { AircraftProvider } from '../../../../packages/contracts/aircraft';
import { localFrame, type LonLat, type ScenePoint } from '../../../../packages/geo/enu';
import type { Airport } from '../geo/airport';

export function demoProvider(airport: Airport): AircraftProvider {
  const project = localFrame(airport.origin);
  const routes = airport.runways.slice(0, 4).map((runway, index) => {
    const [a, b] = runway.ends.map(end => project(end.point as unknown as LonLat));
    return { a, b, index, id: 'BOS ' + (201 + index * 17) };
  });
  const taxi = airport.features.filter(feature => feature.layer === 'taxi')
    .map(feature => feature.coordinates[0].map(point => project(point as unknown as LonLat)))
    .map(points => {
      const distances = [0];
      for (let i=1; i<points.length; i++) {
        distances.push(distances[i-1] + Math.hypot(points[i][0]-points[i-1][0], points[i][2]-points[i-1][2]));
      }
      return { points, distances, length: distances.at(-1) ?? 0 };
    }).filter(route => route.length > 400).sort((a,b) => b.length-a.length).slice(0, 4);
  const ids = [...routes.map(route => route.id), ...taxi.map((_, i) => 'BOS ' + (510 + i*7))];

  return {
    ids,
    sample(id, elapsedSeconds) {
      const index = ids.indexOf(id);
      if (index < 0 || !Number.isFinite(elapsedSeconds)) return;
      let a: ScenePoint, b: ScenePoint, alpha: number, altitudeM = 0, speedMps: number;
      if (index < routes.length) {
        const route = routes[index];
        const phase = ((elapsedSeconds / 126 + index * .24 + .09) % 1 + 1) % 1;
        a = route.a; b = route.b;
        alpha = phase * 4.2 - 1.6;
        altitudeM = Math.max(0, -alpha, alpha - 1) * 330;
        speedMps = Math.hypot(b[0]-a[0],b[2]-a[2]) * 4.2 / 126;
      } else {
        const route = taxi[index-routes.length];
        speedMps = 11;
        const phase = ((elapsedSeconds * speedMps + index * 100) % (route.length*2) + route.length*2) % (route.length*2);
        const backward = phase > route.length;
        const distance = backward ? route.length*2-phase : phase;
        const end = route.distances.findIndex((value, i) => i > 0 && value >= distance);
        a = route.points[end-1]; b = route.points[end];
        alpha = (distance-route.distances[end-1]) / (route.distances[end]-route.distances[end-1]);
        if (backward) { [a, b] = [b, a]; alpha = 1-alpha; }
      }
      const position: ScenePoint = [a[0] + (b[0]-a[0])*alpha, 4 + altitudeM*.27, a[2]+(b[2]-a[2])*alpha];
      return { id, callsign: id, position, headingRad: Math.atan2(b[0]-a[0], b[2]-a[2]),
        altitudeM, speedMps, source: 'synthetic' };
    },
  };
}
