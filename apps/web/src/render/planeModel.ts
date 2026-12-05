import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { aircraftType, type AircraftFamily } from '../../../../packages/contracts/aircraft-types';

// The common construction uses family proportions, wing/tail profiles and engine placement.
const silhouettes = {
  a220: [38.7, 35.1, 1.75, 8, 2.3, 1.0, 'jet'],
  a320: [37.6, 35.8, 1.98, 8.8, 2.2, .95, 'jet'],
  a321: [44.5, 35.8, 1.98, 8.8, 2.2, .95, 'jet'],
  a330: [63.7, 60.3, 2.82, 16.5, 2.7, .95, 'jet'],
  a350: [66.8, 64.8, 2.99, 19.5, 3.9, 1.02, 'jet'],
  b737: [39.5, 35.8, 1.88, 9.6, 2.8, 1.05, 'jet'],
  b757: [47.3, 38.1, 1.88, 11.8, 1.5, 1.13, 'jet'],
  b767: [54.9, 47.6, 2.52, 13.6, .35, 1.08, 'jet'],
  b777: [73.9, 64.8, 3.10, 20, .45, 1.25, 'jet'],
  b787: [62.8, 60.1, 2.88, 22.5, 1.15, 1.06, 'jet'],
  ejet: [31.7, 26, 1.50, 6.7, 1.4, .86, 'jet'],
  erj: [29.9, 20, 1.22, 4.5, .45, .81, 'rear'],
  atr: [27.2, 27.1, 1.38, 1.9, .10, .72, 'high-twin'],
  dash: [32.8, 28.4, 1.35, 2.2, .10, .91, 'high-twin'],
  twin: [11.1, 13.5, .72, .9, 0, .69, 'low-twin'],
  caravan: [12.7, 15.9, .83, .8, 0, .75, 'single'],
  skyhawk: [8.3, 11, .62, .35, 0, .64, 'single'],
  unknown: [40, 35, 1.95, 10, .15, .95, 'jet'],
} satisfies Record<AircraftFamily | 'unknown', readonly [number, number, number, number, number, number, string]>;

export const aircraftPaints = {
  neutral: ['#e8e3d6', '#7f8b8d', '#a0aeb0'],
  rose: ['#f4eadf', '#a74b53', '#dfb295'],
  teal: ['#eef0e1', '#287879', '#9fcbc0'],
  violet: ['#ece6e2', '#504c86', '#c0a9d0'],
  ochre: ['#f2ebd9', '#a2602d', '#e1bd77'],
  blue: ['#e6eff0', '#356785', '#9bbecf'],
} as const;

export type AircraftPaint = keyof typeof aircraftPaints;
type Point = [number, number, number];
type Silhouette = keyof typeof silhouettes;

