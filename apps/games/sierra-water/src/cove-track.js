import {advanceDrive} from './chase-track.js';
import {smooth} from './world.js';

// Moor just inside the opening, facing across the old channel.
export const coveWind=.5;
export const coveStart={x:9.75,z:166.5,yaw:-.18,azimuth:.55,elevation:.13,zoom:.95};
export const coveSeconds=11.6;

function bearing(t){
  return coveStart.azimuth-.86*smooth(.34,5.4,t)+.58*smooth(6.4,8.1,t)-.27*smooth(8.5,11.4,t);
}
function height(t){
  return coveStart.elevation+.037*smooth(.35,2.98,t)-.205*smooth(3.2,7.7,t)+.038*smooth(8.5,11.3,t);
}

// Drift in the inlet current, move out at cruising throttle, then
// accelerate over the planted shelf and turn towards open water.
function coveControl(i,next){
  const a=i/60,b=next/60,t=(a+b)*.5,keys=[];
  if(t<2.8)keys.push('down');
  if(t>=5.8&&t<9.4)keys.push('up');
  if(t>=6.2&&t<7.2)keys.push('right');
  return {keys,dx:(bearing(a)-bearing(b))/.007,dy:(height(b)-height(a))/.004};
}

export function advanceCove(ctx,dt){
  return advanceDrive(ctx,dt,coveSeconds*60,coveControl);
}
