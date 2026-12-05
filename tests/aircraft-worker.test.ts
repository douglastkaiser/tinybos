import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { Miniflare, type MiniflareOptions, type WebSocket } from 'miniflare';
import { isSnapshot, type AircraftSnapshot } from '../packages/contracts/aircraft';

const { outputFiles: [worker] } = await build({
  entryPoints: [fileURLToPath(new URL('../deploy/workers/aircraft-fixture.ts', import.meta.url))],
  bundle: true, write: false, format: 'esm', platform: 'browser',
});
const token = 'local-synthetic-fixture-test-token-only';
const endpoint = 'http://tinybos.test';
const headers = { authorization: 'Bearer ' + token };
const upgrades = { ...headers, upgrade: 'websocket' };
const scriptName = 'aircraft-fixture-test';

function options(directory: string | undefined, attempts: number, viewers: number, expiry = Date.now() + 300_000): MiniflareOptions {
  return {
    name: scriptName, cf: false, modules: true, script: worker.text, compatibilityDate: '2026-07-01',
    durableObjects: { AIRCRAFT: { className: 'AircraftFixture', useSQLite: true } },
    durableObjectsPersist: directory ?? false,
    bindings: {
      AIRCRAFT_FIXTURE: 'on', FIXTURE_TOKEN: token, FIXTURE_APPROVAL_REF: 'local-fixture',
      FIXTURE_APPROVAL_EXPIRES: new Date(expiry).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      FIXTURE_ATTEMPTS_PER_DAY: String(attempts), FIXTURE_MAX_VIEWERS: String(viewers),
    },
  };
}

function start(directory: string | undefined, attempts: number, viewers: number, expiry?: number) {
  return new Miniflare(options(directory, attempts, viewers, expiry));
}

const metrics = async (runtime: Miniflare) => {
  const response = await runtime.dispatchFetch(endpoint + '/fixture/metrics', { headers });
  assert.equal(response.status, 200);
  return await response.json() as { attempts: number; nextPoll: number; viewers: number; sequence: number };
};

async function waitFor<T>(probe: () => T | Promise<T>, timeout = 12_000): Promise<NonNullable<T>> {
  const deadline = performance.now() + timeout;
  do {
    const value = await probe();
    if (value) return value;
    await sleep(40);
  } while (performance.now() < deadline);
  assert.fail('Timed out waiting for fixture activity');
}

async function connect(runtime: Miniflare, ack = true) {
  const opened = await runtime.dispatchFetch(endpoint + '/fixture/aircraft', { headers: upgrades });
  assert.equal(opened.status, 101, opened.status === 101 ? '' : await opened.text());
  const socket: WebSocket | null = opened.webSocket;
  assert.ok(socket);
  const snapshots: AircraftSnapshot[] = [];
  let lastAt = 0;
  let closeCode = 0;
  let bytes = 0;
  socket.addEventListener('message', event => {
    const data = String(event.data);
    const value: unknown = JSON.parse(data);
    assert.ok(isSnapshot(value));
    assert.equal(value.mode, 'fixture');
    snapshots.push(value);
    lastAt = performance.now();
    bytes += Buffer.byteLength(data);
    if (ack && socket.readyState === 1) socket.send('ack:' + value.sequence);
  });
  socket.addEventListener('close', event => { closeCode = event.code; });
  socket.accept();
  return { socket, snapshots, lastAt: () => lastAt, bytes: () => bytes, closeCode: () => closeCode };
}