function buildPlane(family: Silhouette, paint: AircraftPaint, detailed: boolean) {
  const [length, span, radius, sweep, winglet, fan, kind] = silhouettes[family];
  const [ivory, accent, trim] = aircraftPaints[paint];
  const prop = kind !== 'jet' && kind !== 'rear';
  const highWing = kind === 'high-twin' || kind === 'single';
  const highTail = kind === 'high-twin' || kind === 'rear';
  const parts: T.BufferGeometry[] = [];
  function add(source: T.BufferGeometry, color: string) {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    const tint = new T.Color(color);
    for (let i = 0; i < colors.length; i += 3) colors.set([tint.r, tint.g, tint.b], i);
    geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
    geometry.deleteAttribute('uv');
    parts.push(geometry);
  }

  function panel(points: readonly Point[], color: string) {
    const panel = new T.BufferGeometry()
      .setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3));
    panel.setIndex(points.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]);
    panel.computeVertexNormals();
    add(panel, color);
  }

  const bodyHeight = radius + (prop ? radius * .58 : Math.min(radius * 1.05, 2.5));
  const half = span / 2;
  const nose = length * .5;
  // A long tail cone, shoulder over the windshield and lower, finer nose.
  const noseRise = family === 'b787' || family === 'a350' ? -.36 : family === 'b737' || family === 'b757' ? -.12 : -.24;
  const fullRings = [
    [-.5, .05, .48], [-.44, .37, .31], [-.32, .87, .07], [-.2, 1, 0],
    [.26, 1, 0], [.36, .92, -.02], [.42, .69, -.16], [.475, .39, noseRise], [.5, .055, noseRise - .05],
  ];
  const rings = (detailed ? fullRings : [fullRings[0], fullRings[3], fullRings[4], fullRings[8]]).map(([z, r, rise]) => ({ z: z * length, r: r * radius, y: bodyHeight + rise * radius }));
  const sideCount = detailed ? 10 : 5;
  const body = new T.BufferGeometry();
  const bodyPoints = rings.flatMap(({ z, r, y }) => Array.from({ length: sideCount }, (_, i): Point => {
    const angle = i / sideCount * Math.PI * 2;
    return [Math.cos(angle) * r, y + Math.sin(angle) * r, z];
  }));
  const bodyIndices: number[] = [];
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sideCount; side++) {
      const a = ring * sideCount + side;
      const b = ring * sideCount + (side + 1) % sideCount;
      bodyIndices.push(a, b, b + sideCount, a, b + sideCount, a + sideCount);
    }
  }
  body.setAttribute('position', new T.Float32BufferAttribute(bodyPoints.flat(), 3));
  body.setIndex(bodyIndices);
  body.computeVertexNormals();
  add(body, ivory);
  if (detailed) {
    const colors = parts[0].attributes.color;
    const positions = parts[0].attributes.position;
    const belly = new T.Color(trim);
    for (let i = 0; i < colors.count; i++) {
      if (positions.getY(i) < bodyHeight - radius * .48) colors.setXYZ(i, belly.r, belly.g, belly.b);
    }
  }

  const center = highWing ? bodyHeight + radius * .62 : bodyHeight - radius * .28;
  const dihedral = span * (family === 'b787' || family === 'a350' ? .057 : prop ? .018 : .043);
  const finHeight = length * (kind === 'high-twin' || kind === 'rear' ? .18 : .146);
  for (const sign of [-1, 1]) {
    function mirrored(points: Point[], color: string) {
      const side = points.map(([x, y, z]): Point => [x * sign, y, z]);
      panel(sign < 0 ? side.reverse() : side, color);
    }
    // The upper wing skin sweeps aft. A tapered raised tip catches the light at an oblique angle.
    const root = radius * .65;
    mirrored([[root, center, length * .18], [half, center + dihedral, -sweep],
      [half, center + dihedral, -sweep - 1.8], [root, center, -length * .20]], '#c7ccca');
    if (detailed) {
      mirrored([[root, center - .43, -length * .20], [half, center + dihedral - .25, -sweep - 1.8],
        [half, center + dihedral - .25, -sweep], [root, center - .43, length * .18]], '#9fa9a8');
      mirrored([[root + 1.4, center + .04, -length * .14], [half * .89, center + dihedral - .15, -sweep - .78],
        [half * .89, center + dihedral - .15, -sweep - 1.7], [root + 1.4, center + .04, -length * .185]], '#aab5b3');
      const tip: Point[] = [[half - .7, center + dihedral - .25, -sweep], [half, center + dihedral, -sweep - 1.8],
        [half + .85, center + dihedral + winglet, -sweep - 1.4], [half + .27, center + dihedral + winglet, -sweep - .4]];
      mirrored(tip, accent);
      mirrored([...tip].reverse(), accent);
    }
    const tailZ = -length * .39;
    const tailY = bodyHeight + (highTail ? finHeight * .94 : radius * .38);
    const tailplane: Point[] = [[0, tailY, -length * .28], [0, tailY, -length * .46],
      [span * .18, tailY + .78, tailZ - length * .07], [span * .18, tailY + .78, tailZ]];
    if (detailed) mirrored([...tailplane].reverse(), '#e0ddcd');
    mirrored(tailplane, '#c1c5b8');

    if (kind !== 'single') {
      const inlet = radius * (prop ? .45 : .69 * fan);
      const engineLength = radius * (kind === 'rear' ? 2.9 : prop ? 3.7 : 2.47);
      const x = sign * (kind === 'rear' ? radius * 1.56 : span * (prop ? .235 : .207));
      const engineY = kind === 'rear' ? bodyHeight + radius * .29 : center - radius * (prop ? .30 : .83);
      const engineZ = length * (kind === 'rear' ? -.286 : prop ? .13 : .075);
      add(new T.CylinderGeometry(inlet, inlet * .76, engineLength, detailed ? 10 : 4, 1, true)
        .rotateX(Math.PI / 2).translate(x, engineY, engineZ), accent);
      if (detailed) {
        const inletZ = engineZ + engineLength / 2;
        add(new T.CylinderGeometry(inlet * 1.025, inlet * 1.01, radius * .16, 10, 1, true)
          .rotateX(Math.PI / 2).translate(x, engineY, inletZ), '#e0d8c8');
        add(new T.CircleGeometry(inlet, 10).translate(x, engineY, inletZ - .06), '#33474c');
        if (prop) addPropeller(x, engineY, inletZ + .15, inlet * 3.8);
      }
    }

    if (!detailed) continue;
    // Glazing follows the tapered shoulder and sits above the painted cheatline.
    const cockpit: Point[] = [[radius * .78, bodyHeight + radius * .61, length * .35],
      [radius * .76, bodyHeight + radius * .28, length * .399],
      [radius * .53, bodyHeight + radius * .14, length * .446],
      [radius * .42, bodyHeight + radius * .47, length * .403]];
    mirrored(cockpit.reverse(), '#324b5a');
    for (let z = -length * .285; z < length * .29; z += 1.55) {
      const t = T.MathUtils.smoothstep(z, -.32 * length, -.2 * length);
      const glassX = radius * T.MathUtils.lerp(.875, .963, t);
      const glassY = bodyHeight + radius * .23;
      mirrored([[glassX, glassY - .23, z - .32], [glassX, glassY + .23, z - .32],
        [glassX, glassY + .23, z + .32], [glassX, glassY - .23, z + .32]], '#465959');
    }
    const stripeX = radius * 1.005, stripeY = bodyHeight - .43;
    mirrored([[stripeX, stripeY - .25, -.19 * length], [stripeX, stripeY + .25, -.19 * length],
      [stripeX, stripeY + .25, .255 * length], [stripeX, stripeY - .25, .255 * length]], trim);
  }

  function addPropeller(x: number, y: number, z: number, blade: number) {
    add(new T.SphereGeometry(blade * .15, 8, 4).translate(x, y, z), '#d7c5aa');
    for (const turn of [0, Math.PI / 3, 2 * Math.PI / 3]) {
      add(new T.BoxGeometry(blade * .15, blade * 2, .11).rotateZ(turn).translate(x, y, z), '#33474c');
    }
  }
  if (kind === 'single') {
    if (detailed) addPropeller(0, bodyHeight - radius * .15, nose + .08, radius * 1.9);
    else panel([[0, bodyHeight - radius, nose], [radius * .18, bodyHeight + radius * 1.5, nose],
      [-radius * .18, bodyHeight + radius * 1.5, nose]], accent);
  }
  const fin = new T.Shape([
    new T.Vector2(length * .25, 0), new T.Vector2(length * .42, finHeight),
    new T.Vector2(length * .48, finHeight * .97), new T.Vector2(length * .46, 0),
  ]);
  const stabilizer = detailed ? new T.ExtrudeGeometry(fin, { bevelEnabled: false, depth: radius * .27 })
    : new T.ShapeGeometry(fin);
  add(stabilizer.rotateY(Math.PI / 2).translate(detailed ? -radius * .135 : 0, bodyHeight + radius * .54, 0), accent);
  if (detailed) for (const x of [-radius * .14, radius * .14]) {
    const stripe: Point[] = [[x, bodyHeight + radius * .54 + finHeight * .62, -length * .369],
      [x, bodyHeight + radius * .54 + finHeight * .74, -length * .382],
      [x, bodyHeight + radius * .54 + finHeight * .47, -length * .461],
      [x, bodyHeight + radius * .54 + finHeight * .34, -length * .461]];
    panel(x > 0 ? stripe : stripe.reverse(), trim);
  }

  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  parts.length = 0;

  if (detailed) {
    const wheels = [
      new T.CylinderGeometry(radius * .27, radius * .27, radius * .32, 6)
        .rotateZ(Math.PI / 2).translate(0, .28, length * .32),
      new T.BoxGeometry(.26, 1.7, .29).translate(0, 1.08, length * .32),
      ...[-1, 1].flatMap(sign => [
        new T.CylinderGeometry(radius * .36, radius * .36, radius * .48, 6)
          .rotateZ(Math.PI / 2).translate(sign * radius * 1.4, .35, -length * .09),
        new T.BoxGeometry(.29, center - .5, .31).translate(sign * radius * 1.4, center * .5, -length * .09),
      ]),
    ];
    wheels.forEach(wheel => add(wheel, '#37434a'));
  }
  const withGear = detailed ? mergeGeometries([geometry, ...parts]) : geometry;
  parts.forEach(part => part.dispose());
  return { withGear, geometry, span, length, lights: [
    [half + .3, center + dihedral + winglet, -sweep - .7],
    [-half - .3, center + dihedral + winglet, -sweep - .7],
    [0, bodyHeight + radius * .48, -nose],
  ] as Point[] };
}

const modelCache = new Map<string, ReturnType<typeof buildPlane>>();

export function planeModel(typeCode?: string, paint: AircraftPaint = 'neutral', detailed = false) {
  const family = aircraftType(typeCode)?.[2] ?? 'unknown';
  const key = family + ':' + paint + ':' + detailed;
  let model = modelCache.get(key);
  if (!model) {
    model = buildPlane(family, paint, detailed);
    modelCache.set(key, model);
  }
  return model;
}
