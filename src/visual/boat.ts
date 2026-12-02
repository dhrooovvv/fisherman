import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { FishingState } from '../game/fishing';
import { raftPose, heightAt } from './ocean-motion';
import { IMPORTED_VESSELS, loadVessel } from './imported-vessels';
import { createEngineExhaust } from './engine-exhaust';
import { createUpgradeMagic } from './upgrade-magic';

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (i: number) => { const n = Math.sin(i * 127.1 + 313.7) * 43758.5453; return n - Math.floor(n); };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* Hull lines. Local space: bow is +x, starboard +z, waterline y=0. */
const LENGTH = 3.7, HALF = LENGTH / 2;
const xAt = (u: number) => -HALF + u * LENGTH;
function halfBeam(u: number) {
  if (u < .42) return .53 + .15 * Math.sin(u / .42 * Math.PI / 2);
  const t = (u - .42) / .58;
  return .68 * Math.pow(Math.max(0, 1 - Math.pow(t, 1.9)), .78);
}
const topAt = (u: number) => .40 + .17 * u * u * u + .05 * Math.pow(1 - u, 3);
const bottomAt = (u: number) => -.17 + .45 * Math.pow(u, 5);
const N_EXP = 2.7;
function section(u: number, s: number, inset = 0) {
  // s in [-1,1]: -1 port gunwale, 0 keel, 1 starboard gunwale (super-ellipse).
  const phi = s * Math.PI / 2, w = Math.max(0, halfBeam(u) - inset), top = topAt(u) - inset * .2, bottom = bottomAt(u) + inset * 1.4;
  const sn = Math.sin(phi), cs = Math.cos(phi);
  const z = w * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / N_EXP);
  const y = top - (top - bottom) * Math.pow(Math.abs(cs), 2 / N_EXP);
  return V(xAt(u), y, z);
}
/** Half-width of the hull where it meets the water, for the foam collar. */
function waterlineHalf(u: number) {
  const top = topAt(u), bottom = bottomAt(u);
  if (bottom >= -.005) return 0;
  const c = Math.pow(top / (top - bottom), N_EXP / 2);
  const phi = Math.acos(Math.min(1, c));
  return halfBeam(u) * Math.pow(Math.sin(phi), 2 / N_EXP);
}

export interface BoatPose { tip: THREE.Vector3; grip: THREE.Vector3; rowing: boolean; hold: THREE.Object3D; bow: THREE.Vector3; lanternWorld: THREE.Vector3; oarContacts: {position:THREE.Vector3;immersed:boolean}[]; footprint:{length:number;beam:number} }

