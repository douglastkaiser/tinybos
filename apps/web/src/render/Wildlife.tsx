import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { Color, Frustum, Sphere, InstancedMesh, Matrix4, Object3D } from 'three';
import { pose, type Encounter } from '../world/ecology';

type Part = (
  color: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  length: number,
  bank?: number,
  pitch?: number,
  yaw?: number,
) => void;
const ink = '#202d36',
  ivory = '#fffae5',
  silver = '#acbec8',
  ochre = '#eca849';

// Each part is a faceted ellipsoid. Local +Z points toward the bill or rostrum.
function miniature(
  kind: Encounter['kind'],
  p: ReturnType<typeof pose>,
  part: Part,
  detail: boolean,
  portrait: boolean,
) {
  const gull = kind === 'gull',
    goose = kind === 'goose',
    eider = kind === 'eider';
  if (gull || goose || eider || kind === 'cormorant') {
    const body = gull ? ivory : goose ? '#978374' : ink;
    const neck = goose || kind === 'cormorant';
    part(body, 0, 0, 0, 2.3, 1.9, 5);
    part(neck ? ink : ivory, 0, neck ? 3 : 1.6, neck ? 5 : 3.7, 1.4, 1.4, 1.7);
    if (neck) part(ink, 0, 1.6, 3.5, 1, 1, 3, 0, -0.72);
    if (gull || goose || p.takeoff > 0) {
      for (const side of [-1, 1]) {
        const a = p.wing * side;
        part(
          gull ? silver : goose ? '#796d60' : ink,
          side * 4,
          Math.sin(p.wing) * 4,
          0,
          5,
          0.55,
          2,
          a,
          0,
          -side * 0.13,
        );
        part(ink, side * 9, Math.sin(p.wing) * 8 - 0.2, -1, 4, 0.38, 1.15, -a * 0.55, 0, side * 0.4);
      }
    } else part(eider ? ivory : '#455961', 0, 1.15, -0.5, 2, 0.9, 4);
    if (!detail) return;
    part(body, 0, 0.35, -4, 1.7, 0.5, 2.3);
    part(
      goose ? ink : eider ? '#a9aa73' : ochre,
      0,
      neck ? 2.9 : 1.4,
      neck ? 7 : 5.6,
      0.75,
      0.46,
      eider ? 1.85 : 1.2,
      0,
      0.14,
    );
    if (eider) part(ink, 0, 2.5, 3.7, 1.45, 0.65, 1.6);
    for (const s of [-1, 1]) {
      if (goose) part(ivory, s * 1.14, 2.6, 4.9, 0.38, 0.64, 1);
      part(neck ? '#d8bd89' : ink, s * 1.26, neck ? 3.4 : 1.85, neck ? 5.4 : 4.1, 0.22, 0.22, 0.22);
    }
    return;
  }
  if (kind === 'sail') {
    part('#9f5244', 0, 1, 0, 3, 2, 11);
    part(ivory, 0, 2.6, 0, 3, 0.6, 11);
    part(ivory, 0, 12, 0, 0.24, 10, 0.24);
    for (let i = 0; i < 10; i++)
      part(ivory, -(10 - i) * 0.14, 4 + i * 1.75, -(10 - i) * 0.45, 0.35, 1.65, (10 - i) * 0.52, 0, 0, 0.3);
    return;
  }
  const gray = kind === 'gray';
  if (kind === 'seal' || gray) {
    const coat = gray ? '#756b60' : '#a79880';
    part(coat, 0, 0, 0, 2.7, 2.4, 7);
    part(coat, 0, 2, 5, 2.5, 2.55, gray ? 3.7 : 2.6);
    part('#dfcdb0', 0, 1.6, gray ? 8 : 7, 1.65, 1.2, 1.4);
    if (!detail) return;
    part(ink, 0, 2.2, gray ? 9.15 : 8.15, 0.72, 0.52, 0.5);
    for (const s of [-1, 1]) {
      part(ink, 1.86 * s, 2.86, 6.45, 0.45, 0.45, 0.45);
      part(coat, 1.2 * s, 0, -7, 1, 0.58, 2.3, 0, 0, -s * 0.35);
      part(coat, 2.5 * s, -0.55, 0, 1, 0.5, 3, 0, 0, -s * 0.55);
      for (let i = 0; i < 4; i++) part('#534d45', s * 1.48, 1.95 - i * 0.11, 1 - i * 1.35, 0.43, 0.24, 0.52);
    }
    return;
  }
  const right = kind === 'right',
    small = kind === 'porpoise';
  const skin = right ? '#28323b' : small ? '#758792' : '#455664';
  const lift = portrait ? 0.3 : p.fluke;
  part(skin, 0, 0, 1, 4, 3.6, 11);
  part(skin, 0, lift * 3, -8, 2.15, 2, 7, 0, lift * 0.58);
  if (!right) part(skin, 0, 3, -2, 0.48, small ? 2.3 : 1.15, 1.45, 0, -0.55);
  for (const s of [-1, 1]) {
    part(skin, s * 2.75, lift * 7, -14, 3.6, 0.57, 1.9, 0, 0, s * 0.45);
    if (detail)
      part(
        kind === 'humpback' ? ivory : skin,
        4.5 * s,
        -1.25,
        0,
        1.35,
        0.68,
        kind === 'humpback' ? 6 : 3,
        0,
        0,
        -s * 0.61,
      );
    if (right && detail)
      for (let i = 0; i < 3; i++)
        part('#cebfa4', s * (1.6 - i * 0.35), 2.5 - i * 0.23, 6 + i * 2, 0.66, 0.46, 0.92);
    if (p.blow && !portrait && (right || s === 1)) {
      // Fine spray spreading outward above a narrow jet.
      const b = p.blow,
        drift = right ? s * 4 : 0;
      part('#b5cfd3', drift * b * 0.5, 3 + 5 * b, 5, 0.58 * b, 5.6 * b, 0.58 * b, right ? -s * 0.38 : 0);
      for (let i = 0; i < 9; i++) {
        const t = i / 9;
        part(
          i % 2 ? '#9cbcc5' : '#cbdbd9',
          (drift * (0.75 + t * 0.6) + Math.sin(i * 4) * t * 2) * b,
          3 + (8 + t * 7) * b,
          5 + t * Math.cos(i) * 2,
          (1 - t * 0.6) * b,
          1.6 * b,
          (1 - t * 0.6) * b,
        );
      }
    }
  }
}

