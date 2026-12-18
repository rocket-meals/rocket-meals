// Local, depth-resolved replacement for the current below the waterfall.
// Air storage uses atmospheric volume equivalents in m³. K increases with depth,
// while texture Y velocities point up in world space. See MODEL.md.
import {ground,level,rocks,clamp,noise} from './world.js';
import {fallSections} from './landings.js';
import {jetGrowth,resolvedFraction,effectiveWidth} from './jet-stress.js';

const left=-22,top=-34,nx=40,nz=23,layers=8,dx=0.8,dy=0.45;
const plane=nx*nz,size=4*plane*(layers+1),dt=1/8;
// Equivalent sand roughness, in metres. Use the centre of the last
// cell above the bed as the reference for fully rough wall stress.
const roughBed=.05,bedDrag=(.41/Math.log(15*dy/roughBed))**2/dy;
const minImpactSpeed2=.1,burstShare=.5;
const area=dx*dx,side=dx*dy,volume=area*dy,g=9.81;
export const poolGrid=Object.freeze({left,top,nx,nz,layers,dx,dy,size,dt});
const X=i=>left+(i%nx+.5)*dx,Z=i=>top+(Math.floor(i/nx)%nz+.5)*dx;
const sq=x=>x*x;
const index=n=>new Uint16Array(n),real=n=>new Float64Array(n),temp=n=>new Float32Array(n);

// The two shelves are internal transfers. Split their parent discharges
// once at the four water landings. Elliptical cross sections
// at the three lip launches set the first split. Impact speeds come from
// the individual ballistic drops, measured from the centre of the sheet.
function jets(impacts) {
  const section=fallSections(impacts[5]);
  // The common pi factor cancels when computing the fractions.
  const [main,west,east,left,right]=section.map(s=>s.width*s.thickness);
  const total=main+west+east,fork=left/(left+right);
  const origins=[
    [0,main,section[0]],
    [1,west,section[5]],
    [3,east*fork,section[3]],
    [4,east*(1-fork),section[4]]
  ];
  return origins.map(([id,weight,{x:x0,z:z0,y:y0,vy:v0}])=>{
    const {x,y,z,rx,rz}=impacts[id],down=Math.sqrt(v0*v0+2*g*(y0-y));
    const flight=(v0+down)/g;
    return {id,x,z,rx,rz,share:weight/total,vx:(x-x0)/flight,vz:(z-z0)/flight,down};
  });
}

// Cartesian wet-cell mask shared with the game's surveyed river bed.
// A rock cuts the column at the upper surface of its rotated ellipsoid.
function survey(){
  const depth=real(plane);
  for(let i=0;i<plane;i++)depth[i]=level(Z(i))-ground(X(i),Z(i));
  for(const {x,y,z,rx,ry,rz,rot} of rocks){
    const r=Math.max(rx,rz);
    if(z+r<top||z-r>top+nz*dx||x+r<left||x-r>left+nx*dx)continue;
    const c=Math.cos(rot),s=Math.sin(rot);
    const i0=Math.max(0,Math.floor((x-r-left)/dx)),i1=Math.min(nx,Math.ceil((x+r-left)/dx));
    const j0=Math.max(0,Math.floor((z-r-top)/dx)),j1=Math.min(nz,Math.ceil((z+r-top)/dx));
    for(let j=j0;j<j1;j++){
      for(let i=i0;i<i1;i++){
        const p=i+j*nx,a=X(p)-x,b=Z(p)-z;
        const d=sq((c*a-s*b)/rx)+sq((s*a+c*b)/rz);
        if(d<1)depth[p]=Math.min(depth[p],level(Z(p))-y-ry*Math.sqrt(1-d));
      }
    }
  }
  const bins=Uint8Array.from(depth,d=>clamp(Math.round(d/dy),0,layers));
  // Keep only water connected to the centre of the downstream boundary.
  const queue=[plane-(nx>>1)],seen=new Uint8Array(plane);
  seen[queue[0]]=1;
  function visit(p){if(bins[p]&&!seen[p]){queue.push(p);seen[p]=1;}}
  for(let i=0;i<queue.length;i++){
    const p=queue[i];
    if(p%nx>0)visit(p-1);
    if(p%nx<nx-1)visit(p+1);
    visit(p-nx);visit(p+nx);
  }
  for(let i=0;i<plane;i++)if(!seen[i])bins[i]=0;
  return bins;
}

// Diagnostic views can inspect the wet mask without mutating solver state.
export {survey as surveyPool};

