import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AMBIENT_FISH } from './ambient-population.ts';
import { createSchooling, type ReefEnvironment } from './schooling.ts';
import { swimCorridor, swimExit } from './reef-navigation.ts';
import * as THREE from 'three';
import { reefHabitat } from './reef-habitat.ts';
import { SHARK_LAYERS, sharesWaterLayer, whaleSharkDepth } from './swim-depth.ts';

const floor = (x: number, z: number) => -1.8 + Math.sin(x * .2) * Math.cos(z * .2) * .12;
const environment: ReefEnvironment = { floor, obstacles: [] };
for (let x = -24; x <= 24; x += 8) for (let z = -24; z <= 24; z += 8) {
  environment.obstacles.push({ x: x + 1.7, z: z - 1.2, radius: 1.2, bottom: -2.4, top: -.42, kind: 'rock' });
  environment.obstacles.push({ x: x - 1.4, z: z + 1.6, radius: .48, bottom: floor(x, z), top: -.72, kind: 'plant' });
}
const boat = { x: 0, z: 0, vx: 0, vz: 0, heading: .3, length: 3.1, beam: 2, depth: .18 };

test('species schools obey requested group sizes and are distributed independently across the map', () => {
  for (const seed of [7, 19, 99]) {
    const e = createSchooling(environment, seed);
    for (const p of AMBIENT_FISH) {
      const groups = e.schools.filter(s => s.kind === p.kind);
      assert.equal(groups.length, p.groups);
      for (const s of groups) {
        assert.ok(s.members.length >= p.min && s.members.length <= p.max);
        assert.ok(s.members.every(i => e.fish[i].kind === p.kind));
      }
    }
    for (const s of e.schools.filter(s => s.kind === 'mixed')) {
      assert.ok(s.members.length >= 5 && s.members.length <= 8);
      assert.ok(new Set(s.members.map(i => e.fish[i].kind)).size >= 3);
    }
    assert.ok(new Set(e.schools.map(s => `${s.destinationX.toFixed(1)},${s.destinationZ.toFixed(1)}`)).size > e.schools.length * .9);
    assert.ok(e.schools.filter(s => s.homeX < -10).length > 8 && e.schools.filter(s => s.homeX > 10).length > 8);
    assert.ok(e.fish.filter(f => f.kind === 'koi').length / e.fish.length < .24);
    assert.ok(Math.max(...e.fish.map(f => f.y)) - Math.min(...e.fish.map(f => f.y)) > .65);
    for (const f of e.fish) {
      assert.ok(f.size >= f.profile.size * .84 && f.size <= f.profile.size * 1.16);
      assert.ok(e.clear(f.x, f.y, f.z, f.radius, f.halfHeight));
    }
  }
});

test('fixed schooling steps replay across render rates, with bounded acceleration and independent headings', () => {
  function run(hz: number) {
    const e = createSchooling(environment, 7);
    for (let frame = 0; frame <= hz * 20; frame++) e.update(frame / hz, boat);
    return e;
  }
  const a = run(30), b = run(144);
  for (let i = 0; i < a.fish.length; i++) {
    assert.ok(Math.hypot(a.fish[i].x - b.fish[i].x, a.fish[i].z - b.fish[i].z) < 1e-6);
    assert.ok(Math.abs(a.fish[i].bank) <= .20);
  }
  const directions = new Set(a.schools.map(s => Math.round(Math.atan2(s.vz, s.vx) * 2)));
  assert.ok(directions.size > 6);
});

