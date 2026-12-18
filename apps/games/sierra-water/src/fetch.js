import {center, width, smooth} from './world.js';
import {waveBands} from './spectrum.js';

// Both directions need a full fan at the last visible row. One extra
// row covers origins between survey rows, even on a ray parallel to z.
const lo=135,hi=330,recovery=39,rows=recovery+1;
const bankX=new Float32Array(hi+rows+1),half=new Float32Array(bankX.length);
for(let z=lo-rows;z<=hi+rows;z++){bankX[z]=center(z);half[z]=width(z)}

// For each ray, project the next forty bank intervals back to the starting
// row. Their intersection has full fetch, so only test crossings in the lee.
function unobstructed(slope,step){
  const span=new Float64Array(2*(hi+1));
  for(let start=lo;start<=hi;start++){
    let left=-Infinity,right=Infinity;
    for(let n=1;n<=rows;n++){
      const dz=n*step,row=start+dz,mid=bankX[row]-slope*dz;
      left=Math.max(left,mid-half[row]);
      right=Math.min(right,mid+half[row]);
    }
    span[2*start]=left;
    span[2*start+1]=right;
  }
  return span;
}

// Measure fetch over a narrow fan of upwind directions, weighted towards
// the short spectrum's heading. Only computed when building the lake mesh.
const rays=[-.57,-.32,-.15,0,.15,.32,.57].map(offset=>{
  const angle=waveBands[1].heading+offset,slope=Math.tan(angle);
  return {slope,length:1/Math.cos(angle),weight:Math.exp(-6*offset*offset),
    down:unobstructed(slope,-1),up:unobstructed(slope,1)};
});
const weights=rays.reduce((s,r)=>s+r.weight,0);

// Long waves travel into the lee even after capillary ripples dissipate.
// Short waves recover over tens of metres with an empirical transfer.
function upwind(x,z,edge,step){
  const start=step<0?Math.ceil(z):Math.floor(z),end=start+step*(rows+1);
  let sum=0;
  for(let i=0;i<rays.length;i++){
    const r=rays[i],span=step<0?r.down:r.up;
    const origin=x+r.slope*(start-z);
    if(origin>=span[2*start]&&origin<=span[2*start+1]){
      sum+=r.weight;continue;
    }
    let d=0;
    // Interpolate the first bank crossing to avoid bands at the discrete
    // one-metre survey rows.
    let prev=edge;
    for(let row=start+step;row!==end;row+=step){
      const dz=row-z,q=step*dz;
      const inside=half[row]-Math.abs(x+r.slope*dz-bankX[row]);
      if(inside<0){
        d+=(q-d)*prev/(prev-inside);
        break;
      }
      prev=inside;
      d=q;
    }
    sum+=r.weight*smooth(.45,recovery,d*r.length);
  }
  return sum/weights;
}

export function windExposure(x,z,back=0){
  if(!(z>lo&&z<hi))return 1;
  const first=Math.ceil(z),f=first-z;
  const edge=half[first]*(1-f)+half[first-1]*f-Math.abs(x-(bankX[first]*(1-f)+bankX[first-1]*f));
  if(edge<=0)return 0;
  if(back<=0)return upwind(x,z,edge,-1);
  if(back>=1)return upwind(x,z,edge,1);
  return (1-back)*upwind(x,z,edge,-1)+back*upwind(x,z,edge,1);
}
