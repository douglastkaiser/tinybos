import * as T from 'three';

// Work in the footprint's horizontal plane so the roof and facade share an edge
// at every rise, including the small sections along the curved concourse.
export function terminalRoof(rings: T.Vector2[][], base: number, red: boolean) {
  const bounds = new T.Box2().setFromPoints(rings[0]);
  const width = bounds.max.x - bounds.min.x;
  const breaks = [0, .30, .52, .71, 1].map(fraction => bounds.min.x + width * fraction);
  const rises = red ? [0, 1.5, 13, 9, 1] : [0, 3.5, 5, 2.5, 0];
  const shape = new T.Shape(rings[0]);
  for (const hole of rings.slice(1)) shape.holes.push(new T.Path(hole));
  const roof = new T.ShapeGeometry(shape);
  const points = roof.attributes.position;
  const indices = roof.index!;
  const colors = red ? ['#ad473f', '#c55245', '#b04840', '#983c36']
    : ['#c6c9bf', '#e0dfd0', '#d2d3c6', '#bfc3b8'];

  function clip(polygon: T.Vector2[], x: number, keepRight: boolean) {
    return polygon.flatMap((point, i) => {
      const previous = polygon[(i + polygon.length - 1) % polygon.length];
      const inside = keepRight ? point.x >= x : point.x <= x;
      const wasInside = keepRight ? previous.x >= x : previous.x <= x;
      const crossing = inside === wasInside ? [] : [
        new T.Vector2(x, T.MathUtils.lerp(previous.y, point.y, (x - previous.x) / (point.x - previous.x))),
      ];
      if (inside) crossing.push(point);
      return crossing;
    });
  }

  function geometry(positions: number[]) {
    const mesh = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    mesh.computeVertexNormals();
    return mesh;
  }

  const results: { geometry: T.BufferGeometry; color: string }[] = [];
  const fascia: number[] = [];
  for (let band = 0; band < rises.length - 1; band++) {
    const left = breaks[band], right = breaks[band + 1];
    const rise = (x: number) => base + T.MathUtils.lerp(rises[band], rises[band + 1], (x - left) / (right - left));
    const cap: number[] = [];
    for (let i = 0; i < indices.count; i += 3) {
      const triangle = [0, 1, 2].map(offset => {
        const index = indices.getX(i + offset);
        return new T.Vector2(points.getX(index), points.getY(index));
      });
      const sliced = clip(clip(triangle, left, true), right, false);
      for (let j = 1; j < sliced.length - 1; j++) {
        for (const { x, y } of [sliced[0], sliced[j], sliced[j + 1]]) cap.push(x, rise(x), -y);
      }
    }
    for (const [index, source] of rings.entries()) {
      const reverse = T.ShapeUtils.isClockWise(source) === (index === 0);
      const ring = reverse ? [...source].reverse() : source;
      for (let i = 1; i < ring.length; i++) {
        const from = ring[i - 1], to = ring[i];
        const minX = Math.min(from.x, to.x), maxX = Math.max(from.x, to.x);
        if (minX >= right || maxX < left) continue;
        const a = from.clone(), b = to.clone();
        if (from.x !== to.x) {
          a.lerp(to, (T.MathUtils.clamp(from.x, left, right) - from.x) / (to.x - from.x));
          b.lerp(from, (T.MathUtils.clamp(to.x, left, right) - to.x) / (from.x - to.x));
        }
        const bottom = base - 2.3;
        fascia.push(a.x, bottom, -a.y, b.x, bottom, -b.y, b.x, rise(b.x), -b.y,
          a.x, bottom, -a.y, b.x, rise(b.x), -b.y, a.x, rise(a.x), -a.y);
      }
    }
    if (cap.length) results.push({ geometry: geometry(cap), color: colors[band] });
  }
  roof.dispose();
  results.push({ geometry: geometry(fascia), color: red ? '#823d36' : '#999d92' });
  return results;
}