test('fish stay clear of terrain, seabed, each other and all moving hull sizes', () => {
  const hulls = [{ length: 3.1, beam: 2 }, { length: 3.7, beam: 1.36 }, { length: 4.5, beam: 1.7 }, { length: 5.3, beam: 2.15 }, { length: 6.3, beam: 2.6 }];
  for (const hull of hulls) {
    const e = createSchooling(environment);
    for (let frame = 0; frame < 30 * 35; frame++) {
      const t = frame / 30, b = { ...boat, ...hull, x: Math.sin(t * .1) * 6, z: Math.sin(t * .14) * 5, vx: Math.cos(t * .1) * .6, vz: Math.cos(t * .14) * .7, heading: Math.sin(t * .09), depth: hull.length > 5 ? .8 : .3 };
      e.update(t, b);
      if (frame % 15) continue;
      for (const f of e.fish) {
        assert.ok(e.clear(f.x, f.y, f.z, f.radius, f.halfHeight), `terrain ${f.id} at ${t}`);
        assert.ok(f.y - f.halfHeight >= floor(f.x, f.z) + .05);
        if (f.y + f.halfHeight >= -b.depth - .08) {
          const dx = f.x - b.x, dz = f.z - b.z, x = Math.abs(dx * Math.cos(b.heading) - dz * Math.sin(b.heading)), z = Math.abs(dx * Math.sin(b.heading) + dz * Math.cos(b.heading));
          assert.ok(Math.hypot(Math.max(0, x - hull.length / 2), Math.max(0, z - hull.beam / 2)) >= f.radius + .10);
        }
        for (let j = 0; j < f.id; j++) {
          const q = e.fish[j];
          const bodyDistance = (Math.hypot(f.x - q.x, f.z - q.z) / (f.radius + q.radius)) ** 2 + ((f.y - q.y) / (f.halfHeight + q.halfHeight)) ** 2;
          assert.ok(bodyDistance >= .91 ** 2, 'ellipsoidal fish bodies must remain separate in 3D');
        }
      }
    }
  }
});

test('excursions rejoin, puffers hover, mixed formations remain occasional, and casting reacts locally', () => {
  const e = createSchooling(environment), left = new Set<number>(), rejoined = new Set<number>();
  let hover = 0, mixed = 0, mixedSamples = 0;
  for (let frame = 0; frame < 30 * 120; frame++) {
    e.update(frame / 30, boat);
    for (const f of e.fish) {
      if (f.excursion > .8) left.add(f.id); if (left.has(f.id) && f.excursion < .05) rejoined.add(f.id);
      if (f.kind === 'puffer' && Math.hypot(f.vx, f.vz) < .07) hover++;
    }
    for (const s of e.schools.filter(s => s.kind === 'mixed')) { mixedSamples++; if (s.formation > .8) mixed++; }
  }
  assert.ok(rejoined.size > e.fish.length * .6); assert.ok(hover > 30 * 10); assert.ok(mixed / mixedSamples > .08 && mixed / mixedSamples < .35);
  const a = createSchooling(environment), b = createSchooling(environment), target = a.fish[10];
  const px = target.x + .5, pz = target.z;
  b.disturb(px, pz, .8);
  for (let frame = 0; frame < 60; frame++) { a.update(frame / 30, boat); b.update(frame / 30, boat); }
  assert.ok(b.fish.some(f => f.fear > .01));
  const far = a.fish.filter(f => Math.hypot(f.x - px, f.z - pz) > 18 && a.schools[f.school].members.every(i => Math.hypot(a.fish[i].x - px, a.fish[i].z - pz) > 12));
  assert.ok(far.length > 30);
  for (const f of far) assert.ok(Math.hypot(f.x - b.fish[f.id].x, f.z - b.fish[f.id].z) < 1e-5);
});

test('passing large creatures keep independent routes while smaller fish yield locally', () => {
  const e = createSchooling(environment), homes = e.schools.map(s => [s.homeX, s.homeZ]);
  const actor = { x: -10, z: -8, radius: 1.8, bottom: -1.7, top: -.45, kind: 'visitor' as const };
  for (let frame = 0; frame < 30 * 25; frame++) {
    actor.x = -10 + frame / 30 * .42;
    const x = actor.x; e.update(frame / 30, boat, [actor]); assert.equal(actor.x, x);
    if (frame % 15) continue;
    for (const f of e.fish) assert.ok(e.clear(f.x, f.y, f.z, f.radius, f.halfHeight));
  }
  assert.deepEqual(e.schools.map(s => [s.homeX, s.homeZ]), homes);
});