// Packed active cells, oriented interior faces and elementary dual loops.
// Face zero is a solid wall. Flux on this sentinel is always exactly zero.
function gridTopology(){
  const bins=survey(),n=bins.reduce((a,b)=>a+b),cell=index(n);
  const ids=index(plane*layers);
  let count=0;
  for(let p=0;p<ids.length;p++){
    if(p<plane*bins[p%plane]){cell[count]=p;ids[p]=++count;}
  }
  let surface=0;
  while(cell[surface]<plane)surface++;
  const xp=index(n),xm=index(n),zp=index(n),zm=index(n),dp=index(n),dm=index(n);
  const a=[0],b=[0],waves=[];
  function edges(offset,positive,negative){
    for(let i=0;i<n;i++){
      const p=cell[i];
      if(p+offset>=ids.length||(offset===1&&p%nx===nx-1)||
         (offset===nx&&p%plane>=plane-nx))continue;
      const j=ids[p+offset]-1;
      if(j>=0){
        const f=a.length;
        a.push(i);b.push(j);positive[i]=negative[j]=f;
        if(j<surface)waves.push(f);
      }
    }
  }
  edges(1,xp,xm);
  const startZ=a.length;
  edges(nx,zp,zm);
  const startD=a.length;
  edges(plane,dp,dm);
  const end=a.length;
  // In each horizontal slice, follow directed half-edges with water
  // on the right. The positive-area bounded faces larger than one
  // square surround emergent rock. Their circulation is independent
  // of the elementary loops, so include it in the projection.
  const rings=[],seen=new Uint8Array(4*n),dirs=[xp,zp,xm,zm];
  for(let i=0;i<n;i++)for(let k=0;k<4;k++){
    if(seen[4*i+k]||!dirs[k][i])continue;
    const ring=[];
    let p=i,d=k,area2=0;
    do{
      seen[4*p+d]=1;
      const f=dirs[d][p],next=d<2?b[f]:a[f];
      ring.push(d<2?f:-f);
      area2+=(cell[p]%nx)*(Math.floor(cell[next]/nx)%nz)
            -(cell[next]%nx)*(Math.floor(cell[p]/nx)%nz);
      p=next;
      d=(d+1)&3;
      while(!dirs[d][p])d=(d+3)&3;
    }while(p!==i||d!==k);
    if(area2>2)rings.push(Int16Array.from(ring));
  }
  const horizontal=[],vertical=[];
  function cycles(u,v,out){
    for(let i=0;i<n;i++){
      const f=u[i],k=v[i];
      if(f&&k&&v[b[f]]&&u[b[k]])out.push(f,v[b[f]],u[b[k]],k);
    }
  }
  cycles(xp,zp,horizontal);cycles(xp,dp,vertical);cycles(zp,dp,vertical);
  const drag=new Float32Array(n);
  for(let i=0;i<n;i++){
    const wall=!xp[i]||!xm[i]||!zp[i]||!zm[i];
    drag[i]=.045+(wall ? .15 : 0);
    if(cell[i]%plane>=plane-nx){zp[i]=a.length;a.push(i);}
  }
  const startJet=a.length;
  // A top face for every wet column, including those with zero launch.
  for(let i=0;i<surface;i++){dm[i]=a.length;a.push(i);}
  return {n,surface,bins,cell,drag,rings,xp,xm,zp,zm,dp,dm,startZ,startD,end,startJet,
    a:Uint16Array.from(a),b:Uint16Array.from(b),waves:Uint16Array.from(waves),
    horizontal:Uint16Array.from(horizontal),vertical:Uint16Array.from(vertical)};
}

// Two normalized impact footprints. The broader high-discharge profile
// spreads the jet over more cells. Both carry unit total volumetric flow.
function jetProfile(mesh,streams,spread,flux){
  const {a,cell,bins,end,startJet,surface}=mesh;
  const weights=real(surface);
  for(const j of streams){
    // The narrow western chute is a continuation of a wider parent.
    // Spread the footprint if its ballistic sheet could not carry the
    // implied volume at lip discharge, especially at the lower shelf.
    const width=spread*Math.max(1,Math.sqrt(j.share/(.016*j.rx*j.rz*j.down)));
    const wx=Math.hypot(.6*j.rx*width,.31);
    // Integrate a narrow slot across each cell at base flow. Combine
    // position fluctuations with the variance of a rectangular sheet.
    // Edge deviations are rounded from tools/sheet-roughness.mjs at
    // nominal flow. The flood profile retains the wider landing fan.
    const thickness=21*j.share/(2*j.rx*j.down);
    const wz=spread>1?Math.hypot(.59*j.rz*width,.31)
      :Math.sqrt(sq(j.id===0 ? .14 : .11)+sq(thickness)/12);
    const axis=real(nz);
    for(let k=0;k<nz;k++){
      const z=Z(k*nx)-j.z;
      if(Math.abs(z)>dx*.5+4.5*wz)continue;
      for(let m=0;m<12;m++)axis[k]+=Math.exp(-.5*sq((z+dx*((m+.5)/12-.5))/wz));
    }
    let sum=0;
    for(let i=0;i<surface;i++){
      const p=cell[i],r=sq((X(p)-j.x)/wx);
      weights[i]=r<=10?Math.exp(-.5*r)*axis[Math.floor(p/nx)]:0;
      sum+=weights[i];
    }
    if(!sum)throw new RangeError('Missing wet impact footprint');
    for(let i=0;i<surface;i++){
      if(!weights[i])continue;
      const f=startJet+i,q=weights[i]*j.share/sum;
      flux[f]+=q;
      const p=cell[i];
      j.cells.push({i,q,energy:0,phase:X(p)*.79+Z(p)*.31});
    }
  }
  let total=0;
  for(let f=end;f<startJet;f++){
    const p=cell[a[f]],depth=bins[p%plane];
    flux[f]=Math.sqrt(depth)*(1-.32*(Math.floor(p/plane)+.5)/depth);
    total+=flux[f];
  }
  for(let f=end;f<startJet;f++)flux[f]/=total;
}

