import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { type AirportMesh, coordinateScale, meshMagic, vertexStride } from './meshFormat';

export async function encodeMesh(model: AirportMesh) {
  await MeshoptEncoder.ready;
  const lights = model.lights.getAttribute('position').array;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(meshMagic, 0);
  header.writeUInt32LE(model.geometry.length, 4);
  header.writeUInt32LE(lights.length, 8);
  const chunks: Uint8Array[] = [header];

  for (const { name, geometry } of model.geometry) {
    const { position, normal, color } = geometry.attributes;
    const indices = Uint32Array.from(geometry.index!.array);
    const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, true);
    const packed = new Uint8Array(count * vertexStride);
    const view = new DataView(packed.buffer);
    for (let v = 0; v < position.count; v++) {
      const offset = remap[v] * vertexStride;
      if (offset >= packed.length) continue;
      for (let axis = 0; axis < 3; axis++) {
        const i = v * 3 + axis;
        const quantized = Math.round(position.array[i] * coordinateScale[axis]);
        if (quantized < -32768 || quantized > 32767) throw new Error('Logan mesh exceeds coordinate range');
        view.setInt16(offset + axis * 2, quantized, true);
        view.setInt8(offset + 6 + axis, Math.round(normal.array[i] * 127));
        view.setUint8(offset + 9 + axis, Math.round(Math.min(1, Math.max(0, color.array[i])) * 255));
      }
    }
    const vertexData = MeshoptEncoder.encodeVertexBufferLevel(packed, count, vertexStride, 3);
    const indexData = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(indices.buffer), indices.length, 4);
    const batch = Buffer.alloc(20);
    batch.writeUInt32LE(count, 0);
    batch.writeUInt32LE(indices.length, 4);
    batch.writeUInt32LE(vertexData.length, 8);
    batch.writeUInt32LE(indexData.length, 12);
    batch.writeUInt32LE(Number(name === 'structures'), 16);
    chunks.push(batch, vertexData, indexData);
  }

  const lightsBytes = Buffer.alloc(lights.length * 4);
  for (let i = 0; i < lights.length; i++) lightsBytes.writeFloatLE(lights[i], i * 4);
  chunks.push(lightsBytes);
  return Buffer.concat(chunks);
}
