import { AMBIENT_FISH, type AmbientKind, type FishProfile } from './ambient-population.ts';
import { swimCorridor, swimRoute, swimExit, type SwimPoint } from './reef-navigation.ts';
import { belowKeel, sharesWaterLayer } from './swim-depth.ts';

export interface ReefObstacle { x: number; z: number; radius: number; bottom: number; top: number; kind: 'rock' | 'plant' | 'coral' | 'visitor'; halfLength?: number; heading?: number; vx?: number; vz?: number }
export interface ReefEnvironment { obstacles: ReefObstacle[]; floor: (x: number, z: number) => number }
export interface SchoolBoat { x: number; z: number; vx: number; vz: number; heading: number; length: number; beam: number; depth: number }
export interface AmbientFish {
  active: boolean; intent?: { x: number; y: number; z: number; curiosity?: number; cruise?: number };
  id: number; kind: AmbientKind; school: number; profile: FishProfile; size: number; radius: number; halfHeight: number; seed: number;
  x: number; y: number; z: number; px: number; py: number; pz: number; vx: number; vy: number; vz: number;
  heading: number; previousHeading: number; pitch: number; previousPitch: number; bank: number; previousBank: number; phase: number; previousPhase: number; energy: number;
  excursion: number; shelter: number; fear: number;
  path: SwimPoint[]; waypoint: number; pathGoalX: number; pathGoalZ: number; nextPlan: number;
  anchorX: number; anchorZ: number; progressTime: number; blocked: number; avoidSide: number; recoveries: number;
  escapeY: number; planningGrace: number;
}
export interface FishSchool {
  id: number; kind: AmbientKind | 'mixed'; profile: FishProfile; members: number[]; seed: number;
  homeX: number; homeZ: number; x: number; z: number; vx: number; vz: number; destinationX: number; destinationZ: number;
  nextDestination: number; visit: number; speed: number; depth: number; formation: number;
}
const TAU = Math.PI * 2, CELL = 3, CELLS = 24, EDGE = 33;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const hash = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
const smooth = (v: number) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
const angleDifference = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const cell = (x: number) => clamp(Math.floor((x + 36) / CELL), 0, CELLS - 1);

/** Fixed-step, spatially indexed boids. Destinations are habitat-relative and
 * seeded; the player's position is used only for local avoidance/disturbance. */
