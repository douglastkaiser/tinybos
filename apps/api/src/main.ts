import { adsbLolProvider } from './provider';
import { replayFrame } from './replay';
import { Ingestion } from './ingestion';
import { createServer } from './server';

function integer(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error('Invalid ' + name);
  return value;
}

const mode = process.env.AIRCRAFT_PROVIDER ?? 'off';
if (mode !== 'off' && mode !== 'fixture') throw new Error('AIRCRAFT_PROVIDER must be off or fixture');
let frame = 0;
const provider = mode === 'fixture' ? adsbLolProvider(async () => replayFrame(frame++, Date.now()), Date.now, true) : undefined;
const feed = new Ingestion(provider, 'fixture', {
  intervalMs: integer('AIRCRAFT_POLL_MS', 4000, 1000, 600_000),
  timeoutMs: integer('AIRCRAFT_TIMEOUT_MS', 3000, 100, 30_000),
  maxRequestsPerDay: integer('AIRCRAFT_DAILY_QUOTA', 25_000, 1, 100_000),
  retryLimit: integer('AIRCRAFT_RETRY_LIMIT', 2, 0, 8),
});
const app = createServer(feed);
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: integer('PORT', 8787, 1, 65535) });
feed.start();
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    feed.disable();
    void app.close();
  });
}
