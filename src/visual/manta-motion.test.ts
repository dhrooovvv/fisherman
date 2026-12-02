import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMantaMotion} from './manta-motion.ts';
const boat={x:0,z:0,vx:0,vz:0};
test('manta visits are rare open traversals with continuous movement and long absences',()=>{
  const motion=createMantaMotion();let last:{x:number;z:number;visit:number}|undefined,active=0,previousStart=-200,visit=0;
  for(let frame=0;frame<60*600;frame++){
    const t=frame/60,s=motion.update(t,boat,7123,true);
    if(!s){last=undefined;continue;}active++;
    if(s.visit!==visit){assert.ok(t-previousStart>=160);previousStart=t;visit=s.visit;}
    if(last&&last.visit===s.visit)assert.ok(Math.hypot(s.position.x-last.x,s.position.z-last.z)<.04);
    assert.ok(Number.isFinite(s.position.length()+s.tangent.length()));
    last={x:s.position.x,z:s.position.z,visit:s.visit};
  }
  assert.ok(active/(60*600)<.45);assert.ok(visit>=2&&visit<=4);
});
test('routes replay deterministically, vary between visits, and do not follow a moving boat',()=>{
  const a=createMantaMotion(),b=createMantaMotion();
  const starts:number[][]=[];let visit=0;
  for(let t=0;t<700;t+=.25){
    const s=a.update(t,boat,99,true),q=b.update(t,{...boat,x:t>40?100:0},99,true);
    if(s&&s.visit===1&&q)assert.ok(s.position.distanceTo(q.position)<1e-8);
    if(s&&s.visit!==visit){visit=s.visit;starts.push(s.position.toArray());}
  }
  assert.ok(starts.length>=3);assert.notDeepEqual(starts[0],starts[1]);
  const c=createMantaMotion(),d=createMantaMotion();
  for(let t=0;t<400;t++){const s=c.update(t,boat,42,false),q=d.update(t,boat,42,false);assert.deepEqual(s?.position.toArray(),q?.position.toArray());}
});
