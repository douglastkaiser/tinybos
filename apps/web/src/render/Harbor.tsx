import { useMemo } from 'react';
import type { Environment } from '../world/environment';
import type { AirportMesh } from '../geo/meshFormat';

const waterVertex = `
varying vec2 p;
void main() {
  p = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const waterFragment = `
varying vec2 p;
uniform float daylight;
uniform float twilight;
uniform float wind;
uniform float windAngle;
uniform float hazeAmount;
void main() {
  float tide = sin(p.x*.00091 + p.y*.00055)*.025 + sin(p.y*.0014)*.016;
  vec2 windDirection = vec2(sin(windAngle), cos(windAngle));
  float ripples = sin(dot(p, windDirection)*.082 + sin(p.x*.005)*2.0 + sin(p.y*.004+p.x*.007))*(.003 + wind*.006);
  float glints = smoothstep(.88,1.,sin(p.y*.135+p.x*.039)) * smoothstep(.7,1.,sin(p.x*.026+p.y*.017))*.014;
  float haze = smoothstep(1700.,8900.,length(p))*(.35 + hazeAmount*.44);
  vec3 water = mix(vec3(.048,.095,.166),vec3(.165,.340,.388),daylight) + (tide+ripples+glints)*(.32 + daylight*.68);
  vec3 distanceTint = mix(vec3(.08,.14,.23),vec3(.31,.45,.48),daylight) + vec3(.11,.035,.02)*twilight;
  gl_FragColor = vec4(mix(water,distanceTint,haze),1.);
}`;

export function Harbor({ model, low, environment }: { model: AirportMesh; low: boolean; environment: Environment }) {
  const { daylight, twilight, wind, windFrom, haze, lamps } = environment;
  const uniforms = useMemo(() => ({
    daylight: { value: daylight }, twilight: { value: twilight }, wind: { value: wind },
    windAngle: { value: (windFrom ?? 0) * Math.PI / 180 }, hazeAmount: { value: haze },
  }), [daylight, twilight, wind, windFrom, haze]);
  return <>
    <mesh rotation-x={-Math.PI/2} position-y={-5.5}>
      <planeGeometry args={[95000, 95000]} />
      <shaderMaterial vertexShader={waterVertex} fragmentShader={waterFragment} uniforms={uniforms} />
    </mesh>
    {model.geometry.map(({name,geometry}) =>
      <mesh key={name} geometry={geometry} receiveShadow={!low} castShadow={!low && name === 'structures'}>
        <meshLambertMaterial vertexColors />
      </mesh>)}
    <points geometry={model.lights.runway}>
      <pointsMaterial color="#fff3d7" size={1.3 + lamps * .65} sizeAttenuation={false} transparent opacity={.35 + lamps * .65} toneMapped={false} />
    </points>
    {lamps > .02 && <>
      <points geometry={model.lights.taxi}>
        <pointsMaterial color="#86bbff" size={1.5} sizeAttenuation={false} transparent opacity={lamps * .75} toneMapped={false} />
      </points>
      <points geometry={model.lights.terminal}>
        <pointsMaterial color="#ffd48e" size={2.25} sizeAttenuation={false} transparent opacity={lamps * .95} toneMapped={false} />
      </points>
    </>}
  </>;
}
