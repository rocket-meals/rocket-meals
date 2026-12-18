// A free-surface vortex over the deep channel east of the settlement.
// Distances are metres. The time-lapse gate and the local swirl run on
// different scales, so the crest motion stays legible during the drawdown.
export const EYE_X=23.25, EYE_Z=218.25;
const {sin,cos,sqrt,log}=Math;
const sat=x=>Math.min(1,Math.max(0,x));
function ease(x){x=sat(x);return x*x*(3-2*x)}
export function vortexStrength(t){
  return ease((t-.08)/2.12)*(1-ease((t-9.8)/2.2));
}

// The integral of the smooth gate gives a reversible advection clock.
// Scrubbing never carries the foam or flotsam over from an earlier time.
function integral(t,a,w){
  if(t>=a+w)return t-a-w*.5;
  const k=sat((t-a)/w);
  return w*k*k*k*(1-.5*k);
}
export function vortexClock(t){
  return integral(t,.08,2.12)-integral(t,9.8,2.2);
}
export function vortexState(t,drop,out={}){
  const f=out.strength=vortexStrength(t);
  const u=out.clock=vortexClock(t);
  const head=Math.max(0,17.6-drop);
  // The air column wanders slightly in the incoming cross-current.
  out.x=EYE_X+f*(.29*sin(1.92*u)+.17*sin(.86*u+.37));
  out.z=EYE_Z+f*(.31*cos(1.92*u)+.13*cos(.75*u));
  out.radius=(.47+.53*sqrt(f))*(.89+.11*sat(head/10));
  out.depth=f*Math.min(10.4,.89*head);
  out.time=t;
  return out;
}

// Euler radial pressure balance, g dh/dr = v_theta^2/r. A regularized
// outer vortex joins a steeper, finite air core. The envelope returns
// smoothly to the background waves beyond the catchment.
export function vortexDraw(r){
  const u=r*r/12.25,v=r*r/2.43;
  return (.67/(1+u)+.33/(1+v*v*v))*(1-ease((r-11)/9));
}
export function sinkHeight(x,z,s){
  if(!(s?.strength>0))return 0;
  const dx=x-s.x,dz=z-s.z,d2=(dx*dx+dz*dz)/(s.radius*s.radius);
  if(d2>=400)return 0;
  const t=s.clock,r=sqrt(Math.max(.00001,d2)),a=Math.atan2(dz,dx+.00001*s.radius);
  const neck=ease((r-.14)/1.36),k=a+2.42*log(.65+r)-.75*t;
  const warp=.041*sin(2*k+.71*sin(.71*r+t))+.027*sin(3*k-.41*r+.26*t)+.023*sin(5*k-.62*t);
  const rr=d2*(1+2*neck*warp),v=rr/2.43;
  const pressure=.67/(1+rr/12.25)+.33/(1+v*v*v);
  const swell=.65*sin(4*k+.36*r+.61*t)+.35*sin(7*k-1.41*r-1.22*t);
  const ridge=sin(3*a+3.9*r+4.8*t+1.3*sin(k-.3*t)+1.8*sin(a+1.5*r+.7*t));
  return (1-ease((r-11)/9))*(-s.depth*pressure+s.strength*neck*(.117*swell+.029*ridge)/(1+.009*d2));
}
// Surface parcels move in a thin converging layer. q=r²/2+b log(r)
// decreases linearly and theta + (K/A) log(r) stays constant. Integrate
// these invariants directly, so the same stroke follows the same track on
// a 30 Hz phone, a fast display or a backwards scrub through the sequence.
export const SPIN=27.4, DRAW=8.3, CORE=4.35;
export const potential=r=>.5*r*r+CORE*log(r);
export function parcelRadius(q){
  let r=sqrt(Math.max(.01,2*q));
  r=q<1.5?Math.exp((q-.5)/CORE):Math.max(1,r);
  for(let i=0;i<4;i++){
    const step=(potential(r)-q)*r/(r*r+CORE);
    r=Math.max(r*.3,r-step);
  }
  return r;
}
export function velocityAt(x,z,s,out={}){
  const a=x-s.x,b=z-s.z,r2=a*a+b*b;
  const f=s.strength*(1-ease((sqrt(r2)-11)/9))/(r2+CORE);
  out.vx=f*(-DRAW*a-SPIN*b);
  out.vz=f*(-DRAW*b+SPIN*a);
  return out;
}