export function createBoat(scene: THREE.Scene) {
  const group = new THREE.Group(); group.name = 'rowboat'; scene.add(group);
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  const geo = <T extends THREE.BufferGeometry>(g: T) => { geometries.add(g); return g; };
  const mat = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial({ roughness: .72, ...o }); materials.add(m); return m; };
  const mesh = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, p = V(), s = V(1, 1, 1)) => { const o = new THREE.Mesh(g, m); o.position.copy(p); o.scale.copy(s); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  const tube = (parent: THREE.Object3D, pts: THREE.Vector3[], r: number, m: THREE.Material, seg = 24, closed = false, radial = 8) => mesh(parent, geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), seg, r, radial, closed)), m);
  function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = false) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; textures.add(t); return t;
  }

  // Warm painted planking: strakes along the hull, soft grain, dark seams.
  const planks = canvasTexture(1024, 256, c => {
    const strakes = 7;
    for (let i = 0; i < strakes; i++) {
      const y0 = i * 256 / strakes, tone = [208, 196, 214, 200, 190, 210, 202][i];
      c.fillStyle = `rgb(${tone},${Math.round(tone * .74)},${Math.round(tone * .47)})`; c.fillRect(0, y0, 1024, 256 / strakes);
      for (let k = 0; k < 26; k++) {
        const yy = y0 + rnd(i * 40 + k) * 256 / strakes; c.strokeStyle = `rgba(120,78,40,${.05 + rnd(k + i) * .08})`; c.lineWidth = .6 + rnd(k * 3 + i) * 1.4;
        c.beginPath(); c.moveTo(0, yy); for (let x = 0; x <= 1024; x += 16) c.lineTo(x, yy + Math.sin(x * .01 + k) * 1.4); c.stroke();
      }
      c.fillStyle = 'rgba(92,58,30,.55)'; c.fillRect(0, y0, 1024, 2.2);
    }
  });
  const seatTex = canvasTexture(256, 256, c => {
    c.fillStyle = '#d6a668'; c.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 40; k++) { const y = rnd(k + 7) * 256; c.strokeStyle = `rgba(130,84,44,${.06 + rnd(k) * .1})`; c.lineWidth = 1 + rnd(k + 3) * 2; c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= 256; x += 8) c.lineTo(x, y + Math.sin(x * .03 + k) * 1.5); c.stroke(); }
  }, true);

  const wood = mat({ map: planks, roughness: .78, side: THREE.BackSide });
  const seatWood = mat({ map: seatTex, color: '#f1d2a4', roughness: .74 });
  const darkWood = mat({ color: '#a97646', roughness: .8 });
  const rail = mat({ color: '#e0492b', roughness: .55 });
  const hullPaint = mat({ vertexColors: true, roughness: .5 });

  // Hull shells (outer painted, inner planked) from one parametric surface.
  function hullGeometry(inset: number, painted: boolean) {
    const M = 56, Nn = 28, pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const red = new THREE.Color('#c63f2a'), cream = new THREE.Color('#f3e7cf'), boot = new THREE.Color('#f6f1e3'), deep = new THREE.Color('#8f3326');
    for (let i = 0; i <= M; i++) {
      const u = i / M;
      for (let j = 0; j <= Nn; j++) {
        const s = j / Nn * 2 - 1, p = section(u, s, inset); pos.push(p.x, p.y, p.z); uv.push(u * 3.2, (p.y + .2) / .8);
        if (painted) {
          const top = topAt(u); let c = red.clone();
          if (p.y > top - .15 && p.y < top - .085) c = cream.clone();
          if (p.y < .055 && p.y > -.015) c = boot.clone();
          if (p.y <= -.015) c = deep.clone();
          col.push(c.r, c.g, c.b);
        }
      }
    }
    for (let i = 0; i < M; i++) for (let j = 0; j < Nn; j++) { const a = i * (Nn + 1) + j, b = a + Nn + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (painted) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // Orient outward: the starboard mid-ship normal must point +z.
    const mid = Math.round(M * .45) * (Nn + 1) + Math.round(Nn * .85);
    if (g.attributes.normal.getZ(mid) < 0) { const ix = g.index!.array as unknown as number[]; for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; } g.index!.needsUpdate = true; g.computeVertexNormals(); }
    return geo(g);
  }
  mesh(group, hullGeometry(0, true), hullPaint);
  mesh(group, hullGeometry(.045, false), wood);
  // Transom: flat stern board, painted outside, planked inside.
  {
    const pts: THREE.Vector3[] = []; for (let j = 0; j <= 28; j++) pts.push(section(0, j / 28 * 2 - 1));
    const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(p.z, p.y)));
    const g = geo(new THREE.ShapeGeometry(shape, 8)); g.rotateY(-Math.PI / 2); g.translate(xAt(0) + .002, 0, 0);
    mesh(group, g, mat({ color: '#c63f2a', roughness: .5, side: THREE.FrontSide }));
    const inner = geo(g.clone()); inner.translate(.04, 0, 0); mesh(group, inner, mat({ map: planks, roughness: .8, side: THREE.BackSide }));
  }
  // Gunwale rail: one closed loop along the sheer and across the transom.
  {
    const loop: THREE.Vector3[] = [];
    for (let i = 0; i <= 30; i++) { const u = i / 30 * .985; loop.push(section(u, 1)); }
    for (let i = 30; i >= 0; i--) { const u = i / 30 * .985; loop.push(section(u, -1)); }
    const g = geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop, true, 'centripetal'), 160, .045, 8, true)); g.scale(1, 1.05, 1);
    mesh(group, g, rail);
    // Inwale: a second darker strip just inside, gives the rim its painted thickness.
    const inside = loop.map((p, i) => { const u = i <= 30 ? i / 30 * .985 : (61 - i - 1) / 30 * .985; const q = section(Math.max(0, Math.min(.97, u)), Math.sign(p.z) || 1, .06); q.y = p.y - .035; return q; });
    mesh(group, geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(inside, true, 'centripetal'), 160, .026, 6, true)), mat({ color: '#b8402a', roughness: .6 }));
  }
  // Ribs, floorboards, thwarts and the little foredeck.
  for (let k = 0; k < 7; k++) {
    const u = .1 + k * .11, pts: THREE.Vector3[] = [];
    for (let j = 0; j <= 12; j++) pts.push(section(u, j / 12 * 2 - 1, .06));
    tube(group, pts, .018, darkWood, 24, false, 5);
  }
  const slat = geo(new RoundedBoxGeometry(1, 1, 1, 2, .2));
  for (let k = -2; k <= 2; k++) {
    const len = 1.9 - Math.abs(k) * .28;
    mesh(group, slat, seatWood, V(-.25, -.07 + Math.abs(k) * .025, k * .13), V(len, .035, .1));
  }
  const thwart = (u: number, depth: number, y: number) => {
    const w = halfBeam(u) * 2 - .1;
    mesh(group, geo(new RoundedBoxGeometry(depth, .06, w, 2, .02)), seatWood, V(xAt(u), y, 0));
    for (const s of [-1, 1]) mesh(group, slat, darkWood, V(xAt(u), y - .1, s * (w / 2 - .05)), V(depth * .8, .16, .05));
  };
  thwart(.1, .5, .24); thwart(.47, .3, .22); thwart(.76, .26, .27);
  {
    const tri = new THREE.Shape(); const u0 = .9; tri.moveTo(xAt(u0), -halfBeam(u0) + .06); tri.lineTo(xAt(.985), 0); tri.lineTo(xAt(u0), halfBeam(u0) - .06); tri.closePath();
    const g = geo(new THREE.ExtrudeGeometry(tri, { depth: .04, bevelEnabled: false })); g.rotateX(Math.PI / 2); g.translate(0, topAt(.93) - .03, 0);
    mesh(group, g, seatWood);
  }
  // Props: lantern on a crook, red buoy, rope coil, a little basket.
  const iron = mat({ color: '#2d2b29', roughness: .5, metalness: .3 });
  const brass = mat({ color: '#e0b13e', roughness: .35, metalness: .4 });
  const glass = mat({ color: '#ffe6a3', emissive: new THREE.Color('#ffb648'), emissiveIntensity: .25, roughness: .2 });
  const lanternRoot = new THREE.Group(); lanternRoot.position.set(xAt(.94), topAt(.94), 0); group.add(lanternRoot);
  tube(lanternRoot, [V(0, 0, 0), V(0, .35, 0), V(-.02, .62, 0), V(.08, .72, 0), V(.2, .66, 0)], .018, iron, 20);
  const lantern = new THREE.Group(); lantern.position.set(.2, .5, 0); lanternRoot.add(lantern);
  mesh(lantern, geo(new THREE.CylinderGeometry(.075, .085, .16, 12)), glass, V(0, 0, 0));
  mesh(lantern, geo(new THREE.ConeGeometry(.095, .08, 12)), brass, V(0, .12, 0));
  mesh(lantern, geo(new THREE.CylinderGeometry(.09, .09, .03, 12)), brass, V(0, -.09, 0));
  for (let k = 0; k < 4; k++) { const a = k / 4 * TAU; mesh(lantern, geo(new THREE.BoxGeometry(.012, .16, .012)), brass, V(Math.cos(a) * .08, 0, Math.sin(a) * .08)); }
  const buoy = new THREE.Group(); buoy.position.set(xAt(.8), topAt(.8) + .06, halfBeam(.8) - .06); group.add(buoy);
  mesh(buoy, geo(new THREE.SphereGeometry(.1, 18, 14)), mat({ color: '#d8392a', roughness: .35 }));
  mesh(buoy, geo(new THREE.CylinderGeometry(.015, .015, .14, 6)), mat({ color: '#f0c33c' }), V(0, .12, 0));
  const ropeMat = mat({ color: '#efe3c6', roughness: .9 });
  for (let k = 0; k < 4; k++) { const t = mesh(group, geo(new THREE.TorusGeometry(.13 - k * .022, .022, 6, 28)), ropeMat, V(xAt(.76) + .01, .31 + k * .012, -.18)); t.rotation.x = Math.PI / 2; }
  const basket = new THREE.Group(); basket.position.set(xAt(.35), -.02, .3); group.add(basket);
  const wicker = canvasTexture(128, 64, c => { c.fillStyle = '#d3ab63'; c.fillRect(0, 0, 128, 64); c.strokeStyle = '#a17738'; for (let y = 0; y < 64; y += 8) { c.beginPath(); c.moveTo(0, y); c.lineTo(128, y); c.stroke(); } for (let x = 0; x < 128; x += 10) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 64); c.stroke(); } }, true);
  mesh(basket, geo(new THREE.CylinderGeometry(.17, .14, .28, 18, 1, true)), mat({ map: wicker, side: THREE.DoubleSide, roughness: .9 }), V(0, .14, 0));
  mesh(basket, geo(new THREE.CircleGeometry(.14, 18).rotateX(-Math.PI / 2)), mat({ color: '#8f6a33' }), V(0, .02, 0));
  const baitTin = mesh(basket, geo(new THREE.CylinderGeometry(.06, .06, .05, 12)), mat({ color: '#f0c33c', roughness: .4 }), V(.04, .26, 0)); baitTin.rotation.z = .5;

  // Batch the static pieces into one draw per material.
  {
    group.updateMatrixWorld(true);
    const inverse = group.matrixWorld.clone().invert(), byMat = new Map<THREE.Material, THREE.Mesh[]>();
    group.traverse(o => { if (o instanceof THREE.Mesh && !Array.isArray(o.material) && o.material !== glass) { const l = byMat.get(o.material) ?? []; l.push(o); byMat.set(o.material, l); } });
    for (const [m, list] of byMat) {
      if (list.length < 2) continue;
      const parts = list.map(o => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld)); return g; });
      const keys = Object.keys(parts[0].attributes); if (parts.some(p => Object.keys(p.attributes).length !== keys.length || keys.some(k => !p.attributes[k]))) { parts.forEach(p => p.dispose()); continue; }
      const merged = mergeGeometries(parts, false); parts.forEach(p => p.dispose()); if (!merged) continue;
      list.forEach(o => o.removeFromParent()); mesh(group, geo(merged), m);
    }
  }

  // The original rowboat is preserved verbatim; its rigid pieces retain identity transforms.
  const rowboatShell = new THREE.Group(); rowboatShell.name='vessel-2-rowboat';
  [...group.children].forEach(child=>rowboatShell.add(child));group.add(rowboatShell);
  const vessels:THREE.Group[]=[];
  const specs=[
    {length:3.1,beam:2,deck:.10,seat:.37,personX:-.11,lockX:0,lockY:.41,lockZ:.94,oarScale:1},
    {length:3.7,beam:1.36,deck:-.07,seat:.25,personX:xAt(.47),lockX:xAt(.5),lockY:topAt(.5)+.03,lockZ:halfBeam(.5)+.02,oarScale:1},
    {length:4.5,beam:1.7,deck:.05,seat:.35,personX:.12,lockX:.22,lockY:.46,lockZ:.84,oarScale:1.08},
    {length:5.3,beam:2.15,deck:.19,seat:.49,personX:.35,lockX:.44,lockY:.52,lockZ:1.05,oarScale:1.2},
    {length:6.3,beam:2.6,deck:.26,seat:.56,personX:.48,lockX:.57,lockY:.58,lockZ:1.28,oarScale:1.4},
  ];
  const cream=mat({color:'#f1e2c5'}),blue=mat({color:'#436b7b',roughness:.65}),trim=mat({color:'#c7472d',roughness:.58});
  const windowMat=mat({color:'#79a6ae',roughness:.27,metalness:.07});
  const sailMat=mat({color:'#f3e8cb',roughness:.95,side:THREE.DoubleSide});
  const ironwork=mat({color:'#4a5149',roughness:.62,metalness:.15});
  // Each upgrade has a distinct timber and cloth palette, all painted locally.
  const palettes = [
    { deck:'#c49a63', grain:'#85613f', accent:'#72917b', cloth:'#eee1bb' },
    { deck:'#dfa873', grain:'#a56842', accent:'#b94f3e', cloth:'#f3dfbb' },
    { deck:'#ba7950', grain:'#784a35', accent:'#397e81', cloth:'#f1e6c9' },
    { deck:'#e0bc87', grain:'#997340', accent:'#cd9650', cloth:'#faf0d6' },
    { deck:'#94705a', grain:'#5d443a', accent:'#c56e56', cloth:'#e8ddc2' },
  ];
  const deckMats = palettes.map((p, level) => {
    const map = canvasTexture(256, 128, c => {
      c.fillStyle=p.deck;c.fillRect(0,0,256,128);
      for(let i=0;i<55;i++){
        const y=rnd(i+level*90)*128;
        c.strokeStyle=i%3?'rgba(72,44,25,.10)':'rgba(255,239,204,.18)';c.lineWidth=.6+rnd(i+2);
        c.beginPath();c.moveTo(0,y);for(let x=0;x<=256;x+=16)c.lineTo(x,y+Math.sin(x*.025+i)*1.3);c.stroke();
      }
      c.strokeStyle=p.grain;c.globalAlpha=.35;c.lineWidth=1;c.strokeRect(1,1,254,126);
      for(const x of [10,246]){c.fillStyle=p.grain;c.beginPath();c.arc(x,9,1.6,0,TAU);c.fill();}
    });
    return mat({map,roughness:.82});
  });
  const accents=palettes.map(p=>mat({color:p.accent,roughness:.78}));
  const fabrics=palettes.map(p=>mat({map:canvasTexture(128,128,c=>{
    c.fillStyle=p.cloth;c.fillRect(0,0,128,128);c.fillStyle=p.accent;
    for(let x=8;x<128;x+=28){c.fillRect(x,0,10,128);c.fillRect(x+13,0,2,128);}
    c.fillStyle='rgba(255,255,255,.13)';for(let y=0;y<128;y+=4)c.fillRect(0,y,128,1);
  }),roughness:1}));
  function beam(parent:THREE.Object3D,a:THREE.Vector3,b:THREE.Vector3,r:number,m:THREE.Material){
    const o=mesh(parent,geo(new THREE.CylinderGeometry(r,r,a.distanceTo(b),10)),m,a.clone().add(b).multiplyScalar(.5));
    o.quaternion.setFromUnitVectors(V(0,1,0),b.clone().sub(a).normalize());return o;
  }
  function ropeCoil(parent:THREE.Object3D,x:number,y:number,z:number){
    for(let k=0;k<4;k++){const ring=mesh(parent,geo(new THREE.TorusGeometry(.15-k*.026,.018,6,28)),ropeMat,V(x,y+k*.01,z));ring.rotation.x=Math.PI/2;}
  }
  function cabin(parent:THREE.Object3D,x:number,deck:number,width:number,level:number){
    mesh(parent,geo(new RoundedBoxGeometry(1.25,1.05,width,3,.055)),cream,V(x,deck+.53,0));
    mesh(parent,geo(new RoundedBoxGeometry(1.45,.1,width+.16,3,.04)),accents[level-1],V(x,deck+1.1,0));
    // Windows sit on each side of a cream wooden wheelhouse, with narrow frames.
    for(const sign of [-1,1])for(const off of [-.3,.3]){
      mesh(parent,geo(new RoundedBoxGeometry(.42,.39,.025,2,.035)),darkWood,V(x+off,deck+.75,sign*(width/2+.015)));
      mesh(parent,geo(new RoundedBoxGeometry(.35,.31,.028,2,.025)),windowMat,V(x+off,deck+.75,sign*(width/2+.031)));
      // Cloth curtains, a central mullion and a warm brass porch fitting.
      for(const edge of [-1,1])mesh(parent,geo(new RoundedBoxGeometry(.065,.29,.018,2,.01)),fabrics[level-1],V(x+off+edge*.135,deck+.75,sign*(width/2+.049)));
      mesh(parent,geo(new THREE.BoxGeometry(.018,.31,.022)),cream,V(x+off,deck+.75,sign*(width/2+.051)));
    }
    mesh(parent,geo(new RoundedBoxGeometry(.028,.39,width*.65,2,.03)),windowMat,V(x+.639,deck+.76,0));
    mesh(parent,geo(new RoundedBoxGeometry(.035,.68,.38,2,.025)),darkWood,V(x-.638,deck+.35,.1));
    mesh(parent,geo(new THREE.SphereGeometry(.025,8,6)),brass,V(x-.666,deck+.36,.22));
    // Painted edging, timber sills and a small skylight finish the wheelhouse.
    for(const side of [-1,1]){
      mesh(parent,geo(new RoundedBoxGeometry(1.38,.045,.035,2,.012)),cream,V(x,deck+1.155,side*(width/2+.065)));
      mesh(parent,geo(new RoundedBoxGeometry(1.18,.035,.045,2,.012)),darkWood,V(x,deck+.5,side*(width/2+.025)));
    }
    mesh(parent,geo(new RoundedBoxGeometry(.48,.045,.38,2,.018)),cream,V(x+.24,deck+1.17,0));
    mesh(parent,geo(new RoundedBoxGeometry(.37,.018,.27,2,.012)),windowMat,V(x+.24,deck+1.2,0));
    beam(parent,V(x-.26,deck+1.14,0),V(x-.26,deck+1.63,0),.055,ironwork);
    mesh(parent,geo(new THREE.CylinderGeometry(.09,.09,.04,10)),ironwork,V(x-.26,deck+1.65,0));
  }
  for(let level=1;level<=5;level++){
    if(level===2){vessels.push(rowboatShell);continue;}
    const shell=new THREE.Group();shell.name=`vessel-${level}`;shell.visible=false;group.add(shell);vessels.push(shell);
    const sp=specs[level-1],sx=sp.length/LENGTH,sz=sp.beam/1.36;
    if(level===1){
      // A small rope-bound wooden raft, sitting low with two partly submerged runners.
      for(const z of [-.64,.64])mesh(shell,geo(new RoundedBoxGeometry(3.12,.22,.18,3,.04)),darkWood,V(0,-.035,z));
      for(let j=0;j<9;j++)mesh(shell,geo(new RoundedBoxGeometry(3.1-rnd(j)*.09,.13,.21,3,.025)),deckMats[0],V((rnd(j+3)-.5)*.08,.1,(j-4)*.23));
      for(const x of [-1.13,1.13])for(const d of [-.025,.025])tube(shell,[V(x+d,.18,-1.05),V(x+d,.19,1.05),V(x+d,-.14,1.06),V(x+d,-.15,-1.06),V(x+d,.18,-1.05)],.018,ropeMat,40,true,6);
    }else{
      // Reuse the handcrafted hull lines, with independent meshes and materials.
      const outer=hullGeometry(0,true),color=outer.attributes.color;
      const mainColor=new THREE.Color(level===3?'#ad7547':level===4?'#4b7f87':'#355b72');
      const pale=new THREE.Color('#efe3c8'),under=new THREE.Color(level===3?'#805335':'#324448');
      for(let j=0;j<color.count;j++){
        const y=outer.attributes.position.getY(j),c=y<-.015?under:y>.21&&y<.32?pale:mainColor;
        color.setXYZ(j,c.r,c.g,c.b);
      }
      mesh(shell,outer,hullPaint,V(),V(sx,level===3?1.08:1.3,sz));
      mesh(shell,hullGeometry(.045,false),wood,V(),V(sx,level===3?1.08:1.3,sz));
      // Planked stern closes the open parametric shell.
      mesh(shell,geo(new RoundedBoxGeometry(.09,.53,sp.beam*.76,3,.035)),level===3?seatWood:blue,V(-sp.length/2+.04,.18,0));
      const loop:THREE.Vector3[]=[];
      for(let j=0;j<=36;j++){const p=section(j/36*.985,1);loop.push(V(p.x*sx,p.y*(level===3?1.08:1.3),p.z*sz));}
      for(let j=36;j>=0;j--){const p=section(j/36*.985,-1);loop.push(V(p.x*sx,p.y*(level===3?1.08:1.3),p.z*sz));}
      tube(shell,loop,.044,level===3?darkWood:cream,140,true);
      for(let j=-4;j<=4;j++){
        const z=j*sp.beam*.087,len=sp.length*(.69-Math.abs(j)*.035);
        mesh(shell,geo(new RoundedBoxGeometry(len,.055,sp.beam*.077,2,.015)),deckMats[level-1],V(-.28,sp.deck,z));
      }
    }
    // Fastening heads and mooring cleats keep the new decks visibly handcrafted.
    for(const sign of [-1,1]){
      const x=level===1?1.12:sp.length*.29,z=sign*sp.beam*.27;
      for(const end of [-1,1])mesh(shell,geo(new THREE.CylinderGeometry(.016,.016,.012,8)),ironwork,V(end*x,sp.deck+.075,z));
      if(level>1){
        beam(shell,V(x,.44,z),V(x,.5,z),.022,brass);
        beam(shell,V(x-.09,.5,z),V(x+.09,.5,z),.018,brass);
      }
    }
    // Seats and small familiar fittings retain the rowboat's wood-and-rope vocabulary.
    mesh(shell,geo(new RoundedBoxGeometry(.36,.07,sp.beam*.78,2,.02)),seatWood,V(sp.personX,sp.seat-.04,0));
    for(const sign of [-1,1])mesh(shell,geo(new RoundedBoxGeometry(.25,sp.seat-sp.deck,.06,2,.015)),darkWood,V(sp.personX,(sp.seat+sp.deck)/2-.05,sign*sp.beam*.33));
    ropeCoil(shell,sp.length*.31,sp.deck+.06,-sp.beam*.19);
    const box=mesh(shell,geo(new RoundedBoxGeometry(.38,.28,.3,3,.025)),seatWood,V(-sp.length*.3,sp.deck+.16,sp.beam*.18));
    for(const dz of [-.09,.09])mesh(shell,geo(new THREE.BoxGeometry(.385,.025,.025)),darkWood,V(box.position.x,sp.deck+.31,box.position.z+dz));
    // Compact bow lantern, shared palette and size with the existing rowboat.
    const lx=sp.length*.4,ly=level===1?.24:.62;
    beam(shell,V(lx,ly,0),V(lx,ly+.43,0),.015,iron);
    mesh(shell,geo(new THREE.CylinderGeometry(.075,.085,.16,12)),glass,V(lx,ly+.4,0));
    mesh(shell,geo(new THREE.ConeGeometry(.095,.08,12)),brass,V(lx,ly+.52,0));
    if(level===3){
      const mastX=-.73;beam(shell,V(mastX,.08,0),V(mastX,2.75,0),.045,darkWood);
      beam(shell,V(mastX,.85,0),V(-1.98,.85,0),.035,darkWood);
      const g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute([mastX-.04,2.62,0,-1.98,.91,0,mastX-.04,.91,0,-1.18,1.35,.14],3));
      g.setIndex([0,1,3,1,2,3,2,0,3]);g.computeVertexNormals();mesh(shell,geo(g),sailMat);
      for(const edge of [[V(mastX-.04,2.62,0),V(-1.98,.91,0)],[V(-1.98,.91,0),V(mastX-.04,.91,0)]])tube(shell,edge,.01,ropeMat,12);
      tube(shell,[V(mastX,2.63,0),V(1.65,.45,0)],.009,ropeMat,10);
      tube(shell,[V(-1.48,1.59,.025),V(-1.12,1.58,.12),V(mastX-.045,1.58,.025)],.006,ropeMat,16);
      for(let j=0;j<3;j++)tube(shell,[V(-1.75+j*.32,.94,.02),V(-1.74+j*.32,.82,.04)],.007,ropeMat,4);
      const pennant=new THREE.BufferGeometry();pennant.setAttribute('position',new THREE.Float32BufferAttribute([mastX,2.72,0,mastX-.43,2.65,.045,mastX,2.55,0],3));pennant.computeVertexNormals();
      mesh(shell,geo(pennant),mat({color:'#ba583b',side:THREE.DoubleSide,roughness:.9}));
    }
    if(level>=4){
      cabin(shell,-1.35,sp.deck+.04,level===4?1.15:1.45,level);
      // Low side rails leave the fishing position open and readable.
      for(const sign of [-1,1]){
        const zz=sign*sp.beam*.43;
        for(const xx of [1.1,1.65,2.05])if(xx<sp.length*.44)beam(shell,V(xx,.48,zz),V(xx,.77,zz),.016,ironwork);
        tube(shell,[V(.95,.77,zz),V(sp.length*.4,.77,zz*.65)],.018,cream,12);
        const ring=mesh(shell,geo(new THREE.TorusGeometry(.16,.045,8,24)),trim,V(-1.5,sp.deck+.6,sign*(level===4?.61:.76)));ring.rotation.x=Math.PI/2;
      }
    }
    if(level===5){
      // A working trawler: stern gantry, winch drum and a furled net.
      for(const sign of [-1,1])beam(shell,V(-2.48,.42,sign*.91),V(-2.48,2.32,sign*.91),.043,ironwork);
      beam(shell,V(-2.48,2.32,-.91),V(-2.48,2.32,.91),.05,ironwork);
      beam(shell,V(-2.48,2.32,0),V(-3.02,1.85,0),.03,ironwork);
      for(const sign of [-1,1])tube(shell,[V(-2.48,2.24,sign*.84),V(-2.45,1.25,sign*.65)],.013,ropeMat,12);
      const drum=mesh(shell,geo(new THREE.CylinderGeometry(.25,.25,1.15,16)),darkWood,V(-2.35,.69,0));drum.rotation.x=Math.PI/2;
      for(let j=0;j<12;j++){const ring=mesh(shell,geo(new THREE.TorusGeometry(.26,.013,5,20)),ropeMat,V(-2.35,.69,-.52+j*.095));}
      for(const sign of [-1,1]){const buoy=mesh(shell,geo(new THREE.SphereGeometry(.13,14,10)),trim,V(-2.55,.82,sign*.85));}
      beam(shell,V(-1.3,sp.deck+1.2,.15),V(-1.3,2.5,.15),.018,ironwork);
      beam(shell,V(-1.55,2.4,.15),V(-1.05,2.4,.15),.018,ironwork);
    }
  }

  // Small personal belongings make the vessels feel lived in. These are rigid
  // fittings in each vessel's local frame, batched separately from animated parts.
  rowboatShell.traverse(o=>{if(o instanceof THREE.Mesh&&o.material===seatWood)o.material=deckMats[1];});
  const enamel=mat({color:'#f7eed7',roughness:.4}),tea=mat({color:'#624331',roughness:.4});
  const leather=mat({color:'#986246',roughness:.92});
  const leaf=mat({color:'#66815c',roughness:.95}),terracotta=mat({color:'#b9684e',roughness:.9});
  function mug(parent:THREE.Object3D,x:number,y:number,z:number,accent:THREE.Material){
    mesh(parent,geo(new THREE.CylinderGeometry(.065,.055,.105,12)),enamel,V(x,y+.052,z));
    mesh(parent,geo(new THREE.CircleGeometry(.052,12).rotateX(-Math.PI/2)),tea,V(x,y+.107,z));
    const handle=mesh(parent,geo(new THREE.TorusGeometry(.039,.012,5,12)),accent,V(x+.068,y+.06,z));handle.rotation.y=Math.PI/2;
    mesh(parent,geo(new THREE.TorusGeometry(.06,.008,5,16)),accent,V(x,y+.108,z)).rotation.x=Math.PI/2;
  }
  function cushion(parent:THREE.Object3D,x:number,y:number,z:number,w:number,d:number,level:number){
    mesh(parent,geo(new RoundedBoxGeometry(w,.085,d,3,.035)),fabrics[level-1],V(x,y+.043,z));
    const pts=[V(x-w/2+.03,y+.05,z-d/2+.02),V(x+w/2-.03,y+.05,z-d/2+.02),V(x+w/2-.03,y+.05,z+d/2-.02),V(x-w/2+.03,y+.05,z+d/2-.02)];
    tube(parent,pts,.006,ropeMat,24,true,4);
  }
  function storage(parent:THREE.Object3D,x:number,y:number,z:number,level:number){
    mesh(parent,geo(new RoundedBoxGeometry(.42,.22,.29,2,.025)),accents[level-1],V(x,y+.11,z));
    mesh(parent,geo(new RoundedBoxGeometry(.44,.045,.31,2,.015)),cream,V(x,y+.24,z));
    mesh(parent,geo(new THREE.BoxGeometry(.045,.055,.012)),brass,V(x+.13,y+.205,z+.15));
    tube(parent,[V(x-.08,y+.27,z),V(x-.06,y+.32,z),V(x+.06,y+.32,z),V(x+.08,y+.27,z)],.012,leather,10);
  }
  for(let level=1;level<=5;level++){
    const shell=vessels[level-1],sp=specs[level-1],detail=new THREE.Group();detail.name=`cozy-fittings-${level}`;shell.add(detail);
    const accent=accents[level-1],deck=sp.deck+(level===1?.072:.035);
    // A cushion at the free end of the seat; keep the fisherman's pose unchanged.
    cushion(detail,sp.personX,sp.seat+.003,-sp.beam*.22,.29,sp.beam*.23,level);
    if(level===1){
      // A hand-rolled picnic blanket and leather straps on the starter raft.
      const roll=mesh(detail,geo(new THREE.CylinderGeometry(.105,.105,.57,14)),fabrics[0],V(-1.05,deck+.11,-.49));roll.rotation.x=Math.PI/2;
      for(const z of [-.68,-.30]){const strap=mesh(detail,geo(new THREE.TorusGeometry(.11,.012,5,16)),leather,V(-1.05,deck+.11,z));}
      storage(detail,.68,deck,.52,level);mug(detail,.98,deck,.19,accent);
      // Two repaired planks emphasize its humble handmade origin.
      for(const z of [-.7,.69])mesh(detail,geo(new RoundedBoxGeometry(.30,.018,.15,2,.01)),darkWood,V(-.4,deck+.004,z));
    }else{
      // A low woven runner with a contrasting hem on the open bow deck.
      const rugX=level===2?.44:level===3?.71:1.06;
      mesh(detail,geo(new RoundedBoxGeometry(.64,.018,sp.beam*.32,2,.008)),fabrics[level-1],V(rugX,deck+.005,0));
      for(const end of [-1,1])mesh(detail,geo(new THREE.BoxGeometry(.025,.02,sp.beam*.32)),accent,V(rugX+end*.29,deck+.009,0));
      storage(detail,level===2?-.95:level===3?-1.52:.84,level===2?.27:deck,sp.beam*.23,level);
      mug(detail,level===2?-.04:sp.personX+.1,sp.seat+.005,-sp.beam*.33,accent);
      // A narrow painted cove stripe follows the hull rather than a straight box.
      for(const sign of [-1,1]){
        const pts:THREE.Vector3[]=[];
        for(let i=0;i<=40;i++){
          const u=i/40*.975,p=section(u,sign*.92);
          pts.push(V(p.x*sp.length/LENGTH,p.y*(level===2?1:level===3?1.08:1.3)+.012,p.z*sp.beam/1.36));
        }
        tube(detail,pts,.014,accent,60,false,5);
      }
    }
    if(level===3){
      // Chart and brass compass rest on the existing aft wooden crate.
      const chartY=sp.deck+.306;
      mesh(detail,geo(new RoundedBoxGeometry(.32,.012,.23,2,.005)),cream,V(-1.35,chartY,.31));
      for(let i=0;i<3;i++)beam(detail,V(-1.48,chartY+.008,.23+i*.065),V(-1.26,chartY+.008,.25+i*.065),.003,accent);
      mesh(detail,geo(new THREE.CylinderGeometry(.047,.047,.018,12)),brass,V(-1.26,chartY+.02,.35));
    }
    if(level>=4){
      // A potted succulent and striped pad on the wheelhouse roof.
      const roof=sp.deck+1.205,pz=level===4?.34:.48;
      cushion(detail,-1.63,roof,-.25,.42,.29,level);
      mesh(detail,geo(new THREE.CylinderGeometry(.105,.075,.15,10)),terracotta,V(-1.04,roof+.075,pz));
      for(let i=0;i<5;i++){
        const a=i*TAU/5;
        const petal=mesh(detail,geo(new THREE.SphereGeometry(1,8,6)),leaf,V(-1.04+Math.cos(a)*.06,roof+.19,pz+Math.sin(a)*.06),V(.035,.10,.035));petal.rotation.set(Math.sin(a)*.45,0,-Math.cos(a)*.45);
      }
      mug(detail,-1.04,roof,-.40,accent);
      // Cream ventilation slats add scale to the wheelhouse sides.
      for(const sign of [-1,1])for(let i=0;i<4;i++)mesh(detail,geo(new THREE.BoxGeometry(.21,.018,.02)),accent,V(-1.72,sp.deck+.36+i*.045,sign*(level===4?.589:.739)));
    }
    if(level===5){
      // The last upgrade earns a tidy insulated catch box and a brass deck hatch.
      storage(detail,1.35,deck,-.68,level);
      mesh(detail,geo(new RoundedBoxGeometry(.56,.025,.42,2,.015)),accent,V(1.67,deck,0));
      for(const sign of [-1,1])mesh(detail,geo(new THREE.BoxGeometry(.05,.012,.09)),brass,V(1.67+sign*.19,deck+.02,.12));
      mesh(detail,geo(new THREE.TorusGeometry(.055,.012,5,14)),brass,V(1.67,deck+.024,0)).rotation.x=Math.PI/2;
    }
    // Batch only these decorative pieces: no changes to rigging or animations.
    detail.updateWorldMatrix(true,true);
    const inverse=detail.matrixWorld.clone().invert(),batches=new Map<THREE.Material,THREE.Mesh[]>();
    detail.traverse(o=>{if(o instanceof THREE.Mesh&&!Array.isArray(o.material)){const list=batches.get(o.material)??[];list.push(o);batches.set(o.material,list);}});
    for(const [material,list] of batches){
      if(list.length<2)continue;
      const parts=list.map(o=>{const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,o.matrixWorld));return g;});
      const merged=mergeGeometries(parts,false);parts.forEach(g=>g.dispose());
      if(merged){list.forEach(o=>o.removeFromParent());mesh(detail,geo(merged),material);}
    }
  }

  // ---- Fisherman ----
  const person = new THREE.Group(); person.position.set(xAt(.47), .25, 0); group.add(person);
  const skin = mat({ color: '#eab48a', roughness: .65 });
  const denim = mat({ color: '#3f5f97', roughness: .8 });
  const bootMat = mat({ color: '#5d3e28', roughness: .7 });
  const shirtTex = canvasTexture(64, 64, c => { c.fillStyle = '#f3ecdc'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#5e6f8e'; for (let y = 0; y < 64; y += 8) c.fillRect(0, y, 64, 2.5); }, true);
  shirtTex.repeat.set(1, 3);
  const shirt = mat({ map: shirtTex, roughness: .85 });
  const scarf = mat({ color: '#f1bd2c', roughness: .7 });
  const strawTex = canvasTexture(256, 256, c => {
    c.fillStyle = '#e8c27a'; c.fillRect(0, 0, 256, 256);
    for (let r = 4; r < 182; r += 5) { c.strokeStyle = r % 10 ? 'rgba(170,122,52,.35)' : 'rgba(255,236,180,.45)'; c.lineWidth = 2; c.beginPath(); c.arc(128, 128, r, 0, TAU); c.stroke(); }
  });
  const straw = mat({ map: strawTex, roughness: .9, side: THREE.DoubleSide });
  const body = new THREE.Group(); person.add(body);
  // Overalls bib + striped shirt: two stacked capsules read clearly from above.
  mesh(body, geo(new THREE.CapsuleGeometry(.17, .16, 6, 14)), denim, V(0, .2, 0), V(1, 1, 1.12));
  mesh(body, geo(new THREE.CapsuleGeometry(.16, .14, 6, 14)), shirt, V(-.01, .38, 0), V(1, 1, 1.14));
  for (const s of [-1, 1]) tube(body, [V(.1, .26, s * .09), V(.13, .44, s * .1), V(.02, .54, s * .12), V(-.12, .42, s * .1)], .018, denim, 12, false, 5);
  mesh(body, geo(new THREE.TorusGeometry(.12, .05, 8, 18)), scarf, V(0, .53, 0)).rotation.x = Math.PI / 2;
  const scarfTail = mesh(body, geo(new RoundedBoxGeometry(.04, .14, .08, 2, .015)), scarf, V(.13, .46, .05)); scarfTail.rotation.z = -.3;
  const head = new THREE.Group(); head.position.set(0, .7, 0); body.add(head);
  mesh(head, geo(new THREE.SphereGeometry(.14, 20, 16)), skin, V(), V(1, 1.05, 1));
  mesh(head, geo(new THREE.SphereGeometry(.146, 18, 12, 0, TAU, 0, Math.PI * .55)), mat({ color: '#5b3b26', roughness: .9 }), V(-.02, .01, 0)).rotation.z = .5;
  mesh(head, geo(new THREE.SphereGeometry(.035, 10, 8)), skin, V(.14, -.01, 0));
  for (const s of [-1, 1]) mesh(head, geo(new THREE.SphereGeometry(.014, 8, 6)), mat({ color: '#2a211c' }), V(.128, .035, s * .05));
  // Big sun hat with a drooping brim and a red band.
  const hat = new THREE.Group(); hat.position.set(-.01, .11, 0); hat.rotation.z = -.08; head.add(hat);
  const brimPts = [V(.0, .0), V(.16, .0), V(.26, -.008), V(.36, -.03), V(.43, -.065)].map(p => new THREE.Vector2(p.x, p.y));
  mesh(hat, geo(new THREE.LatheGeometry(brimPts, 48)), straw);
  const crownPts = [V(.175, 0), V(.17, .07), V(.15, .13), V(.09, .165), V(0, .175)].map(p => new THREE.Vector2(p.x, p.y));
  mesh(hat, geo(new THREE.LatheGeometry(crownPts, 36)), straw);
  mesh(hat, geo(new THREE.CylinderGeometry(.178, .178, .05, 36, 1, true)), mat({ color: '#c8352a', roughness: .6, side: THREE.DoubleSide }), V(0, .03, 0));
  // Legs: thighs forward along the thwart, shins down to the floorboards.
  for (const s of [-1, 1]) {
    tube(person, [V(-.02, .1, s * .1), V(.2, .13, s * .12), V(.34, .14, s * .13)], .072, denim, 10);
    tube(person, [V(.34, .14, s * .13), V(.42, -.05, s * .14), V(.46, -.24, s * .14)], .062, denim, 10);
    mesh(person, geo(new RoundedBoxGeometry(.2, .08, .1, 2, .03)), bootMat, V(.52, -.27, s * .14));
  }
  // Arms are solved each frame between shoulder and the hand targets.
  const up = V(0, 1, 0), tmp = V();
  const cyl = geo(new THREE.CylinderGeometry(1, 1, 1, 10));
  const arms = [-1, 1].map(sign => ({ sign, upper: mesh(person, cyl, shirt), lower: mesh(person, cyl, shirt), elbow: mesh(person, geo(new THREE.SphereGeometry(1, 10, 8)), shirt), hand: mesh(person, geo(new THREE.SphereGeometry(.045, 10, 8)), skin) }));
  function segment(o: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number) { tmp.subVectors(b, a); o.position.copy(a).add(b).multiplyScalar(.5); o.quaternion.setFromUnitVectors(up, tmp.clone().normalize()); o.scale.set(r, tmp.length(), r); }

  // Oars belong to the raft, rowboat and auxiliary rowing on the sailboat.
  const oarWood = mat({ color: '#d7aa6a', roughness: .7 });
  const oarTip = mat({ color: '#d8432c', roughness: .5 });
  const oarWhite = mat({ color: '#f5efe1', roughness: .6 });
  const oars = [-1, 1].map(sign => {
    const root = new THREE.Group(); group.add(root);
    root.name=sign<0?'rowing-oar-port':'rowing-oar-starboard';
    const lock = V(xAt(.5), topAt(.5) + .03, sign * (halfBeam(.5) + .02));
    root.position.copy(lock);
    const pivot = new THREE.Group(); root.add(pivot);
    // Oar is built along +z (outboard). Inboard handle extends to -z.
    mesh(pivot, cyl, oarWood, V(0, 0, .45), V(.026, 2.15, .026)).rotation.x = Math.PI / 2;
    mesh(pivot, geo(new THREE.CylinderGeometry(.035, .035, .2, 8)), oarWood, V(0, 0, -.52)).rotation.x = Math.PI / 2;
    const blade = new THREE.Group(); blade.position.set(0, 0, 1.38); pivot.add(blade);
    mesh(blade, geo(new RoundedBoxGeometry(.15, .03, .5, 2, .012)), oarWood, V(0, 0, 0));
    mesh(blade, geo(new RoundedBoxGeometry(.155, .034, .14, 2, .012)), oarTip, V(0, 0, .2));
    mesh(blade, geo(new RoundedBoxGeometry(.156, .035, .05, 2, .012)), oarWhite, V(0, 0, .105));
    mesh(root, geo(new THREE.TorusGeometry(.04, .01, 6, 12)), iron).rotation.y = Math.PI / 2;
    if (sign < 0) pivot.scale.z = -1;
    return { sign, root, pivot, lock, blade };
  });

  // ---- Rod ----
  const rodMat = mat({ color: '#d24e2c', roughness: .4 });
  const rodGeo = geo(new THREE.BufferGeometry());
  const RS = 20, RR = 6, rodPos = new Float32Array((RS + 1) * (RR + 1) * 3), rodIdx: number[] = [];
  for (let i = 0; i < RS; i++) for (let j = 0; j < RR; j++) { const a = i * (RR + 1) + j, b = a + RR + 1; rodIdx.push(a, b, a + 1, b, b + 1, a + 1); }
  rodGeo.setAttribute('position', new THREE.BufferAttribute(rodPos, 3)); rodGeo.setIndex(rodIdx);
  const rod = new THREE.Mesh(rodGeo, rodMat); rod.castShadow = true; rod.frustumCulled = false; scene.add(rod);
  const reelBody = mesh(scene, geo(new THREE.CylinderGeometry(.045, .045, .04, 14)), mat({ color: '#d9d4c4', metalness: .5, roughness: .3 }));
  const cork = mesh(scene, cyl, mat({ color: '#c49a66', roughness: .9 }));

  // Hold anchor for landed fish, in front of the chest.
  const hold = new THREE.Object3D(); hold.position.set(.5, .46, 0); person.add(hold);

  // ---- Foam collar at the waterline ----
  const foamGeo = geo(new THREE.BufferGeometry());
  {
    const pts: THREE.Vector2[] = []; const K = 40;
    for (let i = 0; i <= K; i++) { const u = i / K * .97; pts.push(new THREE.Vector2(xAt(u), waterlineHalf(u))); }
    const loop = [...pts, ...pts.slice().reverse().map(p => new THREE.Vector2(p.x, -p.y))];
    const pos: number[] = [], alpha: number[] = [], idx: number[] = [];
    loop.forEach((p, i) => {
      const prev = loop[(i - 1 + loop.length) % loop.length], next = loop[(i + 1) % loop.length];
      const tx = next.x - prev.x, tz = next.y - prev.y, l = Math.hypot(tx, tz) || 1; let nx = tz / l, nz = -tx / l;
      if (nx * p.x + nz * p.y < 0) { nx = -nx; nz = -nz; }
      const inner = .0, outer = .07 + (p.x < -1.5 ? .03 : 0);
      pos.push(p.x + nx * inner, 0, p.y + nz * inner, p.x + nx * outer, 0, p.y + nz * outer); alpha.push(1, 0);
    });
    for (let i = 0; i < loop.length; i++) { const a = i * 2, b = ((i + 1) % loop.length) * 2; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); foamGeo.setAttribute('alpha', new THREE.Float32BufferAttribute(alpha, 1)); foamGeo.setIndex(idx);
  }
  const foamMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { tint: { value: new THREE.Color('#ffffff') } },
    vertexShader: 'attribute float alpha;varying float vA;void main(){vA=alpha;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 tint;varying float vA;void main(){gl_FragColor=vec4(tint,smoothstep(.0,.55,vA)*.95);}' });
  materials.add(foamMat);
  const foam = new THREE.Mesh(foamGeo, foamMat); foam.renderOrder = 2; foam.frustumCulled = false; scene.add(foam);

  const lanternLight = new THREE.PointLight('#ffb357', 0, 5, 1.6); lantern.add(lanternLight);

  const grip = V(), tip = V(), c1 = V(), c2 = V(), bow = V(), lanternWorld = V();
  const center = V(), tangent = V(), side = V(), other = V(), axis = V();
  const oarContacts=oars.map(()=>({position:V(),immersed:false}));
  const engineExhaust=createEngineExhaust(scene);
  const importedLevels=new Set<number>();
  const propellers=new Map<number,THREE.Group>();
  let vesselLevel=0, upgradeStart=-100;
  const reducedMotion=typeof matchMedia==='function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const upgradeMagic=createUpgradeMagic(group,reducedMotion);
  let rodLoad = 0, lastTime: number | undefined, strokePhase = 0, rowBlend = 0, facing = 0, catchBlend = 0;

  function update(time: number, s: FishingState, golden: number): BoatPose {
    const dt = lastTime === undefined ? 1 / 60 : Math.min(.1, Math.max(0, time - lastTime)); lastTime = time;
    const level=Math.max(1,Math.min(5,s.boatLevel??1));
    const spec=specs[level-1];
    const powered=level>=4;
    if(level!==vesselLevel){
      if(vesselLevel && level>vesselLevel)upgradeStart=time;
      else upgradeStart=-100;
      vessels.forEach(v=>v.scale.set(1,1,1));
      vesselLevel=level;vessels.forEach((v,i)=>v.visible=i===level-1);group.name=`vessel-${level}`;
      person.position.set(spec.personX,spec.seat,0);
      for(const o of oars){o.root.position.set(spec.lockX,spec.lockY,o.sign*spec.lockZ);o.pivot.scale.z=o.sign*spec.oarScale;}
      foam.visible=level!==1;foam.scale.set(spec.length/LENGTH,1,spec.beam/1.36);
    }
    const upgradeP=THREE.MathUtils.clamp((time-upgradeStart)/1.25,0,1);
    const upgradePulse=reducedMotion?0:Math.sin(upgradeP*Math.PI)*(1-upgradeP);
    const reveal=reducedMotion?1:1-.09*Math.pow(1-upgradeP,3);
    vessels[level-1].scale.set(reveal,1,reveal);
    upgradeMagic.update(time,upgradeStart,spec.length,spec.beam);
    const b = s.boat, speed = Math.hypot(b.vx, b.vz);
    const rowing = !powered && s.phase === 'aim' && (speed > .06 || Math.hypot(b.destination.x - b.x, b.destination.z - b.z) > .4);
    rowBlend += ((rowing ? 1 : 0) - rowBlend) * (1 - Math.exp(-dt * 4));
    if(powered)rowBlend=0;
    strokePhase += dt * (2.2 + speed * 1.2) * (rowBlend > .02 ? 1 : 0);
    const motion = raftPose(time, s);
    const surge = Math.sin(strokePhase) * .012 * rowBlend;
    group.position.set(b.x + motion.x, motion.y - .02 + upgradePulse*.15, b.z + motion.z);
    group.rotation.set(motion.roll * .9, b.heading + motion.yaw, motion.pitch * .9 + surge, 'YXZ');
    foam.position.set(group.position.x, motion.y + .012, group.position.z); foam.rotation.set(0, group.rotation.y, 0);
    (foamMat.uniforms.tint.value as THREE.Color).set('#ffffff').lerp(new THREE.Color('#ffe2b0'), golden * .6);

    // Seated pose: face the stern while rowing; turn toward the line when fishing.
    const toTarget = Math.atan2(-(s.target.z - b.z), s.target.x - b.x) - b.heading;
    const want = rowBlend > .5 ? Math.PI : toTarget;
    const diff = Math.atan2(Math.sin(want - facing), Math.cos(want - facing));
    facing += diff * (1 - Math.exp(-dt * 3));
    person.rotation.y = facing;
    const caught = s.phase === 'caught' && s.phaseFrame > 30 && s.phaseFrame < 200;
    catchBlend += ((caught ? 1 : 0) - catchBlend) * (1 - Math.exp(-dt * 6));
    const reel = s.phase === 'reeling', cast = s.phase === 'casting';
    const castP = cast ? Math.min(1, s.phaseFrame / 48) : 1, castLift = cast ? Math.sin(castP * Math.PI) : 0;
    body.rotation.z = -.05 - (reel ? s.tension * .12 : 0) + Math.sin(strokePhase) * .16 * rowBlend + catchBlend * .1;
    body.rotation.x = Math.sin(time * 1.3) * .015;
    head.rotation.y = Math.sin(time * .4) * .12 * (1 - rowBlend);

    // Oars: rowing stroke, or resting with blades trailing in the water.
    for (const o of oars) {
      o.root.visible=!powered;
      const yawRest = -.75, pitchRest = .32;
      const sweep = Math.sin(strokePhase) * .55, lift = Math.max(0, Math.cos(strokePhase)) * .18;
      const yaw = THREE.MathUtils.lerp(yawRest, -.05 + sweep, rowBlend);
      const pitch = THREE.MathUtils.lerp(pitchRest, .22 - lift, rowBlend);
      o.pivot.rotation.set(0, 0, 0);
      o.pivot.rotateOnWorldAxis(V(0, 1, 0), o.sign * yaw);
      o.pivot.rotateOnAxis(V(1, 0, 0), o.sign * pitch);
    }
    const propeller=propellers.get(level);if(propeller)propeller.rotation.x=time*(.8+speed*10);
    group.updateMatrixWorld(true);
    engineExhaust.update(time,group,level,speed,importedLevels.has(level));

    for(let i=0;i<oars.length;i++){
      const contact=oarContacts[i];contact.position.set(0,-.018,.22);oars[i].blade.localToWorld(contact.position);
      contact.immersed=!powered&&rowBlend>.5&&contact.position.y<heightAt(contact.position.x,contact.position.z,time)+.12;
    }

    // Hands: rowing grips the oar handles; fishing grips the rod.
    const rodGripLocal = V(.3, .36 + castLift * .16, .06);
    for (const a of arms) {
      const shoulder = V(.0, .5, a.sign * .17);
      let hand: THREE.Vector3;
      if (rowBlend > .5) {
        const o = oars[a.sign < 0 ? 0 : 1];
        hand = o.pivot.localToWorld(V(0, 0, -.5)); person.worldToLocal(hand);
      } else if (catchBlend > .5) hand = V(.46, .42, a.sign * .2);
      else hand = rodGripLocal.clone().add(V(a.sign * .02, a.sign * -.03, a.sign * .07));
      const elbow = shoulder.clone().lerp(hand, .5).add(V(-.08, -.1, a.sign * .08));
      segment(a.upper, shoulder, elbow, .05); segment(a.lower, elbow, hand, .044);
      a.elbow.position.copy(elbow); a.elbow.scale.setScalar(.05); a.hand.position.copy(hand);
    }

    // Rod: firm handle, upper blank bends under load toward the fish.
    const showRod = rowBlend < .5 && !caught;
    rod.visible = reelBody.visible = cork.visible = showRod;
    grip.copy(rodGripLocal); person.localToWorld(grip);
    const desired = reel ? Math.min(1, .25 + s.tension * .7 + s.fishPull * .2) : s.phase === 'bite' ? .25 : 0;
    rodLoad += (desired - rodLoad) * (1 - Math.exp(-dt * 8));
    const tipLocal = V(2.45 - castLift * 1.3, .95 + castLift * 1.2 + Math.sin(time * 2.1) * .015, .12);
    tipLocal.y -= rodLoad * .7; tipLocal.x -= rodLoad * .15;
    const dir = tipLocal.clone().sub(rodGripLocal).normalize();
    c1.copy(rodGripLocal).addScaledVector(dir, .6); c2.copy(rodGripLocal).lerp(tipLocal, .7); c2.y += rodLoad * .45;
    tip.copy(tipLocal);
    person.localToWorld(c1); person.localToWorld(c2); person.localToWorld(tip);
    const butt = rodGripLocal.clone().addScaledVector(dir, -.35); person.localToWorld(butt);
    const curve = new THREE.CubicBezierCurve3(butt, c1, c2, tip);
    for (let i = 0; i <= RS; i++) {
      const p = i / RS; curve.getPoint(p, center); curve.getTangent(p, tangent);
      axis.set(Math.abs(tangent.y) > .95 ? 1 : 0, Math.abs(tangent.y) > .95 ? 0 : 1, 0);
      side.crossVectors(tangent, axis).normalize(); other.crossVectors(tangent, side).normalize();
      const r = .032 * (1 - p) + .011 * p;
      for (let j = 0; j <= RR; j++) { const q = j / RR * TAU, cx = Math.cos(q) * r, cy = Math.sin(q) * r; rodPos.set([center.x + side.x * cx + other.x * cy, center.y + side.y * cx + other.y * cy, center.z + side.z * cx + other.z * cy], (i * (RR + 1) + j) * 3); }
    }
    rodGeo.attributes.position.needsUpdate = true; rodGeo.computeVertexNormals(); rodGeo.computeBoundingSphere();
    reelBody.position.copy(curve.getPoint(.16)); reelBody.quaternion.setFromUnitVectors(up, curve.getTangent(.16)); reelBody.rotateX(Math.PI / 2); reelBody.translateZ(.05);
    segment(cork, butt, curve.getPoint(.12), .03);

    bow.set(spec.length/2, level===2?topAt(1):.5, 0); group.localToWorld(bow);
    lanternWorld.set(0, 0, 0); lantern.localToWorld(lanternWorld);
    (glass.emissive as THREE.Color).set('#ffb648'); glass.emissiveIntensity = .3 + golden * 2.4;
    lanternLight.intensity = golden * 2.2;
    return { tip, grip, rowing: rowBlend > .5, hold, bow, lanternWorld, oarContacts, footprint:{length:spec.length,beam:spec.beam} };
  }
  let disposed=false;
  const ready=Promise.all(IMPORTED_VESSELS.map(async config=>{
    try{
      const asset=await loadVessel(config);
      const register=(o:THREE.Object3D)=>o.traverse(child=>{
        if(!(child instanceof THREE.Mesh))return;
        if(disposed){child.geometry.dispose();for(const m of Array.isArray(child.material)?child.material:[child.material])m.dispose();}
        else{geometries.add(child.geometry);for(const m of Array.isArray(child.material)?child.material:[child.material])materials.add(m);}
      });
      register(asset.scene);asset.removed.forEach(register);
      if(disposed)return;
      const shell=vessels[config.level-1];shell.clear();shell.add(asset.scene);
      importedLevels.add(config.level);
      if(asset.propeller)propellers.set(config.level,asset.propeller);
      Object.assign(specs[config.level-1],{seat:config.seat,personX:config.personX,lockX:config.lockX,lockY:config.lockY});
      // Force the shared character and oars to adopt the fitted seat next frame.
      vesselLevel=0;
    }catch(error){console.warn(`Vessel ${config.level} could not load; using handcrafted fallback.`,error);}
  }));
  function dispose() { disposed=true;upgradeMagic.dispose();engineExhaust.dispose();[group, rod, reelBody, cork, foam].forEach(o => o.removeFromParent()); geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose()); }
  return { group, update, dispose, ready };
}
