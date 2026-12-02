import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOtterMotion, otterBlink } from './otter-motion.ts';

const hulls = [{ length: 3.1, beam: 2 }, { length: 3.7, beam: 1.36 }, { length: 4.5, beam: 1.7 }, { length: 5.3, beam: 2.15 }, { length: 6.3, beam: 2.6 }];
const stationary = { x: 0, z: 0, vx: 0, vz: 0, heading: .35 };

test('otter stays clear of every moving hull and its motion remains continuous', () => {
  for (const hull of hulls) {
    const motion = createOtterMotion(); let previous: { x: number; z: number; paw: number; tail: number } | undefined;
    for (let frame = 0; frame < 60 * 180; frame++) {
      const t = frame / 60, boat = { x: Math.sin(t * .09) * 7, z: Math.sin(t * .13) * 5, vx: Math.cos(t * .09) * .63, vz: Math.cos(t * .13) * .65, heading: Math.sin(t * .07) * 2 };
      const p = motion.update(t, boat, hull, 7);
      for (const value of Object.values(p)) assert.ok(Number.isFinite(value));
      const dx = p.x - boat.x, dz = p.z - boat.z, c = Math.cos(boat.heading), s = Math.sin(boat.heading);
      const x = Math.abs(dx * c - dz * s), z = Math.abs(dx * s + dz * c);
      const distance = Math.hypot(Math.max(0, x - hull.length / 2), Math.max(0, z - hull.beam / 2));
      assert.ok(distance >= 1.05 - 1e-8);
      if (previous) {
        assert.ok(Math.hypot(p.x - previous.x, p.z - previous.z) < .07);
        assert.ok(Math.abs(p.paw - previous.paw) < .008);
        assert.ok(Math.abs(p.tail - previous.tail) < .008);
      }
      previous = { ...p };
    }
  }
});

test('otter mostly rests, occasionally joins the boat, and replays consistently', () => {
  const a = createOtterMotion(), b = createOtterMotion(); let resting = 0, swimming = 0, near = 0;
  for (let frame = 0; frame < 60 * 300; frame++) {
    const t = frame / 60, p = a.update(t, stationary, hulls[0], 19), q = b.update(t, stationary, hulls[0], 19);
    assert.deepEqual(p, q);
    if (p.swimming < .1) resting++;
    if (p.swimming > .9) { swimming++; if (Math.hypot(p.x, p.z) < 4) near++; }
  }
  assert.ok(resting > 60 * 150); assert.ok(swimming > 60 * 35);
  assert.ok(near / swimming > .8);
});

test('blinks are brief and separated by relaxed open-eye intervals', () => {
  let closing = 0, starts = 0, wasClosed = false;
  for (let frame = 0; frame < 60 * 70; frame++) {
    const blink = otterBlink(frame / 60, 7), closed = blink > .1;
    assert.ok(blink >= 0 && blink <= 1);
    if (closed) closing++; if (closed && !wasClosed) starts++;
    wasClosed = closed;
  }
  assert.ok(starts >= 10 && starts <= 15); assert.ok(closing < 60 * 5);
});
