import {createRolling} from './rolling.js';
import {renderTarget} from './targets.js';
import * as T from 'three';
import {smooth} from './world.js';
import {surfaceLevel} from './river-level.js';
import {createEntrained} from './entrained.js';

// A stone lifts a ring of bed material while a diver sweeps it forward.
// Split the impulse, not the mass. Each lobe entrains only the grains
// available under its footprint and keeps its own trajectory and settling.
export function stirPatch(sim,x,z,energy=1,atBed=false,dx=0,dz=0){
  const q=sim.sample(x,z);
  if(!atBed&&q.depth>2.4)return sim.stir(x,z,energy);
  const angle=atBed?Math.atan2(dx,dz):Math.atan2(q.vx,q.vz);
  const twist=2.81*Math.sin(.37*x+.88*z);
  const lobes=atBed?6:5;
  const scale=atBed?.65:.55;
  let hit=sim.stir(x,z,(1-scale)*energy,0,0,atBed);
  for(let i=0;i<lobes;i++){
    const jitter=Math.sin(1.47+i*2.399+twist);
    const phi=angle+(atBed?.62*(i-2.5)+.21*jitter:1.257*i+twist);
    const u=Math.sin(phi),v=Math.cos(phi);
    const radius=.081+.032*jitter;
    const kick=(atBed?1.61:1.05)+.68*jitter;
    const lifted=sim.stir(x+radius*u,z+radius*v,scale*energy/lobes,kick*u,kick*v,atBed);
    hit||=lifted;
  }
  return hit;
}

// The roughness elements on a gravel bar expose progressively more fines
// to the propeller jet as clearance falls. Source strengths are illustrative.
// The bed solver decides how much of each grain is actually available.
export function stirBed(sim,game,probe){
  if(!game?.active||!sim.stir)return false;
  if(game.launch){
    const thrust=game.throttle;
    if(thrust<.04)return false;
    const {position,rotation}=game.boat;
    const s=Math.sin(rotation.y),c=Math.cos(rotation.y);
    const x=position.x-2.25*s,z=position.z-2.25*c;
    sim.sample(x,z,probe);
    const influence=1-smooth(.64,1.21+.55*thrust,probe.depth);
    if(influence<.04)return false;
    const jet=-thrust*2.67;
    return sim.stir(x,z,.284*influence*thrust,s*jet,c*jet);
  }
  const blade=game.blade;
  if(!blade||!(blade.wet>.12))return false;
  sim.sample(blade.x,blade.z,probe);
  const near=1-smooth(.34,.74,probe.depth);
  if(near<.015)return false;
  return sim.stir(blade.x,blade.z,.16*near*blade.wet,.37*blade.side,-.53);
}

// Keep a world-space record of optical thickness and the first two depth
// moments. Combining two overlapping clouds always sums their extinction.
// No per-pixel particle loops. The map follows visible deposits, so a tap in
// clear shallows is not limited to the lateral resolution of the flow grid.
const rasterVertex=/* glsl */`
  uniform vec4 siltRegion;
  attribute vec4 site,volume;
  attribute vec2 eddySeed;
  varying vec2 seed;
  varying vec4 moments;
  varying vec2 local;
  void main(){
    local=position.xy*3.15;
    seed=eddySeed;
    vec2 uv=(site.xy-siltRegion.xy+site.zw*local)*siltRegion.zw;
    gl_Position=vec4(2.*uv-1.,0.,1.);
    moments=volume;
  }
`;
const rasterFragment=/* glsl */`
  uniform sampler2D grain;
  uniform float seconds;
  varying vec4 moments;
  varying vec2 local,seed;
  void main(){
    // Follow the packet as it drifts. Let local whorls fold the edge of
    // the cloud. The solver maintains its own unfiltered grain inventory.
    vec2 p=local*.104+seed;
    vec3 eddy=texture2D(grain,p+seconds*vec2(.019,.024)).rgb-.5;
    vec3 fine=texture2D(grain,2.16*p+.22*eddy.rg-seconds*vec2(.047,.013)).rgb-.5;
    vec2 point=local+1.23*eddy.rg+.79*fine.rg;
    float q=dot(point,point);
    float border=1.-smoothstep(6.,9.92,dot(local,local));
    float curls=clamp(1.+2.38*eddy.b+1.84*fine.b,.043,2.43);
    // Preserve the stored vertical variance while the upper edge rolls.
    float dy=(.83*eddy.b+.55*fine.b)*sqrt(max(.0,
      moments.b/max(.000001,moments.r)-pow(moments.g/max(.000001,moments.r),2.)));
    vec4 col=moments;
    col.b+=dy*(2.*moments.g+moments.r*dy);
    col.g+=moments.r*dy;
    gl_FragColor=col*(curls*exp(-.5*q)*border);
  }
`;

