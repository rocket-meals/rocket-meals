import {renderTarget} from './targets.js';
// Fine waves and entrained air around both hulls. Move a square of simulated
// water with the boats, independent of the channel mesh and game frame rate.
// A snapped origin plus a continuous drift term retains old waves in the
// local current. No framebuffer readback is required during play.
import * as T from 'three';
import {bedSize,makeWakeBed} from './wake-bed.js';
import {wakeLead} from './wake-detail.js';

export const wakeCoordGLSL=/* glsl */`
  uniform vec4 wakeRegion, wakeResidual, hullPose;
  uniform bool motor;
  float wakeGain(vec2 world) {
    #ifdef SHOAL
      if(motor){
        vec2 d=world-hullPose.xy+${wakeLead}*hullPose.zw;
        return 1.-.39*smoothstep(12.,36.,dot(d,d));
      }
    #endif
    return motor?.61:.41;
  }
  vec2 wakeCoord(vec2 world) {
    vec2 r=world-hullPose.xy;
    float radius2=dot(r,r);
    float w=1.-smoothstep(motor?5.5:1.85,motor?24.:11.,radius2);
    // Interpolate only near the footprint of the boat. The distant
    // wake stays where it was shed, even while the boat changes course.
    vec2 d=(wakeResidual.z-1.)*r+wakeResidual.w*vec2(r.y,-r.x);
    return (world-wakeRegion.xy+w*(d-wakeResidual.xy))*wakeRegion.z;
  }
`;

