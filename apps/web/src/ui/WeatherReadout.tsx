import { WEATHER_STALE_MS, type MetarObservation } from '../../../../packages/contracts/weather';
import { bostonTime, type Environment } from '../world/environment';

const clouds = {
  SKC: 'Clear', CLR: 'Clear', NSC: 'No significant cloud', NCD: 'No cloud detected',
  FEW: 'Few clouds', SCT: 'Scattered clouds', BKN: 'Broken clouds', OVC: 'Overcast', VV: 'Obscured sky',
};

export function WeatherReadout({ at, weather, phase, manual, enabled, holding, connecting }: {
  at: number; weather: MetarObservation | null; phase: Environment['phase']; manual: boolean; enabled: boolean; holding: boolean; connecting: boolean;
}) {
  const age = weather ? Math.max(0, Math.floor((at - weather.observedAtMs) / 60_000)) : null;
  const stale = weather && at - weather.observedAtMs >= WEATHER_STALE_MS;
  const wind = weather?.windKt != null && (weather.windKt === 0 ? 'Calm wind'
    : 'Wind ' + (weather.windFromDeg === 'VRB' ? 'variable ' : weather.windFromDeg === null ? '' : weather.windFromDeg + '° ')
      + weather.windKt + ' kt' + (weather.gustKt == null ? '' : ' gusting ' + weather.gustKt));
  const status = manual ? 'Demo environment' : weather ? (stale ? 'Stale METAR' : holding ? 'Last METAR' : 'METAR') + ' · ' + age + ' min old'
    : enabled ? connecting ? 'Checking weather…' : 'Weather unavailable' : null;
  return <details className="weather">
    <summary data-phase={phase}>
      <span className="weather-time">{bostonTime.format(at)} <span>·</span> {phase}</span>
      {status && <span className="weather-status">{status}</span>}
    </summary>
    <div className="weather-panel">
      {weather && <>
        <strong>{manual ? 'Synthetic KBOS conditions' : 'KBOS METAR'}</strong>
        <p>{[
          weather.cloud && clouds[weather.cloud],
          weather.visibilitySm !== null && weather.visibilitySm + (weather.visibilityAtLeast ? '+' : '') + ' mi visibility',
          wind, weather.precipitation && ({rain:'Rain', snow:'Snow', mixed:'Mixed precipitation', ice:'Ice precipitation'})[weather.precipitation],
        ].filter(Boolean).join(' · ') || 'Conditions unavailable'}</p>
        {!manual && <a href="https://aviationweather.gov/data/api/">NOAA Aviation Weather Center</a>}
      </>}
      {holding && <p>Showing the last available observation while the weather feed refreshes.</p>}
      <p>Lighting follows the sun at Logan. Clouds, haze, precipitation and airport lights are illustrative.</p>
    </div>
  </details>;
}