// Unit throughflow of least kinetic energy. Compute just twice on start,
// via a diagonally preconditioned graph Poisson solve. Correct the small
// remaining residual along a spanning tree to reach machine precision.
function potential(mesh,flux){
  const {n,a,b,startJet,startD,end}=mesh;
  const r=real(n),p=real(n),diag=real(n),ap=real(n),phi=real(n);
  const cx=side/dx,cd=area/dy;
  for(let f=1;f<end;f++){
    const c=f<startD?cx:cd;
    diag[a[f]]+=c;diag[b[f]]+=c;
  }
  for(let f=end;f<a.length;f++)r[a[f]]+=f<startJet?-flux[f]:flux[f];
  let norm=0;
  for(let i=0;i<n;i++){p[i]=r[i]/diag[i];norm+=p[i]*r[i];}
  for(let iter=0;iter<160&&norm>1e-15;iter++){
    ap.fill(0);
    for(let f=1;f<end;f++){
      const l=a[f],h=b[f],q=(f<startD?cx:cd)*(p[l]-p[h]);
      ap[l]+=q;ap[h]-=q;
    }
    let pap=0;
    for(let i=0;i<n;i++)pap+=ap[i]*p[i];
    const step=norm/pap;
    let next=0;
    for(let i=0;i<n;i++){
      phi[i]+=step*p[i];
      r[i]-=step*ap[i];next+=sq(r[i])/diag[i];
    }
    const ratio=next/norm;
    for(let i=0;i<n;i++)p[i]=r[i]/diag[i]+ratio*p[i];
    norm=next;
  }
  return phi;
}

function throughflow(mesh,flux,phi){
  const {n,a,b,startD,end,xp,xm,zp,zm,dp,dm}=mesh;
  const cx=side/dx,cd=area/dy;
  for(let f=1;f<end;f++)flux[f]=(f<startD?cx:cd)*(phi[a[f]]-phi[b[f]]);
  const queue=[0],parent=index(n);
  parent[0]=end;
  for(let k=0;k<queue.length;k++){
    const i=queue[k];
    for(const f of [xp[i],xm[i],zp[i],zm[i],dp[i],dm[i]]){
      if(!f||f>=end)continue;
      const j=a[f]===i?b[f]:a[f];
      if(!parent[j]){parent[j]=f;queue.push(j);}
    }
  }
  if(queue.length!==n)throw new Error('Disconnected plunge grid');
  for(let k=n-1;k>0;k--){
    const i=queue[k],f=parent[i];
    const d=flux[xp[i]]-flux[xm[i]]+flux[zp[i]]-flux[zm[i]]+flux[dp[i]]-flux[dm[i]];
    flux[f]+=a[f]===i?-d:d;
  }
}

// Only the surveyed geometry can use the optional lossless launch data.
// Include the wet mask, inlet and outlet values, and numerical constants
// to invalidate an obsolete seed after edits or a math-library change.
function fingerprint(bytes,key=2166136261){
  for(let i=0;i<bytes.length;i++)key=Math.imul(key^bytes[i],16777619);
  return key>>>0;
}
// Momentum perturbations along z and downwards at the impact plane.
const alongZ=.13,verticalBurst=.19,localWeight=.45;

function geometryKey(mesh,streams,low,high){
  const c=[nx,nz,layers,dx,dy,dt,Math.pow(39/204,.8),Math.cbrt(volume),
    .00025**1.357,noise(.41,-.8),'parcel2',resolvedFraction(1),effectiveWidth(.1,dy),minImpactSpeed2,burstShare,roughBed,jetGrowth,bedDrag,alongZ,verticalBurst,localWeight];
  for(const s of streams)c.push(s.x,s.z,s.rx,s.rz,s.share,s.vx,s.vz,s.down);
  let key=fingerprint(mesh.bins);
  for(const f of [low,high])key=fingerprint(new Uint8Array(f.buffer,mesh.end*8),key);
  return c.join(',')+'/'+key;
}

function unpack(record,length){
  if(!record||typeof record.bytes!=='string')return null;
  let bytes;
  try{
    if(Uint8Array.fromBase64)bytes=Uint8Array.fromBase64(record.bytes);
    else{
      const text=atob(record.bytes);
      bytes=new Uint8Array(text.length);
      for(let i=0;i<text.length;i++)bytes[i]=text.charCodeAt(i);
    }
  }catch{return null;}
  if(bytes.length!==8*length||fingerprint(bytes)!==record.hash)return null;
  return new Float64Array(bytes.buffer,bytes.byteOffset,length);
}

function profiles(mesh,streams,startup,capture){
  const low=real(mesh.a.length),high=real(mesh.a.length);
  for(const [spread,flux] of [[.88,low],[1.44,high]]){
    for(const j of streams)j.cells=[];
    jetProfile(mesh,streams,spread,flux);
    if(flux===low)for(const j of streams)j.low=j.cells;
  }
  for(const j of streams){
    const narrow=new Map(j.low.map(o=>[o.i,o.q]));
    for(const c of j.cells){
      c.lo=narrow.get(c.i)??0;
      narrow.delete(c.i);
    }
    // The surveyed broad footprints contain their narrow counterparts.
    // Keep the union even if a changed landing clips against an obstacle.
    if(narrow.size)for(const c of j.low){
      if(narrow.has(c.i))j.cells.push({...c,lo:c.q,q:0});
    }
    delete j.low;
  }
  const key=startup||capture?geometryKey(mesh,streams,low,high):null;
  if(key!==startup?.key)startup=null;
  const stored=unpack(startup?.pressure,2*mesh.n);
  const a=stored?.subarray(0,mesh.n)??potential(mesh,low);
  const b=stored?.subarray(mesh.n)??potential(mesh,high);
  if(capture)capture(key,a,b);
  throughflow(mesh,low,a);throughflow(mesh,high,b);
  return {low,high,seed:startup?.state};
}

