import { useMemo } from 'react';
import { BoxGeometry, BufferAttribute, Color } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localFrame, type LonLat } from '../../../../packages/geo/enu';
import { TRANSIT_FRESH_MS, type TransitVehicle } from '../../../../packages/contracts/transit';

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

export function Transit({ origin, vehicles, now }: { origin: LonLat; vehicles: TransitVehicle[]; now: number }) {
  const project = useMemo(() => localFrame(origin), [origin]);
  return <group>
    {vehicles.map(vehicle => {
      const [east, , south] = project([vehicle.longitude, vehicle.latitude]);
      const stale = now - vehicle.observedAtMs >= TRANSIT_FRESH_MS;
      return <mesh key={vehicle.id} geometry={vehicle.route === '741' ? bus : train} position={[east, 1.1, south]}
        rotation-y={-(vehicle.bearing ?? 0) * Math.PI / 180} scale={2.2}>
        <meshLambertMaterial vertexColors color={stale ? '#7b8a91' : '#ffffff'} />
      </mesh>;
    })}
  </group>;
}
