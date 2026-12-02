import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,SPECIES,hookWindow,breakGrace,slackLimit,type FishingState} from './fishing.ts';
import {createSchooling} from '../visual/schooling.ts';
import {createEncounters} from './encounters.ts';

test('ordinary windows span 1.5–2.5 seconds; lantern carp retains a faster strike',()=>{
 for(const sp of SPECIES)for(const lengthCm of[sp.minCm,sp.maxCm]){
  const window=hookWindow({...sp,lengthCm})/60;
  if(sp.id==='carp')assert.ok(window<1);else assert.ok(window>=1.5&&window<=2.5);
 }
});
test('missing the first ordinary bite keeps the same real fish for one second chance',()=>{
 for(const kind of['perch','koi','bream'] as const){
  const reef={floor:()=>-2.8,obstacles:[]},world=createSchooling(reef),f=world.fish.find(f=>f.kind===kind)!;
  for(const other of world.fish)other.active=other===f;
  Object.assign(f,{x:3.6,y:-.65,z:1.6,vx:0,vz:0,vy:0});
  const c=createEncounters(world.fish,reef);let s: FishingState={...initial,phase:'waiting',castCount:1},bites=0,nibbles=0,quiet=0;
  for(let tick=0;tick<1000;tick++){
   const obs=c.update(s);world.update(tick/60,{...s.boat,length:3.1,beam:2,depth:.18});
   s=step(s,{keys:[],encounter:obs});
   if(s.event==='bite'){bites++;assert.equal(s.fishId,f.id);}
   if(s.event==='nibble')nibbles++;
   if(s.biteAttempts===1&&s.phase==='waiting'){quiet++;assert.notEqual(s.baitCue,'strike');}
   if(s.phase==='escaped')break;
  }
  assert.equal(bites,2,kind);assert.ok(quiet>=45);assert.ok(nibbles<=2);assert.equal(s.phase,'escaped');assert.equal(s.missedHooks,2);assert.equal(f.active,true);
 }
});
test('normal and perfect hooks both succeed; perfect hooks gain useful headway',()=>{
 const bite: FishingState={...initial,phase:'bite',biteAttempts:1,biteWindow:140,fishId:19};
 const normal=step({...bite,phaseFrame:45},{keys:[' ']}),perfect=step({...bite,phaseFrame:12},{keys:[' ']});
 for(const s of[normal,perfect]){assert.equal(s.phase,'reeling');assert.equal(s.fishId,19);}
 assert.equal(normal.hookQuality,'normal');assert.equal(perfect.hookQuality,'perfect');
 assert.ok(perfect.progress>normal.progress);assert.ok(perfect.stamina<normal.stamina);
 assert.ok(step(perfect,{keys:[' ']}).progress-perfect.progress>step(normal,{keys:[' ']}).progress-normal.progress);
});
test('a brief over-tension mistake warns first and can be recovered without losing progress',()=>{
 for(const species of SPECIES){
  let s: FishingState={...initial,phase:'reeling',caughtCount:5,species:{...species,lengthCm:species.maxCm},tension:.999,progress:.15};
  s=step(s,{keys:[' ']});assert.equal(s.phase,'reeling');assert.equal(s.strain,1);
  const progress=s.progress;
  for(let f=0;f<15;f++)s=step(s,{keys:[]});
  assert.equal(s.phase,'reeling');assert.equal(s.strain,0);assert.ok(s.tension<.9);assert.ok(s.progress>progress-.02);
  s={...s,tension:1.12,progress:0,strain:breakGrace(s)-1};
  s=step(s,{keys:[' ']});assert.equal(s.event,'snap');
 }
});
test('healthy tension reels faster; brief slack is recoverable and sustained neglect still loses fish',()=>{
 const base: FishingState={...initial,phase:'reeling',species:{...SPECIES[2],lengthCm:48},caughtCount:5,progress:.2};
 assert.ok(step({...base,tension:.5},{keys:[' ']}).progress>step({...base,tension:.9},{keys:[' ']}).progress);
 let s={...base,slack:slackLimit(base)-1};s=step(s,{keys:[' ']});assert.equal(s.phase,'reeling');assert.ok(s.slack<slackLimit(s)-1);
 s=step({...base,slack:slackLimit(base)},{keys:[]});assert.equal(s.phase,'escaped');assert.match(s.failReason,/slack/);
});
test('first catches have more breathing room without making rare carp trivial',()=>{
 for(const sp of SPECIES){
  const s: FishingState={...initial,phase:'reeling',species:{...sp,lengthCm:sp.maxCm},tension:.4};
  const beginner=step(s,{keys:[' ']}),experienced=step({...s,caughtCount:5},{keys:[' ']});
  if(sp.id==='carp'){assert.equal(beginner.tension,experienced.tension);assert.equal(breakGrace(s),breakGrace({...s,caughtCount:5}));}
  else {assert.ok(beginner.tension<experienced.tension);assert.ok(beginner.progress>experienced.progress);assert.ok(breakGrace(s)>breakGrace({...s,caughtCount:5}));}
 }
});
