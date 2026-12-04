import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { airportModel } from '../render/model';
import { logan } from './airport';
import { encodeMesh } from './encodeMesh';

const folder = new URL('./generated/', import.meta.url);
mkdirSync(folder, {recursive:true});
writeFileSync(new URL('logan-demo.json', folder),
  JSON.stringify({...logan, features: logan.features.filter(feature => feature.layer === 'taxi')}) + '\n');

for (const quality of ['standard','low']) {
  const start = performance.now();
  const model = airportModel(logan, quality === 'low');
  const raw = await encodeMesh(model);
  const zip = gzipSync(new Uint8Array(raw), {level:9});
  writeFileSync(new URL(`logan-${quality}.bmesh`, folder), zip);
  const triangles = model.geometry.reduce((sum, batch) => sum + batch.geometry.index!.count / 3, 0);
  console.log(`Logan ${quality}: ${triangles} static triangles, ${raw.byteLength} bytes meshopt, ${zip.length} bytes gzip, ${Math.round(performance.now()-start)} ms offline`);
}
