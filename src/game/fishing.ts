import { boatDefinition, type BoatLevel } from './progression.ts';
/**
 * Pure, deterministic fishing rules. No DOM, no rendering, no timers.
 * One step is one fixed 1/60 s tick. World units are metres on the water plane (x, z).
 */
export type Phase = 'aim' | 'casting' | 'waiting' | 'bite' | 'reeling' | 'caught' | 'escaped';
export type FishingEvent = 'cast' | 'splash' | 'nibble' | 'bite' | 'hook' | 'catch' | 'escape' | 'snap' | null;

export interface Species {
  id: 'perch' | 'koi' | 'bream' | 'carp';
  name: string;
  note: string;
  minCm: number;
  maxCm: number;
  /** 0..1, how hard the fish pulls while reeling. */
  strength: number;
  /** Only bites during golden light. */
  golden?: boolean;
}

export const SPECIES: readonly Species[] = [
  { id: 'perch', name: 'Reed Perch', note: 'waits under the weed', minCm: 28, maxCm: 52, strength: .45 },
  { id: 'koi', name: 'Copper Koi', note: 'follows the boat for crumbs', minCm: 35, maxCm: 64, strength: .55 },
  { id: 'bream', name: 'Moss Bream', note: 'grazes the stones at noon', minCm: 30, maxCm: 48, strength: .4 },
  { id: 'carp', name: 'Lantern Carp', note: 'rises when the light goes gold', minCm: 62, maxCm: 86, strength: .72, golden: true },
];

export interface Vec2 { x: number; z: number }
export interface Boat extends Vec2 { vx: number; vz: number; heading: number; destination: Vec2 }
export interface Catch { id: Species['id']; name: string; note: string; lengthCm: number; weightKg?: number; visualSize?: number }
export interface EncounterObservation { fishId: number; fish: Catch; cue: 'inspect' | 'nibble' | 'strike'; position: Vec2 & { y: number } }

export interface FishingState {
  unsuccessfulCasts: number; missedHooks: number; assistance: number; hookBufferUntil: number;
  fishId: number | null;
  baitCue: 'quiet' | 'inspect' | 'nibble' | 'strike';
  biteWindow: number; stamina: number; slack: number;
  biteAttempts: number; retryUntil: number; hookQuality: 'normal' | 'perfect' | null; strain: number;
  fishPosition: (Vec2 & { y: number }) | null;
  failReason: string;
  boatLevel: BoatLevel;
  phase: Phase;
  phaseFrame: number;
  /** Simulation frames since the session began; drives the day/golden-hour cycle. */
  clock: number;
  boat: Boat;
  target: Vec2;
  tension: number;
  progress: number;
  fishPull: number;
  waitFrames: number;
  castCount: number;
  caughtCount: number;
  species: Catch;
  /** Species ids landed so far, in order. */
  log: Species['id'][];
  event: FishingEvent;
  seed: number;
  moveId: number;
  /** Button state on the previous step, for edge-triggered actions. */
  held: boolean;
}

export interface FishingInput {
  keys: string[];
  pointer?: { x: number; y: number; down: boolean };
  /** World-space row destination; applied once per distinct id. */
  move?: { x: number; z: number; id: number };
  /** World-space aim point for the next cast. */
  aim?: Vec2;
  live?: boolean;
  encounter?: EncounterObservation | null;
}

export const BOUNDS = 24;
export const CAST_MIN = 2.6;
export const CAST_MAX = 7.5;
export const DAY_FRAMES = 60 * 150;
const CAST_FRAMES = 48;
const CAUGHT_FRAMES = 125;
const ESCAPED_FRAMES = 100;

/** 0 at bright noon, 1 at the deepest gold. Smooth, periodic. */
export function goldenness(clock: number): number {
  const p = (clock / DAY_FRAMES) % 1;
  const raw = .5 - .5 * Math.cos(p * Math.PI * 2);
  return raw * raw * (3 - 2 * raw);
}
export const isGolden = (clock: number) => goldenness(clock) > .55;

