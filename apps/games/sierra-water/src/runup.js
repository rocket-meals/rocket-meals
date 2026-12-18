// Short shoreward groups over the last few metres of shelving beach.
// The tangent comes from a centred survey, evaluated once per mesh row.
// d = half-width - |offset|, so its gradient is (-side, pitch).
import {width,center,smooth} from './world.js';
import {windX,windZ} from './shoal.js';

export function bankPitch(z,side){
  const a=z-.62,b=z+.62;
  return (width(b)-width(a)+side*(center(b)-center(a)))/1.24;
}

// The CPU contact probe and vertex shader use the same waves. The spatial
// frequency increases towards the shore while each clock keeps its rate.
// A weak reflected copy of the longer component interferes on the return.
// shoreGain, wind strength and turbulent damping are applied by the caller.
export function swashHeight(z,offset,half,t,back){
  const margin=half-Math.abs(offset);
  if(z<=166||z>=250||margin>8||margin<=-1.05)return 0;
  const side=Math.sign(offset),pitch=bankPitch(z,side);
  const scale=1/Math.sqrt(1+pitch*pitch),d=margin*scale;
  if(d>=2.55)return 0;
  const incident=(windX*side-windZ*pitch)*scale*(1-2*back);
  const strength=(.49+.51*smooth(-.69,.46,incident))*smooth(166,173,z)
    *(1-smooth(243,250,z))*(1-smooth(.55,2.55,d));
  // One crest fits between the mean shore and the outer fade at 2.55 m.
  const phase=d*(1.71+1.62/(1+.87*Math.max(0,d)));
  const first=3.57*t+.43*z+1.94*side,second=4.73*t-.69*z;
  return strength*(.026*Math.sin(first+phase)+.013*Math.sin(second+1.39*phase)
    +.0052*Math.sin(first-phase-.51));
}

export const swashGLSL=/* glsl */`
  #ifdef SHOAL
  vec3 shoreWaves(float z,float offset,float margin,float pitch){
    float scale=inversesqrt(1.+pitch*pitch),d=margin*scale;
    if(d>=2.55)return vec3(0.);
    float side=sign(offset);
    vec2 inward=vec2(-side,pitch)*scale;
    float incident=dot(-inward,windBearing)*(1.-2.*headSea);
    float strength=(.49+.51*smoothstep(-.69,.46,incident))*smoothstep(166.,173.,z)
      *(1.-smoothstep(243.,250.,z));
    float u=clamp((d-.55)/2.,0.,1.);
    float envelope=1.-u*u*(3.-2.*u);
    float inv=1./(1.+.87*max(0.,d));
    float phase=d*(1.71+1.62*inv);
    float k=1.71+1.62*inv*inv;
    float first=3.57*clock+.43*z+1.94*side,second=4.73*clock-.69*z;
    vec3 a=vec3(first+phase,second+1.39*phase,first-phase-.51);
    vec3 amplitude=vec3(.026,.013,.0052)*strength;
    float h=dot(amplitude,sin(a));
    vec3 g=amplitude*cos(a)*envelope;
    float crossSlope=k*dot(g,vec3(1.,1.39,-1.))-6.*u*(1.-u)*h/2.;
    vec2 grad=inward*crossSlope+vec2(0.,dot(g,vec3(.43,-.69,.43)));
    return vec3(grad,h*envelope);
  }
  #endif
`;
