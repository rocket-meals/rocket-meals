import * as T from 'three';
import {bedSampler} from './aquatic.js';
import {surfaceLevel} from './river-level.js';
import {rand,smooth} from './world.js';

// The suspended volume already contributes extinction in silt.js. Here
// the resolved material only adds small silhouettes and mineral highlights.
const sandVertex=/* glsl */`
  attribute vec4 site;
  attribute vec2 grain;
  varying vec2 uv0;
  varying vec3 tint;
  uniform float direct;
  void main(){
    vec4 p=modelViewMatrix*vec4(site.xyz,1.);
    float seed=grain.x,phase=grain.y;
    float size=(.00147+.00176*fract(seed*13.))*sqrt(site.w);
    float angle=.63*phase+27.*seed;
    vec2 q=2.15*position.xy;
    uv0=q;
    q.y*=.55+.28*fract(seed*27.);
    float s=sin(angle),c=cos(angle);
    p.xy+=size*mat2(c,s,-s,c)*q;
    gl_Position=projectionMatrix*p;
    float mica=pow(max(0.,cos(phase+seed*13.)),9.);
    vec3 albedo=mix(vec3(.039,.026,.016),vec3(.77,.507,.264),smoothstep(.15,.96,seed));
    tint=albedo*(.49+.62*direct)+vec3(.87,.74,.48)*mica*direct;
  }
`;
const sandFragment=/* glsl */`
  varying vec2 uv0;
  varying vec3 tint;
  void main(){
    // Retain subpixel energy while a grain slides across the pixel grid.
    vec2 dx=dFdx(uv0),dy=dFdy(uv0);
    vec2 inv=1./(1.+.333*(dx*dx+dy*dy));
    float alpha=min(1.,1.88*sqrt(inv.x*inv.y)*exp(-2.*dot(uv0*uv0,inv)));
    if(alpha<.102)discard;
    gl_FragColor=vec4(tint*(1.+clamp(.48*uv0.y+.13*uv0.x,-.49,.49)),alpha);
  }
`;

const chipVertex=/* glsl */`
  attribute vec4 site;
  attribute vec2 grain;
  varying vec3 normal0,offset,albedo;
  mat2 turn(float a){
    float c=cos(a),s=sin(a);
    return mat2(c,s,-s,c);
  }
  void main(){
    float seed=grain.x;
    mat2 roll=turn(grain.y+41.*seed),yaw=turn(8.*seed);
    vec3 shape=vec3(1.14,.57+.33*seed,.82+.23*fract(seed*27.));
    vec3 p=position*shape;
    p.x+=.24*p.y*p.z;
    p.y+=.13*p.z*p.x;
    p.yz=roll*p.yz;
    p.xz=yaw*p.xz;
    vec3 n=position/shape;
    n.yz=roll*n.yz;
    n.xz=yaw*n.xz;
    offset=p;
    normal0=n;
    albedo=mix(vec3(.095,.077,.052),vec3(.43,.37,.309),seed);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(site.xyz+p*site.w,1.);
  }
`;
const chipFragment=/* glsl */`
  uniform vec3 sunDir;
  uniform float direct;
  varying vec3 normal0,offset,albedo;
  void main(){
    vec3 face=normalize(cross(dFdx(offset),dFdy(offset)));
    vec3 n=normalize(normal0+.72*face);
    vec3 L=-refract(-sunDir,vec3(0.,1.,0.),.7502);
    vec3 color=albedo*(.33+.16*n.y+1.13*direct*max(0.,dot(n,L)));
    gl_FragColor=vec4(color,1.);
  }
`;

