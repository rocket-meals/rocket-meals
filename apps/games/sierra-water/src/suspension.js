// Local, real-time counterpart to the much slower bed clock. Each cloud
// carries bulk volumes in m³, with a horizontal Gaussian footprint and
// a vertically mixed layer extending from the bed to twice its centroid.
import {ZMIN,ZMAX,center,width,clamp,smooth} from './world.js';

const names=['silt','sand','gravel'];
const pickup=[1.05,.85,.07]; // coarse grains resist a short impulse
const limit=192,jetTime=.25;
const volume=p=>p.silt+p.sand+p.gravel;
const inside=(x,z)=>z>=ZMIN&&z<ZMAX&&Math.abs(x-center(z))<width(z);

function remember(p){
  p.prevX=p.x;p.prevZ=p.z;p.prevDepth=p.depth;
  p.prevHeight=p.height;p.prevVertical=p.vertical;p.prevRadius=p.radius;
  p.prevSilt=p.silt;p.prevSand=p.sand;p.prevGravel=p.gravel;
}
function parcel(x,z,depth,layer,radius,axisX,axisZ){
  const p={x,z,depth,height:.5*layer,vertical:layer/Math.sqrt(12),radius,
    silt:0,sand:0,gravel:0,axisX,axisZ};
  remember(p);
  return p;
}

