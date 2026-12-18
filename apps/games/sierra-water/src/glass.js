import {renderTarget} from './targets.js';
import {portRadius} from './waterline.js';
// Sparse near-lens water beads. The CPU owns their lifetime, gravity and
// attachment to the glass. A small instanced pass stores local curvature,
// optical strength and coverage. No draw calls when the lens is dry.
import * as T from 'three';
import {level,rapids,rand,smooth,clamp} from './world.js';

export const dropletsGLSL=`
  uniform sampler2D glassMap;
  uniform bool wetLens;
  uniform vec4 beadBounds;
  vec3 refractBeads(vec3 scene){
    if(!wetLens)return scene;
    if(any(lessThan(v,beadBounds.xy))||any(greaterThan(v,beadBounds.zw)))return scene;
    vec4 bead=textureLod(glassMap,v,0.);
    if(bead.a<.012)return scene;
    // The small mask is filtered against transparent black. Undo the
    // coverage weighting before reading slopes at the rim.
    vec3 cap=bead.rgb/bead.a;
    float power=min(1.,cap.b/.6);
    float broad=smoothstep(.60,.996,cap.b);
    vec2 tilt=2.*cap.rg-1.;
    float rr=dot(tilt,tilt);
    vec2 optical=tilt*vec2(px.x/px.y,1.);
    // A deeper cap reaches across the horizon. The lower edge sees
    // sky, the upper edge sees the water and shore below the horizon.
    float bend=(.18+.09*power)*(1.-.31*rr)+broad*(.122+.079*rr);
    vec2 ray=clamp(v-optical*bend-.19*broad*(v-.5),.002,.998);
    // A bead on the lens is well in front of the chosen focus plane.
    // Sample a small circle of confusion around the refracted direction.
    vec2 r=px*(1.27+2.2*rr+1.45*broad);
    vec3 blurred=.25*(texture2D(beauty,ray+r).rgb+texture2D(beauty,ray-r).rgb
                  +texture2D(beauty,ray+vec2(-r.x,r.y)).rgb+texture2D(beauty,ray+vec2(r.x,-r.y)).rgb);
    // The largest drops compress many background pixels into one.
    // Add a wider, rotated ring only for those drops to soften sparkle.
    if(broad>.04){
      vec2 s=vec2(2.12*r.x,.45*r.y),t=vec2(-.45*r.x,2.12*r.y);
      vec3 outer=.25*(texture2D(beauty,ray+s).rgb+texture2D(beauty,ray-s).rgb
                     +texture2D(beauty,ray+t).rgb+texture2D(beauty,ray-t).rgb);
      blurred=mix(blurred,outer,.52*broad);
    }
    vec3 lights=texture2D(veil,ray).rgb;
    float rim=smoothstep(.18,.87,rr);
    float glint=pow(max(.0,dot(normalize(vec3(tilt,1.-rr)),normalize(vec3(.34,.74,.53)))),51.);
    vec3 focus=blurred*(1.027-.26*rim)+.095*lights+.036*rim+(.049+.24*lights)*glint*(1.-.62*broad);
    return mix(scene,focus,bead.a*(.51+.33*power-.045*broad));
  }
`;

