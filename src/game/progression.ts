import type { FishingState } from './fishing.ts';

export type BoatLevel = 1 | 2 | 3 | 4 | 5;
export interface BoatDefinition {
  level: BoatLevel;
  name: string;
  requiredFish: number;
  /** Dolly along the existing camera axis; never changes perspective or FOV. */
  cameraScale: number;
  castMin: number;
}
export const BOATS: readonly BoatDefinition[] = Object.freeze([
  { level: 1, name: 'wooden raft', requiredFish: 0, cameraScale: 1, castMin: 2.6 },
  { level: 2, name: 'rowboat', requiredFish: 5, cameraScale: 1, castMin: 2.6 },
  { level: 3, name: 'wooden sailboat', requiredFish: 15, cameraScale: 1.14, castMin: 3.2 },
  { level: 4, name: 'cabin fishing boat', requiredFish: 30, cameraScale: 1.26, castMin: 3.8 },
  { level: 5, name: 'fishing trawler', requiredFish: 50, cameraScale: 1.4, castMin: 4.4 },
]);
export function boatDefinition(level: BoatLevel): BoatDefinition { return BOATS[level - 1] ?? BOATS[0]; }
export function nextBoat(s: Pick<FishingState, 'boatLevel'>): BoatDefinition | undefined { return BOATS[s.boatLevel]; }
export function canUpgrade(s: Pick<FishingState, 'boatLevel' | 'caughtCount'>): boolean {
  const next = nextBoat(s); return !!next && s.caughtCount >= next.requiredFish;
}
/** Manual, cumulative progression: the sole changed field is the vessel level. */
export function upgradeBoat(s: FishingState): FishingState {
  const next = nextBoat(s);
  return next && canUpgrade(s) ? { ...s, boatLevel: next.level } : s;
}

/** Apply all earned upgrades without spending fish or touching the active encounter. */
export function autoUpgradeBoat(s: FishingState): FishingState {
  let next = s;
  while (canUpgrade(next)) next = upgradeBoat(next);
  return next;
}
