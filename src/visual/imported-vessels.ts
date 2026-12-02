import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import raftUrl from '../../assets/models/cozy_wooden_raft.glb?url';
import sailUrl from '../../assets/models/cozy_sailboat.glb?url';
import cabinUrl from '../../assets/models/cozy_cabin_fishing_boat.glb?url';
import trawlerUrl from '../../assets/models/cozy_fishing_trawler.glb?url';

// Fit the supplied shells to the existing gameplay footprints. Coordinates are
// authored +x bow / +y up; the animated rig remains owned by boat.ts.
export const IMPORTED_VESSELS = [
  {level:1,url:raftUrl,scale:[1.12,.8,.69],offset:[0,-.06,0],seat:.50,personX:0,lockX:0,lockY:.46},
  {level:3,url:sailUrl,scale:[.976,.92,.72],offset:[-.075,.04,0],seat:.43,personX:.63,lockX:.16,lockY:.49},
  {level:4,url:cabinUrl,scale:[.953,.9,.707],offset:[-.05,.045,0],seat:.50,personX:-1.46,lockX:-1.3,lockY:.55},
  {level:5,url:trawlerUrl,scale:[.98,.95,.84],offset:[-.10,-.21,0],seat:.52,personX:-.80,lockX:-.82,lockY:.63},
] as const;

export async function loadVessel(config:typeof IMPORTED_VESSELS[number]) {
  const {scene}=await new GLTFLoader().loadAsync(config.url);
  scene.name=`imported-vessel-${config.level}`;
  const remove:THREE.Object3D[]=[];
  const styled=new Set<THREE.Material>();
  scene.traverse(o=>{
    // Baked resting oars would overlap the live rowing rig.
    if(o.name.startsWith('oar_'))remove.push(o);
    if(!(o instanceof THREE.Mesh))return;
    o.castShadow=true;o.receiveShadow=true;
    for(const m of Array.isArray(o.material)?o.material:[o.material]){
      if(!(m instanceof THREE.MeshStandardMaterial)||styled.has(m))continue;
      styled.add(m);
      // These source assets use display-space palette values in their factors.
      // Match the game's hex-authored timber/cloth under the same sun and tone map.
      m.color.convertSRGBToLinear();
      m.roughness=Math.max(.65,m.roughness);m.metalness=Math.min(.18,m.metalness);
    }
  });
  remove.forEach(o=>o.removeFromParent());
  let propeller:THREE.Group|undefined;
  if(config.level===5){
    const blades:THREE.Object3D[]=[];scene.traverse(o=>{if(o.name.startsWith('propeller_'))blades.push(o);});
    propeller=new THREE.Group();propeller.name='live-engine-propeller';propeller.position.set(-3.12,-.27,0);scene.add(propeller);
    scene.updateMatrixWorld(true);blades.forEach(o=>propeller!.attach(o));
  }
  scene.scale.set(config.scale[0],config.scale[1],config.scale[2]);
  scene.position.set(config.offset[0],config.offset[1],config.offset[2]);
  return {scene,removed:remove,propeller};
}
