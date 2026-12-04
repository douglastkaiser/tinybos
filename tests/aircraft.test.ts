import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AircraftEngine, INTERPOLATION_DELAY_MS } from '../apps/web/src/traffic/engine';
import { AircraftClient } from '../apps/web/src/traffic/client';
import { adsbLolPointTransport, adsbLolProvider, normalizeAdsbLol, ProviderError } from '../apps/api/src/provider';
import { replayFrame } from '../apps/api/src/replay';
import { Ingestion } from '../apps/api/src/ingestion';
import { createServer } from '../apps/api/src/server';
import { isSnapshot, type AircraftObservation, type AircraftSnapshot } from '../packages/contracts/aircraft';

const time = 1_796_396_400_000;
const origin = [-71.006, 42.364] as const;
function fix(at: number, fields: Partial<AircraftObservation> = {}): AircraftObservation {
  return {
    id: 'adsb-lol:abcdef', callsign: 'TEST1', coordinateRef: 'WGS84', positionAgeMs: 400,
    positionAtMs: at, sourceAtMs: at + 400, receivedAtMs: at + 500,
    latDeg: origin[1], lonDeg: origin[0], altitude: null, groundState: 'ground',
    groundSpeedMps: 10, trueTrackDeg: 90, method: 'ads-b', ...fields,
  };
}

function snapshot(sequence: number, tracks: AircraftObservation[], overrides: Partial<AircraftSnapshot> = {}): AircraftSnapshot {
  return {
    v: 1, epoch: 'test-epoch', sequence, mode: 'live', health: 'ready',
    tracks, lastSuccessAtMs: tracks[0]?.receivedAtMs ?? time,
    lastValidPositionAtMs: tracks[0]?.positionAtMs ?? null, ...overrides,
  };
}

test('adsb.lol normalizes units, references and all three timestamps without using message age', () => {
  const raw = { hex: '~a00001', flight: ' BOS123 ', lat: 42.365, lon: -71.005, gs: 36, track: 360,
    seen: .1, seen_pos: 1.4, alt_baro: 1200, alt_geom: 1300, type: 'adsb_icao' };
  const normalized = normalizeAdsbLol({ now: time, ac: [
    raw, { ...raw, hex: 'a00002', alt_baro: 'ground', alt_geom: null, type: 'mlat' },
    { ...raw, hex: 'a00003', alt_baro: null, type: 'tisb_icao' },
    { ...raw, hex: 'a00004', seen_pos: undefined }, { ...raw, lat: 95 }, { ...raw, lon: null },
  ] }, time + 200, false);
  assert.equal(normalized.rejected, 3);
  const [air, ground, unknown] = normalized.tracks;
  assert.deepEqual(air, {
    id: 'adsb-lol:~a00001', callsign: 'BOS123', coordinateRef: 'WGS84', latDeg: 42.365, lonDeg: -71.005,
    positionAgeMs: 1400, positionAtMs: time - 1400, sourceAtMs: time, receivedAtMs: time + 200,
    groundState: 'air', method: 'ads-b', groundSpeedMps: 36 * (1852 / 3600), altitude: { meters: 365.76, reference: 'barometric' },
    trueTrackDeg: 0,
  });
  assert.equal(ground.groundState, 'ground');
  assert.equal(ground.altitude, null);
  assert.equal(ground.method, 'mlat');
  assert.equal(unknown.groundState, 'unknown');
  assert.equal(unknown.altitude?.reference, 'geometric-unspecified');
  assert.equal(unknown.method, 'tis-b');
  assert.throws(() => normalizeAdsbLol({ now: time + 9999, ac: [raw] }, time, false), ProviderError);
  assert.throws(() => normalizeAdsbLol({ ac: [raw] }, time, false), ProviderError);
  assert.equal(normalizeAdsbLol({ now: time, ac: [] }, time, false).empty, true);
  assert.equal(isSnapshot(snapshot(0, [air, air])), false);
});

test('engine interpolates ENU and heading across north while retaining the measured fix', () => {
  const engine = new AircraftEngine(origin);
  const a = fix(time, { trueTrackDeg: 358, altitude: { meters: 12, reference: 'geometric-unspecified' } });
  const b = fix(time + 4000, { trueTrackDeg: 2, lonDeg: origin[0] + .0004 });
  engine.apply(snapshot(0, [a]), time + 600);
  engine.apply(snapshot(1, [b]), time + 4600);
  const middle = engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 2000)!;
  assert.equal(middle.positionKind, 'interpolated');
  assert.ok(middle.position[0] > 15 && middle.position[0] < 18);
  assert.equal(middle.position[1], 4);
  assert.equal(Math.abs(middle.headingRad), 0);
  assert.equal(engine.measured(a.id, time + 7100), b);
  engine.apply(snapshot(2, [a]), time + 7200);
  assert.equal(engine.measured(a.id, time + 7200), b);
});

