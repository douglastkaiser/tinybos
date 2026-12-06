import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, Request, Response } from 'miniflare';
import { isTransitSnapshot } from '../packages/contracts/transit';

const { outputFiles: [worker] } = await build({
  entryPoints: [fileURLToPath(new URL('../deploy/workers/transit.ts', import.meta.url))],
  bundle: true, platform: 'browser', format: 'esm', write: false,
});

test('transit stays private and off by default, and the independent object retains an upstream denial', { timeout: 20_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-transit-'));
  const endpoint = 'http://tinybos.test/operator/transit';
  const token = 'isolated-operator-authorization-fixture';
  const headers = { authorization: 'Bearer ' + token };
  const expiry = new Date(Date.now() + 90_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  let calls = 0;
  let status = 200;
  const start = (enabled: boolean, persist: string | boolean = false) => new Miniflare({
    cf: false, modules: true, script: worker.text, compatibilityDate: '2026-07-01',
    durableObjects: { TRANSIT: { className: 'Sl1Transit', useSQLite: true } },
    durableObjectsPersist: persist,
    bindings: {
      TRANSIT_PROVIDER: enabled ? 'mbta' : 'off', MBTA_APPROVAL_REF: 'local-fixture', MBTA_APPROVAL_EXPIRES: expiry,
      TRANSIT_ATTEMPTS_PER_DAY: '4', TINYBOS_ORIGIN_TOKEN: token,
    },
    outboundService: (request: Request) => {
      calls++;
      assert.equal(new URL(request.url).hostname, 'api-v3.mbta.com');
      if (status !== 200) return new Response(null, { status });
      const attributes = { latitude: 42.3669, longitude: -71.0187, bearing: 76, updated_at: new Date().toISOString() };
      return Response.json({ data: [{ id: 'fixture-sl1', type: 'vehicle', attributes, relationships: { route: { data: { id: '741' } } } }] });
    },
  });
  let runtime = start(false);
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
  });
  assert.equal((await runtime.dispatchFetch(endpoint, { headers })).status, 404);
  assert.equal(calls, 0);
  await runtime.dispose();

  runtime = start(true);
  assert.equal((await runtime.dispatchFetch(endpoint)).status, 404);
  assert.equal((await runtime.dispatchFetch('http://tinybos.test/api/v1/transit', { headers })).status, 404);
  const read = () => runtime.dispatchFetch(endpoint, { headers });
  await read();
  const deadline = Date.now() + 6000;
  let snapshot: unknown;
  do {
    const response = await read();
    assert.equal(response.status, 200);
    snapshot = (await response.json() as { snapshot: unknown }).snapshot;
    if (!snapshot) await sleep(40);
  } while (!snapshot && Date.now() < deadline);
  assert.ok(isTransitSnapshot(snapshot));
  assert.equal(snapshot.vehicles.length, 1);
  assert.equal(calls, 1);
  await runtime.dispose();

  status = 403;
  runtime = start(true, directory);
  await read();
  const deniedBy = Date.now() + 6000;
  let response = await read();
  while (response.status !== 404 && Date.now() < deniedBy) {
    await sleep(50);
    response = await read();
  }
  assert.equal(response.status, 404);
  assert.equal(calls, 2);
  await runtime.dispose();
  runtime = start(true, directory);
  assert.equal((await read()).status, 404);
  assert.equal(calls, 2);
});

const { outputFiles: [timedWorker] } = await build({
  entryPoints: [fileURLToPath(new URL('./transit-worker-entry.ts', import.meta.url))],
  bundle: true, platform: 'browser', format: 'esm', write: false,
});

const production = 'https://tinybos.com/api/v1/transit';

function productionRuntime(bindings: Record<string, string>, outboundService: (request: Request) => Response, directory?: string) {
  return new Miniflare({
    cf: false, modules: true, script: timedWorker.text, compatibilityDate: '2026-07-01',
    durableObjects: { TRANSIT: { className: 'TestTransit', useSQLite: true } },
    durableObjectsPersist: directory,
    bindings: {
      TRANSIT_SURFACE: 'production', TRANSIT_PROVIDER: 'mbta', MBTA_APPROVAL_REF: 'fixture-owner',
      MBTA_APPROVAL_EXPIRES: '2099-01-01T00:00:00Z', TRANSIT_ATTEMPTS_PER_DAY: '120', ...bindings,
    },
    outboundService,
  });
}

function fixtureBus(at: number, longitude = -71.0187) {
  return Response.json({ data: [{
    id: 'fixture-sl1', type: 'vehicle', attributes: { latitude: 42.3669, longitude, bearing: 76, updated_at: new Date(at).toISOString() },
    relationships: { route: { data: { id: '741' } } },
  }] });
}

