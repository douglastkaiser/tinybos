import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, Request, Response } from 'miniflare';
import { isMetar, WEATHER_EXPIRES_MS } from '../packages/contracts/weather';

// Adapted from the Work handoff's Miniflare restart and single-owner alarm tests.
const { outputFiles: [worker] } = await build({
  entryPoints: [fileURLToPath(new URL('../deploy/workers/weather-test-entry.ts', import.meta.url))],
  bundle: true, platform: 'browser', format: 'esm', write: false,
});
const path = 'http://tinybos.test/api/v1/weather';

test('one persisted weather owner serves cached observations and backs off across restart', { timeout: 30_000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'tinybos-weather-'));
  const now = Math.floor(Date.now() / 1000) * 1000;
  let calls = 0;
  let fixture = () => Response.json([{ icaoId: 'KBOS', obsTime: now / 1000, visib: '10+', wdir: 'VRB' }]);
  const start = (enabled: boolean) => new Miniflare({
    cf: false, modules: true, script: worker.text, compatibilityDate: '2026-07-01',
    durableObjects: { KBOS_WEATHER: { className: 'TestWeather', useSQLite: true } },
    durableObjectsPersist: directory,
    bindings: {
      WEATHER_PROVIDER: enabled ? 'noaa' : 'off', WEATHER_APPROVAL_REF: 'local-fixture',
      WEATHER_APPROVAL_EXPIRES: new Date(now + 86_400_000).toISOString().replace('.000Z', 'Z'),
      WEATHER_ATTEMPTS_PER_DAY: '4',
    },
    outboundService: (request: Request) => {
      assert.equal(request.url, 'https://aviationweather.gov/api/data/metar?ids=KBOS&format=json');
      calls++;
      return fixture();
    },
  });
  let runtime = start(true);
  t.after(async () => {
    await runtime.dispose();
    await rm(directory, { recursive: true, force: true });
  });
  const tick = async () => {
    const response = await runtime.dispatchFetch('http://tinybos.test/tick');
    assert.equal(response.status, 204, await response.text());
  };
  const alarm = async (at: number) => {
    assert.equal((await runtime.dispatchFetch('http://tinybos.test/test-alarm?now=' + at)).status, 204);
  };
  const snapshot = async (testPath = path) =>
    (await (await runtime.dispatchFetch(testPath)).json() as { observation: unknown }).observation;

  assert.equal(await snapshot(), null);
  await Promise.all(Array.from({ length: 8 }, tick));
  const until = Date.now() + 5000;
  while (calls === 0 && Date.now() < until) await sleep(30);
  assert.equal(calls, 1);
  let initial: unknown;
  do {
    initial = await snapshot();
    if (!initial) await sleep(30);
  } while (!initial && Date.now() < until);
  assert.ok(isMetar(initial));
  assert.equal(initial.observedAtMs, now);
  assert.equal(initial.visibilityAtLeast, true);
  let cached = false;
  const cacheDeadline = Date.now() + 3000;
  do {
    const response = await runtime.dispatchFetch(path);
    cached = response.headers.get('x-tinybos-weather-cache') === 'HIT';
    await response.text();
    if (!cached) await sleep(30);
  } while (!cached && Date.now() < cacheDeadline);
  assert.ok(cached, 'a repeat weather read should hit the regional cache');
  const beforeDue = now + 299_000;
  await alarm(beforeDue);
  const views = await Promise.all(Array.from({ length: 50 }, () => snapshot()));
  assert.ok(views.every(value => JSON.stringify(value) === JSON.stringify(initial)));
  assert.equal(calls, 1);
  assert.equal(await (await runtime.dispatchFetch(path, { method: 'HEAD' })).text(), '');
  assert.equal((await runtime.dispatchFetch(path, { method: 'POST' })).status, 405);
  assert.equal((await runtime.dispatchFetch(path + '?other=1')).status, 404);
  assert.equal((await runtime.dispatchFetch('http://tinybos.test/api/v1/state')).status, 404);

  fixture = () => new Response(null, { status: 429, headers: { 'retry-after': '1800' } });
  await alarm(now + 305_000);
  assert.equal(calls, 2);
  await runtime.dispose();
  runtime = start(true);
  await alarm(now + 900_000);
  assert.equal(calls, 2);
  assert.deepEqual(await snapshot(), initial);

  fixture = () => Response.json([{ icaoId: 'KJFK', obsTime: now / 1000 }, { icaoId: 'KBOS', obsTime: now / 1000 - 1000 }]);
  await alarm(now + 2_110_000);
  assert.equal(calls, 3);
  assert.deepEqual(await snapshot('http://tinybos.test/report'), initial);
  fixture = () => new Response('provider offline', { status: 503 });
  await alarm(now + WEATHER_EXPIRES_MS);
  assert.equal(calls, 4);
  assert.equal(await snapshot('http://tinybos.test/report'), null);
  await alarm(now + WEATHER_EXPIRES_MS + 400_000);
  assert.equal(calls, 4);

  await runtime.dispose();
  runtime = start(false);
  await tick();
  await alarm(now + WEATHER_EXPIRES_MS + 500_000);
  assert.equal(await snapshot(), null);
  const disabled = await runtime.dispatchFetch(path);
  assert.equal(disabled.headers.get('x-tinybos-weather-cache'), null);
  assert.equal(disabled.headers.get('cache-control'), 'no-store');
  await disabled.text();
  assert.equal(calls, 4);
});
