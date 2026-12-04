import type { Airport } from './airport';
import demo from './generated/logan-demo.json?raw';
import standardMesh from './generated/logan-standard.bmesh?url';
import lowMesh from './generated/logan-low.bmesh?url';
import { decodeMesh } from './meshFormat';

export const logan = JSON.parse(demo) as Airport;

export async function loadAirportMesh(low: boolean, signal: AbortSignal) {
  const response = await fetch(low ? lowMesh : standardMesh, {signal});
  if (!response.ok || !response.body) throw new Error('Airport mesh could not be downloaded');
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const start = performance.now();
  const model = await decodeMesh(buffer);
  performance.measure('airport-model', {start, end:performance.now()});
  return model;
}
