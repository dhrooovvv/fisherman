import * as THREE from 'three';

/** Small world-space puffs stay behind a moving chimney rather than sticking
 * to the boat. Fixed pool, no per-frame geometry or texture allocations. */
export function createEngineExhaust(scene:THREE.Scene){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=64;
  const c=canvas.getContext('2d')!,gradient=c.createRadialGradient(32,32,0,32,32,30);
  gradient.addColorStop(0,'rgba(255,255,255,.65)');gradient.addColorStop(.4,'rgba(255,255,255,.40)');gradient.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle=gradient;c.fillRect(0,0,64,64);
  const texture=new THREE.CanvasTexture(canvas);
  const root=new THREE.Group();root.name='engine-exhaust';scene.add(root);
  const puffs=Array.from({length:16},()=>{
    const material=new THREE.SpriteMaterial({map:texture,color:'#faf6e9',transparent:true,opacity:0,depthWrite:false});
    const sprite=new THREE.Sprite(material);sprite.visible=false;sprite.renderOrder=4;root.add(sprite);
    return {sprite,born:-100,origin:new THREE.Vector3(),drift:new THREE.Vector3(),seed:0};
  });
  const outlet=new THREE.Vector3();let next=0,lastEmit=-100,lastTime=-1,lastLevel=0;
  function update(time:number,boat:THREE.Object3D,level:number,speed:number,imported:boolean){
    const powered=level>=4;
    if(time<lastTime||level!==lastLevel){for(const p of puffs){p.born=-100;p.sprite.visible=false;}lastEmit=-100;}
    lastTime=time;lastLevel=level;
    if(powered&&time-lastEmit>(speed>.15?.19:.48)){
      lastEmit=time;
      // Supplied model chimney openings, transformed into the live hull frame.
      if(imported)outlet.set(level===5?.39:.217,level===5?2.14:2.09,level===5?.462:-.389);
      else outlet.set(-1.61,level===5?1.99:1.92,0);
      boat.localToWorld(outlet);
      const p=puffs[next++%puffs.length];p.born=time;p.origin.copy(outlet);p.seed=next*2.399963;
      p.drift.set(-.10, .28+Math.min(speed,2)*.035,.045);
    }
    for(const p of puffs){
      const age=time-p.born,life=2.5,a=age/life;
      p.sprite.visible=powered&&a>=0&&a<1;
      if(!p.sprite.visible)continue;
      p.sprite.position.copy(p.origin).addScaledVector(p.drift,age);
      p.sprite.position.x+=Math.sin(age*1.5+p.seed)*.025*age;
      p.sprite.scale.setScalar(.095+age*.115);
      p.sprite.material.opacity=Math.sin(Math.PI*a)*.30;
    }
  }
  return {update,dispose(){root.removeFromParent();puffs.forEach(p=>p.sprite.material.dispose());texture.dispose();}};
}
