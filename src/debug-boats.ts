import { BOATS, autoUpgradeBoat, type BoatLevel } from './game/progression';
import { initial, SPECIES, DAY_FRAMES, clampCast } from './game/fishing';
import type { FishingRuntime } from './runtime';

/** Dynamically imported only behind import.meta.env.DEV + ?debug=true. */
export function installBoatDebug(runtime:FishingRuntime,onChange:()=>void){
 const panel=document.createElement('section');panel.id='boat-debug';panel.setAttribute('aria-label','temporary boat testing');
 panel.style.cssText='position:absolute;right:18px;top:110px;background:#f8f1dc;color:#1f3d2b;padding:12px;border-radius:12px;max-width:250px;max-height:calc(100% - 130px);overflow:auto;font:12px Nunito Variable,sans-serif;box-shadow:0 4px 18px #0003;display:grid;gap:7px;z-index:10';
 panel.innerHTML='<strong>admin · test session</strong><label>vessel <select id="debug-vessel" aria-label="test vessel"></select></label><div><button id="debug-prev">← previous</button> <button id="debug-next">next →</button></div><div><button id="debug-fish">+1 fish</button> <button id="debug-five">+5 fish</button></div><button id="debug-reset">reset test progression</button><label>fish <select id="admin-species" aria-label="test fish"></select></label><button id="admin-fight">test reeling</button><button id="admin-release">end test encounter</button><label>light <select id="admin-light" aria-label="time of day"><option value="0">sunny noon</option><option value="0.5">golden hour</option></select></label><small>test changes are not saved. exit admin to return to your game.</small>';
 const select=panel.querySelector<HTMLSelectElement>('select')!;
 for(const b of BOATS){const option=document.createElement('option');option.value=String(b.level);option.textContent=`${b.level} · ${b.name}`;select.append(option);}
 function choose(level:number){runtime.updateState(s=>({...s,boatLevel:Math.max(1,Math.min(5,level)) as BoatLevel}));refresh();onChange();}
 function refresh(){select.value=String(runtime.state.boatLevel);panel.querySelector<HTMLButtonElement>('#debug-prev')!.disabled=runtime.state.boatLevel===1;panel.querySelector<HTMLButtonElement>('#debug-next')!.disabled=runtime.state.boatLevel===5;}
 function add(n:number){runtime.updateState(s=>autoUpgradeBoat({...s,caughtCount:s.caughtCount+n,log:[...s.log,...Array.from({length:n},(_,i)=>SPECIES[(s.caughtCount+i)%SPECIES.length].id)]}));refresh();onChange();}
 select.addEventListener('change',()=>choose(Number(select.value)));
 panel.querySelector('#debug-prev')!.addEventListener('click',()=>choose(runtime.state.boatLevel-1));
 panel.querySelector('#debug-next')!.addEventListener('click',()=>choose(runtime.state.boatLevel+1));
 panel.querySelector('#debug-fish')!.addEventListener('click',()=>add(1));panel.querySelector('#debug-five')!.addEventListener('click',()=>add(5));
 panel.querySelector('#debug-reset')!.addEventListener('click',()=>{runtime.updateState(s=>({...s,boatLevel:initial.boatLevel,caughtCount:0,log:[]}));refresh();onChange();});
 const fish=panel.querySelector<HTMLSelectElement>('#admin-species')!;
 for(const sp of SPECIES){const option=document.createElement('option');option.value=sp.id;option.textContent=sp.name;fish.append(option);}
 panel.querySelector('#admin-fight')!.addEventListener('click',()=>{
  const sp=SPECIES.find(sp=>sp.id===fish.value)!;
  runtime.updateState(s=>({...s,phase:'reeling',phaseFrame:0,tension:.25,progress:.04,fishPull:0,held:false,event:null,castCount:s.castCount+1,
   species:{id:sp.id,name:sp.name,note:sp.note,lengthCm:Math.round((sp.minCm+sp.maxCm)/2)},
   target:clampCast(s.boat,{x:s.boat.x+6,z:s.boat.z+2},s.boatLevel),boat:{...s.boat,vx:0,vz:0,destination:{x:s.boat.x,z:s.boat.z}}}));onChange();
 });
 panel.querySelector('#admin-release')!.addEventListener('click',()=>{runtime.updateState(s=>({...s,phase:'aim',phaseFrame:0,tension:0,progress:0,fishPull:0,held:false,event:null}));onChange();});
 panel.querySelector('#admin-light')!.addEventListener('change',e=>{runtime.updateState(s=>({...s,clock:Math.round(Number((e.target as HTMLSelectElement).value)*DAY_FRAMES)}));onChange();});
 for(const button of Array.from(panel.querySelectorAll('button')))button.style.cssText='padding:5px 8px;border-radius:8px;background:#dce4d0;color:#1f3d2b;font-size:11px';
 window.addEventListener('boat-upgraded',refresh);
 document.getElementById('game')!.append(panel);refresh();
}
