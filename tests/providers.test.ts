import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ADSB_FI_BOSTON, adsbFiProvider, normalizeAdsbFi } from '../apps/api/src/adsb-fi';
import { aircraftRuntime } from '../apps/api/src/aircraft-config';
import { Ingestion } from '../apps/api/src/ingestion';
import { adsbLolProvider, jsonTransport, ProviderError } from '../apps/api/src/provider';
import { DAY_MS, initializeQuota, persistentQuota } from '../apps/api/src/quota';
import { createServer } from '../apps/api/src/server';

const time = 1_796_396_400_000;
const surface = { hex: 'a00000', flight: ' FIXTURE ', lat: 42.3642, lon: -71.0087, seen: .1,
  seen_pos: 1.625, alt_baro: 'ground', gs: 12, track: 190, type: 'adsb_icao' };
const airborne = { ...surface, hex: '~a00001', lat: 42.3771, lon: -71.038, alt_baro: 1550, type: 'mlat' };
const payload = (now: number, ...ac: unknown[]) => ({ ac, now, ctime: now, ptime: 0, total: ac.length, msg: 'No error' });

test('synthetic adsb.fi v3 fixtures use geographic order, source time, fix age and explicit ground state', async () => {
  const request: typeof fetch = async (url, init) => {
    assert.equal(url, 'https://opendata.adsb.fi/api/v3/lat/42.364/lon/-71.006/dist/15');
    assert.equal(init?.redirect, 'error');
    return Response.json(payload(time, surface, airborne, { ...airborne, seen_pos: undefined },
      { ...airborne, seen_pos: 75 }, { ...surface, lat: -100 }, { ...surface, lat: -71.0087, lon: 42.3642 }));
  };
  const receivedAt = time + 100;
  const fi = adsbFiProvider(jsonTransport(ADSB_FI_BOSTON, {}, request), () => receivedAt);
  const signal = new AbortController().signal;
  const result = await fi.read(signal);
  assert.equal(result.rejected, 4);
  assert.deepEqual(result.tracks[0], {
    id: 'adsb-fi:a00000', callsign: 'FIXTURE', coordinateRef: 'WGS84',
    positionAtMs: time - 1625, sourceAtMs: time, receivedAtMs: receivedAt, positionAgeMs: 1625,
    latDeg: surface.lat, lonDeg: surface.lon, altitude: null, groundState: 'ground',
    groundSpeedMps: 12 * (1852 / 3600), trueTrackDeg: 190, method: 'ads-b',
  });
  assert.equal(result.tracks[1].groundState, 'air');
  assert.deepEqual(result.tracks[1].altitude, { meters: 1550 * .3048, reference: 'barometric' });
  assert.equal(normalizeAdsbFi(payload(time), receivedAt).empty, true);
  assert.throws(() => normalizeAdsbFi(payload(time / 1000, surface), receivedAt), ProviderError);
  assert.throws(() => normalizeAdsbFi({ ...payload(time, surface), total: 2 }, receivedAt), ProviderError);
  assert.throws(() => normalizeAdsbFi({ ...payload(time), msg: 'error' }, receivedAt), ProviderError);
  const lol = adsbLolProvider(async () => payload(time, surface), () => receivedAt, false);
  assert.equal((await lol.read(signal)).tracks[0].id, 'adsb-lol:a00000');
});

