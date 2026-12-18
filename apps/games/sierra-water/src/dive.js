import {createRapidBubbles} from './rapid-bubbles.js';
import {rapidPort} from './rapid-volume.js';
import {createPocketNoise} from './plume-noise.js';
import {portClip} from './waterline.js';
import {skylineGLSL} from './snell.js';
import {createBubbleSwarm} from './bubble-swarm.js';
import {createPlumeOptics,plumeResolveGLSL} from './plume-optics.js';
import {renderTarget} from './targets.js';
import {wakeCoordGLSL} from './wake.js';
import {hullLightGLSL} from './hull-light.js';
import {causticGLSL} from './caustics.js';
import {shoalLookupGLSL} from './shoal.js';
import {clearWaterGLSL} from './lake-optics.js';
import {siltGLSL,siltDiveGLSL} from './silt.js';
// Lake optics. A ray reaching the interface from below has a restricted
// escape cone. In the remaining solid angle it sees the reflected bed.
import * as T from 'three';
import {level,smooth} from './world.js';

export const windowGLSL=/* glsl */`
  uniform bool submerged,rapidCamera;
  ${skylineGLSL}
  vec3 outsideWater(vec3 ray,float light){
    vec4 skyPos=projectionMatrix*vec4(mat3(viewMatrix)*ray,0.);
    vec2 skyUV=.5+.5*skyPos.xy/max(.001,skyPos.w);
    float edge=max(abs(skyUV.x-.5),abs(skyUV.y-.5));
    vec3 outside=vec3(0.);
    float trust=0.;
    if(edge<.578&&skyPos.w>.001){
      // The image and the exit ray have different origins. Project
      // nearby silhouettes at their measured distance. The sky keeps
      // its world direction, including the original solar disc.
      float z=textureLod(sceneDepth,terrainUV(clamp(skyUV,.001,.999)),0.).r;
      float range=-perspectiveDepthToViewZ(z,clipPlanes.x,clipPlanes.y);
      float near=1.-smoothstep(37.,120.,range);
      float inverse=near*min(.07,skyPos.w/max(3.,range-vClip.w));
      vec4 shift=skyPos+vClip*inverse;
      vec2 uv=.5+.5*shift.xy/shift.w;
      float rim=max(abs(uv.x-.5),abs(uv.y-.5));
      trust=1.-smoothstep(.297+.109*near,.498,rim);
      outside=textureLod(sceneColor,terrainUV(clamp(uv,.001,.999)),0.).rgb;
    }
    if(trust<1.){
      float align=saturate(dot(ray,sunDir));
      vec3 valley=valleyRim(ray,align,smoothstep(.18,.82,light));
      outside=mix(valley,outside,trust);
    }
    if(vWorld.z<0.)outside=sheetAlongRay(outside,ray,true);
    return outside;
  }
  vec3 underWindow(vec3 I,vec3 N,vec4 trail,float light,vec4 churn,float depth){
    float c=saturate(dot(I,N));
    vec3 exitRay=refract(I,-N,1.333);
    float ct=sqrt(max(0.,1.-1.333*1.333*(1.-c*c)));
    // Fresnel power averaged over the two polarizations at this interface.
    float s=(1.333*c-ct)/max(.001,1.333*c+ct);
    float p=(c-1.333*ct)/max(.001,c+1.333*ct);
    float f=mix(1.,.5*(s*s+p*p),smoothstep(.001,.103,ct));
    vec3 R=reflect(I,N);
    // Aim the probe at the local bed. If a boulder interrupts the
    // reflected ray, recover its distance from the mirror's depth pass.
    // Reject off-axis hits, sky and the wrong side of the waterline.
    float reach=clamp(depth,.29,3.85);
    vec4 hit=mirrorMatrix*vec4(vWorld+R*min(9.,reach/max(.24,-R.y)),1.);
    vec2 uv=hit.xy/max(.01,hit.w);
    float rim=max(abs(uv.x-.5),abs(uv.y-.5));
    float valid=1.-smoothstep(.42,.52,rim);
    float d=textureLod(reflectDepth,uv,0.).r;
    vec4 mirrorHit=mirrorInverse*vec4(uv,d,1.);
    vec3 delta=mirrorHit.xyz/max(.00001,mirrorHit.w)-vWorld;
    float along=clamp(dot(delta,R),.05,15.);
    float miss=length(delta-R*along);
    float confidence=valid*(1.-smoothstep(.054,.27,miss/(.5+along)))
      *step(d,.99997)*smoothstep(.011,.085,-delta.y)*step(.00001,mirrorHit.w)*step(.01,hit.w);
    float nearTint=confidence*(1.-smoothstep(1.2,7.6,along));
    vec3 bedColor=textureLod(reflection,uv,mix(1.72,.74,nearTint)).rgb;
    vec3 body=vec3(.006,.053,.066);
    bedColor=mix(body,bedColor,valid);
    float path=mix(min(15.,reach/max(-R.y,.108)),along,confidence);
    vec3 tint=mix(vec3(.62,.84,.872),vec3(.931,.97,.998),nearTint);
    bedColor=mix(body,bedColor*tint,exp(-vec3(.38,.171,.143)*path));
    vec3 outside=vec3(0.);
    if(ct>.001)outside=outsideWater(exitRay,light);
    // Warm diffuse return from sunlit shoals inside the reflection.
    float shelf=1.-smoothstep(1.25,4.85,depth);
    float focus=saturate(dot(-R,sunDir));
    vec3 soft=mix(vec3(.018,.052,.063),vec3(.133,.136,.058),shelf);
    bedColor+=soft*light*(.278+.63*pow(focus,9.))*(1.-nearTint*.65);
    vec3 col=mix(outside,bedColor,f);
    // Forward scattering just below the surface is broader than the solar disc.
    float back=saturate(dot(I,-refract(-sunDir,vec3(0.,1.,0.),.7502)));
    // Light at the edge of total reflection follows the shallow incoming
    // beam. Within the window it breaks up along individual wave facets.
    float flash=saturate(dot(I,-refract(-sunDir,N,.7502)));
    float silver=pow(back,10.)*(.106+.77*pow(1.-ct,2.))+.33*pow(flash,114.);
    float shaft=mix(.42,.85,smoothstep(-5.,55.,vWorld.z))*(1.-.94*climate.y);
    col+=light*vec3(1.01,.969,.655)*silver*mix(.32,1.18,smoothstep(.45,.81,c))*shaft;
    // From below the trapped air on the prop and blade trails reflects
    // light into a diffuse sheet which breaks as waves disperse.
    vec3 edgeFilm=texture2D(frothMap,vWorld.xz*.86+trail.xy*.13+clock*.029).rgb;
    if(rapidCamera){
      // The underside of the film is transported with the same current.
      vec2 phase=fract(clock*1.63+dot(vWorld.xz,vec2(.081,.036))+vec2(0.,.5));
      vec2 stepUV=vHydro.xy*.46;
      vec2 q=vWorld.xz*.78+trail.xy*.13;
      vec3 a=texture2D(frothMap,q+(.5-phase.x)*stepUV).rgb;
      vec3 b=texture2D(frothMap,q+vec2(.441,.768)+(.5-phase.y)*stepUV).rgb;
      edgeFilm=mix(a,b,smoothstep(.0,.5,abs(phase.x-.5)));
    }
    float wash=smoothstep(.06,.81,trail.b+trail.a*.28+.41*(edgeFilm.g-.5))*smoothstep(.01,.19,trail.b);
    vec3 bubbles=vec3(.39,.478,.388)*(.184+edgeFilm.b*1.42);
    if(rapidCamera){
      col*=mix(vec3(.93,1.,1.),vec3(.179,.401,.52),f);
      bubbles*=vec3(.784,.924,1.08);
      churn.r=smoothstep(.06,.87,churn.r+.32*churn.g+.46*(edgeFilm.g-.51));
    }
    if(vWorld.z< -10.){
      // The mirrored ceiling stays dark outside Snell's window.
      // Aerated patches scatter a soft return down through the pool.
      col*=mix(vec3(1.),vec3(.19,.34,.41),f);
      bubbles*=vec3(.49,.62,.77);
    }
    return mix(col,bubbles,max(.67*churn.r,wash*.96));
  }
`;

