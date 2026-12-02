const urls=import.meta.glob('../assets/audio/compact/*.m4a',{eager:true,query:'?url',import:'default'}) as Record<string,string>;
export function sound(){
 let enabled=false,context:AudioContext|undefined,lastDanger=-10;
 const clips=new Map<string,HTMLAudioElement>();
 for(const [key,url] of Object.entries(urls)){const name=key.split('/').pop()!.replace('.m4a','');const a=new Audio(url);a.preload='none';a.volume=name==='ocean'?.23:name==='music'?.12:.5;a.loop=name==='ocean'||name==='music';clips.set(name,a)}
 const stop=()=>{for(const a of clips.values())a.pause()};
 const start=()=>{try{context??=new AudioContext();void context.resume();}catch{}for(const name of ['ocean','music'])clips.get(name)?.play().catch(()=>{})};
 function tone(frequency:number,length:number,gain:number,delay=0){if(!context)return;const t=context.currentTime+delay,o=context.createOscillator(),g=context.createGain();o.type='sine';o.frequency.setValueAtTime(frequency,t);o.frequency.exponentialRampToValueAtTime(frequency*.72,t+length);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(gain,t+.008);g.gain.exponentialRampToValueAtTime(.001,t+length);o.connect(g);g.connect(context.destination);o.start(t);o.stop(t+length+.01);o.onended=()=>{o.disconnect();g.disconnect()};}
 return {get enabled(){return enabled},toggle(){enabled=!enabled;enabled?start():stop();return enabled},pause:stop,resume(){if(enabled)start()},event(event:string|null,reward=1){
  if(!enabled||!event)return;
  if(event==='nibble'){tone(820,.08,.035);return;}
  if(event==='danger'){const now=context?.currentTime??0;if(now-lastDanger<.8)return;lastDanger=now;tone(180,.16,.045);tone(140,.12,.035,.19);return;}
  if(event==='bite'){tone(420,.15,.055);tone(600,.1,.04,.12);}
  if(event==='hook')tone(1100,.13,.04);
  if(event==='catch'){tone(660,.18,.035*reward);tone(880,.22,.03*reward,.09);tone(1320,.3,.025*reward,.2);}
  const a=clips.get(event);if(a){a.currentTime=0;a.play().catch(()=>{})}
 }};
}
