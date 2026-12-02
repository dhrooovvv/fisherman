import {readFileSync} from 'node:fs';
import {createSchooling} from '../src/visual/schooling.ts';
import {floorHeight} from '../src/visual/lagoon-floor.ts';
const reef={floor:floorHeight,obstacles:JSON.parse(readFileSync(new URL('./fixtures/reef-species.json',import.meta.url),'utf8'))};
const world=createSchooling(reef),boat={x:0,z:0,vx:0,vz:0,heading:.3,length:6.3,beam:2.6,depth:.8};
const jumps:unknown[]=[];
const tracks=world.fish.map(f=>({id:f.id,kind:f.kind,slowWindows:0,totalWindows:0,travel:0,maxStep:0,reversals:0,lastVX:f.vx,lastVZ:f.vz}));
for(let frame=0;frame<1800;frame++){
 const before=world.fish.map(f=>({x:f.x,y:f.y,z:f.z}));world.update(frame/30,boat);
 for(const f of world.fish){const r=tracks[f.id],old=before[f.id],d=Math.hypot(f.x-old.x,f.z-old.z);if(Math.hypot(d,f.y-old.y)>.12)jumps.push({frame,id:f.id,kind:f.kind,before:old,after:{x:f.x,y:f.y,z:f.z},blocked:f.blocked,path:f.path.length,waypoint:f.waypoint});r.travel+=d;r.maxStep=Math.max(r.maxStep,Math.hypot(d,f.y-old.y));
  const speed=Math.hypot(f.vx,f.vz),oldSpeed=Math.hypot(r.lastVX,r.lastVZ);
  if(speed>.04&&oldSpeed>.04&&(r.lastVX*f.vx+r.lastVZ*f.vz)/(speed*oldSpeed)<-.5)r.reversals++;
  r.lastVX=f.vx;r.lastVZ=f.vz;
  if(frame%150===149){r.totalWindows++;if(r.travel<.4&&f.kind!=='puffer')r.slowWindows++;r.travel=0;}
 }
}
const byKind=Object.fromEntries([...new Set(tracks.map(t=>t.kind))].map(kind=>{const ts=tracks.filter(t=>t.kind===kind);return[kind,{fish:ts.length,slowWindows:ts.reduce((a,t)=>a+t.slowWindows,0),totalWindows:ts.reduce((a,t)=>a+t.totalWindows,0),reversals:ts.reduce((a,t)=>a+t.reversals,0)}]}));
console.log(JSON.stringify({seconds:60,jumps,byKind,slowWindows:tracks.reduce((a,t)=>a+t.slowWindows,0),reversals:tracks.reduce((a,t)=>a+t.reversals,0),maxStep:Math.max(...tracks.map(t=>t.maxStep)),worst:tracks.sort((a,b)=>b.slowWindows-a.slowWindows).slice(0,12).map(r=>({...r,fish:world.fish[r.id]}))},null,2));
