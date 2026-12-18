// Couple the depth-resolved pool to the 8 Hz hydraulic state. Neither the
// auxiliary water volume nor its air tracer belongs in the flood ledger.
import {createPlunge,poolGrid,samplePlunge} from './plunge.js';
import {fallImpacts} from './landings.js';
import {ZMIN,TOE,center,width,smooth,clamp} from './world.js';

const {top,left,dx,nx,nz,layers,size}=poolGrid;
export const poolEnd=top+nz*dx;
const row=Math.round(TOE-ZMIN),tail=Math.floor(poolEnd-ZMIN);
const lip=row-4;

// Match the lower toe to the impact current, then rejoin the depth-averaged
// stream through the final five metres. Fade before hitting the tile edge.
export function poolWeight(x,z){
  return smooth(top,top+1.35,z)*(1-smooth(poolEnd-5,poolEnd,z))*
         smooth(0,1.2,Math.min(x-left,left+dx*nx-x));
}

export function createPoolReach(grid,startup=null){
  const pool=createPlunge(fallImpacts,{warmup:0,startup});
  const data=new Float32Array(size),previous=new Float32Array(size);
  const {wave,vx,vz,turbulence,depth}=grid;
  const w=grid.nx;
  // Precompute bilinear weights and the taper once. Only wet depths and the
  // projected fields can change when erosion or a flood reaches the pool.
  const sites=[];
  for(let j=row;j<tail;j++){
    const z=ZMIN+j+.5;
    for(let i=0;i<w;i++){
      const x=center(z)+width(z)*((2*i+1)/w-1);
      const blend=poolWeight(x,z);
      if(!blend)continue;
      // Match samplePlunge at depth 0. Only air and the surface slice contribute.
      const a=clamp((x-left)/dx-.5,0,nx-1),b=clamp((z-top)/dx-.5,0,nz-1);
      const c=Math.min(a|0,nx-2),r=Math.min(b|0,nz-2);
      const u=a-c,v=b-r;
      sites.push({blend,k:j*w+i,base:4*(r*nx+c),
        A:(1-u)*(1-v),B:u*(1-v),C:(1-u)*v,D:u*v});
    }
  }
  function read(site,p){
    return site.A*data[p]+site.B*data[p+4]+site.C*data[p+4*nx]+site.D*data[p+4*nx+4];
  }
  function update(flow,water,dt,baseWave,impact){
    if(dt){
      pool.step(flow*60+water.excess[lip],water.rise[row]);
      pool.pack(data);
    }
    for(let n=0;n<sites.length;n++){
      const site=sites[n],{base,blend,k}=site;
      const a=blend*smooth(.1,.43,depth[k]);
      if(!a)continue;
      const offset=base+4*nx*nz*layers;
      const surfaceX=read(site,offset),surfaceZ=read(site,offset+1);
      const height=read(site,offset+2),up=read(site,offset+3),air=read(site,base+3);
      // Shallow obstacles still use the section model. In the open pool
      // use the signed top-layer current, including upstream returns.
      const speed=Math.hypot(surfaceX,surfaceZ);
      const limit=1/Math.sqrt(1+speed*speed/156.25);
      vx[k]+=a*(limit*surfaceX-vx[k]);
      vz[k]+=a*(limit*surfaceZ-vz[k]);
      const heave=.94*clamp(height,-.29,.27);
      baseWave[k]+=a*(heave-.65*baseWave[k]);
      wave[k]=baseWave[k]+impact[k];
      const boil=clamp(6.2*air+.33*Math.abs(up),0,1);
      turbulence[k]=Math.max(turbulence[k],a*boil);
    }
  }
  function reset(){
    pool.reset(60,24);
    pool.pack(data);previous.set(data);
  }
  function restore(state,refresh=true){
    pool.restore(state);
    if(refresh)pool.pack(data);
  }
  function remember(){previous.set(data);}
  return {update,reset,remember,restore,save:pool.save,state:pool.state,
    data,previous,budget:pool.budget,sample:(x,z,h,out)=>samplePlunge(data,x,z,h,out)};
}
