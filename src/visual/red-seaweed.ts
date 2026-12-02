import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import seaweedUrl from '../../assets/models/cozy_red_seaweed_lite.glb?url';
import coralUrl from '../../assets/models/cozy_sea_fan_coral_lite.glb?url';
import { CAUSTIC_GLSL } from './caustics';

type Rock = { x: number; z: number; s: number; sz?: number; ry?: number };
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// The same deformation is used in the lit and shadow passes. The holdfast stays
// fixed; current strength increases gradually towards each frond's tip.
const SWAY = `
 vec2 anchor=instanceMatrix[3].xz;
 float h=max(position.y-.025,0.);float h2=h*h*weedFlex;
 float phase=anchor.x*.8+anchor.y*.5;
 transformed.x+=(.045+sin(weedTime*.72+phase+h*1.7)*.10)*h2;
 transformed.z+=cos(weedTime*.57+phase*.83+h)*.065*h2;`;

/** Sparse, rock-adjacent accent beds. One instanced draw, including all fronds. */
export function createRedSeaweed(parent: THREE.Group, rocks: Rock[], floorHeight: (x: number, z: number) => number,
  time: { value: number }, golden: { value: number }) {
  return createReefPlant(parent, rocks, floorHeight, time, golden, false);
}

export function createSeaFanCoral(parent: THREE.Group, rocks: Rock[], floorHeight: (x: number, z: number) => number,
  time: { value: number }, golden: { value: number }) {
  return createReefPlant(parent, rocks, floorHeight, time, golden, true);
}

