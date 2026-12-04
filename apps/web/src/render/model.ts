import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localFrame, type LonLat } from '../../../../packages/geo/enu';
import type { Airport, Layer } from '../geo/airport';

const palettes: Record<Layer, string> = {
  land: '#839071', park: '#718564', apron: '#bdb7a7', terminal: '#c4c1ac',
  building: '#a39d87', tower: '#d8cdb3', road: '#817e73', taxi: '#797974',
};

function polygon(rings: T.Vector2[][], height: number, depth = 0) {
  const shape = new T.Shape(rings[0]);
  for (const hole of rings.slice(1)) shape.holes.push(new T.Path(hole));
  const geometry = depth
    ? new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 })
    : new T.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2).translate(0, height, 0);
  return geometry;
}

function stripe(a: T.Vector2, b: T.Vector2, width: number, height: number) {
  const offset = b.clone().sub(a).normalize();
  offset.set(-offset.y, offset.x).multiplyScalar(width / 2);
  return polygon([[a.clone().add(offset), b.clone().add(offset),
    b.clone().sub(offset), a.clone().sub(offset)]], height);
}

export function airportModel(airport: Airport, lowQuality: boolean) {
  const project = localFrame(airport.origin);
  const planar = ([lon, lat]: number[]) => {
    const [x,,z] = project([lon,lat] as LonLat);
    return new T.Vector2(x, -z);
  };
  const batches = new Map<string, T.BufferGeometry[]>();
  function add(geometry: T.BufferGeometry, color: string, bucket = 'ground', tone = 1) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (geometry !== flat) geometry.dispose();
    flat.deleteAttribute('uv');
    const base = new T.Color(color).multiplyScalar(tone);
    const colors = new Float32Array(flat.attributes.position.count * 3);
    for (let i = 0; i < flat.attributes.position.count; i++) {
      const light = flat.attributes.normal.getY(i) > .5 ? 1 : .58;
      colors.set([base.r * light, base.g * light, base.b * light], i * 3);
    }
    flat.setAttribute('color', new T.BufferAttribute(colors, 3));
    const batch = batches.get(bucket) ?? [];
    batch.push(flat);
    batches.set(bucket, batch);
  }

  for (const feature of airport.features) {
    const rings = feature.coordinates.map(points => points.map(planar));
    const points = rings[0];
    if (lowQuality && points[0].lengthSq() > 2100 ** 2) {
      if (feature.layer === 'road' && (feature.width ?? 0) < 8) continue;
      if (feature.layer === 'building' && (feature.height ?? 0) < 15) continue;
    }
    if (feature.layer === 'taxi' || feature.layer === 'road') {
      const taxi = feature.layer === 'taxi';
      const width = feature.width ?? 5;
      for (let i = 1; i < points.length; i++) {
        const a = points[i-1], b = points[i];
        if (a.distanceToSquared(b) < 0.01) continue;
        add(stripe(a, b, width, taxi ? 2.3 : 1.3), palettes[feature.layer]);
        if (taxi) add(stripe(a, b, .85, 2.4), '#b9a266');
      }
      const joint = new T.CircleGeometry(width / 2, 8).rotateX(-Math.PI / 2);
      for (const point of taxi ? points.slice(1, -1) : []) {
        add(joint.clone().translate(point.x, taxi ? 2.3 : 1.3, -point.y), palettes[feature.layer]);
      }
      joint.dispose();
      continue;
    }
    const { layer } = feature;
    const tone = 0.83 + (Number(feature.id.split('/')[1]) % 19) / 64;
    if (layer === 'land') {
      add(polygon(rings, -7, 7), palettes.land);
    } else if (layer === 'apron' || layer === 'park') {
      add(polygon(rings, layer === 'park' ? .5 : 1.6), palettes[layer], 'ground', tone);
    } else {
      const height = layer === 'terminal' ? 22 : layer === 'tower' ? 60 : feature.height ?? 9;
      const color = layer === 'terminal' && feature.name === 'Terminal E' ? '#a45143' : palettes[layer];
      const shadow = rings.map(ring => ring.map(point => point.clone().add(new T.Vector2(8, -7))));
      add(polygon(shadow, 2.6), '#777668', 'ground');
      add(polygon(rings, 2.7, height), color, 'structures', tone);
      if (layer === 'terminal' || layer === 'tower') {
        const bounds = new T.Box2().setFromPoints(points);
        const center = bounds.getCenter(new T.Vector2());
        const scale = layer === 'tower' ? 1.25 : .80;
        const roof = rings.map(ring => ring.map(point => point.clone().sub(center).multiplyScalar(scale).add(center)));
        add(polygon(roof, height + 2.7, layer === 'tower' ? 7 : 3),
          layer === 'tower' ? '#44545a' : color, 'structures', 1.18);
      }
    }
  }

  const lights: number[] = [];
  for (const runway of airport.runways) {
    const [start, end] = runway.ends.map(edge => planar(edge.point));
    const direction = end.clone().sub(start).normalize();
    const length = start.distanceTo(end);
    const across = new T.Vector2(-direction.y, direction.x);
    const at = (along: number, side = 0) => start.clone().addScaledVector(direction, along).addScaledVector(across, side);
    const width = runway.widthM;
    add(stripe(start, end, width + 10, 2.85), '#a4a18b');
    add(stripe(start, end, width, 3), '#43494b');
    for (const side of [-1, 1]) {
      add(stripe(at(5, side*(width/2-1.5)),at(length-5,side*(width/2-1.5)),.8,3.1), '#dbd8c7');
      if (runway.lit) for (let s = 30; s < length; s += 57) {
        const point = at(s, side*(width/2+2));
        lights.push(point.x, 4, -point.y);
      }
    }
    const [first, last] = runway.ends;
    for (const edge of runway.ends) {
      const sign = edge === first ? 1 : -1;
      const threshold = (sign === 1 ? edge.displacedM : length-edge.displacedM) + sign*7;
      const glyphs: Record<string, readonly number[]> = {
        '0':[0,1,2,3,4,5], '1':[1,2], '2':[0,1,6,4,3], '3':[0,1,6,2,3],
        '4':[5,6,1,2], '5':[0,5,6,2,3], '6':[0,5,6,4,2,3], '7':[0,1,2],
        '8':[0,1,2,3,4,5,6], '9':[0,1,2,3,5,6], L:[5,4,3], R:[0,1,5,6,4,2],
      };
      const segments = [[0,0,4,0],[4,0,4,4],[4,4,4,8],[0,8,4,8],[0,4,0,8],[0,0,0,4],[0,4,4,4]];
      for (const [index, digit] of [...edge.id].entries()) {
        const x = (index-.5)*7-2, y = 46 + (index === 2 ? 12 : 0);
        for (const segment of glyphs[digit]) {
          const [a,b,c,d] = segments[segment];
          const side = index === 2 ? -2 : x;
          add(stripe(at(threshold+sign*(y+b),sign*(side+a)),
            at(threshold+sign*(y+d),sign*(side+c)),.8,3.22),'#e2ddc8');
        }
      }
      add(stripe(at(threshold,-width*.43), at(threshold,width*.43), 2, 3.2), '#e2ddc8');
      for (const side of [-3,-2,-1,1,2,3]) {
        add(stripe(at(threshold+sign*5,side*width*.115), at(threshold+sign*30,side*width*.115), 1.7,3.2), '#e2ddc8');
      }
    }
    for (let s = first.displacedM + 65; s < length-last.displacedM-60; s += 60) {
      add(stripe(at(s),at(s+26),.95,3.16), '#d6d3c1');
    }
  }
  const lightGeometry = new T.BufferGeometry();
  lightGeometry.setAttribute('position', new T.Float32BufferAttribute(lights, 3));
  const geometry = Array.from(batches.values(), batch => {
    const merged = mergeGeometries(batch);
    batch.forEach(item => item.dispose());
    return merged;
  });
  return { geometry, lights: lightGeometry };
}