test('engine caps coast, ages the measured fix, removes expired IDs and handles connection epochs', () => {
  for (const [groundState, cap] of [['ground', 2], ['air', 5], ['unknown', 0]] as const) {
    const engine = new AircraftEngine(origin);
    const track = fix(time, { groundState });
    engine.apply(snapshot(10, [track]), time + 500);
    assert.deepEqual(engine.active(time + 1000), [track.id]);
    const after = engine.pose(track.id, time + INTERPOLATION_DELAY_MS + 6000)!;
    assert.equal(after.position[0], 10 * cap);
    assert.equal(after.positionKind, 'held');
    assert.equal(engine.pose(track.id, time + (groundState === 'ground' ? 15_000 : 25_000))?.stale, true);
    engine.apply(snapshot(9, []), time + 9000);
    assert.deepEqual(engine.active(time + 9000), [track.id]);
    assert.deepEqual(engine.active(time + 60_000), []);
    engine.apply(snapshot(11, [track]), time + 60_001);
    assert.deepEqual(engine.active(time + 60_001), []);
    const returning = fix(time + 60_001, { groundState, trueTrackDeg: null, groundSpeedMps: null });
    engine.apply(snapshot(0, [returning], { epoch: 'new' }), time + 60_500);
    assert.equal(engine.pose(track.id, time + 69_000)?.position[0], 0);
    engine.apply(snapshot(1, [], { epoch: 'new' }), time + 69_100);
    assert.deepEqual(engine.active(time + 69_100), []);
  }
});

test('one implausible jump stays quarantined and a confirmed relocation snaps at its timestamp', () => {
  const engine = new AircraftEngine(origin);
  const a = fix(time);
  const outlier = fix(time + 4000, { lonDeg: -70.9 });
  const confirmed = fix(time + 8000, { lonDeg: -70.89995 });
  for (const [i, item] of [a, outlier, outlier].entries()) engine.apply(snapshot(i, [item]), time + 4500);
  assert.equal(engine.measured(a.id, time + 6000), a);
  engine.apply(snapshot(3, [confirmed]), time + 8500);
  assert.equal(engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 7999)?.position[0], 0);
  assert.ok(engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 8000)!.position[0] > 8000);
});

test('surface transition and wide gaps preserve provenance and do not blend or extrapolate', () => {
  const engine = new AircraftEngine(origin);
  const a = fix(time);
  const b = fix(time + 16_000, { groundState: 'air', lonDeg: origin[0] + .002, altitude: { meters: 50, reference: 'barometric' } });
  engine.apply(snapshot(0, [a]), time);
  engine.apply(snapshot(1, [b]), b.receivedAtMs);
  assert.deepEqual(engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 15_999)?.position, [0,4,0]);
  assert.equal(engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 16_000)?.position[1], 17.5);
  assert.deepEqual(engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 16_000)?.position,
    engine.pose(a.id, time + INTERPOLATION_DELAY_MS + 17_000)?.position);
});

