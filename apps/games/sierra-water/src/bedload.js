import {solidFraction as solid} from './entrainment.js';
import {createBendLoad} from './bend-load.js';
import {recordGravel} from './bed-tracks.js';
// A surface sand/gravel mode after Wilcock & Kenworthy (2002).
// Solids travel one mapped row, within the existing transport budget.
// See MODEL.md for the closure, throttling and limitations.
import {ZMIN,level} from './world.js';
import {reposeSlope} from './slump.js';

const Rg=1.65*9.81;

// Eq. 4. Resolve the rounded laboratory constants by matching value and
// slope at the join. phi0 = 1.18881, chi = .907988.
const A=70,ratio=7.5/(7.5+.25*4.5);
const phi0=(A*(1-ratio)**4.5/.002)**(1/7.5),chi=ratio*phi0**.25;
export function mobility(phi){
  if(phi<=0)return 0;
  if(phi<phi0){
    const p3=phi*phi*phi;
    return .002*p3*p3*phi*Math.sqrt(phi);
  }
  const a=1-chi/Math.sqrt(Math.sqrt(phi));
  return A*a*a*a*a*Math.sqrt(a);
}

// Eqs. 5–7, Table 3, surface branch. Pressure in Pa, lengths in m.
// Surface F is the share of sand among the two noncohesive fractions.
export function reference(F,Ds,Dg,out,gravity=Rg){
  const e=Math.exp(-14*F);
  out[1]=1000*gravity*(.065*Ds*(1-e)+.035*Dg*e);
  out[2]=1000*gravity*Dg*(.011+.024*e);
  return out;
}

