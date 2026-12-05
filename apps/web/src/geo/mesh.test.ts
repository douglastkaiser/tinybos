import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { encodeMesh } from './encodeMesh';
import { batchKinds, decodeMesh } from './meshFormat';

test('mesh encoding preserves material groups and geometry within the position quantization bound', async () => {
  const coordinates = [1200.125, 3.22, -1550.125, 1201, 3.22, -1550.125, 1201, 3.22, -1549.25];
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(coordinates, 3))
    .setAttribute('normal', new Float32BufferAttribute([0,1,0,0,1,0,0,1,0], 3))
    .setAttribute('color', new Float32BufferAttribute([.5,.2,.8,.5,.2,.8,.5,.2,.8], 3))
    .setIndex([0,1,2]);
  const lights = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([1,2,3],3));
  const packed = await encodeMesh({geometry:batchKinds.map(name => ({name, geometry})),lights:{ runway: lights, taxi: lights, terminal: lights }});
  const decoded = await decodeMesh(Uint8Array.from(packed).buffer);
  const result = decoded.geometry[0];
  assert.deepEqual(decoded.geometry.map(batch => batch.name), batchKinds);
  const positions = result.geometry.getAttribute('position');
  for (let vertex = 0; vertex < 3; vertex++) {
    const index = result.geometry.index!.getX(vertex);
    assert.ok(Math.abs(positions.getX(index) - coordinates[vertex * 3]) <= .125);
    assert.ok(Math.abs(positions.getY(index) - coordinates[vertex * 3 + 1]) <= 1/128);
    assert.ok(Math.abs(positions.getZ(index) - coordinates[vertex * 3 + 2]) <= .125);
    assert.equal(result.geometry.getAttribute('normal').getY(index),1);
    assert.ok(Math.abs(result.geometry.getAttribute('color').getX(index) - .5) < .004);
  }
  assert.deepEqual(Array.from(decoded.lights.terminal.getAttribute('position').array),[1,2,3]);
});

test('mesh decoder rejects invalid versions and incomplete payloads', async () => {
  await assert.rejects(decodeMesh(new ArrayBuffer(4)), /truncated/);
  await assert.rejects(decodeMesh(new ArrayBuffer(20)), /version/);
});