export function makeWake(renderer, low, sim) {
  const map={value:null}, region={value:new T.Vector4(1e5,1e5,0,0)};
  const drift={value:null},advection={value:new T.Vector4()};
  // Transform from the rendered boat to its last resolved pressure source.
  // This never enters the wave integration or moves the stored trail.
  const residual={value:new T.Vector4(0,0,1,0)};
  const disabled={map,region,residual,drift,advection,update(){},surface:()=>null};
  if(!renderer.setRenderTarget || !renderer.extensions.has('EXT_color_buffer_float'))return disabled;
  const n=low?192:384,step=1/60;
  let extent=low?15:22.5,cell=extent/n;
  function target(){
    const t=renderTarget(renderer,n,n,{type:T.HalfFloatType,count:2,depthBuffer:false});
    t.textures[1].format=T.RGFormat;
    return t;
  }
  let a=target(),b=target(),bed;
  const u={
    prior:{value:a.texture},priorDrift:{value:a.textures[1]},shift:{value:new T.Vector2()},pose:{value:new T.Vector4()},
    stroke:{value:new T.Vector4()}, release:{value:0}, fresh:{value:true}, dx:{value:cell}, span:{value:extent},
    c2:{value:0}, motor:{value:false}, drive:{value:new T.Vector4()},fans:{value:new T.Vector2(1,1)},
    bathymetry:{value:null},wideBed:{value:null},origin:{value:new T.Vector2()},
    dispersion:{value:new T.Vector2()},speedHead:{value:0},boil:{value:new T.Vector2()},
    weight:{value:new T.Vector4()},longHop:{value:new T.Vector3()},tipTransfer:{value:new T.Vector2()}
  };
  const material=new T.ShaderMaterial({
    uniforms:u,depthTest:false,depthWrite:false,
    vertexShader:'varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      varying vec2 v;
      uniform sampler2D prior,bathymetry,wideBed,priorDrift;
      layout(location=1) out highp vec2 originOffset;
      uniform vec2 origin,dispersion;
      uniform float speedHead;
      uniform vec4 weight; // fore and aft draft ratios, lift fraction, pressure head
      uniform vec3 longHop;
      uniform vec2 tipTransfer;
      const float shortPart=1.8/(2.49*2.49);
      uniform vec2 shift;
      uniform vec4 pose,stroke;
      uniform float dx,span,c2,release;
      uniform bool fresh,motor;
      uniform vec4 drive; // throttle, speed factor, heel, elapsed seconds
      uniform vec2 boil;  // excess drive, transverse offset per metre aft
      uniform vec2 fans;  // radial ejection on the -X and +X chines
      float pressure(vec2 q){
        float r=dot(q,q);
        return (r-1.)*exp(-r);
      }
      float decodeDepth(float d){
        return max(0.,(255.*d-32.)/64.);
      }
      float column(vec2 p){
        return decodeDepth(texture2D(bathymetry,p/${bedSize}.).r);
      }
      vec2 wideColumn(vec2 p){
        vec2 field=texture2D(wideBed,p/${bedSize}.).rg;
        return vec2(decodeDepth(field.r),field.g);
      }
      void main(){
        originOffset=vec2(0.);
        vec2 p=origin+(v-.5)*span;
        vec2 centre=motor?wideColumn(p):vec2(column(p),1.);
        float h=centre.x;
        if(h<.03){gl_FragColor=vec4(0.);return;}
        vec2 uv0=v+shift;
        vec4 state=vec4(0.);
        vec4 nearH=vec4(0.);
        float air=0.,spread=0.;
        vec2 broad=vec2(0.);
        if(!fresh && max(abs(uv0.x-.5),abs(uv0.y-.5))<.499){
          vec2 d=vec2(dx/span,0.);
          state=texture2D(prior,uv0);
          vec4 r=texture2D(prior,uv0+d), l=texture2D(prior,uv0-d);
          vec4 t=texture2D(prior,uv0+d.yx), b=texture2D(prior,uv0-d.yx);
          nearH=vec4(r.x,l.x,t.x,b.x);
          if(motor){
            // Diffuse only the fast motion, keeping the rest height intact.
            spread=.01*(r.y+l.y+t.y+b.y-4.*state.y);
            // A second spatial scale separates the phase speed of long
            // shoulders from that of short crests. Alternate opposite pairs
            // across four directions. Match coefficients in both directions
            // across each pair, including the edges of the shallow shelf.
            // Any dry point on this segment interpolates a dry bed node
            // within 1 m on each axis. Its nearer endpoint lies within
            // 1.65 m of the node, losing at least .35² of clearance.
            // Both ends must pass. Shallow faces also taper to zero.
            if(h>.13 && centre.y>.9){
              vec2 hop=longHop.xy;
              vec2 plus=wideColumn(p+hop),minus=wideColumn(p-hop);
              vec2 depth=vec2(plus.x,minus.x);
              vec2 face=2.*h*depth/(h+depth);
              vec2 aperture=smoothstep(vec2(.9),vec2(1.),min(vec2(centre.y),vec2(plus.y,minus.y)));
              vec2 other=vec2(texture2D(prior,uv0+hop/span).x,
                              texture2D(prior,uv0-hop/span).x);
              broad=longHop.z*aperture*smoothstep(vec2(.26),vec2(1.54),face);
              spread+=dot(broad,other-state.xx);
            }
          }
          air=.76*state.b+.06*(r.b+l.b+t.b+b.b);
        }
        // Height in metres and velocity scaled by the fixed time step.
        // Smoothly absorb outgoing waves at the patch boundary.
        float lap=dot(nearH,vec4(1.))-4.*state.x;
        float rim=1.-smoothstep(.395,.498,max(abs(v.x-.5),abs(v.y-.5)));
        // Finite-depth speed at the representative wake wavenumber
        // k=g/cInf^2. Use a single symmetric flux at each face, with a
        // harmonic depth that blocks transport across a dry shoreline.
        // Saturate at 2.5 m. Above 3 m even the steepest possible R8
        // gradient has all four harmonic face depths in that range.
        float flux=motor?shortPart*lap:lap;
        if(h<3.){
          vec2 d=vec2(dx,0.);
          vec4 other=vec4(column(p+d),column(p-d),column(p+d.yx),column(p-d.yx));
          other*=step(vec4(.03),other);
          vec4 face=2.*h*other/(h+other);
          vec4 conductance=min(vec4(1.),tanh(dispersion.x*face)*dispersion.y);
          if(motor){
            vec4 share=(1.-shortPart)*smoothstep(vec4(.26),vec4(1.54),face);
            conductance=max(vec4(0.),conductance-share);
          }
          flux=dot(conductance,nearH-vec4(state.x));
        }
        float shoal=1.-smoothstep(.46,1.96,h);
        float wet=smoothstep(.03,.16,h);
        float drag=1.-smoothstep(.13,.68,h);
        float velocity=(.9855-.007*shoal-.096*drag*drag)*state.y+c2*flux+spread;
        vec2 r=(v-.5)*span-pose.xy;
        vec2 q=vec2(dot(r,vec2(pose.w,-pose.z)),dot(r,pose.zw));
        float foam=air*(motor?.983:.977);
        float energy=state.a,emergence=0.;
        vec2 departure=vec2(0.);
        if(motor && abs(q.x)<4.3 && q.y<3.53 && q.y>-9.){
          // A runabout rides on the after part of the hull as trim lifts
          // the bow. Each waterline shoulder sheds a separate oblique wave.
          float plane=smoothstep(.43,.98,drive.y);
          float x=abs(q.x);
          // Depth Froude number squared. The pressure response peaks
          // near critical speed and the prop stream mixes in shallows.
          float f2=speedHead/h;
          float critical=shoal/(1.+5.*(f2-1.)*(f2-1.));
          float wash=shoal*smoothstep(.9,2.2,f2);
          float clearance=smoothstep(.11,.91,h);
          float pressureLoad=drive.y*(1.2-.32*plane)*clearance;
          float y=q.y+.51*plane;
          vec2 fore=vec2(q.x,q.y+.51*weight.z-1.17)/vec2(.46,.72);
          vec2 transom=vec2(q.x,q.y+1.76)/vec2(.611,.46);
          float chine=.673-.2*max(0.,y-.37)+.041*min(0.,y+.1);
          vec2 rail=vec2(x-chine,y-.47)/vec2(.159,.73);
          vec2 screw=vec2(q.x,q.y+2.28)/vec2(.434,.63);
          float heel=1.+drive.z*sign(q.x);
          float fan=q.x<0.?fans.x:fans.y;
          float railImpact=exp(-dot(rail,rail));
          float jet=exp(-dot(screw,screw));
          vec2 pulse=sin(drive.w*vec2(27.,12.6)+vec2(q.y*6.5,-q.x*11.));
          float pulses=pulse.x+pulse.y;
          // The Laplacian of an elliptical pressure distribution weights
          // the two axes by inverse squared radius. Their coefficients
          // sum to two, balancing each unbounded pressure lobe.
          float forward=(dot(fore*fore,vec2(1.42,.58))-1.)*exp(-dot(fore,fore));
          float aft=(dot(transom*transom,vec2(.724,1.276))-1.)*exp(-dot(transom,transom));
          vec2 edge=rail*vec2(.88827,1.);
          float dipole=mix(heel,fan,.63);
          float shoulder=(.00215*heel*(dot(edge*edge,vec2(1.89,.11))-1.)+.0038*dipole*edge.x)
                        *exp(-dot(edge,edge));
          float head=speedHead/(speedHead+2.82);
          velocity+=(1.+.026*critical+.106*wash)*head*clearance*
                    (.00415*weight.x*forward+.00385*weight.y*aft+(.82+.47*weight.z)*shoulder)
                    +.0019*drive.x*dot(pulse,tipTransfer)*jet*clearance;

          // At full plane, dynamic lift carries about 0.264 m³ of
          // displacement. The afterbody pressure head integrates to this
          // volume. Apply both parts of the wave operator to the load.
          // The wide pair alone transmits only 4.4/6.2 in deep water.
          vec2 footprint=vec2(q.x,q.y+.67)/vec2(.59,1.22);
          vec2 hop=vec2(dot(longHop.xy,vec2(pose.w,-pose.z)),dot(longHop.xy,pose.zw))/vec2(.59,1.22);
          vec2 plus=footprint+hop,minus=footprint-hop;
          vec2 support=exp(-vec2(dot(plus,plus),dot(minus,minus)));
          // Use the analytic Laplacian of the Gaussian in place of four
          // more pressure evaluations on the short stencil.
          float loadHead=exp(-dot(footprint,footprint));
          float curvature=dot(4.*footprint*footprint-2.,1./vec2(.59*.59,1.22*1.22));
          float nearLoad=c2*shortPart*dx*dx*clearance*loadHead*curvature;
          velocity+=weight.w*smoothstep(.1,1.8,speedHead)
                   *(dot(broad,support-loadHead)+nearLoad);

          // Transport surface foam and entrained air with the launch's
          // near-field current. The two outward sheets leave the much
          // narrower prop jet behind, retaining their paths through turns.
          float astern=-q.y-2.;
          float radius=.395+.155*max(0.,astern);
          // The old stern track falls behind the sweeping transom.
          float axis=q.x-boil.y*clamp(astern,0.,1.8);
          float current=exp(-axis*axis/(radius*radius))*smoothstep(-.56,.23,astern)
                       *(1.-smoothstep(.28,4.93,astern))*drive.x;
          float sheet=pressureLoad*smoothstep(.23,.65,x)*(1.-smoothstep(1.83,3.1,x-.7*max(0.,fan-heel)))
                     *smoothstep(-2.83,-1.91,astern)*(1.-smoothstep(1.03,5.89,astern));
          if(!fresh && current+sheet>.003) {
            float outward=sign(q.x)*min(1.,x*6.);
            // Unsteady shear and propeller ventilation wrinkle the edges
            // before advection. The strip does not remain a pair of rails.
            float shear=sin(2.6*q.y+8.7*drive.w+2.1*q.x)*sin(13.2*drive.w-3.6*q.x);
            float lateral=(1.92+.52*shear)*sheet*fan+.68*current;
            vec2 back=pose.zw*(2.93*current)-vec2(pose.w,-pose.z)*(outward*lateral);
            departure=back*(1./60.);
            vec2 priorAir=texture2D(prior,uv0+departure/span).ba;
            foam=mix(foam,priorAir.x*.983,.90);
            energy=priorAir.y;
          }
          vec2 corners=vec2(x-.63,q.y+1.98)/vec2(.167,.24);
          float sideJets=exp(-dot(corners,corners));
          float churn=(.184*railImpact+.068*sideJets)*mix(heel,fan,.7)*pressureLoad*(1.+.177*pulses);
          foam+=clamp(churn,0.,1.)*(1.-foam);
          // The submerged screw entrains air intermittently. Keep it in
          // the water column until it rises to the film, even after the
          // launch has turned or cut its throttle.
          float ventilation=.5+.32*sin(7.9*drive.w)+.18*sin(13.1*drive.w+2.3*q.x);
          float intake=.069+.196*ventilation+.085*boil.x;
          // Air is injected nearer the shaft than the pressure field.
          float plume=jet*(1.29-.98*smoothstep(.08,1.18,abs(screw.x)));
          energy+=drive.x*plume*clearance*intake*(1.+.19*wash)*(1.-energy);
          // The short breaking crest surfaces air already in the jet.
          // Leave the dry gap at the transom and the outer ridges clear.
          float crest=smoothstep(.37,.84,astern)*(1.-smoothstep(1.17,1.83,astern));
          float intermittent=smoothstep(-.91,1.29,pulses+.53*boil.x);
          float crown=1.-smoothstep(.17,.53,abs(axis));
          emergence=plane*current*crest*crown*(.017+.098*intermittent+.032*boil.x);
        }else if(!motor && abs(q.x)<1.72 && abs(q.y)<2.1){
          vec2 bow=(q-vec2(0.,.79))/vec2(.23,.44);
          vec2 stern=(q+vec2(0.,.79))/vec2(.26,.35);
          vec2 blade=(q-stroke.xy)/vec2(.123,.189);
          // Balanced source terms displace water outwards from the hull.
          float load=(.00447*pressure(bow)+.0038*pressure(stern))*stroke.w;
          velocity+=load+pressure(blade)*(.0092*stroke.z-.019*release);
          float churn=exp(-dot(stern,stern))*.114*stroke.w;
          churn+=exp(-dot(blade,blade))*(.62*stroke.z+.2*release);
          foam+=churn*(1.-foam);
        }
        velocity*=rim*wet;
        float height=state.x+velocity;
        if(motor){
          // Away from the boil, residence is ~0.58 s. Steep, elevated
          // crests entrain fresh surface foam. Troughs stay reflective.
          float releaseAir=(.028+.006*shoal+emergence)*energy;
          energy-=releaseAir;
          float breaker=smoothstep(.005,.021,-lap)*smoothstep(.012,.084,height);
          float spill=shoal*(1.-drag)*smoothstep(.055,.16,height/h)*smoothstep(.0007,.0062,-lap);
          foam+=(releaseAir+.009*breaker+.026*spill)*(1.-foam);
        }else{
          energy=max(.968*state.a,smoothstep(.003,.022,abs(lap)));
          foam+=.0042*energy*energy*(1.-foam);
        }
        // Backtrace bubble detail along the same path as the air. In the
        // expanding fan, fresh bubbles continually replace the old film.
        // Accumulate all longitudinal travel and only part of the lateral
        // displacement to keep this detail from stretching into long
        // threads. Apply the split in the local frame of *each step* so
        // a change of heading cannot rotate the previously shed trail.
        if(motor&&!fresh&&rim>0.&&max(abs(uv0.x-.5),abs(uv0.y-.5))<.499){
          vec2 old=texture2D(priorDrift,uv0+departure/span).rg;
          vec2 along=pose.zw*dot(pose.zw,departure);
          vec2 stretch=mix(along,departure,.31);
          originOffset=(rim*wet)*clamp(.9977*old+stretch,vec2(-2.),vec2(2.));
        }
        float amplitude=min(motor?.195:.105,.34*h);
        gl_FragColor=(rim*wet)*vec4(clamp(height,-amplitude,amplitude),clamp(velocity,-.04,.04),
                              clamp(foam,0.,1.),min(1.,energy));
      }`
  });
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),material);
  plane.frustumCulled=false;
  const camera=new T.Camera(), current={};
  // After the last tick, b is scratch until the next full solve. Store
  // signed differences before filtering. These linear stencils commute
  // with bilinear interpolation. Leave the nonlinear clamp in wavelet().
  const slopes=new T.Mesh(plane.geometry,new T.ShaderMaterial({
    name:'Wake gradients',uniforms:{stateMap:map},depthTest:false,depthWrite:false,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform highp sampler2D stateMap;
      layout(location=1) out highp vec2 unused;
      void main(){
        unused=vec2(0.);
        ivec2 p=ivec2(gl_FragCoord.xy),d=ivec2(1,0);
        ivec2 hi=textureSize(stateMap,0)-1;
        float x=texelFetch(stateMap,max(p-d,ivec2(0)),0).r-texelFetch(stateMap,min(p+d,hi),0).r;
        float z=texelFetch(stateMap,max(p-d.yx,ivec2(0)),0).r-texelFetch(stateMap,min(p+d.yx,hi),0).r;
        gl_FragColor=vec4(x,z,texelFetch(stateMap,p,0).ba);
      }`
  }));
  slopes.frustumCulled=false;
  let resolved=false;
  function surface(pixels){
    // On a small viewport the five existing per-pixel reads may cost
    // less than another pass. No work on diagnostics or dormant wakes.
    if(!active||u.fresh.value||pixels<4*n*n)return map.value;
    if(!resolved){
      const prev=renderer.getRenderTarget();
      renderer.setRenderTarget(b);
      renderer.render(slopes,camera);
      renderer.setRenderTarget(prev);
      resolved=true;
    }
    return b.texture;
  }
  // The latest rendered pose and the last completed 60 Hz sample are
  // different at fractional frame rates. Keep both to avoid alternating
  // pressure impulses as a frame crosses one or more simulation ticks.
  const prior={},now={};
  let active=false,balance=0,lastX=0,lastZ=0,lastYaw=0,ox=0,oz=0;
  let lastSide=0,wet=0,band=0;
  function align(x,z,yaw){
    const angle=lastYaw-yaw;
    residual.value.set(x-lastX,z-lastZ,Math.cos(angle),Math.sin(angle));
  }
  function update(dt, game) {
    if(!game?.active){
      active=false;balance=0;region.value.z=0;residual.value.set(0,0,1,0);return;
    }
    dt=Math.max(0,Math.min(.08,dt));
    const {position,rotation}=game.boat;
    const x=position.x,z=position.z,theta=rotation.y;
    const blade=game.blade, motor=Boolean(game.launch);
    now.x=x;now.z=z;now.yaw=theta;now.elapsed=game.elapsed;
    now.side=blade.side;now.bx=blade.x;now.bz=blade.z;
    now.wet=game.finished?0:blade.wet;
    now.throttle=game.throttle;
    now.speed=game.speed;
    now.pitch=motor?Math.sin(rotation.x||0):0;
    now.lift=motor?(game.planingLift??0):0;
    now.heel=T.MathUtils.clamp(-rotation.z*2.57,-.57,.57);
    let approach=0;
    const reset=!active||motor!==u.motor.value||prior.elapsed>game.elapsed||
      (dt>0&&game.elapsed>0&&game.elapsed<=dt+1e-10&&prior.elapsed===game.elapsed&&!game.finished)||
      Math.hypot(x-prior.x,z-prior.z)>3;
    if(reset) {
      extent=motor?(low?26.4:38.4):(low?15:22.5);
      cell=extent/n;
      const speed=motor?2.49:1.95,k=9.81/(speed*speed),courant=speed*step/cell;
      if(courant>=Math.SQRT1_2)throw Error('Wake Courant limit exceeded');
      u.span.value=extent;u.dx.value=cell;u.c2.value=courant*courant;
      u.dispersion.value.set(k,1/Math.tanh(k*2.5));
      u.motor.value=motor;
      band=0;
      Object.assign(prior,now);
      // A first frame can already contain four substeps. Reconstruct the
      // short approach from the hull speed instead of stamping it in place.
      const run=(game.speed||0)*Math.min(dt,game.elapsed);
      prior.x-=run*Math.sin(theta);prior.z-=run*Math.cos(theta);
      prior.bx+=prior.x-x;prior.bz+=prior.z-z;
      // The runabout enters at speed. Bring six tenths of a second of
      // its approach into the local field, along the incoming heading.
      // Limit the rewind to 3.6 m to stay within the navigable inlet.
      if(motor&&game.speed>1&&game.elapsed<=dt+1e-10)
        approach=Math.min(36,Math.floor(3.6/(step*game.speed)));
      lastX=ox=prior.x-step*approach*game.speed*Math.sin(theta);
      lastZ=oz=prior.z-step*approach*game.speed*Math.cos(theta);
      lastYaw=theta;balance=0;
      advection.value.set(0,0,0,0);
      lastSide=now.side;wet=now.wet;
      region.value.z=0;
      u.fresh.value=true;
    }
    active=true;
    balance+=dt;
    const count=Math.floor((balance+1e-10)/step);
    if(!count&&!approach){align(x,z,theta);Object.assign(prior,now);return;}
    balance=Math.max(0,balance-count*step);
    bed??=makeWakeBed(sim);
    bed.update(x,z);
    u.bathymetry.value=bed.texture;
    u.wideBed.value=motor?bed.wideBed():bed.texture;
    const prev=renderer.getRenderTarget();
    const turn=Math.atan2(Math.sin(theta-prior.yaw),Math.cos(theta-prior.yaw));
    const handoff=prior.side!==now.side;
    for(let i=1-approach;i<=count;i++){
      const lag=balance+(count-i)*step;
      const f=i<=0?0:T.MathUtils.clamp(1-lag/dt,0,1);
      const yaw=prior.yaw+turn*f,s=Math.sin(yaw),c=Math.cos(yaw);
      const past=i<0?i*step*now.speed:0;
      const px=prior.x+(x-prior.x)*f+s*past,pz=prior.z+(z-prior.z)*f+c*past;
      sim.sample(px,pz,current);
      const vx=(px-lastX)/step-current.vx,vz=(pz-lastZ)/step-current.vz;
      const relSpeed=Math.hypot(vx,vz);
      u.speedHead.value=relSpeed*relSpeed/9.81;
      const drive=Math.min(1.33,relSpeed*.26);
      // Never interpolate a wet source across the boat when hands swap.
      const rx=handoff ? now.bx-x : prior.bx+(now.bx-prior.bx)*f-px;
      const rz=handoff ? now.bz-z : prior.bz+(now.bz-prior.bz)*f-pz;
      const force=handoff ? now.wet : prior.wet+(now.wet-prior.wet)*f;
      // Carry patches with the fluid. Recentre only in exact texel steps
      // to avoid numerically smearing the trail when moving at low speed.
      ox+=step*current.vx;oz+=step*current.vz;
      // Ambient current is already carried by the translating patch.
      // Integrate both repeating texture phases without the texel snaps.
      const uv=advection.value,dx=step*current.vx,dz=step*current.vz;
      uv.set((uv.x-.41*(.82*dx-.57*dz))%1,(uv.y-.41*(.57*dx+.82*dz))%1,
             (uv.z-.87*dx)%1,(uv.w-.87*dz)%1);
      // Bias the large patch astern, retaining old yaw changes even when
      // the camera swings to the far side of the boat.
      const aft=motor?extent*.15:0;
      const sx=Math.round((px-aft*s-ox)/cell),sz=Math.round((pz-aft*c-oz)/cell);
      ox+=sx*cell;oz+=sz*cell;
      u.origin.value.set(ox-bed.x,oz-bed.z);
      u.shift.value.set(sx/n,sz/n);
      u.pose.value.set(px-ox,pz-oz,s,c);
      if(motor){
        // Follow the hull's own trim and planing lift. Fore and aft
        // reference drafts come from the launch keel at +0.86 and -1.52 m.
        const pitch=T.MathUtils.lerp(prior.pitch,now.pitch,f);
        const lift=T.MathUtils.lerp(prior.lift,now.lift,f);
        // Integrate the volume carried by dynamic lift. Quadratic fit to
        // the launch's submerged hull stations over 0–72 mm of lift and
        // -0.105 to +0.025 radians trim, including the curved transom.
        const trim=T.MathUtils.clamp(pitch,-.105,.025);
        const volume=lift*(4.83-3.42*lift+4.59*trim)+trim*(1.06-4.32*trim);
        u.weight.value.set(T.MathUtils.clamp((.259-lift+.86*pitch)/.196,.4,1.4),
                           T.MathUtils.clamp((.276-lift-1.52*pitch)/.29,.52,1.45),
                           T.MathUtils.clamp(lift/.072,0,1),
                           T.MathUtils.clamp(volume,0,.264)/(Math.PI*.59*1.22));
        // A submerged source transmits short pressure waves weakly.
        // Use exp(-k*d) at the top of the propeller's 143 mm orbit.
        // Keep the pulse in the entrained air at full strength.
        const depth=Math.max(0,.462-.143-lift-1.61*pitch);
        u.tipTransfer.value.set(Math.exp(-6.5*depth),Math.exp(-11*depth));
        // Quantise to the grid and normalise by the actual squared
        // separation. Each direction contributes half the Laplacian.
        const distance=cell*Math.round(1.25/(cell*(band<2?1:Math.SQRT2)));
        const xHop=band===1?0:band===3?-distance:distance;
        const zHop=band===0?0:distance;
        u.longHop.value.set(xHop,zHop,2*4.4*step*step/(xHop*xHop+zHop*zHop));
        band=(band+1)%4;
        const heel=T.MathUtils.lerp(prior.heel,now.heel,f);
        const speed=T.MathUtils.lerp(prior.speed,now.speed,f);
        u.drive.value.set(T.MathUtils.lerp(prior.throttle,now.throttle,f),
          Math.min(1.25,speed*.124),heel,game.elapsed-lag);
        // At the aft chine the local transverse velocity combines skid
        // and rotation about the hull centre. A positive yaw sweeps the
        // stern to -X even as the deeper +X chine bears the pressure.
        const omega=Math.sin(yaw-lastYaw)/step;
        const sweep=vx*c-vz*s-1.85*omega;
        const kick=T.MathUtils.clamp(.55*sweep,-1,1)*T.MathUtils.smoothstep(Math.abs(omega),.03,.32)
                  *T.MathUtils.smoothstep(speed,.8,3.7);
        // Compare the drive target in kayak.js with the axial inflow.
        // Recompute at the wake tick so the pulse follows the helm even
        // when a frame crosses several steps.
        const demand=.11+11.03*u.drive.value.x**.96;
        const excess=T.MathUtils.smoothstep(demand-(vx*s+vz*c),.12,3.12);
        u.boil.value.set(excess,-.22*kick);
        u.fans.value.set(1-heel-.65*kick+.24*Math.max(0,-kick),
                         1+heel+.65*kick+.24*Math.max(0,kick)).clampScalar(.43,1.8);
      }
      u.release.value=lastSide===now.side?Math.max(0,wet-force):0;
      u.stroke.value.set(rx*c-rz*s,rx*s+rz*c,force,drive);
      u.prior.value=a.texture;
      u.priorDrift.value=a.textures[1];
      // Initial two draws clear both complete targets. Restrict the short
      // run-in to a rectangle around the incoming hull and its wake. Once
      // play begins both fields resume their usual free propagation.
      if(i<0&&i>2-approach){
        const hx=4.1*Math.abs(c)+6.35*Math.abs(s);
        const hz=4.1*Math.abs(s)+6.35*Math.abs(c);
        const cx=n*.5+(px-ox-2.42*s)/cell,cy=n*.5+(pz-oz-2.42*c)/cell;
        b.scissor.set(Math.floor(cx-hx/cell),Math.floor(cy-hz/cell),
          Math.ceil(2*hx/cell)+1,Math.ceil(2*hz/cell)+1);
        b.scissorTest=true;
      }else b.scissorTest=false;
      renderer.setRenderTarget(b);renderer.render(plane,camera);
      b.scissorTest=false;
      const old=a;a=b;b=old;u.fresh.value=false;
      lastX=px;lastZ=pz;lastYaw=yaw;lastSide=now.side;wet=force;
    }
    renderer.setRenderTarget(prev);
    resolved=false;
    map.value=a.texture;drift.value=a.textures[1];region.value.set(ox,oz,1/extent,cell);
    align(x,z,theta);
    Object.assign(prior,now);
  }
  // Explicit test hook. Never called from the render loop.
  function inspect() {
    if(!active||u.fresh.value)return null;
    const gl=renderer.getContext(),prev=renderer.getRenderTarget();
    const pixels=new Float32Array(n*n*4);
    renderer.setRenderTarget(a);
    gl.readPixels(0,0,n,n,gl.RGBA,gl.FLOAT,pixels);
    renderer.setRenderTarget(prev);
    let min=0,max=0,wet=0,foam=0,bad=0;
    for(let i=0;i<pixels.length;i+=4){
      const h=pixels[i];
      if(!Number.isFinite(h+pixels[i+1]+pixels[i+2]+pixels[i+3]))bad++;
      min=Math.min(min,h);max=Math.max(max,h);
      if(Math.abs(h)>.0005)wet++;
      if(pixels[i+2]>.05)foam++;
    }
    return {dimension:n,extent,min,max,wet,foam,bad};
  }
  return {map,region,residual,drift,advection,update,surface,inspect};
}