test('persistent quota charges before request, survives reopen, retains rate backoff and isolates plans', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tinybos-quota-'));
  const path = join(dir, 'requests.sqlite');
  initializeQuota(path);
  const options = { source: 'adsb-fi', daily: 2, intervalMs: 5000 };
  let now = time;
  let requests = 0;
  try {
    const first = persistentQuota(path, options);
    const second = persistentQuota(path, options);
    const provider = adsbFiProvider(async () => {
      requests++;
      if (requests === 1) {
        throw new ProviderError(85_000, 429);
      }
      return payload(now, surface);
    }, () => now);
    const settings = { intervalMs: 5000, timeoutMs: 1000, maxRequestsPerDay: 2, retryLimit: 0 };
    const firstFeed = new Ingestion(provider, 'live', settings, () => now, Math.random, first);
    await firstFeed.poll();
    assert.equal(firstFeed.metrics.rateLimits, 1);
    assert.equal(second.reserve(time + 5000), time + 85_000);
    second.close();
    first.close();

    const reopened = persistentQuota(path, options);
    const recovered = new Ingestion(provider, 'live', settings, () => now, Math.random, reopened);
    now += 85_000;
    await recovered.poll();
    assert.equal(recovered.snapshot().health, 'ready');
    assert.equal(recovered.metrics.groundFixes, 1);
    now += 5000;
    await recovered.poll();
    assert.equal(recovered.metrics.quotaSkips, 1);
    assert.equal(requests, 2);
    now += 60_000;
    assert.equal(recovered.snapshot().tracks.length, 0);
    assert.equal(reopened.reserve(time + DAY_MS), null);
    reopened.close();

    const other = persistentQuota(path, { ...options, source: 'adsb-lol' });
    assert.equal(other.reserve(time), null);
    other.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pilot cap survives restart and the private HTTP endpoint requires explicit, unexpired scope', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tinybos-pilot-'));
  const path = join(dir, 'requests.sqlite');
  initializeQuota(path);
  const window = { id: 'test-session', endsAtMs: time + 120_000, attempts: 1 };
  const options = { source: 'adsb-fi', daily: 100, intervalMs: 5000, window };
  const first = persistentQuota(path, options);
  assert.equal(first.reserve(time), null);
  first.close();
  const rest = persistentQuota(path, options);
  assert.equal(rest.reserve(time + 5000), Infinity);
  assert.equal(rest.reserve(window.endsAtMs), Infinity);
  rest.close();
  const base = { AIRCRAFT_PROVIDER: 'adsb-fi', AIRCRAFT_DAILY_QUOTA: '100', AIRCRAFT_QUOTA_DB: path };
  assert.throws(() => aircraftRuntime(base), /authorization/);
  assert.throws(() => aircraftRuntime({ ...base, AIRCRAFT_POLL_MS: '1000' }), /POLL/);
  assert.throws(() => aircraftRuntime({ ...base, AIRCRAFT_PROVIDER: 'adsb-lol', AIRCRAFT_DELIVERY: 'public',
    AIRCRAFT_APPROVAL_REF: 'TEST-SCOPE', AIRCRAFT_APPROVAL_EXPIRES: new Date(time + 120_000).toISOString() }, () => time), /key/);

  let now = time;
  const feed = new Ingestion(adsbFiProvider(async () => payload(time, surface, airborne), () => now),
    'live', { intervalMs: 5000, timeoutMs: 1000, maxRequestsPerDay: 5, retryLimit: 0 }, () => now);
  const token = 'test-token-only-not-a-real-credential';
  const app = createServer(feed, { pilotToken: token, expires: time + 1000, now: () => now });
  try {
    await feed.poll();
    assert.equal((await app.inject('/api/v1/state')).statusCode, 404);
    assert.equal((await app.inject('/api/v1/pilot/state')).statusCode, 404);
    assert.deepEqual((await app.inject('/api/v1/health')).json(), { status: 'ok' });
    const privateGet = (url: string) => app.inject({ url, headers: { authorization: 'Bearer ' + token } });
    assert.equal((await privateGet('/api/v1/pilot/state')).json().tracks.length, 2);
    assert.equal((await privateGet('/api/v1/health')).json().airborneFixes, 1);
    now += 1000;
    assert.equal((await privateGet('/api/v1/pilot/state')).statusCode, 404);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lost provider entitlement clears previously served observations and stops ingestion', async () => {
  let now = time;
  let reads = 0;
  const provider = adsbFiProvider(async () => {
    if (reads++ === 0) return payload(now, surface);
    throw new ProviderError(0, 403);
  }, () => now);
  const feed = new Ingestion(provider, 'live', { intervalMs: 5000, timeoutMs: 1000, maxRequestsPerDay: 5, retryLimit: 2 }, () => now);
  await feed.poll();
  assert.equal(feed.snapshot().tracks.length, 1);
  now += 5000;
  await feed.poll();
  assert.equal(feed.snapshot().mode, 'off');
  assert.equal(feed.snapshot().tracks.length, 0);
  assert.equal(feed.metrics.lastUpstreamStatus, 403);
  assert.equal(feed.source, 'adsb-fi');
  now += DAY_MS;
  await feed.poll();
  assert.equal(reads, 2);
});