// A half-float deposit stores (tau, tau*z, tau*(z^2+var), tau*sand).
// The normalized 8-bit fallback packs those moments at lower precision.
export const siltGLSL=/* glsl */`
  uniform vec4 siltRegion,siltGain;
  uniform sampler2D siltMap;
  vec4 suspendedAt(vec2 p){
    vec2 uv=(p-siltRegion.xy)*siltRegion.zw;
    if(any(greaterThan(abs(uv-.5),vec2(.499))))return vec4(0.);
    return textureLod(siltMap,uv,0.)*siltGain;
  }
  // The field is stored in metres below the local waterline.
  float cloudDensity(vec4 m, float dip, float stepHeight){
    float u=m.g/max(.00001,m.r);
    float var=max(.0025,m.b/max(.00001,m.r)-u*u)+stepHeight*stepHeight/12.;
    float q=(dip-u)*inversesqrt(var);
    return .39894228*m.r*inversesqrt(var)*exp(-.5*q*q);
  }
  vec3 mineral(vec3 base,float tau,float sand,float light,float path){
    vec3 fine=mix(vec3(.203,.146,.067),vec3(.412,.293,.159),sand);
    vec3 lit=fine*mix(vec3(.24,.34,.47),vec3(1.16,1.09,.994),light);
    vec3 source=lit*exp(-vec3(.484,.238,.167)*path);
    return mix(base,source,1.-exp(-min(8.,tau)));
  }
`;

export const siltSurfaceGLSL=/* glsl */`
  vec3 stirredBed(vec3 base,vec3 ray,float h,float sun,vec2 eddy){
    if(siltRegion.z<=0.||h<.025)return base;
    float bend=max(.46,-ray.y);
    vec2 origin=vWorld.xz;
    vec2 slope=ray.xz/bend;
    // Follow the refracted ray down to the near-bed mixing layer, then
    // correct for its measured depth. Weather and foam are added later.
    float guess=max(.60*h,h-.17);
    vec2 offset=.126*eddy;
    vec4 m=suspendedAt(origin+slope*guess+offset);
    if(m.r<.0005)return base;
    float dip=clamp(m.g/m.r,.0,h);
    vec4 q=suspendedAt(origin+slope*dip+offset);
    float complete=smoothstep(-.08,.075,h-dip+.046);
    float tau=mix(m.r,q.r,.66)*complete/bend;
    float tone=clamp((m.a+q.a)/max(.0001,m.r+q.r),0.,1.);
    return mineral(base,tau,tone,sun,dip/bend);
  }
`;

// Underwater, the camera can enter a cloud. Intersect the viewing ray
// with the active bounds before spending any work on the optical path.
export const siltDiveGLSL=/* glsl */`
  uniform vec4 siltBounds;
  uniform sampler2D siltGrain;
  vec3 suspendedLight(vec3 image,vec3 eye0,vec3 dir,float startDip,float end,float lit){
    if(siltRegion.z<=0.)return image;
    vec2 inverseRay=1./mix(vec2(.00001),dir.xz,greaterThan(abs(dir.xz),vec2(.00001)));
    vec2 a=(siltBounds.xy-eye0.xz)*inverseRay,b=(siltBounds.zw-eye0.xz)*inverseRay;
    vec2 nearT=min(a,b),farT=max(a,b);
    float lo=max(0.,max(nearT.x,nearT.y)),hi=min(min(16.,end),min(farT.x,farT.y));
    if(hi<=lo)return image;
    // An under-resolved plume used to break into alternating dark and
    // light bands along the eye ray. Filter both horizontal and vertical
    // moments over a step, distributing more samples near the camera.
    #ifdef ECONOMY
      const int samples=12;
    #else
      const int samples=22;
    #endif
    float footprint=length(dir.xz*siltRegion.zw*vec2(textureSize(siltMap,0)));
    float prev=lo;
    vec4 path=vec4(0.);
    for(int i=0;i<samples;i++){
      float u=float(i+1)/float(samples);
      float next=mix(lo,hi,u*(.37+.63*u));
      float ds=next-prev,d=.5*(prev+next);
      prev=next;
      vec3 p=eye0+dir*d;
      vec2 uv=(p.xz-siltRegion.xy)*siltRegion.zw;
      float lod=log2(max(1.,ds*footprint*.883));
      vec4 column=textureLod(siltMap,uv,lod)*siltGain;
      if(column.r<.0005)continue;
      vec3 flecks=textureLod(siltGrain,.47*(p.xz+vec2(.7,-.83)*p.y)+clock*vec2(.04,.017),0.).rgb-.5;
      float grain=1.-smoothstep(.14,.70,ds);
      float amount=cloudDensity(column,startDip-dir.y*d+.149*flecks.r*grain,dir.y*ds)*ds
                   *max(.075,1.+2.3*flecks.b*grain)*(1.-smoothstep(8.,15.5,d));
      path+=amount*vec4(1.,column.a/column.r,d,.60*flecks.b+flecks.g);
    }
    if(path.x<=.0001)return image;
    float d=path.z/path.x;
    vec3 p=eye0+dir*d;
    vec2 q=(p.xz+p.y*vec2(.36,.42))*vec2(.81,.78)+.066*clock;
    float textureLight=textureLod(siltGrain,q,.67).b;
    float crown=clamp(.36+1.16*textureLight+path.w/path.x,.17,1.59);
    float dip=max(.03,startDip-dir.y*d);
    return mineral(image,path.x,clamp(path.y/path.x,0.,1.),lit*crown,.51*d+.58*dip);
  }
`;

