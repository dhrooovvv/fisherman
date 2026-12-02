import { SPECIES, isGolden, rand, type FishingState, type EncounterObservation } from './fishing.ts';
import { swimCorridor, swimRoute } from '../visual/reef-navigation.ts';
import type { AmbientFish, ReefEnvironment } from '../visual/schooling.ts';

/** Owns reservations on existing world fish, never creates a fish at the bait. */
export function createEncounters(fish: AmbientFish[], reef: ReefEnvironment) {
  const progress = new Map<number, { best: number; clock: number }>();
  const routes = new Map<number, { until: number; travel: number; y: number; reachable: boolean }>();
  let nearby = reef.obstacles;
  function reachable(f: AmbientFish, s: FishingState) {
    const surface = -.14 - f.halfHeight;
    const bottom = Math.max(reef.floor(f.x, f.z), reef.floor(s.target.x, s.target.z)) + f.halfHeight + .12;
    const clampLayer = (y: number) => Math.max(bottom, Math.min(surface, y));
    const preferred = clampLayer(f.y);
    // A seabed species can rise over vegetation to meet the same bait. Check
    // the whole vertical sweep before choosing a layer; never move it instantly.
    const layers = [...new Set([preferred, preferred + .35, preferred + .7, surface, preferred - .35].map(clampLayer))];
    let best = { until: s.clock + 60, travel: Infinity, y: preferred, reachable: false };
    const valid: { y: number; water: (x: number, z: number, py?: number) => boolean }[] = [];
    for (const y of layers) {
      if (y > surface) continue;
      const water = (x: number, z: number, py = y) => py - f.halfHeight >= reef.floor(x, z) + .0699 && !nearby.some(o => py + f.halfHeight > o.bottom && py - f.halfHeight < o.top && Math.hypot(x - o.x, z - o.z) < o.radius + f.radius + .025);
      let pass = water(s.target.x, s.target.z);
      for (let i = 0; i <= 10 && pass; i++) pass = water(f.x, f.z, f.y + (y - f.y) * i / 10);
      if (!pass) continue;
      valid.push({ y, water });
      if (swimCorridor(f, s.target, water)) {
        const travel = Math.hypot(f.x - s.target.x, f.z - s.target.z) + Math.abs(f.y - y) * 1.5;
        if (travel < best.travel) best = { ...best, travel, y, reachable: true };
      }
    }
    // Direct corridors at another depth are preferable to a long seabed detour.
    // Bounded A* remains the fallback when solid rock blocks those corridors.
    if (!best.reachable) for (const { y, water } of valid) {
      const path = swimRoute(f, s.target, water);
      if (!path.length || Math.hypot(path.at(-1)!.x - s.target.x, path.at(-1)!.z - s.target.z) >= .8) continue;
      let travel = Math.abs(f.y - y) * 1.5, x = f.x, z = f.z;
      for (const p of path) { travel += Math.hypot(p.x - x, p.z - z); x = p.x; z = p.z; }
      if (travel < best.travel) best = { ...best, travel, y, reachable: true };
    }
    routes.set(f.id, best); return best;
  }
  function guideToBait(f: AmbientFish, intent: NonNullable<AmbientFish['intent']>) {
    if (!f.intent?.cruise || Math.abs(f.intent.y - intent.y) > .12 || Math.hypot(f.intent.x - intent.x, f.intent.z - intent.z) > .25) {
      // A school route can carry a multi-second planning grace period. A bait
      // intent (including the move from inspecting to striking) must cancel
      // that old route immediately, not follow it until its
      // timer expires. Position, velocity and visible pose remain continuous.
      f.path = []; f.waypoint = 0; f.nextPlan = 0; f.escapeY = NaN;
      f.blocked = 0; f.planningGrace = 0; f.progressTime = 0;
      f.anchorX = f.x; f.anchorZ = f.z;
    }
    f.intent = intent;
  }
  const visits = new Map<number, number>(), cooldown = new Map<number, number>(), replacements = new Map<number, number>();
  let cast = -1, locked: number | null = null, lastPhase = '', lastClock = -1;
  function release(id: number, s: FishingState, retreat = false) {
    const f = fish[id]; if (!f) return;
    if (locked === id) locked = null;
    visits.delete(id); progress.delete(id); cooldown.set(id, s.clock + 60 * (retreat ? 5 : 8 + rand(f.seed, s.castCount) * 6));
    const dx = f.x - s.target.x, dz = f.z - s.target.z, d = Math.hypot(dx, dz) || 1;
    f.intent = { x: f.x + dx / d * 4, z: f.z + dz / d * 4, y: f.y }; f.nextPlan = 0;
  }
  return { update(s: FishingState): EncounterObservation | null {
    if (lastClock === s.clock) return null;
    lastClock = s.clock;
    if (cast !== s.castCount) { for (const id of visits.keys()) release(id, s); visits.clear(); routes.clear(); progress.clear(); nearby = reef.obstacles.filter(o => Math.hypot(o.x - s.target.x, o.z - s.target.z) < 16 + o.radius); locked = null; cast = s.castCount; }
    for (const [id, until] of cooldown) if (s.clock > until) { fish[id].intent = undefined; cooldown.delete(id); }
    for (const [id, until] of replacements) if (s.clock > until) {
      const f = fish[id];
      for (let k = 0; k < 40; k++) {
        const x = (rand(f.seed, s.clock + k) - .5) * 62, z = (rand(f.seed + 7, s.clock + k) - .5) * 62;
        const y = Math.max(reef.floor(x, z) + f.halfHeight + .15, f.profile.depth);
        if (Math.hypot(x - s.target.x, z - s.target.z) < 28 || Math.hypot(x - s.boat.x, z - s.boat.z) < 28) continue;
        if (reef.obstacles.some(o => y + f.halfHeight > o.bottom && y - f.halfHeight < o.top && Math.hypot(x - o.x, z - o.z) < o.radius + f.radius + .1)) continue;
        Object.assign(f, { x, y, z, px: x, py: y, pz: z, active: true, intent: undefined, path: [], waypoint: 0, nextPlan: 0, escapeY: NaN, blocked: 0, progressTime: 0, planningGrace: 0, anchorX: x, anchorZ: z, vx: Math.cos(f.heading) * f.profile.speed, vz: -Math.sin(f.heading) * f.profile.speed, vy: 0 }); replacements.delete(id); break;
      }
    }
    if (s.phase === 'bite' || s.phase === 'reeling') {
      locked = s.fishId;
      for (const id of visits.keys()) if (id !== locked) release(id, s);
      const f = locked === null ? undefined : fish[locked];
      if (f && s.fishPosition) f.intent = { ...s.fishPosition };
    }
    if ((s.phase === 'escaped' || s.phase === 'caught') && lastPhase !== s.phase) {
      const id = s.fishId ?? locked;
      if (id !== null && fish[id]) {
        if (s.phase === 'caught') { fish[id].active = false; fish[id].intent = undefined; replacements.set(id, s.clock + 60 * 45); visits.delete(id); }
        else release(id, s);
      }
      for (const other of visits.keys()) release(other, s);
      visits.clear(); locked = null;
    }
    lastPhase = s.phase;
    if (s.phase !== 'waiting') return null;
    if (locked !== null && (!fish[locked]?.active || cooldown.has(locked))) locked = null;
    const wait = s.phaseFrame / 60, help = s.assistance ?? 0;
    const radius = Math.min(12.5, 7 + wait * .8 + help * 2);
    let budget = 3;
    const candidates = fish.filter(f => f.active && SPECIES.some(sp => sp.id === f.kind) && !cooldown.has(f.id) && (f.kind !== 'carp' || isGolden(s.clock)))
      .map(f => ({ f, distance: Math.hypot(f.x - s.target.x, f.z - s.target.z) }))
      .filter(p => p.distance < radius)
      .map(p => {
        let route = routes.get(p.f.id);
        if ((!route || s.clock > route.until) && budget > 0) { budget--; route = reachable(p.f, s); }
        const score = (route?.travel ?? Infinity) / (.55 * 1.25) + Math.abs(p.f.y - (route?.y ?? p.f.y)) * 1.5 - (locked === p.f.id ? 100 : visits.has(p.f.id) ? .7 : 0);
        return { ...p, route, score };
      }).filter(p => p.route?.reachable).sort((a, b) => a.score - b.score).slice(0, 3);
    if (locked !== null && !candidates.some(p => p.f.id === locked)) locked = null;
    let observation: EncounterObservation | null = null;
    for (const { f, distance, route } of candidates) {
      if (locked !== null && f.id !== locked) continue;
      const remaining = distance + Math.abs(f.y - route!.y);
      const previous = progress.get(f.id);
      if (!previous || remaining < previous.best - .12) progress.set(f.id, { best: remaining, clock: s.clock });
      else if (s.clock - previous.clock > 180 && remaining > .80) { release(f.id, s, true); continue; }
      let age = visits.get(f.id) ?? 0;
      if (distance < 1.35) age += (1 + Math.min(1, wait / 8) * .35 + help * .35) / 60;
      visits.set(f.id, age);
      const sp = SPECIES.find(sp => sp.id === f.kind)!;
      const individual = rand(f.seed, s.castCount * 13), size = (f.size / f.profile.size - .84) / .32;
      const inspection = ((sp.id === 'carp' ? 1.4 : .35) + size * .15 + individual * .2) * (1 - help * .25);
      const striking = s.clock >= s.retryUntil && age >= inspection && wait >= (sp.id === 'carp' ? 2.2 : 1.55) + individual * .4 - help * .15;
      if (striking) {
        locked = f.id;
        // Other investigators give the committed fish room without being scared
        // off. They can take over promptly if this approach fails.
        for (const id of visits.keys()) if (id !== f.id) {
          const other = fish[id], dx = other.x - s.target.x, dz = other.z - s.target.z, d = Math.hypot(dx, dz) || 1;
          other.intent = { x: s.target.x + dx / d * 1.8, z: s.target.z + dz / d * 1.8, y: other.y };
        }
      }
      const angle = f.seed + age * (sp.id === 'koi' ? 2 : 1.1), radius = striking ? 0 : .35;
      const baitDepth = route!.y;
      const curiosity = Math.min(1.3, 1.15 + wait * .025 + help * .12);
      guideToBait(f, { x: s.target.x + Math.cos(angle) * radius, z: s.target.z + Math.sin(angle) * radius, y: baitDepth, curiosity, cruise: .55 });
      if (nearby.some(o => baitDepth + f.halfHeight > o.bottom && baitDepth - f.halfHeight < o.top && Math.hypot(f.intent!.x - o.x, f.intent!.z - o.z) < o.radius + f.radius + .025)) f.intent = { ...s.target, y: baitDepth, curiosity, cruise: .55 };
      const lengthCm = Math.round(sp.minCm + Math.max(0, Math.min(1, size)) * (sp.maxCm - sp.minCm));
      const weightKg = Math.round(lengthCm ** 3 * ({ perch: .000012, koi: .000018, bream: .000022, carp: .000019 })[sp.id] * 100) / 100;
      const near = distance < .78 && Math.abs(f.y - baitDepth) < .32;
      const cue = striking && near ? 'strike' : !striking && s.biteAttempts === 0 && age > inspection * .45 && age < inspection * .45 + .12 ? 'nibble' : 'inspect';
      const candidate: EncounterObservation = { fishId: f.id, fish: { id: sp.id, name: sp.name, note: sp.note, lengthCm, weightKg, visualSize: f.size }, cue, position: { x: f.x, y: f.y, z: f.z } };
      if (!observation || cue === 'strike') observation = candidate;
      if (cue === 'strike') { locked = f.id; break; }
    }
    // Fish that have moved out of range return to their independent schools.
    for (const id of visits.keys()) if (!candidates.some(p => p.f.id === id)) { fish[id].intent = undefined; visits.delete(id); }
    return observation;
  } };
}
