export interface SwimPoint { x: number; z: number }
type WaterClear = (x: number, z: number) => boolean;
const SIZE = 27, MID = (SIZE - 1) / 2, STEP = .75, COUNT = SIZE * SIZE;

/** Small, bounded A* searches only when a direct swim corridor is obstructed.
 * A partial route ends at the closest reachable point, never inside a reef. */
export function swimRoute(start: SwimPoint, goal: SwimPoint, clear: WaterClear, step = STEP): SwimPoint[] {
  const originX = start.x - MID * step, originZ = start.z - MID * step;
  const costs = new Float64Array(COUNT).fill(Infinity), previous = new Int16Array(COUNT).fill(-1);
  const state = new Uint8Array(COUNT), water = new Int8Array(COUNT), open: number[] = [];
  const startId = MID * SIZE + MID;
  const xAt = (id: number) => originX + id % SIZE * step, zAt = (id: number) => originZ + Math.floor(id / SIZE) * step;
  const distance = (id: number) => Math.hypot(xAt(id) - goal.x, zAt(id) - goal.z);
  function walkable(id: number) {
    if (!water[id]) { const x = xAt(id), z = zAt(id); water[id] = Math.abs(x) < 32 && Math.abs(z) < 32 && clear(x, z) ? 1 : -1; }
    return water[id] === 1;
  }
  costs[startId] = 0; state[startId] = 1; water[startId] = 1; open.push(startId);
  let best = startId, bestDistance = distance(startId), end = -1;
  while (open.length) {
    let at = 0, score = Infinity;
    for (let i = 0; i < open.length; i++) { const id = open[i], value = costs[id] + distance(id); if (value < score) { score = value; at = i; } }
    const id = open[at]; open[at] = open[open.length - 1]; open.pop(); state[id] = 2;
    const remaining = distance(id);
    if (remaining < bestDistance) { best = id; bestDistance = remaining; }
    if (remaining < step) { end = id; break; }
    const col = id % SIZE, row = Math.floor(id / SIZE);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dz) || col + dx < 0 || col + dx >= SIZE || row + dz < 0 || row + dz >= SIZE) continue;
      const n = id + dz * SIZE + dx;
      if (state[n] === 2 || !walkable(n)) continue;
      // Sweep the actual body corridor. Requiring both orthogonal neighbours
      // to be free incorrectly seals narrow diagonal exits between round rocks.
      const samples = Math.ceil(step * (dx && dz ? Math.SQRT2 : 1) / .12);
      let pass = true;
      for (let i = 1; i < samples; i++) { const t = i / samples; if (!clear(xAt(id) + dx * step * t, zAt(id) + dz * step * t)) { pass = false; break; } }
      if (!pass) continue;
      const cost = costs[id] + step * (dx && dz ? Math.SQRT2 : 1);
      if (cost >= costs[n]) continue;
      costs[n] = cost; previous[n] = id;
      if (!state[n]) { state[n] = 1; open.push(n); }
    }
  }
  if (end < 0) end = best;
  const route: SwimPoint[] = [];
  for (let id = end; id !== startId && id >= 0; id = previous[id]) route.push({ x: xAt(id), z: zAt(id) });
  route.reverse(); return route;
}

/** Check the swept body corridor, not only its endpoint. */
export function swimCorridor(a: SwimPoint, b: SwimPoint, clear: WaterClear) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .12));
  for (let i = 1; i <= steps; i++) { const t = i / steps; if (!clear(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false; }
  return true;
}

/** A continuous fan finds narrow exits a Cartesian grid cannot represent when
 * the fish is already touching two overlapping round collision bounds. */
export function swimExit(start: SwimPoint, goal: SwimPoint, clear: WaterClear): SwimPoint[] {
  let best: SwimPoint | undefined, score = .35;
  const before = Math.hypot(goal.x - start.x, goal.z - start.z);
  for (let k = 0; k < 48; k++) {
    const a = k / 48 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    let distance = 0;
    for (let d = .08; d <= 2.4; d += .08) {
      if (!clear(start.x + c * d, start.z + s * d)) break;
      distance = d;
    }
    const x = start.x + c * distance, z = start.z + s * distance;
    const value = distance + (before - Math.hypot(goal.x - x, goal.z - z)) * .18;
    if (value > score) { score = value; best = { x, z }; }
  }
  return best ? [best] : [];
}
