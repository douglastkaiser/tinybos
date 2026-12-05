import { randomUUID } from 'node:crypto';
import { EXPIRE_MS, FUTURE_SKEW_MS, MAX_TRACKS, type AircraftObservation, type AircraftSnapshot } from '../../../packages/contracts/aircraft';
import { DAY_MS, QuotaLedgerLost, type RequestQuota } from './quota';
import { ProviderError, type AircraftProvider } from './provider';

export interface PollOptions {
  intervalMs: number;
  timeoutMs: number;
  maxRequestsPerDay: number;
  retryLimit: number;
  stopAtMs?: number;
}

export class Ingestion {
  readonly epoch = randomUUID();
  readonly source: AircraftProvider['source'] | null;
  readonly metrics = { lastUpstreamStatus: 0, attempts: 0, failures: 0, rejected: 0, empty: 0, quotaSkips: 0, quotaErrors: 0, rateLimits: 0, groundFixes: 0, airborneFixes: 0, unknownFixes: 0 };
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
    private readonly quota?: RequestQuota,
  ) { this.source = provider?.source ?? null; }

  start() {
    if (this.running || !this.provider) return;
    this.running = true;
    const tick = async () => {
      await this.poll();
      if (this.running) this.timer = setTimeout(tick, Math.min(DAY_MS, Math.max(50, Math.min(this.nextAt, this.options.stopAtMs ?? Infinity) - this.now())));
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
    if (now >= (this.options.stopAtMs ?? Infinity)) this.disable();
    if (!this.provider || this.pending || now < this.nextAt) return;
    try {
      const blockedUntil = this.quota ? this.quota.reserve(now) : this.reserveFixture(now);
      if (blockedUntil !== null) {
        this.nextAt = blockedUntil;
        this.metrics.quotaSkips++;
        return;
      }
    } catch (error) {
      this.nextAt = now + 60_000;
      this.metrics.quotaErrors++;
      if (error instanceof QuotaLedgerLost) this.disable();
      return;
    }
    const controller = new AbortController();
    this.pending = controller;
    const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs);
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
        if (item.groundState === 'ground') this.metrics.groundFixes++;
        else if (item.groundState === 'air') this.metrics.airborneFixes++;
        else this.metrics.unknownFixes++;
        this.lastValidPositionAtMs = Math.max(this.lastValidPositionAtMs ?? 0, item.positionAtMs);
      }
      const newest = [...this.tracks.values()].sort((a, b) => b.positionAtMs - a.positionAtMs || a.id.localeCompare(b.id));
      for (const item of newest.slice(MAX_TRACKS)) this.tracks.delete(item.id);
      this.lastSuccessAtMs = receivedAt;
      this.metrics.lastUpstreamStatus = 200;
      this.lastEmpty = result.empty;
      if (result.empty) this.metrics.empty++;
      this.consecutiveFailures = 0;
    } catch (error) {
      if (!this.provider) return;
      this.metrics.failures++;
      this.consecutiveFailures++;
      const retryAfter = error instanceof ProviderError ? error.retryAfterMs : 0;
      const status = error instanceof ProviderError ? error.status : 0;
      this.metrics.lastUpstreamStatus = status;
      if (status === 429) this.metrics.rateLimits++;
      const accessRejected = status === 401 || status === 403;
      const { intervalMs, retryLimit } = this.options;
      const backoff = this.consecutiveFailures <= retryLimit
        ? Math.min(120_000, intervalMs * 2 ** this.consecutiveFailures) * (1 + this.random() * .2)
        : Math.max(60_000, intervalMs);
      const minimumDelay = accessRejected ? DAY_MS : status === 429 ? 60_000 : 0;
      this.nextAt = this.now() + Math.max(intervalMs, backoff, retryAfter, minimumDelay);
      try {
        this.quota?.defer(this.nextAt);
      } catch (error) {
        this.metrics.quotaErrors++;
        if (error instanceof QuotaLedgerLost) this.disable();
      }
      if (accessRejected) this.disable();
    } finally {
      clearTimeout(timeout);
      this.pending = undefined;
    }
  }

  private reserveFixture(now: number) {
    while (this.requests.length && this.requests[0] <= now - DAY_MS) this.requests.shift();
    if (this.requests.length >= this.options.maxRequestsPerDay) return this.requests[0] + DAY_MS;
    this.requests.push(now);
    return null;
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
