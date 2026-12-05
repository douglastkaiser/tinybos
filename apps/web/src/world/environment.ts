import type { MetarObservation } from '../../../../packages/contracts/weather';

const radians = Math.PI / 180;
const latitude = 42.364 * radians;
const longitude = -71.006;
const dayMs = 86_400_000;
const cloudCover = { SKC: 0, CLR: 0, NSC: 0, NCD: 0, FEW: .2, SCT: .45, BKN: .75, OVC: 1, VV: 1 };

export const bostonTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

/** NOAA fractional-year approximation, evaluated at Logan's fixed WGS84 coordinates. */
export function sunElevation(atMs: number) {
  const date = new Date(atMs);
  const year = date.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const yearDays = (Date.UTC(year + 1, 0, 1) - start) / dayMs;
  const elapsed = (atMs - start) / dayMs;
  const angle = 2 * Math.PI / yearDays * (elapsed - .5);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const cos2 = Math.cos(2 * angle), sin2 = Math.sin(2 * angle);
  const equationMin = 229.18 * (.000075 + .001868 * cos - .032077 * sin - .014615 * cos2 - .040849 * sin2);
  const declination = .006918 - .399912 * cos + .070257 * sin - .006758 * cos2 + .000907 * sin2
    - .002697 * Math.cos(3 * angle) + .00148 * Math.sin(3 * angle);
  const hourAngle = ((elapsed % 1) * 360 + equationMin / 4 + longitude - 180) * radians;
  return Math.asin(Math.sin(latitude) * Math.sin(declination)
    + Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle)) / radians;
}

function smooth(min: number, max: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

const dryAt = (utc: string) => ({ at: Date.parse(utc), weather: null });
const winter = '2026-12-04T';
const demoWeather = { station: 'KBOS', observedAtMs: Date.parse(winter + '20:00:00Z'),
  cloud: 'OVC', visibilitySm: 1.5, visibilityAtLeast: false, windFromDeg: 60, windKt: 17, gustKt: 24 } as const;
const presets = {
  day: dryAt(winter + '17:00:00Z'),
  twilight: dryAt(winter + '21:28:00Z'),
  night: dryAt(winter + '23:00:00Z'),
  rain: { at: Date.parse(winter + '20:00:00Z'), weather: { ...demoWeather, precipitation: 'rain' } },
  snow: { at: Date.parse(winter + '20:00:00Z'), weather: { ...demoWeather, precipitation: 'snow' } },
  fog: { at: Date.parse(winter + '20:00:00Z'), weather: { ...demoWeather, cloud: 'VV', visibilitySm: .25, precipitation: null } },
} satisfies Record<string, { at: number; weather: MetarObservation | null }>;

export function environmentPreset(key: string | null) {
  return key && Object.hasOwn(presets, key) ? presets[key as keyof typeof presets] : null;
}

export function environmentAt(at: number, weather: MetarObservation | null) {
  const elevation = sunElevation(at);
  const cloud = weather?.cloud ? cloudCover[weather.cloud] : .25;
  return {
    phase: elevation >= 0 ? 'Day' : elevation >= -6 ? 'Twilight' : 'Night',
    daylight: smooth(-8, 8, elevation),
    twilight: smooth(-12, -4, elevation) * (1 - smooth(-1, 10, elevation)),
    lamps: 1 - smooth(-7, 3, elevation),
    cloud,
    haze: weather?.visibilitySm === null || weather?.visibilitySm === undefined ? 0
      : 1 - smooth(.2, 6, weather.visibilitySm),
    wind: Math.min(1, (weather?.windKt ?? 0) / 25),
    windFrom: typeof weather?.windFromDeg === 'number' ? weather.windFromDeg : null,
    precipitation: weather?.precipitation,
  };
}

export type Environment = ReturnType<typeof environmentAt>;
