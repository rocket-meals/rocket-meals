import {DataTexture, LinearFilter, LinearMipmapLinearFilter} from 'three';
import {rand,noise,smooth,clamp,level,rocks} from './world.js';

const {sin,cos,abs,hypot,min,max,PI,floor}=Math;
const left=-15,top=-34,span=20;
const toe=rocks.filter(r=>r.z>top-1&&r.z<top+span+1&&r.x>left-1&&r.x<left+span+1);
const square=x=>x*x;

// One local texture for the contact under each clast, its sheltered tail,
// the near-bed current and the paler grains washed out at its upstream nose.
function contactMap(sim,low){
  const n=low?256:512,k=n/span,data=new Uint8Array(n*n*4);
  // Interpolate the startup survey between half-metre soundings.
  const cells=40,step=span/cells,inc=cells/n;
  const speed=new Float32Array((cells+1)**2);
  for(let j=0;j<=cells;j++)for(let i=0;i<=cells;i++){
    speed[j*(cells+1)+i]=field(sim,left+step*i,top+step*j).energy;
  }
  for(let j=0;j<n;j++){
    const z=(j+.5)*inc,v=z-floor(z),row=floor(z)*(cells+1);
    for(let i=0;i<n;i++){
      const x=(i+.5)*inc,u=x-floor(x),a=row+floor(x),b=a+cells+1;
      const near=speed[a]+u*(speed[a+1]-speed[a]),far=speed[b]+u*(speed[b+1]-speed[b]);
      data[4*(j*n+i)+2]=Math.round(255*(near+v*(far-near)));
    }
  }
  const texture=new DataTexture(data,n,n);
  texture.generateMipmaps=true;
  texture.magFilter=LinearFilter;
  texture.minFilter=LinearMipmapLinearFilter;
  texture.needsUpdate=true;
  function stamp(x,z,a,b,c,s,channel,weight,inner){
    const X=(x-left)*k-.5,Z=(z-top)*k-.5;
    const radius=max(a,b)*k;
    const l=max(0,Math.ceil(X-radius)),h=min(n-1,floor(X+radius));
    const end=min(n-1,floor(Z+radius));
    const scaleX=1/(k*a),scaleZ=1/(k*b);
    for(let j=max(0,Math.ceil(Z-radius));j<=end;j++){
      for(let i=l;i<=h;i++){
        const dx=i-X,dz=j-Z;
        const d=square((dx*c+dz*s)*scaleX)+square((dz*c-dx*s)*scaleZ);
        if(d>=1)continue;
        const idx=4*(j*n+i)+channel;
        data[idx]=max(data[idx],Math.round(255*weight*(1-smooth(inner,1,d))));
      }
    }
  }
  return {texture,stamp};
}

// A steady reference survey determines which pockets retain fines. The
// motion of the sediment itself stays with the game's transport solver.
function field(sim,x,z){
  const p=sim.sample(x,z);
  const flow=sim.pool?.sample(x,z,max(0,p.depth-.42))??p;
  const v=hypot(flow.vx,flow.vz);
  const energy=smooth(.29,1.99,hypot(v,.45*(flow.vy||0)));
  const dx=v>.025?flow.vx/v:0,dz=v>.025?flow.vz/v:1;
  const lens=noise(.63*x+.115*z,.29*z)+.42*noise(.9*z,1.31*x);
  const lag=clamp(.74*p.gravel+.41*energy+.22*lens,0,1);
  return {dx,dz,energy,lag,depth:p.depth};
}

// A tapered, slightly tilted slab with a fractured outline. A deeper
// skirt under the perimeter keeps the rock seated on an inclined bed.
function cobble(batch,o,random,surfaceAt){
  const {x,y,z,a,b,c,s,h,rings,n}=o;
  const {vertices,indices,data}=batch;
  const start=vertices.length/3,tint=random(),shape=.95+.1*random();
  const pitch=.32*random()-.16,lean=.08+.20*random();
  const rake=.35*random()-.15;
  const growth=clamp(.64*(1-o.energy)+.28*random()-.15,0,1);
  const angles=[],radii=[];
  const phase=random()*PI;
  for(let i=0;i<n;i++){
    angles.push(phase+2*PI*(i+.38*random())/n);
    radii.push(.85+.2*random());
  }
  function point(u,v,height,skirt){
    const X=x+a*u*c-b*v*s,Z=z+a*u*s+b*v*c;
    const base=surfaceAt(X,Z);
    const Y=skirt?base-.27*h-.022:min(y+h*(height+u*pitch+v*lean)+.39*(base-y),base+.66);
    vertices.push(X,Y,Z);
    data.push(Y-level(Z),tint,clamp((Y-base)/h,-.32,1.2),growth);
  }
  for(let j=0;j<rings;j++)for(let i=0;i<n;i++){
    const t=j/rings;
    const radius=radii[i]*shape*(j===0?.97:j===1?1.:1.36-1.09*t)*(.95+.1*random());
    point(cos(angles[i])*radius+rake*t,sin(angles[i])*radius-.16*t,
      sin(1.68*t)-.18+.15*random(),j===0);
    if(j===0)continue;
    const k=start+j*n+i,m=start+j*n+(i+1)%n;
    indices.push(k-n,k,m,m,m-n,k-n);
  }
  const end=vertices.length/3;
  point(rake,-.11,1.,false);
  for(let i=0;i<n;i++)indices.push(end-n+i,end,end-n+(i+1)%n);
}

