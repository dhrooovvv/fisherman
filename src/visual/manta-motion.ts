import * as THREE from 'three';
const hash=(n:number)=>{const x=Math.sin(n*127.1+31.7)*43758.5453;return x-Math.floor(x);};
/** Seeded, open traversals, anchored once per encounter, never chasing the boat. */
export function createMantaMotion(){
  let next=40,visit=0,start=0,duration=60,last=-1,route:THREE.CatmullRomCurve3|undefined;
  const position=new THREE.Vector3(),tangent=new THREE.Vector3();
  return {update(time:number,boat:{x:number;z:number;vx:number;vz:number},seed:number,canCross:boolean){
    if(time<last){next=40;visit=0;route=undefined;}last=time;
    if(!route&&time>=next){
      const salt=seed*.001+visit*19.7,angle=hash(salt+4)*Math.PI*2;
      const dx=Math.cos(angle),dz=Math.sin(angle),nx=-dz,nz=dx;
      const cross=canCross&&visit%3===0,offset=cross?0:6+hash(salt+7)*6;
      const cx=boat.x+boat.vx*1.5+nx*offset,cz=boat.z+boat.vz*1.5+nz*offset;
      const point=(along:number,side:number)=>new THREE.Vector3(cx+dx*along+nx*side,0,cz+dz*along+nz*side);
      route=new THREE.CatmullRomCurve3([point(-27,6),point(-14,-3-hash(salt+8)*3),point(0,0),point(15,3+hash(salt+11)*3),point(29,-5)],false,'centripetal');
      start=time;duration=62+hash(salt+13)*12;visit++;
    }
    if(!route)return null;
    const p=(time-start)/duration;
    if(p>=1){route=undefined;next=time+100+hash(visit+seed*.01)*70;return null;}
    route.getPointAt(Math.max(0,p),position);route.getTangentAt(Math.max(0,p),tangent);
    return {position,tangent,progress:p,visit};
  }};
}
