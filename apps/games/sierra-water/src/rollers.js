// Finite trains crossing a standing hydraulic jump. The shoal determines
// *where* the waves break. New groups continually run through that region,
// with their incidence, phase speed and wavelength varying independently.
// The squared-sine envelope and its first derivative both vanish as each
// group enters and leaves the pool.
import {rand} from './world.js';

export const groupCount=6;
const lifetime=3.28;
const period=lifetime/groupCount;

export function makePackets(){
  const value=new Float32Array(4*groupCount);
  const ahead=new Float64Array(value.length);
  // Current phase speed (m/s), correction to the drift coordinate (m),
  // and its instantaneous rate (m/s). A look-ahead must not edit them.
  const pace={value:[0,0,0]};
  const cache=Array(groupCount+1);
  let clock=0,leadTime=-1,speed=1;
  function group(id){
    const index=((id%cache.length)+cache.length)%cache.length;
    if(cache[index]?.id!==id){
      const r=rand((Math.imul(id,0x4f1bbcdc)^-1204921)|0);
      const sign=(id&1)?1:-1;
      const kx=sign*(.38+1.05*r());
      const kz=1.38+1.92*r();
      const frequency=1.03+1.12*kz+1.88*r();
      cache[index]={id,kx,kz,frequency,seed:r()*6.28318531,amplitude:(.062+.044*r())*Math.sqrt(2.15/kz)};
    }
    return cache[index];
  }
  function populate(array,time){
    const base=Math.floor(time/period);
    let slope=0,flux=0;
    for(let i=0;i<groupCount;i++){
      const id=base-i;
      const g=group(id),age=time-id*period;
      const p=4*i;
      array[p]=g.kx; array[p+1]=g.kz;
      array[p+2]=g.seed-age*g.frequency;
      array[p+3]=g.amplitude*Math.sin(Math.PI*age/lifetime)**2;
      // A single downstream speed for the foamy skin. Minimise the
      // squared phase drift of the principal waves, weighting each
      // by its instantaneous power. Fading trains contribute smoothly.
      if(array===value){
        const power=array[p+3]**2;
        slope+=power*g.kz*g.kz;
        flux+=power*g.kz*g.frequency;
      }
    }
    if(array===value)pace.value[0]=speed*flux/slope;
  }
  const uniform={value};
  function advance(dt,flow){
    speed=.88+.12*flow;
    clock+=dt*speed;
    const phase=pace.value,before=phase[0];
    populate(value,clock);
    // A changing velocity times the whole simulation clock would move
    // a late wave by metres on a single frame. Integrate the excess over
    // the 1.786 m/s carrier instead. Let the offset return to zero on
    // a 1.37 s time scale so it can taper to zero at the reach ends.
    const rate=.73,drift=1.786;
    phase[1]+=((before+phase[0])*.5-drift-rate*phase[1])*(-Math.expm1(-rate*dt)/rate);
    phase[2]=phase[0]-drift-rate*phase[1];
  }
  advance(0,1);
  function height(x,z,swell,lead=0){
    let a=value;
    if(lead){
      a=ahead;
      const t=clock+speed*lead;
      if(t!==leadTime)populate(a,leadTime=t);
    }
    let h=0;
    for(let i=0;i<groupCount;i++){
      const k=i*4;
      const arc=(x*a[k]+z*a[k+1])*.136+.63*a[k+2];
      const shift=Math.sin(arc);
      const s=Math.sin(x*a[k]+z*a[k+1]+a[k+2]+2.15*swell+.71*shift);
      h+=a[k+3]*(.91+.37*shift)*(s+.109*(2*s*s-1));
    }
    return h;
  }
  return {advance,uniform,pace,height};
}

export const rollerGLSL=`
  uniform vec4 wavePackets[${groupCount}];
  // Static derivative of the packet envelope and second harmonic. The
  // caller folds the separate texture roughness into the shading normal.
  vec3 train(vec2 st,float swell) {
    vec3 r=vec3(0.);
    for(int i=0;i<${groupCount};++i){
      vec4 w=wavePackets[i];
      float q=dot(st,w.xy);
      float arc=.136*q+.63*w.z;
      float shift=sin(arc);
      float ca=.136*cos(arc);
      float angle=q+w.z+2.15*swell+.71*shift;
      float s=sin(angle);
      float h=s+.109*(2.*s*s-1.);
      float k=cos(angle)*(1.+.436*s)*(1.+.71*ca);
      float a=.91+.37*shift;
      r+=w.w*vec3(w.xy*(k*a+h*.37*ca),h*a);
    }
    return r;
  }
`;
