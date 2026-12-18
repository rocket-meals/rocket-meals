import * as T from 'three';
import {renderTarget} from './targets.js';
import {poolVolumeGLSL} from './pool-volume.js';
import {fallImpacts} from './landings.js';

// Bright individual bubbles ride in front of the air volume integrated
// in the lens. They sample the air tracer, never feed a second copy of it
// back to the flow. The four jets are the same ballistic landings as the
// waterfall, including the smaller return from the west shelf.
const jets=fallImpacts.filter(j=>j.y<2).map(j=>new T.Vector4(j.x,j.z,j.rx,j.rz));
const width=256,height=320;
const common=/* glsl */`
  uniform vec3 eye;
  uniform float surface,flowTime,clock;
  uniform vec4 landings[4];
  uniform sampler2D state;
  uniform bool volumeReady;
  ${poolVolumeGLSL}
  // Share a release and lifetime for 2–7 of each 8 slots. Nearby
  // bubbles have related sizes but individual offsets, slip and wobble.
  bool grouped(uint id){return (id&7u)<2u+((id>>3u)%6u);}
  uint sourceOf(uint id){return grouped(id)?(id&~7u):id;}
  vec3 spread(vec4 r){
    return (fract(vec3(r.w*7.81,r.x*4.87,r.w*5.91+r.x*7.47))-.5)*
           vec3(.046,.031,.062);
  }
  vec4 random4(uint idx,uint groupID){
    uvec4 x=uvec4(idx,groupID,groupID,idx)+uvec4(19531u,25013u,16735u,10417u);
    x=(x^(x>>16u))*0x7feb352du;
    x=(x^(x>>15u))*0x846ca68bu;
    vec4 r=vec4(x^(x>>16u))*(1./4294967296.);
    if(idx!=groupID)r.x=fract(7.*r.z+.31*r.x);
    return r;
  }
  vec4 flow(vec3 pos){
    float h=surface-pos.y;
    vec2 uv=poolUV(pos.xz);
    if(volumeReady)return poolJet(uv,h,flowTime)*poolWeight(uv);
    // Analytic fall core and return flow for the smaller render tier.
    vec4 gas=vec4(0.,.0,.42,.00011);
    for(int i=0;i<4;i++){
      vec4 hit=landings[i];
      vec2 d=(pos.xz-hit.xy-vec2(.0,.45*h))/(hit.zw+vec2(.28,.51));
      float f=exp(-1.68*dot(d,d));
      gas+=vec4(d.x*.76,-2.65,1.12,.024*exp(-h))*f;
    }
    return gas;
  }
  vec3 spawn(vec4 q,float lens){
    if(lens>.5)return eye+(q.xyz-.5)*vec3(4.12,3.48,4.12);
    int stream=q.w<.566 ? 0 : (q.w<.70 ? 1 : (q.w<.863 ? 2 : 3));
    vec4 landing=landings[stream];
    // Reseed across the visible jet, including the deeper part so it
    // already has a population on the first frame of a camera cut.
    float h=2.45*q.y*q.y;
    vec2 disk=(q.xz-.5)*vec2(2.64,3.51);
    vec2 at=landing.xy+disk*(landing.zw+vec2(.38,.24))+
             vec2(.0,.47*h+.61);
    return vec3(at.x,surface-h,at.y);
  }
  vec3 slip(vec4 r){
    // A small bubble has little inertia. Allow millimetre bubbles
    // to wobble laterally while they rise through the local jet.
    float t=clock*(12.+r.y*13.)+r.w*197.;
    float phase=t+.92*sin(2.22*t+r.z*25.);
    vec2 curl=vec2(sin(t),cos(phase));
    float large=smoothstep(.27,.91,r.x);
    return vec3(curl.x*.143,.058+.183*large,curl.y*.143);
  }
`;
const evolve=/* glsl */`
  ${common}
  uniform bool seed;
  uniform float dt;
  void main(){
    ivec2 ij=ivec2(gl_FragCoord.xy);
    uint id=uint(ij.y*${width}+ij.x);
    uint source=sourceOf(id);
    float lens=step(.71,float(source)/${width*height}.);
    vec4 r=random4(id,source);
    vec4 b=seed?vec4(0.):texelFetch(state,ij,0);
    vec3 p=b.xyz;
    float age=abs(b.w)-dt;
    vec3 d=abs(p-eye);
    bool outside=lens>.5&&max(max(d.x,d.z),d.y*1.184)>2.06;
    float life=.76+1.41*r.y;
    outside=outside||p.y>surface+.08||p.y<surface-3.71;
    if(seed||age<=0.||(outside&&!grouped(id))){
      uint key=source+178933u*(1u+uint(clock*101.));
      p=spawn(random4(key,key),lens)+spread(r);
      age=life*(seed?.11+.85*r.z:1.);
    }else if(outside||b.w<0.){
      // Escaped members wait for the next common release.
      age=-age;
    }else{
      // Explicit midpoint, using the same pair of filtered velocity
      // fields seen by the volumetric renderer at this instant.
      vec3 up=slip(r);
      vec3 mid=p+.5*dt*(flow(p).xyz+up);
      p+=dt*(flow(mid).xyz+up);
    }
    gl_FragColor=vec4(p,age);
  }
`;
const project=/* glsl */`
  ${common}
  uniform mat4 pv;
  uniform vec3 frame;
  uniform vec2 sunScreen;
  uniform float light;
  varying vec4 bead,photons,shape;
  varying vec4 smear;
  void main(){
    int i=gl_VertexID;
    uint source=sourceOf(uint(i));
    vec4 r=random4(uint(i),source);
    #ifdef SIMPLE
      float lens=step(.68,float(source)/${width*80}.);
      float life=.64+.71*r.y;
      float age=fract(clock/life+r.z);
      uint key=source+178933u*(1u+uint(clock/life+r.z));
      vec3 origin=spawn(random4(key,key),lens)+spread(r);
      vec3 p=origin+life*(age-.5)*(flow(origin).xyz+slip(r));
      float visibility=smoothstep(.0,.21,min(age,1.-age));
    #else
      float lens=step(.71,float(source)/${width*height}.);
      vec4 b=texelFetch(state,ivec2(i%${width},i/${width}),0);
      vec3 p=b.xyz;
      float visibility=smoothstep(.0,.13,b.w)*smoothstep(.0,.094,.76+1.41*r.y-b.w);
    #endif
    vec4 clip=pv*vec4(p,1.);
    gl_PointSize=1.;
    gl_Position=vec4(2.,2.,2.,1.);
    float dip=surface-p.y;
    if(visibility<=0.||clip.w<.073||dip< -.061||any(greaterThan(abs(clip.xy),vec2(clip.w))))return;
    vec4 jet=flow(p);
    vec3 axis=p-eye;
    float d=length(axis);
    float gas=1.-exp(-(volumeReady?17.:690.)*jet.a);
    if(lens>.5){
      visibility*=1.-smoothstep(1.38,2.06,d);
      gas=.92*gas+.044*(1.-smoothstep(-29.,-23.,p.z));
    }else{
      visibility*=1.-smoothstep(7.5,13.,d);
      gas*=smoothstep(.00021,.0041,jet.a);
    }
    float alpha=visibility*smoothstep(.085,.26,d)*smoothstep(-.061,.055,dip)*gas;
    if(alpha<.0008)return;
    // A slot is a representative bubble in a loose cluster. Composite
    // three subpopulations before correcting for their pixel coverage.
    float open=1.-alpha;
    alpha=1.-open*open*open;
    // Resolve more large glints in dense return flow near the port.
    float tail=volumeReady?mix(8.2,3.7,smoothstep(.025,.105,jet.a)):5.1;
    float rad=mix(.00167,.00065,lens)+mix(.0119,.0113,lens)*pow(r.x,mix(4.72,tail,lens));
    float radius=rad*frame.z/clip.w;
    // Convolve the projected disk with a short exposure and the finite
    // focus of the port. Conserve coverage when a fleck is subpixel.
    vec4 vel=pv*vec4(jet.xyz+slip(r),0.);
    vec2 shift=(vel.xy-vel.w*clip.xy/clip.w)*frame.xy*(.0017/clip.w);
    float motion=min(7.,length(shift));
    float defocus=1.-smoothstep(.17,.64,d);
    float blur=min(14.,.32+1.18*max(0.,1./d-1.1))*(frame.y/640.);
    float wide=sqrt(radius*radius+.385+blur*blur);
    float span=wide+.79*motion;
    alpha*=min(1.,radius*radius/(wide*span));
    if(alpha<.004)return;
    // Small bubbles stay nearly spherical. A large one flattens and
    // wobbles as its axis tilts in the jet. Only disturb the resolved
    // image. A circular footprint is sufficient below one pixel.
    float resolved=clamp((radius-.21)/wide,0.,1.);
    // Unresolved glints in the quiet return merge into the volume.
    alpha*=mix(.31,1.,resolved)*mix(.68,1.,smoothstep(.40,2.5,-jet.y));
    float sway=clock*(8.+12.*r.w)+r.y*165.;
    float strain=clamp(.30+.4*jet.x-.25*jet.z,-.84,.84);
    float tilt=.72*sin(sway)+.27*sin(1.62*sway)-.59*strain;
    float squash=smoothstep(.0018,.0083,rad)*resolved;
    shape=vec4(squash,tilt,sin(1.76*sway+r.x*127.),cos(1.31*sway));
    // Let the point bounds clear the widest oscillation. Fade the rare
    // near-port hit before its outline reaches the point size limit.
    alpha*=1.-smoothstep(21.,30.,span);
    float size=clamp((2.32+.74*squash)*span,1.5,80.);
    smear=vec4(shift/max(.000001,length(shift)),wide/span,defocus);
    bead=vec4(.5*size/wide,r.x,alpha,resolved);
    float roofLight=exp(-max(dip,0.)*.48);
    float fog=exp(-d*(.096+.104*gas));
    float glint=.42+.65*abs(sin(r.z*72.+r.w*3.5+clock*(4.+7.*r.x)));
    photons=vec4(roofLight,fog,glint,light);
    gl_Position=clip;
    gl_PointSize=size;
  }
`;
const illuminate=/* glsl */`
  uniform highp sampler2D depthMap;
  uniform vec3 frame;
  uniform vec2 sunScreen;
  varying vec4 bead,photons,shape;
  varying vec4 smear;
  void main(){
    vec2 p=(gl_PointCoord-.5)*vec2(2.,-2.)*bead.x;
    p-=(1.-smear.z)*dot(p,smear.xy)*smear.xy;
    // Reject square corners before bending the silhouette. Outside
    // the disk a quadratic deformation can fold onto itself.
    if(dot(p,p)>1.86)discard;
    p.y*=1.+bead.w*(.34*bead.y-.06);
    vec2 bend=vec2((.058*shape.z-.072)*p.x-.121*shape.y*p.y+.13*shape.w*(p.y*p.y-.32),
                   .22*shape.y*p.x+(.116*shape.w+.19)*(p.x*p.x-.26)+.18*shape.z*p.y);
    p+=shape.x*bend;
    p*=1.+shape.x*.093*dot(shape.zw,p);
    float r2=dot(p,p);
    if(r2>1.)discard;
    vec2 st=gl_FragCoord.xy/frame.xy;
    float behind=textureLod(depthMap,st,0.).x;
    if(gl_FragCoord.z>behind)discard;
    float z=sqrt(max(.0,1.-r2));
    // The annulus outside the critical angle reflects the bright roof
    // or the dark bed. Inside, the view through a bubble is compressed.
    float rim=smoothstep(.438-.29*smear.w,.624+.31*smear.w,r2);
    float upper=smoothstep(-.16,.88,2.*p.y*z);
    float sky=photons.x;
    vec2 spec=sunScreen+shape.x*vec2(.39*shape.y,.37*shape.z);
    float broad=dot((p-spec)*vec2(.49,.94),p-spec);
    float sparkle=(1.-.57*smear.w)*exp(-broad*(47.-32.*smear.w))+.31*exp(-dot(p+.81*spec,p+.81*spec)*54.);
    float mantle=smoothstep(-.68,.57,.91*upper-.74+.61*p.x*shape.z+.22*shape.w);
    vec3 through=mix(vec3(.015,.061,.047),vec3(.37,.59,.55)*(.46+.58*sky),
                     .43*mantle+.14*photons.z+.046*z);
    vec3 reflection=mix(vec3(.016,.037,.041),vec3(.81,.91,.95),upper*(.62+.38*sky));
    vec3 optic=mix(through,reflection,rim)+vec3(4.5,4.98,5.21)*sky*sparkle;
    vec3 unresolved=vec3(.69,.78,.81)*(.29+.96*photons.z)*(.33+.87*sky);
    vec3 color=mix(unresolved,optic,smoothstep(.22,.82,bead.w));
    float cover=bead.z*(1.-smoothstep(.12+.59*bead.w*(1.-smear.w),1.,r2));
    // Keep the background visible in the transmissive centre of a
    // nearby bubble. The outer rim and glints remain reflective.
    cover*=1.-.67*bead.w*(1.-rim)*(1.-min(1.,sparkle*5.));
    float attenuation=(.14+.86*photons.y)*(.81+.33*photons.z);
    color*=photons.w*(.73+.41*photons.z);
    color*=.71+color*(.38+.115*photons.z);
    gl_FragColor=vec4(color,cover*attenuation);
  }
`;

