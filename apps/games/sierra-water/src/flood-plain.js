// The two banks use a metre-long parallelogram per row and column.
// Work in a local x axis pointing out from the river on either side.
// Faces parallel to z have outward area vectors (1,-m), where m is
// the change in bank position along the metre. End faces are (0,dx).
import {FloodBanks,bankFirst,bankRows,bankStart,bankCells as C,bankDx as dx,bankSignal} from './flood-bank.js';
import {bankTerrain} from './bank-route.js';
import {center,width,level} from './world.js';
const cols=2*C,n=bankRows*cols,g=9.81,film=1.35;
const cells=()=>new Float64Array(n);
const grade=new Float64Array(bankRows),sideStep=new Float64Array(2*bankRows);
for(let j=0;j<bankRows;j++){
  const z=bankStart+j;
  grade[j]=level(z+.5);
  for(let s=0;s<2;s++)sideStep[2*j+s]=(s?1:-1)*(center(z+1)-center(z))+width(z+1)-width(z);
}
// These signal bounds cover the whole bank reach of the standard flood.
// The channel must budget the projected flux across its skewed sides.
export const maxSide=Math.sqrt(1+Math.max(...sideStep.map(Math.abs))**2);
const terrain=bankTerrain();
export class FloodPlain extends FloodBanks {
  #dh=cells();
  #du=cells();
  #dv=cells();
  constructor({bed=terrain.bed,drag=.11,datum=grade,skew=sideStep}={}){
    super({drag});
    if(bed.length!==n||!bed.every(Number.isFinite))throw RangeError('Invalid bank floor');
    this.bed=bed;
    if(datum.length!==bankRows||skew.length!==2*bankRows||!datum.every(Number.isFinite)||!skew.every(Number.isFinite))throw RangeError('Invalid map');
    this.datum=datum;this.skew=skew;
    this.widths=new Float64Array(2*bankRows);
    let bound=1;
    for(let i=0;i<skew.length;i++){
      const w=Math.sqrt(1+skew[i]*skew[i]);
      this.widths[i]=w;bound=Math.max(bound,w);
    }
    this.signalScale=bound/dx+1;
    this.downstream=cells();this.priorDownstream=cells();
    this.wave=this.inlet=0;
    this.exchangeVolume=0;
    this.peak=0;
  }
  reset(){
    super.reset();
    this.downstream?.fill(0);this.priorDownstream?.fill(0);
    this.exchangeVolume=this.peak=this.wave=this.inlet=0;
  }
  finish(){
    super.finish();
    this.downstream.fill(0);
    this.wave=0;
  }
  copyFrom(source){
    super.copyFrom(source);
    this.downstream.set(source.downstream);
    this.priorDownstream.set(source.priorDownstream);
    this.exchangeVolume=source.exchangeVolume;
    this.peak=source.peak;
    this.wave=source.wave;this.inlet=source.inlet;
  }
  advance(seconds,rise){
    const h=this.depth,u=this.velocity,v=this.downstream,exchange=this.exchange;
    const dh=this.#dh,du=this.#du,dv=this.#dv,bed=this.bed;
    const datum=this.datum,drag=this.drag,skew=this.skew,widths=this.widths;
    exchange.fill(0);
    while(seconds>1e-12){
      // speed bounds a wave normal to a bank face. wave also includes
      // flow along the valley. Use this larger value for the unsplit
      // Courant number of a whole cell, including both pairs of faces.
      const speed=Math.max(this.wave,bankSignal);
      const dt=Math.min(seconds,.79/(this.signalScale*speed));
      this.courant=Math.max(this.courant,dt*this.signalScale*speed);
      const a=dt/dx;
      // Side faces. Inflow from the centre uses a stationary reservoir
      // at the live event stage. The outer boundary is a slip wall.
      for(let s=0;s<2*bankRows;s++){
        const j=s>>1,begin=C*s,end=begin+C,w=widths[s],m=skew[s];
        let hl=rise[bankFirst+j],ul=0,vl=0,b=0;
        let Q=0,X=0,Z=0;
        for(let k=begin;k<=end;k++){
          const wall=k===end;
          const un=ul-m*vl;
          const normal=wall?2*un/(w*w):0;
          const ur=wall?ul-normal:u[k],vr=wall?vl+m*normal:v[k];
          const floor=wall?b:bed[k],delta=floor-b;
          const hr=wall?hl:h[k];
          const l=delta>0?Math.max(0,hl-delta):hl,r=delta<0?Math.max(0,hr+delta):hr;
          const rn=ur-m*vr;
          const c=Math.max(w*film*.01/(.01+Math.max(l,r)),Math.abs(un)+w*Math.sqrt(g*l),Math.abs(rn)+w*Math.sqrt(g*r));
          const plus=.5*l*(un+c),minus=.5*r*(rn-c);
          const q=wall?0:plus+minus;
          const x=plus*ul+minus*ur,z=plus*vl+minus*vr;
          const push=.25*g*(r-l)*(r+l);
          // When the higher step is dry, the reconstruction has no
          // face depth. Reflect normal momentum at the exposed step.
          let left=push,right=push;
          if(l+r===0){
            if(hl>0)left+=hl*un*(un+Math.abs(un)+w*Math.sqrt(g*hl))/(w*w);
            if(hr>0)right+=hr*rn*(Math.abs(rn)+w*Math.sqrt(g*hr)-rn)/(w*w);
          }
          if(k>begin){
            dh[k-1]=a*(Q-q);
            du[k-1]=a*(X-x-left);
            dv[k-1]=a*(Z-z+m*left);
          }else{
            this.inlet=Math.max(this.inlet,c);
            exchange[j]+=dt*q;
            if(q>0)this.added+=dt*q;
            else this.returned-=dt*q;
          }
          Q=q;X=x-right;Z=z+m*right;
          hl=hr;ul=ur;vl=vr;b=floor;
        }
      }
      // Along-bank faces are horizontal in the x,z plane. Reconstruct
      // both depths above the higher physical bed, including valley grade.
      for(let j=1;j<bankRows;j++){
        const start=j*cols,end=start+cols,step=datum[j]-datum[j-1];
        for(let k=start;k<end;k++){
          const i=k-cols;
          const hl=h[i],hr=h[k];
          if(hl===0&&hr===0)continue;
          const delta=step+bed[k]-bed[i];
          const l=delta>0?Math.max(0,hl-delta):hl,r=delta<0?Math.max(0,hr+delta):hr;
          if(l+r===0){
            if(hl>0)dv[i]-=dt*hl*v[i]*(v[i]+Math.abs(v[i])+Math.sqrt(g*hl));
            if(hr>0)dv[k]-=dt*hr*v[k]*(Math.abs(v[k])+Math.sqrt(g*hr)-v[k]);
            continue;
          }
          const c=Math.max(film*.01/(.01+Math.max(l,r)),Math.abs(v[i])+Math.sqrt(g*l),Math.abs(v[k])+Math.sqrt(g*r));
          const plus=.5*dt*l*(v[i]+c),minus=.5*dt*r*(v[k]-c);
          const q=plus+minus,x=plus*u[i]+minus*u[k],z=plus*v[i]+minus*v[k];
          const push=.25*dt*g*(r-l)*(r+l);
          dh[i]-=q;du[i]-=x;dv[i]-=z+push;
          dh[k]+=q;du[k]+=x;dv[k]+=z-push;
          this.exchangeVolume+=dx*Math.abs(q);
        }
      }
      // Close the two ends. Reflect only normal momentum.
      for(let k=0;k<cols;k++){
        const i=n-cols+k;
        const a=Math.max(film*.01/(.01+h[k]),Math.abs(v[k])+Math.sqrt(g*h[k]));
        const b=Math.max(film*.01/(.01+h[i]),Math.abs(v[i])+Math.sqrt(g*h[i]));
        dv[k]-=dt*h[k]*v[k]*(a-v[k]);
        dv[i]-=dt*h[i]*v[i]*(b+v[i]);
      }
      let held=0,fast=0,lateral=0;
      for(let s=0;s<2*bankRows;s++){
        const end=(s+1)*C,m=skew[s],inv=1/widths[s];
        for(let i=s*C;i<end;i++){
          const D=h[i],H=D+dh[i];
          if(!D&&!H)continue;
          if(!H){u[i]=v[i]=h[i]=0;continue;}
          const x=D*u[i]+du[i],z=D*v[i]+dv[i],den=Math.max(.001,H);
          const scale=1/(den+dt*drag*Math.sqrt(x*x+z*z)/den);
          u[i]=x*scale;v[i]=z*scale;h[i]=H;
          held+=H;
          const c=Math.sqrt(g*H);
          fast=Math.max(fast,Math.sqrt(u[i]*u[i]+v[i]*v[i])+c);
          lateral=Math.max(lateral,Math.abs(u[i]-m*v[i])*inv+c);
        }
      }
      this.peak=Math.max(this.peak,fast);
      this.wave=fast;this.speed=lateral;
      this.stored=held*dx;
      seconds-=dt;
    }
  }
}
