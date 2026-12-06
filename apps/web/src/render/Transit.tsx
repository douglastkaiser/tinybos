import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BoxGeometry, BufferAttribute, Color, type Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localFrame, type LonLat } from '../../../../packages/geo/enu';
import { TRANSIT_EXPIRES_MS, TRANSIT_FRESH_MS, type TransitVehicle } from '../../../../packages/contracts/transit';

import { blendTransitPoint, canBlendSl1, TRANSIT_BLEND_MS } from '../transit/motion';

function vehicleModel(train: boolean) {
  const length = train ? 16 : 10;
  const color = train ? '#5384a7' : '#b8c5cd';
  const boxes = [
    [3.1, 1.6, length, 1.1, 0, color],
    [3.05, 1.0, length - .4, 2.34, 0, '#354d61'],
    [3.02, .35, length - .2, 3, 0, '#e1e2d7'],
    [2.9, .55, length * .72, .43, 0, '#1f2e3a'],
    [2.45, .32, .18, 1.02, -length / 2, '#f2e0b7'],
    [2.45, .28, .18, 1.02, length / 2, '#a75348'],
    [train ? 1.8 : 2.5, .25, 1.5, 3.25, 1.2, color],
  ] as const;
  const parts = boxes.map(([width, height, depth, up, south, paint]) => {
    const box = new BoxGeometry(width, height, depth);
    const part = box.toNonIndexed().translate(0, up, south);
    box.dispose();
    const { r, g, b } = new Color(paint);
    const colors = new Float32Array(part.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([r, g, b], i);
    part.setAttribute('color', new BufferAttribute(colors, 3));
    return part;
  });
  const model = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return model;
}

const bus = vehicleModel(false);
const train = vehicleModel(true);

function Vehicle({ vehicle, previous, project, now, animateFromMs, reduced }: {
  vehicle: TransitVehicle; previous?: TransitVehicle; project: ReturnType<typeof localFrame>;
  now: number; animateFromMs: number; reduced: boolean;
}) {
  const mesh = useRef<Mesh>(null);
  const motion = useMemo(() => {
    const [east, , south] = project([vehicle.longitude, vehicle.latitude]);
    const target = { east, south };
    if (!previous || reduced) return { target };
    const [beforeEast, , beforeSouth] = project([previous.longitude, previous.latitude]);
    const from = { east: beforeEast, south: beforeSouth };
    const distance = Math.hypot(east - beforeEast, south - beforeSouth);
    return canBlendSl1(previous, vehicle, distance, animateFromMs) ? { target, from } : { target };
  }, [animateFromMs, previous, project, reduced, vehicle]);
  const stale = now - vehicle.observedAtMs >= TRANSIT_FRESH_MS;
  useFrame(() => {
    if (!mesh.current) return;
    const time = Date.now();
    mesh.current.visible = time - vehicle.observedAtMs < TRANSIT_EXPIRES_MS;
    if (!motion.from) return;
    const elapsed = time - animateFromMs;
    const point = elapsed < TRANSIT_BLEND_MS ? blendTransitPoint(motion.from, motion.target, elapsed) : motion.target;
    mesh.current.position.set(point.east, 1.1, point.south);
  });
  const { east, south } = motion.target;
  return <mesh ref={mesh} geometry={vehicle.route === '741' ? bus : train} position={[east, 1.1, south]}
    rotation-y={-(vehicle.bearing ?? 0) * Math.PI / 180} scale={2.2}>
    <meshLambertMaterial vertexColors color={stale ? '#7b8a91' : '#ffffff'} />
  </mesh>;
}

export function Transit({ origin, vehicles, previous, now, animateFromMs, reduced }: {
  origin: LonLat; vehicles: TransitVehicle[]; previous: ReadonlyMap<string, TransitVehicle>;
  now: number; animateFromMs: number; reduced: boolean;
}) {
  const project = useMemo(() => localFrame(origin), [origin]);
  return <group>
    {vehicles.map(vehicle => <Vehicle key={vehicle.id} vehicle={vehicle} previous={previous.get(vehicle.id)}
      project={project} now={now} animateFromMs={animateFromMs} reduced={reduced} />)}
  </group>;
}
