import { useEffect, useMemo } from 'react';
import type { Airport } from '../geo/airport';
import { airportModel } from './model';

const waterVertex = `
varying vec2 p;
void main() {
  p = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const waterFragment = `
varying vec2 p;
void main() {
  float broad = sin(p.x*.00052 + p.y*.00031)*.023 + sin(p.y*.0011)*.018;
  float swells = sin(p.y*.068 + sin(p.x*.003)*1.5 + sin(p.y*.004+p.x*.006))* .0035;
  float glints = pow(max(0.,sin(p.y*.14 + sin(p.x*.018)*3.)),18.) *
    pow(max(0.,sin(p.x*.026+p.y*.017)),4.) * .025;
  float edge = smoothstep(1000.,8700.,length(p))*.085;
  gl_FragColor = vec4(vec3(.151,.288,.352)+broad+swells+glints-edge,1.);
}`;

export function Harbor({ airport, low }: { airport: Airport; low: boolean }) {
  const model = useMemo(() => airportModel(airport, low), [airport, low]);
  useEffect(() => () => {
    model.geometry.forEach(geometry => geometry.dispose());
    model.lights.dispose();
  }, [model]);

  return <>
    <mesh rotation-x={-Math.PI/2} position-y={-5.5}>
      <planeGeometry args={[95000, 95000]} />
      <shaderMaterial vertexShader={waterVertex} fragmentShader={waterFragment} />
    </mesh>
    {model.geometry.map((geometry, index) =>
      <mesh key={index} geometry={geometry} receiveShadow castShadow={index > 0}>
        <meshStandardMaterial vertexColors roughness={.94} />
      </mesh>)}
    <points geometry={model.lights}>
      <pointsMaterial color="#f5ca87" size={1.5} sizeAttenuation={false} transparent opacity={.84} />
    </points>
  </>;
}