// Monotonized linear reconstruction on the inflow side of each face.
// Limit the donor correction to half the smaller one-sided difference.
function donor(q,u,l,h,lo,hi,limiter){
  const p=q>=0?l:h,c=u[p],before=lo<0?c:u[lo],after=hi<0?c:u[hi];
  const left=c-before,right=after-c;
  if(left*right<=0)return q*c;
  return q*(c+limiter[p]*(Math.abs(left)<Math.abs(right)?left:right));
}

// Coordinate descent on local circulation. Minimize squared deviation
// from the provisional field with the kinetic metric distance / area.
// Every correction moves the same volume round a closed four-face loop,
// so even the first sweep preserves every finite-volume constraint.
function relax(loops,flux,err,wx,wy){
  for(let k=0;k<loops.length;k+=4){
    const f=loops[k],h=loops[k+1],j=loops[k+2],l=loops[k+3];
    const d=wx*(err[f]-err[j])+wy*(err[h]-err[l]);
    flux[f]+=d;flux[h]+=d;flux[j]-=d;flux[l]-=d;
    err[f]-=d;err[h]-=d;err[j]+=d;err[l]+=d;
  }
}

function around(rings,flux,err,omega){
  for(let j=0;j<rings.length;j++){
    const ring=rings[j];
    let d=0;
    for(let k=0;k<ring.length;k++){
      const f=ring[k];
      d+=f<0?-err[-f]:err[f];
    }
    d*=omega/ring.length;
    for(let k=0;k<ring.length;k++){
      const f=ring[k];
      if(f<0){flux[-f]-=d;err[-f]+=d;}
      else{flux[f]+=d;err[f]-=d;}
    }
  }
}

// Approximate sheet normal in (z,down) is (1,-slope) normalized.
// Project both perturbations, retaining their shared local term. Each
// smoothstep-interpolated noise axis reduces variance by 26/35.
// Sene's u'_n²/g is a roughness proxy. Apply Redor et al. (2024),
// Eq. 21 / Table 3 to an equal-area circular jet. Eq. 25 caps Qa/Qw,
// not the local void fraction. See MODEL.md for extrapolation limits.
function airRatio(jet,q,down){
  if(!(q>0))return 0;
  const slope=jet.vz/down;
  const local=alongZ-verticalBurst*localWeight*slope;
  const shared=verticalBurst*(1-localWeight)*slope;
  const variance=sq(26/35)/3;
  const roughness=sq(down)*variance*(sq(local)+sq(shared))/(g*(1+sq(slope)));
  const speed=Math.sqrt(sq(down)+sq(jet.vz)+sq(jet.vx));
  const radius=Math.sqrt(q/(Math.PI*speed)),r=1.075*roughness/radius;
  return Math.min(2.1,r*(2+r));
}