test('a fish backs out of a reef pocket, travels around it and resumes exploration', () => {
  const reef: ReefEnvironment = { floor: () => -2, obstacles: [] };
  // The destination is beyond the closed end of a U, requiring the fish to
  // initially swim away from it. Local repulsion alone stalls against the wall.
  for (let x = -2.5; x <= 2.5; x += .5) reef.obstacles.push({ x, z: 2, radius: .45, bottom: -2, top: -.1, kind: 'rock' });
  for (let z = -2; z < 2; z += .5) for (const x of [-2.5, 2.5]) reef.obstacles.push({ x, z, radius: .45, bottom: -2, top: -.1, kind: 'rock' });
  const e = createSchooling(reef), f = e.fish.find(f => f.kind === 'parrotfish' && e.schools[f.school].members.length === 1)!;
  const s = e.schools[f.school];
  Object.assign(f, { x: 0, z: 0, y: -.6, px: 0, pz: 0, py: -.6, vx: 0, vz: 0, heading: -Math.PI / 2, anchorX: 0, anchorZ: 0 });
  Object.assign(s, { homeX: 0, homeZ: 0, destinationX: 0, destinationZ: 6, nextDestination: 1000 });
  let minX = f.x, maxX = f.x, minZ = f.z, maxZ = f.z, backedOut = false, emerged = false;
  for (let frame = 0; frame < 30 * 75; frame++) {
    const beforeX = f.x, beforeZ = f.z;
    e.update(frame / 30, { ...boat, x: 30, z: 30 });
    assert.ok(e.clear(f.x, f.y, f.z, f.radius, f.halfHeight));
    const actualX = (f.x - beforeX) * 30, actualZ = (f.z - beforeZ) * 30;
    const scale = Math.min(1, f.profile.speed * 1.5 / (Math.hypot(actualX, actualZ) || 1));
    assert.ok(Math.abs(f.vx - actualX * scale) < 1e-8);
    assert.ok(Math.abs(f.vz - actualZ * scale) < 1e-8);
    minX = Math.min(minX, f.x); maxX = Math.max(maxX, f.x); minZ = Math.min(minZ, f.z); maxZ = Math.max(maxZ, f.z);
    if (f.z < -2.5) backedOut = true;
    if (backedOut && f.z > 3.5) emerged = true;
    if (frame % 300 === 299) {
      // A natural turn can finish near its starting point; measure the area
      // actually traversed rather than mistaking a return trip for a stall.
      assert.ok(Math.hypot(maxX - minX, maxZ - minZ) > .35, `fish pinned during interval ending ${frame / 30}`);
      minX = maxX = f.x; minZ = maxZ = f.z;
    }
  }
  assert.ok(backedOut && emerged, 'fish must leave the pocket and reach the other side');
});

test('narrow diagonal reef exits remain usable between Cartesian navigation cells', () => {
  const a = Math.PI / 8, c = Math.cos(a), s = Math.sin(a);
  const water = (x: number, z: number) => Math.abs(-x * s + z * c) < .065 && x * c + z * s > -.01;
  const start = { x: 0, z: 0 }, exit = swimExit(start, { x: 3, z: 1 }, water);
  assert.equal(exit.length, 1);
  assert.ok(Math.hypot(exit[0].x, exit[0].z) > 1.5);
  assert.ok(swimCorridor(start, exit[0], water));
});

test('whale shark capsule respects heading and depth without blocking water beside its body', () => {
  const e = createSchooling({ floor: () => -2.5, obstacles: [] });
  const shark = { x: 0, z: 0, radius: .95, halfLength: 2.1, heading: Math.PI / 2, bottom: -1.65, top: -.49, kind: 'visitor' as const };
  e.update(0, { ...boat, x: 30, z: 30 }, [shark]);
  assert.ok(e.clear(1.8, -1, 0, .3, .1), 'water alongside the narrow body stays available');
  assert.ok(!e.clear(0, -1, -2, .3, .1), 'the rotated body still has collision clearance');
  assert.ok(e.clear(0, -.25, 0, .3, .1), 'fish above its body can pass at a different depth');
});

