import { isSnapshot, record } from '../../packages/contracts/aircraft';

const origin = new URL(process.env.TINYBOS_PILOT_ORIGIN ?? '');
const token = process.env.AIRCRAFT_PILOT_TOKEN;
const minutes = Number(process.env.TINYBOS_SAMPLE_MINUTES ?? 30);
if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/'
  || origin.search || origin.hash || !token || token.length < 32 || !Number.isInteger(minutes) || minutes < 1 || minutes > 30) {
  throw new Error('Set the approved HTTPS origin, private pilot bearer, and an integer sample duration of 1–30 minutes');
}

const headers = { authorization: 'Bearer ' + token };
const get = (path: string, authorized = true) => fetch(new URL(path, origin), {
  headers: authorized ? headers : undefined, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
});
const first = await get('/api/v1/state', false);
if (first.status !== 404) throw new Error('Public state must be disabled for this pilot');
await first.body?.cancel();
const initial = await get('/api/v1/health');
if (!initial.ok) throw new Error('Pilot health is unavailable');
const health: unknown = await initial.json();
if (!record(health) || health.source !== 'adsb-fi' || health.mode !== 'live') throw new Error('The authorized adsb.fi pilot is not running');
const privateState = await get('/api/v1/pilot/state');
if (!privateState.ok) throw new Error('The private pilot snapshot is unavailable');
await privateState.body?.cancel();
console.log(JSON.stringify({ kind: 'initial-health', at: Date.now(), health }));

const started = Date.now();
const startedMono = performance.now();
const seen = new Map<string, number>();
const gaps: number[] = [];
const sourceAge: number[] = [];
const sampleLag: number[] = [];
let failedSamples = 0;
let samples = 0;
let previousEpoch: string | undefined;
let restarts = 0;
const displayUntil = minutes * 60_000;

for (let offset = 0; offset < displayUntil; offset += 5000) {
  const wait = startedMono + offset - performance.now();
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  if (performance.now() - startedMono >= displayUntil) break;
  try {
    const response = await get('/api/v1/pilot/state');
    if (response.status === 404 || response.status === 401 || response.status === 403) {
      console.log(JSON.stringify({ kind: 'pilot-access-ended', at: Date.now(), status: response.status }));
      break;
    }
    if (!response.ok) throw new Error('Snapshot unavailable');
    const snapshot: unknown = await response.json();
    const at = Date.now();
    if (!isSnapshot(snapshot) || snapshot.mode !== 'live') throw new Error('Invalid pilot snapshot');
    if (previousEpoch && previousEpoch !== snapshot.epoch) restarts++;
    previousEpoch = snapshot.epoch;
    samples++;
    let newFixes = 0;
    for (const track of snapshot.tracks) {
      const last = seen.get(track.id);
      if (last !== undefined && last >= track.positionAtMs) continue;
      if (last !== undefined) gaps.push(track.positionAtMs - last);
      seen.set(track.id, track.positionAtMs);
      sourceAge.push(track.receivedAtMs - track.positionAtMs);
      sampleLag.push(at - track.positionAtMs);
      newFixes++;
    }
    console.log(JSON.stringify({ kind: 'sample', at, health: snapshot.health, newFixes,
      ground: snapshot.tracks.filter(track => track.groundState === 'ground').length,
      air: snapshot.tracks.filter(track => track.groundState === 'air').length }));
  } catch {
    failedSamples++;
    console.log(JSON.stringify({ kind: 'sample-failed', at: Date.now() }));
  }
  // Skip missed intervals if an upstream snapshot request ran longer than five seconds.
  offset = Math.max(offset, Math.floor((performance.now() - startedMono) / 5000) * 5000);
}

function percentiles(values: number[]) {
  const sorted = values.sort((a, b) => a - b);
  return { count: sorted.length, p50: sorted[Math.ceil(.50 * sorted.length) - 1] ?? null,
    p95: sorted[Math.ceil(.95 * sorted.length) - 1] ?? null };
}
console.log(JSON.stringify({ kind: 'summary', started, samples, failedSamples, restarts,
  sourceAgeMs: percentiles(sourceAge), operatorFetchLagMs: percentiles(sampleLag),
  fixIntervalMs: percentiles(gaps), gapsOver15Seconds: gaps.filter(gap => gap > 15_000).length }));
const final = await get('/api/v1/health');
if (final.ok) console.log(JSON.stringify({ kind: 'final-health', at: Date.now(), health: await final.json() }));
