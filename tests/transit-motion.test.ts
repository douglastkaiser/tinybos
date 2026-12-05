import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blendTransitPoint, canBlendSl1, TRANSIT_BLEND_MS } from '../apps/web/src/transit/motion';
import type { TransitVehicle } from '../packages/contracts/transit';

test('SL1 can blend short fresh terminal fixes and holds measured endpoints without extrapolation', () => {
  const start: TransitVehicle = { id: 'bus', route: '741', longitude: -71.0187, latitude: 42.3669, bearing: 90, observedAtMs: 1000 };
  const next = { ...start, longitude: -71.0183, observedAtMs: 31_000 };
  assert.equal(canBlendSl1(start, next, 32, 32_000), true);

  const from = { east: 100, south: 200 };
  const to = { east: 132, south: 200 };
  assert.deepEqual(blendTransitPoint(from, to, -100), from);
  assert.deepEqual(blendTransitPoint(from, to, TRANSIT_BLEND_MS / 2), { east: 116, south: 200 });
  assert.deepEqual(blendTransitPoint(from, to, TRANSIT_BLEND_MS * 10), to);

  assert.equal(canBlendSl1(start, next, 32, 91_000), false);
  assert.equal(canBlendSl1(start, next, 61, 32_000), false);
  assert.equal(canBlendSl1(start, { ...next, observedAtMs: 61_000 }, 32, 62_000), false);
  assert.equal(canBlendSl1(start, { ...next, observedAtMs: 1000 }, 32, 32_000), false);
  assert.equal(canBlendSl1(start, { ...next, observedAtMs: 1100 }, 32, 3200), false);
  assert.equal(canBlendSl1(start, { ...next, longitude: -71.027 }, 32, 32_000), false);
  assert.equal(canBlendSl1({ ...start, route: 'Blue' }, { ...next, route: 'Blue' }, 32, 32_000), false);
});