test('production serves exact normalized read-only SL1, with demand-free HEAD and a cache bounded by fix expiry', { timeout: 20_000 }, async t => {
  let calls = 0;
  const seen = Date.now() - 175_000;
  const runtime = productionRuntime({ MBTA_API_KEY: 'synthetic-server-only' }, request => {
    calls++;
    const url = new URL(request.url);
    assert.equal(url.hostname + url.pathname, 'api-v3.mbta.com/vehicles');
    assert.equal(url.searchParams.get('filter[route]'), '741');
    assert.equal(request.headers.get('x-api-key'), 'synthetic-server-only');
    assert.equal(request.headers.get('authorization'), null);
    return fixtureBus(seen);
  });
  t.after(() => runtime.dispose());

  const head = await runtime.dispatchFetch(production, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('x-tinybos-transit'), 'enabled');
  assert.equal((await runtime.dispatchFetch(production, { method: 'POST' })).status, 405);
  for (const target of [production + '/', production + '?caller=one', production.replace('tinybos.com', 'tinybos.test'),
    'https://tinybos.com/operator/transit']) {
    assert.equal((await runtime.dispatchFetch(target)).status, 404);
  }
  assert.equal(calls, 0);

  const deadline = Date.now() + 4000;
  let response, snapshot: unknown;
  do {
    response = await runtime.dispatchFetch(production, { headers: { authorization: 'caller-only' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    snapshot = (await response.json() as { snapshot: unknown }).snapshot;
    if (!isTransitSnapshot(snapshot) || !snapshot.vehicles.length) await sleep(20);
  } while ((!isTransitSnapshot(snapshot) || !snapshot.vehicles.length) && Date.now() < deadline);
  assert.ok(isTransitSnapshot(snapshot));
  assert.equal(snapshot.vehicles[0]?.observedAtMs, seen);
  assert.equal(calls, 1);

  const cached = await runtime.dispatchFetch(production);
  assert.equal(cached.headers.get('x-tinybos-transit-cache'), 'HIT');
  assert.deepEqual(await cached.json(), { snapshot });
  await sleep(Math.max(0, seen + 180_000 - Date.now()) + 100);
  const expired = await runtime.dispatchFetch(production);
  assert.notEqual(expired.headers.get('x-tinybos-transit-cache'), 'HIT');
  const body = await expired.json() as { snapshot: { vehicles: unknown[] } };
  assert.deepEqual(body.snapshot.vehicles, []);
  assert.equal(calls, 1);
});

test('production SQLite lease, failure backoff, budget and authorization persist through the expected boundaries', { timeout: 25_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-sl1-'));
  const start = Math.ceil(Date.now() / 1000) * 1000 + 600_000;
  const expiry = start + 2 * 86_400_000;
  const until = new Date(expiry).toISOString().replace('.000Z', 'Z');
  let calls = 0;
  let outage = false;
  const restart = (overrides: Record<string, string> = {}) => productionRuntime({
    MBTA_APPROVAL_EXPIRES: until, TRANSIT_ATTEMPTS_PER_DAY: '2', ...overrides,
  }, () => {
    calls++;
    return outage ? new Response(null, { status: 429, headers: { 'retry-after': '90' } }) : fixtureBus(start);
  }, directory);
  let runtime = restart();
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
  });
  const timed = (at: number, alarm = false) => runtime.dispatchFetch('https://tinybos.com/test-clock?at=' + at + (alarm ? '&alarm' : ''));
  const alarm = async (at: number) => assert.equal((await timed(at, true)).status, 204);
  const snapshot = async (at: number) => (await (await timed(at)).json() as { snapshot: unknown }).snapshot;

  await alarm(start);
  assert.equal(calls, 0, 'no alarm may acquire before demand');
  assert.equal(await snapshot(start), null);
  await alarm(start);
  await alarm(start + 29_999);
  assert.equal(calls, 1, 'acquisition interval is at least 30 seconds');
  const measured = await snapshot(start + 30_000);
  assert.ok(isTransitSnapshot(measured));
  assert.equal(measured.vehicles[0].observedAtMs, start);

  outage = true;
  await alarm(start + 30_000);
  await alarm(start + 60_000);
  assert.equal(calls, 2, 'Retry-After suppresses the normal interval');
  assert.deepEqual(await snapshot(start + 90_000), measured, 'stale fixes retain the measured point and timestamp');
  await runtime.dispose();
  runtime = restart();
  await alarm(start + 120_000);
  assert.equal(calls, 2, 'both attempted requests count after restart');
  assert.equal(await snapshot(start + 180_000), null);
  const nextDay = start + 26 * 3_600_000;
  await alarm(nextDay);
  assert.equal(calls, 2, 'expired demand cannot acquire even after budget recovery');
  await snapshot(nextDay);
  await alarm(nextDay);
  assert.equal(calls, 3, 'new demand can acquire once the hourly buckets roll out');
  assert.equal((await timed(expiry)).status, 404);
  await alarm(expiry);
  assert.equal(calls, 3, 'authorization expiry prevents further acquisition');

  await runtime.dispose();
  runtime = restart({ TRANSIT_PROVIDER: 'off' });
  assert.deepEqual(await (await runtime.dispatchFetch(production)).json(), { snapshot: null });
  assert.equal((await runtime.dispatchFetch(production, { method: 'HEAD' })).headers.get('x-tinybos-transit'), 'disabled');
  await alarm(nextDay + 30_000);
  assert.equal(calls, 3, 'an existing scheduled alarm cannot acquire with the provider disabled');
});
