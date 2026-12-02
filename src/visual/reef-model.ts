import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge named asset parts without losing painted maps or converting shared
 * color accessors twice. Geometry preparation runs once, never during a frame. */
export async function loadReefModel(url: string, decorate?: (g: THREE.BufferGeometry, name: string) => void) {
  const gltf = await new GLTFLoader().loadAsync(url);
  const parts: THREE.BufferGeometry[] = [], originals = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  let map: THREE.Texture | null = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    originals.add(o.geometry);
    const material = (Array.isArray(o.material) ? o.material[0] : o.material) as THREE.MeshStandardMaterial;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
    if (material.map) { map = material.map; textures.add(material.map); }
    const g = o.geometry.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    const source = g.attributes.color, colors = new Float32Array(g.attributes.position.count * 3), color = new THREE.Color();
    for (let i = 0; i < g.attributes.position.count; i++) {
      if (source) color.setRGB(source.getX(i), source.getY(i), source.getZ(i)).convertSRGBToLinear();
      else color.setRGB(1, 1, 1);
      colors.set([color.r, color.g, color.b], i * 3);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.setAttribute('aPainted', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(material.map ? 1 : 0), 1));
    decorate?.(g, o.name);
    parts.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
  });
  originals.forEach(g => g.dispose()); materials.forEach(m => m.dispose());
  const geometry = mergeGeometries(parts, false); parts.forEach(g => g.dispose());
  if (!geometry) { textures.forEach(t => t.dispose()); throw new Error('Incompatible reef model attributes'); }
  return { geometry, map: map as THREE.Texture | null, dispose() { geometry.dispose(); textures.forEach(t => t.dispose()); } };
}