// Stripped wood settles in the slack water downstream of an obstruction.
// Join the forks to the axial curve. All parts share the same bed anchor.
function snag(batch,o,random,surfaceAt,stamp){
  const {vertices,indices,data}=batch;
  const {x,y,z,a,c,s}=o;
  const path=[];
  const point=(u,v,h)=>{
    const X=x+a*(u*c-v*s),Z=z+a*(v*c+u*s);
    return [X,.27*y+.73*surfaceAt(X,Z)+h,Z];
  };
  function line(points,radius,n){
    let prev;
    for(let j=0;j<points.length;j++){
      const [X,Y,Z]=points[j],p=points[max(0,j-1)],q=points[min(j+1,points.length-1)];
      const len=hypot(q[0]-p[0],q[2]-p[2]);
      const dx=(q[0]-p[0])/len,dz=(q[2]-p[2])/len;
      const r=radius*(1-.78*j/(points.length-1)),base=vertices.length/3;
      for(let i=0;i<n;i++){
        const t=2*PI*i/n,R=(.82+.28*random())*r;
        vertices.push(X-dz*R*cos(t),Y+R*sin(t),Z+dx*R*cos(t));
        data.push(Y-level(Z),.19+.67*random(),.58+.42*sin(t),-1);
        if(j){
          const k=(i+1)%n;
          indices.push(prev+i,base+i,base+k,prev+i,base+k,prev+k);
        }
      }
      if(j)stamp(.5*(X+p[0]),.5*(Z+p[2]),len*.84+.04,r*3+.058,dx,dz,0,.53,.09);
      if(j===0||j===points.length-1){
        const end=vertices.length/3;
        vertices.push(X,Y,Z);
        data.push(Y-level(Z),.57,.79,-1);
        for(let i=0;i<n;i++){
          const next=(i+1)%n;
          if(j)indices.push(end,base+next,base+i);
          else indices.push(end,base+i,base+next);
        }
      }
      prev=base;
    }
  }
  for(let j=0;j<7;j++)path.push(point((j-3)/3,.075*sin(j*1.7),j===0?-.12:.025+.038*sin(j*.7)));
  line(path,.086,7);
  for(let j=1;j<=5;j+=2){
    const u=(j-3)/3,side=j===3?-1:1;
    line([path[j],point(u+.19,.21*side,.067),point(u+.39,.35*side,.074+.19*random())],.032,5);
  }
}

// A local clearance envelope in two-metre bins. The bounds only need
// rebuilding if an object changes its horizontal footprint. The camera
// reads its current vertical shift directly from the mobile gravel.
function clearance(anchors){
  const bins=new Map();
  for(const o of anchors){
    for(let j=floor(o.minZ*.5)-1;j<=floor(o.maxZ*.5)+1;j++){
      for(let i=floor(o.minX*.5)-1;i<=floor(o.maxX*.5)+1;i++){
        const key=i+j*64;
        if(!bins.has(key))bins.set(key,[]);
        bins.get(key).push(o);
      }
    }
  }
  return (x,z,r)=>{
    let y=-Infinity;
    const list=bins.get(floor(x*.5)+floor(z*.5)*64);
    if(list)for(const o of list){
      const d=max(0,max(o.minX-x,x-o.maxX,o.minZ-z,z-o.maxZ)-r);
      y=max(y,o.crest+o.shift-.385*d);
    }
    return y;
  };
}