export function createSchooling(environment: ReefEnvironment, seed = 7) {
  const fish: AmbientFish[] = [], schools: FishSchool[] = [], staticCount = environment.obstacles.length;
  const visitors: ReefObstacle[] = Array.from({ length: 5 }, () => ({ x: 1000, z: 1000, radius: 0, bottom: -101, top: -100, kind: 'visitor' }));
  const obstacles = [...environment.obstacles, ...visitors];
  const obstacleCells: number[][] = Array.from({ length: CELLS * CELLS }, () => []);
  const heads = new Int32Array(CELLS * CELLS), pulses = Array.from({ length: 8 }, () => ({ x: 0, z: 0, age: 100, strength: 0 }));
  let pulseIndex = 0, clock = 0, accumulator = 0, lastTime: number | undefined;
  for (let i = 0; i < obstacles.length; i++) {
    if (i >= staticCount) { for (const bucket of obstacleCells) bucket.push(i); continue; }
    const o = obstacles[i], r = o.radius + (o.halfLength ?? 0) + 2;
    for (let z = cell(o.z - r); z <= cell(o.z + r); z++) for (let x = cell(o.x - r); x <= cell(o.x + r); x++) obstacleCells[z * CELLS + x].push(i);
  }
  const nearbyObstacles = (x: number, z: number) => obstacleCells[cell(z) * CELLS + cell(x)];
  const contact = { x: 0, z: 0, dx: 0, dz: 0, distance: 0 };
  function obstacleContact(o: ReefObstacle, x: number, z: number) {
    const c = Math.cos(o.heading ?? 0), s = Math.sin(o.heading ?? 0);
    const along = clamp((x - o.x) * c - (z - o.z) * s, -(o.halfLength ?? 0), o.halfLength ?? 0);
    contact.x = o.x + c * along; contact.z = o.z - s * along;
    contact.dx = x - contact.x; contact.dz = z - contact.z; contact.distance = Math.hypot(contact.dx, contact.dz);
    return contact;
  }
  function clear(x: number, y: number, z: number, radius: number, halfHeight: number, includeVisitors = true) {
    for (const i of nearbyObstacles(x, z)) {
      const o = obstacles[i];
      if ((!includeVisitors && i >= staticCount) || y + halfHeight <= o.bottom || y - halfHeight >= o.top) continue;
      if (obstacleContact(o, x, z).distance < o.radius + radius + .025) return false;
    }
    return true;
  }
  function depth(profile: FishProfile, x: number, z: number, salt: number) {
    const floor = environment.floor(x, z), offset = (hash(salt) - .5) * .22;
    const y = profile.habitat === 'bottom' ? floor + .34 : profile.habitat === 'plant' ? floor + .60 : profile.kind === 'parrotfish' ? floor + .79 : profile.depth;
    return clamp(y + offset, floor + .27, -.29);
  }
  function featurePoint(s: FishSchool, salt: number) {
    let x = s.homeX + (hash(salt) - .5) * s.profile.roam * 2, z = s.homeZ + (hash(salt + 17) - .5) * s.profile.roam * 2;
    // Some existing schools make long, staggered crossings between reef
    // clearings. These lanes belong to the map, never follow the player.
    const crossing = ['koi', 'tang', 'anthias', 'perch', 'teal'].includes(s.profile.kind) && hash(s.seed + 73) < .45 && s.visit % 3 === 1;
    if (crossing) {
      const horizontal = hash(s.seed + 5) < .5;
      x = s.homeX * (horizontal ? -.75 : .72) + (hash(salt) - .5) * 6;
      z = s.homeZ * (horizontal ? .72 : -.75) + (hash(salt + 17) - .5) * 6;
    }
    if (!crossing && (s.profile.habitat === 'reef' || s.profile.habitat === 'plant')) {
      let best = -1, score = Infinity;
      for (let i = 0; i < staticCount; i++) {
        const o = obstacles[i];
        if (s.profile.habitat === 'plant' ? o.kind !== 'plant' : o.kind === 'plant') continue;
        const d = Math.hypot(o.x - x, o.z - z);
        if (d < score && Math.hypot(o.x - s.homeX, o.z - s.homeZ) < s.profile.roam + 3) { score = d; best = i; }
      }
      if (best >= 0) { const o = obstacles[best], a = hash(salt + 31) * TAU; x = o.x + Math.cos(a) * (o.radius + 1.4); z = o.z + Math.sin(a) * (o.radius + 1.4); }
    }
    return { x: clamp(x, -EDGE + 2, EDGE - 2), z: clamp(z, -EDGE + 2, EDGE - 2) };
  }
  function chooseDestination(s: FishSchool) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const salt = s.seed + ++s.visit * 41 + attempt * 13, p = featurePoint(s, salt), y = depth(s.profile, p.x, p.z, s.seed);
      if (Math.hypot(p.x - s.x, p.z - s.z) < 1.5 || !clear(p.x, y, p.z, .8, .2)) continue;
      s.destinationX = p.x; s.destinationZ = p.z; break;
    }
    const travel = Math.hypot(s.destinationX - s.x, s.destinationZ - s.z) / (s.speed * .8);
    s.nextDestination = clock + Math.max((s.profile.kind === 'anthias' ? 6 : 11) + hash(s.seed + s.visit) * 8, Math.min(60, travel));
  }
  const definitions: { profile: FishProfile; mixed: boolean; salt: number }[] = [];
  for (const profile of AMBIENT_FISH) for (let i = 0; i < profile.groups; i++) definitions.push({ profile, mixed: false, salt: seed + definitions.length * 53 });
  for (let i = 0; i < 2; i++) definitions.push({ profile: AMBIENT_FISH[1], mixed: true, salt: seed + 3101 + i * 93 });
  definitions.sort((a, b) => hash(a.salt) - hash(b.salt));
  const cells = Array.from({ length: 64 }, (_, i) => ({ x: (i % 8 - 3.5) * 7, z: (Math.floor(i / 8) - 3.5) * 7, salt: seed + i * 71 }));
  cells.sort((a, b) => hash(a.salt) - hash(b.salt));
  // The central reef is an authored world landmark, with one warm/cool school
  // per clearing. It stays here when the player travels elsewhere on the map.
  const central = cells.map((c, i) => ({ ...c, i })).filter(c => c.i < definitions.length && Math.abs(c.x) < 4 && Math.abs(c.z) < 4).sort((a, b) => a.z - b.z || a.x - b.x);
  const used = new Set<number>();
  for (let n = 0; n < central.length; n++) {
    const i = central[n].i, kind = (['koi', 'anthias', 'perch', 'tang'] as const)[n];
    const j = definitions.findIndex((d, index) => !used.has(index) && !d.mixed && d.profile.kind === kind);
    if (j >= 0) [definitions[i], definitions[j]] = [definitions[j], definitions[i]];
    used.add(i);
  }
  for (let g = 0; g < definitions.length; g++) {
    const d = definitions[g], c = cells[g], profile = d.profile;
    const s: FishSchool = { id: g, kind: d.mixed ? 'mixed' : profile.kind, profile, members: [], seed: d.salt,
      homeX: c.x + (hash(d.salt + 9) - .5) * 1.5, homeZ: c.z + (hash(d.salt + 3) - .5) * 1.5,
      x: c.x, z: c.z, vx: 0, vz: 0, destinationX: c.x, destinationZ: c.z, nextDestination: 0, visit: 0,
      speed: profile.speed * (.82 + hash(d.salt + 13) * .36), depth: (hash(d.salt + 19) - .5) * .28, formation: d.mixed ? 0 : 1 };
    schools.push(s); chooseDestination(s);
    const count = d.mixed ? 5 + Math.floor(hash(d.salt + 71) * 4) : profile.min + Math.floor(hash(d.salt + 71) * (profile.max - profile.min + 1));
    for (let k = 0; k < count; k++) {
      const p = d.mixed ? AMBIENT_FISH[[0, 1, 2, 7][k % 4]] : profile, salt = d.salt + k * 127 + 43;
      const size = p.size * (.84 + hash(salt + 11) * .32), radius = size * .85, halfHeight = size * .28;
      let x = s.homeX, z = s.homeZ, y = depth(p, x, z, salt);
      for (let attempt = 0; attempt < 180; attempt++) {
        const a = hash(salt + attempt * 11) * TAU, r = .5 + hash(salt + attempt * 31) * (attempt < 80 ? 3 : 6);
        x = clamp(s.homeX + Math.cos(a) * r, -EDGE, EDGE); z = clamp(s.homeZ + Math.sin(a) * r, -EDGE, EDGE); y = clamp(depth(p, x, z, salt) + s.depth, environment.floor(x, z) + halfHeight + .10, -.14 - halfHeight);
        if (Math.hypot(x, z) < 2.6 || !clear(x, y, z, radius, halfHeight)) continue;
        if (fish.some(f => Math.abs(f.y - y) < f.halfHeight + halfHeight && Math.hypot(f.x - x, f.z - z) < f.radius + radius + .06)) continue;
        break;
      }
      const heading = Math.atan2(-(s.destinationZ - z), s.destinationX - x) + (hash(salt) - .5) * .3;
      let shelter = -1, nearest = 8;
      for (let i = 0; i < staticCount; i++) { const o = obstacles[i], dist = Math.hypot(x - o.x, z - o.z); if (o.kind === 'rock' && dist < nearest) { nearest = dist; shelter = i; } }
      const id = fish.length; s.members.push(id);
      fish.push({ active: true, id, kind: p.kind, school: g, profile: p, size, radius, halfHeight, seed: salt,
        x, y, z, px: x, py: y, pz: z, vx: Math.cos(heading) * s.speed, vy: 0, vz: -Math.sin(heading) * s.speed,
        heading, previousHeading: heading, pitch: 0, previousPitch: 0, bank: 0, previousBank: 0, phase: hash(salt) * TAU, previousPhase: hash(salt) * TAU, energy: .6,
        excursion: 0, shelter, fear: 0, path: [], waypoint: 0, pathGoalX: x, pathGoalZ: z, nextPlan: 0,
        anchorX: x, anchorZ: z, progressTime: 0, blocked: 0, avoidSide: hash(salt + 91) < .5 ? -1 : 1, recoveries: 0, escapeY: NaN, planningGrace: 0 });
    }
  }
  const next = new Int32Array(fish.length);
  function indexFish() {
    heads.fill(-1);
    for (let i = 0; i < fish.length; i++) { const f = fish[i]; if (!f.active) continue; const key = cell(f.z) * CELLS + cell(f.x); next[i] = heads[key]; heads[key] = i; }
  }
  function outsideBoat(f: AmbientFish, boat: SchoolBoat, x = f.x, y = f.y, z = f.z) {
    if (y + f.halfHeight < -boat.depth - .08) return true;
    const dx = x - boat.x, dz = z - boat.z, c = Math.cos(boat.heading), s = Math.sin(boat.heading);
    const lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c);
    return Math.hypot(Math.max(0, lx - boat.length * .5), Math.max(0, lz - boat.beam * .5)) >= f.radius + .1199;
  }
  function verticalClear(f: AmbientFish, y: number) {
    if (y < environment.floor(f.x, f.z) + f.halfHeight + .09 || y > -.14 - f.halfHeight) return false;
    for (let i = 1; i <= 10; i++) if (!clear(f.x, f.y + (y - f.y) * i / 10, f.z, f.radius, f.halfHeight)) return false;
    return true;
  }
  function passingDepth(f: AmbientFish, bottom: number, top: number, boat: SchoolBoat, sweep = true) {
    const above = top + f.halfHeight + .10, below = bottom - f.halfHeight - .10;
    const choices = Math.abs(above - f.y) < Math.abs(below - f.y) ? [above, below] : [below, above];
    for (const y of choices) {
      if (y < environment.floor(f.x, f.z) + f.halfHeight + .09 || y > -.14 - f.halfHeight) continue;
      if (clear(f.x, y, f.z, f.radius, f.halfHeight) && outsideBoat(f, boat, f.x, y, f.z) && (!sweep || verticalClear(f, y))) return y;
    }
    return undefined;
  }
  function boatPassingDepth(f: AmbientFish, boat: SchoolBoat, preferred: number) {
    if (f.y + f.halfHeight < -boat.depth - .08 && preferred + f.halfHeight < -boat.depth - .12) return undefined;
    const c = Math.cos(boat.heading), s = Math.sin(boat.heading);
    // Look ahead along relative travel, so a fish descends before the bow arrives.
    const dx = f.x - boat.x + (f.vx - boat.vx) * 2.5, dz = f.z - boat.z + (f.vz - boat.vz) * 2.5;
    const x = Math.abs(dx * c - dz * s), z = Math.abs(dx * s + dz * c);
    const nowX = Math.abs((f.x - boat.x) * c - (f.z - boat.z) * s), nowZ = Math.abs((f.x - boat.x) * s + (f.z - boat.z) * c);
    const distance = Math.min(Math.hypot(Math.max(0, x - boat.length * .5), Math.max(0, z - boat.beam * .5)), Math.hypot(Math.max(0, nowX - boat.length * .5), Math.max(0, nowZ - boat.beam * .5)));
    if (distance > f.radius + 2.4) return undefined;
    const y = Math.min(preferred, belowKeel(boat.depth, f.halfHeight));
    return verticalClear(f, y) ? y : undefined;
  }
  function resolveTerrain(f: AmbientFish, boat: SchoolBoat) {
    f.x = clamp(f.x, -EDGE, EDGE); f.z = clamp(f.z, -EDGE, EDGE);
    f.y = clamp(f.y, environment.floor(f.x, f.z) + f.halfHeight + .07, -.14 - f.halfHeight);
    // A newly arriving visitor is an underwater volume, not a wall extending
    // to the surface. Resolve rare initial overlaps vertically where possible.
    for (const o of visitors) {
      if (!sharesWaterLayer(f.y, f.halfHeight, o.bottom, o.top) || obstacleContact(o, f.x, f.z).distance >= o.radius + f.radius + .025) continue;
      const y = passingDepth(f, o.bottom, o.top, boat, false);
      if (y !== undefined) { f.y = y; f.escapeY = y; }
    }
    if (clear(f.x, f.y, f.z, f.radius, f.halfHeight)) return;
    // Sweep from the previous valid position and slide along the obstacle. Hard
    // radial projection can jump between overlapping clumps of vegetation.
    if (clear(f.px, f.py, f.pz, f.radius, f.halfHeight) && outsideBoat(f, boat, f.px, f.py, f.pz)) {
      const slideY = clear(f.px, f.y, f.pz, f.radius, f.halfHeight) ? f.y : f.py;
      let dx = f.x - f.px, dz = f.z - f.pz;
      for (const i of nearbyObstacles(f.x, f.z)) {
        const o = obstacles[i];
        if (f.y + f.halfHeight <= o.bottom || f.y - f.halfHeight >= o.top) continue;
        const previous = obstacleContact(o, f.px, f.pz), ox = previous.dx, oz = previous.dz, d = previous.distance || 1;
        if (obstacleContact(o, f.x, f.z).distance > o.radius + f.radius + .04) continue;
        const inward = Math.min(0, dx * ox / d + dz * oz / d);
        dx -= inward * ox / d; dz -= inward * oz / d;
      }
      if (clear(f.px + dx, slideY, f.pz + dz, f.radius, f.halfHeight)) { f.x = f.px + dx; f.y = slideY; f.z = f.pz + dz; }
      else { f.x = f.px; f.y = slideY; f.z = f.pz; }
      return;
    }
    for (let iteration = 0; iteration < 8; iteration++) {
      let hit = false;
      for (const i of nearbyObstacles(f.x, f.z)) {
        const o = obstacles[i]; if (f.y + f.halfHeight <= o.bottom || f.y - f.halfHeight >= o.top) continue;
        const hitPoint = obstacleContact(o, f.x, f.z), dx = hitPoint.dx, dz = hitPoint.dz, distance = hitPoint.distance, cx = hitPoint.x, cz = hitPoint.z, radius = o.radius + f.radius + .03;
        if (distance >= radius) continue;
        const a = distance < 1e-6 ? hash(f.seed) * TAU : Math.atan2(dz, dx);
        f.x = cx + Math.cos(a) * radius; f.z = cz + Math.sin(a) * radius; hit = true;
      }
      if (!hit) break;
    }
    // Used only for a freshly loaded/changed hull or exceptionally tight terrain.
    if (!clear(f.x, f.y, f.z, f.radius, f.halfHeight)) {
      const x = f.x, z = f.z;
      for (let ring = 1; ring <= 12; ring++) for (let k = 0; k < 16; k++) {
        const angle = k / 16 * TAU, px = x + Math.cos(angle) * ring * .12, pz = z + Math.sin(angle) * ring * .12;
        if (clear(px, f.y, pz, f.radius, f.halfHeight)) { f.x = px; f.z = pz; return; }
      }
    }
  }
  function resolveBoat(f: AmbientFish, boat: SchoolBoat) {
    if (f.y + f.halfHeight < -boat.depth - .08) return;
    const c = Math.cos(boat.heading), s = Math.sin(boat.heading), dx = f.x - boat.x, dz = f.z - boat.z;
    let x = dx * c - dz * s, z = dx * s + dz * c;
    const a = boat.length * .5, b = boat.beam * .5, qx = clamp(x, -a, a), qz = clamp(z, -b, b), ex = x - qx, ez = z - qz, dist = Math.hypot(ex, ez), radius = f.radius + .12;
    if (dist >= radius) return;
    // Never shove a fish sideways when there is open water beneath the keel.
    // Normal passes dive in advance; this also handles a newly loaded hull.
    const under = belowKeel(boat.depth, f.halfHeight);
    if (verticalClear(f, under)) { f.y = under; f.vy = Math.min(0, f.vy); return; }
    if (dist > 1e-6) { x = qx + ex / dist * radius; z = qz + ez / dist * radius; }
    else if (a - Math.abs(x) < b - Math.abs(z)) x = (x < 0 ? -1 : 1) * (a + radius);
    else z = (z < 0 ? -1 : 1) * (b + radius);
    f.x = boat.x + x * c + z * s; f.z = boat.z - x * s + z * c;
  }
  function step(dt: number, boat: SchoolBoat) {
    clock += dt;
    for (const pulse of pulses) pulse.age += dt;
    for (const s of schools) {
      let x = 0, z = 0, vx = 0, vz = 0, n = 0;
      for (const id of s.members) {
        const f = fish[id]; if (!f.active || f.intent) continue;
        x += f.x; z += f.z; vx += f.vx; vz += f.vz; n++;
      }
      // Investigators temporarily leave their school; they must not drag its
      // centroid toward the hook. Empty schools keep their last destination.
      if (!n) continue;
      s.x = x / n; s.z = z / n; s.vx = vx / n; s.vz = vz / n;
      if (s.kind === 'mixed') { const age = (clock + hash(s.seed) * 100) % 110; s.formation = smooth((age - 37) / 5) * (1 - smooth((age - 61) / 7)); }
      if (clock > s.nextDestination || Math.hypot(s.x - s.destinationX, s.z - s.destinationZ) < (s.kind === 'puffer' ? .8 : 1.8)) chooseDestination(s);
    }
    indexFish();
    let plansRemaining = 3;
    for (const f of fish) {
      if (!f.active) continue;
      f.px = f.x; f.py = f.y; f.pz = f.z; f.previousHeading = f.heading; f.previousPitch = f.pitch; f.previousBank = f.bank; f.previousPhase = f.phase;
      const s = schools[f.school], p = f.profile;
      const naturalY = depth(p, f.x, f.z, f.seed) + s.depth + Math.sin(clock * .55 + f.seed) * .045;
      let passageY = boatPassingDepth(f, boat, f.intent?.y ?? (Number.isFinite(f.escapeY) ? f.escapeY : naturalY));
      const age = (clock + hash(f.seed + 71) * 80) % (47 + hash(f.seed) * 29), leave = 12 + hash(f.seed + 13) * 17;
      f.excursion = smooth((age - leave) / 2) * (1 - smooth((age - leave - 5) / 2));
      if (p.kind === 'koi') f.excursion *= .4;
      const separate = s.kind === 'mixed' ? 1 - s.formation : f.excursion;
      let gx = s.destinationX, gz = s.destinationZ;
      // A school explores an area, not one shared point. Packing every member
      // into the same metre makes cohesion and separation settle into a jam.
      const member = s.members.indexOf(f.id);
      const formationAngle = Math.hypot(s.vx, s.vz) > .08 ? Math.atan2(s.vz, s.vx) : Math.atan2(s.destinationZ - s.z, s.destinationX - s.x);
      const lateral = (member - (s.members.length - 1) * .5) * .95;
      const trail = Math.abs(lateral) * .3 + (hash(f.seed + 71) - .5) * .3;
      gx += -Math.cos(formationAngle) * trail - Math.sin(formationAngle) * lateral;
      gz += -Math.sin(formationAngle) * trail + Math.cos(formationAngle) * lateral;
      const wander = .55 * (1 - p.cohesion * .65);
      gx += Math.sin(clock * .37 + f.seed) * wander;
      gz += Math.cos(clock * .29 + f.seed * 1.7) * wander;
      if (separate > .01) {
        let ex = s.homeX + Math.cos(f.seed + clock / 17) * 3.6, ez = s.homeZ + Math.sin(f.seed + clock / 17) * 3.6;
        if (f.shelter >= 0 && p.kind !== 'anthias' && p.kind !== 'koi') {
          const o = obstacles[f.shelter], a = Math.atan2(o.z - s.z, o.x - s.x);
          ex = o.x + Math.cos(a) * (o.radius + f.radius + .25); ez = o.z + Math.sin(a) * (o.radius + f.radius + .25);
        }
        gx += (ex - gx) * separate; gz += (ez - gz) * separate;
      }
      if (f.intent) { gx = f.intent.x; gz = f.intent.z; }
      const intentionalHover = p.kind === 'puffer' && (clock + hash(f.seed) * 23) % 24 > 10 && (clock + hash(f.seed) * 23) % 24 < 14;
      if (f.blocked > .5 && clock >= f.nextPlan) {
        // Two fish can otherwise hold one another against a reef wall. Give
        // one of the pair right of way and let the other smoothly change depth.
        const neighbour = fish.find(q => q.active && q.id < f.id && Math.abs(q.y - f.y) < q.halfHeight + f.halfHeight + .08 && Math.hypot(q.x - f.x, q.z - f.z) < q.radius + f.radius + .3);
        if (neighbour) for (const sign of [-1, 1]) {
          const y = neighbour.y + sign * (neighbour.halfHeight + f.halfHeight + .13);
          if (y < environment.floor(f.x, f.z) + f.halfHeight + .09 || y > -.14 - f.halfHeight) continue;
          let pass = true;
          for (let i = 1; i <= 12; i++) {
            const py = f.y + (y - f.y) * i / 12;
            if (!clear(f.x, py, f.z, f.radius, f.halfHeight) || !outsideBoat(f, boat, f.x, py, f.z)) { pass = false; break; }
          }
          if (pass) { f.escapeY = y; break; }
        }
      }
      const navigationY = passageY ?? (f.intent?.y ?? (Number.isFinite(f.escapeY) ? f.escapeY : f.y));
      const corridorClear = (x: number, z: number) => {
        return navigationY - f.halfHeight >= environment.floor(x, z) + .0699 && clear(x, navigationY, z, f.radius, f.halfHeight, false) && outsideBoat(f, boat, x, navigationY, z);
      };
      if (!f.intent && !corridorClear(gx, gz)) {
        // Formation offsets can put a member's goal inside a plant even when
        // the school's destination is clear. Pick a stable, nearby open slot.
        for (let attempt = 0; attempt < 20; attempt++) {
          const angle = f.seed + attempt * 2.399963, radius = .4 + Math.floor(attempt / 5) * .45;
          const x = s.destinationX + Math.cos(angle) * radius, z = s.destinationZ + Math.sin(angle) * radius;
          if (corridorClear(x, z)) { gx = x; gz = z; break; }
        }
      }
      if (clock >= f.nextPlan && plansRemaining > 0 && !intentionalHover) {
        f.nextPlan = clock + 2.4 + hash(f.seed) * 1.4;
        const changedGoal = Math.hypot(gx - f.pathGoalX, gz - f.pathGoalZ) > 1.3;
        if (changedGoal || f.blocked > .5 || f.waypoint >= f.path.length) {
          if (!swimCorridor(f, { x: gx, z: gz }, corridorClear) || f.blocked > .5) {
            plansRemaining--;
            let route = swimRoute(f, { x: gx, z: gz }, corridorClear);
            if (!route.length) route = swimRoute(f, { x: gx, z: gz }, corridorClear, .4);
            if (!route.length && f.blocked > .5) route = swimRoute(f, { x: gx, z: gz }, corridorClear, .2);
            if (f.blocked > .5 && route.length < 3) {
              // A preferred destination may lie across an inaccessible reef.
              // Back out into reachable water instead of pushing at it forever.
              const exit = swimExit(f, { x: gx, z: gz }, corridorClear);
              if (exit.length) { route = exit; f.nextPlan = clock + 4; }
            }
            if (route.length < 3 && f.blocked > .5) {
              // A shallow/deep layer can make a reef pocket inaccessible. Choose
              // a reachable water layer and move into it continuously.
              for (const offset of [.25, .5, .75, -.25, -.5]) {
                const y = clamp(f.y + offset, environment.floor(f.x, f.z) + f.halfHeight + .09, -.14 - f.halfHeight);
                let verticalClear = true;
                for (let t = 0; t <= 1; t += .2) if (!clear(f.x, f.y + (y - f.y) * t, f.z, f.radius, f.halfHeight, false)) { verticalClear = false; break; }
                if (!verticalClear) continue;
                const water = (x: number, z: number) => {
                  return y - f.halfHeight >= environment.floor(x, z) + .0699 && clear(x, y, z, f.radius, f.halfHeight, false) && outsideBoat(f, boat, x, y, z);
                };
                const candidate = swimRoute(f, { x: gx, z: gz }, water, .4);
                const exit = candidate.length ? candidate : swimExit(f, { x: gx, z: gz }, water);
                if (exit.length) { route = exit; f.escapeY = y; f.nextPlan = clock + 4; break; }
              }
            }
            f.path = route; f.waypoint = 0; f.pathGoalX = gx; f.pathGoalZ = gz;
            if (route.length) {
              if (!Number.isFinite(f.escapeY)) f.escapeY = navigationY;
              // Wide-turning species need time to turn away from a wall. A
              // watchdog that resets their route mid-turn creates a vibration.
              f.planningGrace = clock + Math.min(7, Math.PI / (p.turn * 2) + 1);
              f.nextPlan = Math.max(f.nextPlan, f.planningGrace);
            }
            if (f.blocked > .5) { f.recoveries++; f.blocked = 0; }
          } else { f.path = []; f.waypoint = 0; f.escapeY = NaN; }
        }
      }
      while (f.waypoint < f.path.length && Math.hypot(f.path[f.waypoint].x - f.x, f.path[f.waypoint].z - f.z) < .16) f.waypoint++;
      if (f.waypoint < f.path.length) {
        // Smooth corners by looking ahead only through verified clear water.
        for (let i = Math.min(f.path.length - 1, f.waypoint + 3); i > f.waypoint; i--) if (swimCorridor(f, f.path[i], corridorClear)) { f.waypoint = i; break; }
        gx = f.path[f.waypoint].x; gz = f.path[f.waypoint].z;
      }
      const navigating = f.waypoint < f.path.length;
      // Close-but-clear plants must not repel a bait approach out of a verified
      // corridor. Hard terrain/body constraints remain active throughout.
      const directIntent = !!f.intent?.cruise && swimCorridor(f, { x: gx, z: gz }, corridorClear);
      let dx = gx - f.x, dz = gz - f.z, d = Math.hypot(dx, dz) || 1;
      let speed = (s.kind === 'mixed' ? p.speed * (1 - s.formation) + .57 * s.formation : s.speed) * (.88 + hash(f.seed + 17) * .24);
      speed = (f.intent?.cruise ?? speed) * (f.intent?.curiosity ?? 1);
      if (p.kind === 'anthias') speed *= .9 + .22 * Math.sin(clock * .7 + s.seed);
      if (p.kind === 'puffer') { const h = (clock + hash(f.seed) * 23) % 24; speed *= 1 - .94 * smooth((h - 8) / 2) * (1 - smooth((h - 12) / 3)); }
      speed *= clamp(d / 1.8, navigating ? .65 : .12, 1);
      if (navigating && !f.intent && passageY === undefined && Number.isFinite(f.escapeY) && Math.abs(f.y - f.escapeY) > .1) speed *= .55;
      let wantX = dx / d * speed, wantZ = dz / d * speed, sepX = 0, sepZ = 0, alignX = 0, alignZ = 0, centerX = 0, centerZ = 0, friends = 0;
      const ix = cell(f.x), iz = cell(f.z);
      for (let z = Math.max(0, iz - 1); z <= Math.min(CELLS - 1, iz + 1); z++) for (let x = Math.max(0, ix - 1); x <= Math.min(CELLS - 1, ix + 1); x++) {
        for (let j = heads[z * CELLS + x]; j >= 0; j = next[j]) {
          const q = fish[j]; if (q === f || Math.abs(q.y - f.y) > .65) continue;
          const rx = f.x - q.x, rz = f.z - q.z, distance = Math.hypot(rx, rz);
          const layer = Math.abs(q.y - f.y) / (f.halfHeight + q.halfHeight + .08);
          const space = (f.radius + q.radius + .45) * Math.sqrt(Math.max(0, 1 - layer * layer));
          if (distance < space && distance > .001 && sharesWaterLayer(f.y, f.halfHeight, q.y - q.halfHeight, q.y + q.halfHeight, .04)) { const weight = (space - distance) / space * 1.7; sepX += rx / distance * weight; sepZ += rz / distance * weight; }
          if (q.school === f.school && distance < 4) { friends++; alignX += q.vx; alignZ += q.vz; centerX += q.x; centerZ += q.z; }
        }
      }
      const cohesion = p.cohesion * (.78 + hash(s.seed + 3) * .44) * (1 - separate) * s.formation * (navigating || f.intent ? 0 : 1);
      wantX += clamp(s.x - f.x, -3, 3) * cohesion * .06;
      wantZ += clamp(s.z - f.z, -3, 3) * cohesion * .06;
      if (friends) {
        wantX += (alignX / friends - f.vx) * cohesion * .7 + (centerX / friends - f.x) * cohesion * .12;
        wantZ += (alignZ / friends - f.vz) * cohesion * .7 + (centerZ / friends - f.z) * cohesion * .12;
      }
      if (navigating || f.intent) {
        // In a narrow exit, the route has priority over the school's preferred
        // spacing. Otherwise opposing social forces recreate the same jam.
        const forward = (sepX * dx + sepZ * dz) / d;
        sepX -= dx / d * forward; sepZ -= dz / d * forward;
        const weight = Math.min(1, speed * .3 / (Math.hypot(sepX, sepZ) || 1));
        wantX += sepX * weight; wantZ += sepZ * weight;
      } else { wantX += sepX; wantZ += sepZ; }
      let emergency = false;
      for (const i of nearbyObstacles(f.x + f.vx * .9, f.z + f.vz * .9)) {
        // The verified route already clears static geometry. Summing hundreds
        // of blade repulsions here would cancel the route's forward steering.
        if ((navigating || directIntent) && i < staticCount) continue;
        const o = obstacles[i]; if (!sharesWaterLayer(f.y, f.halfHeight, o.bottom, o.top)) continue;
        const point = obstacleContact(o, f.x + f.vx * .9 - (o.vx ?? 0) * .7, f.z + f.vz * .9 - (o.vz ?? 0) * .7);
        const rx = point.dx, rz = point.dz, distance = point.distance, space = o.radius + f.radius + .75;
        if (distance >= space) continue;
        if (i >= staticCount) {
          const y = passingDepth(f, o.bottom, o.top, boat);
          if (y !== undefined) { passageY = y; continue; }
        }
        const weight = (space - distance) / space * 2.5, den = distance || 1;
        const nx = rx / den, nz = rz / den;
        // A small tangential component lets fish swim around a clump instead of
        // stalling where a rock's repulsion cancels a moving hull's repulsion.
        const side = f.avoidSide;
        wantX += (nx - nz * side * .55) * weight; wantZ += (nz + nx * side * .55) * weight; emergency = true;
      }
      const boatSpeed = Math.hypot(boat.vx, boat.vz);
      // A horizontal detour is needed only if the seabed/reef leaves no room
      // beneath a solid hull. Fish in another depth layer ignore the boat.
      if (passageY === undefined && f.y + f.halfHeight > -boat.depth - .08) {
        const c = Math.cos(boat.heading), sn = Math.sin(boat.heading);
        const rx = f.x - boat.x - boat.vx * 2, rz = f.z - boat.z - boat.vz * 2;
        const x = rx * c - rz * sn, z = rx * sn + rz * c;
        let nx = x - clamp(x, -boat.length * .5, boat.length * .5), nz = z - clamp(z, -boat.beam * .5, boat.beam * .5);
        let distance = Math.hypot(nx, nz);
        if (distance < .001) { nx = 0; nz = z < 0 ? -1 : 1; distance = 1; }
        const space = f.radius + 1.5;
        if (distance < space && !verticalClear(f, belowKeel(boat.depth, f.halfHeight))) {
          const force = (1 - distance / space) ** 2 * 2.6;
          wantX += (nx * c + nz * sn) / distance * force; wantZ += (-nx * sn + nz * c) / distance * force; emergency = true;
        }
      }
      f.fear *= Math.exp(-dt * 1.5);
      for (const pulse of pulses) {
        if (pulse.age > 3) continue;
        const rx = f.x - pulse.x, rz = f.z - pulse.z, distance = Math.hypot(rx, rz), power = Math.max(0, 1 - distance / 4.2) * Math.exp(-pulse.age * 1.3) * pulse.strength;
        wantX += rx / (distance || 1) * power; wantZ += rz / (distance || 1) * power; f.fear = Math.max(f.fear, power);
      }
      wantX += clamp(-EDGE + 2 - f.x, 0, 3) - clamp(f.x - EDGE + 2, 0, 3);
      wantZ += clamp(-EDGE + 2 - f.z, 0, 3) - clamp(f.z - EDGE + 2, 0, 3);
      const targetHeading = Math.atan2(-wantZ, wantX), turnRate = (f.intent?.cruise ? Math.max(.75, p.turn) : p.turn) * (emergency || navigating || f.intent ? 4 : 1);
      const turn = clamp(angleDifference(targetHeading, f.heading), -turnRate, turnRate);
      f.heading += turn * dt;
      const velocity = Math.hypot(f.vx, f.vz), targetSpeed = Math.min((f.intent?.cruise ?? p.speed) * (1.35 + f.fear * .4) + (emergency ? boatSpeed * .6 : 0), Math.hypot(wantX, wantZ));
      const nextSpeed = velocity + clamp(targetSpeed - velocity, -dt * .65, dt * (p.kind === 'anthias' ? 1.1 : .55));
      if (navigating || f.intent) {
        // A wall can remove forward velocity while the body is still turning.
        // Accelerate into the clear corridor independently of visual yaw, at a
        // reduced pace during the turn; do not drive back into the same wall.
        const alignment = Math.max(.25, Math.cos(angleDifference(targetHeading, f.heading)));
        const desiredX = Math.cos(targetHeading) * nextSpeed * alignment, desiredZ = -Math.sin(targetHeading) * nextSpeed * alignment;
        const deltaX = desiredX - f.vx, deltaZ = desiredZ - f.vz, change = Math.hypot(deltaX, deltaZ);
        const blend = Math.min(1, dt * .8 / (change || 1));
        f.vx += deltaX * blend; f.vz += deltaZ * blend;
      } else { f.vx = Math.cos(f.heading) * nextSpeed; f.vz = -Math.sin(f.heading) * nextSpeed; }
      let wantY = naturalY;
      if (Number.isFinite(f.escapeY)) wantY = f.escapeY;
      if (!Number.isFinite(f.escapeY) && separate > .5 && f.shelter >= 0 && p.kind !== 'anthias') wantY = Math.max(environment.floor(f.x, f.z) + f.halfHeight + .10, wantY - .15 * separate);
      if (f.intent) wantY = f.intent.y;
      if (passageY !== undefined) wantY = passageY;
      f.vy += clamp(clamp((wantY - f.y) * 1.5, passageY === undefined ? -.24 : -.65, passageY === undefined ? (f.intent?.cruise ? .4 : .24) : .5) - f.vy, -dt * 1.2, dt * .8);
      f.x += f.vx * dt; f.z += f.vz * dt; f.y += f.vy * dt;
      f.bank += (clamp(-turn * .16, -.19, .19) - f.bank) * (1 - Math.exp(-dt * 3));
      resolveTerrain(f, boat); resolveBoat(f, boat);
    }
    // Short constraint passes handle close encounters without letting fish
    // overlap or get pushed into the terrain by another fish.
    for (let iteration = 0; iteration < 3; iteration++) {
      indexFish();
      for (const f of fish) {
      if (!f.active) continue;
        const ix = cell(f.x), iz = cell(f.z);
        for (let z = Math.max(0, iz - 1); z <= Math.min(CELLS - 1, iz + 1); z++) for (let x = Math.max(0, ix - 1); x <= Math.min(CELLS - 1, ix + 1); x++) {
          for (let j = heads[z * CELLS + x]; j >= 0; j = next[j]) {
            const q = fish[j]; if (!q.active || j <= f.id || Math.abs(f.y - q.y) >= f.halfHeight + q.halfHeight) continue;
            const dx = q.x - f.x, dz = q.z - f.z, distance = Math.hypot(dx, dz);
            // Continuous 3D body clearance: crossing the edge of another depth
            // layer must not suddenly demand a whole body's horizontal width.
            const layer = Math.abs(q.y - f.y) / (f.halfHeight + q.halfHeight);
            const radius = (f.radius + q.radius) * Math.sqrt(Math.max(0, 1 - layer * layer));
            if (distance >= radius) continue;
            const a = distance < 1e-6 ? hash(f.seed + q.seed) * TAU : Math.atan2(dz, dx), push = (radius - distance + .003) * .5;
            f.x -= Math.cos(a) * push; f.z -= Math.sin(a) * push; q.x += Math.cos(a) * push; q.z += Math.sin(a) * push;
          }
        }
        resolveTerrain(f, boat); resolveBoat(f, boat);
      }
    }
    // A moving hull may briefly pin a fish against a plant. Solve both surfaces
    // together instead of repeatedly restoring a position the hull now occupies.
    for (const f of fish) if (f.active) for (let i = 0; i < 10 && (!clear(f.x, f.y, f.z, f.radius, f.halfHeight) || !outsideBoat(f, boat)); i++) {
      resolveTerrain(f, boat); resolveBoat(f, boat);
    }
    for (const f of fish) {
      if (!f.active) continue;
      if (clear(f.x, f.y, f.z, f.radius, f.halfHeight) && outsideBoat(f, boat)) continue;
      let found = false;
      for (let ring = 1; ring <= 60 && !found; ring++) for (let k = 0; k < 24; k++) {
        const a = k / 24 * TAU, x = f.px + Math.cos(a) * ring * .025, z = f.pz + Math.sin(a) * ring * .025;
        if (clear(x, f.y, z, f.radius, f.halfHeight) && outsideBoat(f, boat, x, f.y, z)) { f.x = x; f.z = z; found = true; break; }
      }
      if (!found) {
        const originX = f.x, originZ = f.z;
        // A newly appearing large visitor can initially overlap a whole terrain
        // cluster. The extended search is a spawn/time-jump recovery only.
        for (let ring = 1; ring <= 200 && !found; ring++) for (let k = 0; k < 24; k++) {
          const a = k / 24 * TAU, x = originX + Math.cos(a) * ring * .025, z = originZ + Math.sin(a) * ring * .025;
          if (clear(x, f.y, z, f.radius, f.halfHeight) && outsideBoat(f, boat, x, f.y, z)) { f.x = x; f.z = z; found = true; break; }
        }
      }
    }
    for (const f of fish) {
      if (!f.active) continue;
      // Collision constraints can cancel the proposed step. Feed the motion
      // actually achieved back into steering and animation, never phantom speed.
      const vx = (f.x - f.px) / dt, vz = (f.z - f.pz) / dt;
      const speed = Math.min(Math.hypot(vx, vz), f.profile.speed * 2);
      const velocityScale = Math.min(1, (f.intent?.cruise ?? f.profile.speed) * 1.5 / (Math.hypot(vx, vz) || 1));
      f.vx = vx * velocityScale; f.vz = vz * velocityScale; f.vy = (f.y - f.py) / dt;
      const pitchTarget = clamp(Math.atan2(f.vy, Math.hypot(f.vx, f.vz) + .12) * .35, -.22, .22);
      f.pitch += (pitchTarget - f.pitch) * (1 - Math.exp(-dt * 3));
      f.energy += (.18 + clamp(speed / f.profile.speed, 0, 1.4) * .65 - f.energy) * (1 - Math.exp(-dt * 4));
      f.phase += dt * f.profile.frequency * (.22 + clamp(speed / f.profile.speed, 0, 1.5) * .78);
      f.progressTime += dt;
      if (f.progressTime >= 2) {
        const hover = f.kind === 'puffer' && (clock + hash(f.seed) * 23) % 24 > 8 && (clock + hash(f.seed) * 23) % 24 < 16;
        if (!hover && clock > f.planningGrace && Math.hypot(f.x - f.anchorX, f.z - f.anchorZ) < f.profile.speed * .45) {
          f.blocked += f.progressTime;
          f.nextPlan = 0;
          f.path = []; f.waypoint = 0;
        } else f.blocked = 0;
        f.anchorX = f.x; f.anchorZ = f.z; f.progressTime = 0;
      }
    }
  }
  return {
    fish, schools, clear,
    disturb(x: number, z: number, strength = .65) { Object.assign(pulses[pulseIndex++ % pulses.length], { x, z, strength, age: 0 }); },
    update(time: number, boat: SchoolBoat, actors?: readonly ReefObstacle[]) {
      const dt = lastTime === undefined ? 1 / 30 : clamp(time - lastTime, 0, .1); lastTime = time;
      accumulator += dt;
      while (accumulator >= 1 / 30 - 1e-9) {
        for (let i = 0; i < visitors.length; i++) {
          const actor = actors?.[i];
          if (actor) Object.assign(visitors[i], actor);
          else { visitors[i].x = visitors[i].z = 1000; visitors[i].top = -100; visitors[i].bottom = -101; }
        }
        step(1 / 30, boat); accumulator -= 1 / 30;
      }
      return clamp(accumulator * 30, 0, 1);
    },
    // Render between the two latest 30 Hz poses using the fixed game clock,
    // including its sub-tick remainder; never advance physics from rendering.
    renderAlpha(time: number) { return clamp((accumulator + Math.max(0, time - (lastTime ?? time))) * 30, 0, 1); },
    get clock() { return clock; },
  };
}
