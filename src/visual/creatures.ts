import * as THREE from 'three';
import { CAUSTIC_GLSL } from './caustics';
import { OCEAN_WAVE_GLSL } from './ocean-motion';
import { createOtter } from './otter';
import type { Ripple } from './water';
import { EXTENT, NOISE_GLSL } from './lagoon';
import type { FishingState, Species } from '../game/fishing';
import { loadReefModel } from './reef-model';
import { AMBIENT_FISH, type AmbientKind } from './ambient-population';
import { createSchooling, type ReefEnvironment, type ReefObstacle } from './schooling';
import { floorHeight } from './lagoon-floor';
import { createEncounters } from '../game/encounters';
import { SHARK_LAYERS, whaleSharkDepth } from './swim-depth';
import parrotfishUrl from '../../assets/models/cozy_parrotfish_game.glb?url';
import anthiasUrl from '../../assets/models/cozy_anthias_game.glb?url';
import tangUrl from '../../assets/models/cozy_yellow_tang_game.glb?url';

const TAU = Math.PI * 2;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const clamp = THREE.MathUtils.clamp;
const ease = (p: number) => { p = clamp(p, 0, 1); return p * p * (3 - 2 * p); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

type Paint = (x: number, up: number, side: number) => THREE.Color;
interface FishLook { width: number; height: number; tail: number; fin: THREE.ColorRepresentation; paint: Paint; pectoral?: number; dorsal?: number; sharkTail?: boolean }

/** Unit-length stylized fish, nose +x. Vertex colours carry the pattern. */
function fishGeometry(look: FishLook) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const rings = 20, seg = 14;
  for (let j = 0; j <= rings; j++) {
    const u = j / rings, x = -.5 + u;
    const prof = Math.pow(Math.sin(Math.PI * Math.min(.98, u * .92 + .06)), .62) * (u > .85 ? 1 - (u - .85) * 1.2 : 1);
    for (let k = 0; k <= seg; k++) {
      const a = k / seg * TAU, up = Math.cos(a), sd = Math.sin(a);
      const taper=look.sharkTail ? .18+.82*ease(u/.24) : 1;
      pos.push(x, up * look.height * prof * (up < 0 ? .85 : 1)*taper, sd * look.width * prof*taper);
      const c = look.paint(x, up, sd); col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) { const a = j * (seg + 1) + k, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const fin = new THREE.Color(look.fin);
  const addTri = (pts: number[][], c = fin) => { const base = pos.length / 3; for (const p of pts) { pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); } for (let i = 1; i < pts.length - 1; i++) idx.push(base, base + i, base + i + 1); };
  const t = look.tail;
  if(look.sharkTail){
    // Two swept lobes around an open trailing notch. A shark's caudal fin is
    // vertical: the old horizontal triangle read as a solid paddle from above.
    for(const sign of [-1,1]){
      const l=sign>0?1:.78;
      addTri([[-.48,0,0],[-.56,sign*t*.16,-sign*.014],[-.5-t*.95,sign*t*.93*l,-sign*.065],[-.5-t*.78,sign*t*.40*l,-sign*.04],[-.5-t*.34,sign*t*.045,0]]);
    }
  }else{
  // Forked, flowing tail (vertical) plus a hint of spread so it reads from above.
  addTri([[-.47, 0, 0], [-.5 - t * .9, t * .55, -.02], [-.5 - t * .55, 0, 0], [-.5 - t * .9, -t * .5, .02]]);
  addTri([[-.47, 0, 0], [-.5 - t * .8, 0, t * .28], [-.5 - t * .8, 0, -t * .28]], fin.clone().multiplyScalar(.95));
  }
  const d = look.dorsal ?? 1;
  addTri([[.15, look.height * .9, 0], [-.05, look.height * (1 + .5 * d), 0], [-.3, look.height * .55, 0]]);
  const pf = look.pectoral ?? 1;
  for (const s of [-1, 1]) addTri([[.18, -look.height * .2, s * look.width * .8], [.0, -look.height * .3, s * (look.width + .16 * pf)], [-.06, -look.height * .25, s * (look.width * .7 + .1 * pf)]]);
  // Eyes
  for (const s of [-1, 1]) { const e = new THREE.Color('#15201f'); const cx = .38, cy = look.height * .25, cz = s * look.width * .62; const b = pos.length / 3; for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; pos.push(cx + Math.cos(a) * .025, cy + Math.sin(a) * .025, cz + s * .006); col.push(e.r, e.g, e.b); } for (let k = 1; k < 5; k++) idx.push(b, b + k, b + k + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const noise2 = (a: number, b: number) => Math.sin(a * 12.9 + Math.sin(b * 7.1) * 2.3) * Math.cos(b * 9.7 - a * 3.1);
const LOOKS: Record<string, FishLook> = {
  koi: { width: .12, height: .12, tail: .32, fin: '#f59a52', pectoral: 1.3, paint: (x, up, sd) => {
    const white = noise2(x * 1.3 + 2, sd + up * .3) > .45 && x < .35; const c = new THREE.Color(white ? '#fff6ea' : '#ff6a12'); if (up > .4 && !white) c.lerp(new THREE.Color('#e2561c'), .35); if (up < -.3) c.lerp(new THREE.Color('#fde6c8'), .6); return c; } },
  teal: { width: .1, height: .15, tail: .25, fin: '#f2c94c', paint: (x, up) => { const c = new THREE.Color('#38b7b4'); if (up > .3) c.lerp(new THREE.Color('#2a8aa1'), .5); if (up < -.3) c.lerp(new THREE.Color('#d6f2e6'), .6); if (Math.abs(x - .05) < .03) c.lerp(new THREE.Color('#f2c94c'), .7); return c; } },
  perch: { width: .13, height: .2, tail: .26, fin: '#e98a3a', dorsal: 1.4, paint: (x, up) => { const c = new THREE.Color('#a8cc52'); if (up > .3) c.lerp(new THREE.Color('#5f8f37'), .6); if (up < -.35) c.lerp(new THREE.Color('#f3edb8'), .7); if (Math.sin(x * 34) > .55 && up > -.3) c.lerp(new THREE.Color('#3e6b2a'), .75); return c; } },
  carp: { width: .17, height: .22, tail: .3, fin: '#f0b03c', paint: (x, up, sd) => { const c = new THREE.Color('#f0b84a'); if (up > .3) c.lerp(new THREE.Color('#c98a26'), .5); if (up < -.3) c.lerp(new THREE.Color('#fff0bf'), .6); const sc = Math.sin(x * 60 + up * 8) * Math.sin(sd * 9 + x * 30); if (sc > .6) c.lerp(new THREE.Color('#ffe08a'), .5); return c; } },
  bream: { width: .1, height: .22, tail: .26, fin: '#9fb98a', paint: (_x, up) => { const c = new THREE.Color('#b5c7a3'); if (up > .3) c.lerp(new THREE.Color('#5e7a5c'), .55); if (up < -.3) c.lerp(new THREE.Color('#f1f2df'), .6); return c; } },
  puffer: { width: .2, height: .19, tail: .18, fin: '#c8c06a', paint: (x, up, sd) => { const c = new THREE.Color('#c9c766'); if (up < -.2) c.lerp(new THREE.Color('#f4f0cf'), .7); if (Math.sin(x * 50) * Math.sin(sd * 14) > .7) c.lerp(new THREE.Color('#5a5a32'), .7); return c; } },
};

export function createCreatures(scene: THREE.Scene, camera: THREE.Camera, environment: Promise<ReefEnvironment>) {
  const root = new THREE.Group(); root.name = 'creatures'; scene.add(root);
  const geometries: THREE.BufferGeometry[] = [], materials: THREE.Material[] = [];
  const models: Awaited<ReturnType<typeof loadReefModel>>[] = [];
  let disposed = false;
  const time = { value: 0 };
  const geometry = <T extends THREE.BufferGeometry>(g: T) => { geometries.push(g); return g; };
  function swimMaterial(key: string, opts: { amp?: number; freq?: number; spots?: boolean; color?: THREE.ColorRepresentation; vertexColors?: boolean; detailed?: boolean; map?: THREE.Texture | null; shadow?: boolean } = {}) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: opts.vertexColors ?? true, color: opts.color ?? '#ffffff', roughness: .65, side: THREE.DoubleSide, map: opts.map ?? null });
    const phase = { value: 0 }, effort = { value: 1 };
    m.userData.phase = phase; m.userData.effort = effort;
    const deform = `
        float seed=swimPhase;
        float beat=swimTime*swimFreq*(.8+fract(seed*.37)*.4)+seed;
        float energy=swimEffort;
        #ifdef USE_INSTANCING
         seed+=aSwimSeed;
         beat=aSwimPhase;energy*=aSwimEnergy;
        #endif
        swLocal=position;
        float tailW=1.-smoothstep(-.85,.35,position.x);
        transformed.z+=sin(beat-position.x*4.5)*swimAmp*tailW*energy;
        ${opts.detailed ? `swPainted=aPainted;
        float finW=clamp((.24-position.x)*3.,0.,1.);
        transformed.y+=sin(beat*1.4+seed)*aFin*.021*finW*energy;
        transformed.z+=cos(beat*1.4+seed)*aFin*.018*finW*energy;` : ''}`;
    const patchVertex = (shader: Parameters<THREE.Material['onBeforeCompile']>[0]) => {
      shader.uniforms.swimTime = time; shader.uniforms.swimPhase = phase; shader.uniforms.swimEffort = effort;
      shader.uniforms.swimFreq = { value: opts.freq ?? 7 }; shader.uniforms.swimAmp = { value: opts.amp ?? .09 }; shader.uniforms.swimSpots = { value: opts.spots ? 1 : 0 };
      shader.vertexShader = 'uniform float swimTime,swimPhase,swimEffort,swimFreq,swimAmp;varying vec3 swWorld;varying vec3 swLocal;\n#ifdef USE_INSTANCING\nattribute float aSwimSeed,aSwimPhase,aSwimEnergy;\n#endif\n'
        + (opts.detailed ? 'attribute float aFin,aPainted;varying float swPainted;\n' : '')
        + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + deform)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 swP=vec4(transformed,1.);
        #ifdef USE_INSTANCING
         swP=instanceMatrix*swP;
        #endif
        swWorld=(modelMatrix*swP).xyz;`);
    };
    m.onBeforeCompile = shader => {
      patchVertex(shader);
      shader.fragmentShader = 'uniform float swimTime,swimSpots;varying vec3 swWorld;varying vec3 swLocal;\n'
        + (opts.detailed ? 'varying float swPainted;\n' : '') + NOISE_GLSL + CAUSTIC_GLSL + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if(swimSpots>.5){
        vec2 sp=swLocal.xz*vec2(11.,19.);vec2 ci=floor(sp);vec2 cf=fract(sp)-.5;vec2 jit=(vec2(lgHash(ci),lgHash(ci+3.7))-.5)*.5;
        float spot=(1.-smoothstep(.17,.22,length(cf-jit)*(1.+lgHash(ci+9.)*.9)))*step(.25,lgHash(ci+5.1));
        float topSide=smoothstep(-.02,.06,swLocal.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.92,.96),spot*topSide*.9);}
        float wet=1.-smoothstep(-.08,.04,swWorld.y);
        diffuseColor.rgb*=1.+underwaterCaustic(swWorld,swimTime)*.35*wet;`);
      if (opts.map) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', 'diffuseColor *= mix(vec4(1.),sampledDiffuseColor,swPainted);'));
    };
    m.customProgramCacheKey = () => opts.detailed ? 'reef-swim-v1' : 'swim'; void key;
    if (opts.shadow) {
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      depth.onBeforeCompile = patchVertex; depth.customProgramCacheKey = () => opts.detailed ? 'reef-swim-depth-v1' : 'swim-depth-v1';
      m.userData.depth = depth; materials.push(depth);
    }
    materials.push(m); return m;
  }

  // ---- Independent ambient simulation; one instanced draw per model ----
  const schools: THREE.InstancedMesh[] = [];
  const meshes = new Map<AmbientKind, THREE.InstancedMesh>();
  let encounters: ReturnType<typeof createEncounters> | undefined;
  let latestHull = { length: 3.1, beam: 2 };
  let ecosystem: ReturnType<typeof createSchooling> | undefined;
  const frustum = new THREE.Frustum(), projectionView = new THREE.Matrix4(), fishBounds = new THREE.Sphere();
  const dummy = new THREE.Object3D();
  function routeAround(cx: number, cz: number, r: number, salt: number) {
    const pts = Array.from({ length: 7 }, (_, j) => { const a = j / 7 * TAU + hash(salt + j) * .6, rr = r * (.6 + hash(salt * 3 + j) * .7); return V(clamp(cx + Math.cos(a) * rr, -EXTENT, EXTENT), 0, clamp(cz + Math.sin(a) * rr, -EXTENT, EXTENT)); });
    const c = new THREE.CatmullRomCurve3(pts, true, 'centripetal'); c.arcLengthDivisions = 200; c.updateArcLengths(); return c;
  }
  const fishReady = Promise.all([parrotfishUrl, anthiasUrl, tangUrl].map(async (url, i) => {
    const model = await loadReefModel(url, (g, name) => {
      const side = /right/.test(name) ? 1 : /left/.test(name) ? -1 : 0;
      g.setAttribute('aFin', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(/pectoral|pelvic/.test(name) ? side : 0), 1));
    });
    if (disposed) { model.dispose(); return undefined; }
    // Tang's native nose is -x. All rendered/simulated fish must face +x.
    if (i === 2) model.geometry.rotateY(Math.PI);
    const length = [1.84, 1.98, 1.87][i]; model.geometry.scale(1 / length, 1 / length, 1 / length);
    models.push(model); return model;
  })).then(async loaded => {
    const habitat = await environment; if (disposed) return;
    ecosystem = createSchooling(habitat); encounters = createEncounters(ecosystem.fish, habitat);
    if (import.meta.env.DEV) root.userData.schooling = ecosystem;
    for (const config of AMBIENT_FISH) {
      const kind = config.kind, count = ecosystem.fish.filter(f => f.kind === kind).length;
      const model = kind === 'parrotfish' ? loaded[0] : kind === 'anthias' ? loaded[1] : kind === 'tang' ? loaded[2] : undefined;
      const g = model?.geometry ?? geometry(fishGeometry(LOOKS[kind]));
      const m = swimMaterial(kind, { amp: config.amp, freq: config.frequency, detailed: !!model, map: model?.map, shadow: true });
      for (const name of ['aSwimSeed', 'aSwimPhase', 'aSwimEnergy']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count), 1));
      const inst = new THREE.InstancedMesh(g, m, count); inst.name = 'school-' + kind;
      inst.userData.population = count; inst.userData.underwater = true;
      inst.castShadow = true; inst.receiveShadow = true; inst.customDepthMaterial = m.userData.depth; inst.frustumCulled = false;
      root.add(inst); schools.push(inst); meshes.set(kind, inst);
    }
  });

  // ---- Catchable fish (one visible at a time while hooked / landed) ----
  const catchMeshes: Record<Species['id'], THREE.Mesh> = {} as never;
  for (const id of ['perch', 'koi', 'bream', 'carp'] as const) {
    const g = geometry(fishGeometry(LOOKS[id])); const m = swimMaterial('catch-' + id, { amp: .12, freq: 11 });
    const o = new THREE.Mesh(g, m); o.visible = false; o.castShadow = true; scene.add(o); catchMeshes[id] = o;
  }
  const catchLength: Record<Species['id'], number> = { perch: 1, koi: 1, bream: 1, carp: 1 };

  const companion = createOtter(scene), otter = companion.root;

  // ---- Whale shark: huge, gentle, spotted ----
  const shark = new THREE.Group(); shark.name = 'whale-shark'; scene.add(shark);
  const sharkMat = swimMaterial('shark', { amp: .05, freq: 1.6, spots: true, vertexColors: true });
  {
    const look: FishLook = { width: .14, height: .1, tail: .34, sharkTail: true, fin: '#3f689c', pectoral: 1.5, dorsal: 1.2, paint: (_x, up) => { const c = new THREE.Color('#4a76aa'); if (up > .2) c.lerp(new THREE.Color('#3d669b'), .4); if (up < -.3) c.lerp(new THREE.Color('#c3d4e0'), .7); return c; } };
    const g = geometry(fishGeometry(look));
    // Flatten and broaden the head: whale sharks have a wide, square mouth.
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); const widen = 1 + smooth01((x - .1) / .4) * .45; p.setZ(i, p.getZ(i) * widen); if (x > .3) p.setY(i, p.getY(i) * .85); if (x < -.48) p.setY(i, p.getY(i) * (1 - .35 * smooth01((Math.abs(p.getY(i)) - .06) / .14))); } g.computeVertexNormals();
    const body = new THREE.Mesh(g, sharkMat); body.castShadow = true; shark.add(body);
    // Fit its vertical profile to the shallow lagoon while retaining its full
    // length, silhouette and colour. The previous huge tail breached the water.
    shark.scale.set(6.2, 2, 6.2); shark.userData.underwater = true; body.userData.underwater = true;
  }
  function smooth01(x: number) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
  // This channel has deeper water than the shoals around the starting raft.
  const sharkRoute = routeAround(-6, -9, 7, 701);

  let lastTime: number | undefined, lastPhase = '', phaseStartPos = V(), held: THREE.Mesh | undefined, lastCast = -1;
  const hookPoint = V(), tmp = V(), sharkPos = V();
  let sharkHeading = 0, sharkDepth: number | undefined, lastAmbientPhase = '', ambientCast = -1;
  // Follow the silhouettes, rather than excluding a whole disc of water around
  // a long, narrow animal. Body and tail/wings have separate swept bounds.
  const visitors: ReefObstacle[] = [
    { x: 0, z: 0, radius: .95, halfLength: 2.1, bottom: -1.65, top: -.49, kind: 'visitor' },
    { x: 0, z: 0, radius: .38, halfLength: .8, bottom: -2.45, top: -.1, kind: 'visitor' },
    { x: 0, z: 0, radius: .4, halfLength: 1.7, bottom: -1.35, top: -.92, kind: 'visitor' },
    { x: 1000, z: 1000, radius: .55, halfLength: 1.3, bottom: -101, top: -100, kind: 'visitor' },
    { x: 1000, z: 1000, radius: .42, halfLength: 1.1, bottom: -101, top: -100, kind: 'visitor' },
  ];

  function update(t: number, s: FishingState, bobber: THREE.Vector3, hold: THREE.Object3D, focus: THREE.Vector3, hull: { length: number; beam: number }, emit: (r: Ripple, t: number) => void, manta: THREE.Object3D, simulationTime: number) {
    const dt = lastTime === undefined ? 1 / 60 : clamp(t - lastTime, 0, .1); lastTime = t; time.value = t;
    const boat = s.boat; latestHull = hull;
    projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projectionView);
    for (const inst of schools) inst.count = 0;
    // Whale shark cruises a wide loop, slow tail beats.
    {
      const u = ((t * .9 / sharkRoute.getLength()) % 1 + 1) % 1; sharkRoute.getPointAt(u, sharkPos); const tan = sharkRoute.getTangentAt(u);
      sharkHeading = Math.atan2(-tan.z, tan.x);
      const desiredDepth = whaleSharkDepth(sharkPos.x, sharkPos.z, sharkHeading, t, floorHeight);
      // Sample ahead before climbing a shoal, then ease down again into deeper water.
      const ahead = whaleSharkDepth(sharkPos.x + tan.x * 1.3, sharkPos.z + tan.z * 1.3, sharkHeading, t, floorHeight);
      const target = Math.max(desiredDepth, ahead);
      sharkDepth = Math.max(desiredDepth, sharkDepth === undefined ? target : sharkDepth + (target - sharkDepth) * (1 - Math.exp(-dt * 1.3)));
      shark.position.set(sharkPos.x, sharkDepth, sharkPos.z); shark.rotation.set(0, sharkHeading, 0);
    }

    for (let i = 0; i < 2; i++) {
      const o = visitors[i], offset = i === 0 ? -.15 : -4.1;
      o.x = shark.position.x + Math.cos(sharkHeading) * offset; o.z = shark.position.z - Math.sin(sharkHeading) * offset;
      o.heading = sharkHeading; o.vx = Math.cos(sharkHeading) * .9; o.vz = -Math.sin(sharkHeading) * .9;
    }
    visitors[2].x = shark.position.x; visitors[2].z = shark.position.z;
    visitors[2].heading = sharkHeading + Math.PI / 2; visitors[2].vx = visitors[0].vx; visitors[2].vz = visitors[0].vz;
    for (let i = 0; i < SHARK_LAYERS.length; i++) {
      visitors[i].bottom = shark.position.y + SHARK_LAYERS[i].bottom;
      visitors[i].top = shark.position.y + SHARK_LAYERS[i].top;
    }
    for (let i = 3; i < visitors.length; i++) {
      const o = visitors[i];
      o.x = manta.visible ? manta.position.x : 1000; o.z = manta.visible ? manta.position.z : 1000;
      o.heading = manta.rotation.y + (i === 4 ? -Math.PI / 2 : 0);
      o.bottom = manta.visible ? manta.position.y - .33 : -101; o.top = manta.visible ? manta.position.y + .48 : -100;
    }
    if (ecosystem) {
      if ((s.phase === 'waiting' && lastAmbientPhase === 'casting') || (s.phase === 'casting' && s.castCount !== ambientCast)) {
        ecosystem.disturb(s.phase === 'casting' ? boat.x : bobber.x, s.phase === 'casting' ? boat.z : bobber.z, s.phase === 'casting' ? .30 : .75);
        ambientCast = s.castCount;
      }
      const alpha = ecosystem.renderAlpha(simulationTime);
      for (const f of ecosystem.fish) {
        if (!f.active || (f.id === s.fishId && ['reeling', 'caught'].includes(s.phase))) continue;
        const inst = meshes.get(f.kind)!;
        dummy.position.set(f.px + (f.x - f.px) * alpha, f.py + (f.y - f.py) * alpha, f.pz + (f.z - f.pz) * alpha);
        fishBounds.center.copy(dummy.position); fishBounds.radius = f.size + 1;
        if (!frustum.intersectsSphere(fishBounds)) continue;
        const slot = inst.count++;
        dummy.rotation.set(f.previousBank + (f.bank - f.previousBank) * alpha,
          f.previousHeading + (f.heading - f.previousHeading) * alpha,
          f.previousPitch + (f.pitch - f.previousPitch) * alpha, 'YXZ');
        dummy.scale.setScalar(f.size); dummy.updateMatrix(); inst.setMatrixAt(slot, dummy.matrix);
        inst.geometry.attributes.aSwimSeed.setX(slot, hash(f.seed) * TAU);
        inst.geometry.attributes.aSwimPhase.setX(slot, f.previousPhase + (f.phase - f.previousPhase) * alpha);
        inst.geometry.attributes.aSwimEnergy.setX(slot, f.energy);
      }
      lastAmbientPhase = s.phase;
    }
    for (const inst of schools) {
      inst.instanceMatrix.needsUpdate = true;
      for (const name of ['aSwimSeed', 'aSwimPhase', 'aSwimEnergy']) inst.geometry.attributes[name].needsUpdate = true;
    }

    companion.update(t, boat, hull, s.seed, emit);

    // Hooked / landed fish.
    if (s.castCount !== lastCast) { lastCast = s.castCount; }
    if (s.phase !== lastPhase) { if (held) phaseStartPos.copy(held.position); lastPhase = s.phase; }
    const current = catchMeshes[s.species.id];
    for (const m of Object.values(catchMeshes)) if (m !== current) m.visible = false;
    held = current;
    const size = s.species.visualSize ?? clamp(s.species.lengthCm / 100, .3, .9) * 1.1 * catchLength[s.species.id];
    current.scale.setScalar(size);
    const mat = current.material as THREE.MeshStandardMaterial; const effort = mat.userData.effort as { value: number };
    let hooked = false;
    if (s.phase === 'reeling' && s.fishPosition) {
      current.visible = true; hooked = true;
      const away = Math.atan2(-(s.fishPosition.z - boat.z), s.fishPosition.x - boat.x);
      const individual = s.fishId === null ? undefined : ecosystem?.fish[s.fishId];
      current.position.set(individual?.x ?? s.fishPosition.x, individual?.y ?? s.fishPosition.y, individual?.z ?? s.fishPosition.z);
      current.rotation.set(Math.sin(t * 7) * .08 * s.fishPull, away + Math.sin(t * 9) * .15 * s.fishPull, -.12);
      effort.value = .5 + s.fishPull * 1.2;
    } else if (s.phase === 'caught') {
      const age = s.phaseFrame;
      hold.updateWorldMatrix(true, false); const anchor = hold.getWorldPosition(V());
      const lift = ease(age / 34);
      if (age < 2) phaseStartPos.set(bobber.x, -.2, bobber.z);
      const arc = V().lerpVectors(phaseStartPos, anchor, lift); arc.y += Math.sin(lift * Math.PI) * 1.1;
      current.position.copy(arc);
      const q = new THREE.Quaternion(); hold.getWorldQuaternion(q);
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      current.rotation.set(Math.sin(t * 6) * .1 * (1 - lift), e.y + Math.PI / 2, .15 + Math.sin(t * 3) * .06 * lift, 'YXZ');
      const away = ease((age - 105) / 20); current.scale.multiplyScalar((1 + lift * (.95 - size * .6)) * (1 - away * .9));
      current.visible = age < 120; effort.value = lift < 1 ? 1.4 : .35;
      hooked = age < 30;
    } else current.visible = false;
    if (hooked) { tmp.set(.5 * size, 0, 0).applyEuler(current.rotation); hookPoint.copy(current.position).add(tmp); }
    void focus;
    return { hook: hooked ? hookPoint : null, otter: otter.position, shark: shark.position };
  }
  function underwaterObjects() { return [root, shark, companion.shadow]; }
  function dispose() { disposed = true; schools.forEach(s => s.dispose()); models.forEach(m => m.dispose()); companion.dispose(); [root, shark, ...Object.values(catchMeshes)].forEach(o => o.removeFromParent()); geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); }
  function simulate(s: FishingState, frame: number) {
    const observation = encounters?.update(s) ?? null;
    ecosystem?.update(frame / 60, { ...s.boat, ...latestHull, depth: s.boatLevel >= 4 ? .8 : s.boatLevel === 1 ? .18 : .4 }, visitors);
    return observation;
  }
  return { simulate, update, dispose, underwaterObjects, otter, shark, catchMeshes, ready: Promise.all([companion.ready, fishReady]) };
}
// Shared helpers for other modules that need to place things on the swell.
export const SWELL_GLSL = OCEAN_WAVE_GLSL;
