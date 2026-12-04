import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { BufferAttribute, BufferGeometry } from 'three';

export const meshMagic = 0x32534f42; // BOS2
export const vertexStride = 12;
export const coordinateScale = [4, 64, 4] as const;
export type MeshBatch = { name: string; geometry: BufferGeometry };
export type AirportMesh = { geometry: MeshBatch[]; lights: BufferGeometry };

export async function decodeMesh(buffer: ArrayBuffer): Promise<AirportMesh> {
  if (buffer.byteLength < 12) throw new Error('Airport mesh header is truncated');
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== meshMagic) throw new Error('Unknown airport mesh version');
  const count = header.getUint32(4, true);
  const lightCount = header.getUint32(8, true);
  let offset = 12;
  const geometry: MeshBatch[] = [];
  if (!count || count > 8 || lightCount % 3 !== 0) throw new Error('Invalid airport mesh header');
  await MeshoptDecoder.ready;

  for (let batch = 0; batch < count; batch++) {
    const vertices = header.getUint32(offset, true);
    const indices = header.getUint32(offset + 4, true);
    const vertexBytes = header.getUint32(offset + 8, true);
    const indexBytes = header.getUint32(offset + 12, true);
    const structures = header.getUint32(offset + 16, true) === 1;
    offset += 20;
    if (!vertices || vertices > 1_000_000 || !indices || indices > 3_000_000 || indices % 3 ||
      offset + vertexBytes + indexBytes > buffer.byteLength) throw new Error('Invalid airport mesh batch');

    const vertexData = new Uint8Array(vertices * vertexStride);
    MeshoptDecoder.decodeVertexBuffer(vertexData, vertices, vertexStride, new Uint8Array(buffer, offset, vertexBytes));
    offset += vertexBytes;
    const indexData = vertices <= 65536 ? new Uint16Array(indices) : new Uint32Array(indices);
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indexData.buffer), indices, indexData.BYTES_PER_ELEMENT,
      new Uint8Array(buffer, offset, indexBytes));
    offset += indexBytes;

    const positions = new Float32Array(vertices * 3);
    const normals = new Int8Array(vertices * 3);
    const colors = new Uint8Array(vertices * 3);
    const packed = new DataView(vertexData.buffer);
    for (let v = 0; v < vertices; v++) {
      const start = v * vertexStride;
      for (let axis = 0; axis < 3; axis++) {
        positions[v*3+axis] = packed.getInt16(start+axis*2, true) / coordinateScale[axis];
        normals[v*3+axis] = packed.getInt8(start+6+axis);
        colors[v*3+axis] = packed.getUint8(start+9+axis);
      }
    }
    const g = new BufferGeometry()
      .setAttribute('position', new BufferAttribute(positions, 3))
      .setAttribute('normal', new BufferAttribute(normals, 3, true))
      .setAttribute('color', new BufferAttribute(colors, 3, true))
      .setIndex(new BufferAttribute(indexData, 1));
    geometry.push({name: structures ? 'structures' : 'ground', geometry: g});
  }
  if (offset + lightCount * 4 !== buffer.byteLength) throw new Error('Invalid airport mesh length');
  const positions = new Float32Array(lightCount);
  for (let i = 0; i < lightCount; i++) positions[i] = header.getFloat32(offset + i * 4, true);
  const lights = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3));
  return {geometry, lights};
}