// 8 Hz water dynamics. The wide and narrow solutions have exactly the
// same outlet. Only their difference and the free circulation evolve.
export function createPlunge(impacts,{flow=60,warmup=24,startup=null,capture=null}={}){
  const mesh=gridTopology(),streams=jets(impacts);
  const {n,surface,bins,cell,drag,rings,xp,xm,zp,zm,dp,dm,startD,end,startJet,
    a,b,waves,horizontal,vertical}=mesh;
  const {low,high,seed}=profiles(mesh,streams,startup,capture);
  // Live checkpoint data only. Slots 0–1 are the two throughflow
  // coefficients. 2–6 hold tick, gross gas terms and stage. 7–8 hold
  // the last Courant number and substep count. 9–12 integrate water
  // and fine bubbles. 13–15 hold the signed inlet momentum rate / ρ.
  const scalars=16;
  // A packet of unresolvable stress reaches each depth at a
  // different time. Reconstruct its components from the launch tick,
  // discharge, footprint and stage. Retain even the slowest launch.
  const history=1+Math.ceil((layers-1)*dy/(dt*Math.sqrt(minImpactSpeed2)));
  const ageSlots=3*history;
  const state=real(scalars+a.length+2*n+ageSlots+3+surface+waves.length);
  const flux=state.subarray(scalars,scalars+a.length);
  const air=state.subarray(scalars+a.length,scalars+a.length+n);
  const fine=state.subarray(scalars+a.length+n,scalars+a.length+2*n);
  const offset=scalars+a.length+2*n;
  const prior=state.subarray(offset,offset+ageSlots);
  const delivered=state.subarray(offset+ageSlots,offset+ageSlots+3);
  const eta=state.subarray(state.length-waves.length-surface,state.length-waves.length);
  const rate=state.subarray(state.length-waves.length);
  const u=temp(n),w=temp(n),v=temp(n),du=temp(n),dw=temp(n),dv=temp(n);
  const da=real(n),df=real(n),pressure=temp(n),limiter=temp(n);
  const sourceU=real(n),sourceW=real(n),sourceV=real(n),sourceA=real(surface);
  const impact=temp(surface),release=real(layers),arrival=real(layers);
  const column=index(plane);
  for(let i=0;i<surface;i++)column[cell[i]]=i;
  const drive=temp(surface),err=temp(end),decay=new Float32Array(waves.length);
  // Atmospheric volume equivalents remain conserved while the actual
  // bubble volume contracts at depth. Two groups, representative of
  // millimetre and 0.25 mm radius bubbles, drift relative to the water.
  const slip=.23*area,microSlip=4474*.00025**1.357*area;
  const fineShare=.18;
  for(let i=0;i<n;i++)pressure[i]=1+1000*g*dy*(Math.floor(cell[i]/plane)+.5)/101325;
  function voidFraction(i){const r=air[i]+fine[i];return r/(pressure[i]+r);}
  const sigma=.78,cs2=.14**2*Math.cbrt(volume)**2;
  const diffuseX=side/dx,diffuseD=area/dy;
  // Distinguish the rapidly vented, surface-connected cavity and the
  // dispersed bubble population that travels with the current.
  // Limit connected air to descending cores under an actual inlet.
  function poolAir(i){
    const dispersed=voidFraction(i),p=cell[i],cover=flux[dm[column[p%plane]]]/area;
    if(cover<=0)return dispersed;
    const down=Math.max(0,(flux[dp[i]]+flux[dm[i]])*(.5/area));
    const depth=(Math.floor(p/plane)+.5)*dy;
    const attached=.18*Math.min(1,cover/Math.sqrt(g*dx))*sq(down)/(sq(down)+2*g*depth);
    return attached+(1-attached)*dispersed;
  }
  const retention=.76;
  for(let j=0;j<waves.length;j++){
    const outlet=clamp((Z(cell[a[waves[j]]])-top-nz*dx+5)/5,0,1);
    decay[j]=Math.exp(-dt*(.43+2.92*outlet*outlet));
  }

  function boundary(q,stage,time){
    if(!Number.isFinite(q)||q<0||q>225.001||!Number.isFinite(stage))
      throw new RangeError('Invalid pool stage or discharge');
    const beta=clamp(Math.pow(Math.max(0,(q-21)/204),.8)+.17*noise(time*1.21,1.92),0,1);
    const narrow=q*(1-beta),broad=q*beta;
    const d0=narrow-state[0],d1=broad-state[1];
    for(let f=1;f<end;f++)flux[f]+=low[f]*d0+high[f]*d1;
    for(let f=end;f<a.length;f++)flux[f]=low[f]*narrow+high[f]*broad;
    state[0]=narrow;state[1]=broad;state[6]=stage;
    sourceU.fill(0);sourceV.fill(0);sourceW.fill(0);sourceA.fill(0);drive.fill(0);impact.fill(0);
    const k=3*(state[2]%history);
    prior[k]=q;prior[k+1]=beta;prior[k+2]=stage;
    state[13]=state[14]=state[15]=0;
    for(let lag=0;lag<history&&lag<=state[2];lag++){
      const t=state[2]-lag,p=3*(t%history);
      const water=prior[p];
      if(!(water>0))continue;
      for(const jet of streams){
        const speed=Math.sqrt(Math.max(minImpactSpeed2,sq(jet.down)-2*g*prior[p+2]));
        const travel=dy/(speed*dt);
        if(lag>=1+(layers-1)*travel)continue;
        deliver(jet,water,prior[p+1],speed,travel,t*dt,lag);
      }
    }
    let fx=0,fy=0,fz=0;
    for(let i=0;i<n;i++){fx+=sourceU[i];fy-=sourceV[i];fz+=sourceW[i];}
    delivered[0]=fx;delivered[1]=fy;delivered[2]=fz;
  }

  function deliver(jet,q,beta,speed,travel,time,lag){
    const water=q*jet.share,narrow=q*(1-beta),broad=q*beta;
    const entrainment=airRatio(jet,water,speed),slope=jet.vz/speed;
    const width=(1+entrainment)*water/(2*jet.rx*speed);
    const path=dy*Math.sqrt(1+sq(slope)+sq(jet.vx/speed));
    let left=1;
    // Keep resolved momentum up top. For each deeper layer deposit the
    // loss of unresolved stress, or all remaining stress above a wall.
    // Split each arrival over the adjoining clock ticks without changing
    // its integral or mean time. Speeds are frozen at water entry.
    for(let k=0;k<layers;k++){
      const next=k+1===layers?0:1-resolvedFraction(effectiveWidth(width,path*(k+1))/dx);
      const take=Math.max(0,1-Math.abs(lag-k*travel));
      release[k]=take*(left-next);
      arrival[k]=take*left;
      left=next;
    }
    const seed=jet.id*7.147,burst=noise(seed+4.91,time*2.65);
    let total=0;
    for(const sample of jet.cells){
      const {i,lo,q:hi,phase}=sample;
      const local=noise(phase+seed,time*2.32);
      const x=noise(phase*.6+seed+6.2,time*1.86);
      const m=narrow*lo+broad*hi,vary=(1-localWeight)*burst+localWeight*local;
      const mx=m*(jet.vx+.15*speed*x),mz=m*(jet.vz+alongZ*speed*local);
      const my=m*speed*(1+verticalBurst*vary);
      for(let c=i,k=0;;k++){
        const lower=dp[c],deposit=lower?release[k]:arrival[k];
        sourceU[c]+=deposit*mx;sourceV[c]+=deposit*my;sourceW[c]+=deposit*mz;
        if(!lower)break;
        c=b[lower];
      }
      if(lag)continue;
      state[13]+=mx;state[14]-=my;state[15]+=mz;
      impact[i]+=my;
      drive[i]+=m*speed*verticalBurst*vary;
      // Concentrate part of a fixed gas supply where the resolved
      // normal perturbation is strongest. The rest follows the sheet.
      sample.energy=m*sq(alongZ*local-verticalBurst*slope*vary);
      total+=sample.energy;
    }
    if(lag)return;
    const local=total>0?burstShare:0;
    const base=entrainment*(1-local);
    const rate=local?entrainment*water*local/total:0;
    for(const c of jet.cells)
      sourceA[c.i]+=base*(narrow*c.lo+broad*c.q)+rate*c.energy;
  }

  function predict(){
    // Reconstruct cell momenta from opposing MAC face fluxes. The
    // incoming ballistic momentum replaces the top boundary donor.
    // Reserve enough CFL for gas drift even in a fully stagnant cell.
    let maxRate=0;
    for(let i=0;i<n;i++){
      const e=flux[xp[i]],l=flux[xm[i]],s=flux[zp[i]],t=flux[zm[i]],h=flux[dp[i]],k=flux[dm[i]];
      u[i]=(e+l)*(.5/side);w[i]=(s+t)*(.5/side);v[i]=(h+k)*(.5/area);
      const rate=Math.max(0,e)-Math.min(0,l)+Math.max(0,s)-Math.min(0,t)+Math.max(0,h)-Math.min(0,k);
      limiter[i]=rate+slip;
      du[i]=2*(sq(e-l)+sq(s-t)+sq(h-k))/sq(volume);
    }
    // Estimate the shear contribution to the strain-rate magnitude from
    // transverse velocity differences. Opposing derivatives are combined
    // before squaring, so rigid body rotation does not add viscosity.
    for(let i=0;i<n;i++){
      const l=xm[i]?a[xm[i]]:i,r=xp[i]?b[xp[i]]:i;
      const t=zm[i]?a[zm[i]]:i,s=zp[i]&&zp[i]<end?b[zp[i]]:i;
      const d=dp[i]?b[dp[i]]:i,h=dm[i]&&dm[i]<end?a[dm[i]]:i;
      const xz=(w[r]-w[l]+u[s]-u[t])/(2*dx);
      const xd=(v[r]-v[l])/(2*dx)+(u[d]-u[h])/(2*dy);
      const zd=(v[s]-v[t])/(2*dx)+(w[d]-w[h])/(2*dy);
      dw[i]=.004+cs2*Math.sqrt(du[i]+sq(xz)+sq(xd)+sq(zd));
    }
    for(let f=1;f<end;f++){
      const l=a[f],h=b[f];
      const d=.5*(dw[l]+dw[h])*(f<startD?diffuseX:diffuseD);
      err[f]=d;
      limiter[l]+=d/sigma;limiter[h]+=d/sigma;
    }
    for(let i=0;i<n;i++)maxRate=Math.max(maxRate,limiter[i]);
    const cfl=dt/volume*maxRate;
    const steps=Math.ceil(cfl/.895),seconds=dt/steps,scale=seconds/volume;
    // For a nonnegative scalar, the minmod correction is at most
    // limiter * donor. Reserve enough volume for all outgoing faces
    // and diffusion, including the fastest possible upward gas drift.
    for(let i=0;i<n;i++)limiter[i]=Math.min(.5,.98/(scale*limiter[i])-1);
    state[7]=cfl/steps;state[8]=steps;
    let vented=0,exported=0,injected=0,ventedFine=0,exportedFine=0;
    for(let s=0;s<steps;s++){
      du.fill(0);dw.fill(0);dv.fill(0);da.fill(0);df.fill(0);
      for(let f=1;f<end;f++){
        const l=a[f],h=b[f],q=flux[f];
        const hinder=f<startD?0:Math.sqrt(1-voidFraction(h));
        const gas=q-slip*hinder,micro=q-microSlip*hinder,D=err[f];
        const f0=f<mesh.startZ?xm[l]:f<startD?zm[l]:dm[l];
        const f1=f<mesh.startZ?xp[h]:f<startD?zp[h]:dp[h];
        const L=f0&&f0<end?a[f0]:-1,H=f1&&f1<end?b[f1]:-1;
        const prev=q>=0?L:H,next=q>=0?h:l;
        const uq=donor(q,u,l,h,prev,next,limiter)+D*(u[l]-u[h]);
        const wq=donor(q,w,l,h,prev,next,limiter)+D*(w[l]-w[h]);
        const vq=donor(q,v,l,h,prev,next,limiter)+D*(v[l]-v[h]);
        const aq=donor(gas,air,l,h,gas>=0?L:H,gas>=0?h:l,limiter)+D/sigma*(air[l]-air[h]);
        const fq=donor(micro,fine,l,h,micro>=0?L:H,micro>=0?h:l,limiter)+D/sigma*(fine[l]-fine[h]);
        du[l]-=uq;du[h]+=uq;
        dw[l]-=wq;dw[h]+=wq;
        dv[l]-=vq;dv[h]+=vq;
        da[l]-=aq;da[h]+=aq;
        df[l]-=fq;df[h]+=fq;
      }
      for(let f=end;f<startJet;f++){
        const i=a[f],q=flux[f];
        du[i]-=q*u[i];dw[i]-=q*w[i];dv[i]-=q*v[i];
        da[i]-=q*air[i];exported+=q*air[i];
        df[i]-=q*fine[i];exportedFine+=q*fine[i];
      }
      for(let i=0;i<surface;i++){
        const hinder=Math.sqrt(1-voidFraction(i));
        const big=slip*hinder*air[i],small=microSlip*hinder*fine[i];
        da[i]+=(1-fineShare)*sourceA[i]-big;
        df[i]+=fineShare*sourceA[i]-small;
        vented+=big;ventedFine+=small;injected+=sourceA[i];
      }
      for(let i=0;i<n;i++){
        // Bed shear acts on the tangential velocity only.
        const damp=1+seconds*drag[i];
        const tangent=dp[i]?damp:damp+seconds*bedDrag*Math.sqrt(sq(u[i])+sq(w[i]));
        u[i]=(u[i]+scale*(du[i]+sourceU[i]))/tangent;
        w[i]=(w[i]+scale*(dw[i]+sourceW[i]))/tangent;
        v[i]=(v[i]+scale*(dv[i]+sourceV[i])-seconds*g*voidFraction(i))/damp;
        air[i]+=scale*da[i];fine[i]+=scale*df[i];
      }
    }
    state[3]+=seconds*injected;state[4]+=seconds*(vented+ventedFine);state[5]+=seconds*(exported+exportedFine);
    state[10]+=seconds*ventedFine;state[11]+=seconds*exportedFine;
  }

  function project(){
    // Blend transported momentum with the cell-centred change.
    // Partial retention damps unresolved face-to-face oscillation.
    for(let i=0;i<n;i++){
      du[i]=(.5*side)*u[i]-.25*retention*(flux[xp[i]]+flux[xm[i]]);
      dw[i]=(.5*side)*w[i]-.25*retention*(flux[zp[i]]+flux[zm[i]]);
      dv[i]=(.5*area)*v[i]-.25*retention*(flux[dp[i]]+flux[dm[i]]);
    }
    for(let f=1;f<end;f++){
      const d=f<mesh.startZ?du:f<startD?dw:dv;
      err[f]=d[a[f]]+d[b[f]]-(1-retention)*flux[f];
    }
    const wx=dx/side,wy=dy/area,omega=1.625;
    const h=.25*omega,x=.5*omega*wx/(wx+wy),y=.5*omega*wy/(wx+wy);
    for(let i=0;i<9;i++){
      relax(horizontal,flux,err,h,h);
      relax(vertical,flux,err,x,y);
      around(rings,flux,err,omega);
    }
  }

  function wave(){
    // Short, nearly deep-water gravity waves forced by impact pressure
    // and the vertical return current. Each edge transports an equal
    // and opposite signed volume. A sponge damps the outlet faces.
    const k=.68;
    for(let i=0;i<surface;i++){
      const head=impact[i]/(area*g),up=-flux[dp[i]]/area;
      const unsteady=drive[i]/(area*g);
      drive[i]=.017*head+.083*unsteady-.028*up;
    }
    for(let j=0;j<waves.length;j++){
      const f=waves[j],l=a[f],h=b[f];
      const d=Math.min(k,dy*bins[cell[l]],dy*bins[cell[h]]);
      rate[j]=decay[j]*rate[j]+dt*g*d/dx*(eta[l]-eta[h]+drive[l]-drive[h]);
    }
    for(let j=0;j<waves.length;j++){
      const f=waves[j],q=rate[j]*dt/dx;
      eta[a[f]]-=q;eta[b[f]]+=q;
    }
  }

  // Advance one fixed tick. Q comes from the lip, with the surge
  // included once. Stage in metres reduces the ballistic drop.
  function step(discharge=state[0]+state[1],stage=0){
    boundary(discharge,stage,state[2]*dt);
    predict();project();wave();
    state[2]++;state[9]+=dt*discharge;
    let released=0;
    for(let f=end;f<startJet;f++)released+=flux[f];
    state[12]+=dt*released;
  }

  // RGBA volume in (x,z,depth) order, followed by one RGBA surface
  // slice. Caller-owned targets may be views into a transfer packet.
  function pack(data=new Float32Array(size)){
    if(!(data instanceof Float32Array)||data.length!==size)throw new RangeError('Wrong plunge texture');
    data.fill(0);
    for(let i=0;i<n;i++){
      const k=4*cell[i];
      data[k]=(flux[xp[i]]+flux[xm[i]])*(.5/side);
      data[k+1]=-(flux[dp[i]]+flux[dm[i]])*(.5/area);
      data[k+2]=(flux[zp[i]]+flux[zm[i]])*(.5/side);
      data[k+3]=poolAir(i);
      if(i<surface){
        const t=k+4*plane*layers;
        data[t]=data[k];data[t+1]=data[k+2];
        data[t+2]=eta[i];data[t+3]=-flux[dp[i]]/area;
      }
    }
    // Rate stores perturbation discharge per unit transverse width.
    // Add orbital surface motion only to the surface layer.
    for(let j=0;j<waves.length;j++){
      const f=waves[j],l=a[f],h=b[f];
      const depth=Math.min(.68,dy*bins[cell[l]],dy*bins[cell[h]]);
      const velocity=.5*rate[j]/depth,t=4*plane*layers+(f<mesh.startZ?0:1);
      data[t+4*cell[l]]+=velocity;
      data[t+4*cell[h]]+=velocity;
    }
    return data;
  }

  function budget(){
    let maxDivergence=0,maxSpeed=0,waterIn=0,waterOut=0,minAir=Infinity,maxAir=0,gas=0;
    let fineGas=0,minGas=Infinity,peakDispersed=0,minVertical=0,maxVertical=0,reverse=0,waveVolume=0,peakElevation=0,maxSectionError=0;
    const injected=real(nz),sections=real(nz);
    for(let i=0;i<n;i++){
      const e=flux[xp[i]],l=flux[xm[i]],s=flux[zp[i]],t=flux[zm[i]],h=flux[dp[i]],k=flux[dm[i]];
      const d=e-l+s-t+h-k;
      maxDivergence=Math.max(maxDivergence,Math.abs(d));
      const up=-(h+k)*(.5/area);
      minVertical=Math.min(minVertical,up);maxVertical=Math.max(maxVertical,up);
      const speed=Math.sqrt(sq((e+l)*.5/side)+sq((s+t)*.5/side)+sq(up));
      maxSpeed=Math.max(maxSpeed,speed);
      const alpha=poolAir(i);
      peakDispersed=Math.max(peakDispersed,voidFraction(i));
      minAir=Math.min(minAir,alpha);maxAir=Math.max(maxAir,alpha);
      gas+=(air[i]+fine[i])*volume;fineGas+=fine[i]*volume;
      minGas=Math.min(minGas,air[i],fine[i]);
      const row=Math.floor(cell[i]%plane/nx);
      sections[row]+=s;reverse+=Math.max(0,-s);
      if(i<surface){
        injected[row]+=k;waterIn+=k;
        waveVolume+=area*eta[i];peakElevation=Math.max(peakElevation,Math.abs(eta[i]));
      }
      if(row===nz-1)waterOut+=s;
    }
    let total=0;
    for(let j=0;j<nz;j++){
      total+=injected[j];
      maxSectionError=Math.max(maxSectionError,Math.abs(sections[j]-total));
    }
    const jets=streams.map(({id,share,vx,vz,down,cells})=>{
      let q=0,peak=0;
      for(const c of cells){
        const flow=state[0]*c.lo+state[1]*c.q;
        q+=flow;peak=Math.max(peak,flow);
      }
      const speed=Math.sqrt(Math.max(minImpactSpeed2,sq(down)-2*g*state[6]));
      return {id,share,q,vx,vz,vy:-speed,gasPerWater:airRatio({vx,vz},q,speed),
        peak:peak/area,footprint:q>0?area*q/peak:0};
    });
    return {n,surface,faces:end-1,rings:rings.length,loops:(horizontal.length+vertical.length)/4,tick:state[2],
      waterIn,waterOut,throughput:state[9],released:state[12],waterError:state[9]-state[12],
      jets,momentum:[state[13],state[14],state[15]],delivered:Array.from(delivered),maxDivergence,maxSectionError,
      minAir,maxAir,minGas,gas,peakDispersed,injected:state[3],vented:state[4],exported:state[5],
      fineGas,fineInjected:state[3]*fineShare,fineVented:state[10],fineExported:state[11],
      gasError:gas+state[4]+state[5]-state[3],minVertical,maxVertical,maxSpeed,
      reverse:reverse/nz,peakElevation,waveVolume,cfl:state[7],steps:state[8]};
  }

  function save(target=real(state.length)){
    if(!(target instanceof Float64Array)||target.length!==state.length)throw new RangeError('Wrong plunge state');
    target.set(state);
    return target;
  }

  function restore(saved){
    if(!(saved instanceof Float64Array)||saved.length!==state.length)throw new RangeError('Wrong plunge state');
    state.set(saved);
  }

  function checkpoint(){const saved=save();return ()=>restore(saved);}

  function reset(q=flow,count=warmup){
    if(!Number.isSafeInteger(count)||count<0)throw new RangeError('Invalid plunge warmup');
    // Preserve every Float64 bit, including the air and volume ledgers.
    // The retained pre-roll is valid only at the recorded discharge.
    const warm=q===60&&seed&&count>=seed.ticks?unpack(seed,state.length):null;
    if(warm&&warm[2]===seed.ticks)state.set(warm);
    else{state.fill(0);boundary(q,0,0);}
    for(let i=state[2];i<count;i++)step(q);
  }

  reset();
  return {step,pack,state,save,restore,checkpoint,reset,budget};
}

// Match linear filtering and clamp-to-edge addressing of a WebGL2
// RGBA Data3DTexture. Callers supply positive metres below the surface.
export function samplePlunge(data,x,z,depth=0,out={}){
  const a=clamp((x-left)/dx-.5,0,nx-1),b=clamp((z-top)/dx-.5,0,nz-1);
  const d=clamp(depth/dy-.5,0,layers-1);
  const i=Math.min(a|0,nx-2),j=Math.min(b|0,nz-2),k=Math.min(d|0,layers-2);
  const u=a-i,v=b-j,w=d-k;
  const A=(1-u)*(1-v),B=u*(1-v),C=(1-u)*v,D=u*v;
  const base=4*(j*nx+i),l=base+4*k*plane,h=l+4*plane,s=base+4*plane*layers;
  const read=p=>A*data[p]+B*data[p+4]+C*data[p+4*nx]+D*data[p+4*nx+4];
  const trilinear=c=>(1-w)*read(l+c)+w*read(h+c);
  out.vx=trilinear(0);out.vy=trilinear(1);out.vz=trilinear(2);out.air=trilinear(3);
  out.surfaceX=read(s);out.surfaceZ=read(s+1);out.height=read(s+2);out.up=read(s+3);
  return out;
}
