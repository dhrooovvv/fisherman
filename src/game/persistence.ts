import { BOUNDS, initial, SPECIES, type FishingState, type Species } from './fishing.ts';
import { BOATS, type BoatLevel } from './progression.ts';

export const SAVE_KEY = 'slackwater.progression';
const SAVE_VERSION = 1;
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown, fallback = 0) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : fallback;
const coordinate = (v: unknown, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(-BOUNDS, Math.min(BOUNDS, v)) : fallback;
const copy = (s: FishingState): FishingState => ({ ...s, boat: { ...s.boat, destination: { ...s.boat.destination } }, target: { ...s.target }, species: { ...s.species }, log: [...s.log] });
function browserStorage(): StorageLike | null { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } }

/** A debug session never reads, writes, or removes the player's real save. */
export function createProgressionStore(options: { debug?: boolean; storage?: StorageLike | null } = {}) {
  const debug = options.debug === true;
  const storage = debug ? null : options.storage === undefined ? browserStorage() : options.storage;
  function load(base: FishingState = initial): FishingState {
    const fallback = copy(base);
    if (!storage) return fallback;
    try {
      const raw: unknown = JSON.parse(storage.getItem(SAVE_KEY) ?? 'null');
      if (!isObject(raw) || (raw.version !== undefined && raw.version !== 0 && raw.version !== SAVE_VERSION)) return fallback;
      const ids = new Set<string>(SPECIES.map(s => s.id));
      const log = Array.isArray(raw.log) ? raw.log.filter((id): id is Species['id'] => typeof id === 'string' && ids.has(id)) : [];
      const caughtCount = Math.max(integer(raw.caughtCount), log.length);
      // Missing vessel in a legacy save starts on the raft; upgrades remain manual.
      const requestedLevel = Math.min(5, Math.max(1, integer(raw.boatLevel, 1)));
      const eligibleLevel = BOATS.reduce((level, boat) => caughtCount >= boat.requiredFish ? boat.level : level, 1 as BoatLevel);
      const boatLevel = Math.min(requestedLevel, eligibleLevel) as BoatLevel;
      const boat = isObject(raw.boat) ? raw.boat : {};
      const x = coordinate(boat.x, base.boat.x), z = coordinate(boat.z, base.boat.z);
      const heading = typeof boat.heading === 'number' && Number.isFinite(boat.heading) ? boat.heading : base.boat.heading;
      return {
        ...fallback, boatLevel, caughtCount, log,
        clock: integer(raw.clock, base.clock), seed: integer(raw.seed, base.seed), castCount: integer(raw.castCount, base.castCount),
        // Resume at rest; transient held inputs and half-finished casts are never replayed.
        boat: { ...fallback.boat, x, z, heading, vx: 0, vz: 0, destination: { x, z } },
        target: { x: x + 3.6, z: z + 1.6 }, phase: 'aim', phaseFrame: 0, held: false, event: null, tension: 0, progress: 0,
      };
    } catch { return fallback; }
  }
  function save(s: FishingState): boolean {
    if (!storage) return false;
    try {
      storage.setItem(SAVE_KEY, JSON.stringify({
        version: SAVE_VERSION, boatLevel: s.boatLevel, caughtCount: s.caughtCount, log: s.log,
        clock: s.clock, seed: s.seed, castCount: s.castCount,
        boat: { x: s.boat.x, z: s.boat.z, heading: s.boat.heading },
      }));
      return true;
    } catch { return false; }
  }
  function reset(): boolean { if (!storage) return false; try { storage.removeItem(SAVE_KEY); return true; } catch { return false; } }
  return { load, save, reset };
}