test('rendered round rocks preserve their visible channel instead of blocking the bounding-box diagonals', () => {
  const root = new THREE.Group(), geometry = new THREE.SphereGeometry(1, 16, 12);
  const material = new THREE.MeshStandardMaterial(); material.userData.habitat = 'rock';
  const rocks = new THREE.InstancedMesh(geometry, material, 2), pose = new THREE.Object3D();
  for (let i = 0; i < 2; i++) {
    pose.position.set(i ? 2 : -2, -1.2, 0); pose.scale.set(1.5, .7, 1); pose.rotation.y = .3; pose.updateMatrix(); rocks.setMatrixAt(i, pose.matrix);
  }
  root.add(rocks);
  const reef = reefHabitat(root, () => -2.5), e = createSchooling(reef);
  assert.equal(reef.obstacles.length, 2);
  assert.ok(e.clear(0, -1.2, 0, .3, .1), 'the visibly open channel must remain navigable');
  assert.ok(!e.clear(-2, -1.2, 0, .3, .1), 'the rock itself remains solid');
  geometry.dispose(); material.dispose();
});

test('fish meeting head-on in a reef channel change depth and pass instead of vibrating in a deadlock', () => {
  const reef: ReefEnvironment = { floor: () => -2.5, obstacles: [] };
  for (let x = -7; x <= 7; x += .5) for (const z of [-1.1, 1.1]) reef.obstacles.push({ x, z, radius: .45, bottom: -2.5, top: -.1, kind: 'rock' });
  const e = createSchooling(reef), pair = e.fish.filter(f => f.kind === 'parrotfish' && e.schools[f.school].members.length === 1).slice(0, 2);
  pair.forEach((f, i) => {
    const x = i ? 1.1 : -1.1;
    Object.assign(f, { x, y: -1.3, z: 0, px: x, py: -1.3, pz: 0, vx: 0, vz: 0, heading: i ? Math.PI : 0, anchorX: x, anchorZ: 0, escapeY: -1.3 });
    Object.assign(e.schools[f.school], { homeX: x, homeZ: 0, destinationX: -x * 4, destinationZ: 0, nextDestination: 1000 });
  });
  const passed = [false, false]; let depthGap = 0;
  for (let frame = 0; frame < 30 * 75; frame++) {
    e.update(frame / 30, { ...boat, x: 30, z: 30 });
    if (pair[0].x > 1.5) passed[0] = true;
    if (pair[1].x < -1.5) passed[1] = true;
    depthGap = Math.max(depthGap, Math.abs(pair[0].y - pair[1].y));
    for (const f of pair) assert.ok(e.clear(f.x, f.y, f.z, f.radius, f.halfHeight));
    assert.ok((Math.hypot(pair[0].x - pair[1].x, pair[0].z - pair[1].z) / (pair[0].radius + pair[1].radius)) ** 2 + ((pair[0].y - pair[1].y) / (pair[0].halfHeight + pair[1].halfHeight)) ** 2 >= .91 ** 2);
  }
  assert.deepEqual(passed, [true, true]);
  assert.ok(depthGap > .3, 'one fish yields through a different water layer');
});

test('a large creature in another depth layer causes no detour for fish above or below it', () => {
  const reef = { floor: () => -4, obstacles: [] }, a = createSchooling(reef), b = createSchooling(reef);
  const actor = { x: 0, z: 0, radius: 2.1, halfLength: 3, heading: 0, bottom: -2.7, top: -1.4, kind: 'visitor' as const };
  for (let frame = 0; frame < 30 * 20; frame++) {
    a.update(frame / 30, { ...boat, x: 30, z: 30 });
    b.update(frame / 30, { ...boat, x: 30, z: 30 }, [actor]);
  }
  for (const f of a.fish) {
    const q = b.fish[f.id];
    assert.ok(Math.hypot(f.x - q.x, f.y - q.y, f.z - q.z) < 1e-8);
  }
});

