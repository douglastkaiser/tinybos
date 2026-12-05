import { useEffect, useState } from 'react';
import { record } from '../../../../packages/contracts/aircraft';
import { isTransitSnapshot, TRANSIT_EXPIRES_MS, TRANSIT_POLL_MS, type TransitSnapshot } from '../../../../packages/contracts/transit';

export function useTransit(source: TransitSnapshot['source'] | null, shown: boolean, visible: boolean) {
  const [snapshot, setSnapshot] = useState<TransitSnapshot | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!source || !shown || !visible) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const updateClock = setInterval(() => setNow(Date.now()), 5000);
    async function poll() {
      setNow(Date.now());
      try {
        const reply = await fetch('/api/v1/transit', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) });
        if (controller.signal.aborted) return;
        if (reply.status === 404) { setSnapshot(null); return; }
        if (!reply.ok) return;
        const data: unknown = await reply.json();
        if (controller.signal.aborted || !record(data)) return;
        const next = data.snapshot;
        if (next === null) setSnapshot(null);
        else if (isTransitSnapshot(next) && next.source === source && next.receivedAtMs <= Date.now() + TRANSIT_POLL_MS) {
          setSnapshot(previous => !previous || next.receivedAtMs >= previous.receivedAtMs ? next : previous);
        }
      } catch {
        // Valid observations are held at their reported point until expiry.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, TRANSIT_POLL_MS);
      }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); clearInterval(updateClock); };
  }, [source, shown, visible]);
  const current = shown && snapshot?.source === source && now - snapshot.receivedAtMs < TRANSIT_EXPIRES_MS;
  return { available: !!current, now, vehicles: current ? snapshot.vehicles.filter(vehicle => now - vehicle.observedAtMs < TRANSIT_EXPIRES_MS) : [] };
}
