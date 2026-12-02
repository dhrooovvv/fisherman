import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSchooling } from '../visual/schooling.ts';
import { createEncounters } from './encounters.ts';
import { initial, step, demoInput, SPECIES, hookWindow, rand, type FishingState } from './fishing.ts';

function setup(id: typeof SPECIES[number]['id'], size=.5) {
 const reef={floor:()=>-2.8,obstacles:[]}, world=createSchooling(reef), fish=world.fish.find(f=>f.kind===id)!;
 for(const f of world.fish) f.active=f===fish;
 fish.size=fish.profile.size*(.84+size*.32);fish.radius=fish.size*.85;fish.halfHeight=fish.size*.28;
 while(rand(fish.seed,13)<.2)fish.seed++;
 Object.assign(fish,{x:6,z:1.6,y:-.65,px:6,pz:1.6,py:-.65,path:[],nextPlan:0,vx:0,vz:0});
 const encounters=createEncounters(world.fish,reef);
 let state: FishingState={...initial,clock:4500}; let frame=0;
 return {world,fish,encounters,get state(){return state},tick(keys?:string[]){
  const observation=encounters.update(state);
  const before={x:fish.x,z:fish.z};
  world.update(frame/60,{...state.boat,length:3.1,beam:2,depth:.18});
  assert.ok(Math.hypot(fish.x-before.x,fish.z-before.z)<.12,'attraction must not teleport');
  state=step(state,{...demoInput(state,frame),...(keys?{keys}:{}),encounter:observation},frame++);return state;
 }};
}

test('every species and size attracts an existing fish, hooks that exact identity and removes it only on landing',()=>{
 for(const sp of SPECIES)for(const size of[0,.5,1]){
  const e=setup(sp.id,size);let bites=0,hooks=0;
  for(let i=0;i<60*50;i++){
   const s=e.tick();if(s.event==='bite'){bites++;assert.equal(s.fishId,e.fish.id);assert.equal(s.species.id,sp.id);assert.equal(s.species.visualSize,e.fish.size);}
   if(s.event==='hook'){hooks++;assert.equal(s.fishId,e.fish.id);}
   if(s.phase==='caught'){e.encounters.update(s);break;}
  }
  assert.equal(e.state.phase,'caught',sp.id);assert.equal(bites,1);assert.equal(hooks,1);assert.equal(e.state.caughtCount,1);assert.ok(e.state.species.weightKg!>0);assert.equal(e.fish.active,false);
  const old={x:e.fish.x,z:e.fish.z};e.encounters.update({...e.state,clock:e.state.clock+60*46,phase:'aim'});
  assert.equal(e.fish.active,true);assert.ok(Math.hypot(e.fish.x-e.state.target.x,e.fish.z-e.state.target.z)>28);assert.notDeepEqual({x:e.fish.x,z:e.fish.z},old);
 }
});

test('empty water never invents a bite and ordinary early taps leave living investigators interested',()=>{
 let s: FishingState={...initial,phase:'waiting',castCount:1};
 for(let i=0;i<1082;i++)s=step(s,{keys:[],encounter:null});
 assert.equal(s.phase,'escaped');assert.equal(s.fishId,null);assert.equal(s.caughtCount,0);
 const e=setup('koi');while(e.state.phase!=='waiting')e.tick();e.tick([' ']);for(let n=0;n<12;n++)e.tick([]);assert.equal(e.state.phase,'waiting');assert.equal(e.fish.active,true);
});

test('hook windows shrink with size; a second missed strike and prolonged slack escape for every species',()=>{
 for(const sp of SPECIES){
  const small={...sp,lengthCm:sp.minCm},large={...sp,lengthCm:sp.maxCm};assert.ok(hookWindow(small)>hookWindow(large));
  let s: FishingState={...initial,phase:'bite',biteAttempts:2,species:large,fishId:3,biteWindow:hookWindow(large),phaseFrame:hookWindow(large)-1};
  s=step(s,{keys:[]});assert.equal(s.phase,'escaped');assert.match(s.failReason,/late/);
  s=step({...initial,phase:'bite',species:large,fishId:3,biteWindow:hookWindow(large),phaseFrame:hookWindow(large)-2},{keys:[' ']});assert.equal(s.phase,'reeling');
  for(let f=0;f<300&&s.phase==='reeling';f++)s=step(s,{keys:[]});assert.equal(s.phase,'escaped');assert.match(s.failReason,/slack/);
 }
});

