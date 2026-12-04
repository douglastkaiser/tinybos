import type { AirportMesh } from '../geo/meshFormat';

const waterVertex = `
varying vec2 p;
void main() {
  p = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const waterFragment = `
varying vec2 p;
void main() {
  float tide = sin(p.x*.00091 + p.y*.00055)*.025 + sin(p.y*.0014)*.016;
  float ripples = sin(p.y*.082 + sin(p.x*.005)*2.0 + sin(p.y*.004+p.x*.007))*.0042;
  float glints = smoothstep(.88,1.,sin(p.y*.135+p.x*.039)) * smoothstep(.7,1.,sin(p.x*.026+p.y*.017))*.014;
  float haze = smoothstep(1700.,8900.,length(p))*.35;
  vec3 water = vec3(.165,.340,.388)+tide+ripples+glints;
  gl_FragColor = vec4(mix(water,vec3(.31,.45,.48),haze),1.);
}`;

export function Harbor({ model, low }: { model: AirportMesh; low: boolean }) {
  return <>
    <mesh rotation-x={-Math.PI/2} position-y={-5.5}>
      <planeGeometry args={[95000, 95000]} />
      <shaderMaterial vertexShader={waterVertex} fragmentShader={waterFragment} />
    </mesh>
    {model.geometry.map(({name,geometry}) =>
      <mesh key={name} geometry={geometry} receiveShadow={!low} castShadow={!low && name === 'structures'}>
        <meshLambertMaterial vertexColors />
      </mesh>)}
    <points geometry={model.lights}>
      <pointsMaterial color="#fbe1a5" size={1.4} sizeAttenuation={false} transparent opacity={.72} />
    </points>
  </>;
}
