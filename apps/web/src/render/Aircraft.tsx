import { MAX_TRACKS } from '../../../../packages/contracts/aircraft';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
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
uniform float strength;
void main() {
  vec2 p = shadowUv*2.-1.;
  float body = exp(-p.x*p.x*72.-p.y*p.y*2.8);
  float wingY = p.y - abs(p.x)*.37 + .075;
  float wing = exp(-p.x*p.x*2.9-wingY*wingY*77.);
  float tail = exp(-p.x*p.x*22.-pow((p.y-.63)*7.,2.));
  float edge = 1.-smoothstep(.68,1.,max(abs(p.x),abs(p.y)));
  gl_FragColor = vec4(.09,.13,.16,strength*max(max(body,wing),tail*.8)*edge);
}`;

const navVertex = `
attribute vec3 lightColor;
varying vec3 tint;
uniform float pointSize;
void main() {
  tint = lightColor;
  gl_PointSize = pointSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

const navFragment = `
varying vec3 tint;
uniform float lamps;
void main() {
  float distanceToCenter = length(gl_PointCoord - .5);
  float glow = 1. - smoothstep(.07, .5, distanceToCenter);
  float core = 1. - smoothstep(.05, .20, distanceToCenter);
  gl_FragColor = vec4(mix(tint, vec3(1., .96, .87), core * .48), max(core, glow * .45) * lamps);
}`;

export function AircraftFleet({ provider, select, selected, reduced, lamps }: {
  provider: SceneTraffic & { ids: readonly string[] }; select: (id: string) => void;
  selected: string; reduced: boolean; lamps: number;
}) {
  const vehicles = useRef<(T.Group | null)[]>([]);
  const landingGear = useRef<(T.Mesh | null)[]>([]);
  const shadows = useRef<(T.Mesh | null)[]>([]);
  const { camera, size, gl } = useThree();
  const nav = useMemo(() => {
    const colors = provider.ids.flatMap(() => [1, .22, .16, .22, 1, .57, 1, .9, .72]);
    return new T.BufferGeometry()
      .setAttribute('position', new T.BufferAttribute(new Float32Array(colors.length), 3).setUsage(T.DynamicDrawUsage))
      .setAttribute('lightColor', new T.Float32BufferAttribute(colors, 3));
  }, [provider]);
  useEffect(() => () => nav.dispose(), [nav]);
  const pointSize = (4 + 3 * lamps) * gl.getPixelRatio();
  const navUniforms = useMemo(() => ({ lamps: { value: .3 + .7 * lamps }, pointSize: { value: pointSize } }), [lamps, pointSize]);
  const shadowUniforms = useMemo(() => provider.ids.map(() => ({ strength: { value: .4 } })), [provider]);
  const scratch = useMemo(() => new T.Vector3(), []);
  const schemeCount = planeModels.length;
  useFrame(({ clock }) => {
    const scale = T.MathUtils.clamp((size.width < 601 ? 2.75 : 2.3) / camera.zoom, 1, 2.9);
    const coordinates = nav.getAttribute('position');
    const elapsed = simulationTime(clock.elapsedTime, reduced);
    provider.ids.forEach((id, i) => {
      const item = provider.sample(id, elapsed);
      const group = vehicles.current[i], shadow = shadows.current[i];
      if (!item || !group || !shadow) return;
      group.position.set(...item.position);
      group.rotation.y = item.headingRad;
      group.scale.setScalar(scale);
      const gear = landingGear.current[i];
      if (gear) gear.visible = item.altitudeM < 32;
      group.updateMatrix();
      planeModels[i % schemeCount].lights.forEach((point, j) => {
        scratch.set(...point).applyMatrix4(group.matrix);
        coordinates.setXYZ(i * 3 + j, scratch.x, scratch.y, scratch.z);
      });
      const shift = 2.5 + item.altitudeM * .16;
      shadow.position.set(item.position[0] + shift, 3.37, item.position[2] - shift * .64);
      shadow.rotation.set(-Math.PI / 2, item.headingRad, 0, 'YXZ');
      shadow.scale.setScalar(scale * (1 + Math.min(item.altitudeM, 440) * .0011));
      shadowUniforms[i].strength.value = (.46 - lamps * .22) / (1 + item.altitudeM * .004);
    });
    coordinates.needsUpdate = true;
  });
  return <>
    <points geometry={nav} frustumCulled={false}>
      <shaderMaterial vertexShader={navVertex} fragmentShader={navFragment} uniforms={navUniforms} transparent depthWrite={false} />
    </points>
    {provider.ids.map((id, i) => {
      const model = planeModels[i % schemeCount];
      const selectionRadius = Math.max(model.length, model.span) * .62;
      return <group key={id}>
        <mesh ref={mesh => { shadows.current[i] = mesh; }}>
          <planeGeometry args={[model.span * 1.4, model.length * 1.33]} />
          <shaderMaterial vertexShader={shadowVertex} fragmentShader={shadowFragment}
            uniforms={shadowUniforms[i]} transparent depthWrite={false} />
        </mesh>
        <group ref={group => { vehicles.current[i] = group; }} onClick={event => {
          event.stopPropagation();
          select(id);
        }}>
          <mesh geometry={model.geometry}>
            <meshLambertMaterial vertexColors emissive="#92b8c7" emissiveIntensity={.15 * lamps} />
          </mesh>
          <mesh ref={mesh => { landingGear.current[i] = mesh; }} geometry={model.gear}>
            <meshLambertMaterial color="#37434a" />
          </mesh>
          {id === selected && <mesh rotation-x={-Math.PI/2} position-y={.3}>
            <ringGeometry args={[selectionRadius, selectionRadius + .9, 36]} />
            <meshBasicMaterial color="#f9d68f" transparent opacity={.9} side={T.DoubleSide} />
          </mesh>}
          <mesh position-y={6}>
            <sphereGeometry args={[selectionRadius, 6, 4]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} />
          </mesh>
        </group>
      </group>;
    })}
  </>;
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
