import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeAdsbFi } from '../apps/api/src/adsb-fi';
import { normalizeAdsbLol } from '../apps/api/src/provider';
import { replayFrame } from '../apps/api/src/replay';
import { logan } from '../apps/web/src/geo/airport';
import { demoProvider } from '../apps/web/src/providers/demo';
import { planeModel } from '../apps/web/src/render/planeModel';
import { aircraftName, matchingAircraft } from '../apps/web/src/traffic/identity';
import { isObservation } from '../packages/contracts/aircraft';
import { aircraftType, demoTypeCodes } from '../packages/contracts/aircraft-types';

test('wire identity is optional, authorized explicitly and never derives a route or operator from a callsign', () => {
  const now = Date.now();
  const row = { hex: 'a10001', flight: 'UAX123 ', lat: 42.36, lon: -71.01, seen_pos: 1, alt_baro: 450,
    t: ' a21n ', r: ' n200aa ', true_heading: 270, track: 260, origin: 'SFO', destination: 'BOS', operator: 'guess' };
  const v2 = { now, ac: [row] };
  const v3 = { now, msg: 'No error', total: 1, ac: [row] };
  for (const observation of [
    normalizeAdsbLol(v2, now, false).tracks[0], normalizeAdsbFi(v3, now).tracks[0],
  ]) {
    assert.equal(observation.identity, undefined);
    assert.equal(isObservation(observation), true);
  }
  for (const observation of [
    normalizeAdsbLol(v2, now, false, true).tracks[0], normalizeAdsbFi(v3, now, true).tracks[0],
  ]) {
    assert.deepEqual(observation.identity, { source: 'provider', typeCode: 'A21N', registration: 'N200AA' });
    assert.equal(observation.trueHeadingDeg, 270);
    assert.equal(observation.trueTrackDeg, 260);
    assert.equal(isObservation({ ...observation, identity: { source: 'synthetic', typeCode: 'A21N' } }), false);
    assert.equal(isObservation({ ...observation, identity: { source: 'provider', route: { origin: 'SFO' } } }), false);
  }
  const bad = normalizeAdsbLol({ now, ac: [{ ...row, r: 'bad registration', t: 'long type' }] }, now, false, true);
  assert.equal(bad.tracks[0].identity, undefined);
});

test('all demo types have shared overview and detail meshes, and unsupported codes resolve to the neutral model', () => {
  const demo = demoProvider(logan);
  assert.deepEqual(demo.ids.map(id => demo.profile(id)?.identity.typeCode), [...demoTypeCodes]);
  for (const [index, id] of demo.ids.entries()) {
    const profile = demo.profile(id)!;
    assert.equal(profile.identity.source, 'synthetic');
    assert.ok(demo.sample(id, index * 17));
    const code = profile.identity.typeCode;
    assert.ok(aircraftType(code));
    assert.notEqual(planeModel(code).geometry, planeModel(code, profile.paint, true).geometry);
    assert.ok(planeModel(code).geometry.attributes.position.count / 3 < 70);
  }
  assert.equal(planeModel('NOPE'), planeModel());
  assert.equal(aircraftName('NOPE'), undefined);
  assert.equal(planeModel('B738'), planeModel('B38M'));
});

test('airport search matches registration, aircraft family or callsign and tolerates absent identity', () => {
  const now = Date.now();
  const source = normalizeAdsbLol(replayFrame(1, now), now, true).tracks;
  assert.equal(source[0].identity?.source, 'synthetic');
  assert.equal(matchingAircraft(source, 'sim1 replay001')[0].id, source[0].id);
  assert.ok(matchingAircraft(source, 'AIRBUS a321neo').length > 0);
  assert.equal(matchingAircraft(source, 'replay019')[0].identity, undefined);
  assert.deepEqual(matchingAircraft(source, 'no-match'), []);
});
