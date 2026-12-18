import * as T from 'three';
import {shoreGain} from './swash.js';
import {ZMIN,ZMAX,LIP,TOE,center,width,level,rand,smooth,clamp} from './world.js';

const MAX=6;
const eventsGLSL=/* glsl */`
  // xy is the advected impact centre, z elapsed seconds, w impact scale.
  uniform vec4 stoneEvent[${MAX}];
`;

export const stoneGLSL=eventsGLSL+/* glsl */`
  uniform int stoneCount;
  // Narrow-band gravity-capillary packets. The carrier moves at phase
  // velocity, the envelope at d(omega)/dk. Fade unresolved wavelengths
  // using the projected pixel footprint to avoid shimmering at low angles.
  float stonePacket(float r,float t,float k,float footprint,float width) {
    float capillary=.000073*k*k;
    float omega=sqrt(k*(9.81+capillary));
    float groupSpeed=(9.81+3.*capillary)/(.0001+2.*omega);
    float offset=(r-groupSpeed*t)/width;
    float keep=1.-smoothstep(1.54,4.14,footprint*k);
    return keep*exp(-offset*offset)*sin(k*r-omega*t);
  }
  vec2 stoneSlope(vec2 p) {
    vec2 dpdx=dFdx(p),dpdy=dFdy(p);
    vec2 n=vec2(0.);
    for(int i=0;i<${MAX};i++) {
      if(i>=stoneCount)break;
      vec4 impact=stoneEvent[i];
      vec2 rel=p-impact.xy;
      float size=impact.w;
      float t=impact.z*inversesqrt(size);
      float reach=size*(.61+1.25*t);
      if(dot(rel,rel)>reach*reach)continue;
      float dist=length(rel);
      vec2 dir=rel/max(.002,dist);
      float pixel=length(vec2(dot(dir,dpdx),dot(dir,dpdy)))/size;
      float r=dist/size;
      float a=r-.135;
      float envelope=smoothstep(.028,.18,r)*(1.-smoothstep(1.67,2.91,t))
                    *smoothstep(.0,.049,t)/(1.+1.53*r+.48*t);
      float ring=.34*stonePacket(a,t,8.9,pixel,.20+.23*t)
                +.26*stonePacket(a,t,22.9,pixel,.16+.13*t);
      float foot=(r-.046-.275*sqrt(min(t/.401,1.)))/(.082+.44*pixel);
      ring+=.54*foot*exp(-foot*foot)*(1.-smoothstep(.19,.48,t));
      if(pixel<.084) {
        ring+=.15*stonePacket(a,t,66.,pixel,.11+.068*t);
        if(pixel<.011)ring+=.062*stonePacket(a,t,389.,pixel,.074);
      }
      // Cavity collapse emits a second ring as the rebound jet rises.
      float rebound=max(.0,t-.23);
      ring+=.18*smoothstep(.0,.11,rebound)*stonePacket(r,rebound,15.,pixel,.18+.16*rebound);
      n+=dir*(ring*envelope);
    }
    return clamp(n,vec2(-.58),vec2(.58));
  }
`;

// One instanced draw contains the flaring sheet, the narrow rebound jet
// and all detached beads. Reuse the terrain and sunlight from this frame.
function makeGeometry(low) {
  const g=new T.InstancedBufferGeometry(),p=[],spec=[],indices=[],random=rand(21051);
  function sheet(kind,n,m) {
    for(let i=0;i<=m;i++)for(let j=0;j<=n;j++) {
      const theta=j/n*Math.PI*2;
      const k=p.length/3;
      p.push(Math.cos(theta),i/m,Math.sin(theta));
      spec.push(kind,theta,0,0);
      if(i<m&&j<n)indices.push(k,k+1,k+n+1,k+1,k+n+2,k+n+1);
    }
  }
  sheet(0,low?44:80,low?5:8);
  sheet(1,low?12:20,low?7:11);
  const beads=low?32:66;
  for(let i=0;i<beads;i++) {
    const k=p.length/3;
    const kind=i<beads*.8?2:3;
    const angle=Math.PI*2*random(),height=random(),delay=random(),size=random();
    for(const [x,y] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      p.push(x,y,size);
      spec.push(kind,angle,height,delay);
    }
    indices.push(k,k+1,k+2,k,k+2,k+3);
  }
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));
  g.setAttribute('profile',new T.Float32BufferAttribute(spec,4));
  g.setIndex(indices);
  g.instanceCount=0;
  return g;
}

