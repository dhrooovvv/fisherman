type Boat = { x: number; z: number; vx: number; vz: number; heading: number };
type Hull = { length: number; beam: number };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (v: number) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
const hash = (v: number) => { const n = Math.sin(v * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };

/** Occasional, irregularly timed eyelid closures, including a rare double blink. */
export function otterBlink(t: number, seed = 7) {
  const cycle = Math.floor(t / 7), phase = t - cycle * 7;
  const start = .8 + hash(cycle * 19 + seed) * 4.7;
  const pulse = (age: number) => age < 0 || age > .28 ? 0 : Math.sin(Math.PI * age / .28) ** 2;
  return Math.max(pulse(phase - start), hash(cycle + seed * 3) > .82 ? pulse(phase - start - .42) : 0);
}

/** A decorative companion, with no connection to catch targets or game rules. */
export function createOtterMotion() {
  const pose = { x: 0, z: 0, vx: 0, vz: 0, heading: 0, swimming: 0, blink: 0, breath: 0, tail: 0, paw: 0 };
  let lastTime: number | undefined;
  function update(t: number, boat: Boat, hull: Hull, seed = 7) {
    const dt = lastTime === undefined ? 0 : clamp(t - lastTime, 0, .1);
    if (lastTime === undefined) { pose.x = boat.x - 4; pose.z = boat.z - 1.5; pose.heading = -.7; }
    lastTime = t;
    const cycle = Math.floor(t / 76), phase = t - cycle * 76;
    const start = 14 + hash(seed + cycle * 11) * 12, duration = 15 + hash(cycle * 37 + seed) * 6;
    const swim = smooth((phase - start) / 5) * (1 - smooth((phase - start - duration) / 6));
    pose.swimming += (swim - pose.swimming) * (1 - Math.exp(-dt * 1.4));
    const side = hash(cycle * 7 + seed) > .5 ? 1 : -1;
    const moving = Math.hypot(boat.vx, boat.vz) > .12;
    const heading = moving ? Math.atan2(-boat.vz, boat.vx) : boat.heading;
    const fx = Math.cos(heading), fz = -Math.sin(heading), sx = -fz, sz = fx;
    const distance = hull.beam * .5 + 1.65;
    const along = Math.sin((phase - start) * .12) * .7;
    const restX = boat.x - 4.2 + Math.sin(t * .11) * 1.1, restZ = boat.z - 1.6 + Math.cos(t * .09) * 1.2;
    const besideX = boat.x + sx * distance * side + fx * along + boat.vx * .65;
    const besideZ = boat.z + sz * distance * side + fz * along + boat.vz * .65;
    const wantX = restX + (besideX - restX) * pose.swimming, wantZ = restZ + (besideZ - restZ) * pose.swimming;
    let vx = (wantX - pose.x) * (.25 + pose.swimming * .35), vz = (wantZ - pose.z) * (.25 + pose.swimming * .35);
    const maxSpeed = .65 + pose.swimming * 1.15, speed = Math.hypot(vx, vz);
    if (speed > maxSpeed) { vx *= maxSpeed / speed; vz *= maxSpeed / speed; }
    const ease = 1 - Math.exp(-dt * 1.2);
    pose.vx += (vx - pose.vx) * ease; pose.vz += (vz - pose.vz) * ease;
    pose.x += pose.vx * dt; pose.z += pose.vz * dt;

    // The rounded hull footprint includes a radius for the entire otter. Resolve
    // actual proximity, including when the player steers towards the companion.
    const c = Math.cos(boat.heading), s = Math.sin(boat.heading);
    const dx = pose.x - boat.x, dz = pose.z - boat.z;
    let lx = dx * c - dz * s, lz = dx * s + dz * c;
    const a = hull.length * .5, b = hull.beam * .5, clearance = 1.05;
    const qx = clamp(lx, -a, a), qz = clamp(lz, -b, b);
    const ex = lx - qx, ez = lz - qz, distanceToHull = Math.hypot(ex, ez);
    if (distanceToHull < clearance) {
      if (distanceToHull > 1e-5) { lx = qx + ex / distanceToHull * clearance; lz = qz + ez / distanceToHull * clearance; }
      else if (a - Math.abs(lx) < b - Math.abs(lz)) lx = (lx < 0 ? -1 : 1) * (a + clearance);
      else lz = (lz < 0 ? -1 : lz > 0 ? 1 : side) * (b + clearance);
      pose.x = boat.x + lx * c + lz * s; pose.z = boat.z - lx * s + lz * c;
      const nx = pose.x - boat.x, nz = pose.z - boat.z, n2 = nx * nx + nz * nz;
      const inward = Math.min(0, (pose.vx * nx + pose.vz * nz) / n2);
      pose.vx -= inward * nx; pose.vz -= inward * nz;
    }
    // Supplied otter faces +z, unlike the old procedural animal's +x.
    const actualSpeed = Math.hypot(pose.vx, pose.vz);
    if (actualSpeed > .035) {
      const want = Math.atan2(pose.vx, pose.vz);
      pose.heading += Math.atan2(Math.sin(want - pose.heading), Math.cos(want - pose.heading)) * (1 - Math.exp(-dt * .9));
    }
    pose.blink = otterBlink(t, seed); pose.breath = Math.sin(t * 1.65);
    // Blend fixed-frequency strokes: multiplying time by a changing swim amount
    // would abruptly accelerate the paws/tail during the transition.
    pose.tail = Math.sin(t) * .055 + Math.sin(t * 1.75) * pose.swimming * .085;
    pose.paw = Math.sin(t * 1.2) * .025 + Math.sin(t * 3) * pose.swimming * .09;
    return pose;
  }
  return { update };
}
