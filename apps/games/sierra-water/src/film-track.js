import {level,clamp} from './world.js';
const mix=(a,b,f)=>a+(b-a)*f;
const tween=(a,b,f)=>a.map((v,i)=>mix(v,b[i],f));
const flight=(a,b,t)=>tween(a,b,.65*t+.35*t*t*(3-2*t));

// Positions and targets are in metres. Only the race rig is relative.
// It follows the actual boat's trajectory, never the other way round.
export const revealCuts=[3.8,7.3,12,14.9,19.2];
export function revealTrack(t,y,wide=false,aspect=16/9){
  // Follow the receding water instead of pointing a fixed camera at
  // the shoreline. The rising last shot returns to the opening frame.
  const x=23.25,z=218.25;
  const opening=[31,y+6.9,198.5,x-3.1,y-.29,z+3,50];
  // On a tall screen the starboard rail and then the eye would
  // otherwise disappear past opposite edges of the frame.
  const phone=clamp((1.14-aspect)/.58,0,1);
  if(wide)return [16,20+6*phone,192,9+phone*2.3,y-2.1,222,57];
  if(t+1e-8<3.8){
    return flight(opening,[33.6,y+17,209.9,x-1,y-2.8,z+.9,48],t/3.8);
  }
  if(t+1e-8<7.3){
    const f=(t-3.8)/3.5;
    const a=-.68+.85*f,d=8.3-4.1*f;
    const sweep=Math.sin(Math.PI*f);
    const tx=x-.57+phone*(.23+1.21*sweep+.58*f);
    const tz=z+.34-phone*(2.36*(1-f*f)*(1-.57*f)+.42);
    return [x+Math.cos(a)*d,y+10.5+3.5*f,z+Math.sin(a)*d,tx,y-2.2-.81*phone,tz,49];
  }
  if(t+1e-8<12){
    const f=(t-7.3)/4.7;
    const pose=flight([22,y+24,209.1,20,y-2.25,219,50],[21,11.8,191.3,6.6,y+.83,222.3,53],f);
    pose[3]+=phone*(1.1+4.05*Math.sin(Math.PI*f));
    return pose;
  }
  if(t+1e-8<14.9){
    return flight([9.1,-7.8,210,-4.5,-14.7,226.6,48],[5.35,-9.8,211.62,-4,-15.56,226.,46],(t-12)/2.9);
  }
  if(t+1e-8<19.2){
    const u=(t-14.9)/4.3;
    return flight([23.4,3.2,210,-5.3,-16.9,226.4,54],[7.2,27.4,191,0,-15.5,228,56],u);
  }
  return flight([1.1,5.7,194,-4,-11.32,227.9,48],opening,clamp((t-19.2)/3.8,0,1));
}
export function raceTrack(t,b,wide=false){
  const x=b.x,z=b.z,y=level(z);
  let p;
  if(wide)p=[-7,17,-5,0,0,-3,53];
  else if(t+1e-8<3.8){
    const u=t/3.8,e=.38*u+.62*Math.pow(u,3);
    p=tween([.84,.464,.91,0,.107,0,31],[2.5,2.74,3.2,.22,.036,-.62,43],e);
  }else if(t+1e-8<7.75){
    p=flight([1,15,3,2.2,0,-5,47],[-3.6,19.8,-1.25,1.1,0,-5.3,47],(t-3.8)/3.95);
  }else if(t+1e-8<11.8){
    p=flight([1.8,.619,.06,0,.073,0,39],[2.2,.85,-.84,0,.09,.04,42],(t-7.75)/4.05);
  }else if(t+1e-8<16.5){
    p=flight([-2.35,1.56,-3.92,.1,.16,.32,49],[-1.1,1.13,-2.56,.06,.14,.02,46],(t-11.8)/4.7);
  }else if(t+1e-8<18.7){
    p=flight([2.82,1.13,2.98,.1,.08,.08,44],[2.22,.9,1.92,0,.09,0,47],(t-16.5)/2.2);
  }else if(t+1e-8<21.75){
    p=flight([.18,4.81,-1.5,0,0,.19,40],[-.23,3.25,-2.3,0,.04,.17,40],(t-18.7)/3.05);
  }else{
    p=flight([.6,.60,-1.2,0,.133,0,39],[-.67,.73,-1.8,.07,.19,.25,44],(t-21.75)/3.25);
  }
  return [x+p[0],y+p[1],z+p[2],x+p[3],y+p[4],z+p[5],p[6]];
}