const vertexShader=eventsGLSL+/* glsl */`
  attribute vec4 profile;
  uniform vec4 waterline[${MAX}];
  uniform vec4 stoneAxis[${MAX}];
  uniform float stoneDepth[${MAX}];
  #ifdef IMPACT_SHADOW
    uniform highp sampler2DShadow impactShadow;
    uniform mat4 lightClip;
  #endif
  varying vec4 sheet;
  varying vec4 shape;
  varying vec3 toEye;
  varying vec3 normalHint;
  void main() {
    int i=gl_InstanceID;
    vec4 impact=stoneEvent[i],root=waterline[i],axis=stoneAxis[i];
    float size=impact.w;
    float age=impact.z*inversesqrt(size);
    float kind=profile.x;
    // Bed clearance is measured at entry. Scaling a small impact down
    // in the same pool makes that pool relatively deeper.
    float deep=smoothstep(.035,.38,stoneDepth[i]/max(.15,size));
    vec2 heading=axis.xy;
    float phase=profile.y+root.w;
    vec2 radial=vec2(cos(phase),sin(phase));
    vec2 offset=vec2(0.);
    float y=0.;
    float alpha=1.;
    float u=position.y;
    vec2 bead=vec2(0.);
    vec3 velocity=vec3(0.);
    normalHint=vec3(radial.x,0.,radial.y);
    // The first coordinate wraps exactly once around the mesh. The
    // second follows the stretching sheet rather than the camera.
    sheet=vec4(profile.y*.159154943+.32*root.w,.31*u-.38*age+.17*root.w,1.,kind);
    float drive=dot(radial,heading);
    float sweep=sin(phase*2.+.86*root.w+.68*sin(3.*phase-root.w));
    if(kind<.5) {
      // The ejected rim outruns its foot. Thin azimuthal ligaments stretch
      // off the moving sheet before its vertical momentum is spent.
      float lobes=sin(5.*phase+1.12*sweep+.69*root.w);
      float teeth=pow(.5+.5*sin(11.*phase+1.7*lobes+.77*sweep),3.);
      float t=clamp(age/(.336+.05*deep+.042*sweep+.026*lobes),0.,1.);
      float rise=4.*t*(1.-t);
      float rim=max(.035,.173+.064*lobes+.112*teeth+.067*drive+.064*sweep);
      rim*=rise*(.79+.21*deep);
      float radius=.042+.27*sqrt(min(age/.401,1.));
      radius+=(.101+.036*lobes+.043*sweep+.053*(1.-deep))*u*u*rise;
      radius+=.18*pow(1.-u,3.)+.024*lobes;
      // The moving crest stretches into tilted lobes. The low foot
      // stays on the contact ring even when the edge breaks away.
      float lip=u*u*u*rise;
      radius+=.037*teeth*lip;
      y=mix(-.124,rim,u)+.065*sin(3.14159*u);
      offset=radial*radius+heading*((.11+.052*deep)*rise*u*u);
      offset+=vec2(-radial.y,radial.x)*((.054*sweep+.038*lobes)*lip);
      normalHint.y=-.43*u;
      alpha=smoothstep(.0,.021,age)*(1.-smoothstep(.67,1.,t));
      alpha*=1.-.68*smoothstep(.11,.30,age)*u*(1.-teeth);
      bead=vec2(teeth+.36*sweep,age);
    } else if(kind<1.5) {
      // Worthington jet. The collapsing cavity focuses a short column.
      float t=clamp((age-.152)/(.37+.145*deep),0.,1.);
      float lift=4.*t*(1.-t);
      float radius=.168*pow(1.-u,5.)+.027*(1.-.56*u)+.007*sin(17.*u-28.*age+root.w);
      radius*=1.-smoothstep(.88,1.,u);
      y=.47*lift*u*(.37+.63*deep)-.145*(1.-u)*(1.-u);
      offset=radial*radius+heading*(.092*lift*u*u);
      offset+=vec2(-heading.y,heading.x)*(.021*u*sin(5.*u+root.w+9.*age));
      normalHint.y=.53*(1.-u)+smoothstep(.87,1.,u);
      alpha=smoothstep(.0,.15,t)*(1.-smoothstep(.69,1.,t))*(.72+.28*deep);
      bead=vec2(.28,age);
    } else {
      // Detachment times and speeds differ for ejecta and rebound beads.
      bool jet=kind>2.5;
      float v=profile.z,d=profile.w;
      float release=jet?.312+.114*d:.029+.098*d;
      float t=max(0.,age-release);
      vec2 lateral=radial*(jet ? .08+.43*d : .42+1.68*d*(1.1-.32*v))+heading*(jet ? .118 : .32);
      float up=jet ? (.72+1.39*v)*(.55+.45*deep) :
        (1.02+2.21*v)*(.72+.28*deep)*(.91+.11*drive+.12*sweep);
      y=(jet?.42*(.37+.63*deep):.045+.119*d)+t*(up-4.905*t);
      offset=radial*(jet?.018:.098+.141*d)+lateral*t+heading*(jet?.049:.024);
      velocity=vec3(lateral.x,up-9.81*t,lateral.y);
      bead=position.xy;
      alpha=smoothstep(.0,.028,t)*(1.-smoothstep(.78,.91,age))*smoothstep(-.034,.045,y);
      alpha*=.43+.57*position.z;
    }
    offset-=axis.zw*(y*.049);
    vec3 point=vec3(impact.x,root.x,impact.y);
    point+=size*vec3(offset.x,y+dot(root.yz,offset),offset.y);
    toEye=cameraPosition-point;
    vec4 mv=viewMatrix*vec4(point,1.);
    #ifdef IMPACT_SHADOW
      if(alpha>.001){
        vec4 q=lightClip*vec4(point,1.);
        vec3 uv=q.xyz/q.w;
        if(all(greaterThan(uv,vec3(0.)))&&all(lessThan(uv,vec3(1.))))
          sheet.z=texture(impactShadow,uv-vec3(0.,0.,.00016));
      }
    #endif
    if(kind>1.5){
      float radius=max(size*(.0044+.0131*position.z*position.z),-.00079*mv.z);
      vec2 vel=(mat3(viewMatrix)*velocity).xy;
      vec2 dir=normalize(vel+vec2(.0001));
      mv.xy+=bead.x*vec2(dir.y,-dir.x)*radius+bead.y*dir*(radius+.0052*length(vel)*sqrt(size));
    }
    shape=vec4(bead,kind>1.5?-1.:u,alpha);
    // A torn rim may fade down to zero at individual vertices. Keep
    // its triangles connected until the entire sheet has expired.
    bool alive=kind<.5?age<.46:alpha>.001;
    gl_Position=alive?projectionMatrix*mv:vec4(2.,2.,2.,1.);
  }
`;

