import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const families = [
  { name: 'Narrow-body jet', length: 39, span: 35, radius: 1.96, sweep: 10, accent: '#a54836', trim: '#d9a779', winglet: 2.1 },
  { name: 'Wide-body jet', length: 60, span: 60, radius: 2.91, sweep: 16, accent: '#205f72', trim: '#9fccc2', winglet: 1 },
  { name: 'Regional jet', length: 31, span: 25, radius: 1.52, sweep: 7, accent: '#48557d', trim: '#b67764', winglet: .95 },
];

type Point = [number, number, number];

function buildPlane(spec: (typeof families)[number]) {
  const { length, span, radius, sweep, accent, trim, winglet } = spec;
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

  const bodyHeight = radius + 1.85;
  const ivory = '#f0e9d9';
  const half = span / 2;
  const nose = length * .5;
  // A long tail cone, shoulder over the windshield and lower, finer nose.
  const rings = [
    [-.5, .05, .48], [-.44, .37, .31], [-.32, .87, .07], [-.2, 1, 0],
    [.26, 1, 0], [.36, .92, -.02], [.42, .69, -.16], [.475, .39, -.24], [.5, .055, -.29],
  ].map(([z, r, rise]) => ({ z: z * length, r: r * radius, y: bodyHeight + rise * radius }));
  const sideCount = 10;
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

  const center = bodyHeight - .58;
  for (const sign of [-1, 1]) {
    function mirrored(points: Point[], color: string) {
      const side = points.map(([x, y, z]): Point => [x * sign, y, z]);
      panel(sign < 0 ? side.reverse() : side, color);
    }
    // The upper wing skin sweeps aft. A tapered raised tip catches the light at an oblique angle.
    const root = radius * .65;
    mirrored([[root, center, length * .18], [half, center + 1.5, -sweep],
      [half, center + 1.5, -sweep - 1.8], [root, center, -length * .20]], '#c7ccca');
    mirrored([[root, center - .43, -length * .20], [half, center + 1.25, -sweep - 1.8],
      [half, center + 1.25, -sweep], [root, center - .43, length * .18]], '#9fa9a8');
    mirrored([[root + 1.4, center + .04, -length * .14], [half * .89, center + 1.35, -sweep - .78],
      [half * .89, center + 1.35, -sweep - 1.7], [root + 1.4, center + .04, -length * .185]], '#aab5b3');
    const tip: Point[] = [[half - .7, center + 1.25, -sweep], [half, center + 1.5, -sweep - 1.8],
      [half + .85, center + 1.5 + winglet, -sweep - 1.4], [half + .27, center + 1.5 + winglet, -sweep - .4]];
    mirrored(tip, accent);
    mirrored([...tip].reverse(), accent);
    const tailZ = -length * .39;
    const tailY = bodyHeight + radius * .38;
    const tailplane: Point[] = [[0, tailY, -length * .28], [0, tailY, -length * .46],
      [span * .18, tailY + .78, tailZ - length * .07], [span * .18, tailY + .78, tailZ]];
    mirrored([...tailplane].reverse(), '#e0ddcd');
    mirrored(tailplane, '#c1c5b8');

    const inlet = radius * .7, engineLength = radius * 2.45, x = sign * span * .207;
    const engineY = center - radius * .83, engineZ = length * .05;
    add(new T.CylinderGeometry(inlet, inlet * .78, engineLength, 8, 1, true)
      .rotateX(Math.PI / 2).translate(x, engineY, engineZ), accent);
    add(new T.CylinderGeometry(inlet * 1.025, inlet * 1.01, .34, 8, 1, true)
      .rotateX(Math.PI / 2).translate(x, engineY, engineZ + engineLength / 2), '#e0d8c8');
    const mouth = new T.CircleGeometry(inlet, 8).rotateZ(Math.PI / 8);
    add(mouth.translate(x, engineY, engineZ + engineLength / 2 - .13), '#33474c');
    add(new T.CircleGeometry(inlet * .73, 8).rotateY(Math.PI).rotateZ(Math.PI / 8)
      .translate(x, engineY, engineZ - engineLength / 2), '#526166');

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

  const finHeight = length * .151;
  const fin = new T.Shape([
    new T.Vector2(length * .25, 0), new T.Vector2(length * .42, finHeight),
    new T.Vector2(length * .48, finHeight * .97), new T.Vector2(length * .46, 0),
  ]);
  add(new T.ExtrudeGeometry(fin, { bevelEnabled: false, depth: .62 }).rotateY(Math.PI / 2)
    .translate(-.31, bodyHeight + radius * .54, 0), accent);
  for (const x of [-.324, .324]) {
    const stripe: Point[] = [[x, bodyHeight + radius * .54 + finHeight * .62, -length * .369],
      [x, bodyHeight + radius * .54 + finHeight * .74, -length * .382],
      [x, bodyHeight + radius * .54 + finHeight * .47, -length * .461],
      [x, bodyHeight + radius * .54 + finHeight * .34, -length * .461]];
    panel(x > 0 ? stripe : stripe.reverse(), trim);
  }

  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  parts.length = 0;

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
  const withGear = mergeGeometries([geometry, ...parts]);
  parts.forEach(part => part.dispose());
  return { withGear, name: spec.name, geometry, span, length, lights: [
    [half + .3, center + 1.5 + winglet, -sweep - .7],
    [-half - .3, center + 1.5 + winglet, -sweep - .7],
    [0, bodyHeight + radius * .48, -nose],
  ] as Point[] };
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
    new T.ShapeGeometry(wing).rotateX(-Math.PI / 2).translate(0, 2.5, 0),
    new T.PlaneGeometry(13, 3.5).rotateX(-Math.PI / 2).translate(0, 3.5, -14),
    new T.PlaneGeometry(5, 6).rotateY(Math.PI / 2).translate(0, 5, -15),
  ];
  const unindexed = parts.map(part => part.index ? part.toNonIndexed() : part);
  const geometry = mergeGeometries(unindexed);
  for (const part of new Set([...parts, ...unindexed])) part.dispose();
  return geometry;
}

export const observedPlane = buildObservedPlane();
