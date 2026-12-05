import type { Airport } from './airport';
import demo from './generated/logan-demo.json?raw';
import standardMesh from './generated/logan-standard.bmesh?url';
import lowMesh from './generated/logan-low.bmesh?url';
import { decodeMesh } from './meshFormat';

export const logan = JSON.parse(demo) as Airport;

export async function loadAirportMesh(low: boolean, signal: AbortSignal, onDecode: () => void) {
  let compressed: ArrayBuffer;
  try {
    const response = await fetch(low ? lowMesh : standardMesh, { signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    compressed = await response.arrayBuffer();
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    throw new Error('Mesh download failed' + (error instanceof Error && /^HTTP \d+$/.test(error.message) ? ' (' + error.message + ')' : ''));
  }

  onDecode();
  let buffer: ArrayBuffer;
  try {
    if (typeof DecompressionStream === 'function') {
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
      buffer = await new Response(stream).arrayBuffer();
    } else {
      const { gunzipSync } = await import('fflate');
      buffer = gunzipSync(new Uint8Array(compressed)).slice().buffer;
    }
  } catch {
    throw new Error('Mesh decompression failed');
  }

  signal.throwIfAborted();
  const start = performance.now();
  try {
    const model = await decodeMesh(buffer);
    performance.measure('airport-model', { start, end: performance.now() });
    return model;
  } catch {
    throw new Error('Mesh decoding failed');
  }
}
