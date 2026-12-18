// Representative resolved bubbles over the multiple scattering field.
// Unlike the plunge jets, a hydraulic jump occupies a thin and fast layer.
// Sample its incoming side and keep each position in world coordinates.
import * as T from 'three';
import {rapidCoordinates,rapidAtlas} from './rapid-volume.js';
import {renderTarget} from './targets.js';

const width=256,highRows=224,lowRows=72;
export function rapidSlots(simple){return width*(simple?lowRows:highRows);}
const skin=/* glsl */`
  ${rapidCoordinates}
  ${rapidAtlas}
  uniform vec3 eye;
  uniform highp sampler2D oldPoints,atlas;
  uniform float clock;
  // Group the first 2 to 5 of each 8 slots at one release site.
  // Keep individual sizes, slips, path samples and wobble within it.
  bool train(uint i){return (i&7u)<2u+((i>>3u)&3u);}
  uint sourceOf(uint i){return train(i)?(i&~7u):i;}
  vec4 hash4(uint i,uint source){
    uvec4 x=uvec4(i,source,source,i)+uvec4(39521u,73751u,11713u,12497u);
    x=(x^(x>>16u))*0x7feb352du;
    x=(x^(x>>15u))*0x846ca68bu;
    return vec4(x^(x>>16u))*(1./4294967296.);
  }
  float lifetime(vec4 r){return .37+.74*r.y;}
  vec3 drift(vec3 p,vec4 r){
    vec2 uv=rapidUV(p.xz);
    vec4 f=textureLod(rapidWater,uv,0.);
    vec4 roof=textureLod(rapidTop,uv,0.);
    float h=p.y-rapidDatum(p.z);
    float dip=max(0.,4.*(roof.x-.5)-h);
    float jet=(1.82+.86*f.a)*f.b*exp(-1.94*dip);
    float phase=clock*(13.+19.*fract(6.71*r.y))+57.*r.z+1.09*(r.w-.5);
    vec2 vel=(f.xy-.5)*20.*mix(.63,.99,smoothstep(.0,.67,h+4.*roof.g));
    // Sample the same advected eddies as the air grid. Larger pockets
    // sway through them instead of travelling in perfectly straight lines.
    vec3 curl=textureLod(atlas,p.xz*vec2(.144,.105)-vec2(.062,.286)*clock+vec2(.06,-.15)*h,0.).rgb-.5;
    vel+=(vec2(1.24*curl.g,-1.13*curl.r)+vec2(.38*sin(phase),.29*cos(.94*phase)))*roof.a;
    float lift=mix(.058,.23,smoothstep(.38,.79,r.x));
    return vec3(vel.x,lift-.088*vel.y-jet+(.27*sin(.65*phase)+1.52*curl.b+.103)*roof.a,vel.y);
  }
  vec3 releasePoint(uint seed,vec4 member,float local){
    vec4 r=hash4(seed,seed);
    vec3 spread=(fract(vec3(9.83*member.w,5.27*member.x,7.57*member.x+3.04*member.w))-.5)
                *vec3(.045,.027,.086);
    // Some parcels enter upstream, the rest recycle around the moving
    // port. Distribute depth with more samples in the top 25 centimetres.
    vec2 q=(r.xy-.5)*mix(vec2(7.18,7.1),vec2(3.82,3.91),local);
    q.y-=mix(1.23,.91,local);
    vec2 xz=eye.xz+q+spread.xz;
    float top=rapidLevel(xz);
    float dip=.012+r.z*r.z*r.z*1.12;
    dip=mix(dip,max(.0,top-eye.y)+1.16*(r.z-.5),local*step(.68,r.w));
    return vec3(xz.x,top-max(.034,dip+spread.y),xz.y);
  }
`;
const step=/* glsl */`
  ${skin}
  uniform float dt;
  uniform bool fresh;
  void main(){
    ivec2 ij=ivec2(gl_FragCoord.xy);
    uint id=uint(ij.x+${width}*ij.y);
    uint source=sourceOf(id);
    float local=step(.51,float(source)/${rapidSlots(false)}.);
    vec4 r=hash4(id,source),b=fresh?vec4(0.):texelFetch(oldPoints,ij,0);
    float life=lifetime(r);
    float age=fresh?life*r.z:abs(b.w)+dt;
    vec3 p=b.xyz;
    bool outOfWater=b.w<0.||dot(p-eye,p-eye)>32.||(!fresh&&p.y>rapidLevel(p.xz)+.046);
    if(fresh||age>=life||(outOfWater&&!train(id))){
      if(!fresh)age=age>=life?age-life:0.;
      p=releasePoint(7421u*uint(clock*59.)+source+28287u,r,local);
      // A seeded frame samples a range of ages, never an aligned cohort.
      if(fresh)p+=drift(p,r)*age*.71;
    }else if(outOfWater){
      // The sign of age retires escaped members until the next release.
      age=-age;
    }else{
      vec3 mid=p+.5*dt*drift(p,r);
      p+=dt*drift(mid,r);
    }
    gl_FragColor=vec4(p,age);
  }
`;
const project=/* glsl */`
  ${skin}
  uniform mat4 pv,previousPV;
  uniform vec3 frame;
  uniform float light,shutter;
  uniform highp sampler2D veil;
  varying vec4 bead,photons,shape;
  varying vec4 smear;
  void main(){
    int i=gl_VertexID;
    uint source=sourceOf(uint(i));
    vec4 r=hash4(uint(i),source);
    float life=lifetime(r);
    #ifdef SIMPLE
      float local=step(.51,float(source)/${rapidSlots(true)}.);
      float tick=clock/life+r.z;
      float age=fract(tick)*life;
      vec3 start=releasePoint(source+124957u*uint(tick)+7919u,r,local);
      vec3 p=start+.86*age*drift(start,r);
    #else
      float local=step(.51,float(source)/${rapidSlots(false)}.);
      vec4 b=texelFetch(oldPoints,ivec2(i%${width},i/${width}),0);
      vec3 p=b.xyz;
      float age=b.w;
    #endif
    vec4 clip=pv*vec4(p,1.);
    gl_PointSize=1.;
    gl_Position=vec4(2.,2.,2.,1.);
    if(age<0.||clip.w<.079||any(greaterThan(abs(clip.xy),vec2(1.052*clip.w))))return;
    float dip=rapidLevel(p.xz)-p.y;
    float d=length(p-eye);
    if(dip<-.009||d>5.4)return;
    vec2 uv=rapidUV(p.xz);
    vec2 gas=rapidLoad(uv,p.y-rapidDatum(p.z));
    float coarse=smoothstep(.43,.76,r.x);
    float amount=mix(gas.x+.32*gas.y,gas.y+.26*gas.x,coarse);
    float weight=1.-exp(-amount*28.);
    float visibility=weight*smoothstep(.04,.24,d)*smoothstep(-.009,.046,dip);
    visibility*=smoothstep(.0,.068,min(age,life-age))*(1.-smoothstep(3.76,5.39,d));
    // Favour more intermediate sizes among the resolved bubbles.
    // The fine air volume still contributes its full scattered light.
    float least=mix(.00242,.00138,local);
    float most=mix(.01224,.00831,local);
    float rad=least+(most-least)*pow(r.x,3.95);
    float disk=rad*frame.z/clip.w;
    // Taper individual glints at small angular sizes. Match the
    // cutoff across render scales and cull before rasterizing.
    float apparent=disk*(720./frame.y);
    float nearField=1.-smoothstep(.45,1.64,d);
    visibility*=mix(.084+.275*nearField,1.,smoothstep(1.5,2.68,apparent));
    if(visibility<.007)return;
    // If the full ray is opaque, distant points are still hidden by
    // the intervening gas. Bubbles right beside the lens stay bright.
    vec2 screen=.5+.5*clip.xy/clip.w;
    float fog=textureLod(veil,screen,0.).a;
    visibility*=mix(1.,.11+.89*fog,smoothstep(.38,2.35,d));
    vec3 vel=drift(p,r);
    vec4 slide=pv*vec4(vel,0.);
    vec2 shift=(slide.xy-slide.w*clip.xy/clip.w)*frame.xy*(.00046/clip.w);
    if(shutter>0.){
      vec4 prev=previousPV*vec4(p,1.);
      if(prev.w>.02)shift+=frame.xy*(screen-.5-.5*prev.xy/prev.w)*shutter;
    }
    // Resolve the long part of the trajectory as a dim, out-of-focus
    // streak. Truncate the extension of subpixel highlights.
    float speed=min(1.29*length(shift),1.63+1.18*disk);
    float blur=min(9.8,.53+1.57*max(.0,1./d-1.18))*(frame.y/670.);
    float wide=sqrt(disk*disk+.335+blur*blur);
    float span=wide+.82*min(speed,10.);
    visibility*=min(1.,1.72*disk*disk/(wide*span))*(1.-smoothstep(22.,30.,span));
    if(visibility<.007)return;
    float resolved=clamp((disk-.28)/wide,.0,1.);
    float sway=clock*(12.+16.*r.w)+r.y*173.;
    float squash=smoothstep(.0018,.0073,rad)*resolved;
    float tilt=.74*sin(sway)+.24*sin(1.47*sway)+.21*vel.x+.37*(r.w-.5);
    shape=vec4(squash,tilt,sin(1.76*sway+r.x*127.),cos(1.31*sway));
    float size=clamp((2.13+.68*squash)*span,1.5,80.);
    // Members of a train catch light at slightly different phases.
    float facet=fract(7.91*r.w+5.37*r.x)-.5;
    float blink=.56+.44*abs(sin(r.z*72.+clock*(7.+9.*fract(5.3*r.y))+.94*r.w+2.4*facet));
    float pulse=smoothstep(.74,.99,blink);
    // Rotate each pocket around its own centre. Turn the blur axis
    // into the same basis so it still follows motion in the image.
    float lean=1.01*(.70*shape.w-.51*shape.z+.46*shape.y+1.04*facet)*(.37+.63*squash);
    lean*=mix(1.,smoothstep(3.4,10.4,apparent),.73);
    vec2 axis=normalize(vec2(1.,lean));
    vec2 along=shift/max(.000001,length(shift));
    smear=vec4(axis.x*along+axis.y*vec2(-along.y,along.x),wide/span,pulse*smoothstep(.70,.94,r.x));
    // The aperture softens the closest sharp arc into a diffuse flash.
    float defocus=1.-smoothstep(.23,.94,d);
    float opacity=min(.94,visibility)*(.19+.81*exp(-d*.26));
    opacity*=1.-.3*defocus*(1.+.42*facet);
    bead=vec4(axis*(.5*size/wide),opacity,resolved*(1.-.39*defocus));
    float sky=exp(-dip*1.57);
    float glint=(.57+1.18*pulse)*mix(.76,1.,smoothstep(.31,.72,sky));
    photons=vec4(sky,r.x,blink,light*glint*(1.-.24*defocus));
    gl_Position=clip;
    gl_PointSize=size;
  }
`;


