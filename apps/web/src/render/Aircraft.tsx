import { MAX_TRACKS } from '../../../../packages/contracts/aircraft';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as T from 'three';
import type { SceneTraffic } from '../traffic/scene';
import { simulationTime } from '../world/time';
import { planeModel } from './planeModel';
import type { DemoSample, demoProvider } from '../providers/demo';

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

export function AircraftFleet({ provider, select, selected, reduced, lamps, onSample }: {
  provider: ReturnType<typeof demoProvider>; select: (id: string) => void;
  selected: string; reduced: boolean; lamps: number; onSample: (id: string, sample: DemoSample) => void;
}) {
  const vehicles = useRef<(T.Group | null)[]>([]);
  const airframes = useRef<(T.Mesh | null)[]>([]);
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
  const lastSample = useRef({ id: '', second: -1 });
  const models = useMemo(() => provider.ids.map(id => {
    const profile = provider.profile(id);
    return planeModel(profile?.identity.typeCode, profile?.paint);
  }), [provider]);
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
      const airframe = airframes.current[i];
      const model = models[i];
      if (airframe) {
        const profile = provider.profile(id);
        const close = camera.zoom >= 2.3 && (id === selected || camera.zoom >= 4);
        const visibleModel = close ? planeModel(profile?.identity.typeCode, profile?.paint, true) : model;
        airframe.geometry = item.altitudeM < 32 ? visibleModel.withGear : visibleModel.geometry;
      }
      const second = Math.floor(elapsed);
      if (id === selected && (lastSample.current.id !== id || lastSample.current.second !== second)) {
        lastSample.current = { id, second };
        onSample(id, item);
      }
      group.updateMatrix();
      model.lights.forEach((point, j) => {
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
      const model = models[i];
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
          <mesh ref={mesh => { airframes.current[i] = mesh; }} geometry={model.geometry}>
            <meshLambertMaterial vertexColors side={T.DoubleSide} emissive="#92b8c7" emissiveIntensity={.15 * lamps} />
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

export interface AircraftTrack { id: string; typeCode?: string }

export function ObservedFleet({ provider, tracks, select, selected }: {
  provider: SceneTraffic; tracks: readonly AircraftTrack[]; select: (id: string) => void; selected: string;
}) {
  const batches = useMemo(() => {
    const models = new Map<ReturnType<typeof planeModel>, AircraftTrack[]>();
    for (const track of tracks) {
      const model = planeModel(track.typeCode);
      const batch = models.get(model) ?? [];
      batch.push(track);
      models.set(model, batch);
    }
    return models;
  }, [tracks]);
  const meshes = useRef(new Map<string, T.InstancedMesh>());
  const selection = useRef<T.Mesh>(null);
  const closeModel = useRef<T.Mesh>(null);
  const transform = useRef(new T.Object3D());
  const { camera, size } = useThree();

  useFrame(() => {
    const ring = selection.current;
    const close = closeModel.current;
    if (!ring || !close) return;
    const scale = T.MathUtils.clamp((size.width < 601 ? 2.75 : 2.3) / camera.zoom, 1, 2.9);
    ring.visible = false;
    close.visible = false;
    for (const [model, batch] of batches) {
      const mesh = meshes.current.get(model.geometry.uuid);
      if (!mesh) continue;
      mesh.count = batch.length;
      batch.forEach(({ id, typeCode }, index) => {
        const item = provider.sample(id, 0);
        if (!item) {
          mesh.setMatrixAt(index, hiddenMatrix);
          return;
        }
        const object = transform.current;
        object.position.set(...item.position);
        object.rotation.y = item.headingRad + Math.PI;
        object.scale.setScalar(scale);
        object.updateMatrix();
        const tint = item.stale ? staleColor : freshColor;
        const showClose = id === selected && camera.zoom >= 2.3;
        mesh.setMatrixAt(index, showClose ? hiddenMatrix : object.matrix);
        mesh.setColorAt(index, tint);
        if (id !== selected) return;
        ring.visible = true;
        ring.position.copy(object.position);
        ring.scale.setScalar(scale * Math.max(model.length, model.span) / 40);
        if (showClose) {
          const detailed = planeModel(typeCode, 'neutral', true);
          close.geometry = item.altitudeM < 32 ? detailed.withGear : detailed.geometry;
          close.position.copy(object.position);
          close.rotation.copy(object.rotation);
          close.scale.copy(object.scale);
          (close.material as T.MeshLambertMaterial).color.copy(tint);
          close.visible = true;
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  return <>
    {[...batches].map(([model, batch]) => {
      const key = model.geometry.uuid;
      const capacity = Math.min(MAX_TRACKS, 2 ** Math.ceil(Math.log2(Math.max(1, batch.length))));
      return <instancedMesh key={key} ref={mesh => {
        if (mesh) meshes.current.set(key, mesh);
        else meshes.current.delete(key);
      }} args={[model.geometry, undefined, capacity]} count={0} frustumCulled={false}
        onUpdate={mesh => { mesh.boundingSphere = new T.Sphere(new T.Vector3(), Infinity); }}
        onClick={event => {
          const track = event.instanceId === undefined ? undefined : batch[event.instanceId];
          if (!track || !provider.sample(track.id, 0)) return;
          event.stopPropagation();
          select(track.id);
        }}>
        <meshLambertMaterial vertexColors side={T.DoubleSide} />
      </instancedMesh>;
    })}
    <mesh ref={closeModel} geometry={planeModel().geometry} visible={false}>
      <meshLambertMaterial vertexColors side={T.DoubleSide} />
    </mesh>
    <mesh ref={selection} rotation-x={-Math.PI / 2} visible={false}>
      <ringGeometry args={[27, 28.5, 36]} />
      <meshBasicMaterial color="#f9d68f" transparent opacity={.9} side={T.DoubleSide} />
    </mesh>
  </>;
}
