// Short surface rollers. The hydraulic solver sets the standing jump,
// the staggered foam field crowds the lip, and individual lobes spill
// through it. Addresses belong to the channel even as the view moves.
import * as T from 'three';
import {flowGLSL} from './flow-map.js';
import {rollerGLSL} from './rollers.js';
import {renderTarget} from './targets.js';
import {center,width,level,rand,smooth,clamp} from './world.js';

// A pressurised crest advances downstream and the exposed film thickens.
// The two bounded terms and the shorter orbit set the culling envelope.
export const maxRollerShift=.165/Math.sqrt(3.72)+.39*1.64/2.2;

// The craft only feels the broad column. The GPU also knows the thickness,
// rise and instantaneous packing fraction of the fine foam.
export function rollerHead(crest,energy){
  if(crest<=.068||energy<=0)return 0;
  return .42*smooth(0,.54,energy)*smooth(.068,.2,crest)*crest/Math.sqrt(1+5.76*crest*crest);
}

// Shared with the water vertex shader so the two surfaces stay in step.
export const rollerReliefGLSL=/* glsl */`
  float packing(vec4 foam){
    float pulse=clamp(foam.a*.86+foam.b*5.3,-.85,.85);
    return 1.+.36*pulse+.28*clamp((foam.r-.56)*2.4,-.76,.84);
  }
  float breakerHead(float crest,float live){
    return .42*live*smoothstep(.068,.20,crest)*crest*inversesqrt(1.+5.76*crest*crest);
  }
  float rollerRise(float crest,vec4 foam,float live){
    float breaker=smoothstep(.016,.18,crest);
    float head=clamp(foam.b*.70+foam.a*.046+.044*(foam.r-.38),-.063,.074);
    return .69*live*breaker*head+breakerHead(crest,live)*packing(foam);
  }
  // A turbulent front folds on a shorter scale than the hydraulic
  // jump. Reuse the moving eddy forcing from foam.js, filtered to the
  // vertex spacing. Two oblique undulations travel through that front
  // with different phases, leaving the larger wave packets intact.
  vec3 lipFold(sampler2D tile,vec2 at,float time,float crest,vec4 foam,float live,float swell,float ripple){
    float wet=live*smoothstep(.035,.158,crest)*smoothstep(.11,.67,.74*foam.r+.49*foam.g);
    // The downstream 43 cm rows cannot resolve these wavelengths.
    wet*=smoothstep(30.,38.,at.y)*(1.-smoothstep(88.,96.,at.y));
    if(wet<.008)return vec3(0.);
    #ifdef SIMPLE_SHADOW
      // Shorter waves would alias along the half-metre rows in motion.
      // Keep the same speed and use two already filtered texture samples.
      vec2 kx=vec2(4.7,-3.68),kz=vec2(3.62,4.51);
      vec2 phase=at.x*kx+at.y*kz-time*vec2(8.56,10.66)
        +swell*vec2(1.7,-1.46)+ripple*vec2(2.16,1.16);
      vec2 amp=vec2(.033,.026);
      vec2 grad=amp*cos(phase);
      return wet*vec3(dot(grad,kx),dot(grad,kz),dot(amp,sin(phase)));
    #else
    vec4 gust=textureLod(tile,at*vec2(.133,.090)-time*vec2(.059,.282),1.36);
    vec2 kx=vec2(8.8,-6.7),kz=vec2(4.78,7.11);
    vec2 phase=at.x*kx+at.y*kz-time*vec2(11.3,16.8)
      +swell*vec2(2.1,-1.8)+ripple*vec2(3.4,1.7);
    vec2 amp=vec2(.032,.026);
    float rim=smoothstep(.35,.92,.51*foam.r+.35*foam.g+.65*foam.b+.12*foam.a);
    float dz=dot(amp,sin(phase))+.129*(gust.b-.5+.2*(.44-gust.a))+.029-.062*rim;
    // Bound the extra displacement to 8 cm. Approximate the slope
    // within the envelope and apply the same compression derivative.
    float bound=inversesqrt(1.+156.25*dz*dz);
    vec2 grad=amp*cos(phase);
    vec2 slope=vec2(dot(grad,kx),dot(grad,kz))+vec2(.61,.41)*(.5-gust.rg);
    return wet*vec3(slope*bound*bound*bound,dz*bound);
    #endif
  }
  vec2 rollerShift(vec2 slope,float live,vec2 flow,float crest,vec4 foam){
    vec2 orbit=.165*live*slope*inversesqrt(1.+3.72*dot(slope,slope));
    vec2 along=flow*inversesqrt(1.+dot(flow,flow));
    float head=live*max(0.,crest+.08);
    float lunge=clamp(packing(foam)+.28*dot(along,slope),0.,1.64);
    return orbit+.39*lunge*head*inversesqrt(1.+4.84*head*head)*along;
  }
`;

