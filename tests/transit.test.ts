import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aircraftRuntime } from '../apps/api/src/aircraft-config';
import { ProviderError } from '../apps/api/src/provider';
import { createServer } from '../apps/api/src/server';
import { normalizeSl1, TransitCache, transitRuntime } from '../apps/api/src/transit';

const start = Date.parse('2026-12-04T20:00:00Z');
function bus(id: string, at: number, route = '741', longitude = -71.018, latitude: number | null = 42.366) {
  return { id, type: 'vehicle', attributes: { longitude, latitude, bearing: 90, updated_at: new Date(at).toISOString() },
    relationships: { route: { data: { id: route } } } };
}

test('MBTA normalization keeps only bounded, current SL1 fixes and the latest duplicate', () => {
  const vehicles = normalizeSl1({ data: [
    bus('bus', start), bus('bus', start - 1000, '741', -71.019),
    bus('other-silver-line', start, '746'), bus('train', start, 'Blue'),
    bus('tunnel-approach', start, '741', -71.028), bus('missing', start, '741', -71.018, null),
    bus('old', start - 180_000), bus('future', start + 31_000),
  ] }, start);
  assert.deepEqual(vehicles, [{ id: 'bus', route: '741', longitude: -71.018, latitude: 42.366, bearing: 90, observedAtMs: start }]);
});

test('transit is independent of aircraft and honors auth, Retry-After, missing vehicles and expiry', async () => {
  let now = start, polls = 0;
  let payload = [bus('bus', start)];
  let failure: ProviderError | undefined;
  const cache = new TransitCache('mbta', async () => {
    polls++;
    if (failure) throw failure;
    return normalizeSl1({ data: payload }, now);
  }, () => now);
  const { feed } = aircraftRuntime({});
  const originToken = 'x'.repeat(32);
  const app = createServer(feed, undefined, undefined, originToken, cache);
  const get = () => app.inject({ url: '/api/v1/transit', headers: { 'x-tinybos-origin-token': originToken } });
  try {
    assert.equal((await app.inject('/api/v1/transit')).statusCode, 404);
    assert.equal((await get()).headers['cache-control'], 'no-store');
    await Promise.all([cache.poll(), cache.poll()]);
    assert.equal(polls, 1);
    assert.equal((await get()).headers['cache-control'], 'public, max-age=0, s-maxage=15');
    now += 30_000;
    failure = new ProviderError(90_000, 429);
    await cache.poll();
    assert.equal((await get()).json().snapshot.vehicles.length, 1);
    now += 60_000;
    await cache.poll();
    assert.equal(polls, 2);
    now += 30_000;
    failure = undefined;
    payload = [];
    await cache.poll();
    assert.equal((await get()).json().snapshot.vehicles.length, 0);
    now += 180_000;
    assert.equal((await get()).json().snapshot, null);
    payload = [bus('bus', now)];
    await cache.poll();
    assert.equal((await get()).json().snapshot.vehicles[0].observedAtMs, now);
    now += 30_000;
    failure = new ProviderError(0, 403);
    await cache.poll();
    assert.equal((await get()).json().snapshot, null);
    now += 30_000;
    await cache.poll();
    assert.equal(polls, 5);
  } finally {
    await app.close();
  }
});

test('transit activation is denied without recorded license acceptance and a protected origin', () => {
  assert.equal(transitRuntime({}), undefined);
  assert.throws(() => transitRuntime({ TRANSIT_PROVIDER: 'mbta' }), /license acceptance/);
  assert.throws(() => transitRuntime({ TRANSIT_PROVIDER: 'fixture', FLY_APP_NAME: 'prod' }), /Invalid/);
});
