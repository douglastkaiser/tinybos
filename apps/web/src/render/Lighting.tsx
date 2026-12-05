import { Color } from 'three';
import type { Environment } from '../world/environment';

function blend(night: string, day: string, daylight: number) {
  return new Color(night).lerp(new Color(day), daylight);
}

export function Lighting({ environment, low }: { environment: Environment; low: boolean }) {
  const { daylight, twilight, cloud, haze } = environment;
  const horizon = blend('#162f48', '#809292', daylight).lerp(new Color('#9d7774'), twilight * .45);
  return <>
    <color attach="background" args={[blend('#111e34', '#254655', daylight)]} />
    <fog attach="fog" args={[horizon, 7700 - haze * 2450, 15400 - haze * 6200]} />
    <hemisphereLight args={[blend('#91aee5', '#e4eae0', daylight), '#858e8d', .84 + daylight * .62]} />
    <directionalLight color={blend('#7c9ace', '#ffe0af', daylight).lerp(new Color('#ff9c69'), twilight * .64)}
      intensity={.18 + daylight * (2.42 - cloud * .75) + twilight * .37}
      position={[-4300,4400,2850]} castShadow={!low}
      shadow-camera-left={-3700} shadow-camera-right={3700}
      shadow-camera-top={3700} shadow-camera-bottom={-3700}
      shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-bias={-.00022} shadow-normalBias={1.8} shadow-radius={4} />
  </>;
}
