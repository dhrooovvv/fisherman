// Offline preparation only: meshoptimizer/WASM never ships in the game.
// Preserve painted textures, color gradients, named parts and original GLBs.
import { readFile, writeFile } from 'node:fs/promises';
import { BufferGeometry, BufferAttribute } from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

await MeshoptSimplifier.ready;
const root = new URL('../assets/models/', import.meta.url);
const components = { 5121: [Uint8Array, 1], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const dimensions = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
for (const kind of ['parrotfish', 'anthias', 'giant_clam', 'yellow_tang']) {
  const input = await readFile(new URL(`cozy_${kind}_lite.glb`, root));
  const jsonLength = input.readUInt32LE(12), document = JSON.parse(input.subarray(20, 20 + jsonLength));
  const binary = input.subarray(28 + jsonLength);
  function attribute(index) {
    const a = document.accessors[index], v = document.bufferViews[a.bufferView];
    const [Type, bytes] = components[a.componentType], size = dimensions[a.type], data = new Type(a.count * size);
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride ?? size * bytes;
    for (let i = 0; i < a.count; i++) for (let j = 0; j < size; j++) {
      const offset = start + i * stride + j * bytes;
      data[i * size + j] = a.componentType === 5126 ? binary.readFloatLE(offset) : binary.readUIntLE(offset, bytes);
    }
    return new BufferAttribute(data, size, !!a.normalized);
  }
  const out = structuredClone(document), chunks = []; let byteLength = 0, originalTriangles = 0, triangles = 0;
  out.bufferViews = []; out.accessors = [];
  function view(bytes) {
    const padding = (4 - byteLength % 4) % 4; if (padding) { chunks.push(Buffer.alloc(padding)); byteLength += padding; }
    const id = out.bufferViews.length;
    out.bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: bytes.length });
    chunks.push(bytes); byteLength += bytes.length; return id;
  }
  function accessor(array, size, position = false) {
    const id = out.accessors.length, type = size === 1 ? 'SCALAR' : `VEC${size}`;
    const a = { bufferView: view(Buffer.from(array.buffer, array.byteOffset, array.byteLength)), componentType: array instanceof Uint16Array ? 5123 : array instanceof Uint32Array ? 5125 : 5126, count: array.length / size, type };
    if (position) {
      a.min = Array(size).fill(Infinity); a.max = Array(size).fill(-Infinity);
      for (let i = 0; i < array.length; i++) { const k = i % size; a.min[k] = Math.min(a.min[k], array[i]); a.max[k] = Math.max(a.max[k], array[i]); }
    }
    out.accessors.push(a); return id;
  }
  for (let meshIndex = 0; meshIndex < document.meshes.length; meshIndex++) {
    const mesh = document.meshes[meshIndex];
    for (let p = 0; p < mesh.primitives.length; p++) {
      const source = mesh.primitives[p], g = new BufferGeometry();
      for (const [name, id] of Object.entries(source.attributes)) g.setAttribute(name, attribute(id));
      g.setIndex(attribute(source.indices));
      g.setAttribute('position', g.getAttribute('POSITION'));
      g.computeVertexNormals();
      g.setAttribute('NORMAL', g.getAttribute('normal')); g.deleteAttribute('position'); g.deleteAttribute('normal');
      const pos = g.getAttribute('POSITION'), indices = g.index.array, n = indices.length / 3;
      originalTriangles += n;
      let target;
      if (kind === 'giant_clam') target = /shell|mantle/.test(mesh.name) ? Math.min(n, 650) : Math.min(n, 180);
      else target = mesh.name === 'body' ? (kind === 'parrotfish' ? 1600 : 1100) : /fin|pectoral|pelvic|tail/.test(mesh.name) ? 200 : Math.min(n, 80);
      const extra = ['NORMAL', 'TEXCOORD_0', 'COLOR_0'].filter(name => g.hasAttribute(name));
      const weights = extra.flatMap(name => Array(g.getAttribute(name).itemSize).fill(name === 'TEXCOORD_0' ? .7 : .25));
      const stride = weights.length, values = new Float32Array(pos.count * stride);
      for (let i = 0; i < pos.count; i++) { let offset = i * stride; for (const name of extra) { const a = g.getAttribute(name); for (let k = 0; k < a.itemSize; k++) values[offset++] = a.getComponent(i, k); } }
      const simplified = n > target ? MeshoptSimplifier.simplifyWithAttributes(indices, pos.array, 3, values, stride, weights, null, target * 3, .035)[0] : indices.slice();
      const [remap, count] = MeshoptSimplifier.compactMesh(simplified);
      const primitive = out.meshes[meshIndex].primitives[p]; primitive.attributes = {};
      for (const [name, a] of Object.entries(g.attributes)) {
        const data = new Float32Array(count * a.itemSize);
        for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < a.itemSize; k++) data[remap[i] * a.itemSize + k] = a.getComponent(i, k);
        primitive.attributes[name] = accessor(data, a.itemSize, name === 'POSITION');
      }
      primitive.indices = accessor(count < 65536 ? new Uint16Array(simplified) : new Uint32Array(simplified), 1);
      triangles += simplified.length / 3; g.dispose();
    }
  }
  for (const img of out.images ?? []) if (img.bufferView !== undefined) {
    const v = document.bufferViews[img.bufferView]; img.bufferView = view(binary.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
  }
  const pad = (4 - byteLength % 4) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); byteLength += pad; }
  out.buffers = [{ byteLength }]; out.asset.generator = 'slackwater offline reef preparation';
  let json = Buffer.from(JSON.stringify(out)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + byteLength, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const binHeader = Buffer.alloc(8); binHeader.writeUInt32LE(byteLength); binHeader.writeUInt32LE(0x004e4942, 4);
  const result = Buffer.concat([header, json, binHeader, ...chunks]);
  await writeFile(new URL(`cozy_${kind}_game.glb`, root), result);
  console.log(`${kind}: ${originalTriangles} → ${triangles} triangles; ${result.length} bytes`);
}
