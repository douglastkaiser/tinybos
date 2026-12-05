import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import { AdditiveBlending, Color, type MeshLambertMaterial } from 'three';
import type { Environment } from '../world/environment';
import type { AirportMesh } from '../geo/meshFormat';

const detailedWater = { WATER_DETAIL: 1 };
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
uniform float elapsed;
void main() {
  vec2 direction = vec2(sin(windAngle), cos(windAngle));
  vec2 crosswind = vec2(direction.y, -direction.x);
  float along = dot(p, direction);
  float across = dot(p, crosswind);
  float tide = sin(p.x*.0015 + p.y*.0007) * .026 + sin(p.y*.0022 - p.x*.00065) * .015;
  float swell = sin(along*.029 + sin(across*.009)*1.5 - elapsed*.27);
  float waves = swell * (.007 + wind * .004);
  #ifdef WATER_DETAIL
  float fine = sin(along*.13 + across*.011 + sin(across*.035) - elapsed*.64);
  float textureFade = 1. - smoothstep(1.2, 5., fwidth(along*.13 + across*.011));
  float crests = smoothstep(.83, 1., swell * .74 + fine * .26)
    * smoothstep(.05, .78, sin(across*.041 + along*.008) * .5 + .5);
  waves += (crests*.020 + fine*.003)*textureFade;
  #endif
  float haze = smoothstep(1600.,7800.,length(p))*(.38 + hazeAmount*.43);
  vec3 water = mix(vec3(.068,.121,.185),vec3(.194,.385,.431),daylight)
    + (tide+waves)*(.45 + daylight*.55);
  vec3 distanceTint = mix(vec3(.11,.17,.25),vec3(.42,.55,.58),daylight) + vec3(.12,.04,.015)*twilight;
  gl_FragColor = vec4(mix(water,distanceTint,haze),1.);
}`;

// The slab grid lives on the sourced apron polygons. Filter it in screen space
// so the joints disappear at overview scale rather than shimmering on pan.
function scoreConcrete(shader: Parameters<MeshLambertMaterial['onBeforeCompile']>[0]) {
  shader.vertexShader = 'varying vec2 slabPosition;\n' + shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\nslabPosition = position.xz;',
  );
  shader.fragmentShader = 'varying vec2 slabPosition;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec2 grain = mat2(.955, -.296, .296, .955) * slabPosition / 12.0;
    vec2 seam = abs(fract(grain + .5) - .5);
    vec2 spread = max(fwidth(grain), vec2(.0001));
    vec2 edge = 1. - smoothstep(vec2(.006), vec2(.006) + spread, seam);
    float joints = max(edge.x, edge.y) * (1. - smoothstep(.045, .19, max(spread.x, spread.y)));
    float slab = fract(sin(dot(floor(grain), vec2(127.1, 311.7))) * 43758.5453);
    float variation = 1. + (slab - .5) * .09 * (1. - smoothstep(.16, .42, max(spread.x, spread.y)));
    diffuseColor.rgb *= variation * (1. - joints * .29);
  `);
}

const glowVertex = `
attribute vec3 color;
varying float falloff;
void main() {
  falloff = color.r;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const glowFragment = `
varying float falloff;
uniform float lamps;
void main() {
  gl_FragColor = vec4(1., .67, .36, falloff*falloff*lamps*.28);
}`;

export function Harbor({ model, low, environment, reduced }: {
  model: AirportMesh; low: boolean; environment: Environment; reduced: boolean;
}) {
  const { daylight, twilight, wind, windFrom, haze, lamps } = environment;
  const uniforms = useMemo(() => ({
    daylight: { value: daylight }, twilight: { value: twilight }, wind: { value: wind },
    windAngle: { value: (windFrom ?? 35) * Math.PI / 180 }, hazeAmount: { value: haze }, elapsed: { value: 0 },
  }), [daylight, twilight, wind, windFrom, haze]);
  const glow = useMemo(() => ({ lamps: { value: lamps } }), [lamps]);
  const windowTint = useMemo(() => new Color('#547078').lerp(new Color('#fff4dc'), lamps), [lamps]);
  useFrame(({ clock }) => {
    uniforms.elapsed.value = reduced ? 0 : clock.elapsedTime;
  });
  return <>
    <mesh rotation-x={-Math.PI/2} position-y={-5.5}>
      <planeGeometry args={[95000, 95000]} />
      <shaderMaterial vertexShader={waterVertex} fragmentShader={waterFragment} uniforms={uniforms}
        defines={low ? undefined : detailedWater} />
    </mesh>
    {model.geometry.map(({name, geometry}) => {
      if (name === 'apronGlow') return lamps > .02 && <mesh key={name} geometry={geometry}>
        <shaderMaterial vertexShader={glowVertex} fragmentShader={glowFragment} uniforms={glow}
          transparent depthWrite={false} blending={AdditiveBlending} />
      </mesh>;
      if (name === 'glazing') return <mesh key={name} geometry={geometry}>
        <meshBasicMaterial vertexColors color={windowTint} toneMapped={false} />
      </mesh>;
      return <mesh key={name} geometry={geometry} receiveShadow={!low} castShadow={!low && name === 'structures'}>
        <meshLambertMaterial vertexColors onBeforeCompile={name === 'apron' ? scoreConcrete : undefined} />
      </mesh>;
    })}
    <points geometry={model.lights.runway}>
      <pointsMaterial color="#fff3d7" size={1.3 + lamps * .6} sizeAttenuation={false} transparent opacity={.35 + lamps * .65} toneMapped={false} />
    </points>
    {lamps > .02 && <>
      <points geometry={model.lights.taxi}>
        <pointsMaterial color="#85aef2" size={1.35} sizeAttenuation={false} transparent opacity={lamps * .58} toneMapped={false} />
      </points>
      <points geometry={model.lights.terminal}>
        <pointsMaterial color="#ffd49a" size={2.7} sizeAttenuation={false} transparent opacity={lamps * .95} toneMapped={false} />
      </points>
    </>}
  </>;
}