const columns=36,rows=480,spacing=.625,origin=-160,visible=56,margin=4;
const slots=/* glsl */`
  uniform highp sampler2D stations;
  uniform float clock;
  const int count=${columns};
  const float start=${origin.toFixed(1)},pitch=${spacing};
  // Hash a world address and a firing index. Adjacent cells have
  // different turnover times and displacements on every release.
  vec3 dice(uint id){
    uvec3 p=id*uvec3(0x7feb352du,0x846ca68bu,0x9e3779b9u);
    p^=p>>16;
    p*=uvec3(0x846ca68bu,0x9e3779b9u,0x7feb352du);
    return vec3(p^(p>>16))*(1./4294967296.);
  }
  vec3 cycle(ivec2 cell,float before,out float age,out bool rolled,out float life){
    uint id=uint(cell.y*count+cell.x+1);
    vec3 h=dice(id);
    float rate=2.42+.95*h.x;
    life=1./rate;
    float t=clock*rate+h.y;
    // Compare cycle numbers at the two actual clocks. A threshold on
    // age alone can skip or double a release as clock precision falls.
    rolled=floor(before*rate+h.y)!=floor(t);
    age=fract(t);
    return dice(id+uint(floor(t))*11777u);
  }
  vec3 source(ivec2 cell,vec4 station){
    float u=(float(cell.x)+.5)*(2./float(count))-1.;
    return vec3(station.x+.894*station.y*u,station.z,start+(float(cell.y)+.5)*pitch);
  }
`;