const N=384;
const interp=(p,k,prev,f)=>p[prev]===undefined?p[k]:p[prev]+(p[k]-p[prev])*f;
export function createSilt(ctx,grain){
  const {renderer,sim,params,camera,low}=ctx;
  const half=renderer.extensions.has('EXT_color_buffer_float');
  const size=low?224:384;
  const region=new T.Vector4(0,0,0,0);
  const map=renderTarget(renderer,size,size,{type:half?T.HalfFloatType:T.UnsignedByteType,
      depthBuffer:false,minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true});
  const gain=half?new T.Vector4(1,1,1,1):new T.Vector4(2,4,8,2);
  const uniforms={siltMap:{value:map.texture},siltRegion:{value:region},siltGain:{value:gain},siltBounds:{value:new T.Vector4()}};
  const g=new T.InstancedBufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3));
  g.setIndex([0,1,2,2,1,3]);
  const data=new Float32Array(8*N),live=new T.InstancedInterleavedBuffer(data,8).setUsage(T.DynamicDrawUsage);
  const seed=new T.InstancedBufferAttribute(new Float32Array(N*2),2).setUsage(T.DynamicDrawUsage);
  const patch=new WeakMap(),seconds={value:0};
  const grains=ctx.landscape?.group?createEntrained(ctx):null;
  const rolling=grains&&sim.bedload?createRolling(ctx):null;
  g.setAttribute('eddySeed',seed);
  g.setAttribute('site',new T.InterleavedBufferAttribute(live,4,0));
  g.setAttribute('volume',new T.InterleavedBufferAttribute(live,4,4));
  const brush=new T.Mesh(g,new T.ShaderMaterial({
    name:'Suspended grains',vertexShader:rasterVertex,fragmentShader:rasterFragment,
    uniforms:{siltRegion:uniforms.siltRegion,grain:{value:grain},seconds},
    transparent:true,depthTest:false,depthWrite:false,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor
  }));
  brush.frustumCulled=false;
  const eye=new T.Camera(),oldColor=new T.Color(),position=new T.Vector3(),probe={};
  const volume=new T.Frustum(),matrix=new T.Matrix4(),bounds=new T.Sphere(position,1);
  const drawnView=new T.Matrix4();
  let revision=-1,drawnTime,drawnMedium,drawnGrain;
  map.addEventListener('dispose',()=>{revision=-1;});
  let count=0,x0,x1,z0,z1,alpha;
  function add(p){
    if(count>=N)return;
    const fine=interp(p,'silt','prevSilt',alpha)*13700;
    const coarse=interp(p,'sand','prevSand',alpha)*2030+interp(p,'gravel','prevGravel',alpha)*56;
    const area=fine+coarse;
    if(area<.000012)return;
    const r=Math.max(.065,interp(p,'radius','prevRadius',alpha));
    if(area<.004*r*r)return;
    const x=interp(p,'x','prevX',alpha),z=interp(p,'z','prevZ',alpha);
    const y=interp(p,'height','prevHeight',alpha),depth=interp(p,'depth','prevDepth',alpha);
    const mean=Math.max(.01,depth-y);
    position.set(x,surfaceLevel(sim,z),z);
    position.y-=mean;
    bounds.radius=3.15*r+depth+1;
    if(!volume.intersectsSphere(bounds))return;
    const vertical=Math.max(.036,interp(p,'vertical','prevVertical',alpha));
    let pattern=patch.get(p);
    if(!pattern){
      pattern=[.359*p.prevX%1,.579*p.prevZ%1];
      patch.set(p,pattern);
    }
    seed.setXY(count,pattern[0],pattern[1]);
    const i=count++*8;
    data[i]=x;data[i+1]=z;data[i+2]=r;data[i+3]=r;
    data[i+4]=area;data[i+5]=area*mean;data[i+6]=area*(mean*mean+vertical*vertical);data[i+7]=coarse;
    x0=Math.min(x0,x-r*3.32);x1=Math.max(x1,x+r*3.32);
    z0=Math.min(z0,z-r*3.32);z1=Math.max(z1,z+r*3.32);
  }
  function update(dt){
    rolling?.();
    const game=ctx.game,state=sim.suspension;
    if(!state)return;
    if(params.erosion)seconds.value+=dt;
    if(game?.active&&dt>0&&params.erosion&&Math.floor(8*game.elapsed+1e-8)!==Math.floor(8*(game.elapsed-dt)+1e-8)){
      stirBed(sim,game,probe);
    }
    if(params.view!=='natural'||(!state.parcels.length&&!state.retiring.length)){
      count=0;region.z=0;grains?.(null);return;
    }
    camera.updateMatrixWorld();
    volume.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    grains?.(state,volume);
    // Paused or frozen sediment can keep its optical map. Keep updating
    // individual grains above for weather and light. A surge moves the
    // culling spheres even between committed hydraulic ticks.
    const medium=(ctx.submerged?1:0)|(ctx.waterline?2:0);
    if(count&&!sim.surging&&revision>=0&&revision===state.revision&&alpha===state.alpha&&
       drawnTime===seconds.value&&drawnMedium===medium&&drawnGrain===grain.version&&drawnView.equals(matrix))return;
    revision=-1;count=0;region.z=0;
    x0=z0=Infinity;x1=z1=-Infinity;
    alpha=state.alpha;
    for(const p of state.parcels)add(p);
    for(const p of state.retiring)add(p);
    if(count===0)return;
    uniforms.siltBounds.value.set(x0,z0,x1,z1);
    // Quantize the grid to avoid swimming when the bounding box moves.
    const cellX=Math.max(1,Math.ceil(24*(x1-x0)/(size-6)))/24;
    const cellZ=Math.max(1,Math.ceil(24*(z1-z0)/(size-6)))/24;
    region.set((Math.floor(x0/cellX)-3)*cellX,(Math.floor(z0/cellZ)-3)*cellZ,1/(size*cellX),1/(size*cellZ));
    for(let i=0;i<count*8;i+=8){
      const r=data[i+2];
      const rx=data[i+2]=Math.max(.74*cellX,Math.hypot(r,cellX*.289));
      const rz=data[i+3]=Math.max(.74*cellZ,Math.hypot(r,cellZ*.289));
      const scale=1/(2*Math.PI*rx*rz);
      data[i+4]*=scale/gain.x;data[i+5]*=scale/gain.y;data[i+6]*=scale/gain.z;data[i+7]*=scale/gain.w;
    }
    g.instanceCount=count;
    live.needsUpdate=seed.needsUpdate=true;
    const prior=renderer.getRenderTarget(),a=renderer.getClearAlpha();
    renderer.getClearColor(oldColor);
    renderer.setRenderTarget(map);
    renderer.setClearColor(0,0);
    renderer.clear?.();
    // The surface reads level zero. Only a dive or a split view
    // integrates the plume over a wider footprint. Bind first so
    // Three allocates a complete chain, even after context loss.
    map.texture.generateMipmaps=!!medium;
    try {
      renderer.render(brush,eye);
      if(!sim.surging){
        drawnView.copy(matrix);drawnTime=seconds.value;
        drawnMedium=medium;drawnGrain=grain.version;revision=state.revision;
      }
    } finally {
      map.texture.generateMipmaps=true;
      renderer.setClearColor(oldColor,a);
      renderer.setRenderTarget(prior);
    }
  }
  return {update,uniforms,get count(){return count;}};
}
