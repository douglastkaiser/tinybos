import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { test } from 'node:test';
import { URL } from 'node:url';
import { build } from 'esbuild';
import { Miniflare } from 'miniflare';
import { isSnapshot } from '../../packages/contracts/aircraft.ts';

const { outputFiles: [worker] } = await build({
  entryPoints: [new URL('./worker.ts', import.meta.url).pathname],
  bundle: true, write: false, format: 'esm', platform: 'browser',
});

function start(directory, limit) {
  return new Miniflare({
    modules: true, script: worker.text, compatibilityDate: '2026-07-01',
    durableObjects: { AIRCRAFT: { className: 'AircraftObject', useSQLite: true } },
    durableObjectsPersist: directory, bindings: { ATTEMPT_LIMIT: String(limit) },
  });
}

const request = (runtime, suffix, init) => runtime.dispatchFetch('http://localhost/fixture/' + suffix, init);
const metrics = async runtime => (await request(runtime, 'metrics')).json();
const state = async runtime => (await request(runtime, 'state')).json();

async function waitFor(probe, maxMs = 9000) {
  const deadline = performance.now() + maxMs;
  do {
    const value = await probe();
    if (value) return value;
    await sleep(100);
  } while (performance.now() < deadline);
  assert.fail('Timed out waiting for local Durable Object');
}

test('real alarms, concurrent delivery, restart, outage recovery and idle stop', { timeout: 85000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-do-'));
  let runtime = start(directory, 20);
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { force: true, recursive: true });
  });
  assert.equal((await metrics(runtime)).attempts, 0);
  assert.equal((await runtime.dispatchFetch('http://localhost/api/v1/state')).status, 404);
  await state(runtime);
  const first = await waitFor(async () => {
    const value = await state(runtime);
    return value.sequence === 1 && value;
  });
  assert.ok(isSnapshot(first));
  assert.equal(first.mode, 'fixture');
  assert.ok(first.tracks.length > 100);
  const tag = (await request(runtime, 'state')).headers.get('etag');
  const timings = await Promise.all(Array.from({ length: 200 }, async () => {
    const began = performance.now();
    const response = await request(runtime, 'state', { headers: { 'if-none-match': tag } });
    assert.equal(response.status, 304);
    return performance.now() - began;
  }));
  assert.equal((await metrics(runtime)).attempts, 1);
  timings.sort((a, b) => a - b);
  t.diagnostic(`200 concurrent conditional GETs p50/p95 = ${timings[99].toFixed(1)}/${timings[189].toFixed(1)}ms, synthetic snapshot gzip = ${gzipSync(JSON.stringify(first)).byteLength} bytes`);

  const scheduled = (await metrics(runtime)).nextPoll;
  await runtime.dispose();
  runtime = start(directory, 20);
  const reopened = await metrics(runtime);
  assert.equal(reopened.attempts, 1);
  assert.equal(reopened.nextPoll, scheduled);
  const afterRestart = await waitFor(async () => (await metrics(runtime)).attempts === 2 && state(runtime));
  assert.equal(afterRestart.epoch, first.epoch);
  assert.equal(afterRestart.sequence, 2);
  const interval = afterRestart.lastSuccessAtMs - first.lastSuccessAtMs;
  assert.ok(interval >= 5000 && interval < 9000, `observed local cadence ${interval}ms`);
  t.diagnostic(`post-restart alarm spacing: ${interval}ms`);

  const failed = await waitFor(async () => {
    const value = await state(runtime);
    return value.sequence >= 7 && value.health === 'delayed' && value;
  }, 35000);
  assert.equal(failed.sequence, 7);
  assert.ok(failed.tracks.length > 0);
  const healed = await waitFor(async () => {
    const value = await state(runtime);
    return value.sequence > failed.sequence && value.health === 'ready' && value;
  });
  assert.ok(isSnapshot(healed));
  const deadline = (await metrics(runtime)).leaseThrough;
  await sleep(Math.max(0, deadline - Date.now()) + 400);
  const stopped = await metrics(runtime);
  await sleep(5200);
  assert.equal((await metrics(runtime)).attempts, stopped.attempts);
});

test('daily cap remains exhausted through a runtime restart', { timeout: 26000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-do-cap-'));
  let runtime = start(directory, 1);
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { force: true, recursive: true });
  });
  await state(runtime);
  await waitFor(async () => (await metrics(runtime)).attempts === 1);
  await runtime.dispose();
  runtime = start(directory, 1);
  await state(runtime);
  const blocked = await waitFor(async () => {
    const value = await metrics(runtime);
    return value.nextPoll - Date.now() > 23 * 60 * 60 * 1000 && value;
  });
  assert.equal(blocked.attempts, 1);
  assert.equal((await state(runtime)).sequence, 1);
});
