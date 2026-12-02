const n2 = (x: number, z: number) => Math.sin(x * .41 + Math.cos(z * .37) * 1.7) * Math.sin(z * .33 + Math.sin(x * .29) * 1.9);
/** Shared pure floor sample, also used by navigation and collision regressions. */
export function floorHeight(x: number, z: number) {
  return -1.75 + n2(x, z) * .38 + Math.sin(x * .13 + z * .07) * .3 + n2(x * 2.3 + 4, z * 2.1 - 2) * .08;
}
