import * as T from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { localFrame, type LonLat } from '../../../../packages/geo/enu';
import type { Airport, Layer } from '../geo/airport';
import { detailBuilder } from './terminalDetail';

const palettes: Record<Layer, string> = {
  land: '#829071', park: '#708761', apron: '#c8bdab', terminal: '#d4c9b3',
  building: '#9b9e8b', tower: '#d8cdb3', road: '#888b79', taxi: '#7e7f75',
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
      const light = flat.attributes.normal.getY(i) > .5 ? 1 : .74;
      colors.set([base.r * light, base.g * light, base.b * light], i * 3);
    }
    flat.setAttribute('color', new T.BufferAttribute(colors, 3));
    const batch = batches.get(bucket) ?? [];
    batch.push(flat);
    batches.set(bucket, batch);
  }

  const aprons = airport.features.filter(feature => feature.layer === 'apron')
    .map(feature => feature.coordinates.map(ring => ring.map(planar)));
  const lights = { runway: [] as number[], taxi: [] as number[], terminal: [] as number[] };
  const detail = detailBuilder(add, aprons, (point, y) => lights.terminal.push(point.x, y, -point.y));
  for (const feature of airport.features) {
    const rings = feature.coordinates.map(points => points.map(planar));
    const points = rings[0];
    const peripheral = points[0].lengthSq() > 2250 ** 2;
    if (peripheral && feature.layer === 'road' && (feature.width ?? 0) < (lowQuality ? 8 : 6)) continue;
    if (peripheral && feature.layer === 'building' && (feature.height ?? 0) < (lowQuality ? 18 : 8)) continue;
    if (feature.layer === 'taxi' || feature.layer === 'road') {
      const taxi = feature.layer === 'taxi';
      const width = feature.width ?? 5;
      let nextLamp = 10;
      for (let i = 1; i < points.length; i++) {
        const a = points[i-1], b = points[i];
        if (a.distanceToSquared(b) < 0.01) continue;
        add(stripe(a, b, width, taxi ? 2.3 : 1.3), palettes[feature.layer]);
        if (taxi) {
          add(stripe(a, b, .85, 2.4), '#b9a266');
          const length = a.distanceTo(b);
          const across = new T.Vector2(a.y - b.y, b.x - a.x).normalize();
          for (; nextLamp < length; nextLamp += lowQuality ? 47 : 35) {
            const center = a.clone().lerp(b, nextLamp / length);
            for (const side of [-1, 1]) {
              const lamp = center.clone().addScaledVector(across, side * (width / 2 + 1));
              lights.taxi.push(lamp.x, 3.25, -lamp.y);
            }
          }
          nextLamp -= length;
        }
      }
      const joint = new T.CircleGeometry(width / 2, lowQuality ? 5 : 7).rotateX(-Math.PI / 2);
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
      const red = feature.name === 'Terminal E';
      const height = layer === 'terminal' ? (red ? 34 : 26) : feature.height ?? 9;
      if (!peripheral || layer === 'terminal' || layer === 'tower') {
        const shift = layer === 'terminal' || layer === 'tower' ? 25 : 6;
        const shadow = rings.map(ring => ring.map(point => point.clone().add(new T.Vector2(shift, -shift*.65))));
        add(polygon(shadow, 2.54), layer === 'terminal' || layer === 'tower' ? '#838779' : '#7c8270', 'ground');
        if (layer === 'terminal' || layer === 'tower') {
          const core = rings.map(ring => ring.map(point => point.clone().add(new T.Vector2(14, -9))));
          add(polygon(core, 2.57), '#747a6f', 'ground');
        }
      }
      if (layer === 'tower') {
        detail.tower(points);
      } else {
        const material = red ? '#b8a593' : palettes[layer];
        add(polygon(rings, 2.7, height), material, 'structures', tone);
        if (layer === 'terminal') {
          add(polygon(rings, height + 2.73), red ? '#b64937' : '#e1d4ba', 'structures');
          detail.terminal(points, height + 2.7, red, lowQuality);
        }
      }
    }
  }

  for (const runway of airport.runways) {
    const [start, end] = runway.ends.map(edge => planar(edge.point));
    const direction = end.clone().sub(start).normalize();
    const length = start.distanceTo(end);
    const across = new T.Vector2(-direction.y, direction.x);
    const at = (along: number, side = 0) => start.clone().addScaledVector(direction, along).addScaledVector(across, side);
    const width = runway.widthM;
    add(stripe(start, end, width + 10, 2.85), '#a4a18b');
    add(stripe(start, end, width, 3), '#4d5456');
    for (const side of [-1, 1]) {
      add(stripe(at(5, side*(width/2-1.5)),at(length-5,side*(width/2-1.5)),.8,3.1), '#dbd8c7');
      if (runway.lit) for (let s = 30; s < length; s += 57) {
        const point = at(s, side*(width/2+2));
        lights.runway.push(point.x, 4, -point.y);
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
  const lightGeometry = (positions: number[]) => new T.BufferGeometry()
    .setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  const geometry = Array.from(batches, ([name, batch]) => {
    const merged = mergeGeometries(batch);
    batch.forEach(item => item.dispose());
    const indexed = mergeVertices(merged, .0001);
    merged.dispose();
    return { name, geometry: indexed };
  });
  return { geometry, lights: { runway: lightGeometry(lights.runway), taxi: lightGeometry(lights.taxi),
    terminal: lightGeometry(lights.terminal) } };
}
