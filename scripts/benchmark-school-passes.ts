import {readFileSync} from 'node:fs';
import {createSchooling} from '../src/visual/schooling.ts';
import {floorHeight} from '../src/visual/lagoon-floor.ts';
const reef={floor:floorHeight,obstacles:JSON.parse(readFileSync(new URL('./fixtures/reef-species.json',import.meta.url),'utf8'))};
const world=createSchooling(reef),boat={x:0,z:0,vx:0,vz:0,heading:0,length:3.1,beam:2,depth:.18};
const entered=new Set<number>(),kinds=new Set<string>(),last=new Map<number,boolean>();let samples=0,total=0,min=Infinity;
for(let tick=0;tick<1800;tick++){
 world.update(tick/30,boat);
 if(tick%30===0){let count=0;const visible=new Set<number>();for(const f of world.fish){const inView=Math.hypot(f.x,f.z)<9;if(inView){count++;visible.add(f.school);kinds.add(f.kind);if(last.get(f.id)===false)entered.add(f.school);}last.set(f.id,inView);}samples++;total+=count;min=Math.min(min,count);}
}
console.log(JSON.stringify({seconds:60,population:world.fish.length,meanVisibleFish:total/samples,minVisibleFish:min,passingSchools:entered.size,visibleSpecies:[...kinds]}));
