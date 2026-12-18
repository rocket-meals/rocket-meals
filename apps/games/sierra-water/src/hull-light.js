// Project the hull, deck and seated figure onto the water or the bottom.
// In water the incoming sunlight bends towards the vertical, so the bottom
// shadow shifts by far less than an air-only projection at the same depth.
// The postprocess and the above-water material share this approximation.
export const hullLightGLSL=/* glsl */`
  vec2 localBoat(vec2 d){
    return vec2(dot(d,vec2(hullPose.w,-hullPose.z)),dot(d,hullPose.zw));
  }
  float boatShade(vec2 p,vec3 light,float h){
    if(hullPose.x>1.e4 || dot(p,p)>144.)return 0.;
    vec2 l=localBoat(light.xz)/max(.10,light.y);
    // Look for the nearest intercept anywhere between the chine and the
    // rail. Distance to the rounded deck is measured along its short axis.
    vec2 scale=motor?vec2(1.,.376):vec2(1.,.236);
    vec2 q=p*scale, ray=l*scale;
    float t=clamp(-dot(q,ray)/max(.001,dot(ray,ray)),0.,motor?.342:.158);
    vec2 deck=q+ray*t;
    float span=motor?.771:.337;
    float soft=.078+.151*h;
    float d=length(deck);
    if(motor)d=mix(d,max(abs(deck.x),abs(deck.y)),.56*smoothstep(.0,.478,-deck.y));
    float shadow=1.-smoothstep(span-soft,span+soft,d);
    vec2 seat=p+(motor?vec2(.274,.329):vec2(0.,.105));
    float y=clamp(-dot(seat,l)/max(.01,dot(l,l)),.19,motor?1.0:.89);
    float r=mix(.217,.125,smoothstep(.62,.87,y));
    // Short waves widen the penumbra under water. The thin head and
    // shoulders lose contrast before the hull does at oblique incidence.
    float blur=soft+.075*y;
    float figure=1.-smoothstep(r-blur,r+blur,length(seat+l*y));
    float scatter=1.-.72*smoothstep(.04,1.77,h);
    return max(shadow,figure*scatter*(1.-.33*smoothstep(.47,.95,y)));
  }
  float entryShade(vec2 source,vec3 light,float h){
    if(h<.012)return 0.;
    return boatShade(localBoat(source-hullPose.xy),light,h)*smoothstep(.012,.106,h);
  }
  // The moving Economy path has no resolved solar ray.
  float bottomShade(vec2 point,vec3 light,float h,vec2 slope){
    vec2 offset=point-hullPose.xy;
    if(hullPose.x>1.e4 || dot(offset,offset)>324. || h<.012)return 0.;
    // For a level interface the tangent is sin(theta_water)/cos(theta_water).
    // Include a bounded shift for the sloping facet at the ray's entry.
    vec2 bend=light.xz*.7502*inversesqrt(.43720+.56280*light.y*light.y);
    offset+=h*(bend+.49*clamp(slope,vec2(-.28),vec2(.28)));
    return boatShade(localBoat(offset),light,h)*smoothstep(.012,.106,h);
  }
`;
