import * as T from 'three';
import {ZMIN,ZMAX,center,width,level,smooth} from './world.js';

// A small world-to-river lookup for rays that land away from the receiver.
// The third layer of the existing flow texture carries depth and flood rise.
export function returnSections(){
  const n=2*(ZMAX-ZMIN),data=new Uint16Array(n*4);
  for(let i=0;i<n;i++){
    const z=ZMIN+(i+.5)*.5;
    data[4*i]=T.DataUtils.toHalfFloat(center(z));
    data[4*i+1]=T.DataUtils.toHalfFloat(width(z));
    data[4*i+2]=T.DataUtils.toHalfFloat(level(z));
    data[4*i+3]=T.DataUtils.toHalfFloat(level(z+.5)-level(z-.5));
  }
  const texture=new T.DataTexture(data,1,n,T.RGBAFormat,T.HalfFloatType);
  texture.magFilter=texture.minFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Mean contribution of unresolved paths. A low sun allows several
// tilted facets to illuminate the same surface. At very shallow angles
// neighbouring crests hide those facets. Fit to the forward ray check
// in tools/return-bench.mjs. Evaluate once per frame for all receivers.
export function returnWind(out,force,solarY){
  const spread=.075*force/Math.max(.105,solarY);
  const overlap=.72*smooth(.085,.23,spread)*(1-smooth(.39,.66,spread))*smooth(.15,.26,solarY);
  return out.set(force,1+overlap-.565*smooth(.62,1.04,spread));
}

export function coupleReturn(ctx,water){
  const maps=ctx.landscape?.maps;
  if(!maps?.sunlightDepth?.cloud||ctx.low||!water.windHeight.value)return;
  Object.assign(maps,{
    lightReach:{value:returnSections()},lightFlow:water.channel,
    lightSurface:water.windMap,lightWind:{value:new T.Vector2(1,1)},
    lightDir:water.sunDir,sunWater:water.sunWater
  });
}

// A small tilt of the normal m changes the reflected horizontal travel
// per unit rise by 2 (I + rrᵀ) m, r = L.xz / L.y. A positive tilt is a
// *negative* height gradient in our two spectrum bands.
export const footprintGLSL=/* glsl */`
  vec2 reflectedTilt(vec2 m,vec2 r){
    return m+r*dot(r,m);
  }
  float returnFocus(vec2 n,vec2 sx,vec2 sz,vec2 r,float h,float variance) {
    // Horizontal footprint at fixed receiver height. The changing
    // distance above the tilted reflecting patch contributes -r nᵀ.
    vec2 a=vec2(1.,0.)+2.*h*reflectedTilt(sx,r)-r*n.x;
    vec2 b=vec2(0.,1.)+2.*h*reflectedTilt(sz,r)-r*n.y;
    float area=a.x*b.y-a.y*b.x;
    // det(JᵀJ + blur² I) keeps a one-dimensional fold distinct from
    // a point focus. Normalize the flat-water limit to exactly one.
    float v=variance;
    float inv=(1.+v)*inversesqrt(area*area+v*(dot(a,a)+dot(b,b)+v));
    return min(5.5,inv);
  }
`;

export const reflectedLightGLSL=/* glsl */`
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && NUM_DIR_LIGHTS > 0
  uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
  uniform sampler2D lightSurface,lightReach;
  uniform highp sampler2DArray lightFlow;
  uniform vec2 lightWind;
  uniform vec3 lightDir;
  uniform vec4 sunWater;

  ${footprintGLSL}

  // Four corner samples of a projected footprint give its mean and
  // both directional gradients. The axes follow and cross the solar ray.
  vec2 wavePatch(vec2 p,vec2 along,vec2 across,vec2 span,
                 float lod,out vec2 da,out vec2 db){
    vec2 a=along*span.x,b=across*span.y;
    vec2 h=textureLod(lightSurface,(p+a+b)/5.82,lod).ba;
    vec2 j=textureLod(lightSurface,(p+a-b)/5.82,lod).ba;
    vec2 k=textureLod(lightSurface,(p-a+b)/5.82,lod).ba;
    vec2 l=textureLod(lightSurface,(p-a-b)/5.82,lod).ba;
    da=(h+j-k-l)*(.25/span.x);
    db=(h-j+k-l)*(.25/span.y);
    return .25*(h+j+k+l)-.5;
  }

  float riverReturn(vec3 p,vec3 wall,float height,bool receiver){
    // Take derivatives before the near-shore branch. The smaller the
    // projected source on the water, the finer the resolved normal field.
    vec3 L=lightDir;
    float lightForce=lightWind.x;
    vec2 r=L.xz/max(.105,L.y);
    vec2 q=p.xz+r*height;
    vec2 dx=dFdx(q),dz=dFdy(q);
    float pixel2=max(dot(dx,dx),dot(dz,dz));
    float d2=dot(p-cameraPosition,p-cameraPosition);
    float facing=dot(wall,vec3(L.x,-L.y,L.z));
    if(!receiver||height<.015||height>1.86||facing<-.11||d2>1600.||sunWater.w<.01||
       abs(p.z+36.)<4.||p.z< -190.||p.z>249.||pixel2>.104)return 0.;

    float slant=height/max(.105,L.y);
    // A finite angular spread subtends h/cos(theta)^2 along the
    // projected ray and h/cos(theta) across it. Include the wider
    // spread of unresolved ripples as well as the solar disc.
    vec2 along=normalize(L.xz+vec2(1.e-5,0.));
    vec2 across=vec2(-along.y,along.x);
    vec2 radius=vec2(1./max(.105,L.y),1.)*(.00465+.0095*lightForce)*slant;
    vec2 area=vec2(pixel2)+radius*radius;
    float pitch=5.82/float(textureSize(lightSurface,0).x);
    float lod=.5*log2(1.74+(.46*area.x+.54*area.y)/(pitch*pitch));
    vec2 ta,tb;
    float span=sqrt(.027+.61*area.x);
    // Long waves project most strongly in the plane of incidence.
    vec2 capW=along*span;
    vec2 fore=textureLod(lightSurface,(q+capW)/26.4,max(.0,lod-1.77)).rg-.5;
    vec2 aft=textureLod(lightSurface,(q-capW)/26.4,max(.0,lod-1.77)).rg-.5;
    vec2 longWave=(fore+aft)*.5;
    vec2 da=(fore-aft)*(.5/span);
    float amplitude=.41*lightForce;
    // Back-project through a low-pass version of the longer waves.
    // The footprint grows along the direction of a low sun.
    vec2 drift=2.*height*amplitude*reflectedTilt(longWave,r);
    q-=drift*inversesqrt(1.+6.25*dot(drift,drift));

    float row=(q.y-(${ZMIN}.))/${ZMAX-ZMIN}.;
    vec4 section=textureLod(lightReach,vec2(.5,row),0.).rgba;
    float col=.5+.5*(q.x-section.x)/section.y;
    float bank=(1.-abs(2.*col-1.))*section.y;
    if(bank<=0.)return 0.;
    vec4 lake=textureLod(lightFlow,vec3(col,row,2.),0.);
    float h=p.y-section.z-lake.a;
    float wet=smoothstep(.04,.26,lake.g)*(1.-smoothstep(.065,.47,lake.r));
    wet*=smoothstep(.0,.52,bank)*smoothstep(.015,.113,h)*(1.-smoothstep(1.08,1.86,h));
    wet*=1.-smoothstep(.034,.18,abs(section.w));
    if(wet<=.002)return 0.;
    q+=r*(h-height);

    // Test the solar segment at the water, independent of whether
    // direct sun reaches the rock. Use the actual clipped shadow map.
    vec4 hit=directionalShadowMatrix[0]*vec4(q.x,p.y-h,q.y,1.);
    vec3 uv=hit.xyz/hit.w;
    if(any(lessThan(uv,vec3(0.)))||any(greaterThan(uv,vec3(1.))))return 0.;
    float direct=texture(sunlightDepth,uv-vec3(0.,0.,.00012));
    if(direct<.002)return 0.;

    vec2 cap=sqrt(vec2(.00118)+.43*area);
    vec2 shortWave=wavePatch(q+.16*longWave,along,across,cap,lod,ta,tb);
    vec2 n=amplitude*(longWave+shortWave);
    vec2 D=amplitude*(da+ta);
    vec2 C=amplitude*tb;
    vec2 sx=D*along.x+C*across.x;
    vec2 sz=D*along.y+C*across.y;
    // Add the variance of the projected pixel's box filter. This
    // softens a fold before its width falls below a single pixel.
    float spread=.18+.041*lod;
    float variance=spread*spread+pixel2/(12.*cap.y*cap.y);
    float concentration=returnFocus(n,sx,sz,r,h,variance);
    vec3 N=normalize(vec3(n.x,1.,n.y));
    vec3 ray=reflect(-L,N);
    float projection=max(0.,-dot(ray,wall))*smoothstep(.005,.132,ray.y);
    float cosine=clamp(dot(N,L),.0,1.);
    float t=sqrt(.43722+.56278*cosine*cosine);
    float rs=(cosine-1.333*t)/(cosine+1.333*t);
    float rp=(t-1.333*cosine)/(t+1.333*cosine);
    float fresnel=.5*(rs*rs+rp*rp);
    float ratio=clamp((L.y+dot(L.xz,n))/max(.08,ray.y),.55,1.78);
    // The number of unresolved return paths grows near grazing.
    // Transfer their share to the flat-water background irradiance.
    float fold=slant*lightForce/max(.105,L.y);
    float share=.91*inversesqrt(1.+.196*fold);
    // A single return overestimates the first fold. Preserve narrow
    // highlights and ease off if a large pixel has already blurred it.
    float bias=.32*smoothstep(.12,.90,fold)*(1.-smoothstep(1.45,4.2,fold));
    float resolved=1.-bias*(1.75-.65*sqrt(concentration))*spread*spread/variance;
    float focus=mix(lightWind.y*sunWater.y,resolved*ratio*fresnel*concentration,
                    share*(1.-smoothstep(1.8,3.7,lod)));
    float range=(1.-smoothstep(400.,1600.,d2))*(1.-smoothstep(.023,.104,pixel2));
    return projection*focus*direct*wet*range*sunWater.w;
  }
  #endif
`;