export function poolBed(sim,low,surfaceAt){
  const random=rand(590289);
  const {texture,stamp}=contactMap(sim,low);
  const deposits=[],sorted=[];
  // Every possible pair with overlapping footprints lies in these
  // adjacent 2.25 metre cells. Avoid a quadratic scan of all grit.
  const buckets=new Map();
  const cell=(x,z)=>floor(x/2.25)+16*floor(z/2.25);
  let count=0;
  // Supply coarse material at the foot of each ledge and winnow the
  // smallest clasts from the fast centre. Imbricate the long axes across
  // the local bottom current, with a spread for broken and rolled pieces.
  for(let grade=3;grade>=0;grade--){
    const goal=(low?[42,108,80,38]:[196,389,144,58])[grade];
    const rings=grade+1;
    const n=(low?[5,5,6,7]:[5,6,7,11])[grade];
    const faces=n*(2*rings-1);
    const budget=low?6440:17250;
    let accepted=0;
    const parents=deposits.length;
    for(let i=0;i<goal*24&&accepted<goal&&count+faces<=budget;i++){
      let x=left+1.5+16.85*random(),z=top+1.3+15.6*random();
      if(parents&&random()<.68){
        const o=deposits[floor(random()*parents)],t=random()*2*PI;
        const r=o.a*(.77+1.12*random())+.42*random();
        x=o.x+r*cos(t);z=o.z+r*sin(t);
      }
      if(x<left+1.1||x>left+span-1.1||z<top+1.1||z>top+span-1.55)continue;
      const f=field(sim,x,z);
      const coarse=grade>=2;
      if(f.depth<1.1||random()>(coarse?.09+.97*f.lag:.89-.52*f.energy))continue;
      const a=([.022,.056,.167,.41][grade]+[.038,.099,.221,.56][grade]*random())*(.85+.26*f.lag);
      const b=a*(.42+.5*random());
      const h=min(.59,a*(.32+.58*random()));
      const y=surfaceAt(x,z);
      if(y+h>level(z)-.75)continue;
      const angle=Math.atan2(-f.dx,f.dz)+(random()-.5)*(2.75-f.energy);
      const c=cos(angle),s=sin(angle);
      if(toe.some(o=>square((x-o.x)/(o.rx+.2*a))+square((z-o.z)/(o.rz+.2*b))<.96))continue;
      // Resolve overlap on the line joining the two stone centres.
      const key=cell(x,z);
      if(buckets.get(key)?.some(o=>{
        const X=o.x-x,Z=o.z-z,d=X*X+Z*Z;
        if(d>square(o.a+a))return false;
        const u=1/Math.sqrt(square((X*c+Z*s)/a)+square((Z*c-X*s)/b));
        const v=1/Math.sqrt(square((X*o.c+Z*o.s)/o.a)+square((Z*o.c-X*o.s)/o.b));
        return u+v>1.16;
      }))continue;
      const o={x,y,z,a,b,h,c,s,n,rings,...f};
      deposits.push(o);
      for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
        const k=key+16*j+i;
        if(!buckets.has(k))buckets.set(k,[]);
        buckets.get(k).push(o);
      }
      count+=faces;accepted++;
      stamp(x,z,1.39*a+.023,1.41*b+.022,c,s,0,.86,.087);
      if(coarse){
        const {dx,dz}=f;
        stamp(x+dx*a,z+dz*a,2.04*a,.8*a,dx,dz,1,.88,.1);
        stamp(x-dx*b,z-dz*b,.77*b,1.36*a,dx,dz,3,.76,.09);
      }
    }
  }
  // Place branches in separated lee pockets of the coarsest blocks.
  const wood=[];
  for(const o of deposits){
    if(o.a<.56||o.energy>.45||wood.length>=(low?2:4))continue;
    const a=.83+random()*.64,t=Math.atan2(o.dz,o.dx)+.4*(random()-.5);
    const x=o.x+o.dx*(o.a+.77*a),z=o.z+o.dz*(o.a+.77*a);
    if(z>top+span-2.1||wood.some(w=>hypot(w.x-x,w.z-z)<4.1))continue;
    wood.push({x,z,y:surfaceAt(x,z),a,c:cos(t),s:sin(t),wood:true});
  }
  const batch={vertices:[],indices:[],data:[]};
  for(const o of [...deposits,...wood].sort((a,b)=>a.z-b.z)){
    const {x,z}=o;
    const anchor={x,z,start:batch.vertices.length/3,shift:0,lift:o.a>.45?.16:.48,burial:0,
      crest:-Infinity,minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity};
    surfaceAt(x,z,anchor);
    if(o.wood)snag(batch,o,random,surfaceAt,stamp);
    else cobble(batch,o,random,surfaceAt);
    anchor.end=batch.vertices.length/3;
    for(let i=anchor.start*3;i<anchor.end*3;i+=3){
      const X=batch.vertices[i],Y=batch.vertices[i+1],Z=batch.vertices[i+2];
      anchor.minX=min(anchor.minX,X);anchor.maxX=max(anchor.maxX,X);
      anchor.minZ=min(anchor.minZ,Z);anchor.maxZ=max(anchor.maxZ,Z);
      anchor.crest=max(anchor.crest,Y);
    }
    sorted.push(anchor);
  }
  return {...batch,texture,anchors:sorted,floor:clearance(sorted)};
}

