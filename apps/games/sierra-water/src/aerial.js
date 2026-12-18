// Camera volume and history resolve. Sample visibility in the same shadow
// map as the granite and forest. The depth-aware resolve runs in scene-linear
// colour, before lens bloom and film compression.
import * as T from 'three';

// Clip offsets at unit resolution. Each moves the image by -offset/2
// pixels. The five-tap resolve below is bounded for this full cycle.
export const cameraSamples=[[0,-1/6],[-.25,1/6],[.25,-7/18],[-.375,-1/18],
  [.125,5/18],[-.125,-5/18],[.375,1/18],[-.4375,7/18]].map(([x,y])=>[1.69*x,1.69*y]);

export function createAerial(frame,px,pass,target,draw) {
  const fog=target();
  let old=target(),current=target(),valid=false;
  const inverse=new T.Matrix4(), reprojection=new T.Matrix4(), priorPV=new T.Matrix4();
  const last=new T.Vector3(), previousLook=new T.Quaternion();
  // Clip-space motion of the opaque launch, including its roll, heave
  // and yaw. The camera-only reprojector leaves a moving boat behind.
  const priorBoat=new T.Matrix4(),localClip=new T.Matrix4();
  let trackedBoat=null;
  const u={
    prevHull:{value:new T.Matrix4()},trackHull:{value:false},
    beauty:{value:frame.texture},distanceMap:{value:frame.depthTexture},
    zNearFar:{value:new T.Vector2()},lightDepth:{value:null},lightVP:{value:new T.Matrix4()},
    clipToWorld:{value:inverse},prevClip:{value:reprojection},eye:{value:null},
    sunDir:{value:null},molecular:{value:new T.Color()},fogMap:{value:fog.texture},
    history:{value:old.texture},pause:{value:false},usePrev:{value:false},shutter:{value:.5},
    jitter:{value:new T.Vector4()},pixel:{value:px},phase:{value:0},clock:{value:0},density:{value:1}
  };
  const shafts=pass(`
    #include <common>
    #include <packing>
    uniform highp sampler2D distanceMap,lightDepth;
    uniform mat4 clipToWorld, lightVP;
    uniform vec3 eye,sunDir,molecular;
    uniform float phase,clock,density;
    void main(){
      float z=texture2D(distanceMap,v).x;
      vec4 at=clipToWorld*vec4(2.*v-1.,2.*z-1.,1.);
      vec3 delta=at.xyz-abs(at.w)*eye;
      vec3 D=normalize(delta);
      float lengthToSurface=min(length(delta)/max(.0001,abs(at.w)),146.);
      vec3 from=(lightVP*vec4(eye,1.)).xyz;
      vec3 lightRay=mat3(lightVP)*D;
      // Interleaved gradient noise stratifies the samples over neighbouring
      // pixels. Its phase advances only with the simulation clock.
      float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+phase);
      float illumination=0., suspended=0.;
      float floorRef=mix(.1,-6.18,smoothstep(21.,115.,eye.z))
                    +12.*(1.-smoothstep(-41.,-34.,eye.z));
      float h0=eye.y-floorRef;
      const int slices=14;
      float stride=lengthToSurface/float(slices);
      for(int i=0;i<slices;i++){
        float distance=(float(i)+noise)*stride;
        vec3 uvw=from+distance*lightRay;
        float shadow=unpackRGBAToDepth(texture2D(lightDepth,uvw.xy));
        vec3 bounds=abs(uvw-.5);
        float rim=smoothstep(.44,.495,max(max(bounds.x,bounds.y),bounds.z));
        float lit=mix(step(uvw.z-.00045,shadow),.57,rim);
        vec3 p=eye+D*distance;
        float undulation=sin(.187*p.x+.054*p.z-.212*clock)+.55*sin(.33*p.z-.12*p.x+.18*clock);
        float h=h0+distance*D.y-.65*undulation;
        float droplets=.64*exp2(-.089*max(.0,h))+.36*exp2(-.55*max(.0,h));
        float air=.29+.74*droplets;
        suspended+=air;
        illumination+=air*lit;
      }
      float angle=saturate(dot(D,sunDir));
      float forward=.08+.12*pow(angle,5.)+.29*pow(angle,27.)+.31*pow(angle,98.);
      float space=density*stride;
      vec3 light=molecular*forward*(.8*illumination+.145*suspended);
      vec3 ambient=vec3(.051,.079,.11)*suspended;
      // Store integrated light and optical thickness for bilateral upsampling.
      gl_FragColor=vec4((light+ambient)*space*.0031,space*suspended*.00235);
    }`,u);

  const resolve=pass(`
    #include <common>
    uniform highp sampler2D distanceMap;
    uniform sampler2D beauty,history,fogMap;
    uniform mat4 prevClip,prevHull;
    uniform bool trackHull;
    uniform vec3 eye;
    uniform vec2 pixel,zNearFar;
    uniform vec4 jitter; // Current and previous subpixel UV offsets.
    uniform bool usePrev,pause;
    uniform float shutter;
    float lightness(vec3 c){return dot(c,vec3(.22,.70,.08));}
    float distanceAt(float d){
      return zNearFar.x*zNearFar.y/mix(zNearFar.y,zNearFar.x,d);
    }
    // Compress the HDR signal for history rejection. The same vector scale
    // on all channels prevents fringes around coloured leaves and glints.
    vec3 encode(vec3 rgb){return rgb/(1.+lightness(rgb));}
    vec3 decode(vec3 rgb){return rgb/max(.025,1.-lightness(rgb));}
    void main(){
      vec4 now=texture2D(beauty,v);
      vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
      vec4 pa=texture2D(beauty,v+x);
      vec3 a=pa.rgb;
      vec4 pb=texture2D(beauty,v-x);
      vec3 b=pb.rgb;
      vec4 pc=texture2D(beauty,v+y);
      vec3 c=pc.rgb;
      vec4 pd=texture2D(beauty,v-y);
      vec3 d=pd.rgb;
      float z=texture2D(distanceMap,v).x;
      float dist=distanceAt(z);
      bool water=now.a<.65;
      // Sign the history depth so water and hull reject one another
      // even at the same depth. Mixed edge samples fail the test too.
      float side=water?-1.:1.;
      bool movingBody=now.a>.996 && dist<19.;
      bool hull=movingBody&&trackHull;
      // The opaque boat occupies only a fraction of a pixel on the
      // windshield frame, rails and bow. Propagate its screen motion
      // one pixel over the silhouette to recover those samples too.
      bool rim=hull&&min(min(pa.a,pb.a),min(pc.a,pd.a))<=.996;
      if(trackHull&&!hull&&max(max(pa.a,pb.a),max(pc.a,pd.a))>.996){
        // Off-hull pixels inherit motion towards the jittered solid only.
        vec2 offset=jitter.xy/pixel;
        vec2 reach=abs(offset)*step(vec2(.996),vec2(offset.x>0.?pa.a:pb.a,offset.y>0.?pc.a:pd.a));
        if(max(reach.x,reach.y)>.05){
          vec2 tap=reach.x>reach.y?(offset.x>0.?x:-x):(offset.y>0.?y:-y);
          float solid=texture2D(distanceMap,v+tap).x;
          if(distanceAt(solid)<19.){z=solid;hull=true;rim=true;}
        }
      }
      vec4 clip=vec4(v*2.-1.,z*2.-1.,1.);
      vec4 p=hull?prevHull*clip:prevClip*clip;
      vec2 uv=.5+p.xy*(.5/max(.00001,p.w));
      // Projection jitter shifts the image even when the lens is still.
      vec2 velocity=uv-v+jitter.xy-jitter.zw;
      float delta=length(velocity/pixel);
      bool projected=usePrev&&p.w>.01;
      bool canUse=projected&&min(uv.x,uv.y)>.0&&max(uv.x,uv.y)<1.;
      vec4 mist=texture2D(fogMap,v);
      // Bound leakage from the far bank onto a nearer silhouette.
      mist*=min(1.,(.005+.0034*dist)/max(.0001,mist.a));
      float beer=exp(-mist.a);
      vec3 fog=mist.rgb;
      vec3 e=encode(now.rgb*beer+fog);
      a=encode(a*beer+fog); b=encode(b*beer+fog);
      c=encode(c*beer+fog); d=encode(d*beer+fog);
      vec3 local=(a+b+c+d)*.25;
      float contrast=abs(lightness(local-e));
      float edge=smoothstep(.011,.14,contrast);
      vec3 value=mix(e,local, (water?.109:movingBody?.193:.088)+.176*edge);
      if(hull){
        vec2 offset=jitter.xy/pixel;
        // Align the current sample with the centre of the display pixel.
        vec3 along=offset.x>0.?a:b,across=offset.y>0.?c:d;
        vec3 centred=e+abs(offset.x)*(along-e)+abs(offset.y)*(across-e);
        value=movingBody?mix(centred,local,.053+.113*edge):mix(e,centred,.48);
      }
      if(projected){
        // In pursuit, distant reflections move mainly with the camera's
        // rotation. Advance this same ray to the far plane by changing
        // only its clip z. Keep the true surface depth for history.
        bool lakeLens=trackHull&&eye.z>151.&&water&&!hull&&!pause&&now.a>.4;
        if(lakeLens){
          vec4 farClip=p+(1.-clip.z)*prevClip[2];
          vec2 spin=.5+farClip.xy*(.5/max(.00001,farClip.w))-v+jitter.xy-jitter.zw;
          velocity=mix(velocity,spin,.864);
          delta=length(velocity/pixel);
        }
        float exposure=shutter*(water?clamp(.25*(dist-1.75),.5,1.):1.);
        float coverage=water?smoothstep(.65,1.93,exposure*delta):smoothstep(1.7,5.,delta);
        // The four side taps carry about 78% of a fully open shutter.
        // Recenter the part left to the spatial filter with the same
        // five samples. Keep a constant second moment at low coverage.
        float phaseWeight=0.;
        if(lakeLens&&coverage<1.&&any(notEqual(jitter.xy,vec2(0.)))){
          phaseWeight=(1.-coverage)/(1.-.78*coverage);
          vec2 shift=phaseWeight*jitter.xy/pixel;
          // .236 bounds abs(shift)-shift^2 for the eight game offsets.
          // All five weights stay positive, even over dark water.
          float spread=mix(.0545+.088*edge,.236,min(1.,1.35*phaseWeight));
          vec2 width=shift*shift+spread;
          value=e+.5*(shift.x*(a-b)+shift.y*(c-d)
                     +width.x*(a+b-2.*e)+width.y*(c+d-2.*e));
        }
        // A pan brings in scenery that has no history. Its screen
        // velocity remains valid, so expose it like the rest of the frame.
        if(canUse){
          // The moving-water shutter is centred on the unjittered image.
          if(hull){
            // Centred history stores the rigid image in neutral pixel
            // coordinates. Limit softness from repeated bilinear reads.
            uv+=jitter.xy-jitter.zw;
            vec2 f=fract(uv/pixel-.5);
            uv+=.45*f*(1.-f)*(2.*f-1.)*pixel;
          }
          else if(lakeLens)uv+=phaseWeight*jitter.xy-jitter.zw;
          else uv-=(water&&!pause?coverage:0.)*jitter.zw;
          vec4 prev=texture2D(history,uv);
          float oldDistance=distanceAt(.5+p.z*(.5/p.w));
          float zDelta=abs(log2(1.+max(.0,oldDistance))-side*prev.w);
          float stable=1.-smoothstep(.016,.098,zDelta);
          if(rim)stable=max(stable,movingBody?.84:.63);
          vec3 lo=min(min(a,b),min(c,d)),hi=max(max(a,b),max(c,d));
          vec3 radius=hull?.474*(max(hi,e)-min(lo,e))+.006:.45*(hi-lo)+.003;
          vec3 avg=.26*e+.74*local;
          vec3 lower=max(min(lo,e),avg-radius);
          vec3 upper=min(max(hi,e),avg+radius);
          vec3 historyValue=clamp(encode(prev.rgb),lower,upper);
          float weight=hull?(movingBody?(rim?.756:.614):.24):movingBody?.226:water?.285:.723;
          weight*=stable*(1.-(hull?.294:.56)*smoothstep(.095,.34,abs(lightness(historyValue-value))));
          value=mix(value,historyValue,weight);
        }
        // Approximate a short shutter from camera velocity. Avoid sampling
        // across large depth steps. The moving hull stays sharp in pursuit.
        if(coverage>0.&&shutter>.01&&!movingBody&&!hull&&!pause){
          // Five bilinear taps. Keep adjacent samples within 1.48 px
          // on fine foliage and 1.77 px on bright water facets.
          vec2 travel=velocity*min(exposure,(water?8.5:6.)/delta);
          vec2 stride=travel*(water?.208:.246);
          // Only the four side taps can shift. Together they carry 78%
          // of the water kernel, hence the compensating factor.
          vec2 centre=v+(water?1.28:0.)*jitter.xy;
          // Average water taps as L / (1 + 0.2 Y), then return to history
          // compression. This keeps brief reflections bright under motion.
          float gain=water?.8:0.;
          float taps=1.;
          vec3 total=value/(1.-gain*lightness(value));
          for(int i=-2;i<=2;i++){
            if(i==0)continue;
            vec2 sampleUV=centre+stride*float(i);
            float depth=distanceAt(texture2D(distanceMap,sampleUV).r);
            float wt=1.-smoothstep(.052,.25,abs(depth-dist)/max(1.,dist));
            wt*=1.-(water?.08:.168)*abs(float(i));
            wt*=step(max(abs(sampleUV.x-.5),abs(sampleUV.y-.5)),.5);
            // Colour is bilinear but depth is nearest. Reject a tap even
            // partway across a hull, slalom gate or shoreline.
            vec4 tap=texture2D(beauty,sampleUV);
            wt*=1.-smoothstep(.005,.036,abs(tap.a-now.a));
            vec3 light=tap.rgb*beer+fog;
            total+=wt*light/(1.+(1.-gain)*lightness(light));
            taps+=wt;
          }
          value=mix(value,total/(taps+gain*lightness(total)),coverage);
        }
      }
      gl_FragColor=vec4(max(vec3(0.),decode(value)),side*log2(1.+dist));
    }`,u);

  function resize(w,h){
    for(const t of [old,current])t.setSize(w,h);
    fog.setSize(Math.ceil(w/4),Math.ceil(h/4));
    valid=false;
  }
  function clear(){valid=false;}
  function process(ctx,sun,pv,t,cut){
    const {camera,params}=ctx;
    const elapsed=t-u.clock.value;
    inverse.copy(pv).invert();
    reprojection.multiplyMatrices(priorPV,inverse);
    // Discontinuities invalidate colour history and camera motion at once.
    u.usePrev.value=valid&&!cut&&elapsed>=0&&elapsed<.11&&
      last.distanceToSquared(camera.position)<9&&Math.abs(previousLook.dot(camera.quaternion))>.968;
    const boat=ctx.game?.active&&ctx.game.launch?ctx.game.boat:null;
    u.trackHull.value=u.usePrev.value&&!!boat&&trackedBoat===boat;
    if(boat){
      if(u.trackHull.value){
        localClip.copy(boat.matrixWorld).invert().multiply(inverse);
        u.prevHull.value.multiplyMatrices(priorBoat,localClip);
      }
      priorBoat.multiplyMatrices(pv,boat.matrixWorld);
    }
    trackedBoat=boat;
    // In this perspective camera projection offsets move UV by -offset/2.
    const lens=camera.projectionMatrix.elements,jitter=u.jitter.value;
    const centred=!camera.view?.enabled&&!camera.filmOffset;
    jitter.set(centred?-.5*lens[8]:0,centred?-.5*lens[9]:0,jitter.x,jitter.y);
    u.pause.value=params.paused;
    u.shutter.value=(params.blur??.56)*T.MathUtils.clamp(1/(60*Math.max(.002,elapsed)),.34,1.28);
    u.zNearFar.value.set(camera.near,camera.far);
    u.lightDepth.value=sun.shadow.map.texture;
    u.lightVP.value=sun.shadow.matrix;
    u.eye.value=camera.position;
    u.sunDir.value=ctx.sunDir;
    u.molecular.value.copy(sun.color);
    u.density.value=(params.haze??1)*(1+.6*params.storm-.39*params.noon);
    u.clock.value=t;
    u.phase.value=(t*13.378)%1;
    u.history.value=old.texture;
    draw(shafts,fog);
    draw(resolve,current);
    priorPV.copy(pv);last.copy(camera.position);previousLook.copy(camera.quaternion);
    valid=true;
    const swap=old;old=current;current=swap;
    return old.texture;
  }
  // After the swap, old holds both history and the visible air view.
  // The next output is scratch until the next atmospheric resolve.
  return {process,resize,clear,spare:()=>current};
}
