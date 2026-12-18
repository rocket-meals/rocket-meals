// Optional, quasi-steady bend circulation and transverse gravity for bed
// material. Positive curvature turns toward +x as z increases downstream.
import {ZMIN,center,clamp,smooth} from './world.js';

const kappa=.41,friction=.0023,m=kappa/Math.sqrt(friction);
const length=(m-2)/(2*kappa*kappa),strength=3*length/m;
const betaScale=(.41/m)**-.55;

// Lazzarin and Viero (2023), Table 1 and Eqs. 12, 38. Integrate the
// Kalkwijk–Booij spatial relaxation exactly for a constant section. Return
// the signed near-bed velocity, opposite to its free-surface counterpart.
export function bendResponse(prior,curvature,arc,h,u,gradient=0){
  if(!(u>0&&h>0))return 0;
  let production=strength*h*curvature*u;
  if(curvature){
    const alpha=clamp(-gradient/curvature,-1,1);
    const beta=Math.sqrt(h*Math.abs(curvature)*Math.sqrt(1+alpha))*betaScale;
    if(beta>0)production*=-Math.expm1(-.4/(beta*(.5+beta*(1.05*beta-.89))));
  }
  return production+(prior-production)*Math.exp(-arc/(length*h));
}

// Inverse of the mobility term in Baar et al. (2018), Eq. 11. A table
// uniform in 1 - tau_c/tau resolves low excess shear and avoids two powers
// per transverse face. Bound the onset singularity and the flume's upper
// Shields limit. Neither bound initiates motion or alters the transport law.
const samples=512,min=1-1/1.025,max=1-.045/1.59,scale=samples/(max-min);
let table;
export function gravityFactor(tau,critical){
  table??=Float64Array.from({length:samples+1},(_,i)=>{
    const u=min+i/scale;
    return ((1-u)/u)**.2;
  });
  if(tau<=1.025*critical)return table[0];
  const pos=(1-critical/tau-min)*scale;
  if(pos>=samples)return table[samples];
  const i=pos|0;
  return table[i]+(table[i+1]-table[i])*(pos-i);
}

export function createBendLoad({grid,dx,dz,bottom,cover,falls,fall,psi,sizes,centerline=center,helical=true}){
  const {nx,nz,depth,erosion,discharge}=grid;
  const row=()=>new Float32Array(nz);
  const arc=row(),curvature=row(),tangent=row(),offset=row();
  for(let j=0;j<nz;j++){
    const z=ZMIN+(j+.5)*dz;
    const run=3*dz,x=centerline(z),a=centerline(z-run),b=centerline(z+run);
    tangent[j]=(b-a)/(2*run);
    arc[j]=Math.hypot(1,tangent[j]);
    curvature[j]=(a+b-2*x)/(run*run*arc[j]**3);
    offset[j]=x-centerline(z-dz);
  }
  const shear=new Float64Array(nx);
  const sand=new Float64Array(nx+1),gravel=new Float64Array(nx+1);
  const permit=d=>1/(25*Math.min(d,.004)**.37);
  const bs=permit(sizes[1]),bg=permit(sizes[2]);
  const ts=.045*1650*9.81*sizes[1],tg=.045*1650*9.81*sizes[2];
  let swirl=0;
  function faces(j){
    const z=ZMIN+(j+.5)*dz;
    if(j===0||falls[j]||z>=166){swirl=0;return false;}
    const row=j*nx,base=j*(nx+1),width=dx[j],stretch=arc[j];
    // A depth-weighted linear fit to the section velocity estimates
    // (du/dn)/u without differentiating individual bank or wake cells.
    let H=0,Q=0,Hx=0,Qx=0,Hxx=0,count=0;
    for(let i=0;i<nx;i++){
      const k=row+i,h=depth[k];
      if(h<=.06||cover[k])continue;
      const q=discharge[k];
      H+=h;Q+=q;Hx+=h*i;Qx+=q*i;Hxx+=h*i*i;count++;
    }
    if(count<3||!(Q>0)){swirl=0;return false;}
    const mean=H/count,u=stretch*Q/(H*width);
    const variance=Hxx/H-(Hx/H)**2;
    const grad=(Qx/Q-Hx/H)*stretch/(variance*width);
    if(helical)swirl=bendResponse(swirl,curvature[j],stretch*dz,mean,u,grad);
    const inward=swirl/u;
    // Normal column separation is width/stretch. Distance between
    // stations is dz*stretch. Taper the correction into the lake.
    const sweep=stretch*stretch*dz/width*(1-smooth(144,166,z));
    const tx=tangent[j]/stretch,tz=1/stretch,dw=width-dx[j-1];
    sand[0]=gravel[0]=0;sand[nx]=gravel[nx]=1;
    for(let i=1;i<nx;i++){
      const k=row+i,p=base+i,c=psi[p];
      if(cover[k]||cover[k-1]||depth[k]<=.06||depth[k-1]<=.06){
        sand[i]=gravel[i]=c;continue;
      }
      // Project the bed gradient onto the section normal. The preceding
      // mapped face shifts in x as the channel turns or changes width.
      const diff=(bottom[k-1]-bottom[k])+(erosion[k]-erosion[k-1]);
      const upstream=k-nx;
      const drop=fall[j-1]+.5*(bottom[k]+bottom[k-1]-bottom[upstream]-bottom[upstream-1]
        +erosion[upstream]+erosion[upstream-1]-erosion[k]-erosion[k-1]);
      const drift=(offset[j]+(i-.5*nx)*dw)/dz;
      const slope=(tz+tx*drift)*diff/width+tx*drop/dz;
      const tau=.5*(shear[i-1]+shear[i]);
      const ds=clamp((inward-slope*bs*gravityFactor(tau,ts))*sweep,-.45,.45);
      const dg=clamp((inward-slope*bg*gravityFactor(tau,tg))*sweep,-.45,.45);
      // Backtrack a receiving face through the adjacent upwind parcel.
      // Even two maximally opposing shifts leave 10% of a cell open.
      const lower=c-psi[p-1],upper=psi[p+1]-c;
      sand[i]=c-ds*(ds>0?lower:upper);
      gravel[i]=c-dg*(dg>0?lower:upper);
    }
    return true;
  }
  return {shear,sand,gravel,faces};
}