test('missing quota ledger fails closed and replacement halts the running poller', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tinybos-ledger-'));
  const path = join(dir, 'requests.sqlite');
  const options = { source: 'adsb-fi', daily: 10, intervalMs: 5000 };
  let now = time;
  let reads = 0;
  try {
    assert.throws(() => persistentQuota(path, options), /missing or was replaced/);
    initializeQuota(path);
    assert.throws(() => initializeQuota(path), { code: 'EEXIST' });
    const quota = persistentQuota(path, options);
    const provider = adsbFiProvider(async () => {
      reads++;
      return payload(now, surface);
    }, () => now);
    const feed = new Ingestion(provider, 'live',
      { intervalMs: 5000, timeoutMs: 1000, maxRequestsPerDay: 10, retryLimit: 0 }, () => now, Math.random, quota);
    try {
      await feed.poll();
      assert.equal(feed.snapshot().tracks.length, 1);
      renameSync(path, join(dir, 'original.sqlite'));
      initializeQuota(path);
      now += 5000;
      await feed.poll();
      assert.equal(feed.metrics.quotaErrors, 1);
      assert.equal(feed.snapshot().mode, 'off');
      assert.equal(feed.snapshot().tracks.length, 0);
      now += DAY_MS;
      await feed.poll();
      assert.equal(reads, 1);
    } finally { quota.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('public aircraft requires origin authentication, keeps snapshots uncached, and expires independently of health', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tinybos-public-'));
  const path = join(dir, 'requests.sqlite');
  const expires = time + 5000;
  const env = { AIRCRAFT_PROVIDER: 'adsb-fi', AIRCRAFT_DAILY_QUOTA: '10', AIRCRAFT_QUOTA_DB: path,
    AIRCRAFT_DELIVERY: 'public', AIRCRAFT_APPROVAL_REF: 'fixture-approval', AIRCRAFT_APPROVAL_EXPIRES: new Date(expires).toISOString() };
  let now = time;
  const token = 'fixture-origin-token-no-production-value';
  try {
    assert.throws(() => aircraftRuntime(env, () => now), /origin token/);
    assert.throws(() => aircraftRuntime({ ...env, TINYBOS_ORIGIN_TOKEN: token }, () => now), /quota ledger/);
    const feed = new Ingestion(adsbFiProvider(async () => payload(now, surface), () => now), 'live',
      { intervalMs: 5000, timeoutMs: 1000, maxRequestsPerDay: 10, retryLimit: 0, stopAtMs: expires }, () => now);
    const app = createServer(feed, { expires, now: () => now }, undefined, token);
    try {
      await feed.poll();
      const headers = { 'x-tinybos-origin-token': token };
      const state = await app.inject({ url: '/api/v1/state', headers });
      assert.equal(state.statusCode, 200);
      assert.equal(state.headers['cache-control'], 'no-store');
      assert.equal(state.json().tracks.length, 1);
      assert.equal((await app.inject('/api/v1/state')).statusCode, 404);
      assert.equal((await app.inject('/api/v1/weather')).statusCode, 404);
      assert.equal((await app.inject({ url: '/api/v1/pilot/state', headers })).statusCode, 404);
      assert.deepEqual((await app.inject('/api/v1/health')).json(), { status: 'ok' });
      assert.equal((await app.inject({ url: '/api/v1/health', headers })).json().trackCount, 1);
      now = expires;
      assert.equal((await app.inject({ url: '/api/v1/state', headers })).statusCode, 404);
      await feed.poll();
      assert.equal(feed.snapshot().tracks.length, 0);
    } finally { await app.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
