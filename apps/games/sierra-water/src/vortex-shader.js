// The drain is a deformation of the same lake that carries the wind waves,
// so the working reflection, depth, light, refraction and shore clipping
// all see the funnel. No second translucent disk or screen-space cutout.
export const sinkUniforms=/* glsl */`
#ifdef RESERVOIR
  uniform vec4 intakeEye; // centre, pressure head, radial dilation
  uniform vec2 intake; // integral of strength, instantaneous strength
#endif
`;
export const sinkVertex=/* glsl */`
#ifdef RESERVOIR
  float drawdown(vec2 p) {
    float d2=dot(p,p);
    float r=sqrt(max(.00001,d2));
    float t=intake.x;
    float a=atan(p.y,p.x+.00001);
    float neck=smoothstep(.14,1.5,r);
    // Two travelling disturbances march inward. They perturb the
    // waterline and the gradient that the sky and reflected shore see.
    float s=a+2.42*log(.65+r)-.75*t;
    float warp=sin(2.*s+.71*sin(.71*r+t))*.041
             +sin(3.*s-.41*r+.26*t)*.027+.023*sin(5.*s-.62*t);
    float r2=d2*(1.+2.*neck*warp);
    float v=r2/2.43;
    float depth=.67/(1.+r2/12.25)+.33/(1.+v*v*v);
    float swell=sin(4.*s+.36*r+.61*t)*.65+sin(7.*s-1.41*r-1.22*t)*.35;
    float ridge=sin(3.*a+3.9*r+4.8*t+1.3*sin(s-.3*t)+1.8*sin(a+1.5*r+.7*t));
    return (1.-smoothstep(11.,20.,r))*
      (-depth*intakeEye.z+intake.y*neck*(.117*swell+.029*ridge)/(1.+.009*d2));
  }
  void pullSurface(inout vec3 world,inout vec3 plane) {
    if(intake.y<=0.)return;
    vec2 p=(world.xz-intakeEye.xy)/intakeEye.w;
    float d=dot(p,p);
    if(d>=400.)return;
    const vec2 eps=vec2(.024,0.);
    float y=drawdown(p);
    vec2 grad=vec2(drawdown(p+eps)-drawdown(p-eps),drawdown(p+eps.yx)-drawdown(p-eps.yx))/(2.*intakeEye.w*eps.x);
    world.y+=y;
    plane=normalize(plane-plane.y*vec3(grad.x,0.,grad.y));
  }
#endif
`;
export const sinkFragment=/* glsl */`
#ifdef RESERVOIR
  uniform vec4 foldPose; // xz, unit heading divided by hull length
  vec4 sprayHere;
  vec3 foldContact(vec3 water){
    vec2 delta=vWorld.xz-foldPose.xy;
    if(dot(delta,delta)>2.6||dot(foldPose.zw,foldPose.zw)<.01)return water;
    float s=dot(delta,foldPose.zw);
    float b=abs(dot(delta,vec2(foldPose.w,-foldPose.z)));
    // The paper drifts with the current. It parts the scum along the
    // folds and casts a contact shadow, with very little bow wave.
    float edge=b+.37*abs(s);
    float shade=1.-smoothstep(.105,.238,edge);
    float line=1.-smoothstep(.003,.032,abs(edge-.149));
    float capillary=line*(1.-smoothstep(.23,.397,abs(s)));
    return mix(water*(1.-.63*shade),vec3(.45,.71,.68),.27*capillary);
  }
  float airWell, rimLight;
  vec2 turnParcel(vec2 p, float d){
    float a=27.4*d/(dot(p,p)+4.35);
    vec2 q=vec2(sin(a),cos(a));
    return mat2(q.y,-q.x,q.x,q.y)*p*(1.+.303*a);
  }
  // Two short backward traces. The next trace takes over before the
  // inner wall could stretch a texel into a complete circle.
  void intakeFilm(){
    sprayHere=vec4(0.);
    airWell=0.;rimLight=0.;
    if(intake.y<=0.)return;
    vec2 p=(vWorld.xz-intakeEye.xy)/intakeEye.w;
    float d=dot(p,p);
    if(d>=400.)return;
    float r=sqrt(max(.00001,d)),t=intake.x;
    float theta=atan(p.y,p.x+.00001);
    vec2 e=p/r;
    vec2 side=vec2(-e.y,e.x);
    float wet=intake.y*(1.-smoothstep(11.,20.,r));
    float beat=fract(t*1.16);
    float k=smoothstep(0.,1.,abs(2.*beat-1.));
    vec2 u=turnParcel(p,(beat-.5)*.862);
    vec2 v=turnParcel(p,(fract(beat+.5)-.5)*.862);
    vec4 belt=mix(texture2D(atlas,.086*u),texture2D(atlas,.086*v),k);
    vec4 film=mix(texture2D(atlas,.31*u),texture2D(atlas,.31*v),k);
    vec3 grains=mix(texture2D(frothMap,.28*u+.028*belt.rg).rgb,
                    texture2D(frothMap,.28*v+.028*belt.rg).rgb,k);
    vec3 lacuna=mix(texture2D(frothMap,1.27*u+.076*film.rg).rgb,
                    texture2D(frothMap,1.27*v+.076*film.rg).rgb,k);
    // Material coordinate along the spiral, distorted by the inflow.
    // A short wave remains legible in the foam as the flow accelerates.
    float roll=theta+2.42*log(.65+r)-.75*t;
    // In the converging sheet the streamline label and radius potential
    // are constant along a parcel. Wrap the angle as a vector so no
    // phase or derivatives jump at the negative x axis.
    float logR=log(max(.22,r));
    float parcel=theta+3.3012*logR;
    float sink=.5*d+4.35*logR+8.3*t;
    vec2 axis=vec2(cos(parcel),sin(parcel));
    vec4 lace=texture2D(atlas,axis*.29+sink*vec2(.0047,.0018));
    vec4 train=texture2D(atlas,axis*.68+sink*vec2(-.005,.0031)+.06*lace.rg);
    vec3 thread=texture2D(frothMap,axis*.68+sink*vec2(.018,.0084)+.06*train.gr).rgb;
    float flow=.56*(lace.b-.5)+.28*(train.b-.5)+.1*(thread.r-.5);

    float rough=(belt.b-.5)*1.09+(film.b-.5)*.64+(grains.g-.5)*.46;
    float a=roll+.24*rough+.39*flow+.105*sin(1.3*r-1.4*t+theta)+.22*sin(roll+.4*t);
    float comb=.50*sin(3.*a+.72*sin(2.*a+1.4*t))
              +.27*sin(6.*a-.48*t+.53*sin(r*.81-t))
              +.19*sin(11.*a+.81*r-2.1*t)+.14*cos(2.*a-1.2*t);
    float draw=1.-smoothstep(1.8,10.3,r);
    float strap=smoothstep(.17,.79,comb+.69*rough);
    float ridges=sin(21.*a+1.37*r-.36*t)+.57*sin(27.*a+.84*t);
    float lip=1.-smoothstep(2.,4.8,r+comb*.46);
    float flecks=dot(grains-.5,vec3(.47,.73,.42))+dot(lacuna-.5,vec3(.47,.82,.61));
    float radial=1.-smoothstep(4.,13.,r);
    float mottle=1.15*flow+.54*rough;
    float streakFlow=(sin(27.*parcel+9.3*flow+.033*sink)+.61*sin(18.*parcel+2.4*flow+.071*sink))*.5;
    float bands=.31*strap+.24*comb+.046*ridges+.27*draw+.155*lip+
                .55*mottle+.105*streakFlow+.05*radial;
    float bubbles=smoothstep(.36,1.04,bands+.59*flecks);
    float streak=smoothstep(.50,1.05,bands+.065*ridges+.32*flecks+.06*streakFlow);
    float wisps=smoothstep(.17,.70,.75*mottle+.12*streakFlow+.10*(thread.r-.5)+.16*draw+.15*strap);
    float packedFoam=clamp(.80*bubbles+.51*streak+.32*wisps+.061*strap,0.,.95);
    // The tongue closes over the central cavity. Near-vertical
    // reflections on the wall see the opposing water rather than sky.
    float inner=r+(.27*comb+.28*rough)*smoothstep(.12,1.28,r);
    airWell=smoothstep(.13,.92,intake.y)*(1.-smoothstep(1.12,3.24,inner));
    rimLight=clamp(.59+.43*flecks+.38*rough+.15*comb+.43*flow,.14,1.08);
    float curl=sin(15.*a+2.15*r+.7*t+rough);
    vec2 flowNormal=(belt.rg-.5)*.39+(film.rg-.5)*.29+e*(.073*curl+.13*rough+.056*streakFlow)+side*(.056*comb);
    sprayHere.xy=wet*flowNormal*(.58+.94*draw);
    sprayHere.z=packedFoam*wet*smoothstep(.64,1.73,inner);
    sprayHere.w=wet*clamp(.61*draw+.36*strap+.16*rough,0.,1.);
  }
  vec3 shadeIntake(vec3 base){
    if(intake.y<=0.)return base;
    float sunlit=max(0.,dot(normalize(vPlane),sunDir));
    float glow=clamp(.21+.84*vLight*sunlit,.17,1.1);
    vec3 suspended=vec3(.046,.234,.232)*glow;
    vec3 body=mix(base,suspended,.46*sprayHere.w);
    body=mix(body,vec3(.0024,.011,.015)+.13*suspended*rimLight,airWell*.968);
    vec3 foam=mix(vec3(.14,.24,.275),vec3(.96,1.17,1.22),glow);
    foam*=rimLight*(1.-.84*airWell);
    return mix(body,foam,sprayHere.z);
  }
#endif
`;