export const bubbleCapacity=low=>width*(low?80:height);
export function createBubbleSwarm(renderer,pass,draw,shared,low){
  const simple=low||!renderer.extensions.has('EXT_color_buffer_float');
  const options={type:T.FloatType,minFilter:T.NearestFilter,magFilter:T.NearestFilter,depthBuffer:false};
  const target=()=>renderTarget(renderer,width,height,options);
  let a=simple?null:target(),b=simple?null:target();
  const frame=new T.Vector3(),sun=new T.Vector2(),centre=new T.Vector3();
  const uniforms={
    eye:shared.eye,clock:shared.clock,light:shared.light,surface:shared.surface,
    flowTime:shared.flowTime,poolVolume:shared.poolVolume,volumeReady:shared.volumeReady,
    depthMap:shared.depthMap,pv:{value:null},state:{value:null},dt:{value:0},
    landings:{value:jets},frame:{value:frame},sunScreen:{value:sun},seed:{value:true}
  };
  const step=simple?null:pass(evolve,uniforms);
  if(step)step.material.name="Plunge advection";
  const geometry=new T.BufferGeometry();
  geometry.setDrawRange(0,bubbleCapacity(simple));
  const material=new T.ShaderMaterial({
    name:'Plunge bubbles',defines:simple?{SIMPLE:1}:{},uniforms,
    vertexShader:project,fragmentShader:illuminate,
    depthTest:false,depthWrite:false,transparent:true,
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
  });
  const points=new T.Points(geometry,material);
  points.frustumCulled=false;
  const direction=new T.Vector3();
  let previous=-Infinity;
  function paint(ctx,pv,t,result){
    const dt=t-previous,eye=ctx.camera.position;
    uniforms.pv.value=pv;
    if(!simple){
      const seed=dt<0||dt>.136||centre.distanceToSquared(eye)>4.;
      if(seed||dt>0){
        uniforms.seed.value=seed;
        uniforms.dt.value=seed?0:dt;
        uniforms.state.value=a.texture;
        draw(step,b);
        const swap=a;a=b;b=swap;
        uniforms.state.value=a.texture;
        previous=t;
        centre.copy(eye);
      }
    }
    const focal=ctx.camera.projectionMatrix.elements[5]*result.height*.5;
    frame.set(result.width,result.height,focal);
    direction.copy(ctx.sunDir).transformDirection(ctx.camera.matrixWorldInverse);
    sun.set(direction.x*.46,.52+.17*direction.y);
    draw(points,result);
  }
  renderer.domElement?.addEventListener?.('webglcontextlost',()=>{previous=-Infinity;});
  return paint;
}
