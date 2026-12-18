// A breaking wave has a short, continuously fed face, detached rolling
// lobes and free droplets. They share a takeoff point on the wave train
// and a single instanced draw, including the tiny ballistic droplets.
import * as T from 'three';
import {center,width,level,rand,smooth} from './world.js';

const vertex=/* glsl */`
  #include <common>
  #include <packing>
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform sampler2D directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
  #endif
  uniform sampler2D grain;
  attribute vec4 launch; // position and time since first release
  attribute vec4 flow;   // velocity xz, initial lift speed, signed width
  attribute vec4 crest;  // seed (negative on spilling fronts), feeding duration, change in height, fade
  varying vec3 point,fold;
  varying vec4 sheet;
  varying vec4 air;
  float shadowAt(vec3 p){
    float shadow=1.;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      vec4 q=directionalShadowMatrix[0]*vec4(p,1.);
      vec3 uvz=q.xyz/q.w;
      if(all(greaterThan(uvz,vec3(0.))) && all(lessThan(uvz,vec3(1.)))){
        float depth=unpackRGBAToDepth(texture2D(directionalShadowMap[0],uvz.xy));
        shadow=.17+.83*step(uvz.z+directionalLightShadows[0].shadowBias,depth);
      }
    #endif
    return shadow;
  }
  void main() {
    // Cull entire waiting or spent packets before either texture lookup.
    if(crest.w<.01){gl_Position=vec4(0.,0.,2.,1.);return;}
    float s=position.x, v=position.y, seed=abs(crest.x);
    float speed=length(flow.xy), span=abs(flow.w), age=max(launch.w,0.);
    vec2 axis=flow.xy/speed, crossflow=vec2(axis.y,-axis.x);
    vec4 mvPosition;
    vec4 h=fract((seed*83.+position.z)*vec4(.1031,.9631,.4437,.7289));
    h+=dot(h,h.wzyx+31.32);
    h=fract((h.xxyz+h.yzww)*h.zywx);
    if(position.z>0.&&position.z<=6.){
      // Small drops entrained by the bursting lip. Each quad follows its
      // own trajectory and stretches along its projected velocity.
      float t=max(0.,age-.73*crest.y*h.x);
      float up=flow.z*(.91+.43*h.z);
      float fall=t*4.905/up;
      vec2 jet=axis*(.65+.20*speed+1.04*h.x)+crossflow*(h.y-.5)*3.;
      vec2 p=launch.xz+t*jet+crossflow*(h.w-.5)*span;
      point=vec3(p.x,launch.y+t*(up-4.905*t),p.y);
      mvPosition=viewMatrix*vec4(point,1.);
      vec3 velocity=mat3(viewMatrix)*vec3(jet.x,up-9.81*t,jet.y);
      // Approaching the eye also moves an off-axis drop across the image.
      vec2 trail=velocity.xy+velocity.z*mvPosition.xy/max(.25,-mvPosition.z);
      float size=.0037+.0087*h.w*h.w;
      float w=max(size,-.00089*mvPosition.z), len=length(trail);
      vec2 along=len>.001?trail/len:vec2(0.,1.);
      mvPosition.xy+=vec2(along.y,-along.x)*s*w+along*v*(w+.006*len);
      sheet=vec4(s,v,h.z,h.y);
      float alpha=smoothstep(.0,.16,fall)*(1.-smoothstep(.72,1.,fall));
      air=vec4(-1.,crest.w*alpha*min(1.,size*1.56/w),shadowAt(point),0.);
      fold=vec3(0.);
    } else {
      bool spray=position.z>6.;
      if(spray){
        s=1.18*(h.x-.5);
        v=.54+.37*h.y;
      }
      float phase=s*(3.43+2.03*seed)+25.*seed;
      float lobe=sin(phase)+.26*sin(2.07*phase+4.*seed);
      bool rolling=flow.w<0.;
      float feed=crest.y*(1.+.178*lobe-.19*s*s);
      // Each row owns a fixed release time. Unfed rows coincide at the
      // root. Feeding a new row never changes a flying parcel's velocity.
      float released=rolling?0.:min(age,feed*(1.-v));
      float life=age-released, t=released/feed;
      // Warp the material in release coordinates to carry bubbles and
      // holes around the overturning lip along with the water.
      vec2 local=vec2(.28*span*s,rolling?.31*v:1.39*released)+seed*vec2(4.76,2.93);
      // Keep the finest bubble frequencies out of the coarse mesh.
      vec3 rough=textureLod(grain,local,2.).rgb-.5;
      // The rolling front travels more slowly than its already aerated
      // stream. Short tongues carry that excess momentum over the lip.
      float spill=crest.x<0.?.65*clamp(speed-2.95,0.,3.4)*(.48+.185*lobe+.27*rough.g):0.;
      float lift, advance, spread, y;
      if(rolling){
        // A crescent of aerated water tumbles about its centre of mass.
        // The angular offset and radius vary along the lip so contiguous
        // chunks fold over and break up at different times.
        float spin=6.32+2.96*seed+.72*(s+lobe);
        float theta=4.11*v+spin*life-3.36+.21*lobe+.43*rough.g;
        float radius=(.101+.064*seed)*sqrt(max(.0,1.-s*s))*(1.+.15*lobe+.42*rough.b);
        vec2 arc=vec2(sin(theta),cos(theta));
        lift=flow.z*(.93+.068*lobe-.187*s*s+.097*rough.b);
        advance=life*(.73+.164*speed+.57*seed+.23*rough.r+1.08*spill+.44*(v-.5))+radius*arc.x;
        spread=.5*span*s+life*(.42*s+.66*(seed-.5)+.48*rough.g);
        y=launch.y+life*(lift-4.905*life)+radius*arc.y*(1.-.61*smoothstep(.27,.62,life))-.054;
        vec2 side=axis*arc.x+crossflow*(.6*s-.28*cos(phase));
        fold=vec3(side.x,arc.y,side.y);
      } else {
        // The moving crest feeds faster parcels into the back of the fold.
        lift=flow.z*(.94+.081*lobe-.36*s*s+.17*rough.b+.067*sin(5.7*t+phase));
        float feedSpeed=min(1.56,.25*speed);
        float speedOut=.52+.227*speed+.45*t+.37*rough.r+.16*lobe+spill;
        advance=feedSpeed*released+speedOut*life;
        spread=.5*span*s+life*(.48*s+.27*sin(phase)+.43*rough.g);
        y=launch.y+crest.z*t+life*(lift-4.905*life);
        y-=.102*(1.-smoothstep(0.,.14,life))+.054*s*s;
        float rise=lift-9.81*life-crest.z/feed;
        float run=speedOut-feedSpeed-.45*life/feed;
        vec2 side=crossflow*(.24*cos(phase)-.62*s);
        fold=vec3(-axis.x*rise-side.x*run,run,-axis.y*rise-side.y*run);
      }
      vec2 p=launch.xz+axis*advance+crossflow*spread;
      point=vec3(p.x,y,p.y);
      sheet=vec4(local*(crest.x<0.?1.63:1.18),s,v);
      // The receiving water falls away below a spilling front. Estimate
      // its descent for breakup only. The mesh keeps its ballistic height,
      // and the river depth test clips it at the actual surface.
      float fallSpeed=lift+.61*spill;
      air=vec4(4.905*life/max(.4,fallSpeed),crest.w,shadowAt(point),life*(fallSpeed-4.905*life));
      mvPosition=viewMatrix*vec4(point,1.);
      if(spray){
        // Fine spray loses momentum close to the lip. Sample the very
        // same curling surface so wisps stay attached through overturn.
        float radius=(.074+.06*h.w)*smoothstep(0.,.14,life);
        vec2 offset=vec2(position.x+.50*position.y*(h.z-.5),(.55+.22*h.y)*position.y);
        mvPosition.xy+=offset*radius;
        float opacity=smoothstep(.0,.27,air.x)*(1.-smoothstep(.44,.86,air.x));
        air.xy=vec2(-2.,crest.w*opacity);
        sheet=vec4(position.xy,local+.22*life);
      }
    }
    air.y*=smoothstep(.64,1.74,-mvPosition.z);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }
`;

