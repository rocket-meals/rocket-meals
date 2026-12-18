import {fallImpacts} from './landings.js';
import {smooth} from './world.js';

// A carrier and a slower group leave each of the four pool impacts.
// Use deep-water gravity dispersion for the open pool. The short-crested
// waves ride on the solver's discharge and add no volume to its budget.
// Sheet index, wavelength (m), launch amplitude (m), bandwidth, phase.
export const impactModes=[
  [0,2.81,.087,.159,2.43],
  [1,2.09,.043,.202,3.24],
  [3,2.38,.057,.184,5.38],
  [4,1.85,.044,.175,1.31]
].map(([i,L,a,d,p])=>{
  const {x,z}=fallImpacts[i],k=2*Math.PI/L,w=Math.sqrt(9.81*k);
  return {x,z,k,w,a,p,dk:d*k,dw:.5*d*w};
});

function band(z) {
  return smooth(-34,-30,z)*(1-smooth(-12,-1,z));
}

export function impactHeight(x,z,t,flow=1){
  if(z<=-34||z>=-1)return 0;
  let h=0;
  for(const m of impactModes){
    const dx=x-m.x,dz=z-m.z,r=Math.sqrt(dx*dx+dz*dz+.25);
    const packet=.68+.32*Math.cos(r*m.dk-t*m.dw+3*m.p);
    h+=m.a*Math.exp(-.09*r)*packet*Math.sin(r*m.k-t*m.w+m.p);
  }
  return h*band(z)*Math.sqrt(flow);
}

const calls=impactModes.map(({x,z,k,w,a,p,dk,dw})=>
  'fanWave(at-vec2('+x+','+z+'),t,'+[k,w,a,p,dk,dw].map(n=>n.toFixed(9)).join(',')+')'
).join('+\n      ');

export const impactGLSL=/* glsl */`
  uniform float discharge;
  // The radial derivative includes group travel and spreading loss.
  vec3 fanWave(vec2 d,float t,float k,float w,float a,float p,float dk,float dw) {
    float r=sqrt(dot(d,d)+.25);
    float q=r*k-w*t+p, b=r*dk-dw*t+3.*p;
    float gain=a*exp(-.09*r);
    float amp=.68+.32*cos(b);
    float h=sin(q)*amp;
    float dh=k*cos(q)*amp-.32*dk*sin(b)*sin(q)-.09*h;
    return vec3(d*(dh/r),h)*gain;
  }
  vec3 impactWave(vec2 at,float t) {
    if(at.y<=-34.||at.y>=-1.)return vec3(0.);
    vec3 u=${calls};
    float s=clamp(.25*(at.y+34.),0.,1.),e=clamp((at.y+12.)/11.,0.,1.);
    float fade=s*s*(3.-2.*s)*(1.-e*e*(3.-2.*e));
    float gradient=1.5*s*(1.-s)-(6./11.)*e*(1.-e);
    u=fade*u+vec3(0.,gradient*u.z,0.);
    return sqrt(discharge)*u;
  }
`;