test('lantern carp refuses bait outside golden hour and decorative fish never receive bait intents',()=>{
 const e=setup('carp');for(let i=0;i<120;i++){
  const s={...initial,phase:'waiting' as const,clock:i,castCount:1};assert.equal(e.encounters.update(s),null);
 }
 const world=createSchooling({floor:()=>-2.8,obstacles:[]});const decorative=world.fish.find(f=>f.kind==='tang')!;decorative.x=3.6;decorative.z=1.6;
 const c=createEncounters(world.fish,{floor:()=>-2.8,obstacles:[]});c.update({...initial,phase:'waiting',castCount:1});assert.equal(decorative.intent,undefined);
});

test('nibbles are not hook windows; early ordinary taps are harmless and rare fish can still break the line',()=>{
 const e=setup('koi');e.tick([' ']);
 while(e.state.phase!=='waiting')e.tick([]);
 e.tick([]);
 // A nibble remains harmless even when shorter inspections skip nibbles in
 // some natural encounters. It cannot itself create a hook window.
 const sp=SPECIES.find(sp=>sp.id==='koi')!;
 let state=step(e.state,{keys:[],encounter:{fishId:e.fish.id,fish:{...sp,lengthCm:45},cue:'nibble',position:{x:e.fish.x,y:e.fish.y,z:e.fish.z}}});
 assert.equal(state.phase,'waiting');assert.equal(state.event,'nibble');
 state=step(state,{keys:[' '],encounter:null});
 for(let n=0;n<14&&state.phase==='waiting';n++)state=step(state,{keys:[],encounter:null});
 assert.equal(state.phase,'waiting');assert.equal(state.caughtCount,0);assert.ok(e.fish.active);
 for(const sp of SPECIES.filter(sp=>sp.id==='carp')){
  let s: FishingState={...initial,phase:'reeling',species:{...sp,lengthCm:sp.maxCm},tension:.3};
  for(let n=0;n<600&&s.phase==='reeling';n++)s=step(s,{keys:[' ']});assert.equal(s.event,'snap',sp.id);
 }
});

test('several fish may investigate, but only one identity can strike and be hooked',()=>{
 const reef={floor:()=>-2.8,obstacles:[]},world=createSchooling(reef);
 const pair=[world.fish.find(f=>f.kind==='perch')!,world.fish.find(f=>f.kind==='koi')!];
 for(const f of world.fish)f.active=pair.includes(f);
 pair.forEach((f,i)=>{while(rand(f.seed,13)<.2)f.seed++;Object.assign(f,{x:3.6+(i?1.3:-1.3),z:1.6,y:-.6,px:3.6+(i?1.3:-1.3),pz:1.6,py:-.6,vx:0,vz:0,path:[],nextPlan:0});});
 const c=createEncounters(world.fish,reef);let s: FishingState={...initial,phase:'waiting',clock:4500,castCount:1},identity:number|null=null,bites=0;
 for(let n=0;n<1800;n++){
  const obs=c.update(s);world.update(n/60,{...s.boat,length:3.1,beam:2,depth:.18});s=step(s,{...demoInput(s,n),encounter:obs});
  if(s.event==='bite'){bites++;identity=s.fishId;}
  if(identity!==null&&['bite','reeling','caught'].includes(s.phase))assert.equal(s.fishId,identity);
  if(s.phase==='caught'){c.update(s);break;}
 }
 assert.equal(bites,1);assert.equal(s.caughtCount,1);assert.equal(pair.filter(f=>!f.active).length,1);
});