const step=/* glsl */`
  ${slots}
  ${flowGLSL}
  ${rollerGLSL}
  ${rollerReliefGLSL}
  uniform highp sampler2D prior,motion,foamHistory,eddy,section;
  uniform sampler2D atlas,riverStage,windHeight;
  uniform vec2 deltaGrid;
  uniform float windForce;
  uniform int first,previousFirst;
  uniform bool rising;
  uniform float elapsed,previousTime;
  layout(location=1) out highp vec4 nextMotion;

  float coating(float crest,vec4 foam,float energy,float ripple,float live){
    float lift=smoothstep(.025,.171,crest)*min(1.,energy)*foam.r
              *(.017+.022*ripple+.015*smoothstep(-.12,.15,foam.a));
    return lift+rollerRise(crest,foam,live);
  }
  float surfaceHead(vec2 q,float wave,float energy,float ripple,float live){
    vec4 h=textureLod(channel,vec3(q*vec2(1.,360./460.),1.),0.);
    vec4 f=textureLod(foamHistory,q,0.);
    float base=mix(h.x,h.z,flowTime)+f.b;
    return base+coating(base+wave,f,energy,ripple,live);
  }
  void main(){
    gl_FragColor=vec4(0.);
    nextMotion=vec4(0.);
    // A small moving window caches world-addressed rows. Reproject the
    // slot into the previous window first, including at a camera cut.
    ivec2 cell=ivec2(gl_FragCoord.xy)+ivec2(0,first-${margin});
    if(cell.y<0||cell.y>=${rows})return;
    ivec2 prev=cell-ivec2(0,previousFirst-${margin});
    float age,life;
    bool rolled;
    vec3 h=cycle(cell,previousTime,age,rolled,life);
    bool birth=prev.y<0||prev.y>=${visible+margin*2}||rolled;
    vec4 last=birth?vec4(0.):texelFetch(prior,prev,0);
    if(!birth&&last.w<=0.)return;
    if(!birth&&elapsed==0.){
      gl_FragColor=last;
      nextMotion=texelFetch(motion,prev,0);
      return;
    }
    vec4 xs=texelFetch(stations,ivec2(0,cell.y),0);
    vec3 root=source(cell,xs);
    vec2 old=birth?vec2(0.):texelFetch(motion,prev,0).xy;
    vec2 offset=birth?(h.xy-.5)*vec2(1.83*xs.y/float(count),pitch):last.xz+elapsed*old;
    vec2 p=root.xz+offset;
    // The section table is nearest filtered. Interpolate with its own
    // derivatives so a drifting roll never snaps to a new simulation row.
    vec2 pixel=1./vec2(textureSize(eddy,0));
    float y=(p.y+200.)/360.;
    vec4 crossSection=texture2D(section,vec2(.5,y));
    vec2 bank=crossSection.xy+crossSection.zw*((fract(y/pixel.y)-.5)*360.*pixel.y);
    float u=(p.x-bank.x)/bank.y;
    if(abs(u)>.93||abs(p.y+36.)<4.)return;
    vec2 q=vec2(.5+.5*u,y);
    vec2 uv=q*vec2(1.,360./460.);
    vec4 hydro=flowAt(uv);
    float speed=length(hydro.xy);
    float energy=smoothstep(.17,.65,hydro.w)*smoothstep(.48,3.1,speed);
    if(energy<.02||loadAt(uv).g<.15)return;
    vec4 foam=texture2D(foamHistory,q);
    // Face-centred velocities and forward divergence in metres.
    vec2 e=texture2D(eddy,q).xy;
    vec2 r=vec2(texture2D(eddy,q+vec2(pixel.x,0.)).r,texture2D(eddy,q+vec2(0.,pixel.y)).g);
    vec2 delta=(r-e)/(pixel*vec2(2.*bank.y,360.));
    float squeeze=-delta.x-delta.y;
    vec2 drift=.5*(r+e);
    drift.x+=dot(crossSection.zw,vec2(1.,u))*drift.y;
    vec2 velocity=(.70+.23*h.z)*hydro.xy+.94*drift;
    velocity*=min(1.,8.9/max(.01,length(velocity)));
    if(!birth)velocity=mix(old,velocity,1.-exp(-16.*elapsed));

    float swell=textureLod(atlas,p*vec2(.023,.042)-vec2(.016,.034)*clock,0.).b;
    float ripple=textureLod(atlas,p*vec2(.053,.067)+vec2(.013,-.087)*clock,0.).b;
    energy*=.43+.84*swell;
    vec3 wave=train(p,swell)*energy;
    float crest=hydro.z+wave.z+foam.b;
    // Convert across-channel head differences into the same world
    // tangent used by the hydraulic mesh, including its meander.
    vec2 hydraulic=flowSlope(uv,deltaGrid)*vec2(.25/bank.y,.5/460.)/deltaGrid;
    hydraulic.y-=dot(crossSection.zw,vec2(1.,u))*hydraulic.x;
    vec2 slope=wave.xy-hydraulic+vec2(0.,xs.w);
    // Activation requires an exposed, aerated ridge. Once the lip
    // spills, keep its momentum and let it collapse in a trough.
    float power=last.w;
    if(birth){
      float lip=smoothstep(.025,.198,crest+.39*foam.b);
      float air=smoothstep(.21,.68,.64*foam.r+.53*foam.g);
      float rush=smoothstep(-.083,.265,-dot(slope,hydro.xy)/(speed+.1));
      float impulse=smoothstep(-.17,.42,foam.a+.104*squeeze+.92*foam.b);
      power=min(1.,energy*1.4)*air*lip*(.30+.41*rush+.56*impulse);
      power*=1.-smoothstep(.76,.93,abs(u));
      if(power<.24)return;
    }else{
      float mobile=smoothstep(-.065,.084,crest+.08*foam.g);
      float contact=smoothstep(.18,.58,.71*foam.r+.53*foam.g);
      // A returning tongue disappears more rapidly on bare water.
      power*=exp(-elapsed*(1.-mobile*contact)*(13.+8.*smoothstep(.39,.76,age)));
      if(power<.132)return;
    }
    float live=smoothstep(0.,.54,energy);
    float height=offset.y*xs.w+crest+(.038+.21*hydro.w)*(swell+ripple-1.);
    vec3 fold=lipFold(atlas,p,clock,crest,foam,live,swell,ripple);
    height+=coating(crest,foam,energy,ripple,live)+fold.z;
    #ifdef SPECTRAL
      height+=.88*windForce*(1.-.72*hydro.w)*textureLod(windHeight,p/26.4,0.).r;
    #endif
    if(rising)height+=texture2D(riverStage,vec2(.5,uv.y)).r;
    // The hydraulic normal spans a metre. Fit the base of a live roll
    // over its own footprint instead, including the moving foam relief.
    float bend=dot(crossSection.zw,vec2(1.,u));
    vec2 across=vec2(.18/(2.*bank.y),0.);
    vec2 along=vec2(-.16*bend/(2.*bank.y),.16/360.);
    vec2 contact=vec2(
      surfaceHead(q+across,wave.z+.18*wave.x,energy,ripple,live)-surfaceHead(q-across,wave.z-.18*wave.x,energy,ripple,live),
      surfaceHead(q+along,wave.z+.16*wave.y,energy,ripple,live)-surfaceHead(q-along,wave.z-.16*wave.y,energy,ripple,live)
    )/vec2(.36,.32);
    slope=wave.xy+contact+fold.xy+vec2(0.,xs.w);
    // Follow the orbit by intersecting its displaced tangent with the
    // vertical through the parcel. Reintegrating the horizontal offset
    // as a velocity would make the roll drift off the moving front.
    height-=clamp(dot(slope,rollerShift(wave.xy,live,hydro.xy,crest,foam)),-.105,.14);
    if(!birth)height+=clamp(last.y-height,-.065,.009)*exp(-35.*elapsed);
    // Half-floats retain millimetre-scale offsets here. Storing world
    // z directly would quantise the transport by centimetres.
    gl_FragColor=vec4(offset.x,height,offset.y,power);
    nextMotion=vec4(velocity,clamp(slope,vec2(-.85),vec2(.85)));
  }
`;

