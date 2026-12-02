import * as THREE from 'three';

/** One instanced draw: larger five-point stars, diamond glints and trailing dust.
 * All movement uses the visual clock, so pausing also pauses the celebration. */
export function createUpgradeMagic(parent:THREE.Object3D,reducedMotion=false){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=128;
  const c=canvas.getContext('2d')!;
  for(let kind=0;kind<2;kind++){
    const x=kind*128+64;
    const glow=c.createRadialGradient(x,64,0,x,64,60);
    glow.addColorStop(0,'rgba(255,231,151,.45)');glow.addColorStop(1,'rgba(255,231,151,0)');
    c.fillStyle=glow;c.fillRect(kind*128,0,128,128);
    c.beginPath();
    const tips=kind===0?5:4;
    for(let j=0;j<tips*2;j++){
      const a=-Math.PI/2+j*Math.PI/tips,r=j%2?(kind===0?23:9):52;
      const px=x+Math.cos(a)*r,py=64+Math.sin(a)*r;
      if(j===0)c.moveTo(px,py);else c.lineTo(px,py);
    }
    c.closePath();
    const fill=c.createLinearGradient(x,14,x,114);fill.addColorStop(0,'#fffbed');fill.addColorStop(.45,'#fff0b2');fill.addColorStop(1,'#eab65b');
    c.fillStyle=fill;c.fill();c.lineWidth=2;c.strokeStyle='#fff3c9';c.stroke();
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const plane=new THREE.PlaneGeometry(1,1);
  const geometry=new THREE.InstancedBufferGeometry();geometry.index=plane.index;
  geometry.setAttribute('position',plane.attributes.position);geometry.setAttribute('uv',plane.attributes.uv);
  const count=reducedMotion?9:78;
  const seeds=new Float32Array(count),kinds=new Float32Array(count),delays=new Float32Array(count);
  for(let i=0;i<count;i++){seeds[i]=i;kinds[i]=i<18?0:1;delays[i]=reducedMotion?0:(i<18?(i%6)*.055:.12+(i-18)/60*.62);}
  geometry.setAttribute('seed',new THREE.InstancedBufferAttribute(seeds,1));
  geometry.setAttribute('kind',new THREE.InstancedBufferAttribute(kinds,1));
  geometry.setAttribute('delay',new THREE.InstancedBufferAttribute(delays,1));geometry.instanceCount=count;
  const uniforms={elapsed:{value:100},footprint:{value:new THREE.Vector2(3,2)},atlas:{value:texture},quiet:{value:reducedMotion?1:0}};
  const material=new THREE.ShaderMaterial({uniforms,transparent:true,depthWrite:false,depthTest:true,toneMapped:false,
    vertexShader:`
      attribute float seed,kind,delay;uniform float elapsed,quiet;uniform vec2 footprint;
      varying vec2 texUv;varying float fade;
      void main(){
        float life=kind<.5?1.75:1.5;
        if(quiet>.5)life=1.;
        float age=elapsed-delay,p=clamp(age/life,0.,1.);
        float h=fract(sin(seed*127.1+31.7)*43758.5453);
        float angle=seed*2.399963+(quiet>.5?0.:p*(1.5+kind*.7));
        // Stars gather around the rail, swirl upward, then gently scatter.
        float spread=quiet>.5?0.:smoothstep(.25,1.,p)*(.28+kind*.28);
        vec3 center=vec3(cos(angle)*footprint.x*(.49+spread*.35),
          .32+(quiet>.5?.2:p*(.95+h*.65)),sin(angle)*footprint.y*(.62+spread*.5));
        if(kind>.5&&quiet<.5)center.y+=sin(p*3.14159)*.35;
        float size=kind<.5?mix(.28,.43,h):mix(.07,.16,h);
        if(seed>53.)size*=.65;
        size*=smoothstep(0.,.13,p)*(1.-smoothstep(.68,1.,p));
        float turn=quiet>.5?0.:(seed*.7+p*(kind<.5?1.5:-1.));
        vec2 corner=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*position.xy*size;
        vec4 viewCenter=viewMatrix*modelMatrix*vec4(center,1.);
        gl_Position=projectionMatrix*(viewCenter+vec4(corner,0.,0.));
        texUv=vec2((uv.x+kind)*.5,uv.y);
        fade=step(0.,age)*(1.-step(life,age))*smoothstep(0.,.10,p)*(1.-smoothstep(.55,1.,p));
      }`,
    fragmentShader:`uniform sampler2D atlas;varying vec2 texUv;varying float fade;
      void main(){vec4 c=texture2D(atlas,texUv);gl_FragColor=vec4(c.rgb,c.a*fade);}`});
  const mesh=new THREE.Mesh(geometry,material);mesh.name='upgrade-magic';mesh.frustumCulled=false;mesh.renderOrder=5;mesh.visible=false;parent.add(mesh);
  return {
    update(time:number,start:number,length:number,beam:number){
      const age=time-start;mesh.visible=age>=0&&age<(reducedMotion?1:2.6);
      if(mesh.visible){uniforms.elapsed.value=age;uniforms.footprint.value.set(length,beam);}
    },
    dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();texture.dispose();},
  };
}
