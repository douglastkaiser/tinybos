import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logan } from '../apps/web/src/geo/airport';
import { localFrame, type LonLat } from '../packages/geo/enu';
import { encounters, pose, season, sites, weight } from '../apps/web/src/world/ecology';
import { environmentAt } from '../apps/web/src/world/environment';

const noon = Date.parse('2026-01-15T17:00Z');
const env = environmentAt(noon, null);
const all = encounters(logan.origin, noon, env, 'all');
test('every route and formation clears mapped land with a model margin', () => {
  const project = localFrame(logan.origin);
  const errors: string[] = [];
  for (const site of all) {
    const [x, , z] = site.base;
    const margin = site.radius + Math.ceil((site.group[1] - 1) / 2) * (site.kind === 'goose' ? 23 : 14) + 35;
    for (const feature of logan.features.filter((f) => f.layer === 'land')) {
      let inside = false,
        distance = Infinity;
      for (const ring of feature.coordinates) {
        let [a, , b] = project(ring.at(-1) as unknown as LonLat);
        for (const point of ring) {
          const [c, , d] = project(point as unknown as LonLat);
          if (b > z !== d > z && x < a + ((c - a) * (z - b)) / (d - b)) inside = !inside;
          const t = Math.max(
            0,
            Math.min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)),
          );
          distance = Math.min(distance, Math.hypot(x - a - t * (c - a), z - b - t * (d - b)));
          a = c;
          b = d;
        }
      }
      if (inside || distance < margin)
        errors.push(site.id + ' ' + site.kind + ' ' + Math.round(distance) + '/' + margin + ' ' + inside);
    }
  }
  assert.deepEqual(errors, []);
});
test('Boston season, visibility, scarcity and stable rolls', () => {
  assert.ok(season(Date.parse('2026-01-01T03:00Z')) > 11);
  assert.deepEqual(encounters(logan.origin, noon, env), encounters(logan.origin, noon + 1000, env));
  assert.equal(encounters(logan.origin, noon, { ...env, daylight: 0 }).length, 0);
  for (const site of sites)
    for (let i = 0; i < 12; i++) assert.ok(Math.abs(weight(site, i - 0.5001) - weight(site, i - 0.4999)) < 0.001);
  const right = sites.find((s) => s.kind === 'right')!;
  assert.equal(weight(right, 6), 0);
  assert.ok(right.peak < 0.005 && weight(right, 3) === 1);
  assert.equal(
    weight(
      sites.find((s) => s.kind === 'humpback')!,
      0,
    ),
    0,
  );
});
test('animals surface, dive and fly in formation', () => {
  for (const site of all) {
    const path = Array.from({ length: 144 }, (_, i) => pose(site, 0, i / 2));
    assert.ok(
      path.every(
        (p) => Math.hypot(p.position[0] - site.base[0], p.position[2] - site.base[2]) <= site.radius + 0.001,
      ),
    );
    assert.equal(
      path.some((p) => p.blow > 0),
      ['right', 'humpback'].includes(site.kind),
    );
    assert.equal(
      path.some((p) => p.dive === 1),
      !['gull', 'goose', 'sail'].includes(site.kind),
    );
    if (site.kind === 'goose')
      assert.ok(
        path.every(
          (p, i) =>
            Math.abs(p.heading - pose(site, 1, i / 2).heading) < 0.2 ||
            Math.abs(p.heading - pose(site, 1, i / 2).heading) > 6,
        ),
      );
  }
});
