import * as T from 'three';
import type { BatchKind } from '../geo/meshFormat';

type Add = (geometry: T.BufferGeometry, color: string, bucket?: BatchKind, tone?: number) => void;

export function detailBuilder(add: Add, apronRings: T.Vector2[][][], lamp: (point: T.Vector2, y: number) => void) {
  function box(center: T.Vector2, y: number, width: number, height: number, depth: number,
    angle: number, color: string, bucket: BatchKind = 'structures') {
    add(new T.BoxGeometry(width, height, depth).rotateY(angle).translate(center.x, y, -center.y), color, bucket);
  }

  function cylinder(center: T.Vector2, y: number, top: number, bottom: number, height: number,
    color: string, sides = 10, angle = 0) {
    add(new T.CylinderGeometry(top, bottom, height, sides).rotateY(angle).translate(center.x, y, -center.y), color, 'structures');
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

  function pane(center: T.Vector2, y: number, width: number, height: number, angle: number, color: string) {
    add(new T.PlaneGeometry(width, height).rotateY(angle).translate(center.x, y, -center.y), color, 'glazing');
  }

  function rampLight(center: T.Vector2, angle: number) {
    cylinder(center, 11, .32, .56, 19, '#657474', 6);
    box(center, 20.6, 4, .65, 1.25, angle, '#c8b998');
    lamp(center, 20.7);
    const pool = new T.CircleGeometry(1, 20);
    const colors = new Float32Array(pool.attributes.position.count * 3);
    colors.set([1, 1, 1]);
    pool.setAttribute('color', new T.BufferAttribute(colors, 3));
    add(pool.scale(35, 29, 1).rotateX(-Math.PI / 2).rotateY(angle)
      .translate(center.x, 1.96, -center.y), '#ffffff', 'apronGlow');
  }

  function terminal(points: T.Vector2[], height: number, red: boolean, low: boolean) {
    const winding = T.ShapeUtils.area(points) > 0 ? 1 : -1;
    let remainingBridges = red ? 8 : 5;
    let roofUnits = low ? 3 : 7;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1], to = points[i];
      const vector = to.clone().sub(from);
      const length = vector.length();
      if (length < 9) continue;
      const unit = vector.multiplyScalar(1 / length);
      const outward = new T.Vector2(unit.y, -unit.x).multiplyScalar(winding);
      const angle = Math.atan2(unit.y, unit.x);
      const midpoint = from.clone().lerp(to, .5).addScaledVector(outward, .65);
      const glassY = height * .62;
      const glassHeight = red ? 8.6 : 6.2;
      box(midpoint, glassY, length - .7, glassHeight, 1.5, angle, '#476167');
      box(midpoint, glassY + glassHeight / 2 + .55, length - .3, 1.15, 2.7, angle, red ? '#a85d4e' : '#d9cfbb');
      box(midpoint, glassY - glassHeight / 2, length - .3, .9, 2, angle, '#aca498');
      const count = Math.max(1, Math.floor(length / (low ? 13 : 8)));
      for (let window = 0; window < count; window++) {
        if ((window + i * 3) % 11 === 2) continue;
        const point = from.clone().lerp(to, (window + .5) / count).addScaledVector(outward, 1.47);
        const color = (window + i) % 5 === 0 ? '#c58859' : (window + i) % 4 === 0 ? '#e9d7af' : '#f9ba74';
        pane(point, glassY, (length / count) - 1.03, glassHeight - 1.4, angle + (winding < 0 ? Math.PI : 0), color);
      }

      if (!red && roofUnits > 0 && length >= 54) {
        const core = midpoint.clone().addScaledVector(outward, -18);
        const fits = [-1, 1].every(side => [-1, 1].every(edge =>
          inside(core.clone().addScaledVector(unit, side * 14).addScaledVector(outward, edge * 6), points)));
        if (fits) {
          roofUnits--;
          box(core, height + 4.2, 27, 3.5, 10.8, angle, '#828e89');
          box(core, height + 6.35, 29, .8, 12.1, angle, '#d8d9c8');
          for (const offset of [-8, 0, 8]) {
            cylinder(core.clone().addScaledVector(unit, offset), height + 7.1, 2, 2, 1.4, '#667676', 6);
          }
        }
      }

      if (remainingBridges === 0 || length < 34 || (i % 2 !== 0 && !red)) continue;
      const at = (forward: number, across = 0) => midpoint.clone().addScaledVector(outward, forward).addScaledVector(unit, across);
      if (![at(23, 5), at(23, -5), at(34)].every(onApron)) continue;
      remainingBridges--;
      box(at(2.8), 10.6, 8.8, 5.3, 6.8, angle, '#a5aaa1');
      box(at(12, 1.4), 10.1, 5.1, 3.7, 22, angle + winding * .15, '#c8c8ba');
      box(at(12, 1.4), 12.25, 5.25, .65, 22, angle + winding * .15, '#e2d8bd');
      box(at(24, 2.7), 9.9, 7.1, 4.6, 7, angle + winding * .31, '#6f8689');
      box(at(27, 3.5), 9.7, 5.5, 4.2, 2.2, angle + winding * .31, '#505d5e');
      box(at(22, 2.4), 5.7, 2.2, 6.1, 2.4, angle, '#686d66');
      box(at(22, 2.4), 2.8, 4.7, 1.7, 2.4, angle, '#4b5555');
      lamp(at(7), 12.6);

      if (![at(38), at(63), at(46, -9), at(46, 9)].every(onApron)) continue;
      box(at(46), 1.78, .82, .06, 34, angle, '#9d772c', 'ground');
      box(at(45), 1.87, 17, .07, .76, angle, '#eee0bb', 'ground');
      for (const side of [-1, 1]) {
        box(at(37, 9 * side), 1.85, .62, .07, 11, angle + side * winding * .66, '#eaddb9', 'ground');
      }

      const tug = at(34, 10);
      if (!onApron(tug)) continue;
      if (remainingBridges % 3 === 1 && onApron(at(17, 14))) rampLight(at(17, 14), angle);
      box(tug, 2.45, 3.8, 1.4, 6, angle, '#48504c');
      box(at(32.7, 10), 3.5, 3.4, 1.4, 3.2, angle, '#dcab58');
      box(at(32.3, 10), 4.35, 2.9, 1, 1.85, angle, '#52666c');
      box(at(32.3, 10), 4.96, 3.2, .25, 2.05, angle, '#ead8a8');
      if (!low && i % 2 === 0 && [at(39, 12), at(43, 12)].every(onApron)) {
        for (const forward of [39, 43]) {
          box(at(forward, 12), 2.55, 2, 1.6, 3, angle, '#728584');
          box(at(forward, 12), 3.39, 2.1, .2, 3.1, angle, '#d4cdb5');
        }
      }
    }
  }

  function longAxis(points: T.Vector2[]) {
    let direction = new T.Vector2(1, 0);
    for (let i = 1; i < points.length; i++) {
      const edge = points[i].clone().sub(points[i - 1]);
      if (edge.lengthSq() > direction.lengthSq()) direction = edge;
    }
    return direction.normalize();
  }

  function tower(points: T.Vector2[]) {
    const bounds = new T.Box2().setFromPoints(points);
    const center = bounds.getCenter(new T.Vector2());
    const axis = longAxis(points);
    const angle = Math.atan2(axis.y, axis.x);
    for (const side of [-1, 1]) {
      const pylon = center.clone().addScaledVector(axis, side * 7.7);
      cylinder(pylon, 39, 4.7, 5.2, 73, '#c7c0ac');
      cylinder(pylon, 6.1, 5.4, 5.5, 7, '#ada692');
    }
    box(center, 63, 24, 12, 11, angle, '#b5aa93');
    box(center, 65, 24.35, 3.1, 11.5, angle, '#506a72');
    box(center, 70.6, 27, 2.6, 14.5, angle, '#d5cbb7');
    box(center, 73.15, 25.5, 3.3, 13.1, angle, '#556d76');
    cylinder(center, 78.3, 9.3, 10.4, 6.2, '#3a585f', 8, angle);
    cylinder(center, 82.2, 10.1, 10.8, 1.8, '#ded5bf', 8, angle);
    cylinder(center, 85.1, .48, .7, 5, '#627373', 6);
    lamp(center, 87.85);
    for (const sign of [-1, 1]) {
      const cross = new T.Vector2(axis.y, -axis.x);
      pane(center.clone().addScaledVector(cross, sign * 6.58), 73.25, 21, 1.8, angle + (sign === 1 ? 0 : Math.PI), '#e6bd90');
    }
  }

  function customHouse(points: T.Vector2[], top: number) {
    const center = new T.Box2().setFromPoints(points).getCenter(new T.Vector2());
    const axis = longAxis(points);
    const across = new T.Vector2(axis.y, -axis.x);
    const angle = Math.atan2(axis.y, axis.x);
    const stone = '#c7b8a1';
    box(center, top - 41, 33, 3, 27, angle, '#a4917c');
    box(center, top - 31, 25, 22, 23, angle, stone);
    box(center, top - 18, 28, 4, 25, angle, '#ece0c5');
    cylinder(center, top - 8, .8, 16.2, 16, '#a4a493', 4, angle + Math.PI / 4);
    for (const [direction, face, distance] of [
      [across, angle, 11.6], [across.clone().negate(), angle + Math.PI, 11.6],
      [axis, angle + Math.PI / 2, 12.6], [axis.clone().negate(), angle - Math.PI / 2, 12.6],
    ] as const) {
      const dial = center.clone().addScaledVector(direction, distance);
      add(new T.CircleGeometry(3.3, 12).rotateY(face).translate(dial.x, top - 29, -dial.y), '#445653', 'structures');
      const hand = dial.clone().addScaledVector(direction, .14);
      pane(hand, top - 28.3, .48, 1.9, face, '#fff2c5');
    }
  }

  function hangar(points: T.Vector2[], top: number) {
    const axis = longAxis(points);
    const angle = Math.atan2(axis.y, axis.x);
    const length = Math.max(...points.map(point => point.dot(axis))) - Math.min(...points.map(point => point.dot(axis)));
    const center = new T.Box2().setFromPoints(points).getCenter(new T.Vector2());
    const across = new T.Vector2(axis.y, -axis.x);
    for (const offset of [-.28, 0, .28]) {
      const point = center.clone().addScaledVector(axis, offset * length);
      if (inside(point, points) && [-8, 8].every(side => inside(point.clone().addScaledVector(across, side), points))) {
        box(point, top + .6, 3.4, 1.2, 15, angle, '#869c9e');
      }
    }
  }

  return { terminal, tower, customHouse, hangar };
}
