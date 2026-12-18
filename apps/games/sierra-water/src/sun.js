import {cloudVertex} from './cloud-light.js';
import {renderTarget} from './targets.js';
import * as T from 'three';
import {clamp,smooth} from './world.js';

// A collimated beam crosses a flat air–water boundary. Compute the
// transmission angle and both polarizations once for the whole view.
// Arc glints and the camera Fresnel term still resolve individual facets.
export function airWaterSun(out,sunY,warm=0,storm=0,haze=1){
  const v=clamp(sunY,0,1),n=1.333,t=Math.sqrt(1-(1-v*v)/(n*n));
  const s=(v-n*t)/(v+n*t),p=(t-n*v)/(t+n*v);
  const morning=(1-smooth(.27,.45,v))*(1-.82*warm)*(1-storm)*clamp(haze,0,1);
  return out.set(1/t,.5*(s*s+p*p),morning,1-storm);
}

// The ordinary packed colour attachment still feeds the volumetric pass
// and the water shader. Expose the same render's depth buffer to lit leaves
// and granite for hardware-filtered percentage-closer comparisons.
export function createSunDepth(light,limit,renderer){
  const n=Math.min(limit,light.shadow.mapSize.x);
  light.shadow.mapSize.setScalar(n);
  const depth=new T.DepthTexture(n,n,T.UnsignedIntType);
  depth.compareFunction=T.LessEqualCompare;
  depth.minFilter=depth.magFilter=T.LinearFilter;
  light.shadow.map=renderTarget(renderer,n,n,{
    minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthTexture:depth
  });
  return {value:depth};
}
const filteredSun=/* glsl */`
#include <shadowmap_pars_fragment>
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
uniform highp sampler2DShadow sunlightDepth;
float filteredSunShadow(vec2 size, float intensity, float bias, float radius, vec4 coord) {
  vec3 p=coord.xyz/coord.w;
  p.z+=bias;
  if (any(lessThan(p.xy,vec2(0.))) || any(greaterThan(p,vec3(1.))))return 1.;
  #ifdef SINGLE_PCF
    return mix(1.,texture(sunlightDepth,p-vec3(0.,0.,.00019)),intensity);
  #else
  vec2 f=fract(p.xy*size+.5),w0=2.-f,w1=1.+f;
  // At the grid of texel centers, the PCFSoftShadow kernel is separable.
  // Horizontal weights on taps (-1,0,1,2) are (1-f,1,1,f)/3.
  vec2 a=p.xy+(-f-1.+1./w0)/size;
  vec2 b=p.xy+(1.-f+f/w1)/size;
  float s = (w0.x*w0.y*texture(sunlightDepth,vec3(a,p.z))+
             w1.x*w0.y*texture(sunlightDepth,vec3(b.x,a.y,p.z))+
             w0.x*w1.y*texture(sunlightDepth,vec3(a.x,b.y,p.z))+
             w1.x*w1.y*texture(sunlightDepth,vec3(b,p.z)))/9.;
  return mix(1.,s,intensity);
  #endif
}
// Discard the packed-colour argument before static use analysis. High uses
// all 16 guaranteed fragment samplers and reads the depth attachment only.
#define getShadow(tex,sz,intensity,bias,radius,coord) filteredSunShadow(sz,intensity,bias,radius,coord)
#endif
`;

export function softenSun(shader,texture,single=false,water=false){
  if(texture?.cloud){
    Object.assign(shader.uniforms,texture.cloud.uniforms);
    shader.vertexShader=cloudVertex+shader.vertexShader.replace('#include <project_vertex>',
      'vSunBeam=cloudLight(transformed);\n#include <project_vertex>');
    if(water)shader.vertexShader=shader.vertexShader.replace('#include <fog_vertex>',
      'vSunBeam=cloudLight(world);\n#include <fog_vertex>');
    shader.fragmentShader='varying float vSunBeam;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',`
      #include <lights_fragment_end>
      reflectedLight.directDiffuse*=vSunBeam;
      reflectedLight.directSpecular*=vSunBeam;
      #if NUM_DIR_LIGHTS > 0
        directLight.color*=vSunBeam;
      #endif`);
  }else if(water)shader.fragmentShader='#define vSunBeam 1.\n'+shader.fragmentShader;
  if(!texture)return;
  shader.uniforms.sunlightDepth=texture;
  shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',
    (single?'#define SINGLE_PCF\n':'')+filteredSun);
}
