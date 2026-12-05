import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { BufferAttribute, BufferGeometry } from 'three';

export const meshMagic = 0x34534f42; // BOS4
export const vertexStride = 12;
export const coordinateScale = [4, 64, 4] as const;
export const batchKinds = ['ground', 'structures', 'apron', 'glazing', 'apronGlow'] as const;
export type BatchKind = typeof batchKinds[number];
export type MeshBatch = { name: BatchKind; geometry: BufferGeometry };
export const lightKinds = ['runway', 'taxi', 'terminal'] as const;
export type AirportMesh = { geometry: MeshBatch[]; lights: Record<typeof lightKinds[number], BufferGeometry> };
const headerSize = 8 + lightKinds.length * 4;

export async function decodeMesh(buffer: ArrayBuffer): Promise<AirportMesh> {
  if (buffer.byteLength < headerSize) throw new Error('Airport mesh header is truncated');
  const header = new DataView(buffer);
  if (header.getUint32(0, true) !== meshMagic) throw new Error('Unknown airport mesh version');
  const count = header.getUint32(4, true);
  const lightCounts = lightKinds.map((_, index) => header.getUint32(8 + index * 4, true));
  let offset = headerSize;
  const geometry: MeshBatch[] = [];
  if (!count || count > 8 || lightCounts.some(length => length % 3 !== 0 || length > 30_000)) throw new Error('Invalid airport mesh header');
  await MeshoptDecoder.ready;

  for (let batch = 0; batch < count; batch++) {
    const vertices = header.getUint32(offset, true);
    const indices = header.getUint32(offset + 4, true);
    const vertexBytes = header.getUint32(offset + 8, true);
    const indexBytes = header.getUint32(offset + 12, true);
    const name = batchKinds[header.getUint32(offset + 16, true)];
    offset += 20;
    if (!name || !vertices || vertices > 1_000_000 || !indices || indices > 3_000_000 || indices % 3 ||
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
    geometry.push({name, geometry: g});
  }
  if (offset + lightCounts.reduce((sum, length) => sum + length, 0) * 4 !== buffer.byteLength) {
    throw new Error('Invalid airport mesh length');
  }
  const readLights = (length: number) => {
    const positions = new Float32Array(length);
    for (let i = 0; i < length; i++, offset += 4) positions[i] = header.getFloat32(offset, true);
    return new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3));
  };
  return {geometry, lights: { runway: readLights(lightCounts[0]), taxi: readLights(lightCounts[1]), terminal: readLights(lightCounts[2]) }};
}