const fragmentShader=/* glsl */`
  uniform vec3 sunDir;
  uniform vec2 weather;
  uniform sampler2D grain,terrain;
  uniform float terrainScale;
  varying vec4 sheet;
  varying vec4 shape;
  varying vec3 toEye,normalHint;
  void main(){
    float alpha=shape.w;
    vec3 color;
    vec3 V=normalize(toEye);
    vec3 daylight=mix(vec3(.88,.99,1.08),vec3(1.25,.81,.44),weather.x);
    float sun=sheet.z*(1.-.89*weather.y);
    float back=smoothstep(.37,.98,-dot(V,sunDir));
    if(shape.z<0.) {
      float d=dot(shape.xy,shape.xy);
      if(d>1.)discard;
      vec2 a=shape.xy-vec2(-.26,.27);
      float bead=exp(-7.*dot(a,a));
      // A drop has a dark refracted core and a bright cap on its
      // sunward edge. Unresolved drops keep a fraction of that glint.
      color=vec3(.036,.063,.074)+daylight*(.116+.24*d+.95*bead
                    +sun*(.29+(1.76+1.85*back)*bead));
      alpha*=(1.-smoothstep(.47,1.,d))*(.49+.40*bead+.11*sun);
    } else {
      vec4 veins=texture2D(grain,sheet.xy);
      vec4 pores=texture2D(grain,vec2(3.,2.24)*sheet.xy+.072*veins.gr);
      vec3 flatN=normalize(cross(dFdx(toEye),dFdy(toEye)));
      vec3 hint=normalize(normalHint);
      vec2 r=(veins.rg-.5)+.54*(pores.rg-.5);
      vec3 wrinkle=vec3(-hint.z,0.,hint.x)*r.x+vec3(0.,r.y,0.);
      vec3 N=normalize(hint+.33*faceforward(flatN,-hint,flatN)+1.18*wrinkle);
      N=faceforward(N,-V,N);
      float edge=1.-clamp(dot(V,N),0.,1.);
      float fresnel=.022+.95*edge*edge*edge*edge*edge;
      float u=shape.z;
      float ligament=smoothstep(.42,.77,.52*veins.b+.31*pores.b+.25*pores.a+.14*shape.x);
      float fray=smoothstep(.104,.287,shape.y)*smoothstep(.27,.74,u);
      float jet=step(.5,sheet.w);
      float rim=smoothstep(.83,.995,u+.13*(pores.b-.5));
      float strip=(.26+.74*ligament)*rim;
      float ridge=smoothstep(.22,.78,1.77*abs(veins.g-.5)+.43*abs(pores.a-.43));
      float filament=(.57*edge+.44*ligament+.72*rim)*(.13+.87*ridge);
      // Reflected sky catches short, stretched strands even in shade.
      float thread=smoothstep(.49,.98,filament)*(.42+.58*rim);
      alpha*=(1.-fray*(1.-ligament)*(.99-.74*jet))*smoothstep(.045,.42,u);
      vec3 R=reflect(-V,N);
      float open=smoothstep(-.1,.26,R.y);
      vec3 sky=mix(vec3(.034,.074,.065),vec3(.40,.54,.66),open);
      // A thin sheet bends a small patch of the existing terrain view.
      // Normal alpha blending leaves the moving water visible beneath.
      vec2 inv=1./vec2(textureSize(terrain,0));
      vec2 screen=gl_FragCoord.xy*inv+vec2(0.,1.-terrainScale);
      vec2 bend=(mat3(viewMatrix)*N).xy;
      float reach=clamp(1.4+.024/inv.y/max(.1,length(toEye)),1.,8.);
      vec2 at=clamp(screen+bend*reach*inv,inv,1.-inv);
      vec3 under=min(texture2D(terrain,at).rgb,vec3(.81));
      float shine=pow(max(0.,dot(R,sunDir)),38.);
      float flash=.54*strip+(.25+.32*rim)*ligament;
      color=mix(under,sky,.42+.5*fresnel);
      color+=daylight*(.042+.14*ligament+.37*strip+.41*filament+.11*jet+.84*thread
                      +sun*(2.03*shine+(.32+.59*back)*flash));
      alpha*=clamp(.168+.22*fresnel+.31*strip+.23*ligament+.20*filament+.21*thread+
                   .45*shine*sun+.11*jet,.0,.87);
    }
    color*=1.-.32*weather.y;
    gl_FragColor=vec4(color,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function makeStones(ctx,group) {
  const {low,params,sim,camera}=ctx;
  const vectors=()=>({value:Array.from({length:MAX},()=>new T.Vector4())});
  const events=vectors(), waterline=vectors(), axes=vectors();
  const uniforms={stoneEvent:events,stoneCount:{value:0}};
  const weather=new T.Vector2();
  const shadow=ctx.scene?.children.find(o=>o.isDirectionalLight&&o.castShadow)?.shadow;
  const depth=new Float32Array(MAX),grain={value:null};
  const terrain=ctx.refraction;
  const material=new T.ShaderMaterial({
    defines:{IMPACT_SHADOW:!!(ctx.sunDepth&&shadow)},
    name:'Pebble splash',uniforms:{...uniforms,waterline,stoneAxis:axes,
      sunDir:{value:ctx.sunDir},weather:{value:weather},stoneDepth:{value:depth},grain,
      terrain:{value:terrain?.texture},terrainScale:terrain?.terrainScale??{value:1},
      impactShadow:ctx.sunDepth??{value:null},lightClip:{value:shadow?.matrix}},
    vertexShader,fragmentShader,side:T.DoubleSide,transparent:true,depthWrite:false
  });
  material.forceSinglePass=true;
  const mesh=new T.Mesh(makeGeometry(low),material);
  mesh.frustumCulled=false;
  mesh.visible=false;
  mesh.renderOrder=15;
  group.add(mesh);

  const hits=[],random=rand(5405),sample={},nearby={};
  const interval=1/8,substeps=15; // Match the hydraulic velocity updates in hydro.js.
  let elapsed=0;
  const head=(x,z)=>level(z)+sim.sample(x,z,nearby,true).wave;
  const stage=z=>sim.stage?.(z)??sim.rise?.(z)??0;
  function wet(x,z,surface=false) {
    if(z<ZMIN||z>ZMAX||(z>LIP-.37&&z<TOE+.27)||Math.abs(x-center(z))>=width(z))return false;
    sim.sample(x,z,sample,surface);
    return sample.depth>.026;
  }
  function splash(x,z,scale=1) {
    if(!Number.isFinite(scale)||scale<=0||!Number.isFinite(x+z)||!wet(x,z))return false;
    const dx=x-camera.position.x,dz=z-camera.position.z;
    const d=Math.hypot(dx,dz);
    const size=(.89+.18*random())*(1+.38*smooth(5,35,d))*(.67+.33*smooth(.02,.33,sample.depth))*scale;
    const heading=Math.atan2(dz,dx);
    const hit={x,z,t:0,size,depth:sample.depth,dx:Math.cos(heading),dz:Math.sin(heading),phase:random()*Math.PI*2,
      path:new Float64Array(2*(substeps+1))};
    trace(hit,elapsed);
    hits.unshift(hit);
    hits.length=Math.min(hits.length,low?3:MAX);
    ctx.audio?.splash?.(x,z,size);
    return true;
  }
  function clear(){
    elapsed=0;
    hits.length=uniforms.stoneCount.value=mesh.geometry.instanceCount=0;
    mesh.visible=false;
  }
  // Predict just to the next hydraulic tick, while the current is still
  // available. A slow frame can straddle that tick and already see the
  // new current. Use at most 15 midpoint steps, checking for dry ground.
  function trace(e,start){
    const p=e.path;
    let x=p[0]=e.x,z=p[1]=e.z;
    e.start=start;
    e.flow=params.flow;
    e.steps=Math.ceil((interval-start)*substeps/interval);
    const h=.91*(interval-start)/e.steps;
    e.last=0;
    if(!wet(x,z))return;
    for(let i=1;i<=e.steps;i++){
      const half=.5*h/(1+.023*Math.hypot(sample.vx,sample.vz));
      if(!wet(x+sample.vx*half,z+sample.vz*half))break;
      const drift=h/(1+.023*Math.hypot(sample.vx,sample.vz));
      x+=sample.vx*drift;
      z+=sample.vz*drift;
      if(!wet(x,z))break;
      p[2*i]=x;p[2*i+1]=z;
      e.last=i;
    }
  }
  function update(dt){
    const previous=elapsed;
    elapsed+=dt;
    const ticks=Math.floor((elapsed+1e-10)/interval);
    elapsed=Math.max(0,elapsed-ticks*interval);
    if(!hits.length)return;
    grain.value=ctx.water?.atlas;
    weather.set(params.warm??0,params.storm??0);
    let count=0,render=0;
    for(const e of hits) {
      e.t+=dt;
      const age=e.t/Math.sqrt(e.size);
      if(age>2.91)continue;
      const p=e.path;
      if(!ticks&&e.flow!==params.flow)trace(e,previous);
      let remaining=ticks;
      while(remaining&&e.last===e.steps){
        e.x=p[2*e.steps];e.z=p[2*e.steps+1];
        trace(e,0);
        remaining--;
      }
      if(remaining)continue;
      const step=e.steps*(elapsed-e.start)/(interval-e.start);
      if(step>e.last)continue;
      const i=Math.floor(step),j=Math.min(i+1,e.last),f=step-i;
      e.x=p[2*i]*(1-f)+p[2*j]*f;
      e.z=p[2*i+1]*(1-f)+p[2*j+1]*f;
      if(!wet(e.x,e.z,true))continue;
      const visible=age<.91;
      if(visible){
        depth[count]=e.depth;
        const fade=shoreGain(e.x-center(e.z),width(e.z),e.z);
        let y=level(e.z)+sample.wave*fade+(ctx.water?.surfaceAt?.(e.x,e.z,sample)??0);
        let grade=(head(e.x,e.z+.22)-head(e.x,e.z-.22))/.44;
        // Midpoint advection already uses the local discharge. Fit the rim
        // to the moving stage as well, including the slope of the front.
        if(sim.surging || sim.flood?.active){
          y+=stage(e.z);
          grade+=(stage(e.z+.22)-stage(e.z-.22))/.44;
        }
        const cross=(head(e.x+.22,e.z)-head(e.x-.22,e.z))/.44;
        waterline.value[count].set(y,clamp(cross,-.35,.35),clamp(grade,-.35,.35),e.phase);
        axes.value[count].set(e.dx,e.dz,sample.vx,sample.vz);
        render=count+1;
      }
      events.value[count].set(e.x,e.z,e.t,e.size);
      hits[count++]=e;
    }
    hits.length=count;
    uniforms.stoneCount.value=count;
    mesh.geometry.instanceCount=render;
    mesh.visible=render>0&&params.view==='natural';
  }
  return {uniforms,splash,update,clear};
}
