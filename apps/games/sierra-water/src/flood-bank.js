// Two independent cross-valley strips per metre along The Narrows. The
// centre cell remains the moving channel. A positive velocity points out
// towards the dry bank on either side. All distances are in metres.
import {center,ground,level,width,ZMIN} from './world.js';

export const bankStart=28,bankEnd=84;
export const bankFirst=bankStart-ZMIN,bankRows=bankEnd-bankStart;
export const bankDx=.375,bankCells=14;
const n=bankRows*2*bankCells;
// Bounds sqrt(g * 0.625 m) in the adjacent channel for this pulse.
export const bankSignal=2.6;
const g=9.81,film=1.35;
const shelf=new Float64Array(n);
// Connected inundation only. Replace hollows behind a sill by the
// elevation of their lowest access along this transect. A minimum 0.4%
// return grade permits drainage without a sink in a flat pocket.
for(let row=0;row<bankRows;row++){
  const z=bankStart+row+.5,mid=center(z),w=width(z),datum=level(z);
  for(let side=0;side<2;side++){
    let sill=0;
    for(let i=0;i<bankCells;i++){
      const x=mid+(side?1:-1)*(w+(i+.5)*bankDx);
      sill=Math.max(sill+.004*bankDx,ground(x,z)-datum);
      shelf[(2*row+side)*bankCells+i]=sill;
    }
  }
}
export class FloodBanks{
  constructor({bed=shelf,drag=.11}={}){
    if(bed.length!==n||!(drag>=0&&Number.isFinite(drag)))
      throw new RangeError('Invalid shelf dimensions or roughness');
    if(bed!==shelf)for(let i=0;i<n;i++){
      const last=i%bankCells===0?0:bed[i-1];
      if(!(bed[i]>=last&&Number.isFinite(bed[i])))
        throw new RangeError('The connected bank floor must rise outwards');
    }
    this.drag=drag;
    this.depth=new Float64Array(n);
    this.velocity=new Float64Array(n);
    this.previous=new Float64Array(n);
    this.priorVelocity=new Float64Array(n);
    this.exchange=new Float64Array(bankRows);
    this.bed=bed;
    this.reset();
  }
  reset(){
    this.depth.fill(0);
    this.velocity.fill(0);
    this.previous.fill(0);
    this.priorVelocity.fill(0);
    this.exchange.fill(0);
    this.speed=this.stored=this.added=this.returned=this.courant=0;
  }
  finish(){
    this.returned+=this.stored;
    this.stored=this.speed=0;
    this.depth.fill(0);
    this.velocity.fill(0);
    this.exchange.fill(0);
  }
  copyFrom(source){
    this.depth.set(source.depth);
    this.velocity.set(source.velocity);
    this.previous.set(source.previous);
    this.priorVelocity.set(source.priorVelocity);
    this.exchange.set(source.exchange);
    this.speed=source.speed;
    this.stored=source.stored;
    this.added=source.added;
    this.returned=source.returned;
    this.courant=source.courant;
  }
  // The main solver applies exchange[row] once with the opposite sign.
  // The inlet is a reservoir at the current section level with no
  // prescribed lateral movement. The outer boundary is reflecting.
  advance(seconds,rise){
    const h=this.depth,u=this.velocity,bed=this.bed,exchange=this.exchange;
    const roughness=this.drag;
    exchange.fill(0);
    while(seconds>1e-12){
      const signal=Math.max(bankSignal,this.speed);
      const dt=Math.min(seconds,.8*bankDx/signal);
      const a=dt/bankDx;
      let speed=0,held=0;
      for(let row=0;row<bankRows;row++){
        const inlet=rise[bankFirst+row];
        for(let side=0;side<2;side++){
          const start=(2*row+side)*bankCells,end=start+bankCells;
          let depth=inlet,floor=0,v=0,inflow=0,impulse=0;
          for(let i=start;i<=end;i++){
            const wall=i===end;
            const b=wall?floor:bed[i],w=wall?-v:u[i];
            // Hydrostatic reconstruction over the higher bed. The
            // monotone shelf always puts that bed on the outside.
            const l=Math.max(0,depth-(b-floor)),r=wall?depth:h[i];
            // Regularise unresolved films below two centimetres. This
            // numerical wave speed tends to a finite limit as the film
            // vanishes, so the conservative draining tail decays at a
            // geometric rate. It does not prescribe the fluid velocity.
            const c=Math.max(film*.01/(.01+Math.max(l,r)),Math.abs(v)+Math.sqrt(g*l),Math.abs(w)+Math.sqrt(g*r));
            const plus=.5*l*(v+c),minus=.5*r*(w-c);
            const q=plus+minus;
            const momentum=plus*v+minus*w;
            // Split pressure per side of a step. For equal free surface
            // elevations and zero velocity the two depths coincide.
            const push=.25*g*(r-l)*(r+l);
            if(i===start){
              exchange[row]+=dt*q;
              if(q>0)this.added+=dt*q;
              else this.returned-=dt*q;
            }else{
              const H=depth+a*(inflow-q);
              const p=depth*v+a*(impulse-momentum-push);
              const den=Math.max(.001,H);
              const velocity=p/(den+roughness*dt*Math.abs(p)/den);
              h[i-1]=H;
              u[i-1]=velocity;
              held+=H;
              speed=Math.max(speed,Math.abs(velocity)+Math.sqrt(g*H));
            }
            inflow=q;impulse=momentum-push;
            floor=b;depth=r;v=w;
          }
        }
      }
      this.courant=Math.max(this.courant,a*signal);
      this.speed=speed;
      this.stored=held*bankDx;
      seconds-=dt;
    }
  }
}
