import { randomUUID } from 'node:crypto';
import { EXPIRE_MS, FUTURE_SKEW_MS, MAX_TRACKS, type AircraftObservation, type AircraftSnapshot } from '../../../packages/contracts/aircraft';
import { ProviderError, type AircraftProvider } from './provider';

export interface PollOptions {
  intervalMs: number;
  timeoutMs: number;
  maxRequestsPerDay: number;
  retryLimit: number;
}

const DAY_MS = 86_400_000;

export class Ingestion {
  readonly epoch = randomUUID();
  readonly metrics = { attempts: 0, failures: 0, rejected: 0, empty: 0, quotaSkips: 0 };
  private readonly tracks = new Map<string, AircraftObservation>();
  private readonly requests: number[] = [];
  private lastSuccessAtMs: number | null = null;
  private lastValidPositionAtMs: number | null = null;
  private lastEmpty = false;
  private consecutiveFailures = 0;
  private pending?: AbortController;
  private nextAt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private previous?: AircraftSnapshot;

  constructor(
    private provider: AircraftProvider | undefined,
    private readonly mode: 'fixture' | 'live',
    private readonly options: PollOptions,
    private readonly now = Date.now,
    private readonly random = Math.random,
  ) {}

  start() {
    if (this.running || !this.provider) return;
    this.running = true;
    const tick = async () => {
      await this.poll();
      if (this.running) this.timer = setTimeout(tick, Math.min(DAY_MS, Math.max(50, this.nextAt - this.now())));
    };
    void tick();
  }

  disable() {
    this.running = false;
    clearTimeout(this.timer);
    this.provider = undefined;
    this.pending?.abort();
    this.tracks.clear();
    this.lastSuccessAtMs = this.lastValidPositionAtMs = null;
  }

  async poll() {
    const now = this.now();
    if (!this.provider || this.pending || now < this.nextAt) return;
    while (this.requests.length && this.requests[0] <= now - DAY_MS) this.requests.shift();
    if (this.requests.length >= this.options.maxRequestsPerDay) {
      this.nextAt = this.requests[0] + DAY_MS;
      this.metrics.quotaSkips++;
      return;
    }
    const controller = new AbortController();
    this.pending = controller;
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);
    this.requests.push(now);
    this.metrics.attempts++;
    this.nextAt = now + this.options.intervalMs;
    try {
      const result = await this.provider.read(controller.signal);
      controller.signal.throwIfAborted();
      const receivedAt = this.now();
      this.expire(receivedAt);
      this.metrics.rejected += result.rejected;
      for (const item of result.tracks) {
        const old = this.tracks.get(item.id);
        if (item.positionAtMs > receivedAt + FUTURE_SKEW_MS || receivedAt - item.positionAtMs >= EXPIRE_MS
          || (old && old.positionAtMs >= item.positionAtMs)) {
          this.metrics.rejected++;
          continue;
        }
        this.tracks.set(item.id, item);
        this.lastValidPositionAtMs = Math.max(this.lastValidPositionAtMs ?? 0, item.positionAtMs);
      }
      const newest = [...this.tracks.values()].sort((a, b) => b.positionAtMs - a.positionAtMs || a.id.localeCompare(b.id));
      for (const item of newest.slice(MAX_TRACKS)) this.tracks.delete(item.id);
      this.lastSuccessAtMs = receivedAt;
      this.lastEmpty = result.empty;
      if (result.empty) this.metrics.empty++;
      this.consecutiveFailures = 0;
    } catch (error) {
      if (!this.provider) return;
      this.metrics.failures++;
      this.consecutiveFailures++;
      const retryAfter = error instanceof ProviderError ? error.retryAfterMs : 0;
      const { intervalMs, retryLimit } = this.options;
      const backoff = this.consecutiveFailures <= retryLimit
        ? Math.min(120_000, intervalMs * 2 ** this.consecutiveFailures) * (1 + this.random() * .2)
        : Math.max(60_000, intervalMs);
      this.nextAt = this.now() + Math.max(intervalMs, backoff, retryAfter);
    } finally {
      clearTimeout(timeout);
      this.pending = undefined;
    }
  }

  private expire(now: number) {
    for (const [id, item] of this.tracks) {
      if (now - item.positionAtMs >= EXPIRE_MS) this.tracks.delete(id);
    }
  }

  snapshot(): AircraftSnapshot {
    const now = this.now();
    this.expire(now);
    const tracks = [...this.tracks.values()];
    const pollAge = now - (this.lastSuccessAtMs ?? -Infinity);
    const positionAge = now - (this.lastValidPositionAtMs ?? -Infinity);
    const health = !this.provider || pollAge >= EXPIRE_MS || (!this.lastEmpty && positionAge >= EXPIRE_MS)
      ? 'unavailable'
      : this.consecutiveFailures || pollAge > Math.max(10_000, this.options.intervalMs * 2)
        || (!this.lastEmpty && positionAge >= 25_000) ? 'delayed' : 'ready';
    const prior = this.previous;
    if (prior && prior.health === health && prior.mode === (this.provider ? this.mode : 'off')
      && prior.lastSuccessAtMs === this.lastSuccessAtMs && prior.lastValidPositionAtMs === this.lastValidPositionAtMs
      && prior.tracks.length === tracks.length && prior.tracks.every((item, index) => item === tracks[index])) return prior;
    return this.previous = {
      v: 1, epoch: this.epoch, sequence: (prior?.sequence ?? -1) + 1,
      mode: this.provider ? this.mode : 'off',
      health, lastSuccessAtMs: this.lastSuccessAtMs, lastValidPositionAtMs: this.lastValidPositionAtMs, tracks,
    };
  }
}
