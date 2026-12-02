import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOATS, autoUpgradeBoat, canUpgrade, nextBoat, upgradeBoat, type BoatLevel } from './progression.ts';
import { initial, step, demoInput, clampCast, type FishingState } from './fishing.ts';
import { createRuntime } from '../runtime.ts';

test('five exact vessels and cumulative thresholds; fresh games start with raft', () => {
  assert.equal(initial.boatLevel, 1);
  assert.deepEqual(BOATS.map(b => [b.level, b.name, b.requiredFish]), [
    [1, 'wooden raft', 0], [2, 'rowboat', 5], [3, 'wooden sailboat', 15], [4, 'cabin fishing boat', 30], [5, 'fishing trawler', 50],
  ]);
  for (let i = 1; i < BOATS.length; i++) {
    const level = i as BoatLevel, count = BOATS[i].requiredFish;
    const before = { ...initial, boatLevel: level, caughtCount: count - 1 };
    assert.equal(canUpgrade(before), false); assert.equal(upgradeBoat(before), before);
    const eligible = { ...before, caughtCount: count };
    const after = upgradeBoat(eligible);
    assert.equal(after.boatLevel, i + 1); assert.equal(after.caughtCount, count);
    assert.deepEqual(eligible, { ...initial, boatLevel: level, caughtCount: count });
  }
  assert.equal(nextBoat({ boatLevel: 5 }), undefined);
  const max = { ...initial, boatLevel: 5 as const, caughtCount: 500 };
  assert.equal(canUpgrade(max), false); assert.equal(upgradeBoat(max), max);
});

test('upgrading during active gameplay changes only boat level and never consumes collection', () => {
  for (const phase of ['aim', 'casting', 'waiting', 'bite', 'reeling', 'caught', 'escaped'] as const) {
    const state: FishingState = { ...initial, phase, phaseFrame: 37, clock: 4812, caughtCount: 15, boatLevel: 2, tension: .57, progress: .6, boat: { ...initial.boat, x: 8, z: -6, vx: .3, destination: { x: 10, z: 4 } }, log: ['perch', 'koi'] };
    const upgraded = upgradeBoat(state);
    assert.deepEqual(upgraded, { ...state, boatLevel: 3 });
    assert.equal(upgraded.boat, state.boat); assert.equal(upgraded.log, state.log);
  }
});

test('all vessels retain movement, buoyancy inputs, casting and complete catch loop', () => {
  for (const definition of BOATS) {
    let s: FishingState = { ...initial, boatLevel: definition.level };
    for (let f = 0; f < 180; f++) s = step(s, { keys: [], move: { x: 5, z: -3, id: 1 } }, f);
    assert.ok(s.boat.x > 1); assert.ok(s.boat.z < -.5); assert.ok(Math.hypot(s.boat.vx, s.boat.vz) > .5);
    const target = clampCast(s.boat, s.boat, definition.level);
    assert.ok(Math.hypot(target.x - s.boat.x, target.z - s.boat.z) >= definition.castMin - 1e-9);
    for (let f = 180; f < 2000 && !s.caughtCount; f++) s = step(s, demoInput(s, f), f);
    assert.equal(s.caughtCount, 1, definition.name); assert.equal(s.log.length, 1); assert.equal(s.boatLevel, definition.level);
    assert.ok(Object.values(s.boat).filter(v => typeof v === 'number').every(Number.isFinite));
  }
});

test('runtime upgrade and debug state patch preserve simulation frame and in-flight state', () => {
  const runtime = createRuntime({ ...initial, caughtCount: 5, log: ['perch'] });
  runtime.advance(.1, { keys: [' '] });
  const before = structuredClone(runtime.state), frame = runtime.frame;
  assert.equal(runtime.upgrade(), true);
  assert.equal(runtime.frame, frame); assert.deepEqual(runtime.state, { ...before, boatLevel: 2 });
  runtime.updateState(s => ({ ...s, boatLevel: 5 }));
  assert.equal(runtime.frame, frame); assert.deepEqual(runtime.state, { ...before, boatLevel: 5 });
  runtime.state.log.push('koi'); assert.deepEqual(before.log, ['perch']);
});

test('automatic upgrades preserve an encounter and cross every earned threshold', () => {
  for(const [count,level] of [[0,1],[4,1],[5,2],[14,2],[15,3],[30,4],[50,5],[100,5]]) {
    const s={...initial,caughtCount:count,phase:'caught' as const,progress:1,tension:.45,log:['perch'] as typeof initial.log};
    assert.deepEqual(autoUpgradeBoat(s),{...s,boatLevel:level});
  }
});
test('landing a milestone fish automatically upgrades within the runtime catch event', () => {
  for(const [count,level] of [[4,2],[14,3],[29,4],[49,5]]) {
    const runtime=createRuntime({...initial,caughtCount:count,phase:'reeling',progress:.999,tension:.1});
    const result=runtime.advance(1/60,{keys:[' ']});
    assert.equal(result.state.boatLevel,level);assert.equal(result.state.caughtCount,count+1);
    assert.equal(result.events[0].type,'catch');assert.equal(result.events[0].state.boatLevel,level);
  }
});
