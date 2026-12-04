import { MAX_TRACKS } from '../../../../packages/contracts/aircraft';
import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import * as T from 'three';
import type { SceneTraffic } from '../traffic/scene';
import { simulationTime } from '../world/time';
import { observedPlane, planeModels } from './planeModel';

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
  provider: SceneTraffic & { ids: readonly string[] }; select: (id: string) => void; selected: string; reduced: boolean;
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

const staleColor = new T.Color('#9ba7a4');
const freshColor = new T.Color('#ffffff');
const hiddenMatrix = new T.Matrix4().makeScale(0, 0, 0);

export function ObservedFleet({ provider, ids, select, selected }: {
  provider: SceneTraffic; ids: readonly string[]; select: (id: string) => void; selected: string;
}) {
  const fleet = useRef<T.InstancedMesh>(null);
  const selection = useRef<T.Mesh>(null);
  const transform = useRef(new T.Object3D());
  const { camera, size } = useThree();

  useFrame(() => {
    const mesh = fleet.current;
    const ring = selection.current;
    if (!mesh || !ring) return;
    const scale = T.MathUtils.clamp((size.width < 601 ? 2.75 : 2.3) / camera.zoom, 1, 2.9);
    mesh.count = ids.length;
    ring.visible = false;
    for (const [index, id] of ids.entries()) {
      const item = provider.sample(id, 0);
      if (!item) {
        mesh.setMatrixAt(index, hiddenMatrix);
        continue;
      }
      const object = transform.current;
      object.position.set(...item.position);
      object.rotation.y = item.headingRad;
      object.scale.setScalar(scale);
      object.updateMatrix();
      mesh.setMatrixAt(index, object.matrix);
      mesh.setColorAt(index, item.stale ? staleColor : freshColor);
      if (id === selected) {
        ring.visible = true;
        ring.position.copy(object.position);
        ring.scale.setScalar(scale);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return <>
    <instancedMesh ref={fleet} args={[observedPlane, undefined, MAX_TRACKS]} count={0} frustumCulled={false}
      onUpdate={mesh => { mesh.boundingSphere = new T.Sphere(new T.Vector3(), Infinity); }}
      onClick={event => {
        if (event.instanceId === undefined) return;
        const id = ids[event.instanceId];
        if (!id || !provider.sample(id, 0)) return;
        event.stopPropagation();
        select(id);
      }}>
      <meshLambertMaterial color="#f8eedb" side={T.DoubleSide} />
    </instancedMesh>
    <mesh ref={selection} rotation-x={-Math.PI / 2} visible={false}>
      <ringGeometry args={[33, 34.5, 36]} />
      <meshBasicMaterial color="#f9d68f" transparent opacity={.9} side={T.DoubleSide} />
    </mesh>
  </>;
}
