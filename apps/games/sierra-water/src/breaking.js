import {fallImpacts} from './landings.js';

// Use the same landings as the airborne spray. The ledge feeds the two
// secondary falls and does not inject any foam into the pool itself.
const landings=fallImpacts.filter(hit=>hit.y<2).map(({x,z,rx,rz,strength})=>
  `poolFan(p-vec2(${x.toFixed(3)},${z.toFixed(3)}),vec2(${rx.toFixed(3)},${rz.toFixed(3)}),${strength.toFixed(3)})`
).join('+\n      ');

export const breakingGLSL=/* glsl */`
  // The front face steepens, then collapses. Keep the standing wave
  // underneath the moving breakers translucent between bursts.
  float spilling(float downslope,float rate,float gust) {
    return smoothstep(-.074,.207,downslope-.19*rate+.23*(gust-.5));
  }

  // Surface return flow (m/s), foam source, and aerated footprint. The
  // upwelling at the foot spreads sideways as it moves out into the pool.
  vec4 poolFan(vec2 d,vec2 radius,float force) {
    float reach=max(d.y,0.);
    float across=d.x/(radius.x+.57+.23*reach);
    float along=d.y/(radius.y+1.11);
    float source=1.-smoothstep(.15,1.28,across*across+along*along);
    float tail=1.-smoothstep(.03,1.,.76*across*across+.0118*reach*reach);
    float boil=tail*smoothstep(-1.25,.27,d.y);
    vec2 push=vec2(1.96*across,.83+.41*reach)*boil;
    return (.47+.53*force)*vec4(push,source,boil);
  }
  vec4 plungePool(vec2 st,float rise,vec3 eddy) {
    if(st.y< -34.4||st.y> -18.)return vec4(0.);
    vec2 p=st+(eddy.rb-.5)*vec2(.87,1.33);
    p.y-=.56*rise;
    vec4 fan=${landings};
    fan.xy/=max(1.,fan.w);
    fan.zw=min(fan.zw,vec2(1.));
    return fan*smoothstep(-34.4,-33.7,st.y);
  }
`;
