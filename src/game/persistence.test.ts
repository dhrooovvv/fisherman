import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProgressionStore, SAVE_KEY, type StorageLike } from './persistence.ts';
import { initial } from './fishing.ts';
import { BOATS } from './progression.ts';
function memory() {
  const values = new Map<string, string>();
  let reads = 0, writes = 0, removes = 0;
  const storage: StorageLike = { getItem(k) { reads++; return values.get(k) ?? null; }, setItem(k, v) { writes++; values.set(k, v); }, removeItem(k) { removes++; values.delete(k); } };
  return { values, storage, calls: () => ({ reads, writes, removes }) };
}
test('each vessel progression, collection and position survive reload without auto-upgrading', () => {
  for (const boat of BOATS) {
    const mem = memory(), store = createProgressionStore({ storage: mem.storage });
    const state = { ...initial, boatLevel: boat.level, caughtCount: Math.max(boat.requiredFish, 3), log: ['perch', 'koi', 'bream'] as typeof initial.log, clock: 912, seed: 41, castCount: 27, boat: { ...initial.boat, x: 7, z: -4, heading: 1.9, vx: .4 } };
    assert.equal(store.save(state), true);
    const loaded = createProgressionStore({ storage: mem.storage }).load();
    assert.equal(loaded.boatLevel, boat.level); assert.equal(loaded.caughtCount, state.caughtCount); assert.deepEqual(loaded.log, state.log);
    assert.equal(loaded.boat.x, 7); assert.equal(loaded.boat.z, -4); assert.equal(loaded.boat.heading, 1.9); assert.equal(loaded.boat.vx, 0);
    assert.equal(loaded.clock, 912); assert.equal(loaded.seed, 41); assert.equal(loaded.castCount, 27);
  }
});
test('debug load, save and reset never access real progression storage', () => {
  const mem = memory(); mem.values.set(SAVE_KEY, JSON.stringify({ version: 1, caughtCount: 50, boatLevel: 5 }));
  const before = mem.values.get(SAVE_KEY), debug = createProgressionStore({ debug: true, storage: mem.storage });
  assert.equal(debug.load().boatLevel, 1); assert.equal(debug.save({ ...initial, boatLevel: 4, caughtCount: 30 }), false); assert.equal(debug.reset(), false);
  assert.equal(mem.values.get(SAVE_KEY), before); assert.deepEqual(mem.calls(), { reads: 0, writes: 0, removes: 0 });
});
test('corrupt, future and unavailable storage safely fall back; legacy saves remain manual', () => {
  const mem = memory(), store = createProgressionStore({ storage: mem.storage });
  for (const raw of ['{', 'null', '[]', '{"version":9,"caughtCount":50,"boatLevel":5}']) { mem.values.set(SAVE_KEY, raw); assert.deepEqual(store.load(), initial); }
  mem.values.set(SAVE_KEY, JSON.stringify({ caughtCount: 18, log: ['perch', 'unknown', 'koi'] }));
  const old = store.load(); assert.equal(old.boatLevel, 1); assert.equal(old.caughtCount, 18); assert.deepEqual(old.log, ['perch', 'koi']);
  mem.values.set(SAVE_KEY, JSON.stringify({ version: 1, caughtCount: 4, boatLevel: 5, boat: { x: 1e6, z: -1e6 } }));
  const invalid = store.load(); assert.equal(invalid.boatLevel, 1); assert.equal(invalid.boat.x, 24); assert.equal(invalid.boat.z, -24);
  const blocked: StorageLike = { getItem() { throw Error('denied'); }, setItem() { throw Error('quota'); }, removeItem() { throw Error('denied'); } };
  const noStore = createProgressionStore({ storage: blocked }); assert.deepEqual(noStore.load(), initial); assert.equal(noStore.save(initial), false); assert.equal(noStore.reset(), false);
});