const fragment=/* glsl */`
  #include <fog_pars_fragment>
  uniform sampler2D grain;
  uniform vec3 sunDir;
  uniform vec2 climate;
  varying vec3 point,fold;
  varying vec4 sheet;
  varying vec4 air;
  vec4 foam(vec3 view){
    vec3 geometric=cross(dFdx(point),dFdy(point));
    vec3 facet=geometric*inversesqrt(max(1.e-18,dot(geometric,geometric)));
    vec3 n=fold*inversesqrt(max(.0001,dot(fold,fold)));
    float incidence=dot(n,view);
    n=mix(n*sign(incidence),facet,.13);
    vec3 patchNoise=texture2D(grain,sheet.xy*vec2(.83,1.19)).rgb;
    vec4 bubbles=texture2D(grain,sheet.xy*vec2(3.48,4.38)+.156*patchNoise.gr);
    // Intersect warped slopes at two frequencies. The oblique view from
    // the kayak can magnify just a few centimetres over hundreds of pixels.
    float strands=smoothstep(.043,.29,abs(bubbles.g-bubbles.r)+.62*abs(patchNoise.g-.5));
    // Use the bubble edges already stored in the alpha channel.
    float density=.52*patchNoise.b+.48*bubbles.b+.32*(strands-.45)
                 +.23*(patchNoise.r-.5)+.28*(bubbles.a-.435);
    // Make the holes larger as the aerated film thins. Fade every
    // geometric boundary even where the material texture is bright.
    float edge=abs(sheet.z);
    float tear=.206*air.x+.065*sheet.w+.14*edge*edge;
    float cover=smoothstep(.115,.48,density-tear);
    cover*=1.-smoothstep(.38,.92,edge);
    cover*=smoothstep(.03,.25,sheet.w)*(1.-smoothstep(.65,.95,sheet.w));
    cover*=air.y*(1.-smoothstep(.56,1.,air.x))*smoothstep(.015,.10,air.w);
    cover*=.09+.91*smoothstep(.06,.46,abs(incidence));
    if(cover<.012)discard;
    float sun=dot(n,sunDir)+.58*dot(bubbles.rg-.5,sunDir.xz);
    float through=max(0.,dot(-view,sunDir));
    float rim=1.-abs(dot(view,n));
    float expose=.196+.46*max(0.,sun)+.23*through+.17*rim+.11*n.y;
    vec3 scatter=mix(vec3(.39,.61,.68),vec3(.99,1.03,1.),smoothstep(.20,.82,density+.37*n.y));
    return vec4(scatter*(expose+.57*density+.28*strands),.77*cover);
  }
  void main(){
    vec3 view=normalize(cameraPosition-point);
    vec4 froth;
    if(air.x< -1.5){
      vec3 spray=texture2D(grain,sheet.zw+.086*sheet.xy).rgb;
      vec3 fine=texture2D(grain,.49*sheet.xy+sheet.wz+.061*spray.rg).rgb;
      vec2 q=sheet.xy+.62*(spray.rg-.5);
      float rim=smoothstep(.0,.80,1.-dot(q,q))*smoothstep(.0,.51,1.-dot(sheet.xy,sheet.xy));
      float bits=smoothstep(.39,.68,.63*fine.b+.37*spray.b+.47*(fine.g-fine.r));
      froth=vec4(vec3(.77+.52*bits),.46*air.y*bits*rim);
    }else if(air.x<0.){
      float r=1.-dot(sheet.xy,sheet.xy);
      float glint=smoothstep(.12,.55,sheet.x+.33*sheet.y)+sheet.z;
      froth=vec4(vec3(.66+.61*glint),air.y*smoothstep(.02,.79,r));
    }else{
      froth=foam(view);
    }
    vec3 lit=mix(vec3(.13,.22,.25),vec3(.92,1.,.99),air.z);
    lit*=mix(vec3(1.),vec3(1.16,.85,.68),climate.x)*mix(vec3(1.),vec3(.68,.75,.79),climate.y);
    gl_FragColor=vec4(lit*froth.rgb,froth.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export function makeSpindrift(ctx,group){
  const {water,sim,camera,params,low}=ctx;
  if(!water?.atlas||!water.crestAt)return {update(){}};
  const cap=low?14:28, columns=low?8:10, rows=low?4:5;
  const shape=new T.InstancedBufferGeometry();
  // Spend all rows on the visible film. The edge masks end at these UVs.
  const points=[],indices=[];
  for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
    points.push(.92*(2*i/columns-1),.03+.92*j/rows,0);
    if(i===columns||j===rows)continue;
    const a=j*(columns+1)+i,b=a+columns+1;
    indices.push(a,b,a+1,b,b+1,a+1);
  }
  // Give the outermost row's triangle budget to the beads and spray.
  const drops=low?8:10;
  for(let i=1;i<=drops;i++){
    const a=points.length/3;
    points.push(-1,-1,i,1,-1,i,-1,1,i,1,1,i);
    indices.push(a,a+1,a+2,a+2,a+1,a+3);
  }
  shape.setAttribute('position',new T.Float32BufferAttribute(points,3));
  shape.setIndex(indices);
  const data=new Float32Array(cap*12);
  const buffer=new T.InstancedInterleavedBuffer(data,12);
  buffer.setUsage(T.DynamicDrawUsage);
  for(const [i,name] of ['launch','flow','crest'].entries()){
    shape.setAttribute(name,new T.InterleavedBufferAttribute(buffer,4,i*4));
  }
  const climate=new T.Vector2();
  const mat=new T.ShaderMaterial({
    uniforms:{...T.UniformsUtils.merge([T.UniformsLib.lights,T.UniformsLib.fog]),
      grain:{value:water.atlas},sunDir:{value:ctx.sunDir},climate:{value:climate}},
    vertexShader:vertex,fragmentShader:fragment,
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    // The camera and split-view passes identify water by its original alpha.
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,blendEquationAlpha:T.AddEquation,
    fog:true,lights:true
  });
  const mesh=new T.Mesh(shape,mat);
  mesh.name='Breaking crests';
  mesh.frustumCulled=false;
  mesh.receiveShadow=true;
  mesh.renderOrder=12;
  mesh.visible=false;
  shape.instanceCount=0;
  group.add(mesh);

  const s={}, ahead={}, direction=new T.Vector3();
  const born=new Float64Array(cap);
  const rate=low?10:13, probes=low?4:5;
  const history=Math.ceil(.73*rate); // Include descending lips on a camera cut.
  const fronts=[{},{}];
  let count=0, tick=-1,lastZ=-200,lastX=-200;

  // Search two narrow swaths for a crest with a steep downstream face.
  // Weight both the instantaneous height and its value at the end of
  // takeoff. This favours building waves over steep but receding fronts.
  // The swaths only place new emissions. Once airborne, every parcel
  // moves in world coordinates, even through a turn of the kayak.
  function burst(j,time,hull){
    const groupId=j&1, last=fronts[groupId], eye=camera.position;
    const when=j/rate, lag=when-time;
    const rng=rand(Math.imul(j,0x2c1b3c6d)^83091);
    // Raised views share each eight ticks between both central swaths,
    // the near lip and the two shoulders. Rotate their order as a block
    // to vary the gaps between close bursts. Keep the central swaths
    // alone beside a hull or a low lens, including during a flood.
    const spread=!hull&&eye.y-level(eye.z)-(sim.surging?sim.stage(eye.z):0)>1.1;
    const shift=spread?Math.floor(4*rand((j>>3)^73043)()):0;
    const slot=(j+2*shift)&7;
    const close=spread&&(slot&3)===0, flank=spread&&(slot&3)===1;
    const across=flank?((slot&4)?-4.19:4.19):0;
    const d=close?4.43:flank?7.28:(groupId?12.35:6.55)+(hull?5:0);
    const field=groupId&&!flank?2.65:1.78;
    const reach=close?.59:flank?2.24:groupId?2.45:1.37;
    let x,z,height,vx,vz,speed,score=0,power,riseSpeed;
    const along=spread&&!close?probes-1:probes;
    for(let i=0;i<probes*along;i++){
      const u=2*(i%probes+.21+.58*rng())/probes-1;
      const v=2*((i/probes|0)+.21+.58*rng())/along-1;
      const lateral=across+u*field;
      const dx=(d+v*reach)*direction.x-lateral*direction.z;
      const dz=(d+v*reach)*direction.z+lateral*direction.x;
      const a=eye.x+dx,b=eye.z+dz;
      if(b<29||b>82||Math.abs(a-center(b))>.79*width(b))continue;
      if(hull&&(a-hull.x)**2+(b-hull.z)**2<23)continue;
      sim.sample(a,b,s,true);
      if(s.foam<.46||s.turbulence<.44||s.depth<.13)continue;
      const current=Math.hypot(s.vx,s.vz);
      if(current<3.)continue;
      const h=s.wave+water.crestAt(a,b,s,lag,1);
      if(h<.059)continue;
      const qx=a+.40*s.vx/current, qz=b+.40*s.vz/current;
      sim.sample(qx,qz,ahead,true);
      if(ahead.depth<.086)continue;
      const drop=h-ahead.wave-water.crestAt(qx,qz,ahead,lag,1);
      if(drop<.021)continue;
      const future=ahead.wave+water.crestAt(qx,qz,ahead,lag+.21,1);
      const energy=.47*h+.31*future+.46*drop;
      const keeps=when-last.t<.27 && (a-last.x)**2+(b-last.z)**2<.81;
      const value=energy*(.55+.45*s.foam)*(1.-.31*u*u-.19*v*v+(keeps?.17:0));
      if(value>score){
        score=value; x=a; z=b; height=h;
        vx=s.vx; vz=s.vz; speed=current;
        power=(.21+.79*smooth(.051,.265,energy))*(.56+.44*s.turbulence);
        // A rising crest carries the parcel upwards before detachment.
        // Limit that contribution in steep or noisy hydraulic jumps.
        riseSpeed=Math.max(-.48,Math.min(.63,3.8*(future-h)));
      }
    }
    if(score<.079)return;
    last.x=x; last.z=z; last.t=when;
    const ax=vx/speed,az=vz/speed;
    const side=rng()<.5?1:-1;
    // Spawn a short base and one or two much smaller curled, staggered
    // lobes. Re-sample the moving water under each flank before takeoff.
    const pieces=close||low||power<.38?2:3;
    for(let i=0;i<pieces&&count<cap;i++){
      const delay=i?.012+.055*(i-1)+.054*rng():0;
      const offset=i?(i===1?side:-side)*(.095+.46*rng()):0;
      const a=x+az*offset+ax*delay*1.46,b=z-ax*offset+az*delay*1.46;
      if(i){
        sim.sample(a,b,s,true);
        if(s.depth<.098||s.turbulence<.34||Math.hypot(s.vx,s.vz)<2.25)continue;
      }
      const k=count*12, seed=rng();
      const h=i?s.wave+water.crestAt(a,b,s,lag+delay,1):height;
      if(i&&h<.012)continue;
      const feed=i?.093+.035*seed:.206+.062*seed+.057*power;
      born[count++]=when+delay;
      data[k]=a;
      data[k+1]=level(b)+(sim.surging?sim.stage(b):0)+h;
      data[k+2]=b;
      data[k+4]=i?s.vx:vx; data[k+5]=i?s.vz:vz;
      data[k+6]=Math.min(3.11,(i?1.56:1.41)+.96*power+.45*rng()+riseSpeed);
      data[k+7]=i?-(.46+.43*rng()+.27*power):1.11+.51*rng()+.48*power;
      // Break up a small part of the foreground crest at a time.
      if(close){data[k+6]*=.90; data[k+7]*=.67;}
      // Tag raised, nearby breakers at release so looking away or moving
      // through a packet cannot alter its trajectory.
      data[k+8]=spread&&!groupId?-seed:seed; data[k+9]=feed;
      if(!i){
        const travel=feed*Math.min(1.56,.25*speed);
        const qx=a+ax*travel,qz=b+az*travel;
        sim.sample(qx,qz,ahead,true);
        data[k+10]=level(qz)-level(b)+ahead.wave+water.crestAt(qx,qz,ahead,lag+feed,1)-h;
      }else data[k+10]=0;
    }
  }

  function retire(time){
    // Preserve draw order when retiring old packets. Swapping active
    // translucent layers would change the tint of overlapping bubbles.
    let live=0;
    for(let i=0;i<count;i++){
      const k=i*12, age=time-born[i];
      if(age>data[k+9]+.207*data[k+6])continue;
      born[live]=born[i];
      if(i!==live)data.copyWithin(live*12,k,k+12);
      live++;
    }
    count=live;
  }

  function update(dt,time){
    const eye=camera.position;
    if(params.view!=='natural'||ctx.game?.lake&&ctx.game.active||ctx.submerged||
       eye.z<2||eye.z>110||Math.abs(eye.y-level(eye.z))>24){
      mesh.visible=false;
      shape.instanceCount=count=0;
      tick=-1;
      return;
    }
    const now=Math.floor(time*rate+1e-8);
    const cut=tick<0||now<tick||Math.abs(eye.z-lastZ)>9||Math.abs(eye.x-lastX)>9;
    lastZ=eye.z; lastX=eye.x;
    direction.set(0,0,-1).applyQuaternion(camera.quaternion);
    direction.y=0;
    direction.normalize();
    const hull=ctx.game?.active?ctx.game.boat?.position:null;
    if(cut){
      count=0;
      fronts[0].t=fronts[1].t=-1;
      tick=now-history;
    } else if(dt===0&&tick===now)return;
    // Test capacity at emission time. A slower display must not release
    // slots early and change how many parcels the same wave can carry.
    for(let j=Math.max(tick+1,now-history+1);j<=now;j++){
      retire(j/rate);
      if(count<cap)burst(j,time,hull);
    }
    retire(time);
    tick=now;
    shape.instanceCount=count;
    mesh.visible=count>0;
    if(!count)return;
    climate.set(params.warm??0,params.storm??0);
    for(let i=0;i<count;i++){
      const k=i*12,age=time-born[i],x=data[k],z=data[k+2];
      const dist=(eye.x-x)**2+(eye.z-z)**2;
      const clear=hull?smooth(12.,23.,(hull.x-x)**2+(hull.z-z)**2):smooth(2.,7.,dist);
      data[k+3]=age;
      data[k+11]=clear*smooth(.008,.109,age)*(1.-smooth(655.,1080.,dist))
        *(1.-smooth(data[k+8]<0?.72:.61,1,age/(data[k+9]+.207*data[k+6])));
    }
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0,count*12);
    buffer.needsUpdate=true;
  }
  return {update};
}
