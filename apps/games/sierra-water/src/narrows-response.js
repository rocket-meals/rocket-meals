// Mean response of the embedded Narrows solver on the original bed. The
// independent live pressure, shedding and foam fields stay time dependent.
// See tools/narrows-response.mjs for the full offline conditioning runs.
import {responseData,responseRates as rates,responseScale as scale} from './narrows-data.js';
import {ZMIN,clamp,smooth} from './world.js';

const row0=28-ZMIN,rows=56,cols=44,size=4*rows*cols;
const steering=q=>smooth(.62,1,Math.sqrt(q)),gain=rates.map(steering);
let s,u;

export function applyResponse(grid,flow,water,baseWave,height){
  if(!s){
    u=Uint8Array.from(atob(responseData),c=>c.charCodeAt(0));
    if(u.length!==size*rates.length||grid.nx!==cols)throw Error('Narrows grid mismatch');
    s=new Int8Array(u.buffer);
  }
  const {wave,vx,vz,turbulence,depth,erosion}=grid;
  for(let j=row0;j<row0+rows;j++){
    const q=flow+water.excess[j]/60;
    let h=1;
    while(h<rates.length-1&&q>rates[h])h++;
    const a=clamp((q-rates[h-1])/(rates[h]-rates[h-1]),0,1),b=1-a;
    // Conditioning includes the nonlinear wet-channel steering gate.
    // Reconstruct that gate before applying the interpolated vector.
    const gate=b*gain[h-1]+a*gain[h];
    const steer=q>=1?1:gate>0?steering(q)/gate:0;
    let p=(h-1)*size+4*cols*(j-row0);
    for(let k=j*cols,end=k+cols;k<end;k++,p+=4){
      // Do not apply the original-bed correction to exposed rock,
      // or to a sand bar that has changed shape substantially.
      const m=smooth(.02,.22,depth[k])*(1-smooth(.08,.45,Math.abs(erosion[k])));
      if(!m)continue;
      const t=p+size;
      baseWave[k]=clamp(baseWave[k]+m*scale[0]*(b*s[p]+a*s[t]),-.21,.32);
      wave[k]=baseWave[k]+height[k];
      vx[k]+=m*steer*scale[1]*(b*s[p+1]+a*s[t+1]);
      vz[k]+=m*steer*scale[2]*(b*s[p+2]+a*s[t+2]);
      turbulence[k]=Math.min(1,turbulence[k]+m*scale[3]*(b*u[p+3]+a*u[t+3]));
    }
  }
}