function createReefPlant(parent: THREE.Group, rocks: Rock[], floorHeight: (x: number, z: number) => number,
  time: { value: number }, golden: { value: number }, coral: boolean) {
  let disposed = false, mesh: THREE.InstancedMesh | undefined, geometry: THREE.BufferGeometry | undefined;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.weedTime = time; shader.uniforms.weedGolden = golden; shader.uniforms.weedFlex = { value: coral ? .22 : 1 };
    shader.vertexShader = 'uniform float weedTime,weedFlex;varying vec3 weedWorld;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        weedWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;`);
    shader.fragmentShader = 'uniform float weedTime,weedGolden;varying vec3 weedWorld;\n' + CAUSTIC_GLSL + shader.fragmentShader
      .replace('#include <opaque_fragment>', `
        float cst=underwaterCaustic(weedWorld,weedTime);
        outgoingLight+=diffuseColor.rgb*mix(vec3(.85,1.,1.05),vec3(1.2,.95,.6),weedGolden)*cst*.55;
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => coral ? 'sea-fan-current-v1' : 'red-seaweed-current-v1';
  const depthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depthMaterial.onBeforeCompile = shader => {
    shader.uniforms.weedTime = time; shader.uniforms.weedFlex = { value: coral ? .22 : 1 };
    shader.vertexShader = 'uniform float weedTime,weedFlex;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SWAY);
  };
  depthMaterial.customProgramCacheKey = () => coral ? 'sea-fan-shadow-v1' : 'red-seaweed-shadow-v1';

  const ready = new GLTFLoader().loadAsync(coral ? coralUrl : seaweedUrl).then(gltf => {
    const parts: THREE.BufferGeometry[] = [], sourceGeometries = new Set<THREE.BufferGeometry>(), sourceMaterials = new Set<THREE.Material>();
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      sourceGeometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) sourceMaterials.add(m);
      if (disposed) return;
      const part = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      part.applyMatrix4(o.matrixWorld); part.deleteAttribute('uv');
      // The coral file omits normals. Generate them once on load, not per frame.
      if (!part.attributes.normal) part.computeVertexNormals();
      // Match the imported boat/manta palette: these assets contain display RGB.
      const colors = part.attributes.color, color = new THREE.Color();
      if (colors) for (let i = 0; i < colors.count; i++) {
        color.setRGB(colors.getX(i), colors.getY(i), colors.getZ(i)).convertSRGBToLinear();
        colors.setXYZ(i, color.r, color.g, color.b);
      }
      parts.push(part);
    });
    sourceGeometries.forEach(g => g.dispose()); sourceMaterials.forEach(m => m.dispose());
    if (disposed) return;
    const merged = mergeGeometries(parts, false); parts.forEach(g => g.dispose());
    if (!merged) return;
    geometry = merged; geometry.computeBoundingBox();
    const modelHeight = geometry.boundingBox!.max.y;

    // Each patch is a loose pair beside a different rock family, rather than a
    // regular scatter. Keep the starting fishing space open and avoid boulders.
    const places: { x: number; z: number; scale: number; yaw: number }[] = [];
    const patches: { x: number; z: number }[] = [];
    const candidates = rocks.filter(r => r.s > .85 && Math.hypot(r.x, r.z) > 3 && Math.hypot(r.x, r.z) < 29)
      .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const clear = (x: number, z: number, radius: number) => rocks.every(r => {
      const dx = x - r.x, dz = z - r.z, a = r.ry ?? 0;
      const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
      return (lx / (r.s * 1.16 + radius)) ** 2 + (lz / ((r.sz ?? r.s) * 1.16 + radius)) ** 2 > 1;
    });
    for (let i = 0; i < candidates.length && patches.length < (coral ? 15 : 19); i++) {
      const rock = candidates[i];
      if (patches.some(p => Math.hypot(p.x - rock.x, p.z - rock.z) < 4.1)) continue;
      for (let attempt = 0; attempt < 12; attempt++) {
        const angle = hash(i * 31 + attempt * 7 + (coral ? 863 : 603)) * Math.PI * 2, distance = rock.s * 1.2 + (coral ? 1.1 : .65);
        const x = rock.x + Math.cos(angle) * distance, z = rock.z + Math.sin(angle) * distance;
        if (Math.hypot(x, z) < 3 || !clear(x, z, coral ? .72 : .40)) continue;
        const before = places.length;
        for (let j = 0; j < (coral ? 1 : 2); j++) {
          const px = x + Math.cos(angle + 1.2) * j * .64, pz = z + Math.sin(angle + 1.2) * j * .64;
          const scale = (coral ? .52 : .65) + hash(i * 13 + j * 19) * .32;
          if (!clear(px, pz, scale * (coral ? 1.12 : .46))) continue;
          places.push({ x: px, z: pz, scale: Math.min(scale, (-.28 - floorHeight(px, pz)) / modelHeight), yaw: hash(i + j * 41) * Math.PI * 2 });
        }
        // Rejected placements must not consume a bed's density allowance.
        if (places.length > before) { patches.push({ x, z }); break; }
      }
    }
    mesh = new THREE.InstancedMesh(geometry, material, places.length); mesh.name = coral ? 'sea-fan-coral-beds' : 'red-seaweed-beds';
    const transform = new THREE.Object3D();
    places.forEach((p, i) => {
      transform.position.set(p.x, floorHeight(p.x, p.z) - .025, p.z);
      transform.rotation.y = p.yaw; transform.scale.set(p.scale, p.scale, p.scale); transform.updateMatrix();
      mesh!.setMatrixAt(i, transform.matrix);
      mesh!.setColorAt(i, new THREE.Color(['#ffffff', '#f5d9dc', '#dfc9e0'][i % 3]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = depthMaterial;
    mesh.userData.underwater = true;
    // Static instance bounds plus generous allowance for the GPU tip movement.
    mesh.computeBoundingSphere(); if (mesh.boundingSphere) mesh.boundingSphere.radius += .25;
    parent.add(mesh);
  }).catch(error => console.warn(coral ? 'Decorative sea fan could not load' : 'Decorative red seaweed could not load', error));

  return { ready, dispose() { disposed = true; mesh?.removeFromParent(); mesh?.dispose(); geometry?.dispose(); material.dispose(); depthMaterial.dispose(); } };
}