test('fish already below a trawler keep their natural swim and depth without boat repulsion', () => {
  const reef = { floor: () => -4, obstacles: [] }, a = createSchooling(reef), b = createSchooling(reef);
  const id = a.fish.find(f => f.kind === 'parrotfish' && a.schools[f.school].members.length === 1)!.id;
  // Isolate direct hull influence: boat reactions in other schools must not
  // propagate into this comparison through fish-to-fish avoidance.
  for (const world of [a, b]) for (const f of world.fish) f.active = f.id === id;
  for (let frame = 0; frame < 30 * 10; frame++) {
    const f = a.fish[id];
    const passingBoat = { ...boat, x: f.x, z: f.z, length: 6.3, beam: 2.6, depth: .8 };
    a.update(frame / 30, { ...boat, x: 35, z: 35 }); b.update(frame / 30, passingBoat);
    const q = b.fish[id];
    assert.ok(Math.hypot(f.x - q.x, f.y - q.y, f.z - q.z) < 1e-8);
  }
});

test('all five hulls pass over a shallow fish without changing its horizontal path or pushing it aside', () => {
  function setup() {
    const e = createSchooling({ floor: () => -3, obstacles: [] });
    const f = e.fish.find(f => f.kind === 'parrotfish' && e.schools[f.school].members.length === 1)!;
    // Isolate the encounter while preserving the rest of the ecosystem's IDs.
    for (const q of e.fish) if (q !== f) { q.x = 7 + q.id % 13 * 1.8; q.z = -14 + Math.floor(q.id / 13) * 1.8; }
    for (const s of e.schools) {
      s.homeX = s.members.reduce((n, id) => n + e.fish[id].x, 0) / s.members.length;
      s.homeZ = s.members.reduce((n, id) => n + e.fish[id].z, 0) / s.members.length;
      s.destinationX = s.homeX + 2; s.destinationZ = s.homeZ; s.nextDestination = 1000;
    }
    Object.assign(f, { x: -15, z: 0, y: -.4, px: -15, pz: 0, py: -.4, vx: .3, vz: 0, vy: 0, heading: 0, escapeY: -.4, nextPlan: 1000, anchorX: -15, anchorZ: 0 });
    Object.assign(e.schools[f.school], { homeX: -15, homeZ: 0, destinationX: -8, destinationZ: 0, nextDestination: 1000 });
    return { e, f };
  }
  const hulls = [{ length: 3.1, beam: 2, depth: .18 }, { length: 3.7, beam: 1.36, depth: .3 }, { length: 4.5, beam: 1.7, depth: .4 }, { length: 5.3, beam: 2.15, depth: .8 }, { length: 6.3, beam: 2.6, depth: .8 }];
  for (const hull of hulls) {
    const a = setup(), b = setup(); let underHull = 0;
    for (let frame = 0; frame < 30 * 20; frame++) {
      const passingBoat = { ...boat, ...hull, heading: 0, x: -22 + frame / 30 * .8, z: 0, vx: .8 };
      const previousY = b.f.y;
      a.e.update(frame / 30, { ...passingBoat, x: 35, z: 35 }); b.e.update(frame / 30, passingBoat);
      assert.ok(Math.hypot(a.f.x - b.f.x, a.f.z - b.f.z) < 1e-8, `horizontal shove from ${hull.length}m hull`);
      assert.ok(Math.abs(b.f.y - previousY) < .03, 'the fish should descend smoothly before contact');
      if (Math.abs(b.f.x - passingBoat.x) < hull.length * .5 && Math.abs(b.f.z) < hull.beam * .5) {
        underHull++;
        assert.ok(b.f.y + b.f.halfHeight < -hull.depth - .08);
      }
    }
    assert.ok(underHull > 30, 'the fish must actually pass beneath the hull');
  }
});

