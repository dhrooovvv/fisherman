import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,SPECIES,type FishingState} from './fishing.ts';
import {createSchooling,type ReefEnvironment} from '../visual/schooling.ts';
import {createEncounters} from './encounters.ts';

for(const sp of SPECIES)test(`${sp.id}: 30 independent casts hook a real fish at its natural habitat depth`,()=>{
 let attracted=0,bites=0,hooks=0;
 for(let trial=0;trial<30;trial++){
  const reef:ReefEnvironment={floor:()=>-2.8,obstacles:trial%2?[{x:4.7,z:2.7,radius:.23,bottom:-2.8,top:-1.05,kind:'plant'}]:[]};
  const world=createSchooling(reef),f=world.fish.find(f=>f.kind===sp.id)!;
  for(const other of world.fish)other.active=other===f;
  const size=f.profile.size*(.84+.32*(trial%5)/4),y=f.profile.habitat==='bottom'?-2.46:f.profile.habitat==='plant'?-2.2:f.profile.depth;
  Object.assign(f,{x:4.5+(trial%5)*.2,z:1.6,y,px:4.5,pz:1.6,py:y,size,radius:size*.85,halfHeight:size*.28,vx:0,vz:0,vy:0,heading:trial*2.399,path:[],nextPlan:0,escapeY:NaN,seed:f.seed+trial});
  const c=createEncounters(world.fish,reef);
  let s:FishingState={...initial,clock:4000,phase:'casting',castCount:1},interested=false;
  for(let frame=0;frame<900;frame++){
   const before={x:f.x,y:f.y,z:f.z},obs=c.update(s);world.update(frame/60,{...s.boat,length:3.1,beam:2,depth:.18});
   assert.ok(Math.hypot(f.x-before.x,f.y-before.y,f.z-before.z)<.09,'continuous approach, no teleport');
   if(f.intent?.cruise)interested=true;
   s=step(s,{keys:s.phase==='bite'&&s.phaseFrame>=18?[' ']:[],encounter:obs});
   if(s.event==='bite'){bites++;assert.equal(s.fishId,f.id);assert.equal(s.species.id,sp.id);}
   if(s.phase==='reeling'){hooks++;assert.equal(s.fishId,f.id);break;}
  }
  if(interested)attracted++;
 }
 assert.equal(attracted,30);assert.equal(bites,30);assert.equal(hooks,30);
});

test('bait attraction cancels stale school paths and planning grace without changing pose or velocity',()=>{
 const reef={floor:()=>-2.8,obstacles:[]},world=createSchooling(reef),f=world.fish.find(f=>f.kind==='perch')!;
 for(const other of world.fish)other.active=other===f;
 Object.assign(f,{x:5,y:-2.2,z:1.6,path:[{x:20,z:20}],waypoint:0,nextPlan:100,planningGrace:100,escapeY:-1.8,blocked:3,vx:.2,vz:.1});
 const before={x:f.x,y:f.y,z:f.z,vx:f.vx,vz:f.vz,heading:f.heading};
 createEncounters(world.fish,reef).update({...initial,phase:'waiting',castCount:1});
 assert.ok(f.intent?.cruise);assert.equal(f.path.length,0);assert.equal(f.nextPlan,0);assert.equal(f.planningGrace,0);assert.ok(Number.isNaN(f.escapeY));
 assert.deepEqual({x:f.x,y:f.y,z:f.z,vx:f.vx,vz:f.vz,heading:f.heading},before);
});

test('bottom fish can smoothly rise over a low reef to reach bait in a shallower clearing',()=>{
 const reef:ReefEnvironment={floor:()=>-2.8,obstacles:[{x:4.8,z:1.6,radius:.18,bottom:-2.8,top:-1.25,kind:'coral'}]};
 const world=createSchooling(reef),f=world.fish.find(f=>f.kind==='bream')!;
 for(const other of world.fish)other.active=other===f;
 Object.assign(f,{x:6.1,y:-2.4,z:1.6,vx:0,vz:0,vy:0,path:[],nextPlan:0});
 const c=createEncounters(world.fish,reef);let s:FishingState={...initial,phase:'waiting',clock:4000,castCount:1};let climbed=false;
 for(let frame=0;frame<900;frame++){
  const obs=c.update(s);world.update(frame/60,{...s.boat,length:3.1,beam:2,depth:.18});
  assert.ok(world.clear(f.x,f.y,f.z,f.radius,f.halfHeight));
  if(f.y>-1)climbed=true;
  s=step(s,{keys:s.phase==='bite'&&s.phaseFrame>=18?[' ']:[],encounter:obs});if(s.phase==='reeling')break;
 }
 assert.ok(climbed);assert.equal(s.phase,'reeling');assert.equal(s.fishId,f.id);
});

test('eligibility is the catch registry, not color: all decorative species ignore bait; carp needs gold',()=>{
 const reef={floor:()=>-2.8,obstacles:[]};
 for(const golden of[false,true]){
  const world=createSchooling(reef),carp=world.fish.find(f=>f.kind==='carp')!;
  for(const f of world.fish){f.active=!SPECIES.some(sp=>sp.id===f.kind)||f===carp;f.x=3.6;f.z=1.6;f.y=-.8;}
  createEncounters(world.fish,reef).update({...initial,phase:'waiting',castCount:1,clock:golden?4000:0});
  for(const f of world.fish.filter(f=>!SPECIES.some(sp=>sp.id===f.kind)))assert.equal(f.intent,undefined,f.kind);
  assert.equal(!!carp.intent,golden);
 }
});