// A resolved inclusion refracts most of its background. The tiny bright
// arc on its upper side is often the only visible part of a distant one.
// Preserve the linear background beneath the transparent centre.
const bubbleHighlight=/* glsl */`
  uniform highp sampler2D depthMap;
  uniform vec3 frame;
  uniform vec2 sunScreen;
  varying vec4 bead,photons,shape;
  varying vec4 smear;
  void main(){
    vec2 p=(gl_PointCoord-.5)*vec2(2.,-2.);
    p=bead.x*p+bead.y*vec2(-p.y,p.x);
    p-=(1.-smear.z)*dot(p,smear.xy)*smear.xy;
    if(dot(p,p)>1.75)discard;
    float k=shape.x;
    p.y*=1.+k*(.48*photons.y-.036);
    p+=k*vec2(.10*shape.z*p.x-.28*shape.y*p.y+.18*shape.w*(p.y*p.y-.25),
               .32*shape.y*p.x+(.45*shape.w+.13)*(p.x*p.x-.28)+.24*shape.z*p.y);
    float r2=dot(p,p);
    if(r2>1.)discard;
    if(gl_FragCoord.z>textureLod(depthMap,gl_FragCoord.xy/frame.xy,0.).x)discard;
    float upper=smoothstep(-.16,.59,p.y+(.42*shape.y+.583*shape.w)*p.x);
    upper*=(.527-.396*shape.z)*(1.-.24*abs(shape.w));
    float rim=smoothstep(.33,.61,r2);
    float beadSize=bead.w;
    float light=photons.z;
    float sky=photons.x;
    // A rocking interface moves the highlight across the rim.
    vec2 offset=vec2(.456*shape.y-.075*shape.w+.099*shape.z,
                     .3462*shape.z-.3455*shape.y);
    vec2 a=p-sunScreen*vec2(.83,.88)-offset;
    a.y+=.335*k*(a.x*a.x-.11);
    vec2 b=p+.68*sunScreen+vec2(.24*shape.y,-.21*shape.w);
    // The bright crescent spreads in the direction of apparent
    // motion. Large passing glints briefly widen as the bubble rocks.
    float resolved=smoothstep(.35,.82,beadSize);
    a-=(1.-smear.z)*1.02*dot(a,smear.xy)*smear.xy;
    a.y+=(.64*shape.z+.231*shape.y)*a.x;
    vec2 width=mix(vec2(6.6,20.4),vec2(3.26,11.72),resolved)*(1.-.4*smear.w);
    a.y+=.51*shape.w*(abs(a.x+.21*shape.z)-.31);
    width*=1.-.47*max(0.,k-beadSize);
    float asym=shape.w*resolved*.42;
    width*=vec2(1.+asym,1.-asym);
    float arc=exp(-dot(a*a,width))+(.43-.38796*shape.z)*exp(-dot(b*b,vec2(8.3,21.5)));
    arc*=1.-.85*resolved*(1.-smoothstep(.05,.405,r2));
    float small=(1.-smoothstep(.06,.82,beadSize))*(1.-.64*k);
    float gap=.13+.40*rim+1.11*arc;
    float cover=bead.z*(1.-smoothstep(.13+.48*beadSize,1.,r2))*mix(gap,1.,small);
    vec3 ring=mix(vec3(.014,.042,.041),vec3(.772,.88,.984),upper)*(.34+.73*sky);
    vec3 clear=mix(vec3(.021,.073,.068),vec3(.282,.482,.473),.36*upper+.28*light);
    vec3 spot=vec3(.88,.957,1.)*(.26+4.4*sky)*(.27+1.19*light);
    vec3 body=mix(clear,ring,rim);
    vec3 flux=mix(body+spot*arc*1.88,spot*(.385+.77*arc),small);
    flux*=photons.w*(.49+2.73*sky*sky)*(.56+.86*light);
    gl_FragColor=vec4(flux,min(1.,cover));
  }
`;

