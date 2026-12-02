/** Species-isolated, deterministic casts at natural depths. No simulated bite injection. */
import {readFileSync} from 'node:fs';
import {initial,step,rand,SPECIES,type FishingState} from '../src/game/fishing.ts';
import {createSchooling,type ReefEnvironment} from '../src/visual/schooling.ts';
import {createEncounters} from '../src/game/encounters.ts';
import {floorHeight} from '../src/visual/lagoon-floor.ts';
import {swimCorridor} from '../src/visual/reef-navigation.ts';
const reefFile=process.env.FISHING_REEF ?? new URL('./fixtures/reef-species.json',import.meta.url);
const environments:Record<string,ReefEnvironment>={
 naturalDepth:{floor:()=>-2.8,obstacles:[]},
 vegetation:{floor:()=>-2.8,obstacles:[{x:4.7,z:2.7,radius:.23,bottom:-2.8,top:-1.05,kind:'plant'}]},
 ...(reefFile?{liveReef:{floor:floorHeight,obstacles:JSON.parse(readFileSync(reefFile,'utf8'))}}:{}),
};
const rows=[];
for(const [environment,reef] of Object.entries(environments)){
 // Identical world-space placements/headings/size fractions for every species.
 // In the live reef require a clear shallow corridor, while leaving deeper
 // habitat layers natural; fish must discover how to reach the same bait.
 const placements=[];
 for(let n=0;placements.length<30&&n<20000;n++){
  const a=rand(n+1,2)*Math.PI*2,d=.9+rand(n+1,3)*.9;
  const x=environment==='liveReef'?(rand(n+1,7)-.5)*44:3.6+d,z=environment==='liveReef'?(rand(n+1,9)-.5)*44:1.6;
  const tx=environment==='liveReef'?x+Math.cos(a)*d:3.6,tz=environment==='liveReef'?z+Math.sin(a)*d:1.6;
  if(environment==='liveReef'){
   const water=(px:number,pz:number)=>reef.floor(px,pz)<-.9&&!reef.obstacles.some(o=>-.4+.21>o.bottom&&-.4-.21<o.top&&Math.hypot(px-o.x,pz-o.z)<o.radius+.65);
   if(!water(x,z)||!swimCorridor({x,z},{x:tx,z:tz},water))continue;
   const natural=[reef.floor(x,z)+.34,reef.floor(x,z)+.60,-.48,-.95];
   if(natural.some(y=>reef.obstacles.some(o=>y+.21>o.bottom&&y-.21<o.top&&Math.hypot(x-o.x,z-o.z)<o.radius+.65)))continue;
  }
  placements.push({x,z,tx,tz,heading:a+Math.PI*.7,salt:n});
 }
 if(placements.length<30)throw Error(`insufficient placements in ${environment}`);
 for(const sp of SPECIES){
  const stats={environment,species:sp.id,casts:30,attracted:0,bites:0,withinFive:0,withinEight:0,hooks:0,meanBiteSeconds:0,failures:{} as Record<string,number>,trials:[] as unknown[]};
  for(let n=0;n<30;n++){
   const world=createSchooling(reef),fish=world.fish.find(f=>f.kind===sp.id)!,p=placements[n];
   for(const other of world.fish)other.active=other===fish;
   const size=fish.profile.size*(.84+.32*(n%5)/4),floor=reef.floor(p.x,p.z);
   const y=Math.max(floor+size*.28+.1,Math.min(-.14-size*.28,fish.profile.habitat==='bottom'?floor+.34:fish.profile.habitat==='plant'?floor+.60:fish.profile.depth));
   Object.assign(fish,{x:p.x,y,z:p.z,px:p.x,py:y,pz:p.z,size,radius:size*.85,halfHeight:size*.28,vx:0,vz:0,vy:0,heading:p.heading,path:[],waypoint:0,nextPlan:0,escapeY:NaN,seed:fish.seed+p.salt,anchorX:p.x,anchorZ:p.z});
   const encounters=createEncounters(world.fish,reef);
   const boat={...initial.boat,x:p.tx-3.5,z:p.tz,vx:0,vz:0,destination:{x:p.tx-3.5,z:p.tz}};
   let s:FishingState={...initial,phase:'casting',castCount:1,clock:4000,boat,target:{x:p.tx,z:p.tz}},attracted=false,bite=-1,hooked=false,closest=Infinity,maxDisplacement=0; const trace:unknown[]=[];
   for(let tick=0;tick<1200;tick++){
    const previous={x:fish.x,y:fish.y,z:fish.z};
    const obs=encounters.update(s);world.update(tick/60,{...s.boat,length:3.1,beam:2,depth:.18});
    maxDisplacement=Math.max(maxDisplacement,Math.hypot(fish.x-previous.x,fish.y-previous.y,fish.z-previous.z));
    if(maxDisplacement>.12)throw Error(`non-continuous approach: ${environment}/${sp.id}/${n+1}: ${maxDisplacement}`);
    if(fish.intent?.curiosity)attracted=true;
    if(tick%60===0)trace.push({tick,x:fish.x,y:fish.y,z:fish.z,intent:fish.intent,path:fish.path.length,waypoint:fish.waypoint,nextPlan:fish.nextPlan,blocked:fish.blocked,phase:s.phase});
    closest=Math.min(closest,Math.hypot(fish.x-p.tx,fish.z-p.tz));
    s=step(s,{keys:s.phase==='bite'&&s.phaseFrame>=18?[' ']:[],encounter:obs});
    if(s.event==='bite'&&bite<0){bite=tick/60;stats.bites++;stats.meanBiteSeconds+=bite;if(bite<=5)stats.withinFive++;if(bite<=8)stats.withinEight++;}
    if(s.phase==='reeling'){hooked=true;stats.hooks++;break;}
    if(s.phase==='escaped')break;
   }
   if(attracted)stats.attracted++;
   const reason=hooked?'hooked':!attracted?'no reachable attraction':bite>=0?'missed hook':closest>.8?'approach stalled or too slow':'arrival depth / inspection';
   if(!hooked)stats.failures[reason]=(stats.failures[reason]??0)+1;
   stats.trials.push({cast:n+1,start:{x:p.x,y,z:p.z},target:{x:p.tx,z:p.tz},attracted,biteSeconds:bite,hooked,closest:+closest.toFixed(3),maxDisplacement:+maxDisplacement.toFixed(5),reason,...(!hooked?{trace}:{})});
  }
  stats.meanBiteSeconds=+(stats.meanBiteSeconds/Math.max(1,stats.bites)).toFixed(2);rows.push(stats);
 }
}
console.log(JSON.stringify(rows,null,2));