export function createSuspension(sim,domain){
  const {dx,thickness,ceiling,store,cover,refreshBed}=domain;
  const {grid,grains}=sim,{nx,nz}=grid,dz=(ZMAX-ZMIN)/nz;
  const parcels=[],retiring=[],pending=[];
  const view={parcels,retiring,at,alpha:1,revision:0};
  const probe={},mid={},loss=new Float64Array(3),paid=new Float64Array(3);
  const change=new Float64Array(3);
  const cells=new Uint32Array(36);
  let weights=null,count=0;
  // A stable visual sampling phase per accepted pickup or merge. Keep
  // repeated jets distinct even when they share an axis and a location.
  let serial=0;

  function cancel(){pending.length=0;}
  function reset(){
    cancel();
    serial=0;
    parcels.length=retiring.length=0;
    view.alpha=1;view.revision++;
  }
  // All entries hold scalar values, including the previous footprint and
  // remaining jet momentum. Keep the public arrays and the saved copy
  // independent so advancing after one restore cannot spoil the next.
  function checkpoint(){
    const alpha=view.alpha,stamp=serial;
    const lists=[parcels,retiring,pending];
    const saved=lists.map(list=>list.map(item=>({...item})));
    return ()=>{
      for(let i=0;i<lists.length;i++){
        lists[i].length=0;
        for(const item of saved[i])lists[i].push({...item});
      }
      serial=stamp;
      view.alpha=alpha;
      view.revision++;
    };
  }
  // A queued impulse has no mass until the next hydraulic commit. This
  // leaves the bed forecast in flight valid, even for mid-frame clicks.
  function queue(x,z,energy=1,axisX=0,axisZ=0,atBed=false){
    if(pending.length>=32||!(energy>0)||!Number.isFinite(energy)||
      !Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(axisX)||
      !Number.isFinite(axisZ)||!inside(x,z)||sim.sample(x,z,probe).depth<.04)return false;
    const speed=Math.hypot(axisX,axisZ);
    if(speed>10){axisX*=10/speed;axisZ*=10/speed;}
    pending.push({x,z,energy:Math.min(4,energy),axisX,axisZ,atBed});
    return true;
  }

  // Map a point back to the four cell centres used in sim.sample. A
  // 3-by-3 Gaussian quadrature for settling also resolves wide plumes.
  // Combine repeated cells before applying finite inventory/space limits.
  function add(k,w){
    if(w<=0||cover[k]>=1||grid.depth[k]<.02)return;
    if(!weights[k])cells[count++]=k;
    weights[k]+=w*(1-cover[k]);
  }
  function scatterRow(x,z,r,weight){
    if(z<ZMIN||z>=ZMAX)return;
    const offset=x-center(z),half=width(z),scale=.5*nx/half;
    const b=clamp((z-ZMIN)/dz-.5,0,nz-1);
    const j=Math.min(nz-2,b|0),v=b-j,span=r>0?1:0;
    for(let q=-span;q<=span;q++){
      const local=offset+q*r;
      if(Math.abs(local)>=half)continue;
      const a=clamp(.5*(nx-1)+local*scale,0,nx-1);
      const i=Math.min(nx-2,a|0),k=j*nx+i,u=a-i;
      const w=weight*(q===0&&span?4:1);
      add(k,w*(1-u)*(1-v));add(k+1,w*u*(1-v));
      add(k+nx,w*(1-u)*v);add(k+nx+1,w*u*v);
    }
  }
  function lift({x,z,energy,axisX,axisZ,atBed}){
    const h=sim.sample(x,z,probe).depth;
    if(h<.04||(parcels.length===limit&&!merge()))return;
    const e=Math.sqrt(energy);
    const p=parcel(x,z,h,Math.min(.88*h,.17+.28*e),.105+.061*e,axisX,axisZ);
    // Tuned impact scale: about 0.1 litre on a sandy 1 m shelf. A deep
    // water column attenuates the jet before it reaches the substrate.
    const path=atBed?1:h;
    const dose=.000131*energy*smooth(.04,.28,h)*1.5/(1+.5*path*path*path);
    weights??=new Float64Array(nx*nz);
    scatterRow(x,z,0,1);
    const layers=domain.layers,source=layers?.active??store;
    for(let i=0;i<count;i++){
      const k=cells[i],row=(k/nx)|0,area=dx[row]*dz;
      const part=weights[k]*dose;
      weights[k]=0;
      for(let g=0;g<3;g++){
        const key=names[g];
        const v=Math.min(area*source[g][k],part*pickup[g]*grid[key][k]);
        if(layers)change[g]=-Math.min(source[g][k],v/area);
        else store[g][k]=Math.max(0,store[g][k]-v/area);
        grains[g].eroded+=v;
        p[key]+=v;
      }
      layers?.exchange(k,change[0],change[1],change[2]);
      refreshBed(k,sim.flood.rise[row]);
    }
    count=0;
    if(volume(p)>0){p.stencil=++serial;parcels.push(p);}
  }
  function settle(p,exposure){
    let total=0;
    for(let g=0;g<3;g++){
      const v=p[names[g]];
      // Absorb the sub-microlitre tail into the bed, never discard it.
      loss[g]=v<1e-10?v:-v*Math.expm1(-grains[g].settling*exposure);
      total+=loss[g];
      paid[g]=0;
    }
    // Scatter along the track at its midpoint. Uniform travel adds
    // |displacement|²/12 to the trace of the spatial covariance.
    const x=.5*(p.x+p.prevX),z=.5*(p.z+p.prevZ);
    const motion=(p.x-p.prevX)**2+(p.z-p.prevZ)**2;
    const r=Math.sqrt(1.5*(p.radius**2+p.prevRadius**2)+motion/8);
    for(let j=-1;j<=1;j++)scatterRow(x,z+j*r,r,j?1:4);
    let sum=0;
    for(let i=0;i<count;i++)sum+=weights[cells[i]];
    for(let i=0;i<count;i++){
      const k=cells[i],row=(k/nx)|0,area=dx[row]*dz;
      const full=ceiling[k]+thickness[k],bed=store[0][k]+store[1][k]+store[2][k];
      const share=Math.min(weights[k]/sum,Math.max(0,full-bed)*area/total);
      weights[k]=0;
      if(share<=0)continue;
      for(let g=0;g<3;g++){
        const v=share*loss[g];
        if(domain.layers)change[g]=v/area;
        else store[g][k]+=v/area;
        paid[g]+=v;
      }
      domain.layers?.exchange(k,change[0],change[1],change[2]);
      refreshBed(k,sim.flood.rise[row]);
    }
    count=0;
    // Capacity rejected by a full or obstructed cell stays in the water.
    for(let g=0;g<3;g++){
      const key=names[g],v=paid[g]>=loss[g]*(1-1e-14)?loss[g]:paid[g];
      grains[g].deposited+=v;
      p[key]-=v;
    }
  }
  function retire(p){
    p.silt=p.sand=p.gravel=0;
    if(p.prevSilt+p.prevSand+p.prevGravel>0)retiring.push(p);
  }

  // Coalesce spatially similar, dilute neighbours. Preserve volume,
  // horizontal first moment and the trace of the covariance matrix.
  // The two old footprints fade into the combined one for one tick.
  function merge(){
    let best=Infinity,left=-1,right=-1,x,z,depth;
    for(let i=0;i<parcels.length-1;i++){
      const a=parcels[i],m=volume(a),r=a.radius*a.radius;
      for(let j=i+1;j<parcels.length;j++){
        const b=parcels[j],n=volume(b);
        const error=(a.x-b.x)**2+(a.z-b.z)**2+2*(a.radius-b.radius)**2;
        // Limit the advantage of a diffuse or nearly empty cloud. Even
        // very small remnants should merge locally along the valley.
        const scale=.04+Math.min(1,r+b.radius*b.radius);
        const score=error/scale*(5e-6+Math.min(.0001,m*n/(m+n)));
        if(score>=best)continue;
        // Two wet centres may straddle a boulder or a bend in the bank.
        // Only take a pair whose first moment is also in the water.
        const fx=(a.x*m+b.x*n)/(m+n),fz=(a.z*m+b.z*n)/(m+n);
        if(!inside(fx,fz)||sim.sample(fx,fz,probe).depth<.025)continue;
        best=score;left=i;right=j;x=fx;z=fz;depth=probe.depth;
      }
    }
    if(left<0)return false;
    const a=parcels[left],b=parcels[right],f=volume(a)/(volume(a)+volume(b)),g=1-f;
    const layer=Math.min(depth,2*(f*a.height+g*b.height));
    const r2=f*a.radius*a.radius+g*b.radius*b.radius+.5*f*g*((a.x-b.x)**2+(a.z-b.z)**2);
    const p=parcel(x,z,depth,layer,Math.sqrt(r2),f*a.axisX+g*b.axisX,f*a.axisZ+g*b.axisZ);
    for(const key of names)p[key]=a[key]+b[key];
    p.stencil=++serial;
    p.joined=true;
    retire(a);retire(b);
    parcels[left]=p;
    parcels[right]=parcels.at(-1);
    parcels.pop();
    return true;
  }

  function advance(p,dt){
    remember(p);
    sim.sample(p.x,p.z,probe);
    // Midpoint trajectories with exact displacement for the decaying jet.
    // Resolve bends and rock wakes in steps of roughly half a metre.
    const speed=Math.hypot(probe.vx,probe.vz)+Math.hypot(p.axisX,p.axisZ);
    const steps=Math.max(1,Math.ceil(speed*dt/.5)),step=dt/steps;
    const half=Math.exp(-.5*step/jetTime),decay=half*half;
    const halfJet=jetTime*(1-half),jet=jetTime*(1-decay);
    let exposure=0;
    for(let i=0;i<steps;i++){
      const mx=p.x+probe.vx*.5*step+p.axisX*halfJet;
      const mz=p.z+probe.vz*.5*step+p.axisZ*halfJet;
      sim.sample(mx,mz,mid);
      const along=mid.vz*step+p.axisZ*jet;
      const z=clamp(p.z+along,ZMIN,ZMAX);
      const f=z===ZMAX?Math.min(1,(ZMAX-p.z)/along):1;
      const cx=center(z),w=width(z)-.015;
      const x=clamp(p.x+f*(mid.vx*step+p.axisX*jet),cx-w,cx+w);
      const wash=Math.hypot(p.axisX,p.axisZ)*jet/step;
      p.axisX*=decay;p.axisZ*=decay;
      // Slide along an obstruction if one component is still navigable.
      if(sim.sample(x,z,probe).depth>=.025){p.x=x;p.z=z;}
      else if(inside(p.x,z)&&sim.sample(p.x,z,probe).depth>=.025)p.z=z;
      else if(inside(x,p.z)&&sim.sample(x,p.z,probe).depth>=.025)p.x=x;
      else sim.sample(p.x,p.z,probe);
      p.depth=probe.depth;
      if(p.depth<.025){
        // A falling stage can strand a cloud. Offer the full load to
        // nearby exposed cells and retain anything they cannot hold.
        p.height=p.depth*.5;p.vertical=p.depth/Math.sqrt(12);
        exposure=Infinity;
        break;
      }
      const span=p.z===ZMAX?step*f:step;
      // Eddy diffusivities in m²/s. Scale mixing length with wet depth,
      // shorten it on shelves, and add a transient contribution from wash.
      const agitation=Math.min(mid.depth,2)*Math.hypot(mid.vx,mid.vz)*(.35+1.6*mid.turbulence);
      const kh=.002+.017*agitation+.009*wash;
      const kv=.0003+.0032*agitation+.004*wash;
      p.radius=Math.sqrt(p.radius*p.radius+2*span*kh);
      const start=Math.min(2*p.height,p.depth);
      // dV/dt = -w V/H. H² grows linearly under diffusion until the
      // layer reaches the surface. Integrate 1/H in each regime.
      const mixing=Math.min(span,(p.depth*p.depth-start*start)/(2*kv));
      const end=mixing<span?p.depth:Math.sqrt(start*start+2*mixing*kv);
      exposure+=2*mixing/(start+end)+(span-mixing)/p.depth;
      p.height=end*.5;
      p.vertical=end/Math.sqrt(12);
      if(p.z===ZMAX)break;
    }
    settle(p,exposure);
    if(p.z===ZMAX){
      for(let g=0;g<3;g++)grains[g].exported+=p[names[g]];
      retire(p);
    }else if(!volume(p))retire(p);
  }
  function step(dt){
    retiring.length=0;
    let n=0;
    for(const p of parcels){
      advance(p,dt);
      if(volume(p)>0)parcels[n++]=p;
    }
    parcels.length=n;
    for(const input of pending)lift(input);
    cancel();
    for(let g=0;g<3;g++){
      let held=0;
      for(const p of parcels)held+=p[names[g]];
      grains[g].suspended=held;
    }
    view.alpha=0;view.revision++;
  }
  // Probe only. Depth-averaged *additional* bulk volume per water volume,
  // evaluated at the latest hydraulic tick. Keep the hot sample path cheap.
  function at(x,z,out={}){
    out.silt=out.sand=out.gravel=out.total=0;
    if(!parcels.length||!inside(x,z))return out;
    const h=sim.sample(x,z,probe).depth;
    if(h<.02)return out;
    for(const p of parcels){
      const d2=(p.x-x)**2+(p.z-z)**2,r2=p.radius*p.radius;
      const q=Math.exp(-.5*d2/r2)/(2*Math.PI*r2*h);
      out.silt+=q*p.silt;out.sand+=q*p.sand;out.gravel+=q*p.gravel;
    }
    out.total=volume(out);
    return out;
  }
  return {view,step,queue,cancel,reset,checkpoint,get active(){return !!(pending.length||parcels.length||retiring.length);}};
}
