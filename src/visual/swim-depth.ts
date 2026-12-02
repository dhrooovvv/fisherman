export type FloorSample = (x: number, z: number) => number;

/** Height intervals, rather than a shared 2D avoidance disc. */
export function sharesWaterLayer(y: number, halfHeight: number, bottom: number, top: number, margin = 0) {
  return y + halfHeight > bottom - margin && y - halfHeight < top + margin;
}

export function belowKeel(draft: number, halfHeight: number) {
  return -draft - halfHeight - .14;
}

/** Bottom-following depth for the shark's complete body and vertical tail.
 * The lagoon remains unchanged; the animal rises gently over shallower ground. */
export function whaleSharkDepth(x: number, z: number, heading: number, time: number, floor: FloorSample) {
  const c = Math.cos(heading), s = Math.sin(heading);
  let minimum = -Infinity;
  for (const along of [-3, -1, 1, 3]) for (const across of [-.9, .9]) {
    minimum = Math.max(minimum, floor(x + c * along + s * across, z - s * along + c * across) + .29);
  }
  for (const along of [-5.15, -4.1, -3.1]) minimum = Math.max(minimum, floor(x + c * along, z - s * along) + .40);
  return Math.max(minimum, -1.8 + Math.sin(time * .08) * .05);
}

// Vertical extents match the rendered shark at its lagoon scale. Keep the
// slender tail and the shallow pectoral fins separate from its main body.
export const SHARK_LAYERS = [
  { bottom: -.23, top: .35 },
  { bottom: -.36, top: .46 },
  { bottom: -.12, top: -.015 },
] as const;
