import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import * as T from 'three';
import type { AircraftProvider } from '../../../../packages/contracts/aircraft';
import { simulationTime } from '../world/time';

const shape = new T.Shape();
shape.moveTo(-2,-19);
shape.quadraticCurveTo(0,-25,2,-19);
for (const [x,y] of [[3,-7],[19,5],[19,8],[3,4],[2,13],[8,17],[8,19],[0,17],
  [-8,19],[-8,17],[-2,13],[-3,4],[-19,8],[-19,5],[-3,-7],[-2,-19]]) shape.lineTo(x,y);
const silhouette = new T.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false }).rotateX(-Math.PI/2);

export function AircraftFleet({ provider, select, selected, reduced }: {
  provider: AircraftProvider; select: (id: string) => void; selected: string; reduced: boolean;
}) {
  const vehicles = useRef<(T.Group | null)[]>([]);
  const shadows = useRef<(T.Mesh | null)[]>([]);
  const camera = useThree(state => state.camera);
  const palette = ['#f8eee0','#e4bd83','#f5e6cf','#9dc1bc'];
  useFrame(({ clock }) => {
    provider.ids.forEach((id, i) => {
      const item = provider.sample(id, simulationTime(clock.elapsedTime, reduced));
      const group = vehicles.current[i], shadow = shadows.current[i];
      if (!item || !group || !shadow) return;
      group.position.set(...item.position);
      group.rotation.y = item.headingRad;
      group.scale.setScalar(T.MathUtils.clamp(2.25 / camera.zoom, 1, 2.6));
      shadow.position.set(item.position[0]+7+item.altitudeM*.12, 3.4, item.position[2]-7);
      shadow.rotation.z = item.headingRad;
      shadow.scale.set(17,9,1);
    });
  });
  return <>{provider.ids.map((id, i) => <group key={id}>
    <mesh ref={mesh => { shadows.current[i] = mesh; }} rotation-x={-Math.PI/2}>
      <circleGeometry args={[1, 16]} />
      <meshBasicMaterial color="#253638" transparent opacity={.23} depthWrite={false} />
    </mesh>
    <group ref={group => { vehicles.current[i] = group; }} onClick={event => {
      event.stopPropagation(); select(id);
    }}>
      <mesh geometry={silhouette} position-y={1.7}>
        <meshStandardMaterial color={palette[i%palette.length]} roughness={.65} />
      </mesh>
      <mesh position={[0,3.4,1]} rotation-x={Math.PI/2}>
        <capsuleGeometry args={[2.6,32,3,8]} />
        <meshStandardMaterial color={palette[i%palette.length]} />
      </mesh>
      <mesh rotation-x={-Math.PI/2} position-y={5} visible={id === selected}>
        <ringGeometry args={[26,28,32]} />
        <meshBasicMaterial color="#f9d68f" transparent opacity={.9} side={T.DoubleSide} />
      </mesh>
      <mesh position-y={8}>
        <sphereGeometry args={[24,8,6]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  </group>)}</>;
}