export function createBedload({grid,dx,dz,bottom,cover,falls,thickness,ceiling,
  store,psi,settling,sizes,capacity,waterCapacity,grains,bends=false}){
  const {nx,nz,sand,gravel,depth,erosion}=grid;
  const stride=nx+1;
  const fall=Float64Array.from(dx,(_,j)=>{
    const z=ZMIN+(j+.5)*dz;
    return level(z)-level(z+dz);
  });
  const bend=bends?createBendLoad({grid,dx,dz,bottom,cover,falls,fall,psi,sizes,
    helical:bends!=='gravity'}):null;
  const ref=new Float64Array(3),contact=new Float64Array(3);
  const line=()=>new Float64Array(nx);
  const row=()=>({s:line(),g:line(),ds:line(),dg:line()});
  const rows=[row(),row()];
  // Compute the old settling weights once for both modes.
  function reserve(j,i,q,shear,t,exposure,seconds,layers){
    const k=j*nx+i,p=rows[j&1],area=dx[j]*dz,wet=1-cover[k];
    p.s[i]=p.g[i]=0;
    if(bend)bend.shear[i]=shear;
    contact[0]=-Math.expm1(-settling[0]*area/q)*wet;
    const a=contact[1]=-Math.expm1(-settling[1]*area/q)*wet;
    const b=contact[2]=-Math.expm1(-settling[2]*area/q)*wet;
    if(j===nz-1||falls[j]||falls[j+1]||cover[k]||depth[k]<=.06){
      waterCapacity[1]=capacity[1];waterCapacity[2]=capacity[2];
      return;
    }
    // Reserve a fraction for the near-bed route in both preview and play.
    waterCapacity[1]=capacity[1]*(1-a);waterCapacity[2]=capacity[2]*(1-b);
    // Below .02 Pa even the fastest class moves less than
    // 1e-13 m³ in the longest step and widest cell of this river.
    if(!seconds||shear<.02)return;
    const fs=sand[k],fg=gravel[k];
    if(fs+fg<=0)return;
    reference(fs/(fs+fg),sizes[1],sizes[2],ref);
    // The laboratory relation is a potential solid volume per unit width.
    // Bound it smoothly by the unused share of game entrainment capacity.
    const u2=shear*.001;
    const raw=dx[j]*seconds*u2*Math.sqrt(u2)/(Rg*solid);
    const budget=q*seconds*(1+.85*t)*exposure;
    const h=layers?.active??store;
    // Limit first to the original surface, then to what survives scour.
    p.s[i]=Math.min(.5*area*h[1][k],fs*limited(raw*mobility(shear/ref[1]),capacity[1]*budget*a*a));
    p.g[i]=Math.min(.5*area*h[2][k],fg*limited(raw*mobility(shear/ref[2]),capacity[2]*budget*b*b));
  }

  function limited(raw,cap){
    return raw>0?raw*cap/(raw+cap):0;
  }

  const sendS=line(),sendG=line();
  // A receiving row can intersect several donors' intervals in psi.
  // Limit them together by room. No stock is spent until the receiver
  // has accepted it. Delay burial until this receiver has also sent its
  // original mixture onward. Newly deposited bedload travels just once.
  function route(j,stage,layers,refresh,watch){
    const turned=bend?.faces(j);
    if(!j)return;
    const near=watch&&Math.abs(ZMIN+j-watch.z)<3.65;
    const src=rows[(j-1)&1],dst=rows[j&1];
    const h=layers?.active??store;
    const prev=(j-1)*nx,now=j*nx,up=(j-1)*stride,down=j*stride;
    const area=dx[j-1]*dz,receiving=dx[j]*dz;
    if(!falls[j]&&!falls[j-1]){
      let lo=nx,hi=0;
      for(let i=0;i<nx;i++){
        const k=prev+i;
        if(depth[k]<=.06)src.s[i]=src.g[i]=0;
        if(!src.s[i]&&!src.g[i])continue;
        src.s[i]=Math.min(src.s[i],.5*area*h[1][k]);
        src.g[i]=Math.min(src.g[i],.5*area*h[2][k]);
        lo=Math.min(lo,i);hi=i+1;
      }
      const S=turned?bend.sand:psi,G=turned?bend.gravel:psi,offset=turned?0:down;
      let first=lo;
      const leftBound=psi[up+lo],rightBound=psi[up+hi];
      for(let i=0;i<nx;i++){
        const face=offset+i;
        const left=Math.min(S[face],G[face]),right=Math.max(S[face+1],G[face+1]);
        if(left>=rightBound)break;
        if(right<=leftBound)continue;
        const k=now+i;
        if(cover[k]||depth[k]<=.06)continue;
        const room=(thickness[k]+ceiling[k]-store[0][k]-store[1][k]-store[2][k])*receiving;
        if(room<=0)continue;
        while(psi[up+first+1]<=left)first++;
        let a=0,b=0,end=first;
        do{
          const r=prev+end;
          const lo=psi[up+end],hi=psi[up+end+1];
          const overlapS=Math.max(0,Math.min(hi,S[face+1])-Math.max(lo,S[face]))/(hi-lo);
          const overlapG=turned?Math.max(0,Math.min(hi,G[face+1])-Math.max(lo,G[face]))/(hi-lo):overlapS;
          const drop=fall[j-1]+(bottom[k]-bottom[r])+(erosion[r]-erosion[k]);
          const climb=Math.min(1,Math.max(0,1+drop/(dz*reposeSlope)));
          a+=sendS[end]=src.s[end]*(climb*overlapS);
          b+=sendG[end]=src.g[end]*(climb*overlapG);
          end++;
        }while(psi[up+end]<right);
        if(!(a+b>0))continue;
        const accepted=Math.min(1,room/(a+b));
        for(let r=first;r<end;r++){
          const s=sendS[r]*accepted,g=sendG[r]*accepted;
          if(near)recordGravel(watch,grid,psi,j,r,i,g,turned?G:null);
          src.ds[r]-=s;src.dg[r]-=g;
          dst.ds[i]+=s;dst.dg[i]+=g;
        }
        grains[1].rolled+=a*accepted;grains[2].rolled+=b*accepted;
      }
    }
    apply(src,prev,area,stage[j-1],layers,refresh);
    if(j===nz-1)apply(dst,now,receiving,stage[j],layers,refresh);
  }
  function apply(p,start,area,stage,layers,refresh){
    for(let i=0;i<nx;i++){
      if(!p.ds[i]&&!p.dg[i])continue;
      const k=start+i,a=p.ds[i]/area,b=p.dg[i]/area;
      p.ds[i]=p.dg[i]=0;
      if(layers)layers.exchange(k,0,a,b);
      else {store[1][k]+=a;store[2][k]+=b;}
      refresh(k,stage);
    }
  }
  return {reserve,route,contact,bends};
}
