import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { localFrame } from '../../../../packages/geo/enu';
import type { Airport } from '../geo/airport';

function ferryGeometry() {
  const deck = new T.Shape([
    new T.Vector2(-5, 18), new T.Vector2(-6.8, 12), new T.Vector2(-6.8, -8),
    new T.Vector2(-4.6, -16), new T.Vector2(0, -21), new T.Vector2(4.6, -16),
    new T.Vector2(6.8, -8), new T.Vector2(6.8, 12), new T.Vector2(5, 18),
  ]);
  const hull = new T.ExtrudeGeometry(deck, { depth: 2.6, bevelEnabled: false }).rotateX(-Math.PI / 2);
  const parts: { geometry: T.BufferGeometry; color: string }[] = [{ geometry: hull, color: '#263a48' }];
  function box(width: number, height: number, length: number, y: number, z: number, color: string) {
    parts.push({ geometry: new T.BoxGeometry(width, height, length).translate(0, y, z), color });
  }
  box(12.9, .32, 27.5, 2.63, -1, '#976449');
  box(10.9, 2.65, 23, 4.05, 1.5, '#ddd4bc');
  box(11.1, 1.32, 23.1, 5.85, 1.5, '#476776');
  box(11.7, .48, 24, 6.72, 1.5, '#e6ddcc');
  box(6.8, 1.15, 6.2, 7.55, 7.8, '#e7e1ce');
  box(1.1, 2.1, .8, 8.9, 3.8, '#bb6b52');
  box(.32, 3.5, .32, 9.6, 8, '#e5ded0');
  const colored = parts.map(({ geometry, color }) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    const rgb = new T.Color(color);
    const colors = new Float32Array(flat.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) colors.set([rgb.r, rgb.g, rgb.b], i);
    flat.setAttribute('color', new T.BufferAttribute(colors, 3));
    return flat;
  });
  const model = mergeGeometries(colored);
  colored.forEach(part => part.dispose());
  return model;
}

const geometry = ferryGeometry();
const wakeVertex = `
varying vec2 wake;
void main() {
  wake = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const wakeFragment = `
varying vec2 wake;
uniform float daylight;
void main() {
  float distanceFromStern = wake.y;
  float across = abs(wake.x - .5);
  float arms = 1. - smoothstep(.012, .062, abs(across - (.045 + .36 * distanceFromStern)));
  float foam = exp(-across*across*80.) * (1. - smoothstep(0., .54, distanceFromStern));
  float ripple = .75 + .25 * sin(distanceFromStern*78. + across*29.);
  float fade = (1. - smoothstep(.23, 1., distanceFromStern)) * smoothstep(0., .14, distanceFromStern);
  gl_FragColor = vec4(.79, .87, .85, (arms*.57 + foam*.6)*fade*ripple*(.22 + .47*daylight));
}`;

export function Ferry({ origin, daylight, reduced }: { origin: Airport['origin']; daylight: number; reduced: boolean }) {
  const vessel = useRef<T.Group>(null);
  const center = useMemo(() => localFrame(origin)([-71.0301, 42.35245]), [origin]);
  const uniforms = useMemo(() => ({ daylight: { value: daylight } }), [daylight]);
  useFrame(({ clock }) => {
    if (!vessel.current) return;
    // A decorative loop in the water south of the airport, clear of mapped land.
    const phase = -.64 + (reduced ? 0 : clock.elapsedTime * .023);
    const east = 335, north = 125;
    vessel.current.position.set(center[0] + Math.cos(phase) * east, -5.3, center[2] + Math.sin(phase) * north);
    vessel.current.rotation.y = Math.atan2(-Math.sin(phase) * east, Math.cos(phase) * north);
  });
  return <group ref={vessel}>
    <mesh geometry={geometry}>
      <meshLambertMaterial vertexColors emissive="#799baf" emissiveIntensity={(1 - daylight) * .15} />
    </mesh>
    <mesh rotation-x={-Math.PI / 2} position={[0, -.08, -96]}>
      <planeGeometry args={[70, 155]} />
      <shaderMaterial vertexShader={wakeVertex} fragmentShader={wakeFragment}
        transparent depthWrite={false} uniforms={uniforms} />
    </mesh>
  </group>;
}
