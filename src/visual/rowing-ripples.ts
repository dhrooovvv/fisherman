import * as THREE from 'three';
import { heightAt } from './ocean-motion.ts';

export interface OarContact { position: { x: number; y: number; z: number }; immersed: boolean }
export interface RowingRippleState {
  boat: { x: number; z: number; vx: number; vz: number; heading: number };
  rowing: boolean;
  oarContacts: readonly OarContact[];
  boatLevel: number;
}
const SEGMENTS = 28;
const POOL_SIZE = 20;
const STERN = [1.55, 1.85, 2.35, 2.75, 3.15];
const clamp = THREE.MathUtils.clamp;
interface Pulse {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  positions: Float32Array;
  born: number; life: number; x: number; z: number;
  heading: number; seed: number; wake: boolean; side: number;
}

/** Small world-space surface strokes, independent of the lagoon's water shader.
 * Each oar entry leaves two short, staggered crests. Wake strokes stay behind the stern.
 * All geometry is pooled; nothing is allocated as the boat rows. */
export function createRowingRipples(scene: THREE.Scene) {
  const root = new THREE.Group(); root.name = 'rowing-surface-arcs'; scene.add(root);
  const pulses: Pulse[] = Array.from({ length: POOL_SIZE }, () => {
    const positions = new Float32Array((SEGMENTS + 1) * 2 * 3);
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) { const a = i * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(index);
    const material = new THREE.MeshBasicMaterial({ color: '#eafaff', toneMapped: false, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material); mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 3;
    root.add(mesh);
    return { mesh, positions, born: -100, life: 1, x: 0, z: 0, heading: 0, seed: 0, wake: false, side: 0 };
  });
  let next = 0, serial = 0, lastTime = -1, lastWake = -100, wakeX = 0, wakeZ = 0;
  let lastLevel = -1;
  const wasImmersed = [false, false], lastDip = [-100, -100];
  function emit(t: number, x: number, z: number, heading: number, wake: boolean, side: number) {
    const p = pulses[next++ % POOL_SIZE];
    p.born = t; p.life = wake ? 2.3 : 2.0; p.x = x; p.z = z; p.heading = heading;
    p.seed = ++serial * 2.399963; p.wake = wake; p.side = side; p.mesh.visible = true;
  }
  function clear() {
    for (const p of pulses) { p.born = -100; p.mesh.visible = false; }
    wasImmersed.fill(false); lastDip.fill(-100); lastWake = -100;
  }
  function update(t: number, state: RowingRippleState) {
    if (!Number.isFinite(t)) return;
    if (t < lastTime || state.boatLevel !== lastLevel) clear();
    lastTime = t; lastLevel = state.boatLevel;
    const b = state.boat, speed = Math.hypot(b.vx, b.vz);
    for (let i = 0; i < 2; i++) {
      const contact = state.oarContacts[i];
      const wet = !!contact?.immersed && state.rowing && speed > .08;
      if (wet && (!wasImmersed[i] || t - lastDip[i] > .72) && t - lastDip[i] > .48) {
        lastDip[i] = t;
        // Opposite open ends break the impression of concentric rings.
        const heading = -b.heading + (i ? .4 : Math.PI + .4);
        emit(t, contact.position.x, contact.position.z, heading, false, i);
        // A second, delayed crest reads as displaced water rather than a drawn circle.
        emit(t + .18, contact.position.x, contact.position.z, heading + .12, false, i);
      }
      wasImmersed[i] = wet;
    }
    const distance = Math.hypot(b.x - wakeX, b.z - wakeZ);
    if (speed > .18 && t - lastWake > .48 && (lastWake < 0 || distance > .32)) {
      lastWake = t; wakeX = b.x; wakeZ = b.z;
      const stern = STERN[clamp(Math.round(state.boatLevel) - 1, 0, 4)];
      const x = b.x - Math.cos(b.heading) * stern, z = b.z + Math.sin(b.heading) * stern;
      for (const side of [-1, 1]) emit(t, x, z, -b.heading, true, side);
    }
    for (const p of pulses) {
      const age = t - p.born, progress = age / p.life;
      if (age < 0 || progress >= 1) { p.mesh.visible = false; continue; }
      p.mesh.visible = true;
      const fadeIn = Math.min(1, age / .10), fadeOut = Math.pow(1 - progress, 1.35);
      p.mesh.material.opacity = (p.wake ? .5 : .68) * fadeIn * fadeOut;
      const radius = .12 + age * .43;
      const halfWidth = (p.wake ? .022 : .026) * (1 - progress * .45);
      const ca = Math.cos(p.heading), sa = Math.sin(p.heading);
      for (let i = 0; i <= SEGMENTS; i++) {
        const u = i / SEGMENTS;
        // Narrow tapered ends, never a complete circle. Gentle irregularity is seeded once per entry.
        const taper = Math.pow(Math.sin(u * Math.PI), .55);
        const angle = p.heading + (u - .5) * 2.5;
        const ripple = 1 + .035 * Math.sin(u * 11 + p.seed) + .018 * Math.sin(u * 23 - p.seed);
        for (let edge = 0; edge < 2; edge++) {
          const width = (edge ? 1 : -1) * halfWidth * taper;
          let x: number, z: number;
          if (p.wake) {
            // Two short diverging feather strokes, moving away from the hull with the water.
            const along = -.1 - u * (.9 + age * .24) - age * .12;
            const across = p.side * (.16 + u * .55 + age * .16 + Math.sin(u * 5 + p.seed) * .015) + width;
            x = p.x + along * ca - across * sa; z = p.z + along * sa + across * ca;
          } else {
            const r = radius * ripple + width;
            x = p.x + Math.cos(angle) * r; z = p.z + Math.sin(angle) * r;
          }
          const k = (i * 2 + edge) * 3;
          p.positions[k] = x; p.positions[k + 1] = heightAt(x, z, t) + .04; p.positions[k + 2] = z;
        }
      }
      p.mesh.geometry.attributes.position.needsUpdate = true;
    }
  }
  function dispose() { root.removeFromParent(); for (const p of pulses) { p.mesh.geometry.dispose(); p.mesh.material.dispose(); } }
  return { root, update, dispose, clear, stats: () => ({ active: pulses.filter(p => p.mesh.visible).length, capacity: POOL_SIZE, emitted: serial }) };
}