const vertex=/* glsl */`
  #include <common>
  #include <packing>
  #include <shadowmap_pars_vertex>
  #include <fog_pars_vertex>
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform sampler2D directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
  #endif
  uniform vec4 hullPose;
  uniform float immersion;
  #ifdef PORTABLE
    attribute vec4 parcel,velocity,style;
  #else
    uniform highp sampler2D state,turn;
    uniform int first;
    ${slots}
  #endif
  varying vec3 coords;
  flat varying vec3 originLocal;
  flat varying vec4 radii,turnover,plane,cover;
  flat varying vec2 pitchAxis;
  flat varying vec3 sheet;
  void main(){
    gl_Position=vec4(0.,0.,2.,1.);
    #ifdef PORTABLE
      vec4 blob=parcel;
      vec3 root=parcel.xyz,h=style.xyz;
      float age=style.w,life=velocity.w;
    #else
      ivec2 slot=ivec2(gl_InstanceID%count,${margin}+gl_InstanceID/count);
      vec4 blob=texelFetch(state,slot,0);
      if(blob.w<=0.)return;
      ivec2 cell=slot+ivec2(0,first-${margin});
      vec3 root=source(cell,texelFetch(stations,ivec2(0,cell.y),0))+blob.xyz;
      float age,life;
      bool rolled;
      vec3 h=cycle(cell,clock,age,rolled,life);
    #endif
    float fade=smoothstep(.006,.193,age)*(1.-smoothstep(.69,.986,age));
    float range=length(root-cameraPosition);
    fade*=smoothstep(1.64,2.66,range)*(1.-smoothstep(7.7,11.3,range))*smoothstep(.293,.693,blob.w);
    fade*=(1.-immersion)*smoothstep(1.91,3.1,length(root.xz-hullPose.xy));
    if(fade<.047)return;
    #ifdef PORTABLE
      vec4 dynamics=velocity;
    #else
      vec4 dynamics=texelFetch(turn,slot,0);
    #endif
    if(dot(dynamics.xy,dynamics.xy)<.04)return;
    vec2 flow=dynamics.xy/max(.01,length(dynamics.xy));
    #ifdef PORTABLE
      dynamics.zw=velocity.z*flow;
    #endif
    vec2 axis=normalize(flow+.75*(h.x-.5)*vec2(flow.y,-flow.x));
    vec2 side=vec2(axis.y,-axis.x);
    float power=min(1.,blob.w);
    float speed=length(dynamics.xy);
    float span=(.217+.347*h.y)*(.83+.438*power);
    vec2 slope=.942*dynamics.zw+side*.117*(h.z-.5);
    float steep=smoothstep(.17,.67,-dot(slope,axis));
    // Ballistic release in the travelling frame. The front reaches the
    // apex after v/g seconds, then falls through its launch plane.
    float height=(.063+.151*power)*(.738+.487*h.x);
    float flight=sqrt(2.*height/9.81);
    float along=flight*clamp(.223+.134*speed+.381*h.z,.726,1.37);
    float front=.221+age*life/flight;
    float skew=.51*(2.*h.z-1.);
    float thick=.067+.292*h.z;
    sheet=vec3(front,skew,thick);
    fade*=1.-smoothstep(1.84,2.46,front);
    if(fade<.039)return;
    // Submerge the cap before releasing it or leaving the near window.
    // This gives the shoulder a wetted root through the entire cycle.
    float open=smoothstep(.056,.93,fade);
    float near=smoothstep(1.892,3.484,range);
    float ground=1.-open*(.64+.36*near);
    float strain=smoothstep(.18,.69,abs(dot(slope,side)));
    height*=1.-.46*ground;
    along*=1.-.24*ground;
    span*=max(.51,1.-.32*ground-.23*strain);
    float sink=.090+.139*steep+.32*smoothstep(1.326,2.142,front)+.426*ground+.056*strain;
    fade=sqrt(fade);
    pitchAxis=vec2((h.z-.5)*.79,.155-.16*steep);
    root.y-=height*sink;
    coords=position;
    float high=1.224;
    float low=.30*sink;
    coords.y=mix(low,high,coords.y);
    coords.z=min(coords.z,front+abs(skew)+.712);
    coords.z=max(coords.z,-.103+.45*low);
    coords.z=min(coords.z,2.103-.45*low);
    vec2 within=vec2(span,along)*vec2(coords.x,coords.z-.55)+pitchAxis*height*coords.y;
    vec2 offset=side*within.x+axis*within.y;
    vec3 world=root+vec3(offset.x,height*coords.y+dot(slope,offset),offset.y);
    vec4 mvPosition=viewMatrix*vec4(world,1.);
    float sun=1.;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      vec4 q=directionalShadowMatrix[0]*vec4(root,1.);
      vec3 p=q.xyz/q.w;
      if(all(greaterThan(p,vec3(0.)))&&all(lessThan(p,vec3(1.)))){
        float d=unpackRGBAToDepth(texture2D(directionalShadowMap[0],p.xy));
        sun=.17+.83*step(p.z+directionalLightShadows[0].shadowBias,d);
      }
    #endif
    vec3 eye=cameraPosition-root;
    float vertical=eye.y-dot(slope,eye.xz);
    vec2 flatEye=vec2(dot(eye.xz,side),dot(eye.xz,axis))-vertical*pitchAxis;
    originLocal=vec3(flatEye.x/span,vertical/height,flatEye.y/along+.55);
    radii=vec4(span,height,along,age);
    turnover=vec4(h.xy*4.1,front,6.283185*h.z);
    plane=vec4(axis,slope);
    cover=vec4(power,fade,sun,sink);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }
`;

