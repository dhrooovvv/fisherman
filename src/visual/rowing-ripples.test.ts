import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRowingRipples } from './rowing-ripples.ts';
import { heightAt } from './ocean-motion.ts';

test('rowing crests stay above water, remain bounded and expire after stopping', () => {
  const scene = new THREE.Scene(), ripples = createRowingRipples(scene);
  let maxOpacity = 0;
  for (let frame = 0; frame < 600; frame++) {
    const t = frame / 60, x = t * 1.2;
    ripples.update(t, { boat: { x, z: 0, vx: 1.2, vz: 0, heading: 0 }, rowing: true, boatLevel: 2,
      oarContacts: [-1, 1].map(side => ({ position: { x, y: 0, z: side * 1.8 }, immersed: Math.sin(t * 4) > 0 })) });
    assert.ok(ripples.stats().active <= 20);
    for (const child of ripples.root.children) {
      const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      if (!mesh.visible) continue;
      maxOpacity = Math.max(maxOpacity, mesh.material.opacity);
      const positions = mesh.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const px = positions.getX(i), py = positions.getY(i), pz = positions.getZ(i);
        assert.ok(Number.isFinite(px + py + pz));
        assert.ok(py - heightAt(px, pz, t) > .035);
      }
    }
  }
  assert.ok(maxOpacity > .55, 'crests retain readable contrast');
  assert.ok(ripples.stats().emitted > 30);
  ripples.update(20, { boat: { x: 12, z: 0, vx: 0, vz: 0, heading: 0 }, rowing: false, boatLevel: 2, oarContacts: [] });
  assert.equal(ripples.stats().active, 0);
  ripples.dispose(); assert.equal(scene.children.length, 0);
});

test('a sustained submerged oar pull continues displacing water', () => {
  const ripples = createRowingRipples(new THREE.Scene());
  for (let frame = 0; frame < 180; frame++) ripples.update(frame / 60, {
    boat: { x: 0, z: 0, vx: .1, vz: 0, heading: 0 }, rowing: true, boatLevel: 1,
    oarContacts: [{ position: { x: 0, y: 0, z: 2 }, immersed: true }],
  });
  assert.ok(ripples.stats().emitted >= 8);
  assert.ok(ripples.stats().active > 0);
  ripples.dispose();
});
