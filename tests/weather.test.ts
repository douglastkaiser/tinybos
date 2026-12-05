import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ingestion } from '../apps/api/src/ingestion';
import { createServer } from '../apps/api/src/server';
import { noaaMetarTransport, normalizeMetar, WeatherCache } from '../apps/api/src/weather';
import { environmentAt, environmentPreset, sunElevation } from '../apps/web/src/world/environment';
import { WEATHER_EXPIRES_MS } from '../packages/contracts/weather';

const now = Date.parse('2026-12-04T20:00:00Z');
// Synthetic KBOS METAR fields from the documented AWC schema.
const row = { icaoId: 'KBOS', obsTime: now / 1000, clouds: [{ cover: 'FEW' }, { cover: 'BKN' }],
  visib: '10+', wdir: 'VRB', wspd: 8, wgst: 14, wxString: '-SHRASN BR' };

test('the shared NOAA transport requests only KBOS and preserves empty reports and throttling', async () => {
  const signal = new AbortController().signal;
  const noReport = noaaMetarTransport(async (url, init) => {
    assert.equal(url, 'https://aviationweather.gov/api/data/metar?ids=KBOS&format=json');
    assert.equal(init?.signal, signal);
    assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).get('user-agent'), 'TinyBOS weather (https://tinybos.com)');
    return new Response(null, { status: 204 });
  });
  assert.deepEqual(await noReport(signal), []);

  const throttled = noaaMetarTransport(async () => new Response(null, {
    status: 429, headers: { 'retry-after': '600' },
  }));
  await assert.rejects(throttled(signal), { status: 429, retryAfterMs: 600_000 });

  const redirected = noaaMetarTransport(async () => new Response(null, {
    status: 302, headers: { location: 'https://example.test' },
  }));
  await assert.rejects(redirected(signal), { status: 302 });
});

test('METAR validates station, timestamp and filters present weather without using accumulation', () => {
  const weather = normalizeMetar([row, { ...row, icaoId: 'KJFK' }, { ...row, obsTime: now },
    { ...row, obsTime: row.obsTime - 3600, visib: 2 }], now);
  assert.deepEqual(weather, { station: 'KBOS', observedAtMs: now, cloud: 'BKN', visibilitySm: 10,
    visibilityAtLeast: true, windFromDeg: 'VRB', windKt: 8, gustKt: 14, precipitation: 'mixed' });
  assert.equal(normalizeMetar([{ ...row, wxString: 'VCSH FZFG', precip: .04 }], now)?.precipitation, null);
  assert.equal(normalizeMetar([{ ...row, wxString: 'FZDZ' }], now)?.precipitation, 'rain');
  assert.equal(normalizeMetar([{ ...row, wxString: '+GR' }], now)?.precipitation, 'ice');
  assert.equal(normalizeMetar([], now), null);
});

test('viewer requests use central weather cache, stale data expires, and a later report recovers', async () => {
  let clock = now;
  let calls = 0;
  const weather = new WeatherCache(async () => {
    calls++;
    if (calls === 2) throw new Error('test outage');
    if (calls === 3) return [];
    return [{ ...row, obsTime: clock / 1000 }];
  }, () => clock);
  const app = createServer(new Ingestion(undefined, 'fixture', {
    intervalMs: 5000, timeoutMs: 3000, maxRequestsPerDay: 1, retryLimit: 0,
  }), undefined, weather);
  try {
    await Promise.all([weather.poll(), weather.poll()]);
    const views = await Promise.all(Array.from({ length: 50 }, () => app.inject('/api/v1/weather')));
    assert.ok(views.every(response => response.json().observation.observedAtMs === now));
    assert.equal(calls, 1);
    assert.equal(views[0].headers['cache-control'], 'public, max-age=60, s-maxage=60');
    clock += 300_000;
    await weather.poll();
    assert.equal(weather.health().failures, 1);
    assert.equal(weather.snapshot()?.observedAtMs, now);
    clock = now + WEATHER_EXPIRES_MS;
    await weather.poll();
    assert.deepEqual((await app.inject('/api/v1/weather')).json(), { observation: null });
    clock += 300_000;
    await weather.poll();
    assert.equal(weather.snapshot()?.observedAtMs, clock);
  } finally { await app.close(); }
});

test('Boston solar elevation is seasonal, transitions continuously, and manual modes are deterministic', () => {
  assert.ok(sunElevation(Date.parse('2026-06-21T17:00:00Z')) > 68);
  assert.ok(sunElevation(Date.parse('2026-12-21T17:00:00Z')) < 26);
  const at = (name: string) => {
    const { at, weather } = environmentPreset(name)!;
    return environmentAt(at, weather);
  };
  assert.deepEqual(['day', 'twilight', 'night'].map(mode => at(mode).phase), ['Day', 'Twilight', 'Night']);
  assert.ok(at('day').daylight > at('twilight').daylight && at('twilight').daylight > at('night').daylight);
  assert.ok(at('twilight').lamps > at('day').lamps && at('night').lamps > at('twilight').lamps);
  assert.equal(at('rain').precipitation, 'rain');
  assert.equal(at('snow').precipitation, 'snow');
  assert.ok(at('fog').haze > at('rain').haze);
  const dusk = environmentPreset('twilight')!.at;
  assert.ok(Math.abs(environmentAt(dusk, null).daylight - environmentAt(dusk + 1000, null).daylight) < .001);
  assert.equal(environmentPreset('constructor'), null);
});