export function createRapidBubbles(renderer,pass,draw,u,low){
  const simple=low||!renderer.extensions.has('EXT_color_buffer_float');
  const make=()=>simple?null:renderTarget(renderer,width,highRows,{
    type:T.FloatType,minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:false
  });
  let a=make(),b=make();
  const frame=new T.Vector3(),sun=new T.Vector2(),direction=new T.Vector3(),position=new T.Vector3();
  const prev=new T.Matrix4(),last=new T.Matrix4();
  const uniforms={...u,atlas:u.siltGrain,frame:{value:frame},sunScreen:{value:sun},veil:u.plumeMap,
    pv:{value:null},previousPV:{value:prev},oldPoints:{value:null},dt:{value:0},fresh:{value:true},shutter:{value:0}};
  const move=simple?null:pass(step,uniforms);
  if(move)move.material.name='Rapid bubble trajectories';
  const geometry=new T.BufferGeometry();
  geometry.setDrawRange(0,rapidSlots(simple));
  const material=new T.ShaderMaterial({
    name:'Air in rapids',defines:simple?{SIMPLE:1}:{},uniforms,
    vertexShader:project,fragmentShader:bubbleHighlight,
    depthTest:false,depthWrite:false,transparent:true,
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
  });
  const points=new T.Points(geometry,material);
  points.frustumCulled=false;
  let previous=-Infinity;
  function paint(ctx,pv,t,out){
    const dt=t-previous,{camera}=ctx;
    const seed=dt<0||dt>.147||position.distanceToSquared(camera.position)>4.;
    uniforms.pv.value=pv;
    if(seed||dt>0){
      uniforms.shutter.value=seed?0:.00092/dt;
      prev.copy(last);
      last.copy(pv);
      if(move){
        uniforms.oldPoints.value=a.texture;
        uniforms.dt.value=seed?0:dt;
        uniforms.fresh.value=seed;
        draw(move,b);
        [a,b]=[b,a];
        uniforms.oldPoints.value=a.texture;
      }
      previous=t;
      position.copy(camera.position);
    }
    const focal=camera.projectionMatrix.elements[5]*out.height*.5;
    frame.set(out.width,out.height,focal);
    direction.copy(ctx.sunDir).transformDirection(camera.matrixWorldInverse);
    sun.set(direction.x*.46,.52+.17*direction.y);
    draw(points,out);
  }
  renderer.domElement?.addEventListener?.('webglcontextlost',()=>{previous=-Infinity;});
  return paint;
}
