// Quasi-static flexure of paired grass fans. The packed surface, the
// gauge and the blades share one interpolated front and signed current.
import {DynamicDrawUsage} from 'three';
import {level} from './world.js';
import {bankProbes} from './flood-front.js';

// Uniform drag q on the first a metres of a cantilever of length L gives
// a small-deflection tip displacement q*a^3*(4L-a)/(24 EI). Fold density,
// blade width and compliance into one coefficient. The signed velocity
// must be interpolated before evaluating drag, especially at reversal.
export function bladeLean(h,current,length,compliance){
  if(h<=0||length<=0)return 0;
  const a=Math.min(h,length);
  const x=compliance*current*Math.abs(current)*a*a*a*(4-a/length);
  // Limit the lean smoothly to sin(theta) = 0.42, about 25 degrees.
  return x/Math.sqrt(1+5.67*x*x);
}

export function createReeds(geometry,first,plants){
  const position=geometry.attributes.position,base=first*3;
  position.setUsage(DynamicDrawUsage);
  geometry.userData.bankGrass=first;
  const sample=bankProbes(plants,true),n=plants.length;
  const roots=new Float32Array(n*3),prior=new Float32Array(n*4),tips=new Float32Array(n*12);
  const arr=position.array;
  let maxH=0;
  for(let i=0;i<n;i++){
    const {y,z,h,tile}=plants[i],k=i*3;
    roots[k]=y-level(z);
    roots[k+1]=.84*h;
    // Art controls for clumps, without species-specific measurements.
    roots[k+2]=tile===13?26:tile===12?53:tile===14?46:72;
    maxH=Math.max(maxH,h);
    for(let j=2*i;j<2*i+2;j++){
      const p=base+12*j+6,b=6*j;
      for(let a=0;a<6;a++)tips[b+a]=arr[p+a];
    }
  }
  // Include both the maximum bend and the original wind in the bound.
  geometry.boundingSphere.radius+=.56*maxH;
  let bent=false;
  return function update(sim){
    const flooding=sim?.surging&&sim.flood?.banks?.stored>1e-6;
    if(!flooding&&!bent)return;
    const field=flooding?sample(sim):null;
    let lo=Infinity,hi=0;
    bent=false;
    for(let i=0;i<n;i++){
      const k=i*3,j=2*i;
      const depth=field?field[k]-roots[k]:0;
      const u=field?field[k+1]:0,v=field?field[k+2]:0;
      const flow=Math.sqrt(u*u+v*v);
      if((depth<.001||!flow)&&!prior[2*j]&&!prior[2*j+1]&&!prior[2*j+2]&&!prior[2*j+3])continue;
      for(let fan=j;fan<j+2;fan++){
        const L=roots[k+1]*(fan===j?1:.81);
        const lean=depth>.001?bladeLean(depth,flow,L,roots[k+2]):0;
        // Round to a fixed angular grid, independently of frame history.
        const d=flow>0?lean/flow:0;
        const sx=Math.round(8192*d*u)/8192,sz=Math.round(8192*d*v)/8192;
        if(sx||sz)bent=true;
        if(prior[2*fan]===sx&&prior[2*fan+1]===sz)continue;
        prior[2*fan]=sx;prior[2*fan+1]=sz;
        // Translate both top corners by the same vector. Preserve the
        // stem length during a combined downstream and lateral bend.
        const dx=L*sx,dz=L*sz,dy=L*(Math.sqrt(1-sx*sx-sz*sz)-1);
        const p=base+12*fan+6,b=6*fan;
        arr[p]=tips[b]+dx;arr[p+1]=tips[b+1]+dy;arr[p+2]=tips[b+2]+dz;
        arr[p+3]=tips[b+3]+dx;arr[p+4]=tips[b+4]+dy;arr[p+5]=tips[b+5]+dz;
        lo=Math.min(lo,p);hi=p+6;
      }
    }
    if(hi===0)return;
    // Preserve pending edits on a patch hidden from both camera and mirror.
    const pending=position.updateRanges[0];
    if(pending){
      lo=Math.min(lo,pending.start);hi=Math.max(hi,pending.start+pending.count);
      pending.start=lo;pending.count=hi-lo;
    }else position.addUpdateRange(lo,hi-lo);
    position.needsUpdate=true;
  };
}
