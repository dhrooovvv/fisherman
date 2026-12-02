import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,hookWindow,fightRhythm,SPECIES,type FishingState,type EncounterObservation} from './fishing.ts';
import {createSchooling} from '../visual/schooling.ts';
import {createEncounters} from './encounters.ts';

const observation=(id:'perch'|'carp'='perch',cue:EncounterObservation['cue']='strike'):EncounterObservation=>({fishId:5,fish:{...SPECIES.find(sp=>sp.id===id)!,lengthCm:id==='carp'?80:40},cue,position:{x:3.6,y:-.6,z:1.6}});

test('near-perfect early taps buffer into genuine bites; early ordinary taps do not cancel the encounter',()=>{
 let s: FishingState={...initial,phase:'waiting',castCount:1};
 s=step(s,{keys:[' '],encounter:observation('perch','inspect')});assert.equal(s.phase,'waiting');
 for(let f=0;f<4;f++)s=step(s,{keys:[],encounter:observation('perch','inspect')});
 s=step(s,{keys:[],encounter:observation()});assert.equal(s.phase,'reeling');assert.equal(s.fishId,5);
 s={...initial,phase:'waiting',castCount:1};s=step(s,{keys:[' '],encounter:null});
 for(let f=0;f<12&&s.phase==='waiting';f++)s=step(s,{keys:[],encounter:null});assert.equal(s.phase,'waiting');
 // A true bite is never ignored just because the tap lands on its first frame.
 s=step({...initial,phase:'bite',phaseFrame:0,fishId:5},{keys:[' ']});assert.equal(s.phase,'reeling');
});

test('failures increase hidden forgiveness, successes taper it, and fight physics stay identical',()=>{
 let s: FishingState={...initial};
 for(let n=0;n<4;n++)s=step({...s,phase:'bite',biteAttempts:2,phaseFrame:99,biteWindow:30,held:false},{keys:[]});
 assert.equal(s.unsuccessfulCasts,4);assert.equal(s.missedHooks,4);assert.ok(s.assistance>.8);
 const assisted=s.assistance;
 for(const sp of SPECIES){
  const fish={...sp,lengthCm:sp.maxCm};
  assert.ok(hookWindow(fish,assisted)>hookWindow(fish));
  if(sp.id==='carp')assert.ok(hookWindow(fish,assisted)<=hookWindow(fish)*1.1);
  const base={...initial,phase:'reeling' as const,phaseFrame:47,species:fish,tension:.4,progress:.2};
  assert.deepEqual(fightRhythm(base),fightRhythm({...base,...{assistance:assisted}}));
  for(const keys of[[],[' ']]){
   const normal=step(base,{keys}),helped=step({...base,assistance:assisted},{keys});
   for(const key of['tension','progress','stamina','slack','fishPull'] as const)assert.equal(normal[key],helped[key]);
  }
 }
 s=step({...s,phase:'reeling',progress:.999,tension:.1,held:false},{keys:[' ']});
 assert.equal(s.phase,'caught');assert.ok(s.assistance>0&&s.assistance<assisted);assert.equal(s.unsuccessfulCasts,2);
});

test('bait radius grows with waiting and assistance, using existing fish without moving them instantly',()=>{
 const reef={floor:()=>-2.8,obstacles:[]};
 for(const helped of[false,true]){
  const world=createSchooling(reef),f=world.fish.find(f=>f.kind==='perch')!;
  for(const q of world.fish)q.active=q===f;
  Object.assign(f,{x:11.1,y:-.6,z:1.6});
  const c=createEncounters(world.fish,reef),s={...initial,phase:'waiting' as const,castCount:1,assistance:helped?1:0};
  c.update(s);assert.equal(!!f.intent,helped);assert.equal(f.x,11.1);
  c.update({...s,clock:240,phaseFrame:240});assert.ok(f.intent);assert.equal(f.x,11.1);
 }
});

test('a reachable investigator takes priority over a closer fish trapped behind a reef',()=>{
 const world=createSchooling({floor:()=>-2.8,obstacles:[]});const trapped=world.fish.find(f=>f.kind==='koi')!,free=world.fish.find(f=>f.kind==='perch')!;
 for(const q of world.fish)q.active=q===trapped||q===free;
 Object.assign(trapped,{x:6.1,y:-.6,z:1.6});Object.assign(free,{x:.6,y:-.6,z:1.6});
 const obstacles=Array.from({length:24},(_,i)=>({x:6.1+Math.cos(i/24*Math.PI*2)*1.2,z:1.6+Math.sin(i/24*Math.PI*2)*1.2,radius:.36,bottom:-3,top:-.1,kind:'rock' as const}));
 const c=createEncounters(world.fish,{floor:()=>-2.8,obstacles});
 const obs=c.update({...initial,phase:'waiting',castCount:1});assert.equal(obs?.fishId,free.id);assert.equal(trapped.intent,undefined);assert.ok(free.intent);
});

test('near-fish casts produce frequent genuine bites with smooth travel, across species and personalities',()=>{
 let withinFive=0,withinEight=0,total=60;
 for(let trial=0;trial<total;trial++){
  const reef={floor:()=>-2.8,obstacles:[]},world=createSchooling(reef),kind=(['perch','koi','bream'] as const)[trial%3],f=world.fish.find(f=>f.kind===kind)!;
  for(const q of world.fish)q.active=q===f;
  const a=trial*2.399,d=1+trial%9*.22;
  Object.assign(f,{x:3.6+Math.cos(a)*d,z:1.6+Math.sin(a)*d,y:-.6-(trial%4)*.12,vx:0,vz:0,vy:0,heading:a+Math.PI*.7,seed:f.seed+trial});
  const c=createEncounters(world.fish,reef);let s: FishingState={...initial,phase:'waiting',castCount:1};
  for(let frame=0;frame<600;frame++){
   const before={x:f.x,z:f.z},obs=c.update(s);world.update(frame/60,{...s.boat,length:3.1,beam:2,depth:.18});
   assert.ok(Math.hypot(f.x-before.x,f.z-before.z)<.09,'no arrival teleport');
   s=step(s,{keys:[],encounter:obs});
   if(s.phase==='bite'){if(frame<=300)withinFive++;if(frame<=480)withinEight++;assert.equal(s.fishId,f.id);assert.ok(frame>=90,'retain visible anticipation');break;}
  }
 }
 assert.ok(withinFive/total>=.5,`${withinFive}/${total} in five seconds`);
 assert.ok(withinEight/total>=.9,`${withinEight}/${total} in eight seconds`);
});

test('an investigator that cannot make progress yields to another existing fish',()=>{
 const reef={floor:()=>-2.8,obstacles:[]},world=createSchooling(reef),first=world.fish.find(f=>f.kind==='perch')!,second=world.fish.find(f=>f.kind==='koi')!;
 for(const q of world.fish)q.active=q===first||q===second;
 Object.assign(first,{x:4.5,y:-.6,z:1.6});Object.assign(second,{x:2.3,y:-.6,z:1.6});
 const c=createEncounters(world.fish,reef);
 // A stationary obstruction is represented by withholding movement while the
 // controller runs; it must not reserve an unreachable meal indefinitely.
 for(let frame=0;frame<190;frame++){second.x=2.3+frame*.001;c.update({...initial,phase:'waiting',castCount:1,clock:frame,phaseFrame:frame});}
 assert.ok(first.active&&second.active);assert.equal(first.intent!.curiosity,undefined);
 assert.ok(second.intent?.curiosity);assert.notEqual(second.intent!.x,first.intent!.x);
});
