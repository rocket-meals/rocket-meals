import {clamp,smooth} from './world.js';

// A fraction of channel width works for a narrow reach. At the lake
// that would still the last ten metres. Dissipate the orbital motion
// over a short fringe instead, right through the mean waterline. The
// bed depth test cuts the surface at the instantaneous wet edge.
export function shoreGain(offset,half,z){
  const x=Math.abs(offset);
  const river=1-smooth(.87,1.02,x/half);
  if(z<=160)return river;
  const d=half-x;
  const swash=(.63+.37*smooth(0,1.38,d))*smooth(-.97,-.1,d);
  return river+(swash-river)*smooth(160,184,z);
}

// Shift the outer columns towards the littoral zone without adding
// triangles or changing the first and last vertices. The derivative
// of the distance from the edge never falls below 1-strength.
export function waterColumn(i,n,w,z){
  const outer=w+1.05;
  const p=(2*i/n-1)*outer;
  if(z<=160)return p;
  const step=2*outer/n;
  const strength=.79*smooth(160,188,z)*smooth(.35,1.13,step);
  const d=outer-Math.abs(p);
  const t=clamp(1-d/Math.min(.75*outer,Math.max(10,8*step)),0,1);
  return p+Math.sign(p)*strength*d*t*t;
}