/** Small deterministic hash RNG (mulberry-style), stable across platforms. */
export function rand(seed: number, salt: number): number {
  let t = (seed * 0x9e3779b1 + salt * 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const species0 = SPECIES[0];
export const initial: FishingState = Object.freeze({
  unsuccessfulCasts: 0, missedHooks: 0, assistance: 0, hookBufferUntil: 0,
  biteAttempts: 0, retryUntil: 0, hookQuality: null, strain: 0,
  fishId: null, baitCue: 'quiet', biteWindow: 90, stamina: 1, slack: 0, fishPosition: null, failReason: '',
  boatLevel: 1,
  phase: 'aim',
  phaseFrame: 0,
  clock: 0,
  boat: { x: 0, z: 0, vx: 0, vz: 0, heading: .35, destination: { x: 0, z: 0 } },
  target: { x: 3.6, z: 1.6 },
  tension: 0,
  progress: 0,
  fishPull: 0,
  waitFrames: 200,
  castCount: 0,
  caughtCount: 0,
  species: { id: species0.id, name: species0.name, note: species0.note, lengthCm: 40 },
  log: [],
  event: null,
  seed: 7,
  moveId: 0,
  held: false,
}) as FishingState;

const held = (i: FishingInput) => !!i.pointer?.down || i.keys.some(k => k === ' ' || k === 'Space' || k === 'Enter');
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Keep the cast target inside the reachable ring around the boat. */
export function clampCast(boat: Vec2, p: Vec2, level: BoatLevel = 1): Vec2 {
  let dx = p.x - boat.x, dz = p.z - boat.z;
  let d = Math.hypot(dx, dz);
  if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
  const r = clamp(d, boatDefinition(level).castMin, CAST_MAX);
  return { x: clamp(boat.x + dx / d * r, -BOUNDS - 6, BOUNDS + 6), z: clamp(boat.z + dz / d * r, -BOUNDS - 6, BOUNDS + 6) };
}

export function hookWindow(fish: Catch, assistance = 0) {
  const sp = SPECIES.find(p => p.id === fish.id)!;
  const size = clamp((fish.lengthCm - sp.minCm) / (sp.maxCm - sp.minCm), 0, 1);
  const ranges = { perch: [2.5, 2.1], koi: [2.25, 1.8], bream: [2, 1.5], carp: [.85, .55] };
  const range = ranges[fish.id]; return Math.round(60 * (range[0] + (range[1] - range[0]) * size) * (1 + clamp(assistance, 0, 1) * (fish.id === 'carp' ? .08 : .12)));
}
/** Each species has a readable rhythm: a patient perch, darting koi,
 * steady bream, and a carp that alternates long runs with recovery windows. */
export function fightRhythm(s: Pick<FishingState, 'species' | 'phaseFrame' | 'castCount'> & { stamina?: number; seed?: number }) {
  const species = SPECIES.find(sp => sp.id === s.species.id) ?? SPECIES[0];
  const size = clamp((s.species.lengthCm - species.minCm) / (species.maxCm - species.minCm), 0, 1);
  const t = s.phaseFrame / 60;
  const personality = rand(s.seed ?? 7, s.castCount * 97 + Math.round(s.species.lengthCm));
  const cycle = 1.8 + personality * 1.1;
  const segment = Math.floor(t / cycle);
  const variation = rand(s.seed ?? 7, s.castCount * 131 + segment);
  const pulse = (period: number, offset: number, power: number) => Math.pow(.5 + .5 * Math.sin(t * Math.PI * 2 / period + offset), power);
  let effort: number, speed: number, recovery: number, cue: string;
  switch (species.id) {
    case 'koi':
      effort = .18 + .72 * pulse(cycle, personality * 6.28, 4);
      speed = .0044; recovery = .012;
      cue = effort > .55 ? 'koi darting · ease off' : 'koi resting · reel gently';
      break;
    case 'bream':
      effort = .43 + .12 * pulse(4.5, .8, 1);
      speed = .0042; recovery = .010;
      cue = 'bream holding deep · reel in short pulls';
      break;
    case 'carp':
      effort = .16 + .81 * pulse(cycle * (1.1 + variation * .3), personality * 6.28, 2);
      speed = .0025; recovery = .013;
      cue = effort > .55 ? 'carp running · let it swim' : 'carp tiring · reel it closer';
      break;
    default:
      effort = .22 + .14 * pulse(3.4, .5, 1);
      speed = .0068; recovery = .012;
      cue = 'perch · hold to reel, release to ease';
  }
  return { pull: clamp(effort * (.85 + size * .3) * (.68 + (s.stamina ?? 1) * .32), 0, 1), speed: speed / (.9 + size * .2), recovery, cue };
}

/** Pressure must remain excessive for a visible, recoverable grace period. */
export function breakGrace(s: Pick<FishingState, 'species' | 'caughtCount'>) {
  return ({ perch: 66, koi: 48, bream: 48, carp: 36 })[s.species.id] + (s.caughtCount < 3 && s.species.id !== 'carp' ? 18 : 0);
}
export function slackLimit(s: Pick<FishingState, 'species' | 'caughtCount'>) {
  return ({ perch: 270, koi: 240, bream: 210, carp: 180 })[s.species.id];
}

function moveBoat(s: FishingState, input: FishingInput): Boat {
  const b = s.boat;
  let destination = b.destination;
  if (input.move && input.move.id !== s.moveId && s.phase === 'aim') {
    destination = { x: clamp(input.move.x, -BOUNDS, BOUNDS), z: clamp(input.move.z, -BOUNDS, BOUNDS) };
  }
  // Arrow keys nudge the boat directly while aiming.
  let kx = 0, kz = 0;
  if (s.phase === 'aim') {
    if (input.keys.includes('ArrowLeft')) kx -= 1;
    if (input.keys.includes('ArrowRight')) kx += 1;
    if (input.keys.includes('ArrowUp')) kz -= 1;
    if (input.keys.includes('ArrowDown')) kz += 1;
  }
  if (kx || kz) destination = { x: clamp(b.x + kx * 2.2, -BOUNDS, BOUNDS), z: clamp(b.z + kz * 2.2, -BOUNDS, BOUNDS) };
  const dt = 1 / 60;
  const dx = destination.x - b.x, dz = destination.z - b.z, d = Math.hypot(dx, dz);
  const rowing = s.phase === 'aim' && d > .35;
  const maxSpeed = 1.55;
  let ax = 0, az = 0;
  if (rowing) {
    const want = Math.min(maxSpeed, d * .9);
    ax = (dx / d * want - b.vx) * 1.4;
    az = (dz / d * want - b.vz) * 1.4;
  }
  // Water drag; boats glide and settle rather than stopping dead.
  const drag = rowing ? .0 : .9;
  let vx = b.vx + (ax - b.vx * drag) * dt, vz = b.vz + (az - b.vz * drag) * dt;
  if (Math.hypot(vx, vz) < .002) { vx = 0; vz = 0; }
  const x = clamp(b.x + vx * dt, -BOUNDS, BOUNDS), z = clamp(b.z + vz * dt, -BOUNDS, BOUNDS);
  let heading = b.heading;
  const speed = Math.hypot(vx, vz);
  if (speed > .05) {
    const want = Math.atan2(-vz, vx);
    const diff = Math.atan2(Math.sin(want - heading), Math.cos(want - heading));
    heading += diff * Math.min(1, dt * 1.6 * Math.min(1, speed / .5));
  }
  return { x, z, vx, vz, heading, destination };
}

export function step(prev: FishingState, input: FishingInput, _frame = 0): FishingState {
  const s: FishingState = { ...prev, boat: moveBoat(prev, input), target: { ...prev.target }, event: null, clock: prev.clock + 1, phaseFrame: prev.phaseFrame + 1 };
  if (input.move && prev.phase === 'aim') s.moveId = input.move.id;
  const down = held(input), press = down && !prev.held;
  s.held = down;
  const go = (phase: Phase, event: FishingEvent = null) => {
    if (phase === 'escaped') {
      s.unsuccessfulCasts = Math.min(8, (prev.unsuccessfulCasts ?? 0) + 1);
      s.missedHooks = Math.min(8, (prev.missedHooks ?? 0) + (prev.phase === 'bite' || (prev.phase === 'waiting' && s.failReason.startsWith('too early')) ? 1 : 0));
      s.assistance = Math.min(1, (prev.assistance ?? 0) + .14 + (prev.phase === 'bite' ? .1 : 0));
    }
    if (phase === 'caught') { s.unsuccessfulCasts = Math.max(0, (prev.unsuccessfulCasts ?? 0) - 2); s.missedHooks = Math.max(0, (prev.missedHooks ?? 0) - 2); s.assistance = (prev.assistance ?? 0) * .55; }
    s.phase = phase; s.phaseFrame = 0; s.event = event; };
  const hook = (perfect: boolean) => {
    s.hookQuality = perfect ? 'perfect' : 'normal';
    s.tension = perfect ? .12 : .18; s.progress = perfect ? .12 : .04;
    s.stamina = perfect ? .85 : 1; s.slack = 0; s.strain = 0;
    go('reeling', 'hook');
  };
  switch (prev.phase) {
    case 'aim': {
      if (input.aim) s.target = clampCast(s.boat, input.aim, s.boatLevel);
      else s.target = clampCast(s.boat, s.target, s.boatLevel);
      if (press) {
        s.castCount = prev.castCount + 1;
        s.biteAttempts = 0; s.retryUntil = 0; s.hookQuality = null; s.strain = 0;
        s.hookBufferUntil = 0; s.fishId = null; s.fishPosition = null; s.baitCue = 'quiet'; s.failReason = ''; s.stamina = 1; s.slack = 0;
        s.waitFrames = 150 + Math.floor(rand(s.seed, s.castCount * 5 + 4) * 190);
        s.tension = 0; s.progress = 0; s.fishPull = 0;
        s.boat = { ...s.boat, destination: { x: s.boat.x + s.boat.vx * .6, z: s.boat.z + s.boat.vz * .6 } };
        go('casting', 'cast');
      }
      break;
    }
    case 'casting':
      if (s.phaseFrame >= CAST_FRAMES) go('waiting', 'splash');
      break;
    case 'waiting': {
      const observation = input.encounter;
      s.baitCue = observation?.cue ?? 'quiet';
      if (press && !s.hookBufferUntil) s.hookBufferUntil = s.clock + (observation?.fish.id === 'carp' ? 2 : 9 + Math.round((s.assistance ?? 0) * 4));
      if (observation) {
        s.fishPosition = { ...observation.position };
        if (observation.cue === 'nibble' && prev.baitCue !== 'nibble') s.event = 'nibble';
        if (observation.cue === 'strike' && s.clock >= s.retryUntil && (observation.fish.id !== 'carp' || isGolden(s.clock))) {
          s.fishId = observation.fishId; s.species = { ...observation.fish };
          s.biteWindow = hookWindow(s.species, s.assistance); s.biteAttempts++;
          if (s.hookBufferUntil >= s.clock) hook(false);
          else go('bite', 'bite');
          s.hookBufferUntil = 0;
        }
      }
      if (s.phase === 'waiting' && s.hookBufferUntil > 0 && s.clock > s.hookBufferUntil) { s.hookBufferUntil = 0; if (observation?.fish.id === 'carp') { s.failReason = 'too early — wait for the firm dive'; go('escaped', 'escape'); } }
      if (s.phase === 'waiting' && s.phaseFrame > 60 * 18) { s.failReason = 'no takers here — try casting nearer a school'; go('escaped', 'escape'); }
      break;
    }
    case 'bite':
      s.baitCue = 'strike';
      if (press || (s.hookBufferUntil > 0 && s.hookBufferUntil >= s.clock)) hook(s.phaseFrame >= 7 && s.phaseFrame <= 26);
      else if (s.phaseFrame >= s.biteWindow) {
        if (s.species.id !== 'carp' && s.biteAttempts < 2) {
          // Keep the same living fish interested; let the float rise before it
          // commits again. No release/cooldown or replacement fish is involved.
          s.missedHooks = Math.min(8, s.missedHooks + 1); s.assistance = Math.min(1, s.assistance + .12);
          s.retryUntil = s.clock + 45; s.hookBufferUntil = 0; s.baitCue = 'inspect'; go('waiting');
        } else { s.failReason = 'too late — it spat out the bait'; go('escaped', 'escape'); }
      }
      break;
    case 'reeling': {
      const fight = fightRhythm(s);
      s.fishPull = fight.pull;
      s.stamina = clamp((prev.stamina ?? 1) - (down ? .0015 + (1 - fight.pull) * .002 : -.00025 * fight.pull), .08, 1);
      s.slack = down ? Math.max(0, (prev.slack ?? 0) - 4) : (prev.slack ?? 0) + 1;
      if (s.slack > slackLimit(s)) { s.failReason = 'too much slack — it shook the hook'; go('escaped', 'escape'); break; }
      if (down) {
        // Pulling against a run tightens the line quickly and makes less headway.
        const species = SPECIES.find(sp => sp.id === s.species.id)!;
        const size = clamp((s.species.lengthCm - species.minCm) / (species.maxCm - species.minCm), 0, 1);
        const pressure = ({ perch: .0025, koi: .0044, bream: .0045, carp: .0047 })[s.species.id];
        const beginner = s.caughtCount < 3 && s.species.id !== 'carp';
        s.tension = clamp(prev.tension + pressure * (.65 + fight.pull * 2) * (.85 + size * .3) * (beginner ? .8 : 1), 0, 1.12);
        // A broad healthy range rewards control with speed. Poor timing slows
        // the fight rather than erasing the player's earned distance.
        const control = prev.tension >= .08 && prev.tension <= .8 ? 1.18 : 1;
        s.progress = clamp(prev.progress + fight.speed * (1 - fight.pull * .7) * (1.15 - s.stamina * .15) * control * (s.hookQuality === 'perfect' ? 1.08 : 1) * (beginner ? 1.12 : 1), 0, 1);
      } else {
        s.tension = clamp(prev.tension - fight.recovery, 0, 1.2);
        // A little give during strong runs; ordinary rests barely lose ground.
        s.progress = clamp(prev.progress - .0014 * Math.max(0, fight.pull - .45), 0, 1);
      }
      if (s.fishPosition) {
        const a = Math.atan2(s.target.z - s.boat.z, s.target.x - s.boat.x) + Math.sin(s.phaseFrame / (23 + s.castCount % 17)) * fight.pull * .65;
        const distance = Math.max(boatDefinition(s.boatLevel).castMin * .7, Math.hypot(s.target.x - s.boat.x, s.target.z - s.boat.z) * (1 - s.progress * .72));
        const speed = (.35 + fight.pull * 1.8) / 60;
        const tx = s.boat.x + Math.cos(a) * distance, tz = s.boat.z + Math.sin(a) * distance, dx = tx - s.fishPosition.x, dz = tz - s.fishPosition.z, d = Math.hypot(dx, dz) || 1;
        s.fishPosition = { x: s.fishPosition.x + dx / d * Math.min(speed, d), z: s.fishPosition.z + dz / d * Math.min(speed, d), y: -.22 - fight.pull * .28 };
      }
      s.strain = s.tension >= 1 ? (prev.strain ?? 0) + 1 : Math.max(0, (prev.strain ?? 0) - 3);
      if (s.strain >= breakGrace(s)) { s.failReason = 'the line snapped'; go('escaped', 'snap'); }
      else if (s.progress >= 1) {
        s.caughtCount = prev.caughtCount + 1;
        s.log = [...prev.log, s.species.id];
        go('caught', 'catch');
      }
      break;
    }
    case 'caught':
      if (s.phaseFrame >= CAUGHT_FRAMES || (press && s.phaseFrame > 40)) { s.tension = 0; s.progress = 0; go('aim'); }
      break;
    case 'escaped':
      if (s.phaseFrame >= ESCAPED_FRAMES) { s.tension = 0; s.progress = 0; go('aim'); }
      break;
  }
  return s;
}

/** Hint line shown under the scene. */
export function controls(s: FishingState): string {
  switch (s.phase) {
    case 'aim': return 'click the water to row · double-click or space to cast';
    case 'casting': return 'the line sails out…';
    case 'waiting': return s.baitCue === 'nibble' ? 'a nibble — wait for the float to stay under' : s.baitCue === 'inspect' ? 'a fish is inspecting — wait for a firm dive' : 'watch the bait · cast near visible fish';
    case 'bite': return 'now! click or space to hook';
    case 'reeling': return s.strain > 0 || s.tension > .88 ? 'ease off — the line is singing' : s.slack > slackLimit(s) * .6 ? 'take up the slack — reel gently' : s.hookQuality === 'perfect' && s.phaseFrame < 65 ? 'perfect hook · reel with the fish' : s.hookQuality === 'normal' && s.phaseFrame < 45 ? 'hooked · hold to reel, release to ease' : fightRhythm(s).cue;
    case 'caught': return `${s.species.name} · ${s.species.lengthCm} cm · ${s.species.weightKg ?? '—'} kg`;
    case 'escaped': return s.failReason || 'it slipped away. the lagoon keeps its secrets';
  }
}

/** Scripted player for tests and inspection: casts, hooks quickly, pulses the reel. */
export function demoInput(s: FishingState, _frame: number): FishingInput {
  if (s.phase === 'aim' && s.phaseFrame > 40) return { keys: [' '] };
  if (s.phase === 'bite' && s.phaseFrame > 8) return { keys: [' '] };
  if (s.phase === 'reeling') return { keys: s.tension < .60 && fightRhythm(s).pull < .62 ? [' '] : [] };
  if (s.phase === 'waiting') return { keys: [], encounter: { fishId: 1, fish: { id: 'perch', name: 'Reed Perch', note: '', lengthCm: 40 }, cue: s.phaseFrame > 150 ? 'strike' : 'inspect', position: { ...s.target, y: -.4 } } };
  return { keys: [] };
}
export function demoStep(s: FishingState, input: FishingInput, frame: number): FishingState {
  const auto = demoInput(s, frame);
  return step(s, { ...input, keys: [...input.keys, ...auto.keys] }, frame);
}
