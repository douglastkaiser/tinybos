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
