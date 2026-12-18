// Scattering by the two transported gas populations. The ray terminates
// at the visible interface or solid surface, even inside a breaking wave.
// A second path through the volume is available to internally reflected
// rays, with the same packed surface normal used at Granite Falls.
import {rapidPort,rapidAtlas} from './rapid-volume.js';
export const rapidOptics=/* glsl */`
  ${rapidPort}
  ${rapidAtlas}
  uniform highp sampler3D plumeNoise;
  vec3 rollTrace(vec3 p,vec3 velocity,float dense){
    const mat3 frame=mat3(.8,.48,.36,-.6,.64,.48,0.,-.6,.8);
    vec3 q=frame*p*.227;
    vec2 age=clock*2.13+dot(p,vec3(.0415,-.053,.021))+vec2(0.,.5);
    vec2 phase=fract(age);
    vec3 shift=(frame*velocity)*(.227/(2.13+dot(velocity,vec3(.0415,-.053,.021))));
    vec3 stride=vec3(.231,.413,.677);
    vec3 a=q+(.5-phase.x)*shift+fract(floor(age.x)*stride);
    vec3 b=q+(.5-phase.y)*shift+fract(floor(age.y)*stride)+vec3(.423,.295,.833);
    float k=smoothstep(.0,.5,abs(.5-phase.x));
    float gain=inversesqrt(1.-2.*k*(1.-k));
    vec3 coarse=gain*(mix(textureLod(plumeNoise,a,0.).rgb,textureLod(plumeNoise,b,0.).rgb,k)-.5);
    #ifndef ECONOMY
      if(dense>.009){
        vec3 warp=.021*coarse.zxy;
        vec4 f=textureLod(plumeNoise,(a+warp)*5.34,0.);
        vec4 g=textureLod(plumeNoise,(b+warp)*5.34,0.);
        vec4 fine=gain*(mix(f,g,k)-.5);
        coarse.rg+=vec2(.37,.55)*fine.rg;
        coarse.b=.65*coarse.b+.64*fine.b+1.29*fine.a;
      }
    #endif
    return coarse;
  }
  vec4 bubblesAlongRay(vec3 origin,vec3 dir,float depth,float entry,float direct){
    #ifdef ECONOMY
      const int n=9;
    #else
      const int n=16;
    #endif
    float travel=min(depth,6.6);
    float through=1.;
    vec3 radiance=vec3(0.);
    // Quadrature grows coarser with distance. Short steps at the eye
    // stop a band of dense air from popping through the spherical port.
    for(int i=0;i<n;i++){
      float u=float(i)/float(n);
      float t=travel*u*(.42+.58*u);
      float ds=(travel/float(n))*(.42+1.16*(u+.5/float(n)));
      t+=ds*.5;
      vec3 p=origin+dir*t;
      vec2 uv=rapidUV(p.xz);
      float r=max(abs(uv.x-.5),abs(uv.y-.5));
      if(r>.499)break;
      float height=p.y-rapidDatum(p.z);
      if(height>airRoof||height<airRoof-airSpan)continue;
      vec2 gas=rapidLoad(uv,height);
      float density=dot(gas,vec2(1.18,.74));
      if(density<.00013)continue;
      vec4 water=textureLod(rapidWater,uv,0.);
      vec4 top=textureLod(rapidTop,uv,0.);
      float dip=max(0.,(top.r-.5)*4.-height);
      vec2 advect=(water.xy-.5)*20.;
      float down=(1.82+.86*water.a)*water.b*exp(-1.94*dip);
      float slip=.058+.172*gas.g/max(.001,gas.r+gas.g);
      vec3 drift=vec3(advect.x,slip-down-.089*advect.y,advect.y);
      vec3 roll=rollTrace(p,drift,density);
      float dense=smoothstep(.031,.34,density);
      float clusters=(.086+smoothstep(-.113,.123,roll.x+.091*dense-.035))*
                      exp2(clamp(5.38*roll.g,-2.4,1.26));
      float rate=3.38*density*clusters*(1.-smoothstep(.353,.5,r));
      float trapped=1.-exp(-ds*rate);
      float shape=clamp(1.+3.61*roll.b-1.14*roll.g,.22,2.28);
      vec3 flux=vec3(.006,.031,.029)+vec3(.785,.952,.923)*
                (.132+.427*dense)*exp(-dip*1.23)*shape*(.83+.44*direct);
      vec3 transport=exp(-vec3(.29,.168,.152)*t);
      radiance+=through*trapped*mix(vec3(.006,.083,.097),flux,transport);
      through*=1.-trapped;
      if(through<.014)break;
    }
    return vec4(radiance*(.21+.79*light),through);
  }
`;
