import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import * as T from 'three';
import type { AircraftProvider } from '../../../../packages/contracts/aircraft';
import { simulationTime } from '../world/time';
import { planeModels } from './planeModel';

const shadowVertex = `
varying vec2 shadowUv;
void main() {
  shadowUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
}`;
const shadowFragment = `
varying vec2 shadowUv;
void main() {
  vec2 p = abs(shadowUv*2.-1.);
  float body = exp(-p.x*p.x*30.-p.y*p.y*3.3);
  float wings = exp(-p.x*p.x*4.-(p.y-.1)*(p.y-.1)*26.);
  float edge = 1.-smoothstep(.65,1.,max(p.x,p.y));
  gl_FragColor = vec4(.12,.18,.19,.47*max(body,wings)*edge);
}`;

export function AircraftFleet({ provider, select, selected, reduced }: {
  provider: AircraftProvider; select: (id: string) => void; selected: string; reduced: boolean;
}) {
  const vehicles = useRef<(T.Group | null)[]>([]);
  const shadows = useRef<(T.Group | null)[]>([]);
  const { camera, size } = useThree();
  useFrame(({ clock }) => {
    const scale = T.MathUtils.clamp((size.width < 601 ? 2.75 : 2.3) / camera.zoom, 1, 2.9);
    provider.ids.forEach((id, i) => {
      const item = provider.sample(id, simulationTime(clock.elapsedTime, reduced));
      const group = vehicles.current[i], shadow = shadows.current[i];
      if (!item || !group || !shadow) return;
      group.position.set(...item.position);
      group.rotation.y = item.headingRad;
      group.scale.setScalar(scale);
      const shift = 7 + item.altitudeM*.18;
      shadow.position.set(item.position[0]+shift, 3.37, item.position[2]-shift*.64);
      shadow.rotation.y = item.headingRad;
      shadow.scale.setScalar(scale*(1 + Math.min(item.altitudeM, 400)*.0006));
    });
  });
  return <>{provider.ids.map((id, i) => <group key={id}>
    <group ref={group => { shadows.current[i] = group; }}>
      <mesh rotation-x={-Math.PI/2}>
        <planeGeometry args={i % 3 === 1 ? [72,78] : [55,63]} />
        <shaderMaterial vertexShader={shadowVertex} fragmentShader={shadowFragment} transparent depthWrite={false} />
      </mesh>
    </group>
    <group ref={group => { vehicles.current[i] = group; }} onClick={event => {
      event.stopPropagation();
      select(id);
    }}>
      <mesh geometry={planeModels[i % planeModels.length]}>
        <meshLambertMaterial vertexColors />
      </mesh>
      {id === selected && <mesh rotation-x={-Math.PI/2} position-y={.3}>
        <ringGeometry args={[33,34.5,36]} />
        <meshBasicMaterial color="#f9d68f" transparent opacity={.9} side={T.DoubleSide} />
      </mesh>}
      <mesh position-y={6}>
        <sphereGeometry args={[30,8,6]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
    </group>
  </group>)}</>;
}
