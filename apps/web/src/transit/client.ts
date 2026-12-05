import { useEffect, useState } from 'react';
import { record } from '../../../../packages/contracts/aircraft';
import { isTransitSnapshot, TRANSIT_EXPIRES_MS, TRANSIT_POLL_MS, type TransitSnapshot, type TransitVehicle } from '../../../../packages/contracts/transit';

interface TransitSamples {
  snapshot: TransitSnapshot;
  previous: ReadonlyMap<string, TransitVehicle>;
  animateFromMs: number;
}

export function useTransit(source: TransitSnapshot['source'] | null, shown: boolean, visible: boolean) {
  const [samples, setSamples] = useState<TransitSamples | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!source || !shown || !visible) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const updateClock = setInterval(() => setNow(Date.now()), 5000);
    let consecutive = false;
    async function poll() {
      setNow(Date.now());
      try {
        const reply = await fetch('/api/v1/transit', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) });
        if (controller.signal.aborted) return;
        if (reply.status === 404) { setSamples(null); consecutive = false; return; }
        if (!reply.ok) { consecutive = false; return; }
        const data: unknown = await reply.json();
        if (controller.signal.aborted) return;
        const next = record(data) ? data.snapshot : undefined;
        if (next === null) { setSamples(null); consecutive = false; }
        else if (isTransitSnapshot(next) && next.source === source && next.receivedAtMs <= Date.now() + TRANSIT_POLL_MS) {
          const animateFromMs = Date.now();
          const continuous = consecutive;
          setNow(animateFromMs);
          setSamples(current => {
            if (current && next.receivedAtMs <= current.snapshot.receivedAtMs) return current;
            const previous = continuous && current && next.receivedAtMs - current.snapshot.receivedAtMs <= TRANSIT_POLL_MS * 1.5
              ? new Map(current.snapshot.vehicles.map(vehicle => [vehicle.id, vehicle])) : new Map<string, TransitVehicle>();
            return { snapshot: next, previous, animateFromMs };
          });
          consecutive = true;
        } else consecutive = false;
      } catch {
        consecutive = false;
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, TRANSIT_POLL_MS);
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); clearInterval(updateClock); };
  }, [source, shown, visible]);
  const snapshot = samples?.snapshot;
  const current = shown && snapshot?.source === source && now - snapshot.receivedAtMs < TRANSIT_EXPIRES_MS;
  return { available: !!current, now, samples,
    vehicles: current ? snapshot.vehicles.filter(vehicle => now - vehicle.observedAtMs < TRANSIT_EXPIRES_MS) : [] };
}