export function Wildlife({
  groups,
  reduced,
  low,
  select,
  portrait = false,
  ambient = false,
}: {
  groups: Encounter[];
  reduced: boolean;
  low: boolean;
  select?: (id: string) => void;
  portrait?: boolean;
  ambient?: boolean;
}) {
  const mesh = useRef<InstancedMesh>(null);
  const hits = useRef<InstancedMesh>(null);
  const ids = useRef<string[]>([]);
  const scratch = useMemo(
    () => ({
      root: new Object3D(),
      limb: new Object3D(),
      matrix: new Matrix4(),
      rgb: new Color(),
      frustum: new Frustum(),
      bounds: new Sphere(),
    }),
    [],
  );
  useFrame(({ camera, size, clock }) => {
    const batch = mesh.current;
    if (!batch) return;
    const { root, limb, matrix, rgb, frustum, bounds } = scratch;
    let n = 0,
      h = 0;
    const part: Part = (color, x, y, z, w, b, l, bank = 0, pitch = 0, yaw = 0) => {
      limb.position.set(x, y, z);
      limb.rotation.set(pitch, yaw, bank);
      limb.scale.set(w, b, l);
      limb.updateMatrix();
      batch.setMatrixAt(n, matrix.multiplyMatrices(root.matrix, limb.matrix));
      batch.setColorAt(n++, rgb.set(color));
    };
    const seconds = reduced ? 0 : Date.now() / 1000;
    if (!portrait) {
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    for (const group of groups) {
      bounds.center.set(...group.base);
      bounds.radius = group.radius + 160;
      if (!portrait && !frustum.intersectsSphere(bounds)) continue;
      const whale = group.kind === 'right' || group.kind === 'humpback';
      for (let i = 0; i < (portrait ? 1 : group.count); i++) {
        const p = pose(group, i, group.featured && !reduced ? clock.elapsedTime : seconds);
        if (!portrait && p.dive === 1) continue;
        root.position.set(...p.position);
        root.rotation.y = p.heading;
        root.scale.setScalar(whale ? 1.85 : group.kind === 'porpoise' ? 0.64 : 1);
        if (portrait) {
          root.position.set(0, 0, 0);
          root.rotation.y = 1.25;
          root.scale.setScalar(whale || group.kind === 'porpoise' ? 2.3 : 3.3);
        }
        root.updateMatrix();
        miniature(group.kind, p, part, portrait || camera.zoom > (low || ambient ? 4 : 2), portrait);
        if (hits.current && group.kind !== 'sail' && p.dive < 0.3) {
          root.scale.setScalar(
            Math.max(whale ? 25 : 12, Math.min(46, (16 * 3900) / Math.min(size.width, size.height) / camera.zoom)),
          );
          root.updateMatrix();
          hits.current.setMatrixAt(h, root.matrix);
          ids.current[h++] = group.id;
        }
      }
    }
    batch.count = n;
    batch.instanceMatrix.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    if (hits.current) {
      hits.current.count = h;
      hits.current.boundingSphere = null;
    }
  });
  return (
    <>
      <instancedMesh ref={mesh} args={[undefined, undefined, portrait ? 32 : 1024]} frustumCulled={false}>
        <sphereGeometry args={[1, portrait ? 18 : low ? 4 : 6, portrait ? 12 : low ? 3 : 4]} />
        <meshLambertMaterial />
      </instancedMesh>
      {!portrait && !ambient && (
        <instancedMesh
          ref={hits}
          visible={false}
          args={[undefined, undefined, 64]}
          onClick={(event) => {
            if (event.delta > 5 || event.instanceId === undefined) return;
            event.stopPropagation();
            select?.(ids.current[event.instanceId]);
          }}
        >
          <sphereGeometry args={[1, 8, 6]} />
          <meshBasicMaterial />
        </instancedMesh>
      )}
    </>
  );
}