export function createEntrained(ctx){
  const {camera,sim,low,landscape}=ctx;
  const floor=bedSampler(landscape.bedGeo);
  const group=new T.Group();
  group.name='Entrained minerals';
  landscape.group.add(group);
  const direct={value:1};
  function batch(gravel,budget){
    const geo=new T.InstancedBufferGeometry().copy(gravel?new T.IcosahedronGeometry(1):new T.PlaneGeometry(2,2));
    const data=new Float32Array(budget*6);
    const buffer=new T.InstancedInterleavedBuffer(data,6).setUsage(T.DynamicDrawUsage);
    geo.setAttribute('site',new T.InterleavedBufferAttribute(buffer,4,0));
    geo.setAttribute('grain',new T.InterleavedBufferAttribute(buffer,2,4));
    const mat=new T.ShaderMaterial({
      transparent:!gravel,depthWrite:true,
      name:gravel?'Gravel chips':'Sand flecks',uniforms:{direct,sunDir:{value:ctx.sunDir}},
      vertexShader:gravel?chipVertex:sandVertex,fragmentShader:gravel?chipFragment:sandFragment,
    });
    const mesh=new T.Mesh(geo,mat);
    mesh.frustumCulled=false;
    group.add(mesh);
    return {mesh,geo,data,buffer,budget,count:0,demand:0};
  }
  const sand=batch(false,low?112:256),gravel=batch(true,low?12:24);
  const grains=[gravel,sand];
  const eye=camera.position;
  // Draw both grain classes from fixed points in a Gaussian footprint.
  const random=rand(39416);
  const samples=Array.from({length:1024},()=>{
    const angle=random()*Math.PI*2,r=Math.min(2.52,Math.sqrt(-2*Math.log(1-random())));
    return {x:r*Math.cos(angle),z:r*Math.sin(angle),seed:random()};
  });
  const centre=new T.Vector3(),bounds=new T.Sphere(centre,1);
  // Bulk equivalents, without a porosity correction. One chip stands
  // for the volume of a 15 mm sphere. Sand groups are sub-resolution.
  const pebble=Math.PI/6*.015**3,sandVolume=low?1.15e-6:.56e-6;
  // A binary radical inverse lets the densest plumes shed low-priority
  // samples across the entire view. A halved limit preserves every
  // other particle, with no renumbering of survivors.
  const priority=Float32Array.from({length:1024},(_,i)=>{
    let v=.5;
    for(let k=512;k>=1;k/=2)v=(v+((i/k)&1))*.5;
    return v;
  });
  const pool=[];
  let total=0;
  function select(p,t,frustum){
    const x=p.prevX+(p.x-p.prevX)*t,z=p.prevZ+(p.z-p.prevZ)*t;
    const r=p.prevRadius+(p.radius-p.prevRadius)*t;
    const reach=4.2+2.7*r;
    if((x-eye.x)**2+(z-eye.z)**2>reach*reach)return;
    const h=2*(p.prevHeight+(p.height-p.prevHeight)*t);
    centre.set(x,surfaceLevel(sim,z,x)-p.prevDepth-(p.depth-p.prevDepth)*t+h*.5,z);
    bounds.radius=2.75*r+h+.5;
    if(!frustum.intersectsSphere(bounds))return;
    const birth=p.prevSilt+p.prevSand+p.prevGravel===0;
    const retire=p.silt+p.sand+p.gravel===0;
    const fade=birth?(p.joined?t:smooth(0,.75,t)):retire?1-t:1;
    if(!fade)return;
    const mix=birth?1:retire?0:t;
    const lobe=pool[total]??={};
    total++;
    lobe.x=x;lobe.z=z;lobe.r=r;lobe.h=h*(birth&&!p.joined?t*(2-t):1);
    lobe.fade=fade;
    // A coprime step visits all 1,024 quantile midpoints exactly
    // once per cycle. Keep placement and the cutoff rank independent.
    lobe.rank=Math.imul(633,p.stencil)&1023;
    lobe.index=Math.imul(2654435761,p.stencil)>>>12;
    lobe.sand=(p.prevSand+(p.sand-p.prevSand)*mix)/sandVolume;
    lobe.gravel=(p.prevGravel+(p.gravel-p.prevGravel)*mix)/pebble;
    sand.demand+=lobe.sand*fade;
    gravel.demand+=lobe.gravel*fade;
  }
  function emit(batch){
    const stone=batch===gravel;
    const limit=Math.max(1/1024,Math.min(1,batch.budget*.95/batch.demand));
    let stride=1;
    while(2*stride*limit<1)stride*=2;
    for(let k=0;k<total&&batch.count<batch.budget;k++){
      const {x,z,r,h,index,fade}=pool[k];
      const amount=stone?pool[k].gravel:pool[k].sand;
      if(!amount)continue;
      const spin=.83*x+1.91*z+16*r;
      const offset=stone?index:index+543;
      // A rank disappears when the remaining bulk volume falls below
      // it. It reaches the bed before retirement. Exports and merged
      // parents instead crossfade over their last hydraulic interval.
      const jitter=(((pool[k].rank+(stone?0:389))&1023)+.5)/1024;
      const n=amount-jitter;
      for(let j=(-offset)&(stride-1);j<n&&batch.count<batch.budget;j+=stride){
        const slot=(offset+j)&1023;
        const priorityWeight=limit>=1?1:1-smooth(limit*(.80+.20*limit),limit,priority[slot]);
        if(priorityWeight<=.01)continue;
        const a=samples[(slot+(offset>>>10)+1)&1023];
        const u=1-(j+jitter)/amount;
        const phase=spin+8*u+7*a.seed;
        const px=x+r*(a.x+.1*Math.sin(phase));
        const pz=z+r*(a.z+.1*Math.cos(phase));
        const dy=floor(px,pz);
        const head=surfaceLevel(sim,pz,px)-dy;
        if(head<.055)continue;
        const height=Math.min(head-.036,h)*u;
        const y=dy+height;
        const d2=(px-eye.x)**2+(y-eye.y)**2+(pz-eye.z)**2;
        const weight=priorityWeight*fade*smooth(.034,.098,d2)*(1-smooth(5,16,d2));
        if(weight<.015)continue;
        const q=batch.data,i=6*batch.count++;
        q[i]=px;
        q[i+1]=y;
        q[i+2]=pz;
        q[i+3]=stone?(.0067+.002*a.seed)*weight*smooth(0,.011,height):weight*smooth(0,.009,height);
        q[i+4]=a.seed;
        q[i+5]=phase;
      }
    }
  }
  group.visible=false;
  return function update(state,frustum){
    group.visible=false;
    if(!state||(!ctx.submerged&&!ctx.waterline)||ctx.params.view!=='natural')return;
    total=0;
    sand.demand=gravel.demand=sand.count=gravel.count=0;
    direct.value=1-.72*(ctx.params.storm||0)-.19*(ctx.params.warm||0);
    for(const p of state.parcels)select(p,state.alpha,frustum);
    for(const p of state.retiring)select(p,state.alpha,frustum);
    for(const b of grains){
      if(b.demand)emit(b);
      b.geo.instanceCount=b.count;
      b.mesh.visible=!!b.count;
      if(!b.count)continue;
      b.buffer.clearUpdateRanges();
      b.buffer.addUpdateRange(0,6*b.count);
      b.buffer.needsUpdate=true;
      group.visible=true;
    }
  };
}
