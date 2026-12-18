// A reduced-order model for the unsteady part of a boulder wake. Tang
// et al. (2025), §§3.3 and 4.1, report St=0.18–0.24 for their intermediate
// depth arrays. Scale each oscillator with the incident velocity and the
// cross-stream width. Geometry and its derivatives are built only once.
// https://doi.org/10.1029/2024WR038282
import {clamp,smooth,level,width,center,ZMIN,ZMAX} from './world.js';

const tau=2*Math.PI, k=tau/4.2;
function shedRate(speed,diameter){
  // At least five samples per period at the 8 Hz hydraulic tick.
  const rate=.21*speed/diameter;
  return rate<=1.18?rate:1.18+.42*Math.tanh((rate-1.18)/.42);
}
export function createShedding(rocks,nx,nz,dx,psi,depth){
  const size=nx*nz,dz=(ZMAX-ZMIN)/nz;
  const obstacle=[], cells=[], coefficients=[];
  const sorted=rocks.map(({x,y,z,rx,ry,rz,rot})=>{
    const a=rx*Math.cos(rot),b=rz*Math.sin(rot);
    return {x,z,top:y+ry-level(z),height:2*ry,d:2*Math.sqrt(a*a+b*b)};
  }).sort((a,b)=>b.d-a.d);
  for(const b of sorted){
    const {x,z,d,top,height}=b;
    const u=(x-center(z))/width(z);
    if(Math.abs(x-center(z))>width(z)+.5*d||top<-.6*d)continue;
    // Interpenetrating meshes that form a single crown get one clock.
    const crown=obstacle.find(a=>(x-a.x)**2+(z-a.z)**2<(.16*a.d)**2);
    if(crown){
      const bottom=Math.min(top-height,crown.top-crown.height);
      crown.top=Math.max(crown.top,top);
      crown.height=crown.top-bottom;
      continue;
    }
    const row=clamp(Math.floor((z-ZMIN)/dz),0,nz-1);
    const j=clamp(Math.floor((z-ZMIN-d)/dz),0,nz-1);
    const mid=(1+u)*.5*nx, radius=.5*d/dx[j];
    const lo=clamp(Math.round(mid-radius),0,nx-1),hi=clamp(Math.round(mid+radius),lo+1,nx);
    const begin=cells.length;
    // Box-filter the travelling wave over the one-metre row. Stop
    // resolving carriers below the spatial Nyquist limit. Their energy
    // still contributes to long-time bed shear.
    const w=.5*k*dz/d,filter=smooth(2,3,4.2*d/dz)*Math.sin(w)/w;
    // Streamfunction for the alternating lee vortices, differentiated
    // in coordinates measured in diameters. The tilted phase travels
    // downstream, with the largest side-to-side motion behind the crown.
    for(let r=row;r<Math.min(nz,row+1+5*d/dz);r++){
      const zr=ZMIN+(r+.5)*dz, along=(zr-z)/d,midpoint=center(zr);
      if(along<0)continue;
      const offset=x+(midpoint+u*width(zr)-x)*smooth(0,1.55,along);
      const span=.51+.092*along;
      const a=k*along+4.3*z, s=Math.sin(a),c=Math.cos(a);
      const axial=along-1.46;
      for(let col=0;col<nx;col++){
        const side=(midpoint+(col+.5-.5*nx)*dx[r]-offset)/d;
        if(Math.abs(side)>2.6*span)continue;
        const envelope=.135*Math.exp(-.397*axial*axial-(side/span)**2);
        const X=-2*side/(span*span),Z=-.794*axial-.092*side*X/span;
        const xc=-envelope*(s*Z+k*c),xs=envelope*(c*Z-k*s);
        const zc=envelope*X*s,zs=-envelope*X*c;
        const variance=.5*(xc*xc+xs*xs+zc*zc+zs*zs);
        if(variance<.000008)continue;
        cells.push(r*nx+col);
        coefficients.push(xc*filter,xs*filter,zc*filter,zs*filter,variance);
      }
    }
    if(cells.length>begin)obstacle.push({x,z,d,row,j,lo,hi,top,height,begin,end:cells.length});
  }
  return makeOscillators(obstacle,Uint32Array.from(cells),Float32Array.from(coefficients),nx,size,dx,psi,depth);
}
function makeOscillators(obs,idx,data,nx,size,dx,psi,depth){
  const phase=new Float64Array(obs.length);
  const X=new Float32Array(size),Z=new Float32Array(size),energy=new Float32Array(size);
  function sample(dt,flow,water){
    X.fill(0); Z.fill(0); energy.fill(0);
    for(let n=0;n<obs.length;n++){
      const {d,row,j,lo,hi,top,height,begin,end}=obs[n];
      // Integrate the approaching discharge over a wetted strip one
      // diameter upstream. Erosion, nearby rocks and floods change U.
      let h=0;
      for(let i=lo;i<hi;i++)h+=depth[j*nx+i];
      const p=j*(nx+1),volume=(60*flow+water.excess[j])*(psi[p+hi]-psi[p+lo]);
      const U=volume/(dx[j]*Math.max(.12*(hi-lo),h));
      const speed=13*Math.tanh(U/13);
      // Integrate phase. A paused control edit must not jump clocks.
      const angle=phase[n]=(phase[n]+tau*shedRate(speed,d)*dt)%tau;
      const above=top-water.rise[row],H=h/(hi-lo);
      const ratio=H/Math.max(.08,H+above);
      const wet=smooth(-.53,-.04,above/d)*smooth(0,.32,(height-above)/d);
      const shape=.18+.82*smooth(.17,.68,ratio)*(1-smooth(1.3,2.35,ratio));
      const resolution=1-.87*smooth(1.23,2.18,.21*speed/d);
      // Fast jets break into foam before a train of vortices can grow.
      const strength=wet*speed*shape*resolution/Math.sqrt(1+speed*speed/43);
      if(strength<.001)continue;
      const st=strength*Math.sin(angle),ct=strength*Math.cos(angle);
      const mean=strength*strength;
      for(let i=begin;i<end;i++){
        const o=5*i,q=idx[i];
        X[q]+=ct*data[o]+st*data[o+1];
        Z[q]+=ct*data[o+2]+st*data[o+3];
        energy[q]+=mean*data[o+4];
      }
    }
  }
  return {phase,X,Z,energy,sample};
}
