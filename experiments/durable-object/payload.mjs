import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { URL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const { outputFiles: [bundle] } = await build({
  stdin: {
    contents: `
      export { replayFrame } from '../../apps/api/src/replay';
      export { normalizeAdsbLol } from '../../apps/api/src/provider';
    `,
    resolveDir: new URL('.', import.meta.url).pathname,
  },
  bundle: true, write: false, format: 'esm',
});
const { replayFrame, normalizeAdsbLol } = await import('data:text/javascript;base64,' + Buffer.from(bundle.text).toString('base64'));
const gzip = value => gzipSync(JSON.stringify(value)).byteLength;
const packedFields = [
  'callsign', 'coordinateRef', 'latDeg', 'lonDeg', 'groundState', 'groundSpeedMps',
  'trueTrackDeg', 'altitude', 'method', 'identity', 'trueHeadingDeg',
];
const optionalFields = new Set(['identity', 'trueHeadingDeg']);
const totals = { full: 0, delta: 0 };
let samples = 0;
for (let index = 1; index <= 48; index += 1) {
  // The real renderer retains absent tracks through these provider error and empty frames.
  // This comparison scopes itself to pairs of successful, nonempty responses.
  if ([6, 7, 8].includes(index % 12) || [6, 7, 8].includes((index - 1) % 12)) continue;
  const now = 1_800_000_000_000 + 5000 * index;
  const latest = normalizeAdsbLol(replayFrame(index, now), now, true).tracks;
  const previous = normalizeAdsbLol(replayFrame(index - 1, now - 5000), now - 5000, true).tracks;
  const base = new Map(previous.map(track => [track.id, track]));
  const removed = previous.filter(track => !latest.some(next => next.id === track.id)).map(track => track.id);
  const changes = latest.map(track => {
    const old = base.get(track.id);
    let mask = 0;
    const values = packedFields.flatMap((key, bit) => {
      if (old && JSON.stringify(old[key]) === JSON.stringify(track[key])) return [];
      mask |= 1 << bit;
      return [track[key] ?? null];
    });
    return [track.id, track.positionAgeMs, mask, ...values];
  });
  const delta = { base: index - 1, sequence: index, sourceAtMs: now, receivedAtMs: now, removed, changes };
  const wire = JSON.parse(JSON.stringify(delta));
  const reconstructed = wire.changes.map(([id, age, mask, ...values]) => {
    const restored = {
      ...base.get(id), id, sourceAtMs: now, receivedAtMs: now,
      positionAtMs: now - age, positionAgeMs: age,
    };
    let offset = 0;
    packedFields.forEach((key, bit) => {
      if (!(mask & (1 << bit))) return;
      const value = values[offset++];
      if (value === null && optionalFields.has(key)) delete restored[key];
      else restored[key] = value;
    });
    return restored;
  });
  assert.deepEqual(reconstructed, latest);
  totals.full += gzip({ v: 1, epoch: 'synthetic', sequence: index, mode: 'fixture', health: 'ready', tracks: latest });
  totals.delta += gzip(delta);
  samples += 1;
}
console.log(JSON.stringify({
  samples,
  fullMeanGzipBytes: Math.round(totals.full / samples),
  deltaMeanGzipBytes: Math.round(totals.delta / samples),
  reductionPercent: Math.round(100 * (1 - totals.delta / totals.full)),
}));
