import {level,TOE} from './world.js';
import {rapidOptics} from './rapid-optics.js';
import {portClip} from './waterline.js';
import * as T from 'three';
import {portUnpack} from './port-normal.js';
import {aeratedDiveGLSL} from './aerated-dive.js';
import {createPlumeNoise} from './plume-noise.js';

// Trace the gas volume at half width and height. Carry integrated light
// in RGB and the fraction still visible through it in A. The full-res
// lens retains the independent surfaces on either side of the port.
export function createPlumeOptics(pass,target,draw,low,u,rapid=false,noise){
  const fog=target();
  const mesh=pass(`
    uniform highp sampler2D depthMap;
    uniform sampler2D inputColor;
    uniform bool waterline;
    uniform mat4 inversePV;
    uniform vec3 eye,sunDir;
    uniform float surface,clock,light;
    ${rapid?rapidOptics:aeratedDiveGLSL}
    ${portClip}
    #ifdef PORT_NORMAL
      ${portUnpack}
    #endif
    void main(){
      float z=textureLod(depthMap,v,0.).x;
      vec4 hit=inversePV*vec4(2.*v-1.,2.*z-1.,1.);
      vec3 delta=hit.xyz-eye*hit.w;
      vec3 ray=normalize(delta);
      float depth=min(36.,length(delta)/max(.00001,hit.w));
      vec3 at=eye+ray*depth;
      ivec2 size=textureSize(inputColor,0);
      ivec2 p=min(ivec2(v*vec2(size)),size-1);
      float alpha=texelFetch(inputColor,p,0).a;
      #ifndef PORT_NORMAL
        vec3 geo=cross(dFdx(at),dFdy(at));
        geo*=inversesqrt(max(1.e-22,dot(geo,geo)));
      #endif
      if(waterline){
        bool wet=wetRay(alpha,delta,hit.w,eye,surface);
        if(!wet){gl_FragColor=vec4(0.,0.,0.,1.);return;}
      }
      vec3 sun=-refract(-sunDir,vec3(0.,1.,0.),.7502);
      float h=max(.0,surface-eye.y);
      ${rapid?'':`
      // The pool mesh ends at the waterfall. A ray just below that
      // edge can hit dry cliff above the pool and march gas through air.
      // Continue the local pool slope only for these dry upstream hits.
      const float fallSlope=${(level(TOE)-level(TOE+1)).toFixed(5)};
      float rise=ray.y+fallSlope*ray.z;
      if(alpha>=.60&&at.z<${TOE.toFixed(1)}&&eye.z>=${TOE.toFixed(1)}&&h>0.&&rise>.001)
        depth=min(depth,h/rise);
      `}
      vec4 path=bubblesAlongRay(eye,ray,depth,h,max(.0,dot(sun,ray)));
      // The regular reflection map stores opaque geometry. At shallow
      // incidence the underwater plume is reflected above itself too.
      vec3 n=vec3(0.,1.,0.);
      if(alpha<.60){
        #ifdef PORT_NORMAL
          vec3 beam=undersideNormal(alpha);
          ivec2 other=max(p-1,ivec2(0));
          beam+=undersideNormal(texelFetch(inputColor,ivec2(p.x,other.y),0).a);
          beam+=undersideNormal(texelFetch(inputColor,ivec2(other.x,p.y),0).a);
          beam+=undersideNormal(texelFetch(inputColor,other,0).a);
          if(beam.y>.05)n=normalize(beam);
        #else
          if(abs(geo.y)>.54)n=normalize(mix(n,geo*sign(geo.y),.36));
        #endif
      }
      float tir=1.-smoothstep(.55,.701,abs(dot(ray,n)));
      float coat=tir*(1.-smoothstep(2.8,8.,depth));
      if(alpha<.60&&coat>.012){
        vec3 back=reflect(ray,n);
        back.y=-max(.025,abs(back.y));
        float dip=max(.0,surface-at.y);
        vec4 reflected=bubblesAlongRay(at,back,min(12.,3.45/-back.y),dip,max(.0,dot(sun,back)));
        vec3 water=exp(-vec3(.38,.184,.139)*depth);
        path.rgb+=path.a*.89*coat*reflected.rgb*water;
        path.a*=1.-.94*coat*(1.-reflected.a);
      }
      gl_FragColor=path;
    }
  `,{...u,plumeNoise:{value:noise??createPlumeNoise()}});
  mesh.material.name=rapid?'Rapid optics':'Plunge optics';
  if(fog.texture.type===T.HalfFloatType)mesh.material.defines.PORT_NORMAL=1;
  if(low)mesh.material.defines.ECONOMY=1;
  return (width,height)=>{
    const ratio=rapid&&low?.37:.5;
    fog.setSize(Math.ceil(width*ratio),Math.ceil(height*ratio));
    draw(mesh,fog);
    u.plumeMap.value=fog.texture;
  };
}
export const plumeResolveGLSL=/* glsl */`
  uniform bool inPool;
  uniform sampler2D plumeMap;
  vec3 resolvePlume(vec3 color,float z){
    // A small foreground fish must not inherit the entire cloud behind
    // it. Weight four taps by the relative change of inverse eye depth.
    // The near distance cancels even as the camera enters the port.
    vec2 dims=vec2(textureSize(plumeMap,0));
    vec2 p=v*dims-.5;
    vec2 u=(floor(p)+.5)/dims;
    vec2 stepUV=1./dims;
    vec2 b=u+vec2(stepUV.x,0.),c=u+vec2(0.,stepUV.y),d=u+stepUV;
    vec4 hit=vec4(textureLod(depthMap,u,0.).x,textureLod(depthMap,b,0.).x,
                  textureLod(depthMap,c,0.).x,textureLod(depthMap,d,0.).x);
    vec2 f=fract(p);
    vec4 weight=mix(vec4(1.,0.,1.,0.),vec4(0.,1.,0.,1.),f.x)*
                mix(vec4(1.,1.,0.,0.),vec4(0.,0.,1.,1.),f.y);
    vec4 diff=(hit-z)*13./max(vec4(.000001),1.-min(hit,vec4(z)));
    vec4 sq=diff*diff;
    // In fast water an isolated distant ray can escape between two
    // slopes, while all four neighbouring samples reach the opposite
    // face. Their common path still includes the near part of the cloud.
    vec4 preserve=inRapids ? .016*step(hit,vec4(z)) : vec4(0.);
    weight*=max(preserve,1./(1.+sq*sq));
    float sum=dot(weight,vec4(1.));
    vec4 cloud=textureLod(plumeMap,u,0.)*weight.x+textureLod(plumeMap,b,0.)*weight.y+
               textureLod(plumeMap,c,0.)*weight.z+textureLod(plumeMap,d,0.)*weight.w;
    // A very narrow silhouette may have no matching sample.
    return mix(color,(color*cloud.a+cloud.rgb)/max(.0001,sum),smoothstep(.001,inRapids?.012:.042,sum));
  }
`;
