import assert from 'node:assert/strict';
import test from 'node:test';
import { localFrame, type LonLat } from '../packages/geo/enu';
import { logan, type Layer } from '../apps/web/src/geo/airport';
import { demoProvider } from '../apps/web/src/providers/demo';
import { simulationTime } from '../apps/web/src/world/time';

test('WGS84 axes point east, up and toward negative north', () => {
  const project = localFrame([0,0]);
  assert.deepEqual(project([0,0]), [0,0,0]);
  assert.deepEqual(project([0,0], 50), [0,50,0]);
  assert.ok(Math.abs(project([.001,0])[0] - 111.31949) < .001);
  assert.ok(Math.abs(project([0,.001])[2] + 110.57428) < .001);
});

test('all six FAA runway pairs agree with their published lengths within 10 m', () => {
  const project = localFrame(logan.origin);
  assert.deepEqual(logan.runways.map(runway => runway.ends.map(end => end.id).join('/')).sort(),
    ['04L/22R','04R/22L','09/27','14/32','15L/33R','15R/33L']);
  for (const runway of logan.runways) {
    const [a,b] = runway.ends.map(end => project(end.point as unknown as LonLat));
    assert.ok(Math.abs(Math.hypot(a[0]-b[0],a[2]-b[2])-runway.lengthM) < 10, runway.ends[0].id);
    assert.ok(runway.widthM > 25 && runway.widthM < 50);
  }
});

test('all named terminals and all core geographic layers are present', () => {
  const layers = new Set(logan.features.map(feature => feature.layer));
  const expected: Layer[] = ['land','park','apron','terminal','building','road','taxi','tower'];
  for (const name of expected) assert.ok(layers.has(name), name);
  for (const terminal of ['A','B','C','E']) {
    assert.ok(logan.places.some(place => place.name === 'Terminal ' + terminal), terminal);
  }
  for (const feature of logan.features) {
    for (const ring of feature.coordinates) {
      assert.ok(ring.every(([lon, lat]) => lon < -70 && lon > -72 && lat > 42 && lat < 43), feature.id);
      if (feature.layer !== 'taxi' && feature.layer !== 'road') assert.deepEqual(ring[0],ring.at(-1),feature.id);
    }
  }
});

test('synthetic provider is stable, finite, and supplies ground and airborne tracks', () => {
  const provider = demoProvider(logan);
  assert.equal(provider.ids.length, new Set(provider.ids).size);
  assert.ok(provider.ids.length >= 5);
  assert.equal(provider.sample('unknown', 0), undefined);
  assert.equal(provider.sample(provider.ids[0], NaN), undefined);
  for (const id of provider.ids) {
    assert.deepEqual(provider.sample(id,3),provider.sample(id,3));
    assert.notDeepEqual(provider.sample(id,3)?.position,provider.sample(id,4)?.position);
    for (let time = -10; time < 150; time += .7) {
      const track = provider.sample(id,time)!;
      assert.equal(track.source,'synthetic');
      assert.ok(track.position.every(Number.isFinite));
      assert.ok(Number.isFinite(track.headingRad));
    }
  }
  assert.ok(provider.ids.some(id => provider.sample(id,0)!.altitudeM > 0));
  assert.ok(provider.ids.some(id => provider.sample(id,0)!.altitudeM === 0));
  assert.equal(simulationTime(10,true),simulationTime(100,true));
});