export function createBeads(renderer,low,draw){
  const capacity=low?28:56;
  const pool=Array.from({length:capacity},()=>({remaining:0}));
  const random=rand(51028),film=rand(11453);
  const data=new Float32Array(8*capacity);
  const geometry=new T.InstancedBufferGeometry(),plane=new T.PlaneGeometry(2,2);
  geometry.setAttribute('position',plane.attributes.position);
  geometry.setIndex(plane.index);
  const batch=new T.InstancedInterleavedBuffer(data,8).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('bead',new T.InterleavedBufferAttribute(batch,4,0));
  geometry.setAttribute('drain',new T.InterleavedBufferAttribute(batch,2,4));
  geometry.setAttribute('flow',new T.InterleavedBufferAttribute(batch,2,6));
  const frame=renderTarget(renderer,2,2,{depthBuffer:false});
  const beadBounds={value:new T.Vector4()};
  const wetLens={value:false},glassMap={value:frame.texture},aspect={value:1},pitch={value:1};
  const lens=new T.Mesh(geometry,new T.ShaderMaterial({
    depthTest:false,depthWrite:false,transparent:true,premultipliedAlpha:true,uniforms:{aspect,pitch},
    vertexShader:`
      uniform float aspect,pitch;
      attribute vec4 bead;
      attribute vec2 drain,flow;
      varying vec2 q,water;
      varying vec4 tap;
      void main(){
        // Reuse the cap's quad. The draining sheet initially occupies
        // a broad area. A narrow thread can remain above a sliding drop.
        water=flow;
        // Include the irregular rim so its opacity fades before clipping.
        q=position.xy*1.07;
        q.x+=position.x*(3.26*flow.x+.10*flow.y);
        q.y+=q.y>0. ? 4.04*flow.x+1.92*flow.y : -1.84*flow.x;
        float seed=fract(bead.z*1710.31);
        float size=bead.z*(.93+.07*bead.w);
        // Give subpixel spray a stable footprint on the small target
        // while conserving the amount of glass that it covers.
        float span=max(size,1.32*pitch);
        float coverage=size*size/(span*span);
        float slip=drain.y;
        vec2 axes=vec2((1.-.08*slip)/aspect,1.03+.139*seed+.124*slip);
        vec2 p=bead.xy+q*axes*span;
        float power=.6*smoothstep(.003,.025,size)+.4*drain.x*smoothstep(.018,.035,size);
        tap=vec4(bead.w*coverage,seed,power,slip);
        gl_Position=vec4(2.*p-1.,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 q,water;
      varying vec4 tap;
      void main(){
        vec2 p=q;
        float ripple=1.-.60*smoothstep(.6,1.,tap.z);
        // A pinned shoulder narrows above the heavier leading edge.
        p.y/=1.+(.58*water.x+.27*water.y)*smoothstep(-.2,.54,q.y);
        p.x+=(.104+.084*tap.w+.184*water.x)*q.x*p.y+.046*ripple*sin(q.y*4.9+tap.y*12.1);
        p.y+=.06*ripple*sin(5.*q.x-tap.y*9.);
        float r=dot(p,p);
        float mask=(1.-smoothstep(.421,.977,r))*tap.x;
        vec4 wet=vec4(.5+(.49-.176*water.x)*p,tap.z*(1.-.18*water.x),1.)*mask;
        if(water.x+water.y>0.){
          // The sides of the film relax toward a common path. Near the
          // contact line the slope grows before thickness falls to zero.
          float s=water.x,t=water.y;
          float x=q.x+.16*(tap.y-.5)*q.y+.064*sin(q.y*3.+tap.y*7.);
          vec2 film=vec2(x,q.y-.85*s)/vec2(.77+3.07*s,1.+2.03*s);
          film.y+=.165*sin(4.1*film.x+tap.y*8.);
          float d=dot(film,film);
          float layer=s*(1.-smoothstep(.33,1.,d));
          vec2 slope=film*(.039+.174*smoothstep(.25,.86,d));
          // A receding contact line leaves a thinner, tapering rivulet.
          float h=clamp(q.y/(1.+1.86*t),0.,1.);
          float side=x/(.42-.23*h);
          float thread=t*(1.-smoothstep(.05,1.,side*side))*smoothstep(.26,.90,q.y)*(1.-smoothstep(.67,1.,h));
          slope+=vec2(.22*side,.042*h)*thread;
          float coat=max(.83*layer,.79*thread)*(1.-mask)*tap.x;
          wet+=vec4(.5+.5*slope,.152,1.)*coat;
        }
        if(wet.a<.002)discard;
        gl_FragColor=wet;
      }`
  }));
  lens.frustumCulled=false;
  const clear=new T.Color(),previous=new T.Vector3(1e5,0,0);
  let index=0,last=0,budget=0,priorStorm=0,immersed=false,priorGap=0;
  function next(){
    const p=pool[index];
    index=(index+1)%capacity;
    return p;
  }
  function add(moving){
    const p=next();
    p.fresh=false;
    p.x=random();p.y=.13+.91*random();
    // The central player silhouette and the forward view stay readable.
    if(p.x>.393&&p.x<.61&&p.y<.67)p.x+=p.x<.5?-.26:.26;
    p.r=(.003+.023*random()**2)*(moving?1.3:1);
    p.life=p.remaining=.56+random()**1.62*2.82;
    p.stick=.25+random()*.65;
    p.vy=.018*random();p.vx=(random()-.5)*.026;
  }
  // A film breaks up as the camera leaves the water. Faster withdrawal
  // carries larger caps. Smaller beads pin to the glass beside them.
  function shed(speed,before){
    const width=aspect.value,scale=Math.min(1.,width);
    const speedFactor=smooth(.18,2.14,speed);
    const count=clamp(Math.round((2.5+1.6*speedFactor)*Math.sqrt(width/1.58)),2,6);
    for(let i=0;i<count;i++){
      const u=(i+.16+.68*film())/count;
      const x=.8*u+(u<.5?0:.2),y=.31+.63*film()**.65;
      const size=(.031+.018*film())*(.8+.2*speedFactor);
      for(let j=0;j<4;j++){
        const b=next();
        const angle=2*Math.PI*film(),offset=j?size*(1.48+1.94*film())*scale:0;
        b.x=x+offset*Math.cos(angle)/width;b.y=y+offset*Math.sin(angle);
        b.fresh=true;
        b.r=scale*(j?.003+.011*film()**2:size);
        b.life=b.remaining=j?.64+film()*1.24:1.65+film()*1.52;
        // The lower part of the port clears later in the crossing.
        b.remaining+=before+.068*(1.-b.y);
        b.stick=.14+film()*.76;
        b.vy=0;b.vx=(film()-.5)*.018;
      }
    }
  }
  function update(ctx,time){
    const {params,game,camera}=ctx,p=camera.position;
    const dt=clamp(time-last,0,.08);
    last=time;
    const enabled=params.drops&&params.view==='natural';
    // The Narrows keeps both water faces for almost a metre below
    // the mean stage. A shallow dive already washes the whole port.
    // The support of a sphere along the fitted plane normal is r|n|.
    const plane=ctx.waterline&&ctx.portPlane;
    const flooded=ctx.chute&&plane&&plane[1] < -Math.hypot(portRadius,plane[0],plane[2])-.032;
    const deep=ctx.submerged&&(!ctx.waterline||flooded);
    const reset=p.distanceToSquared(previous)>64||priorStorm!==params.storm||!enabled;
    if(reset||(deep&&!immersed)){
      for(const bead of pool)bead.remaining=0;
      budget=0;immersed=false;
    }
    // A free camera can surface vertically in one step. A lateral
    // camera cut without passing through the interface stays clear.
    const rise=p.y-previous.y;
    const vertical=rise>0&&Math.abs(p.x-previous.x)+Math.abs(p.z-previous.z)<.01;
    previous.copy(p);priorStorm=params.storm;
    wetLens.value=false;
    if(!enabled)return;
    // Only a full immersion washes away the previous drops. A wave
    // rocking across the middle of the port must not keep reseeding it.
    const height=p.y-level(p.z)-(ctx.sim.surging?ctx.sim.stage(p.z):0);
    // Measure withdrawal relative to the moving crest. Even a fixed
    // camera can emerge quickly when a roller passes the glass.
    const gap=plane?plane[1]:height;
    const withdrawal=Math.max(.001,gap-priorGap);
    priorGap=gap;
    if(deep){immersed=true;return;}
    if(immersed&&!ctx.submerged){
      // Only age the new film for the fraction of the step spent in air.
      const before=dt*(1.-clamp(gap/withdrawal,0.,1.));
      if(ctx.waterline||vertical)shed(withdrawal/Math.max(.004,dt),before);
      immersed=false;
    }
    const bank=1.-smooth(1.7,5.5,height);
    const cascade=1.-smooth(4.,21.,Math.hypot(p.x+3.,p.z+32.));
    const race=(game.active&&!game.lake)?rapids(game.boat.position.z):0;
    const wash=(game.active&&game.launch)?smooth(4.,9.,game.speed):0;
    const burst=game.active?1.+.67*Math.sin(game.elapsed*3.68):1.;
    const rate=9.4*params.storm+3.2*bank*cascade+burst*(3.01*race+1.58*wash);
    if(!ctx.submerged)budget+=rate*dt;
    while(budget>.45){
      if(random()<.45)add(game.active);
      budget-=.45;
    }
    let n=0,x0=1,y0=1,x1=0,y1=0;
    for(const b of pool){
      if(b.remaining<=0)continue;
      b.remaining-=dt;
      const age=b.life-b.remaining;
      if(age<=0)continue;
      // Surface tension pins tiny beads. Integrate linear drag at
      // the midpoint so a slow display does not make drops drain faster.
      const slip=smooth(b.stick,b.stick+.34,age-.5*dt)*smooth(.004,.018,b.r);
      const run=b.fresh?smooth(.012,.04,b.r/Math.min(1.,aspect.value)):0;
      const drag=1.4+2.28*run;
      const dv=dt*slip*(.138+.856*run-drag*b.vy)/(1.+.5*dt*slip*drag);
      b.y-=dt*(b.vy+.5*dv);
      b.vy+=dv;
      b.x+=dt*b.vx*slip;
      if(b.remaining<=0||b.y<-.04)continue;
      const main=run>.06&&!ctx.reducedMotion;
      const a=smooth(.0,b.fresh&&!main ? .15 : .072,age)*smooth(0.,.44,b.remaining);
      // Water gathers against a pinned lower edge as the film retreats.
      // A thread trails the cap once the contact line starts to slide.
      const retreat=main?(.47+.53*run)*(1.-smooth(.03,.258+.127*(1.-b.y),age)):0;
      const moving=run*Math.min(1.,b.vy*4.);
      const k=n++*8;
      data[k]=b.x;data[k+1]=b.y+.77*b.r*retreat;data[k+2]=b.r;data[k+3]=a;
      data[k+4]=b.fresh?1:0;data[k+5]=moving;
      data[k+6]=retreat;data[k+7]=main?moving:0;
      // Bound the whole quad, including the film and sliding thread.
      // Both axes fit inside 1.293 times the upper extent of q.
      const ry=Math.max(b.r,1.32*pitch.value)*(1.40+5.25*retreat+2.50*data[k+7]);
      const rx=ry/aspect.value;
      x0=Math.min(x0,b.x-rx);x1=Math.max(x1,b.x+rx);
      y0=Math.min(y0,data[k+1]-ry);y1=Math.max(y1,data[k+1]+ry);
    }
    if(!n)return;
    // Include the bilinear footprint and subpixel raster rounding.
    const dx=1.5/frame.width,dy=1.5/frame.height;
    beadBounds.value.set(x0-dx,y0-dy,x1+dx,y1+dy);
    wetLens.value=true;
    batch.clearUpdateRanges();batch.addUpdateRange(0,n*8);
    batch.needsUpdate=true;
    geometry.instanceCount=n;
    renderer.getClearColor(clear);
    const alpha=renderer.getClearAlpha();
    renderer.setClearColor(0,0);
    renderer.setRenderTarget(frame);renderer.clear();draw(lens,frame);
    renderer.setClearColor(clear,alpha);
  }
  function resize(w,h){
    const factor=low?.38:.58;
    frame.setSize(Math.ceil(w*factor),Math.ceil(h*factor));
    aspect.value=w/h;pitch.value=1/frame.height;
  }
  return {update,resize,uniforms:{glassMap,wetLens,beadBounds}};
}