export function createDive(frame,pass,target,draw,low,renderer,spare){
  const own=spare?null:target(),inverse=new T.Matrix4();
  // Average focused light over the projected ray segment. Taking the
  // nonlinear response of a blurred slope would erase the scattered light.
  const focusSize=256;
  const focus=renderTarget(renderer,focusSize,focusSize,{
    type:T.UnsignedByteType,format:T.RedFormat,depthBuffer:false,
    minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true,
    wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping
  });
  let previous=-Infinity,driftX=0,driftZ=0;
  const u={
    inRapids:{value:false},rapidFrame:{value:new T.Vector4()},rapidSize:{value:new T.Vector4()},
    rapidTop:{value:null},rapidAir:{value:null},rapidWater:{value:null},
    portPlane:{value:new Float32Array(3)},plumeMap:{value:null},inPool:{value:false},volumeReady:{value:false},poolVolume:{value:null},flowTime:{value:1},
    wake:{value:null},wakeRegion:{value:null},wakeResidual:{value:null},hullPose:{value:null},motor:{value:false},
    inputColor:{value:frame.texture},depthMap:{value:frame.depthTexture},wind:{value:null},
    focusMap:{value:focus.texture},waterline:{value:false},airView:{value:frame.texture},
    siltGrain:{value:null},siltMap:{value:null},siltRegion:{value:new T.Vector4()},siltBounds:{value:null},siltGain:{value:null},
    inversePV:{value:inverse},eye:{value:null},sunDir:{value:null},drift:{value:new T.Vector2()},
    surface:{value:0},clock:{value:0},clarity:{value:1},light:{value:1},
    windScale:{value:1},force:{value:1},sediment:{value:0},shelf:{value:0}
  };
  const gather=pass(`
    uniform sampler2D wind;
    uniform float windScale,force;
    void main(){
      vec2 a=textureLod(wind,v,0.).ba;
      vec2 b=textureLod(wind,v+vec2(.145,.126)*windScale,0.).ba;
      float gain=smoothstep(.024,.38,force*dot(b-a,vec2(1.,.7)));
      gl_FragColor=vec4(gain,0.,0.,1.);
    }
  `,u);
  const mesh=pass(`
    #include <common>
    uniform sampler2D inputColor,depthMap,wind,wake,airView,focusMap;
    uniform bool waterline;
    ${wakeCoordGLSL}
    ${hullLightGLSL}
    ${siltGLSL}
    uniform vec3 eye,sunDir;
    uniform vec2 drift;
    uniform mat4 inversePV;
    uniform float surface,clock,clarity,light,windScale,force,sediment,shelf;
    ${clearWaterGLSL}
    ${siltDiveGLSL}
    ${rapidPort}
    ${plumeResolveGLSL}
    ${portClip}
    // Project the whole underwater view segment along the refracted sun
    // onto the deck. Clip it to the elliptical hull in boat coordinates.
    // This gives a continuous shaft shadow even between ray samples.
    float shaftLight(vec2 origin,vec2 segment){
      if(hullPose.x>1.e4)return 1.;
      vec2 scale=motor?vec2(1.25,.481):vec2(2.92,.714);
      vec2 raised=sunDir.xz*(motor?.16:.074)/max(.12,sunDir.y);
      vec2 p=localBoat(origin+raised-hullPose.xy)*scale;
      vec2 d=localBoat(segment)*scale;
      float inv=1./max(.00001,dot(d,d));
      float u=-dot(p,d)*inv;
      vec2 near=p+d*u;
      float h=1.-dot(near,near);
      float halfChord=sqrt(max(0.,(h+.18)*inv));
      float cover=saturate(u+halfChord)-saturate(u-halfChord);
      return 1.-.876*cover*smoothstep(-.18,.43,h);
    }
    #ifndef ECONOMY
      #define SOLAR_SHOAL
      ${shoalLookupGLSL}
      vec4 solarShoal(vec2 source){
        if(inRapids||source.y<148.||windScale>.3)return vec4(0.,0.,0.,1.);
        return textureLod(rapidTop,shoalUV(source),0.);
      }
    #endif
    ${causticGLSL}
    // Suspended flecks, stratified in 3-D. Ray to cell-centre distance
    // keeps them fixed in the water as the camera moves.
    vec3 hash(vec3 p){
      p=fract(p*vec3(.1831,.2737,.3119));
      p+=dot(p,p.yzx+19.41);
      return fract(p.zyx*(p.xzz+p.yxy));
    }
    float fleck(vec3 dir,float dist,float scale){
      vec3 eye0=eye-vec3(drift.x,.013*clock,drift.y);
      float t=.0,bits=0.;
      for(int i=0;i<8;i++){
        vec3 pos=(eye0+dir*t)*scale;
        vec3 cell=floor(pos);
        vec3 seed=hash(cell);
        vec3 orb=(cell+.08+.84*seed)/scale-eye0;
        float along=dot(orb,dir);
        float d=length(orb-dir*along);
        float rad=(.00058+.00182*seed.y)*(1.+.27*t);
        float alpha=1.-smoothstep(.16*rad,rad,d);
        bits+=alpha*smoothstep(.04,.6,along)*(1.-smoothstep(dist*.95,dist,along))/
                      (1.+.85*along*along);
        vec3 steps=(step(vec3(0.),dir)-fract(pos))/(dir+vec3(.00001));
        t+=max(.0001,min(steps.x,min(steps.y,steps.z))/scale+.00001);
      }
      return bits;
    }
    void main(){
      float z=texture2D(depthMap,v).x;
      vec4 hit=inversePV*vec4(2.*v-1.,2.*z-1.,1.);
      vec3 delta=hit.xyz-eye*hit.w;
      vec3 ray=normalize(delta);
      float depth=min(36.,length(delta)/max(hit.w,.00001));
      vec3 at=eye+ray*depth;
      vec4 raw=texture2D(inputColor,v);
      float h=max(.0,(inRapids?rapidLevel(at.xz):surface)-at.y);
      vec3 sunRay=-refract(-sunDir,vec3(0.,1.,0.),.7502);
      vec2 refraction=sunRay.xz/max(.001,sunRay.y);
      // The terrain copy carries alpha .84. A hull or water underside
      // cannot use a terrain-facing orientation reconstructed from depth.
      bool scenery=raw.a>.65 && raw.a<.96;
      float direct=scenery?light*mix(.63,.91,smoothstep(.11,.78,sunDir.y))*(1.-smoothstep(4.9,12.,depth)):0.;
      vec2 solar;
      float beam=bedFocus(wind,at.xz,windScale,h,force,sunDir,direct,solar);
      if(waterline){
        // Ray from a spherical lens. Either it reaches the underside of
        // the surface first (alpha ≤ .13), the top (.43) or opaque scenery.
        // For a direct hit the endpoint tells which medium the ray spans.
        bool wet=wetRay(raw.a,delta,hit.w,eye,surface);
        if(!wet){
          gl_FragColor=vec4(texture2D(airView,v).rgb,0.);
          return;
        }
      }
      // Only the submerged scenery receives the moving cast shadow.
      vec3 base=raw.rgb;
      if(scenery && hullPose.x<1.e4){
        float shade=entryShade(solar,sunDir,h);
        beam=mix(beam,1.,shade);
        base*=1.-vec3(.854,.794,.732)*light*shade;
      }
      base*=beam;
      float scatteringCosine=clamp(dot(ray,sunRay),-1.,1.);
      float forward=max(0.,scatteringCosine);
      float turbidity=1./clarity;
      vec3 extinction=(vec3(.336,.146,.112)+vec3(.215,.411,.603)*sediment)*turbidity;

      float point=.5+.5*ray.y;
      // Over the drop-off, the far side of the lens sees mostly dark
      // blue-green water. Warmth comes from the gravel along short rays.
      // The river mouth supplies a little yellow-green diffuse return.
      vec3 ambient=mix(vec3(.0014,.017,.028),vec3(.006,.074,.094),point*point);
      float inlet=1.-smoothstep(164.,196.,eye.z);
      ambient+=vec3(.005,.013,.002)*(.5+.7*point)*inlet;
      extinction*=mix(vec3(1.),vec3(.925,1.03,1.21),inlet);
      ambient=mix(ambient,vec3(.136,.116,.054),sediment);
      ambient*=.41+.59*light;
      float shafts=.0,air=.0;
      float travel=min(depth,12.);
      float start=max(0.,(inRapids?rapidLevel(eye.xz):surface)-eye.y);
      vec2 travelXZ=ray.xz-refraction*ray.y;
      vec2 entry=eye.xz+start*refraction;
      // Project a segment onto the surface along the incoming sunlight.
      // An explicit footprint also keeps adjacent fish and reeds from
      // changing the sampling level across a depth discontinuity.
      float pitch=length(travelXZ)*travel*.125*windScale*float(${focusSize});
      float focusLod=log2(max(1.,.25*pitch));
      // Midpoint weights along eight equal segments form a geometric
      // sequence. Evaluate the exponential once per ray.
      float weight=exp(-.147*travel*.0625);
      float transmission=weight*weight;
      for(int i=0;i<8;i++){
        float t=(float(i)+.5)*travel*.125;
        vec2 foot=entry+travelXZ*t;
        float brightness=textureLod(focusMap,foot*windScale,focusLod).r;
        shafts+=brightness*weight;
        weight*=transmission;
        if(wakeRegion.z>0.){
          float dip=start-ray.y*t;
          vec2 uv=wakeCoord(eye.xz+ray.xz*t);
          vec2 wash=texture2D(wake,uv+.5).ba;
          float depthMix=exp(-max(.0,dip)*mix(21.,5.8,wash.g));
          float ff=(1.-smoothstep(.46,.50,max(abs(uv.x),abs(uv.y))));
          // The screw feeds entrained air (A). It rises and disperses
          // into the surface film (B) as it is advected around a bend.
          float plume=0.;
          if(motor){
            float energy=smoothstep(.022,.375,wash.g);
            float q=(dip-mix(.095,.43,energy))*mix(4.2,6.,energy);
            plume=.43*wash.g*exp(-q*q);
          }
          air+=(wash.x*depthMix+plume)*(.44+1.02*brightness)*ff;
        }
      }
      float lit=shaftLight(entry,travelXZ*travel);
      // Unresolved distant shafts merge into the blue-green water column.
      float distant=.84*smoothstep(3.,13.,depth)*(1.-.49*forward);
      shafts=mix(shafts,1.51,.79*distant);
      ambient+=vec3(.002,.017,.028)*distant*light*(1.-sediment);
      vec3 scatter=ambient+light*lit*vec3(.095,.205,.196)*(.24+.76*forward)*
                  (shafts*.195+.91*pow(forward,9.));
      // The bed receives attenuated sunlight. The veil accumulates only
      // between the visible point and the lens and must vanish at contact.
      vec3 tau=extinction*(depth+h*.593+1.35*distant);
      vec3 beta=mix(extinction,vec3(.208*turbidity),.40*(1.-sediment));
      float settled=smoothstep(187.,208.,eye.z)*(1.-sediment);
      if(settled>0.){
        float incoming=h*mix(1.193,1./sunRay.y,light);
        tau=mix(tau,lakeOpticalDepth(depth,incoming,h)*turbidity,settled);
        beta=mix(beta,lakeExtinction*turbidity,settled);
      }
      vec3 T=exp(-tau);
      vec3 veil=1.-exp(-beta*depth);
      // Opaque nearby silhouettes occlude the last part of the light shaft.
      float body=smoothstep(.938,.997,raw.a)*(1.-smoothstep(7.,14.,depth));
      // Allow the eye to adjust below the split view. The diffuse return
      // from the floor is stronger and warmer in shallow, sandy water.
      float exposure=light*smoothstep(.095,.73,start)*(1.-.77*sediment);
      float skin=(raw.a<.6?1.:0.)*smoothstep(.05,.76,ray.y);
      float bounce=mix(.26,1.43,shelf)*(1.-.36*smoothstep(2.,11.,depth));
      // The mirrored lake bed already carries the shelf colour. A
      // transmitted sky ray arrives from above without touching sand.
      if(!inPool&&!inRapids)bounce*=1.-.90*skin;
      vec3 tint=mix(vec3(1.),vec3(1.34,1.103,.721),bounce*exposure);
      // Relative Henyey-Greenstein lobe with g=.575. Reuse the measured
      // light shafts along this ray so depth silhouettes stay intact.
      float hg=.669375*pow(1.330625-1.15*scatteringCosine,-1.5);
      vec3 flux=mix(vec3(.038,.077,.092),vec3(.15,.139,.064),bounce);
      float roof=smoothstep(-.01,.64,ray.y);
      vec3 broad=flux*(.288*hg+.221)*(.235+.185*shafts)*(1.-.69*body);
      broad+=flux*.248*roof*(.64+.34*hg)*(1.-.74*body);
      vec3 result=base*T*mix(vec3(1.),tint,.74)+scatter*tint*veil*(1.-.39*body)
        +broad*exposure*(.17+.83*lit)*(1.-exp(-min(11.,depth)*.264));
      result*=1.+(.473+.34*skin)*exposure;
      result=suspendedLight(result,eye,ray,start,depth,light);
      result=mix(result,vec3(.224,.335,.332),1.-exp(-.276*air*travel));
      if(inRapids){
        // White water limits visibility even outside individual tongues
        // of air. Keep the gravel warm at contact, cooler in the distance.
        vec3 deep=vec3(.002,.078,.088)*(.31+.69*light);
        result=mix(deep,result*vec3(.56,.74,.913),exp(-vec3(.33,.26,.23)*depth));
        result=resolvePlume(result,z);
      }
      if(inPool){
        float sheltered=1.-smoothstep(-30.,-17.,eye.z);
        result*=mix(vec3(1.),vec3(.38,.43,.46),sheltered);
        result=resolvePlume(result,z);
      }
      #ifndef ECONOMY
        float dust=fleck(ray,depth,3.21)+fleck(ray,depth,6.7);
        result+=vec3(.368,.467,.342)*dust*(.36+.91*forward)*(.35+.65*light*lit);
      #endif
      gl_FragColor=vec4(result,1.);
    }
  `,u);
  mesh.material.name='Underwater optics';
  if(low)mesh.material.defines.ECONOMY=1;
  let swarm,plume,rapidPlume,rapidSwarm;
  function process(ctx,pv,t,airView=frame.texture){
    const {camera,params,water,sim}=ctx;
    const result=spare?spare():own;
    result.setSize(frame.width,frame.height);
    u.eye.value=camera.position;
    u.inPool.value=camera.position.z<0;
    const rapid=water.rapids;
    u.inRapids.value=!!rapid;
    // The lens sees either the rapid surface or the lake. Reuse this
    // sampler for the lake's stationary incident wave chart.
    u.rapidTop.value=rapid?rapid.u.rapidTop.value:water.shoal?.atlas??null;
    if(rapid){
      u.rapidFrame.value=rapid.u.rapidFrame.value;
      u.rapidSize.value=rapid.u.rapidSize.value;
      u.rapidAir.value=rapid.u.rapidAir.value;
      u.rapidWater.value=rapid.u.rapidWater.value;
    }
    u.volumeReady.value=!!water.volume;
    u.poolVolume.value=water.volume?.texture||null;
    u.flowTime.value=water.volume?sim.flowHistory().fraction:1;
    u.airView.value=airView;
    const field=water.cloud.uniforms;
    u.siltGrain.value=water.atlas;
    u.siltMap.value=field.siltMap.value;
    u.siltRegion.value=field.siltRegion.value;
    u.siltBounds.value=field.siltBounds.value;
    u.siltGain.value=field.siltGain.value;
    u.waterline.value=!!ctx.waterline;
    if(ctx.portPlane)u.portPlane.value=ctx.portPlane;
    u.wake.value=water.wakeMap.value;
    u.wakeRegion.value=water.wakeRegion.value;
    u.wakeResidual.value=water.wakeResidual.value;
    u.hullPose.value=water.hullPose.value;
    u.motor.value=water.motor.value;
    u.sunDir.value=ctx.sunDir;
    u.wind.value=water.wind.texture;
    u.windScale.value=water.wind.height?1/5.82:1/2.1;
    u.surface.value=level(camera.position.z)+(sim.surging?sim.stage(camera.position.z):0);
    u.force.value=params.wind??1;
    u.clock.value=t;
    u.light.value=1-.73*(params.storm??0)-.18*(params.warm??0);
    u.clarity.value=params.clarity??1;
    const s=sim.sample(camera.position.x,camera.position.z);
    if(!low){
      // Move both close-up fleck layers through world space. Integrate the
      // existing lens sample so crossing a seam never teleports the field.
      // Cap apparent drift to keep millimetre specks legible at game rates.
      const dt=t-previous,x=s.vx??0,z=s.vz??0,speed=Math.hypot(x,z);
      const blend=smooth(.08,.38,speed),gain=.24/Math.sqrt(.24*.24+speed*speed);
      const vx=.028*(1-blend)+x*gain*blend,vz=.047*(1-blend)+z*gain*blend;
      if(dt<0||dt>.3){
        driftX=vx;
        driftZ=vz;
        if(dt<0||previous===-Infinity)u.drift.value.set(.028*t,.047*t);
      }else if(dt>0){
        // Integrate the exponential velocity transition over this frame.
        const follow=1-Math.exp(-dt*7);
        const dx=(vx-driftX)*follow,dz=(vz-driftZ)*follow;
        u.drift.value.x+=dt*vx-dx/7;
        u.drift.value.y+=dt*vz-dz/7;
        driftX+=dx;
        driftZ+=dz;
      }
      previous=t;
    }
    u.shelf.value=T.MathUtils.clamp((4.6-s.depth)/3.6,0,1)*(.76+.24*s.sand);
    u.sediment.value=T.MathUtils.smoothstep(s.turbidity,.105,.55);
    inverse.copy(pv).invert();
    draw(gather,focus);
    if(u.inPool.value){
      plume??=createPlumeOptics(pass,target,draw,low,u,false,createPocketNoise());
      plume(frame.width,frame.height);
    }
    if(rapid){
      rapidPlume??=createPlumeOptics(pass,target,draw,low,u,true);
      rapidPlume(frame.width,frame.height);
    }
    draw(mesh,result);
    if(u.inPool.value){
      swarm??=createBubbleSwarm(renderer,pass,draw,u,low);
      swarm(ctx,pv,t,result);
    }
    if(rapid){
      rapidSwarm??=createRapidBubbles(renderer,pass,draw,u,low);
      rapidSwarm(ctx,pv,t,result);
    }
    return result.texture;
  }
  return {process};
}
