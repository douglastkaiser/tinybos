import * as T from 'three';

type Add = (geometry: T.BufferGeometry, color: string, bucket?: string, tone?: number) => void;

export function detailBuilder(add: Add, apronRings: T.Vector2[][][], lamp: (point: T.Vector2, y: number) => void) {
  function box(center: T.Vector2, y: number, width: number, height: number, depth: number,
    angle: number, color: string, bucket = 'structures') {
    add(new T.BoxGeometry(width, height, depth).rotateY(angle).translate(center.x, y, -center.y), color, bucket);
  }

  function inside(point: T.Vector2, ring: T.Vector2[]) {
    let contained = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) contained = !contained;
    }
    return contained;
  }

  const onApron = (point: T.Vector2) => apronRings.some(([outline, ...holes]) =>
    inside(point, outline) && !holes.some(hole => inside(point, hole)));

  function terminal(points: T.Vector2[], height: number, red: boolean, low: boolean) {
    const winding = T.ShapeUtils.area(points) > 0 ? 1 : -1;
    let remainingBridges = red ? 8 : 4;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1], to = points[i];
      const vector = to.clone().sub(from);
      const length = vector.length();
      if (length < 9) continue;
      const unit = vector.multiplyScalar(1 / length);
      const outward = new T.Vector2(unit.y, -unit.x).multiplyScalar(winding);
      const angle = Math.atan2(unit.y, unit.x);
      const midpoint = from.clone().lerp(to, .5).addScaledVector(outward, .7);
      box(midpoint, height * .68, length - 2, red ? 5.0 : 4.0, 1.6, angle, red ? '#527884' : '#59747a');
      const count = Math.max(1, Math.floor(length / (low ? 22 : 13)));
      for (let window = 1; window <= count; window++) {
        const point = from.clone().lerp(to, window / (count + 1)).addScaledVector(outward, 1.8);
        lamp(point, height * .68);
      }
      box(midpoint, height - .5, length - .3, 2.3, 3.4, angle, red ? '#7f332b' : '#a09983');
      if (red && length > 23) {
        const inner = midpoint.clone().addScaledVector(outward, -5);
        if (inside(inner, points)) box(inner, height + .6, length * .79, 1.2, 2.3, angle, '#d07554');
      }
      if (!low && length > 38) {
        const count = Math.floor(length / 12);
        for (let mullion = 1; mullion <= count; mullion++) {
          const point = from.clone().lerp(to, mullion / (count + 1)).addScaledVector(outward, 1.2);
          box(point, height * .68, .85, red ? 5.2 : 4.2, 1.3, angle, '#d6c8ad');
        }
      }
      if (remainingBridges === 0 || length < 39 || (i % 3 !== 0 && !red)) continue;
      const bridgeEnd = midpoint.clone().addScaledVector(outward, 22);
      if (!onApron(bridgeEnd) || !onApron(midpoint.clone().addScaledVector(outward, 32))) continue;
      remainingBridges--;
      box(midpoint.clone().addScaledVector(outward, 11), 9.5, 6.4, 4.0, 22, angle + .18, '#e3d7bc');
      box(bridgeEnd, 9, 8.4, 5.2, 8, angle + .32, '#acb4a6');
      box(bridgeEnd, 4.9, 2.8, 6.1, 2.8, angle, '#837e70');
      const stand = midpoint.clone().addScaledVector(outward, 42);
      if (!onApron(stand)) continue;
      box(stand, 1.78, .85, .06, 34, angle, '#bc943c', 'ground');
      box(stand.clone().addScaledVector(outward, 17), 1.79, 18, .07, .8, angle, '#efe1b4', 'ground');
      const tug = stand.clone().addScaledVector(unit, 11);
      if (!onApron(tug)) continue;
      box(tug, 2.6, 5.2, 1.5, 8.3, angle, '#535b53');
      box(tug, 3.8, 4.5, 2.5, 7.8, angle, '#d4a33d');
      if (!low && i % 2 === 0) {
        const mast = tug.clone().addScaledVector(unit, 7);
        if (!onApron(mast)) continue;
        add(new T.CylinderGeometry(.55,.8,23,6).translate(mast.x, 13.3, -mast.y), '#697773', 'structures');
        box(mast, 25, 8, 1.8, 2, angle, '#e5d9a6');
      }
    }
  }

  function tower(points: T.Vector2[]) {
    const bounds = new T.Box2().setFromPoints(points);
    const center = bounds.getCenter(new T.Vector2());
    const radius = Math.min(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y) / 2;
    add(new T.CylinderGeometry(radius * .56,radius * .82,57,8).translate(center.x,31,-center.y),
      '#d3c8ad','structures');
    add(new T.CylinderGeometry(radius * 1.08,radius * .64,6,8).translate(center.x,63,-center.y),
      '#9c9b85','structures');
    add(new T.CylinderGeometry(radius * .93,radius * 1.06,7,8).translate(center.x,69,-center.y),
      '#4d707a','structures');
    add(new T.CylinderGeometry(radius * .94,radius * 1.07,2.6,8).translate(center.x,73.6,-center.y),
      '#f1e3c6','structures');
    box(center, 79, 1.1, 10, 1.1, 0, '#586966');
    box(center, 84, 1.7, 1.6, 1.7, 0, '#ea7052');
  }

  return { terminal, tower };
}