test('centralized replay deduplicates fixes, retains missing tracks and serves 1,000 requests from one cache', async () => {
  let now = time;
  let frame = 1;
  const provider = adsbLolProvider(async () => replayFrame(frame, now), () => now, true);
  const feed = new Ingestion(provider, 'fixture', { intervalMs: 4000, retryLimit: 2, timeoutMs: 500, maxRequestsPerDay: 5 }, () => now, () => 0);
  const app = createServer(feed);
  try {
    await Promise.all([feed.poll(), feed.poll(), feed.poll()]);
    const initial = await app.inject('/api/v1/state');
    const state = initial.json<AircraftSnapshot>();
    assert.equal(state.tracks.length, 120);
    assert.equal(isSnapshot(state), true);
    assert.equal(feed.metrics.attempts, 1);
    assert.ok(gzipSync(initial.body).byteLength < 4000);
    const compressed = await app.inject({ url: '/api/v1/state', headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(compressed.headers['content-encoding'], 'gzip');
    assert.equal(gunzipSync(compressed.rawPayload).toString(), initial.body);
    const identity = await app.inject({ url: '/api/v1/state', headers: { 'Accept-Encoding': 'gzip;q=0' } });
    assert.equal(identity.headers['content-encoding'], undefined);
    const requests = await Promise.all(Array.from({ length: 1000 }, () => app.inject({
      url: '/api/v1/state', headers: { 'If-None-Match': initial.headers.etag },
    })));
    assert.ok(requests.every(res => res.statusCode === 304 && res.body === ''));
    assert.equal(feed.metrics.attempts, 1);
    const first = state.tracks[0];
    frame = 4;
    now += 4000;
    await feed.poll();
    assert.deepEqual(feed.snapshot().tracks.find(item => item.id === first.id), first);
    frame = 6;
    now += 4000;
    await feed.poll();
    assert.equal(feed.snapshot().health, 'delayed');
    assert.equal(feed.snapshot().tracks.length, 120);
    now += 4000;
    await feed.poll();
    assert.equal(feed.metrics.attempts, 3);
    frame = 7;
    now += 4000;
    await feed.poll();
    assert.equal(feed.metrics.empty, 1);
    assert.equal(feed.snapshot().health, 'ready');
    assert.equal(feed.snapshot().tracks.length, 120);
    frame = 8;
    now += 4000;
    await feed.poll();
    now += 8000;
    await feed.poll();
    assert.equal(feed.metrics.attempts, 5);
    assert.equal(feed.metrics.quotaSkips, 1);
    now += 60_000;
    assert.equal(feed.snapshot().health, 'unavailable');
    assert.equal(feed.snapshot().tracks.length, 0);
    assert.equal((await app.inject('/api/v1/health')).json().failures, 2);
    feed.disable();
    assert.equal(feed.snapshot().mode, 'off');
  } finally { await app.close(); }
});

test('ingestion aborts a timed-out transport and honors a longer Retry-After', async () => {
  let now = time;
  let calls = 0;
  const provider = adsbLolProvider(signal => {
    if (++calls === 2) throw new ProviderError(30_000);
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  }, () => now, true);
  const feed = new Ingestion(provider, 'fixture', { intervalMs: 1000, retryLimit: 1, timeoutMs: 5, maxRequestsPerDay: 10 }, () => now, () => 0);
  await feed.poll();
  assert.equal(feed.metrics.failures, 1);
  now += 2000;
  await feed.poll();
  assert.equal(feed.metrics.failures, 2);
  now += 29_000;
  await feed.poll();
  assert.equal(calls, 2);
  // The exhausted retry window defers the next recovery probe for at least a minute.
  now += 31_000;
  await feed.poll();
  assert.equal(calls, 3);
});

test('client recovers from disconnect, malformed response, and replacement epoch without demo substitution', async () => {
  let now = time + 600;
  const engine = new AircraftEngine(origin, () => now);
  const track = fix(time);
  const initial = snapshot(7, [track]);
  const responses = [
    Response.json(initial, { headers: { etag: '"replay-7"' } }),
    new Error('offline'),
    Response.json(snapshot(8, [{ ...track, method: 'synthetic' }], { mode: 'fixture' })),
    Response.json(snapshot(8, [{ ...track, latDeg: NaN }])),
    new Response(null, { status: 304 }),
    Response.json(snapshot(0, [], { epoch: 'replacement' })),
  ];
  const client = new AircraftClient(engine, 'live', async (_url, init) => {
    if (responses.length === 2) assert.equal(new Headers(init?.headers).get('If-None-Match'), '"replay-7"');
    const response = responses.shift()!;
    if (response instanceof Error) throw response;
    return response;
  });
  const signal = new AbortController().signal;
  await client.refresh(signal);
  assert.equal(client.health(now), 'ready');
  for (let index = 0; index < 3; index++) {
    await client.refresh(signal);
    assert.equal(client.health(now), 'delayed');
    assert.deepEqual(engine.measured(track.id), track);
  }
  await client.refresh(signal);
  assert.equal(client.health(now), 'ready');
  now += 60_000;
  assert.equal(client.health(now), 'unavailable');
  assert.deepEqual(engine.active(), []);
  now = time + 1000;
  await client.refresh(signal);
  assert.equal(client.snapshot?.epoch, 'replacement');
  assert.deepEqual(engine.active(), []);
});

test('authorized transport can read the point endpoint with a server-side key and follows Retry-After', async () => {
  const transport = adsbLolPointTransport('fixture-key', async (url, init) => {
    assert.equal(String(url), 'https://api.adsb.lol/v2/point/42.364/-71.006/15');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('x-api-key'), 'fixture-key');
    return new Response(null, { status: 429, headers: { 'Retry-After': '12' } });
  });
  await assert.rejects(transport(new AbortController().signal),
    (error: ProviderError) => error instanceof ProviderError && error.retryAfterMs === 12_000);
  const success = adsbLolPointTransport('fixture-key', async () => Response.json(replayFrame(1, time)));
  const provider = adsbLolProvider(success, () => time, false);
  assert.equal((await provider.read(new AbortController().signal)).tracks.length, 120);
});
