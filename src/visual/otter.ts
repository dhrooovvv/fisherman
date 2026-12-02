import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import otterUrl from '../../assets/models/cozy_sea_otter.glb?url';
import { OCEAN_WAVE_GLSL, heightAt, surfaceSlope } from './ocean-motion';
import { createOtterMotion } from './otter-motion';
import type { Ripple } from './water';

export function createOtter(scene: THREE.Scene) {
  const root = new THREE.Group(); root.name = 'otter'; root.scale.setScalar(.58); scene.add(root);
  const motion = createOtterMotion(), geometries = new Set<THREE.BufferGeometry>();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .83 });
  const parts = new Map<string, THREE.Mesh>();
  const rest = new Map<string, THREE.Vector3>();
  let disposed = false, loaded = false, lastRipple = -10;
  const clock = { value: 0 };
  // A faint, broad contact darkening in the existing refraction pass complements
  // the real cast shadow on the floor. No opaque disk or bright foam collar.
  const shadowMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    uniforms: { time: clock },
    vertexShader: `uniform float time;varying vec2 shadowUv;${OCEAN_WAVE_GLSL}
      void main(){shadowUv=uv;vec4 p=modelMatrix*vec4(position,1.);p.y=oceanHeight(p.xz,time)-.055;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `varying vec2 shadowUv;void main(){vec2 p=(shadowUv-.5)*2.;float a=exp(-dot(p,p)*4.)*.18*(1.-smoothstep(.7,1.,length(p)));gl_FragColor=vec4(.008,.038,.033,a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  const shadowGeometry = new THREE.PlaneGeometry(2, 2); shadowGeometry.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial); shadow.name = 'otter-contact-shadow';
  shadow.scale.set(.62, 1, 1.25); shadow.userData.underwater = true; shadow.visible = false; scene.add(shadow);

  const ready = new GLTFLoader().loadAsync(otterUrl).then(gltf => {
    const sourceMaterials = new Set<THREE.Material>();
    gltf.scene.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) sourceMaterials.add(m);
      if (disposed) return;
      const g = o.geometry, colors = g.attributes.color, color = new THREE.Color();
      if (o.name === 'head') {
        // The eyes and their catchlights are part of the supplied head mesh.
        // Morph just those vertices into relaxed slits; keep the muzzle intact.
        const p = g.attributes.position, blink = p.clone();
        for (let i = 0; i < p.count; i++) {
          const r = colors.getX(i), x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          const eyeColor = Math.abs(r - 53 / 255) < .002 || r > .99;
          if (eyeColor && Math.abs(x) > .12 && Math.abs(x) < .26 && y > .21 && z > .275 && z < .42) {
            blink.setXYZ(i, x, y - .012, .348 + (z - .348) * .035);
          }
        }
        g.morphAttributes.position = [blink]; o.updateMorphTargets();
      }
      const linearColors = new Float32Array(colors.count * 3);
      for (let i = 0; i < colors.count; i++) {
        color.setRGB(colors.getX(i), colors.getY(i), colors.getZ(i)).convertSRGBToLinear();
        linearColors.set([color.r, color.g, color.b], i * 3);
      }
      // Left/right limbs share source color accessors; do not convert those twice.
      g.setAttribute('color', new THREE.Float32BufferAttribute(linearColors, 3));
      o.material = material; o.castShadow = true; o.receiveShadow = true;
      parts.set(o.name, o); rest.set(o.name, o.position.clone());
    });
    sourceMaterials.forEach(m => m.dispose());
    if (disposed) { geometries.forEach(g => g.dispose()); return; }
    root.add(gltf.scene); loaded = true; shadow.visible = true;
  }).catch(error => console.warn('Decorative otter could not load', error));

  const ripple: Ripple = { x: 0, z: 0, strength: .12, speed: .20, rings: 1, width: .021, life: 2.1 };
  function update(t: number, boat: { x: number; z: number; vx: number; vz: number; heading: number }, hull: { length: number; beam: number }, seed: number, emit: (r: Ripple, t: number) => void) {
    clock.value = t;
    const p = motion.update(t, boat, hull, seed), slope = surfaceSlope(p.x, p.z, t);
    root.position.set(p.x, heightAt(p.x, p.z, t) + .052 + Math.sin(t * .87) * .009, p.z);
    const c = Math.cos(p.heading), s = Math.sin(p.heading);
    root.rotation.set(-Math.atan(slope.x * s + slope.z * c) * .65 + Math.sin(t * .81) * .018,
      p.heading, Math.atan(slope.x * c - slope.z * s) * .65 + Math.sin(t * .63) * .022, 'YXZ');
    const body = parts.get('body'), head = parts.get('head'), tail = parts.get('tail');
    if (body) body.scale.set(1 + p.breath * .008, 1 + p.breath * .018, 1);
    if (head) { head.position.y = rest.get('head')!.y + p.breath * .004; head.rotation.x = Math.sin(t * .46) * .018; if (head.morphTargetInfluences) head.morphTargetInfluences[0] = p.blink; }
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? 1 : -1, fore = parts.get('forelimb_' + side), hind = parts.get('hindlimb_' + side);
      if (fore) { fore.rotation.z = sign * (.015 + p.paw); fore.rotation.x = p.paw * .5; fore.position.y = rest.get(fore.name)!.y + p.breath * .004; }
      if (hind) { hind.rotation.y = sign * (p.paw * .6); hind.rotation.x = Math.sin(t * 2 + sign) * .045 * p.swimming; }
    }
    if (tail) { tail.rotation.y = p.tail; tail.rotation.x = Math.sin(t * .73) * .025; }
    shadow.position.set(p.x, 0, p.z); shadow.rotation.y = p.heading; shadow.visible = loaded;
    const speed = Math.hypot(p.vx, p.vz);
    if (loaded && t - lastRipple > (speed > .35 ? 1.15 : 3.4)) {
      lastRipple = t;
      ripple.x = p.x - Math.sin(p.heading) * .55; ripple.z = p.z - Math.cos(p.heading) * .55;
      ripple.strength = speed > .35 ? .20 : .10; ripple.speed = speed > .35 ? .26 : .16;
      emit(ripple, t);
    }
  }
  return { root, shadow, ready, update, dispose() {
    disposed = true; root.removeFromParent(); shadow.removeFromParent();
    geometries.forEach(g => g.dispose()); material.dispose(); shadowGeometry.dispose(); shadowMaterial.dispose();
  } };
}