const fragment=/* glsl */`
  #include <fog_pars_fragment>
  uniform sampler2D atlas,frothMap;
  uniform vec4 climate;
  uniform vec3 sunDir;
  varying vec3 coords;
  flat varying vec3 originLocal;
  flat varying vec4 radii,turnover,plane,cover;
  flat varying vec2 pitchAxis;
  flat varying vec3 sheet;
  uniform mat4 projectionMatrix;
  // Ray intervals A*t²+2*B*t+C <= 0. Use the product of the roots
  // to keep full precision on vertical rays and grazing angles.
  vec2 roots(float a,float b,float c){
    float k=b*b-a*c;
    if(k<.0)return vec2(9e5,-9e5);
    float q=-b+(b<0.?1.:-1.)*sqrt(k);
    float line=q/max(.0000001,a);
    float near=c/(q<0.?min(q,-1e-7):max(q,1e-7));
    return vec2(min(line,near),max(line,near));
  }
  void main(){
    // The sheet is the difference of two convex paraboloids. Clip it
    // by the travelling front. Work in a sheared frame with one unit
    // per flight to the apex. Evaluate the pixel footprint before discard.
    vec3 ray=coords-originLocal;
    float inv=inversesqrt(max(.000001,dot(ray,ray)));
    vec3 d=ray*inv;
    vec3 dx=dFdx(coords)*radii.xyz,dy=dFdy(coords)*radii.xyz;
    float span2=min(dot(dx,dx),dot(dy,dy));
    vec3 q=coords-vec3(0.,1.,1.);
    float bend=.726+.075*turnover.x;
    vec2 g=vec2(bend,1.);
    // Project the lip band onto a section perpendicular to this ray.
    // It has no seams between faces. Lose the perturbation when seen
    // down the span rather than letting the cross section fold over.
    float sx=q.x-dot(q,d)*d.x;
    float facing=1.-d.x*d.x;
    vec3 band=sx*vec3(3.61+.947*turnover.x,9.68+.62*turnover.y,21.14)
      +turnover.w*vec3(1.,2.41,3.14)+turnover.z*vec3(.351,-1.13,1.57);
    vec3 folds=sin(band);
    float cave=facing*(.115-dot(folds,vec3(.066,.049,.028)));
    float phase=facing*dot(folds,vec3(.18,-.102,.047));
    q.y+=cave;
    float A=dot(g*d.xz,d.xz);
    float B=.5*d.y+dot(g*q.xz,d.xz);
    float C=q.y+dot(g*q.xz,q.xz)-.185;
    vec2 top=roots(A,B,C);
    if(top.x>top.y)discard;
    float curved=.105+.092*turnover.x;
    float r=.31;
    float a=r*A+curved*d.x*d.x;
    float b=r*B+.5*(d.z-d.x*sheet.y)+curved*q.x*d.x;
    float c=r*C+coords.z-sheet.x-sheet.y*coords.x+curved*q.x*q.x-phase;
    vec2 clip=roots(a,b,c);
    float entry=max(top.x,clip.x);
    float exitTime=min(top.y,clip.y);
    if(exitTime<=entry)discard;
    // The thick root feeds into a hollow tip at the forward shoulder.
    float u=q.z-.225;
    float thickness=.19+sheet.z;
    float a2=2.33;
    float a3=.54;
    vec2 airSpace=roots(A+a2*d.z*d.z+a3*d.x*d.x,
       B+a2*u*d.z+a3*d.x*q.x,C+thickness+a2*u*u+a3*q.x*q.x);
    bool underside=entry>airSpace.x&&entry<airSpace.y;
    if(underside)entry=airSpace.y;
    else if(entry<=airSpace.x)exitTime=min(exitTime,airSpace.x);
    if(exitTime<=entry)discard;
    vec3 p=coords+d*entry;
    if(p.y<.0||abs(p.x)>.916)discard;
    float side=p.x,travel=p.z;
    float lip=sheet.x+sheet.y*side-curved*side*side+phase;
    float toRim=lip-travel;
    float edge=1.-smoothstep(-.019,.201,toRim);
    float shell=1.185-p.y-cave-(travel-1.)*(travel-1.)-bend*side*side;
    float front=clamp(sqrt(max(.0,B*B-A*C)),.0,1.);
    float lod=.5*log2(max(.0001,65536.*span2)/(front+.14));
    // A material coordinate on the departing sheet and the rolling rim.
    float s=side,t=travel-turnover.z+.65*shell-.148*p.y;
    float slope=sin((4.61+1.91*turnover.x)*s+turnover.w+.59*t);
    float deform=.86*slope+.53*folds.y+.38*sin(29.1*s+3.13*t);
    vec2 uv=turnover.xy+vec2(s*radii.x+.029*sin(4.7*t+turnover.w),
                  t*radii.z+.025*deform+.043*(travel-1.)*abs(travel-1.));
    vec4 swirl=textureLod(atlas,uv*vec2(1.03,.98),lod+.20);
    vec4 bubbles=textureLod(frothMap,uv*vec2(.917,1.01)+.084*swirl.rg,lod+.754);
    // The front of the tongue exposes its vertical section to the air.
    // Resolve the bubble structure there using a second projection.
    vec2 strand=mat2(.83,-.558,.558,.83)*vec2(s*radii.x,t*radii.z-.52*p.y*radii.y);
    vec4 grain=textureLod(atlas,strand*vec2(3.94,3.16)+.19*bubbles.rg+turnover.xy,lod+1.31);
    float foam=dot(bubbles.rgb,vec3(.24,.39,.37))+.431*(swirl.b-.5)+.93*(grain.b-.5)+.38*(grain.a-.437);
    float depth=(p.y-cover.w)*radii.y;
    // A wide lip can meet the next wave beyond the local slope samples.
    // Wet its flanks over the 8 cm relief allowed by lipFold.
    float wetEdge=.08*smoothstep(.16,.29,abs(s)*radii.x);
    float lower=smoothstep(-.054,.062,depth-wetEdge+.015*deform+.078*(grain.b-.5));
    float tear=.106*radii.w+.295*(1.-cover.x)*smoothstep(.37,.803,radii.w);
    float fingers=.19*deform+.47*(swirl.r-.5)+.39*(grain.a-.43);
    float ragged=foam+.66*fingers+.179*cover.x-tear-.253*s*s-.048*edge+.036;
    float density=smoothstep(.135,.570,ragged+.118*(1.-edge));
    float alpha=lower*smoothstep(.31*cover.w,.155+.31*cover.w,p.y)*cover.y*density;
    float border=exitTime-entry;
    alpha*=smoothstep(.051,.541,border+.52*fingers+.76*(grain.b-.55))*
       (1.-smoothstep(.669,.91,abs(s)));
    if(alpha<.015)discard;
    float ratio=1.+entry*inv;
    gl_FragDepth=.5+.5*(-projectionMatrix[2][2]+projectionMatrix[3][2]*gl_FragCoord.w/ratio);
    float noise=-facing*dot(cos(band),vec3(.28,.32,.35));
    vec3 topN=vec3(2.*bend*s+noise,1.,2.*(p.z-1.));
    vec3 rimN=vec3(2.*curved*s-sheet.y,.0,1.)+topN*r;
    vec3 capN=underside?-topN-vec3(2.*a3*s,0.,2.*a2*(travel-1.225)):topN;
    vec3 local=(mix(capN,rimN,.88*edge)+vec3(.45*slope,-.24*deform,.19*deform))/radii.xyz;
    local.y-=dot(pitchAxis,local.xz);
    vec2 nXZ=plane.xy*local.z+vec2(plane.y,-plane.x)*local.x-plane.zw*local.y;
    vec3 broad=normalize(vec3(nXZ.x,local.y,nXZ.y));
    vec3 n=normalize(broad+3.14*vec3(grain.r-.5,.44*(swirl.g-.5),grain.g-.5));
    float exposure=max(0.,dot(n,sunDir));
    float skin=smoothstep(-.34,.8,.71*n.y+.26*exposure+.42*(swirl.b-.45));
    float veins=smoothstep(.132,.708,foam+.212*skin-.108*radii.w);
    // A dark gap under a projecting lip follows the cavity. Outside,
    // multiply-scattered light in thick froth softens the self-shadow.
    float shade=1.-smoothstep(.12,.81,edge+.38*skin+1.2*(bubbles.g-.44));
    float shadow=(underside?.914:.41)*shade*smoothstep(.51,1.03,travel);
    shadow*=1.-smoothstep(1.55,2.,travel);
    float light=.329+.652*skin+.25*exposure+.38*bubbles.b+.33*grain.a;
    light+=.97*smoothstep(.615,.865,grain.b+.32*(swirl.r-.5));
    vec3 air=mix(vec3(.095,.193,.214),vec3(.967,1.,.957),veins*(.55+.45*skin));
    air=mix(air,vec3(.029,.095,.106)+.088*foam*foam,shadow);
    vec3 lit=mix(vec3(.13,.22,.25),vec3(.92,1.,.99),cover.z);
    lit*=mix(vec3(1.),vec3(1.16,.85,.68),climate.x)*mix(vec3(1.),vec3(.68,.75,.79),climate.y);
    gl_FragColor=vec4(lit*light*air,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function history(renderer,uniforms,foam,shape,fields){
  const table=new Float32Array(4*rows);
  for(let j=0;j<rows;j++){
    const z=origin+(j+.5)*spacing;
    table.set([center(z),width(z),level(z),level(z+.5)-level(z-.5)],4*j);
  }
  const grid=new T.DataTexture(table,1,rows,T.RGBAFormat,T.FloatType);
  grid.needsUpdate=true;
  const height=visible+2*margin;
  const options={depthBuffer:false,type:T.HalfFloatType,count:2,minFilter:T.NearestFilter,magFilter:T.NearestFilter};
  let a=renderTarget(renderer,columns,height,options),b=renderTarget(renderer,columns,height,options);
  const first={value:0},state={value:null},turn={value:null};
  const stations={value:grid},clock=uniforms.clock;
  Object.assign(fields,{first,state,turn,stations,clock});
  const previousFirst={value:-1000},previousTime={value:0},elapsed={value:0};
  const prior={value:null},motion={value:null};
  const material=new T.ShaderMaterial({
    name:'Curl dynamics',depthTest:false,depthWrite:false,
    defines:uniforms.windHeight?.value?{SPECTRAL:1}:{},
    uniforms:{first,previousFirst,previousTime,prior,motion,elapsed,stations,clock,atlas:uniforms.atlas,
      eddy:foam.eddy,section:foam.section,windHeight:uniforms.windHeight,windForce:uniforms.windForce,
      channel:uniforms.channel,flowTime:uniforms.flowTime,wavePackets:uniforms.wavePackets,
      foamHistory:uniforms.foamHistory,riverStage:uniforms.riverStage,rising:uniforms.rising,deltaGrid:uniforms.deltaGrid},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:step
  });
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),material),camera=new T.Camera();
  plane.frustumCulled=false;
  shape.instanceCount=columns*visible;
  return function advance(start,dt,time,fresh){
    previousFirst.value=fresh?-1000:first.value;
    first.value=start;
    previousTime.value=time-dt;
    elapsed.value=dt;
    prior.value=a.texture;motion.value=a.textures[1];
    const old=renderer.getRenderTarget();
    renderer.setRenderTarget(b);renderer.render(plane,camera);renderer.setRenderTarget(old);
    const swap=a;a=b;b=swap;
    state.value=a.texture;turn.value=a.textures[1];
  };
}

// A smaller set of the same world-space rolls for Economy and devices
// without float attachments. The coarse flow and transported hydraulic
// foam replace the two fine-grid samples. Only live lobes reach the GPU.
function portable(sim,shape,crestAt){
  const nx=12,capacity=visible*nx/2,total=rows*nx/2;
  const seeds=Float32Array.from({length:2*total},rand(6035));
  const ticks=new Float64Array(capacity),data=new Float32Array(capacity*12);
  const buffer=new T.InstancedInterleavedBuffer(new Float32Array(data.length),12);
  buffer.setUsage(T.DynamicDrawUsage);
  for(const [k,name] of ['parcel','velocity','style'].entries()){
    shape.setAttribute(name,new T.InterleavedBufferAttribute(buffer,4,4*k));
  }
  const p={};
  return function advance(start,dt,time,fresh){
    let live=0;
    for(let row=Math.max(0,start+(start&1));row<Math.min(rows,start+visible);row+=2){
      for(let i=0;i<nx;i++){
        const id=row*nx/2+i,slot=id%capacity,k=12*slot;
        const rate=2.42+.95*seeds[2*id],t=time*rate+seeds[2*id+1];
        const n=Math.floor(t),tick=total*(n+1)+id;
        const birth=fresh||ticks[slot]!==tick;
        if(birth){
          ticks[slot]=tick;
          const r=rand(Math.imul(tick,0x5112df31));
          const z=origin+(row+2*r())*spacing;
          data[k]=center(z)+width(z)*.86*(2*(i+r())/nx-1);
          data[k+2]=z;
          data[k+3]=0;
          data[k+8]=r();data[k+9]=r();data[k+10]=r();
        }else{
          if(!data[k+3])continue;
          data[k]+=dt*data[k+4];data[k+2]+=dt*data[k+5];
        }
        const x=data[k],z=data[k+2];
        sim.sample(x,z,p,true);
        if(p.depth<.15||p.turbulence<.28||p.foam<.23||Math.abs(z+36)<4){
          data[k+3]=0;continue;
        }
        const speed=Math.hypot(p.vx,p.vz);
        const h=p.wave+crestAt(x,z,p,0,1);
        const y=level(z)+h+(sim.surging?sim.stage(z):0);
        const power=birth?smooth(.018,.21,h)*smooth(.29,.75,p.foam)*smooth(.8,3.1,speed):
          data[k+3]*Math.exp(-dt*11*(1-smooth(-.084,.12,h)));
        if(power<.18||speed<.62){data[k+3]=0;continue;}
        const drag=Math.min(.70+.23*data[k+10],8.9/speed);
        if(birth||dt>0){
          const slope=birth?-.11:clamp((y-data[k+1])/(speed*dt),-.85,.85);
          data[k+6]=slope;data[k+7]=1/rate;
        }
        data[k+1]=y;data[k+3]=power;
        data[k+4]=drag*p.vx;data[k+5]=drag*p.vz;
        data[k+11]=t-n;
        for(let j=0;j<12;j++)buffer.array[12*live+j]=data[k+j];
        live++;
      }
    }
    shape.instanceCount=live;
    if(live)buffer.needsUpdate=true;
  };
}

export function makeCrowns(ctx,uniforms,foam,group,crestAt){
  const shape=new T.InstancedBufferGeometry(),points=[],indices=[];
  // Tangents to the top face bound every launch angle and lip width.
  const ring=[[0,-.109],[.3,-.109],[1,.492],[1,1.508],[.3,2.109],[0,2.109]];
  for(let j=0;j<ring.length;j++){
    for(const x of [-.92,.92])points.push(x,...ring[j]);
    const v=2*j,u=2*((j+1)%ring.length);
    indices.push(v,u,v+1,v+1,u,u+1);
    if(j>0&&j+1<ring.length)indices.push(0,u,v,1,v+1,u+1);
  }
  shape.setAttribute('position',new T.Float32BufferAttribute(points,3));
  shape.setIndex(indices);
  const fields={...T.UniformsUtils.merge([T.UniformsLib.lights,T.UniformsLib.fog]),
    sunDir:uniforms.sunDir,climate:uniforms.climate,atlas:uniforms.atlas,
    frothMap:uniforms.frothMap,hullPose:uniforms.hullPose,immersion:{value:0}};
  const gpu=!!foam?.eddy;
  const advance=gpu?history(ctx.renderer,uniforms,foam,shape,fields):portable(ctx.sim,shape,crestAt);
  const skin=new T.ShaderMaterial({
    name:'Curl film',vertexShader:vertex,fragmentShader:fragment,
    defines:gpu?{}:{PORTABLE:1},uniforms:fields,
    transparent:true,depthWrite:false,side:T.FrontSide,forceSinglePass:true,
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,blendEquationAlpha:T.AddEquation,
    fog:true,lights:true
  });
  const mesh=new T.Mesh(shape,skin);
  mesh.name='Spilling rollers';mesh.frustumCulled=false;mesh.receiveShadow=true;
  mesh.renderOrder=11;mesh.visible=false;
  group.add(mesh);
  let previous=-1,lastRow=0;
  function clear(){previous=-1;}
  function update(time){
    const eye=ctx.camera.position;
    const start=Math.floor((eye.z-origin)/spacing)-visible/2;
    mesh.visible=false;
    // Crossing waves still leave parts of the port in air. Wait until
    // the entire sphere has cleared the interface to suppress the lips.
    const split=ctx.chute&&ctx.waterline;
    fields.immersion.value=split?1-smooth(-.32,.008,ctx.portPlane?.[1]??0):0;
    // Past this point even the brightest tongue fails the vertex fade.
    if(ctx.params.view!=='natural'||(split?fields.immersion.value>.953:ctx.submerged||ctx.waterline)||
       (ctx.game?.active&&ctx.game.lake)||
       start>=rows||start+visible<=0||Math.abs(eye.y-level(eye.z))>18)return;
    if(time!==previous||lastRow!==start){
      const lag=time-previous,fresh=previous<0||lag<0||lag>.11;
      advance(start,fresh?0:lag,time,fresh);
      previous=time;lastRow=start;
    }
    mesh.visible=shape.instanceCount>0;
  }
  return {update,clear};
}
