import { useEffect, useState } from 'react';
import { record } from '../../../../packages/contracts/aircraft';
import { isMetar, WEATHER_EXPIRES_MS, type MetarObservation } from '../../../../packages/contracts/weather';

const INTERVAL_MS = 5 * 60_000;
const RECOVERY_MS = 30_000;

export function useMetar(enabled: boolean, visible: boolean, now: number) {
  const [observation, setObservation] = useState<MetarObservation | null>(null);
  useEffect(() => {
    if (!enabled || !visible) return;
    const controller = new AbortController();
    let missed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let delay = missed ? INTERVAL_MS : RECOVERY_MS;
      missed = true;
      try {
        const response = await fetch('/api/v1/weather', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) });
        if (!response.ok) return;
        const data: unknown = await response.json();
        if (!controller.signal.aborted && record(data) && isMetar(data.observation)
          && data.observation.observedAtMs <= Date.now() + 120_000
          && Date.now() - data.observation.observedAtMs < WEATHER_EXPIRES_MS) {
          delay = INTERVAL_MS;
          missed = false;
          const next = data.observation;
          setObservation(previous => !previous || previous.observedAtMs <= next.observedAtMs ? next : previous);
        }
      } catch {
        // A useful prior observation ages out on the Boston clock.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, delay);
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [enabled, visible]);
  return enabled && observation && now - observation.observedAtMs < WEATHER_EXPIRES_MS ? observation : null;
}