// Keep the original survey layers intact. Re-grade only wet natural
// gravel, retaining the mobile sediment fractions and the pore detail.
export const poolGround=/* glsl */`
  vec2 poolUV=(survey-vec2(${left}.,${top}.))/${span}.;
  vec2 edgePool=abs(poolUV-.5);
  float inside=(1.-smoothstep(.414,.498,max(edgePool.x,edgePool.y)))
    *smoothstep(.42,1.11,-vSite.x);
  if(inside>0.&&geology==0){
    vec4 pocket=textureGrad(poolContacts,poolUV,du*5.,dv*5.);
    float bands=.43*scallops.b+.44*scallops.g+.68*patches.g+.52*scallops.a-.78;
    float lag=smoothstep(.14,.82,.79*vGrain.g+.32*pocket.b+.82*bands-.58*pocket.g+.42*(pebbleTone-.15));
    float fresh=smoothstep(.25,.67,pocket.a+.58*bands+.57*(pebbleTone-.15));
    float algae=smoothstep(.42,.79,.47*patches.r+.49*scallops.g+.17*soil.g+
      .43*pocket.g-.46*pocket.b);
    float fineTone=gray(alluvium);
    vec3 graniteSand=vec3(.48,.407,.273)*(.33+3.25*fineTone);
    vec3 grit=mix(graniteSand,vec3(.264,.211,.127)*(.29+3.31*fineTone),silt);
    vec3 shingle=vec3(2.78,2.27,1.67)*(.37*pebbles+.61*vec3(pebbleTone)+vec3(.012));
    vec3 deposit=mix(grit,shingle,.17+.81*lag);
    deposit=mix(deposit,vec3(.57,.521,.428)*(.25+4.07*pebbleTone),.79*fresh);
    deposit=mix(deposit,vec3(.194,.166,.056)*(.38+3.61*gray(soil)),.68*algae);
    float contact=pocket.r*(1.-.74*smoothstep(.14,.44,vGrain.w));
    color=mix(color,deposit*(.76+.67*patches.a)*vSite.z*exp2(-3.45*contact),inside);
    gravel=mix(gravel,.17+lag*.79+.22*fresh,inside);
  }
`;

export const poolRock=/* glsl */`
  vec3 w=up*up;
  w*=w;
  w/=dot(w,vec3(1.));
  vec3 p=vLandPos*1.62+vSite.y*2.81;
  vec3 grain=tri(granite,p,w);
  vec2 uv=vec2(p.x-.57*p.z,p.y+.68*p.z);
  vec4 weathering=texture2D(weather,uv*.173);
  float tone=gray(grain);
  float band=texture2D(joint,uv*.29).r;
  float ore=smoothstep(.38,.49,band+.16*tone);
  vec3 graniteBody=granitoid(grain)*mix(vec3(.97,1.04,1.12),vec3(1.59,1.13,.72),vSite.y);
  graniteBody*=.34+1.31*weathering.r+1.13*band;
  graniteBody+=vec3(.29,.27,.22)*ore;
  float colony=smoothstep(.75,1.04,vSite.w+.31*weathering.g+.27*weathering.b+.21*up.y+.26*tone);
  vec3 mossColor=vec3(.202,.155,.061)*(.32+1.02*weathering.g+1.3*tone);
  vec3 stone=mix(graniteBody,mossColor,.88*colony);
  if(vSite.w<0.){
    float fibres=texture2D(weather,vec2(uv.x+.47*uv.y,.099*uv.y)*2.3).b;
    stone=vec3(.225,.114,.046)*(.31+.82*tone+.87*fibres);
  }
  float shade=1.13+.36*sin(vSite.y*52.);
  float ambient=.12+.88*smoothstep(-.12,.68,vSite.z+.12*(tone-.34));
  float value=vSite.w<0.?vSite.z:shade*ambient;
  diffuseColor.rgb=stone*value*vec3(1.75,1.55,1.24);
  #ifdef LIGHT_TERRAIN
    micro=relief(jointN,p*.5,w)*.83;
  #else
    micro=relief(graniteN,p,w)*1.92+.81*relief(jointN,p*.64,w);
  #endif
`;