// The workerd timing and persistence checks follow Work's existing local.test.mjs.
test('one fixture acquisition per interval with full snapshots and bounded fan-out', { timeout: 60_000 }, async t => {
  const runtime = start(undefined, 20, 1000);
  t.after(() => runtime.dispose());
  assert.equal((await runtime.dispatchFetch(endpoint + '/api/v1/state', { headers })).status, 404);
  assert.equal((await runtime.dispatchFetch(endpoint + '/fixture/aircraft', { headers: { upgrade: 'websocket' } })).status, 404);
  const clients: Array<Awaited<ReturnType<typeof connect>>> = [];
  let previous: AircraftSnapshot | undefined;
  for (const viewers of [1, 10, 100, 1000]) {
    const begin = performance.now();
    const newClients = await Promise.all(Array.from({ length: viewers - clients.length }, () => connect(runtime)));
    clients.push(...newClients);
    const before = await metrics(runtime);
    const update = await waitFor(() => clients.every(client => client.snapshots.some(snapshot => snapshot.sequence > before.sequence))
      ? clients[0].snapshots.at(-1) : undefined);
    const after = await metrics(runtime);
    assert.equal(update.sequence, before.sequence + 1);
    assert.equal(after.attempts, update.sequence);
    assert.ok(update.tracks.length > 100);
    if (previous?.lastSuccessAtMs && update.lastSuccessAtMs && update.sequence === previous.sequence + 1) {
      const spacing = update.lastSuccessAtMs - previous.lastSuccessAtMs;
      assert.ok(spacing >= 5000 && spacing < 9000, `Observed local alarm spacing: ${spacing} ms`);
      t.diagnostic(`Local acquisition spacing: ${spacing} ms`);
    }
    previous = update;
    const lastDeliveries = clients.map(client => client.lastAt());
    const frame = JSON.stringify(update);
    t.diagnostic(`${viewers} viewers: ${(performance.now() - begin).toFixed(0)} ms connect-to-measure, `
      + `${(Math.max(...lastDeliveries) - Math.min(...lastDeliveries)).toFixed(1)} ms receive spread, `
      + `${Buffer.byteLength(frame)} bytes JSON / ${gzipSync(frame).byteLength} gzip reference, `
      + `${clients.reduce((bytes, client) => bytes + client.bytes(), 0)} cumulative payload bytes`);
  }
  const over = await runtime.dispatchFetch(endpoint + '/fixture/aircraft', { headers: upgrades });
  assert.equal(over.status, 503);
  for (const client of clients.slice(1)) client.socket.close();
  const failed = await waitFor(() => clients[0].snapshots.find(snapshot => snapshot.sequence === 7));
  assert.equal(failed.health, 'delayed');
  assert.ok(failed.tracks.length > 100);
  const recovered = await waitFor(() => clients[0].snapshots.find(snapshot => snapshot.sequence === 8));
  assert.equal(recovered.health, 'ready');
  clients[0].socket.close();
});

test('hibernated sockets resume after eviction, and hidden or slow viewers release demand', { timeout: 45_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-aircraft-ws-'));
  const runtime = start(directory, 20, 2);
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
  });
  const slow = await connect(runtime, false);
  const visible = await connect(runtime);
  const initial = await waitFor(() => visible.snapshots.find(value => value.sequence >= 1));
  await runtime.unsafeEvictDurableObject(scriptName, 'AircraftFixture', { name: 'synthetic-boston', webSockets: 'hibernate' });
  const snapshot = await waitFor(() => visible.snapshots.find(value => value.sequence > initial.sequence));
  assert.equal(snapshot.epoch, initial.epoch);
  assert.equal(visible.closeCode(), 0);
  const scheduled = await metrics(runtime);
  assert.equal(slow.snapshots.length, 1);
  visible.socket.send('pause');
  await waitFor(() => visible.closeCode() === 1000);
  await waitFor(async () => (await metrics(runtime)).viewers === 0, 18_000);
  const idle = await metrics(runtime);
  await sleep(5300);
  assert.equal((await metrics(runtime)).attempts, idle.attempts);

  await runtime.setOptions(options(directory, 19, 2));
  const reopened = await metrics(runtime);
  assert.equal(reopened.attempts, idle.attempts);
  assert.ok(reopened.nextPoll >= scheduled.nextPoll);
  const reconnected = await connect(runtime);
  const recovered = await waitFor(() => reconnected.snapshots.find(value => value.sequence > snapshot.sequence));
  assert.equal(recovered.epoch, snapshot.epoch);
  assert.ok(recovered.tracks.length > 100);
  reconnected.socket.close();
});

test('persisted quota and authorization expiry close fixture sockets', { timeout: 28_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-aircraft-cap-'));
  let runtime = start(directory, 1, 1);
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
  });
  const client = await connect(runtime);
  await waitFor(() => client.snapshots.find(value => value.sequence === 1));
  await runtime.dispose();
  runtime = start(directory, 1, 1);
  const reopened = await connect(runtime);
  await waitFor(() => reopened.closeCode() === 1013);
  assert.equal((await metrics(runtime)).attempts, 1);
  await runtime.dispose();

  runtime = start(undefined, 20, 1, Date.now() + 8000);
  const expiring = await connect(runtime);
  await waitFor(() => expiring.closeCode() === 1008);
  assert.equal((await runtime.dispatchFetch(endpoint + '/fixture/metrics', { headers })).status, 404);
});
