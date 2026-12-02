import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(kind: string, version: string) {
  const bytes = readFileSync(new URL(`../../assets/models/cozy_${kind}_${version}.glb`, import.meta.url));
  assert.equal(bytes.readUInt32LE(0), 0x46546c67); assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const length = bytes.readUInt32LE(12), json = JSON.parse(bytes.subarray(20, 20 + length).toString());
  return { json, binary: bytes.subarray(28 + length) };
}

test('game reef models retain valid indexed parts, normals and bounded geometry budgets', () => {
  for (const [kind, budget] of [['parrotfish', 5000], ['anthias', 4500], ['giant_clam', 8000], ['yellow_tang', 4500]] as const) {
    const { json, binary } = read(kind, 'game'); let triangles = 0;
    for (const view of json.bufferViews) assert.ok((view.byteOffset ?? 0) + view.byteLength <= binary.length);
    for (const mesh of json.meshes) for (const p of mesh.primitives) {
      const position = json.accessors[p.attributes.POSITION], normal = json.accessors[p.attributes.NORMAL];
      assert.equal(position.count, normal.count); assert.ok(position.count > 0);
      const a = json.accessors[p.indices], v = json.bufferViews[a.bufferView];
      const size = a.componentType === 5123 ? 2 : 4;
      for (let i = 0; i < a.count; i++) assert.ok(binary.readUIntLE((v.byteOffset ?? 0) + i * size, size) < position.count);
      triangles += a.count / 3;
    }
    assert.ok(triangles < budget);
    const source = read(kind, 'lite');
    assert.deepEqual(json.nodes.map((n: { name: string }) => n.name), source.json.nodes.map((n: { name: string }) => n.name));
  }
});

test('optimized parrotfish preserves its painted scale image and body UV mapping', () => {
  const original = read('parrotfish', 'lite'), game = read('parrotfish', 'game');
  function image(asset: ReturnType<typeof read>) {
    const v = asset.json.bufferViews[asset.json.images[0].bufferView];
    return asset.binary.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  }
  assert.deepEqual(image(original), image(game));
  const body = game.json.meshes.find((m: { name: string }) => m.name === 'body').primitives[0];
  assert.ok(body.attributes.TEXCOORD_0 !== undefined);
  assert.ok(game.json.materials[body.material].pbrMetallicRoughness.baseColorTexture);
});
