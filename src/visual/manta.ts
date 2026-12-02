import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import mantaUrl from '../../assets/models/cozy_manta_ray.glb?url';
import {CAUSTIC_GLSL} from './caustics';
import {floorHeight} from './lagoon';
import {createMantaMotion} from './manta-motion';

export function createManta(scene:THREE.Scene){
  const root=new THREE.Group();root.name='manta-ray';root.visible=false;root.userData.underwater=true;root.scale.setScalar(.82);scene.add(root);
  const motion=createMantaMotion(),geometries=new Set<THREE.BufferGeometry>();
  const clock={value:0},tailStrength={value:1};
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.72,metalness:0,side:THREE.DoubleSide});
  material.onBeforeCompile=shader=>{
    shader.uniforms.mantaTime=clock;shader.uniforms.tailStrength=tailStrength;
    shader.vertexShader='uniform float mantaTime,tailStrength;varying vec3 mantaWorld;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        float tail=1.-smoothstep(-2.9,-.94,position.z);
        transformed.x+=sin(mantaTime*1.35+position.z*1.5)*.07*tail*tailStrength;`)
      .replace('#include <worldpos_vertex>',`#include <worldpos_vertex>
        mantaWorld=(modelMatrix*vec4(transformed,1.)).xyz;`);
    shader.fragmentShader='uniform float mantaTime;varying vec3 mantaWorld;\n'+CAUSTIC_GLSL+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        float light=underwaterCaustic(mantaWorld,mantaTime);
        diffuseColor.rgb*=1.+light*.42;`);
  };
  material.customProgramCacheKey=()=> 'manta-caustics-v1';
  let body:THREE.Mesh|undefined,disposed=false;
  const ready=new GLTFLoader().loadAsync(mantaUrl).then(gltf=>{
    const originals=new Set<THREE.Material>(),statics:THREE.BufferGeometry[]=[];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o=>{
      if(!(o instanceof THREE.Mesh))return;
      for(const m of Array.isArray(o.material)?o.material:[o.material])originals.add(m);
      const g=o.geometry;geometries.add(g);
      if(disposed)return;
      // Palette values were authored as display colors; use the same linear
      // lighting conversion as the supplied boats, once per geometry.
      const colors=g.attributes.color;if(colors){const color=new THREE.Color();for(let i=0;i<colors.count;i++){color.setRGB(colors.getX(i),colors.getY(i),colors.getZ(i)).convertSRGBToLinear();colors.setXYZ(i,color.r,color.g,color.b);}}
      if(o.name==='Manta_body_wings'){
        const animated=o.clone();animated.material=material;root.add(animated);body=animated;
      }else{
        const part=g.index?g.toNonIndexed():g.clone();part.applyMatrix4(o.matrixWorld);statics.push(part);
      }
    });
    originals.forEach(m=>m.dispose());
    if(disposed){geometries.forEach(g=>g.dispose());return;}
    const merged=mergeGeometries(statics,false);statics.forEach(g=>g.dispose());
    if(merged){geometries.add(merged);const details=new THREE.Mesh(merged,material);details.name='manta-details';root.add(details);}
    root.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});
    // Native +z is the nose. Keep this orientation and derive yaw from the path.
  }).catch(error=>console.warn('Decorative manta could not load',error));
  let heading=0,bank=0,depth=-1.1,lastTime:number|undefined,lastVisit=0,lastRipple=-100;
  const ripple={x:0,z:0,strength:.08,speed:.22,rings:1,width:.06,life:3};
  function update(time:number,boat:{x:number;z:number;vx:number;vz:number},seed:number,emit:(r:typeof ripple,t:number)=>void,hullDepth=.3){
    clock.value=time;
    let boatFloor=floorHeight(boat.x,boat.z);
    for(const side of [-1,1])boatFloor=Math.max(boatFloor,floorHeight(boat.x+side*2,boat.z),floorHeight(boat.x,boat.z+side*2));
    const sample=motion.update(time,boat,seed,boatFloor<-(hullDepth+.95));
    root.visible=!!sample&&!!body;
    if(!root.visible||!sample||!body){lastTime=time;return;}
    const dt=lastTime===undefined?1/60:THREE.MathUtils.clamp(time-lastTime,0,.1);lastTime=time;
    const {position:p,tangent}=sample;
    // A deep motorboat in shallow water needs a side pass rather than a ray
    // squeezed between its keel and the seabed. Divert smoothly, never teleport.
    if(hullDepth>.5&&boatFloor>-1.75){
      const distance=Math.hypot(p.x-boat.x,p.z-boat.z),push=(1-THREE.MathUtils.smoothstep(distance,2,7))*3.5;
      const side=sample.visit%2?1:-1;p.x+=tangent.z*push*side;p.z-=tangent.x*push*side;
    }
    const want=Math.atan2(tangent.x,tangent.z),turn=Math.atan2(Math.sin(want-heading),Math.cos(want-heading));
    const nearBoat=Math.hypot(p.x-boat.x,p.z-boat.z)<4;
    // Sample both wing tips and the tail, keeping the entire animal off the floor.
    let floor=floorHeight(p.x,p.z);
    for(const side of [-1,1])floor=Math.max(floor,floorHeight(p.x+Math.cos(want)*2.3*side,p.z-Math.sin(want)*2.3*side));
    floor=Math.max(floor,floorHeight(p.x-tangent.x*2.5,p.z-tangent.z*2.5));
    const desired=Math.max(floor+.43,nearBoat?-1.55:-1.4+Math.sin(time*.18)*.08);
    if(lastVisit!==sample.visit){heading=want;bank=0;depth=desired;lastVisit=sample.visit;}
    heading+=turn*(1-Math.exp(-dt*2));
    bank+=(THREE.MathUtils.clamp(-turn*2,-.075,.075)*(nearBoat?.2:1)-bank)*(1-Math.exp(-dt*1.5));
    depth=Math.max(floor+.40,depth+(desired-depth)*(1-Math.exp(-dt*1.8)));
    root.position.set(p.x,depth,p.z);root.rotation.set(-tangent.y,heading,bank,'YXZ');
    // Use the supplied morph targets, with a long glide between soft strokes.
    const phase=time*1.12,stroke=Math.sin(phase),clearance=THREE.MathUtils.clamp((-depth-.45)*1.5,.12,.65);
    if(body.morphTargetInfluences){body.morphTargetInfluences[0]=Math.max(0,stroke)*clearance;body.morphTargetInfluences[1]=Math.max(0,-stroke)*clearance*.65;}
    tailStrength.value=nearBoat?.65:1;
    // Deep animals do not make surface foam. An occasional faint pressure ring
    // uses the existing water API only on shallower passes, away from the hull.
    if(!nearBoat&&depth>-.98&&time-lastRipple>8){lastRipple=time;ripple.x=p.x;ripple.z=p.z;emit(ripple,time);}
  }
  return {root,ready,update,dispose(){disposed=true;root.removeFromParent();geometries.forEach(g=>g.dispose());material.dispose();}};
}
