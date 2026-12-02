import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {initial,step,demoInput,SPECIES,fightRhythm,controls,type FishingState} from './fishing.ts';

function stateFor(id: typeof SPECIES[number]['id'], size = .5): FishingState {
 const sp=SPECIES.find(sp=>sp.id===id)!;
 return {...initial,phase:'reeling',phaseFrame:0,tension:.25,progress:.04,species:{id:sp.id,name:sp.name,note:sp.note,lengthCm:sp.minCm+(sp.maxCm-sp.minCm)*size}};
}
function reelSpecies(id: typeof SPECIES[number]['id'], size = .5) {
 let s=stateFor(id,size),frames=0,rests=0;
 for(;frames<1800&&s.phase==='reeling';frames++){
  const input=demoInput(s,frames);if(!input.keys.length)rests++;
  s=step(s,input,frames);
 }
 assert.equal(s.phase,'caught',id);assert.equal(s.log.at(-1),id);if(id!=='perch')assert.ok(rests>0,id);
 return frames;
}
test('each species has a distinct catch duration; all reward controlled reeling',()=>{
 const durations=SPECIES.map(sp=>reelSpecies(sp.id));
 assert.ok(durations[0]<durations[1]);assert.ok(durations[1]<durations[2]);assert.ok(durations[2]<durations[3]);
 assert.ok(durations[3]>durations[0]*2);
 for(const sp of SPECIES)assert.ok(reelSpecies(sp.id,1)>reelSpecies(sp.id,0),sp.id);
});
test('koi and carp runs are readable and releasing relieves strain for every species',()=>{
 for(const sp of SPECIES){
  const state={...stateFor(sp.id,1),tension:.7,progress:.5};
  let min=1,max=0;
  for(let f=0;f<360;f++){
   const rhythm=fightRhythm({...state,phaseFrame:f});min=Math.min(min,rhythm.pull);max=Math.max(max,rhythm.pull);
   assert.ok(rhythm.pull>=0&&rhythm.pull<=1);
   const released=step({...state,phaseFrame:f},{keys:[]},f);
   assert.ok(released.tension<state.tension);assert.ok(released.progress>.49);
  }
  if(sp.id==='koi'||sp.id==='carp')assert.ok(max-min>.7,sp.id);
  else assert.ok(max-min<.2,sp.id);
  if(sp.id==='carp'){
   let heldState: FishingState=state;
   for(let f=0;f<300&&heldState.phase==='reeling';f++)heldState=step(heldState,{keys:[' ']},f);
   assert.equal(heldState.event,'snap');
  }
 }
});
test('fight replay is deterministic and urgent tension warning overrides species cues',()=>{
 for(const sp of SPECIES){
  const run=()=>{let s=stateFor(sp.id);for(let f=0;f<180;f++)s=step(s,{keys:f%60<40?[' ']:[]},f);return s;};
  assert.deepEqual(run(),run());
  assert.match(controls({...stateFor(sp.id),tension:.9}),/ease off/);
  assert.match(controls(stateFor(sp.id)),new RegExp(sp.id));
 }
});
