import { useEffect, useState } from 'react';
import { record } from '../../../../packages/contracts/aircraft';
import { isMetar, WEATHER_EXPIRES_MS, WEATHER_STALE_MS, type MetarObservation } from '../../../../packages/contracts/weather';

const INTERVAL_MS = 5 * 60_000;
const RECOVERY_MS = 30_000;
type Reply = 'Connecting' | 'Observation received' | 'No observation' | 'Invalid response' | 'Unreachable' | `HTTP ${number}`;

export function useMetar(enabled: boolean, visible: boolean, now: number) {
  const [latest, setLatest] = useState<MetarObservation | null>(null);
  const [reply, setReply] = useState<Reply>('Connecting');

  useEffect(() => {
    if (!enabled || !visible) return;
    let stopped = false;
    let request: AbortController;
    let missed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const controller = new AbortController();
      request = controller;
      const deadline = setTimeout(() => controller.abort(), 8000);
      let delay = missed ? INTERVAL_MS : RECOVERY_MS;
      missed = true;
      try {
        const response = await fetch('/api/v1/weather', { signal: controller.signal });
        if (stopped) return;
        if (!response.ok) { setReply(`HTTP ${response.status}`); return; }
        const data: unknown = await response.json().catch(() => undefined);
        if (stopped) return;
        if (controller.signal.aborted) { setReply('Unreachable'); return; }
        if (record(data) && data.observation === null) { setReply('No observation'); return; }
        if (!record(data) || !isMetar(data.observation) || data.observation.observedAtMs > Date.now() + 120_000) {
          setReply('Invalid response');
          return;
        }
        const next = data.observation;
        setReply('Observation received');
        setLatest(previous => !previous || previous.observedAtMs <= next.observedAtMs ? next : previous);
        if (Date.now() - next.observedAtMs < WEATHER_EXPIRES_MS) {
          delay = INTERVAL_MS;
          missed = false;
        }
      } catch {
        if (!stopped) setReply('Unreachable');
      } finally {
        clearTimeout(deadline);
        if (!stopped) timer = setTimeout(poll, delay);
      }
    }
    void poll();
    return () => { stopped = true; request?.abort(); clearTimeout(timer); };
  }, [enabled, visible]);

  const age = enabled && latest ? Math.max(0, now - latest.observedAtMs) : null;
  const freshness = age === null ? 'No observation' : age >= WEATHER_EXPIRES_MS ? 'Expired' : age >= WEATHER_STALE_MS ? 'Stale' : 'Fresh';
  const observation = freshness === 'Fresh' || freshness === 'Stale' ? latest : null;
  const holding = !!observation && reply !== 'Observation received';
  return { observation, freshness, holding, age, reply: enabled ? reply : 'Disabled' as const };
}
