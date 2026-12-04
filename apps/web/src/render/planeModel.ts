import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const families = [
  { length: 42, span: 36, radius: 2.15, sweep: 10, accent: '#bc684a' },
  { length: 61, span: 55, radius: 3.1, sweep: 14, accent: '#4e8286' },
  { length: 32, span: 27, radius: 1.65, sweep: 7, accent: '#e1ae53' },
];

function buildPlane(spec: (typeof families)[number]) {
  const { length, span, radius, sweep, accent } = spec;
  const parts: T.BufferGeometry[] = [];
  function add(source: T.BufferGeometry, color: string) {
    const g = source.index ? source.toNonIndexed() : source;
    if (g !== source) source.dispose();
    const count = g.attributes.position.count;
    const c = new T.Color(color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set([c.r,c.g,c.b], i * 3);
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    g.deleteAttribute('uv');
    parts.push(g);
  }

  const white = '#f8eedb';
  add(new T.CapsuleGeometry(radius, length-2*radius, 3, 9).rotateX(Math.PI/2)
    .translate(0,radius+1.05,0), white);

  const half = span / 2;
  const wing = new T.Shape([
    new T.Vector2(-radius, -3), new T.Vector2(-half, sweep-1), new T.Vector2(-half, sweep+2),
    new T.Vector2(-radius, 9), new T.Vector2(radius, 9), new T.Vector2(half, sweep+2),
    new T.Vector2(half, sweep-1), new T.Vector2(radius, -3),
  ]);
  add(new T.ExtrudeGeometry(wing,{bevelEnabled:false,depth:.8}).rotateX(-Math.PI/2)
    .translate(0,2.3,0), '#d2d7cb');
  for (const sign of [-1,1]) {
    const x = sign * span*.22;
    add(new T.CapsuleGeometry(radius*.63,radius*1.7,2,7).rotateX(Math.PI/2).translate(x,1.95,-2),
      '#ddd9c6');
    add(new T.CylinderGeometry(radius*.45,radius*.45,.35,8).rotateX(Math.PI/2)
      .translate(x,1.95,radius*1.32-2),'#4e5b59');
    add(new T.BoxGeometry(2.7,.5,2.6).translate(sign*(half-.9),3.05,-sweep), accent);
  }
  const stabilizer = new T.Shape([
    new T.Vector2(-span*.16, length*.43), new T.Vector2(-2, length*.29),
    new T.Vector2(2, length*.29),new T.Vector2(span*.16,length*.43),
    new T.Vector2(span*.16,length*.47),new T.Vector2(-span*.16,length*.47),
  ]);
  add(new T.ExtrudeGeometry(stabilizer,{bevelEnabled:false,depth:.63}).rotateX(-Math.PI/2)
    .translate(0, radius*1.8, 0), white);
  const tail = new T.Shape([
    new T.Vector2(length*.31, 0),new T.Vector2(length*.44, length*.17),
    new T.Vector2(length*.51,length*.17),new T.Vector2(length*.48,0),
  ]);
  add(new T.ExtrudeGeometry(tail,{bevelEnabled:false,depth:.72}).rotateY(Math.PI/2)
    .translate(-.36,radius*1.7,0),accent);
  add(new T.SphereGeometry(radius*.84, 8, 5).scale(.91,.48,1)
    .translate(0, radius*1.83,length*.413),'#405a66');

  const plane = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return plane;
}

export const planeModels = families.map(buildPlane);

/** Neutral silhouette for unknown equipment, sized for a crowded overview. */
function buildObservedPlane() {
  const wing = new T.Shape([
    new T.Vector2(-18, 6), new T.Vector2(-1, -4), new T.Vector2(1, -4), new T.Vector2(18, 6),
    new T.Vector2(18, 8), new T.Vector2(1, 4), new T.Vector2(-1, 4), new T.Vector2(-18, 8),
  ]);
  const parts = [
    new T.CapsuleGeometry(2.2, 35, 1, 5).rotateX(Math.PI / 2).translate(0, 3, 0),
    new T.ShapeGeometry(wing).rotateX(Math.PI / 2).translate(0, 2.5, 0),
    new T.PlaneGeometry(13, 3.5).rotateX(-Math.PI / 2).translate(0, 3.5, 14),
    new T.PlaneGeometry(5, 6).rotateY(Math.PI / 2).translate(0, 5, 15),
  ];
  const unindexed = parts.map(part => part.index ? part.toNonIndexed() : part);
  const geometry = mergeGeometries(unindexed);
  for (const part of new Set([...parts, ...unindexed])) part.dispose();
  return geometry;
}

export const observedPlane = buildObservedPlane();