test('the whale shark occupies a submerged lower layer while respecting the seabed', () => {
  const y = whaleSharkDepth(0, 0, 0, 0, () => -3);
  assert.ok(y < -1.6);
  for (const layer of SHARK_LAYERS) {
    assert.ok(y + layer.bottom > -3);
    assert.ok(y + layer.top < -.7);
    assert.ok(!sharesWaterLayer(-.4, .17, y + layer.bottom, y + layer.top));
  }
  const shoal = whaleSharkDepth(0, 0, 0, 0, (x, z) => -1.6 + Math.sin(x * .4) * Math.cos(z * .3) * .1);
  assert.ok(shoal > y, 'the shark follows a shallower seabed instead of clipping through it');
});

test('30 Hz fish poses interpolate continuously at 60, 90, 120 and 144 Hz', () => {
 const endpoints=[];
 for(const hz of[60,90,120,144]){
  const e=createSchooling({floor:()=>-3,obstacles:[]}),f=e.fish.find(f=>f.kind==='koi')!;
  for(const q of e.fish)q.active=q===f;
  Object.assign(f,{x:4,px:4,z:5,pz:5,y:-.7,py:-.7,vx:.4,vz:0,vy:0,heading:0,path:[],nextPlan:0,intent:{x:12,y:-.7,z:5,cruise:.55}});
  let gameTick=0,previous=4;
  for(let frame=0;frame<=hz*2;frame++){
   const time=frame/hz;
   while(gameTick/60<=time+1e-10)e.update(gameTick++/60,{...boat,x:-20,z:-20});
   const alpha=e.renderAlpha(time),x=f.px+(f.x-f.px)*alpha;
   if(frame){assert.ok(x>previous,'no duplicated/held positions between physics ticks');assert.ok(x-previous<.025);}
   previous=x;assert.ok(Number.isFinite(f.pitch)&&Math.abs(f.pitch)<=.22);
  }
  endpoints.push(previous);
 }
 for(const x of endpoints)assert.ok(Math.abs(x-endpoints[0])<1e-6);
});

test('entering a neighbouring depth layer separates fish smoothly rather than snapping a full body width',()=>{
 const e=createSchooling({floor:()=>-3,obstacles:[]}),pair=e.fish.slice(0,2);
 for(const f of e.fish)f.active=pair.includes(f);
 pair.forEach((f,i)=>Object.assign(f,{x:5+i*.02,px:5+i*.02,z:5,pz:5,y:-.6-i*.31,py:-.6-i*.31,radius:.4,halfHeight:.15,vx:.3,vz:0,vy:0,heading:0,path:[],nextPlan:0,intent:{x:9,y:-.6,z:5,cruise:.55}}));
 for(let tick=0;tick<180;tick++){
  const before=pair.map(f=>({x:f.x,y:f.y,z:f.z}));e.update(tick/30,{...boat,x:-20,z:-20});
  pair.forEach((f,i)=>assert.ok(Math.hypot(f.x-before[i].x,f.y-before[i].y,f.z-before[i].z)<.14,'no sideways collision snap'));
  const [a,b]=pair;assert.ok((Math.hypot(a.x-b.x,a.z-b.z)/.8)**2+((a.y-b.y)/.3)**2>.85);
 }
});

test('bait investigators do not drag their independent school centroid towards the hook',()=>{
 const e=createSchooling({floor:()=>-3,obstacles:[]}),s=e.schools.find(s=>s.kind==='koi')!;
 for(const f of e.fish)f.active=f.school===s.id;
 s.members.forEach((id,i)=>Object.assign(e.fish[id],{x:i===0?22:4+i,z:7,y:-.7,px:i===0?22:4+i,pz:7,py:-.7,vx:0,vz:0,path:[]}));
 e.fish[s.members[0]].intent={x:25,y:-.7,z:7,cruise:.55};
 e.update(0,{...boat,x:-20,z:-20});assert.ok(s.x<9);assert.equal(e.fish[s.members[0]].intent!.x,25);
});
