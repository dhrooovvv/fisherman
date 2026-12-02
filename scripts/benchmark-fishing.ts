/** Local deterministic player simulation, not measured human success rates. */
import {initial,step,rand,SPECIES,type FishingState} from '../src/game/fishing.ts';
import {createSchooling} from '../src/visual/schooling.ts';
import {createEncounters} from '../src/game/encounters.ts';
const rows=[];
for(const sp of SPECIES){
 const stats={species:sp.id,casts:Math.max(1,Math.min(1000,Math.floor(Number(process.env.FISHING_TRIALS)||200))),firstBites:0,bites:0,biteWithin5:0,biteWithin8:0,hooks:0,missedHooks:0,lineBreaks:0,slackLosses:0,catches:0,firstBiteSeconds:0,fightSeconds:0,encounterSeconds:0};
 for(let n=0;n<stats.casts;n++){
  const reef={floor:()=>-2.8,obstacles:[]},world=createSchooling(reef),fish=world.fish.find(f=>f.kind===sp.id)!;
  for(const f of world.fish)f.active=f===fish;
  const a=n*2.399,d=.7+rand(n+1,11)*1.8;
  Object.assign(fish,{x:3.6+Math.cos(a)*d,y:-.6,z:1.6+Math.sin(a)*d,heading:a+2,vx:0,vz:0,vy:0,size:fish.profile.size*(.84+.32*rand(n+1,4)),seed:fish.seed+n});
  const encounters=createEncounters(world.fish,reef);
  let s: FishingState={...initial,phase:'waiting',clock:4000,castCount:1,seed:n+1,caughtCount:5},firstBite=-1,hook=-1,down=false,nextDecision=0;
  // Same observable-input policy for all species: variable reaction latency,
  // delayed tension checks and occasional distracted holds, no future knowledge.
  const reaction=Math.round(60*(.22+rand(n+1,19)*.9));
  for(let f=0;f<2400;f++){
   const obs=encounters.update(s);world.update(f/60,{...s.boat,length:3.1,beam:2,depth:.18});
   if(s.phase==='bite')down=s.phaseFrame>=reaction;
   else if(s.phase==='reeling'){
    if(f>=nextDecision){down=s.tension<.68+rand(n+1,f)*.16;nextDecision=f+12+Math.floor(rand(n+1,f+1)*24);
     if(rand(n+1,f+7)<.06){down=true;nextDecision=f+48+Math.floor(rand(n+1,f+8)*42);}}
   }else down=false;
   const before=s;s=step(s,{keys:down?[' ']:[],encounter:obs});
   if(s.event==='bite'){stats.bites++;if(firstBite<0){firstBite=f;stats.firstBites++;stats.firstBiteSeconds+=f/60;if(f<=300)stats.biteWithin5++;if(f<=480)stats.biteWithin8++;}}
   if(s.event==='hook'){stats.hooks++;hook=f;}
   if(before.phase==='bite'&&s.phase!=='bite'&&s.event!=='hook')stats.missedHooks++;
   if(s.phase==='caught'||s.phase==='escaped'){
    if(s.phase==='caught')stats.catches++;
    if(s.event==='snap')stats.lineBreaks++;
    if(s.failReason.includes('slack'))stats.slackLosses++;
    if(hook>=0)stats.fightSeconds+=(f-hook)/60;
    stats.encounterSeconds+=f/60;break;
   }
  }
 }
 rows.push({...stats,postHookCatchRate:Math.round(stats.catches/Math.max(1,stats.hooks)*100),averageBiteSeconds:+(stats.firstBiteSeconds/Math.max(1,stats.firstBites)).toFixed(2),averageFightSeconds:+(stats.fightSeconds/Math.max(1,stats.hooks)).toFixed(2),averageEncounterSeconds:+(stats.encounterSeconds/stats.casts).toFixed(2)});
}
console.log(JSON.stringify(rows,null,2));
