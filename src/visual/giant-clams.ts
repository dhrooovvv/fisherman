import * as THREE from 'three';
import clamUrl from '../../assets/models/cozy_giant_clam_game.glb?url';
import { loadReefModel } from './reef-model';
import { CAUSTIC_GLSL } from './caustics';

type Rock = { x: number; z: number; s: number; sz?: number; ry?: number };
const hash = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const MOTION = `uniform float clamTime;attribute float aClamSide;
 float clamClosure(){
   float seed=dot(instanceMatrix[3].xz,vec2(1.7,.9));
   float cycle=fract((clamTime+seed*4.7)/(54.+sin(seed)*4.));
   return .018+.012*sin(clamTime*.5+seed)+.28*smoothstep(.65,.72,cycle)*(1.-smoothstep(.79,.88,cycle));
 }
 mat2 clamRotation(){float a=-aClamSide*clamClosure();return mat2(cos(a),sin(a),-sin(a),cos(a));}
`;
const DEFORM = `transformed.y-=.13;transformed.yz=clamRotation()*transformed.yz;transformed.y+=.13;`;

/** Six solitary clams, rather than another densely scattered vegetation bed. */
export function createGiantClams(parent: THREE.Group, rocks: Rock[], floorHeight: (x: number, z: number) => number,
  time: { value: number }, golden: { value: number }) {
  let disposed = false, mesh: THREE.InstancedMesh | undefined, model: Awaited<ReturnType<typeof loadReefModel>> | undefined;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .76, side: THREE.DoubleSide });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.clamTime = time; shader.uniforms.clamGolden = golden;
    shader.vertexShader = MOTION + 'varying vec3 clamWorld;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal.yz=clamRotation()*objectNormal.yz;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + DEFORM)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nclamWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
    shader.fragmentShader = 'uniform float clamTime,clamGolden;varying vec3 clamWorld;\n' + CAUSTIC_GLSL + shader.fragmentShader
      .replace('#include <opaque_fragment>', `
        outgoingLight+=diffuseColor.rgb*mix(vec3(.85,1.,1.05),vec3(1.2,.95,.6),clamGolden)*underwaterCaustic(clamWorld,clamTime)*.55;
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'giant-clam-caustics-v1';
  depth.onBeforeCompile = shader => {
    shader.uniforms.clamTime = time;
    shader.vertexShader = MOTION + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + DEFORM);
  };
  depth.customProgramCacheKey = () => 'giant-clam-depth-v1';

  const ready = loadReefModel(clamUrl, (g, name) => {
    const side = name.startsWith('back_') ? -1 : name.startsWith('front_') ? 1 : 0;
    g.setAttribute('aClamSide', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(side * (name.includes('mantle') ? .85 : 1)), 1));
  }).then(asset => {
    if (disposed) { asset.dispose(); return; } model = asset;
    const places: { x: number; z: number; y: number; scale: number; yaw: number }[] = [];
    for (let i = 0; i < 600 && places.length < 6; i++) {
      // Find the first within sight of the starting raft; keep the rest spread
      // across the playable lagoon. Reject steep slopes and rock intersections.
      const angle = hash(i * 13 + 731) * Math.PI * 2;
      const radius = places.length === 0 ? 4.8 + hash(i * 3 + 29) * 1.8 : 7 + hash(i * 7 + 91) * 19;
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius, scale = .46 + hash(i + 571) * .12;
      if (places.some(p => Math.hypot(p.x - x, p.z - z) < 11)) continue;
      const clearance = scale * 1.5;
      if (rocks.some(r => {
        const dx = x - r.x, dz = z - r.z, a = r.ry ?? 0;
        const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
        return (lx / (r.s * 1.16 + clearance)) ** 2 + (lz / ((r.sz ?? r.s) * 1.16 + clearance)) ** 2 < 1;
      })) continue;
      const heights = [floorHeight(x, z), floorHeight(x - clearance, z), floorHeight(x + clearance, z), floorHeight(x, z - clearance), floorHeight(x, z + clearance)];
      if (Math.max(...heights) - Math.min(...heights) > .22) continue;
      places.push({ x, z, y: Math.min(...heights) - .025, scale, yaw: hash(i + 31) * Math.PI * 2 });
    }
    mesh = new THREE.InstancedMesh(asset.geometry, material, places.length); mesh.name = 'giant-clams';
    const dummy = new THREE.Object3D();
    places.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z); dummy.rotation.y = p.yaw; dummy.scale.setScalar(p.scale); dummy.updateMatrix();
      mesh!.setMatrixAt(i, dummy.matrix); mesh!.setColorAt(i, new THREE.Color(['#ffffff', '#f4e4ff', '#d6fff5'][i % 3]));
    });
    mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = true; mesh.receiveShadow = true; mesh.customDepthMaterial = depth;
    mesh.userData.underwater = true; mesh.computeBoundingSphere(); if (mesh.boundingSphere) mesh.boundingSphere.radius += .25;
    parent.add(mesh);
  }).catch(error => console.warn('Decorative clams could not load', error));
  return { ready, dispose() { disposed = true; mesh?.removeFromParent(); mesh?.dispose(); model?.dispose(); material.dispose(); depth.dispose(); } };
}
