// Receiver-space caustics for the same two slope fields as the surface.
// For sun L the flat-interface ray rises along r = eta * L.xz / cos(t).
// Its derivative with respect to normal slope is
// (1 - eta * L.y / cos(t)) * (I + r r^T).
export const causticGLSL=/* glsl */`
  vec2 focusProjection(vec2 n,vec2 r){return n+r*dot(n,r);}
  float bedFocus(sampler2D swellMap,vec2 p,float invPeriod,float h,
                 float force,vec3 L,float direct,out vec2 entry){
    float invCos=.7502*inversesqrt(.43720+.56280*L.y*L.y);
    vec2 r=L.xz*invCos;
    vec2 px=dFdx(p)*invPeriod,pz=dFdy(p)*invPeriod;
    float hx=dFdx(h)*invPeriod,hz=dFdy(h)*invPeriod;
    vec2 dx=px+hx*r,dz=pz+hz*r;
    // Account for the orientation of the bed. On a steep back slope
    // a bright filament otherwise stretches along the entire rock face.
    float areaXZ=px.x*pz.y-px.y*pz.x;
    float footprint=dx.x*dz.y-dx.y*dz.x;
    vec2 rise=px*hz-pz*hx;
    #ifdef BED_PIXEL
      // A folded eye ray can map neighbouring pixels onto almost the same
      // part of the bed. An oriented area smaller than the depth sample
      // cannot reliably tell which way that patch faces. Blend towards a
      // level patch over one projected terrain sample. Retain the actual
      // rise so a steep rock face can still turn away from the sun.
      float pitch=bedPixel(h)*invPeriod;
      float support=1.31*pitch*pitch;
      float side=areaXZ*inversesqrt(max(1.e-21,areaXZ*areaXZ+support*support));
      float width=abs(areaXZ)+support;
      float cosine=(width+side*(footprint-areaXZ))*inversesqrt(max(1.e-21,width*width+dot(rise,rise)));
    #else
      float cosine=sign(areaXZ)*footprint*inversesqrt(max(1.e-21,areaXZ*areaXZ+dot(rise,rise)));
    #endif
    float pixel=max(dot(dx,dx),dot(dz,dz));
    float n=float(textureSize(swellMap,0).x);
    float lod=max(0.,.5*log2(max(.001,n*n*pixel)));
    float visible=direct*smoothstep(.115,.77,cosine)*smoothstep(.023,.309,h)*(1.-smoothstep(1.92,4.78,h))
                 *(1.-smoothstep(.4,2.86,lod));
    vec2 still=p+r*h;
    entry=still;
    if(visible<.002||force<=0.)return 1.;
    // The FFT encodes slopes at 2.2 times their physical scale. Resolve
    // most of that energy and leave the capillary tail to diffuse light.
    float strength=.412*force;
    float travel=strength*min(h,1.63)*(1.-L.y*invCos);
    // Find the source of the ray arriving at p. The long wave steers
    // the path. Transport the short band by the same drift as surfaceWind
    // and limit its fixed-point correction near folds to about 4 cm.
    vec2 band=invPeriod<.3?vec2(1./26.4,.16):vec2(1./7.2,.082);
    #ifdef SOLAR_SHOAL
      // Use the same refracted primary field and its slope transform as
      // the visible lake. The transverse carrier stays in world space.
      vec4 chart=solarShoal(still);
      float lake=smoothstep(158.,172.,p.y)*(1.-step(.3,invPeriod));
      float primary=max(1.055*lake,lod-1.98);
      vec2 m=textureLod(swellMap,(still+chart.x*windBearing)*band.x,primary).rg-.5;
      m=(m+dot(m,windBearing)*chart.yz)*chart.w;
    #else
      vec2 m=textureLod(swellMap,still*band.x,max(0.,lod-1.98)).rg-.5;
    #endif
    vec2 slow=travel*focusProjection(m,r);
    vec2 q=still+slow+band.y*m;
    vec2 n0=textureLod(swellMap,q*invPeriod,lod).ba-.5;
    vec2 shift=travel*focusProjection(n0,r);
    vec2 fast=.545*shift*inversesqrt(1.+164.*dot(shift,shift));
    // Follow the same physical entry for the hull shadow. The short
    // texture's advection (band.y*m) does not move the ray in space.
    entry+=(slow+fast)*smoothstep(.002,.035,visible);
    q=(q+fast)*invPeriod;
    // Centred differences about the source. Increase the illuminated
    // footprint with depth to damp flicker from unresolved short waves.
    float span=.058+.011*min(2.,h);
    #ifdef SOLAR_SHOAL
      // Scale the footprint by projected lateral travel. The same wind
      // creates wider paths in a deeper column and at lower sun angles.
      span=mix(span,.052+.126*travel,lake);
    #endif
    vec2 e=vec2(span*invPeriod,0.);
    vec2 x=textureLod(swellMap,q+e,lod).ba-textureLod(swellMap,q-e,lod).ba;
    vec2 z=textureLod(swellMap,q+e.yx,lod).ba-textureLod(swellMap,q-e.yx,lod).ba;
    float power=.5*travel/span;
    vec2 a=power*focusProjection(x,r),b=power*focusProjection(z,r);
    // A sloping interface changes both the incident flux and the drop
    // to the bed. Retain the resolved part of that first-order tilt.
    vec2 N=.425*strength*(m+n0);
    a-=r*N.x;
    b-=r*N.y;
    float trace=a.x+b.y;
    float J=1.-trace+a.x*b.y-a.y*b.x;
    float flux=1.+clamp(dot(N,L.xz)/max(.25,L.y),-.4,.47);
    float strain=dot(a,a)+dot(b,b);
    float stretch=2.-2.*trace+strain;
    #ifdef SOLAR_SHOAL
      // Spread the projected patch by the unresolved part of the normal
      // field. For A = I - [a,b], det(A A^T + v I) measures its squared
      // area. Retain extra width for strongly distorted, unresolved folds.
      float opening=1.;
      if(lake>0.){
        float sigma=.377+.12*travel+.052*lod;
        float v=sigma*sigma;
        opening=(1.+v)*inversesqrt(J*J+v*(stretch+v+.35*strain));
        if(lake>=1.)return mix(1.,flux*opening,visible);
      }
    #endif
    // For the projected patch A = I - [a,b], regularise the focal
    // area with det(A^T A + variance I). A stretched fold is dimmer
    // than a point focus. Subtract the flat response and bound the
    // peak for the single resolved path, even when both axes collapse.
    float scatter=.176+.052*lod;
    float variance=scatter*scatter;

    float fold=variance/(variance*(stretch+variance+.42)+J*J)
              -variance/(variance*(2.42+variance)+1.);
    float diffuse=trace*inversesqrt(1.+trace*trace);
    float local=1.+.515*diffuse+2.22*fold;
    #ifdef SOLAR_SHOAL
      local=mix(local,opening,lake);
    #endif
    return mix(1.,flux*local,visible);
  }
  float bedFocus(sampler2D swellMap,vec2 p,float invPeriod,float h,
                 float force,vec3 L,float direct){
    vec2 entry;
    return bedFocus(swellMap,p,invPeriod,h,force,L,direct,entry);
  }
`;
