import { useEffect, useMemo, useState } from 'react';
import { EXPIRE_MS, isSnapshot, type AircraftSnapshot, type FeedHealth } from '../../../../packages/contracts/aircraft';
import type { LonLat } from '../../../../packages/geo/enu';
import { AircraftEngine } from './engine';

export type TrafficMode = 'demo' | 'fixture' | 'live';
export const CLIENT_POLL_MS = 5000;

export class AircraftClient {
  snapshot?: AircraftSnapshot;
  private etag?: string;
  private failed = false;

  constructor(private readonly engine: AircraftEngine, private readonly mode: 'fixture' | 'live',
    private readonly request: typeof fetch = (input, init) => fetch(input, init)) {}

  async refresh(signal: AbortSignal) {
    try {
      const response = await this.request('/api/v1/state', {
        signal, cache: 'no-cache', headers: this.etag ? { 'If-None-Match': this.etag } : {},
      });
      if (response.status !== 304) {
        if (!response.ok) throw new Error('Aircraft snapshot unavailable');
        const state: unknown = await response.json();
        signal.throwIfAborted();
        if (!isSnapshot(state) || (state.mode !== this.mode && state.mode !== 'off')) throw new Error('Invalid aircraft snapshot');
        const previous = this.snapshot;
        if (previous?.epoch === state.epoch && state.sequence < previous.sequence) throw new Error('Older aircraft snapshot');
        this.engine.apply(state);
        this.snapshot = state;
        this.etag = response.headers.get('etag') ?? undefined;
      } else if (!this.snapshot) throw new Error('Aircraft snapshot missing');
      this.failed = false;
    } catch {
      this.failed = true;
    }
  }

  health(now = Date.now()): FeedHealth {
    const state = this.snapshot;
    if (!state || state.lastSuccessAtMs === null || state.health === 'unavailable'
      || now - state.lastSuccessAtMs >= EXPIRE_MS) return 'unavailable';
    return this.failed || state.health === 'delayed' || now - state.lastSuccessAtMs > 15_000 ? 'delayed' : 'ready';
  }
}

export function useAircraftFeed(origin: LonLat, mode: TrafficMode) {
  const engine = useMemo(() => new AircraftEngine(origin), [origin]);
  const [view, setView] = useState<{ ids: string[]; health: FeedHealth; now: number; latestPositionAtMs: number | null }>({
    ids: [], health: 'unavailable', now: Date.now(), latestPositionAtMs: null,
  });
  useEffect(() => {
    if (mode === 'demo') return;
    const client = new AircraftClient(engine, mode);
    const lifetime = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active: AbortController | undefined;
    const update = () => {
      if (document.hidden) return;
      const now = Date.now();
      const ids = engine.active(now);
      const latest = ids.reduce((time, id) => Math.max(time, engine.measured(id, now)?.positionAtMs ?? 0), 0);
      setView({ ids, health: client.health(now), now, latestPositionAtMs: latest || null });
    };
    const poll = async () => {
      if (active || lifetime.signal.aborted || document.hidden) return;
      const controller = new AbortController();
      active = controller;
      clearTimeout(timer);
      const deadline = setTimeout(() => controller.abort(), 4000);
      try {
        await client.refresh(controller.signal);
        if (!lifetime.signal.aborted) update();
      } finally {
        clearTimeout(deadline);
        active = undefined;
        if (!lifetime.signal.aborted && !document.hidden) timer = setTimeout(poll, CLIENT_POLL_MS);
      }
    };
    const visibility = () => {
      if (document.hidden) clearTimeout(timer);
      else { update(); void poll(); }
    };
    const prune = setInterval(update, 1000);
    document.addEventListener('visibilitychange', visibility);
    void poll();
    return () => {
      lifetime.abort();
      active?.abort();
      clearTimeout(timer);
      clearInterval(prune);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [engine, mode]);
  return { engine, ...view };
}
