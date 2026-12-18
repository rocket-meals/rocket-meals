// A 4.1 m lake runabout. Dimensions in metres, +z towards the bow. The
// stern, cockpit and foredeck share station curves with the brightwork.
import * as T from 'three';
import {fitBezels,fitInstruments} from './instruments.js';
import {clamp, smooth} from './world.js';
import {Surface} from './paddler.js';
import {wakeCoordGLSL} from './wake.js';
import {surfaceLevel} from './river-level.js';
import {cloudVertex} from './cloud-light.js';
import {hullLightGLSL} from './hull-light.js';
import {reflectedLightGLSL} from './return-light.js';

const {sin,cos,sqrt,abs,pow,PI}=Math;
const TAU=2*PI, V=(...xyz)=>new T.Vector3(...xyz);
const MAHOGANY=0x9f5033, CEDAR=0xbd7141, WALNUT=0x743d27;
const IVORY=0xf6ebc2, NAVY=0x10283a, HIDE=0xdab48c, DARK=0x141c23, SILVER=0xd9e0e1;
const HULL=2.33,TRANSOM=3.32,CHROME=4.32;
const sides=[-1,1];
const driverX=-.274, hipY=.267, hipZ=-.36, shoulderY=.448, headY=.627;

// The scenery reflection excludes the boat. It is complete before either
// boat draw (the separate vessel mirror and the main view). Reuse its
// mip chain for clear coat, chrome and the raked glass.
function scenicMirror(shader,mirror){
  shader.uniforms.launchScenery={value:mirror?.texture??null};
  shader.uniforms.launchProject={value:mirror?.matrix??new T.Matrix4()};
}
const lakeLight=/* glsl */`
  #include <lights_pars_begin>
  uniform sampler2D launchScenery;
  uniform mat4 launchProject;
  vec3 lakeRadiance(vec3 ray,float spread) {
    // Project directions, never points on the horizontal lake. This keeps
    // the trees fixed when the boat moves between mirror updates. Fade to
    // the broad sky at the four edges and below the far shore.
    vec4 clip=launchProject*vec4(ray,0.);
    vec2 uv=clip.xy/max(.2,clip.w);
    vec2 edge=abs(uv-.5);
    float seen=(1.-smoothstep(.37,.498,max(edge.x,edge.y)))
                *smoothstep(.2,.45,clip.w)*smoothstep(-.015,.037,ray.y);
    vec3 reflected=vec3(0.);
    if(seen>0.){
      float width=.69*float(textureSize(launchScenery,0).y)*spread/clip.w;
      reflected=textureLod(launchScenery,uv,log2(max(1.,width))).rgb;
      if(seen>=1.)return reflected;
    }
    vec3 sky=vec3(0.),haze=vec3(0.);
    #if NUM_HEMI_LIGHTS > 0
      sky=hemisphereLights[0].skyColor;
      haze=sky;
    #endif
    #ifdef USE_FOG
      haze=fogColor;
    #endif
    float ridge=.135+.053*sin(8.*ray.x-7.*ray.z)+.017*sin(31.*ray.z+11.*ray.x);
    float penumbra=.052+2.9*spread;
    float openSky=smoothstep(ridge-penumbra,ridge+penumbra,ray.y);
    vec3 low=sky*mix(vec3(.032,.083,.076),vec3(.059,.077,.041),smoothstep(-.32,.035,ray.y));
    vec3 high=mix(haze*.96,sky*.49,smoothstep(.13,.76,ray.y));
    #if NUM_DIR_LIGHTS > 0
      float facing=saturate(dot(mat3(viewMatrix)*ray,directionalLights[0].direction));
      // A low sun lights the horizon even when the open sky is dim.
      high+=directionalLights[0].color*(.38*pow(facing,12.)+1.91*pow(facing,96.));
    #endif
    vec3 light=mix(low,high,openSky);
    return mix(light,reflected,seen);
  }
`;
const waterLight=/* glsl */`
  uniform vec2 lakeState; // wind strength and stage at the boat
  #ifdef RUNABOUT_WATER
    ${wakeCoordGLSL}
    uniform sampler2D launchWind,launchWake;
    float launchFoam(vec2 hit){
      if(wakeRegion.z<=0.)return 0.;
      vec2 air=textureLod(launchWake,.5+wakeCoord(hit),0.).ba;
      return smoothstep(.04,.38,air.x+.27*air.y);
    }
  #endif
  // A downward reflection sees the lake before it reaches the sky.
  // Intersect the mean stage. The long-wave slopes and the entrained
  // air come from the same active textures as the surrounding water.
  vec4 waterReturn(inout vec3 ray,vec3 eyeToSurface){
    vec2 slope=vec2(0.);
    float foam=0.;
    #ifdef RUNABOUT_WATER
      vec3 p=cameraPosition+eyeToSurface*mat3(viewMatrix);
      vec2 hit=p.xz+ray.xz*max(.0,p.y-lakeState.y)/max(.18,-ray.y);
      slope=(textureLod(launchWind,hit/26.4,1.45).rg-.5)*vec2(.55,.70)*lakeState.x;
      foam=launchFoam(hit);
    #endif
    vec3 n=normalize(vec3(slope.x,1.,slope.y));
    float mu=saturate(-dot(n,ray));
    float F=.0204+.9796*pow(1.-mu,5.);
    F*=smoothstep(.0,.084,-ray.y)*(1.-.71*foam);
    ray=reflect(ray,n);
    vec3 pool=vec3(.014,.051,.047);
    #if NUM_HEMI_LIGHTS > 0
      pool=mix(pool,.46*hemisphereLights[0].skyColor,foam);
    #endif
    return vec4(pool,F);
  }
`;

// The main shadow atlas is static. Trace rays against the animated skipper
// and the transom-facing bench, both in metres relative to the hull.
const cockpitLight=/* glsl */`
  uniform vec3 skipperHead;
  // Integrate the overlap of a narrow inlay with a pixel. A projected
  // line thinner than one pixel fades to its true covered fraction.
  float inlay(float offset,float radius){
    float w=max(.00001,fwidth(offset));
    return clamp((radius+.5*w-abs(offset))/w,.0,min(1.,2.*radius/w));
  }
  float occluder(vec3 p,vec3 ray,vec3 scaleInv){
    vec3 q=p*scaleInv,v=ray*scaleInv;
    float t=max(0.,-dot(q,v)/max(.001,dot(v,v)));
    vec3 r=q+v*t;
    return smoothstep(.01,.09,t)*(1.-smoothstep(.67,1.54,dot(r,r)));
  }
  float cockpitShadow(vec3 p,vec3 ray){
    vec3 chest=mix(vec3(${driverX},${hipY},${hipZ}),skipperHead,.56);
    float body=occluder(p-chest,ray,vec3(4.1,3.22,5.88));
    float cap=occluder(p-skipperHead,ray,vec3(8.3,7.3,7.15));
    float bench=0.;
    if(abs(ray.z)>.018){
      float t=(-.62-p.z)/ray.z;
      vec2 delta=abs(p.xy+t*ray.xy-vec2(0.,.396))-vec2(.54,.164);
      float edge=max(delta.x,delta.y);
      float blur=.02+.032*clamp(t,0.,3.);
      bench=smoothstep(.08,.16,t)*(1.-smoothstep(-blur,blur,edge));
    }
    return max(max(body,cap),bench);
  }
`;

// Material codes above one select the grain's orientation, or polished
// metal. The layout and grain are fixed in object space. Plank seams
// fade with their projected width to avoid shimmer at chase distances.
function varnish(sunDir,head,mirror,water,lakeState,maps){
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:1});
  if(water?.wind?.texture&&water.wakeMap)mat.defines.RUNABOUT_WATER=1;
  if(mat.defines.RUNABOUT_WATER&&maps?.lightReach)mat.defines.RUNABOUT_RETURN=1;
  mat.onBeforeCompile=shader=>{
    scenicMirror(shader,mirror);
    shader.uniforms.lakeState={value:lakeState};
    if(mat.defines.RUNABOUT_WATER){
      // map.value swaps after every wake step. Keep the uniform itself.
      Object.assign(shader.uniforms,{
        launchWind:{value:water.wind.texture},launchWake:water.wakeMap,
        wakeRegion:water.wakeRegion,wakeResidual:water.wakeResidual,
        hullPose:water.hullPose,motor:water.motor
      });
    }
    shader.uniforms.launchSun={value:sunDir};
    shader.uniforms.skipperHead={value:head};
    const vary='varying vec3 woodPoint, lightRay, glossRay; varying float coat;\n';
    shader.vertexShader=vary+'attribute float finish; uniform vec3 launchSun;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        woodPoint=position;
        coat=finish;
        lightRay=vec3(0.);
        glossRay=vec3(0.);
        if(finish<0.)lightRay=inverseTransformDirection(launchSun,modelMatrix);
        if(finish< -1. && finish> -2.){
          vec3 eye=(cameraPosition-modelMatrix[3].xyz)*mat3(modelMatrix);
          glossRay=reflect(normalize(position-eye),normal);
        }
      `);
    if(mat.defines.RUNABOUT_RETURN){
      Object.assign(shader.uniforms,maps,maps.sunlightDepth.cloud.uniforms);
      shader.vertexShader=cloudVertex+shader.vertexShader.replace('#include <project_vertex>',`
        vSunBeam=1.;
        if(finish< -2.&&finish> -4.)
          vSunBeam=cloudLight((modelMatrix*vec4(transformed,1.)).xyz);
        #include <project_vertex>`);
      shader.fragmentShader=shader.fragmentShader.replace('void main() {',`
        varying float vSunBeam;
        uniform highp sampler2DShadow sunlightDepth;
        ${hullLightGLSL}
        ${reflectedLightGLSL}
        void main() {`);
    }
    shader.fragmentShader=vary+cockpitLight+shader.fragmentShader
      .replace('#include <lights_pars_begin>',lakeLight+waterLight)
      .replace('#include <roughnessmap_fragment>',`
        float kind=floor(abs(coat));
        float roughnessFactor=fract(abs(coat));
        vec3 q=woodPoint;
        // The cockpit also uses the stern grain. Limit the water lighting
        // and wet band to the side planking and curved transom.
        bool outside=kind==2.||(kind==3.&&q.z< -1.96);
        vec2 slope=vec2(0.);
        float caulking=0.;
        if(kind==5.||kind==6.){
          float resolved=1.-smoothstep(.0007,.004,length(fwidth(q)));
          vec3 cell=fract(floor(q*(kind==5.?624.:810.))*.1031);
          cell+=dot(cell,cell.yzx+33.33);
          float speck=fract((cell.x+cell.y)*cell.z)-.5;
          // Skin and woven glove pick up different amounts of sky.
          roughnessFactor+=.146*speck*resolved;
          diffuseColor.rgb*=1.+(kind==5.?.115:.39)*speck*resolved;
          if(kind==5.)diffuseColor.rgb*=1.+.042*sin(232.*q.x+39.*q.y+sin(q.z*53.));
        }else if(kind==7.){
          float grain=sin(atan(q.x,q.y)*6.+820.*length(q.xy)+2.8*sin(203.*q.z));
          diffuseColor.rgb*=.97+.14*grain;
          roughnessFactor-=.043*grain;
        }else if(kind>=1.&&kind<4.){
          vec2 uv=kind<1.5 ? q.xz : (kind<2.5 ? vec2(q.y-.057*q.z*q.z,q.z) : q.yx);
          uv.x*=kind<1.5?12.4:10.7;
          float id=floor(uv.x+.5);
          float seed=fract(sin(id*873.31+10.13)*437.03);
          float u=uv.y+3.7*seed;
          float strip=uv.x+.062*sin(u*5.02+uv.x*1.7)+.039*sin(u*9.77+7.*seed);
          float ring=sin(21.*strip+7.92*seed+sin(5.14*strip-4.*u));
          float fiber=sin(72.*strip+ring*2.2+sin(7.7*u+17.*strip));
          float resolution=max(.001,fwidth(uv.x));
          float edge=abs(fract(uv.x)-.5);
          // Integrate the stripe over a pixel rather than thresholding at
          // the centre. The caulking is only about 4 mm wide.
          float caulk=clamp((.024+resolution*.5-edge)/resolution,0.,min(.048/resolution,1.));
          caulk*=1.-smoothstep(.21,.74,resolution);
          ring*=1.-smoothstep(.06,.25,resolution);
          float grain=1.+.088*ring
                       +.094*fiber*(1.-smoothstep(.02,.09,resolution));
          grain*=.855+.29*seed+.056*sin(7.71*strip+seed);
          diffuseColor.rgb*=grain;
          vec3 ivory=vec3(.92,.83,.54);
          if(kind==1.){
            // Covering boards have a double ivory edge on both sides.
            // Evaluate it and the recessed hatch bead on the wood itself.
            float beam=(fract(abs(coat))-.1)*1.25;
            float trim=inlay(beam-.804,.008)+inlay(beam-.9665,.0065);
            float border=inlay(beam-.885,.081);
            vec2 hatch=abs(q.xz+vec2(0.,1.388))-vec2(.4575,.455);
            caulking=inlay(max(hatch.x,hatch.y),.0058);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.61,.39),caulk*.67);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.175,.046,.020)*grain,border);
            diffuseColor.rgb=mix(diffuseColor.rgb,ivory,trim);
            roughnessFactor=.255+.047*trim+.26*caulking;
            // A planed strip carries a fraction of a degree of camber.
            // Keep the long grain coherent when the boat pitches.
            float dip=sin(6.283*uv.x)*(.0034+.0041*seed);
            slope=vec2(dip+.003*(seed-.5)+.0016*ring,
              .0024*sin(21.*q.z+5.*q.x+2.*seed));
            slope*=1.-smoothstep(.13,.52,resolution);
          }else{
            diffuseColor.rgb*=1.-caulk*.61;
            if(kind==2.){
              float stripe=inlay(q.y-(.242+.017*q.z+.021*q.z*q.z),.0048);
              diffuseColor.rgb=mix(diffuseColor.rgb,ivory,stripe);
            }
          }
          roughnessFactor+=.017*ring-.047;
          // A dark wet band just above the boot stripe, including the stern.
          if(outside){
            float wet=1.-smoothstep(.04,.194,q.y);
            diffuseColor.rgb*=1.-.31*wet;
            roughnessFactor-=.028*wet;
          }
        }
      `)
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        if(kind==1.){
          vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
          vec3 rise=dy*dot(dFdx(q.xz),slope)-dx*dot(dFdy(q.xz),slope);
          float area=max(.00000001,dot(normal,cross(dx,dy)));
          normal=normalize(normal+cross(rise,normal)/area);
        }
      `)
      .replace('#include <metalnessmap_fragment>',`
        float metalnessFactor=kind==4.?.81:0.;
      `)
      .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
        float occlusion=1.;
        if(coat<0.){
          float lit=1.-.92*cockpitShadow(q,lightRay);
          float opening=1.-smoothstep(.56,.68,abs(q.x));
          opening*=1.-smoothstep(.703,.82,abs(q.z+.087));
          occlusion=mix(1.,.27+.73*smoothstep(.12,.48,q.y),opening);
          // Mounting plates on the bright cedar leave a narrow contact.
          if(kind==1.){
            if(q.z<-.8){
              vec2 vent=max(abs(vec2(abs(q.x)-.551,q.z+1.353))-vec2(.057,.156),0.);
              vec2 hinge=max(abs(vec2(abs(q.x)-.302,q.z+.94))-vec2(.036,.031),0.);
              float d=min(dot(vent,vent),dot(hinge,hinge));
              occlusion*=.5+.5*smoothstep(.0,.001,d);
            }else if(q.z>1.6){
              vec2 bow=q.xz-vec2(0.,1.79);
              occlusion*=.47+.53*smoothstep(.0006,.0095,dot(bow,bow));
            }else if(q.z>.17&&q.z<.73){
              float mount=q.z+.38*pow(abs(q.x)/.624,2.64)-.65;
              occlusion*=.47+.53*smoothstep(.008,.067,abs(mount));
            }
          }
          // Soft contact at the upholstered coaming and on the seat.
          vec2 foot=(q.yz-vec2(.342,-.739))*vec2(7.2,5.4);
          occlusion*=mix(.28,1.,smoothstep(.026,1.62,dot(foot,foot)));
          vec3 torso=q-vec3(${driverX},.40,${hipZ});
          occlusion*=.39+.61*smoothstep(.028,.146,dot(torso,torso));
          reflectedLight.indirectDiffuse*=occlusion;
          lit*=occlusion;
          reflectedLight.directDiffuse*=lit;
          reflectedLight.directSpecular*=lit;
        }
      `)
      .replace('#include <aomap_fragment>',`
        #if defined(RUNABOUT_RETURN) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && NUM_DIR_LIGHTS > 0
          {
            vec3 p=cameraPosition-vViewPosition*mat3(viewMatrix);
            vec3 wall=inverseTransformDirection(normal,viewMatrix);
            float h=p.y-lakeState.y;
            // Project all four lanes before testing the transom boundary.
            float solar=riverReturn(p,wall,h,outside);
            if(solar>0.){
              // The static sun map excludes the moving boat. Reject rays
              // shadowed by the hull and soften returns from aerated water.
              vec2 hit=p.xz+lightDir.xz*(h/max(.105,lightDir.y));
              solar*=1.-boatShade(localBoat(hit-hullPose.xy),lightDir,0.);
              solar*=1.-.71*launchFoam(hit);
              reflectedLight.indirectDiffuse+=directionalLights[0].color*diffuseColor.rgb
                         *(RECIPROCAL_PI*vSunBeam*solar);
            }
          }
        #endif
        #include <aomap_fragment>`)
      .replace('#include <opaque_fragment>',`
        vec3 viewDir=normalize(vViewPosition);
        vec3 wr=inverseTransformDirection(reflect(-viewDir,normal),viewMatrix);
        float grazing=1.-saturate(dot(viewDir,normal));
        if(kind==5.||kind==6.){
          // Soft fabric edges and a warm, thin rim on bare fingertips.
          vec3 fill=(kind==5.?vec3(.32,.17,.096):vec3(.075,.095,.11));
          outgoingLight+=fill*(.084+.44*pow(grazing,3.));
          outgoingLight+=vec3(.19,.22,.26)*diffuseColor.rgb;
        }else if(kind>0.){
          float spread=kind==4.?.037:kind==1.?.011:.024;
          vec4 water=vec4(0.,0.,0.,1.);
          if(outside&&wr.y<0.){
            water=waterReturn(wr,-vViewPosition);
            spread=.068;
          }
          vec3 env=mix(water.rgb,lakeRadiance(wr,spread),water.a)*occlusion;
          float rim=pow(grazing,5.);
          if(kind==4.){
            // Smooth the sharp horizon on hardware thinner than one pixel.
            float blur=smoothstep(.21,1.43,length(fwidth(normal)));
            #if NUM_HEMI_LIGHTS > 0
              vec3 skylight=hemisphereLights[0].skyColor;
              if(coat<0.&&q.y>.275){
                // Reflected cedar below the rail and filtered daylight
                // above the ridge give the narrow trim a rounded profile.
                float cover=smoothstep(.03,.63,-wr.y);
                vec3 wood=vec3(.23,.079,.032)*skylight*occlusion;
                env=mix(env,wood,.58*cover);
                env+=.13*skylight*exp(-72.*(wr.y+.081)*(wr.y+.081));
              }
              env=mix(env,skylight*.48*occlusion,.54*blur);
            #endif
            outgoingLight+=env*mix(diffuseColor.rgb,vec3(1.),rim)*.96;
            #if NUM_DIR_LIGHTS > 0
              // Very narrow chrome tubes resolve to a fraction of a pixel.
              // Include a filtered daylight lobe for that width.
              float edge=smoothstep(-.31,.68,dot(normal,directionalLights[0].direction));
              outgoingLight+=directLight.color*edge*(.047+.11*grazing)*occlusion;
            #endif
          }else{
            // The skipper and backrest interrupt the bright sweep on the hatch.
            if(kind==1.)env*=1.-.82*cockpitShadow(q,glossRay);
            float fresnel=.047+.76*rim;
            outgoingLight+=fresnel*(env-.79*totalDiffuse);
            outgoingLight*=1.-.88*caulking;
          }
        }else if(coat>.44){
          #if NUM_DIR_LIGHTS > 0
            // A soft edge on the cap, sleeves and vest in direct backlight.
            float facing=smoothstep(-.34,.46,dot(normal,directionalLights[0].direction));
            float back=smoothstep(.06,.93,dot(-viewDir,directionalLights[0].direction));
            float velvet=pow(grazing,2.6);
            outgoingLight+=.47*facing*back*velvet*directLight.color*(.27+sqrt(diffuseColor.rgb));
          #endif
        }
        #include <opaque_fragment>
      `);
  };
  return mat;
}

const beam=z=>z<0?.76-.096*(z/2.05)**2:.76*pow(Math.max(.00001,1-(z/2.05)**2.1),.79);
const rail=z=>.30+.017*z+.021*z*z;
const stern=x=>-2.05+.069*(x/.668)**2;
const deck=(x,z)=>rail(z)+.046*(1-(x/beam(z))**2);
const back=-.792, front=.618;
function opening(z){
  const reach=Math.min(z-back,front-z);
  const d=Math.max(0,1-reach/.124);
  return .467+.124*sqrt(Math.max(0,1-d*d));
}

function hull(parent,material,mirror){
  // Multi-chine bottom, tumblehome at the transom, rising sheer forward.
  const shell=new Surface();
  function profile(z){
    const r=rail(z), turn=smooth(.64,2.06,z),b=beam(z);
    return [[0,-.276+.26*turn],[.63,-.17+.154*turn],[.86,-.093+.079*turn],
      [.917,-.018],[.941,.003],[.948,.029],[.974,.097],[1,r-.068],[1,r-.026],[.995,r],[.978,r+.005]]
      .map(([u,y])=>[u*b,y]);
  }
  function section(z,j,s) {
    const [a,y]=profile(z)[j];
    const x=a*s;
    return [x,y,z+(stern(a)+2.05)*(1-smooth(-2.05,-1.15,z))];
  }
  for(const side of sides) {
    for(const [j0,j1,paint,finish] of [[0,4,NAVY,.39],[4,5,IVORY,.39],[5,9,MAHOGANY,HULL],[9,10,WALNUT,.33]]) {
      shell.grid(j1-j0,76,(u,t)=>{
        const z=-2.05+4.1*t, j=j0+Math.round(u*(j1-j0));
        return [...section(z,j,side),paint,finish,.78+.22*j/10];
      },false,side<0);
    }
    // Curved stern. Horizontal plank seams continue across the centreline.
    // The lowest row narrows to one point. Fan out to the first chine
    // to avoid zero-area faces and undefined normals at the keel.
    const keel=shell.pos.length/3,spans=14;
    shell.vertex(...section(-2.05,0,side),NAVY,.39,.93);
    for(let i=1;i<=spans;i++){
      const a=keel+i;
      if(side>0)shell.index.push(keel,a,a+1);
      else shell.index.push(keel,a+1,a);
    }
    for(const [j0,j1,paint,finish] of [[1,4,NAVY,.39],[4,5,IVORY,.39],[5,10,MAHOGANY,TRANSOM]]) {
      shell.grid(spans,j1-j0,(u,t,j)=>{
        const [x,y]=section(-2.05,j+j0,side);
        return [x*u,y,stern(x*u),paint,finish,.93];
      },false,side>0);
    }
    const rub=[];
    for(let j=0;j<=42;j++){
      const z=-2.05+4.10*j/42;
      const [x,y,w]=section(z,9,side);
      rub.push([x,y-.01,w]);
    }
    shell.tube(DARK,.021,rub,.47);
    shell.tube(SILVER,.014,rub.map(([x,y,z])=>[x+side*.013,y+.003,z]),CHROME);
  }
  // Deck crown in three sections surrounding a recessed oval cockpit.
  for(const [z0,z1] of [[-2.05,back],[back,front],[front,2.05]]){
    const open=z0===back;
    for(const side of sides) {
      // The narrow side decks follow the same crown as the full-width
      // planking. Three spans across each strip resolve that curvature.
      shell.grid(open?3:12,36,(u,t)=>{
        const z=z0+(z1-z0)*t, half=beam(z),start=open?opening(z):0;
        const x=side*(start+u*(half-start)),w=z+(stern(x)+2.05)*(1-smooth(-2.05,-1.15,z));
        // The fractional finish on the deck carries the fraction of
        // half-beam. It follows the planks through the curved transom.
        return [x,deck(x,z),w,open?MAHOGANY:CEDAR,1.1+.8*abs(x)/half,.91+.09*(1-u)];
      },false,side>0);
    }
  }
  fittings(shell);
  cockpit(shell);
  windshield(parent,shell,mirror);
  const gear=runningGear(parent,material,shell);
  shell.mesh(parent,material,'Cedar planking, cockpit and brightwork',true);
  return gear;
}

// Inclined direct drive. The shaft, stuffing box, V-strut and rudder shoe
// stay in the hull batch. Only the screw and the rudder have moving pivots.
function runningGear(parent,material,shell) {
  const bronze=0xb87a3e, polished=0xe2a457, alloy=5.36;
  const hubZ=-1.61, rake=.224, stockZ=-1.87;
  const axis=z=>[0,-.462+rake*(z-hubZ),z];
  // Keel band runs up the stem forward of the shaft gland.
  const band=Array.from({length:29},(_,i)=>{
    const z=-.802+.092*i;
    return [0,-.273+.26*smooth(.64,2.06,z),z];
  });
  shell.tube(bronze,.011,band,alloy,false,30);
  shell.oval(bronze,0,-.272,-.802,.049,.038,.146,alloy);
  shell.tube(SILVER,.013,[axis(hubZ),axis(-.672)],CHROME);
  shell.tube(bronze,.03,[axis(-1.459),axis(-1.285)],alloy);
  for(const z of [-1.459,-1.285]){
    shell.oval(bronze,0,axis(z)[1],z,.031,.031,.018,alloy);
  }
  for(const s of sides) {
    shell.pad(bronze,s*.074,-.256,-1.235,.065,.018,.142,alloy,s*.23);
    shell.tube(bronze,.015,[[s*.074,-.25,-1.235],[s*.01,-.405,-1.375]],alloy);
    for(const z of [-1.281,-1.189]){
      shell.oval(SILVER,s*.074,-.268,z,.009,.005,.009,CHROME,8);
    }
  }
  shell.oval(bronze,0,-.274,stockZ,.055,.023,.078,alloy);
  shell.tube(SILVER,.015,[[0,-.285,stockZ],[0,-.378,stockZ]],CHROME);

  // Three cupped leaves. Blade pitch unwinds towards each swept tip.
  const screw=new Surface();
  screw.oval(bronze,0,0,0,.035,.035,.075,alloy,16);
  screw.oval(SILVER,0,0,-.071,.019,.019,.022,CHROME,8);
  for(let i=0;i<3;i++) {
    screw.grid(12,12,(u,t)=>{
      const a=TAU*u,theta=TAU*i/3+.48*t*t,r=.015+.128*t;
      const pitch=-.95+.57*t,taper=sqrt(1-t**5);
      const chord=(.014+.044*t)*cos(a)*taper;
      const camber=(.0045-.002*t)*sin(a)*taper+.004*cos(a)**2*taper;
      const tangential=chord*cos(pitch)-camber*sin(pitch);
      const z=chord*sin(pitch)+camber*cos(pitch)-.012*t*t;
      return [r*cos(theta)-tangential*sin(theta),r*sin(theta)+tangential*cos(theta),z,
        polished,alloy,.66+.34*t];
    });
  }
  const prop=screw.mesh(parent,material,'Three-blade bronze propeller');
  prop.position.set(...axis(hubZ));
  prop.rotation.x=-Math.atan(rake);

  const foil=new Surface();
  foil.rings(bronze,[
    [-.583,.001,.001,-.08],[-.578,.009,.071,-.08],[-.553,.012,.091,-.076],
    [-.39,.015,.103,-.058],[-.348,.014,.093,-.057],[-.342,.001,.001,-.055]
  ],alloy,.64,16);
  const rudder=foil.mesh(parent,material,'Balanced spade rudder');
  rudder.position.z=stockZ;
  let last=0;
  return (helm,speed,time)=>{
    // Integrate a slowed visual rotation so the blades remain readable
    // on a 30 Hz display and never jump when the throttle changes.
    prop.rotation.z=time<last?0:(prop.rotation.z-(3+1.86*speed)*(time-last))%TAU;
    last=time;
    rudder.rotation.y=.79*helm;
  };
}

// Follow the curve of the transom with the engine outlets, lifting eyes
// and a small cast nameplate. Each fitting is part of the deck draw call.
function fittings(shell) {
  const chrome=(r,points,loop=false)=>shell.tube(SILVER,r,points,CHROME,loop,points.length===2?1:points.length*2);
  function outlet(x,y,r) {
    const z=stern(x);
    shell.oval(DARK,x,y,z-.018,r*.94,r*.94,.009,.75);
    for(const [size,thick,d] of [[1.12,.008,.011],[.91,.008,.036]]) {
      const ring=Array.from({length:16},(_,i)=>{
        const a=TAU*i/16;
        return [x+size*r*cos(a),y+size*r*sin(a),z-d];
      });
      chrome(thick,ring,true);
    }
    shell.grid(18,1,(u,t)=>[x+r*cos(TAU*u),y+r*sin(TAU*u),z-.041+.04*t,SILVER,CHROME]);
  }
  for(const s of sides) {
    outlet(s*.432,.147,.048);
    const x=s*.56,z=stern(x);
    chrome(.009,[[x-.032,.252,z],[x-.018,.21,z-.038],[x+.018,.21,z-.038],[x+.032,.252,z]]);
  }
  const rim=[];
  for(let i=0;i<=20;i++){
    const x=(i-10)*.066;
    rim.push([x,deck(x,-2.05)-.009,stern(x)-.008]);
  }
  chrome(.013,rim);
  const word=[
    [[0,0],[.39,1],[.56,1],[.96,0],null,[.18,.36],[.77,.36]],
    [[.05,1],[.05,0],[.86,0]],
    [[.05,0],[.05,1],[.73,1],[.87,.86],[.87,.63],[.75,.5],[.07,.5]],
    [[.36,0],[.36,1]],
    [[.04,0],[.04,1],[.91,0],[.91,1]],
    [[.89,1],[.06,1],[.06,0],[.89,0],null,[.05,.51],[.71,.51]]
  ];
  for(let j=0;j<word.length;j++) {
    let prev;
    for(const p of word[j]) {
      if(!p){prev=null;continue;}
      const x=(2.5-j)*.094+(.47-p[0])*.057;
      const next=[x,.186+p[1]*.067,stern(x)-.013];
      if(prev)chrome(.006,[prev,next]);
      prev=next;
    }
  }
  // Flush rear engine hatch with a narrow caulk line and two hinges.
  function hatch(u,t) {
    const z=-1.843+.91*t,x=(u-.5)*.915;
    return [x,deck(x,z)+.006,z];
  }
  chrome(.009,[hatch(.41,.135),hatch(.43,.12),hatch(.57,.12),hatch(.59,.135)]);
  for(const s of sides) {
    shell.pad(SILVER,...hatch(.5+.33*s,.992),.071,.012,.061,CHROME);
    for(const z of [-1.79,-.95,1.22]) {
      const x=s*beam(z)*.875,y=deck(x,z);
      shell.oval(SILVER,x,y+.003,z,.034,.013,.091,CHROME);
      for(const o of sides)chrome(.013,[[x,y,z+.033*o],[x,y+.044,z+.039*o]]);
      chrome(.014,[[x,y+.057,z-.094],[x,y+.047,z],[x,y+.057,z+.094]]);
    }
    // Louvered cooling vents, raised chrome rim and individual vanes.
    const x=s*.551,y=deck(x,-1.353),z=-1.353;
    shell.pad(SILVER,x,y+.006,z,.114,.029,.316,CHROME);
    shell.pad(DARK,x,y+.022,z,.089,.014,.29,.51);
    for(let k=-3;k<=3;k++)shell.pad(SILVER,x,y+.029,z+k*.039,.091,.01,.014,CHROME);
    // Polished deck spear and bicolour navigation light.
    const spear=[];
    for(let i=0;i<19;i++){
      const z=.692+1.21*i/18,x=s*(.016+.032*(1-i/18));
      spear.push([x,deck(x,z)+.003,z]);
    }
    chrome(.006,spear);
    shell.oval(s>0?0xef4032:0x119462,s*.043,deck(0,1.79)+.036,1.79,.02,.026,.05,.2);
  }
  shell.oval(SILVER,0,deck(0,1.79)+.016,1.79,.061,.029,.087,CHROME);
  shell.oval(SILVER,0,deck(0,1.79)+.061,1.79,.055,.02,.075,CHROME);
  // Stem band, fitted along the vertical stem.
  chrome(.012,[[0,-.046,2.05],[0,.089,2.059],[0,rail(2.05)-.02,2.056],[0,rail(2.05)+.015,2.018]]);
}

const wheelY=.467,wheelZ=.157;
function cockpit(shell) {
  const lip=[];
  for(let i=0;i<16;i++)lip.push([-.467+.934*i/16,back]);
  function side(s){
    for(let i=0;i<26;i++){
      const z=s===1?back+(front-back)*i/26:front-(front-back)*i/26;
      lip.push([s*opening(z),z]);
    }
  }
  side(1);
  for(let i=0;i<16;i++)lip.push([.467-.934*i/16,front]);
  side(-1);
  shell.grid(lip.length,2,(u,t,j)=>{
    const [x,z]=lip[Math.round(u*lip.length)];
    return [x,-.077+t*(deck(x,z)+.084),z,MAHOGANY,TRANSOM,.22+.6*t];
  });
  const piping=lip.map(([x,z])=>[x,deck(x,z)+.009,z]);
  shell.tube(WALNUT,.022,piping,.36,true,lip.length);
  shell.tube(IVORY,.006,piping.map(([x,y,z])=>[x,y+.019,z]),.37,true,lip.length);
  shell.pad(DARK,0,.071,-.1,1.28,.07,1.43,.83);
  // A fitted bench sweeps aft at the centre and wraps around the hips.
  // The visible leather folds share vertices instead of stacking cushions.
  shell.pad(WALNUT,0,.052,-.328,1.11,.217,.524,TRANSOM);
  shell.pad(HIDE,0,.152,-.322,1.094,.126,.498,.68);
  const leather=0xe2d2b3;
  const bolster=x=>(x/.55)**4;
  const first=shell.pos.length;
  shell.rings(leather,[
    [.181,.512,.042,-.553,.37],[.225,.555,.085,-.578,.47],
    [.35,.561,.112,-.609,.68],[.417,.56,.108,-.621,.87],
    [.481,.555,.107,-.624,.97],[.49,.557,.096,-.622,.58],
    [.501,.557,.105,-.625,.97],[.535,.552,.089,-.627],
    [.555,.532,.062,-.628],[.562,.505,.024,-.628],[.56,.001,.001,-.628]
  ],.62,.35,32);
  for(let k=first;k<shell.pos.length;k+=3){
    const wrap=bolster(shell.pos[k]);
    shell.pos[k+1]-=.025*wrap;
    shell.pos[k+2]+=.068*wrap;
  }
  // Tuck the pleats into the welt. The driver's side compresses under
  // the lap, with the deepest contact in the rear of the cushion.
  shell.grid(44,9,(u,t)=>{
    const x=1.08*(u-.5),z=-.539+.462*t;
    const crown=abs(sin(11*PI*u)),roll=sin(PI*t)**.38;
    const dent=1-smooth(.088,.249,Math.hypot(x-driverX,z+.324));
    const height=.203+roll*(.054+.008*crown-.035*dent);
    return [x,height,z,leather,.58,.68+.32*crown];
  },false,true);
  shell.grid(44,8,(u,t)=>{
    const x=1.057*(u-.5),wrap=bolster(x),crown=abs(sin(11*PI*u));
    const y=.216+.334*t-.025*wrap;
    const z=-.479-.048*t-.059*t**8+.012*crown+.068*wrap;
    return [x,y,z,leather,.62,.63+.37*crown];
  },false);
  for(const s of sides) {
    shell.pad(leather,s*.518,.397,-.529,.081,.254,.192,.55);
    shell.pad(IVORY,s*.555,.238,-.056,.073,.115,.834,.58);
    shell.tube(SILVER,.009,[[s*.555,.209,.10],[s*.513,.209,.13],[s*.515,.209,.296],[s*.55,.21,.316]],CHROME);
  }
  const curve=[];
  for(let k=-10;k<=10;k++) {
    const x=k*.053;
    curve.push([x,.49-.025*bolster(x),-.726+.072*bolster(x)]);
  }
  shell.tube(0x8b6746,.005,curve,.58,false,24);
  shell.tube(IVORY,.008,curve.map(([x,y,z])=>[x,y+.011,z-.003]),.57,false,24);
  shell.oval(0xb59661,0,.432,-.73,.068,.022,.009,CHROME);
  shell.oval(NAVY,0,.432,-.736,.055,.015,.005,.47);

  // A varnished dashboard with recessed analog gauges and a throttle.
  shell.pad(WALNUT,0,.24,.473,1.194,.263,.219,TRANSOM);
  shell.pad(CEDAR,0,.279,.365,1.118,.175,.021,TRANSOM);
  fitBezels(shell);
  shell.tube(SILVER,.029,[[driverX,.233,.409],[driverX,.412,.204],[driverX,wheelY,wheelZ]],CHROME);
  shell.pad(NAVY,.026,.116,.013,.082,.054,.117,.5);
  shell.tube(SILVER,.01,[[.026,.135,.013],[.051,.283,.138]],CHROME);
  shell.oval(WALNUT,.051,.283,.138,.031,.031,.031,.32);
  shell.pad(SILVER,.329,.27,.347,.081,.016,.021,CHROME);
}

function windshield(parent,shell,mirror){
  // Raked wraparound screen, lightly tinted with a slim polished frame.
  const glass=new Surface();
  const panel=(u,t)=>[u*(.624-.026*t),deck(.59*u,.625)+.03+.337*t-.034*u*u*t,
    .65-.176*t-.38*pow(abs(u),2.64)];
  glass.grid(72,6,(u,t)=>[...panel(2*u-1,t),0x8aa9a9,.21],false,true);
  function rail(v){
    return Array.from({length:47},(_,k)=>panel(k/23-1,v));
  }
  // Polished channels grip the screen through a continuous dark gasket.
  shell.tube(0x171920,.020,rail(.027),.52,false,60);
  shell.tube(SILVER,.016,rail(0),CHROME,false,60);
  shell.tube(0x212424,.0108,rail(.979),.48,false,60);
  shell.tube(SILVER,.0118,rail(1),CHROME,false,60);
  for(const u of [-1,0,1]) {
    const anchor=panel(u,0);
    shell.tube(SILVER,u?.012:.009,[anchor,panel(u,1)],CHROME);
    shell.pad(DARK,anchor[0],anchor[1]-.014,anchor[2],.056,.047,.082,.42);
    shell.pad(SILVER,...anchor,.044,.06,.06,CHROME);
    shell.oval(SILVER,...panel(u,1),.013,.012,.012,CHROME,10);
    shell.oval(0x482f21,anchor[0],anchor[1]+.014,anchor[2]-.03,.004,.004,.002,.51,8);
  }
  // Small pivot and parked wiper on the driver's side.
  const arm=(u,v,spacing)=>{
    const p=panel(u,v);
    p[2]+=spacing;
    return p;
  };
  const blade=Array.from({length:16},(_,k)=>arm(-.719+.552*k/15,.119+.023*k/15,.007));
  const pin=arm(-.665,.069,.009),hinge=arm(-.45,.129,.017);
  shell.tube(0x242528,.0055,blade,.53,false,17);
  shell.tube(0x757879,.0026,blade.map(([x,y,z])=>[x,y+.002,z+.004]),CHROME,false,17);
  shell.tube(0x313339,.004,[pin,arm(-.55,.115,.018),hinge],.38);
  shell.oval(0x36383a,...pin,.014,.011,.011,.46);
  shell.oval(SILVER,...hinge,.008,.0045,.007,CHROME);
  const tint=new T.MeshStandardMaterial({vertexColors:true,roughness:.18,transparent:true,
    opacity:.17,side:T.DoubleSide,depthWrite:false});
  tint.onBeforeCompile=shader=>{
    scenicMirror(shader,mirror);
    shader.vertexShader='varying vec3 onGlass;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n onGlass=position;');
    shader.fragmentShader='varying vec3 onGlass;\n'+shader.fragmentShader
      .replace('#include <lights_pars_begin>',lakeLight)
      .replace('#include <opaque_fragment>',`
        vec3 viewDir=normalize(vViewPosition);
        vec3 reflected=inverseTransformDirection(reflect(-viewDir,normal),viewMatrix);
        float grazing=pow(1.-saturate(dot(normal,viewDir)),4.);
        // A mostly clear view through the centre, with a sky reflection
        // that grows around the curved wings as the boat changes course.
        float reflectance=.047+.67*grazing;
        vec3 through=totalDiffuse*diffuseColor.a;
        vec3 glare=reflectance*lakeRadiance(reflected,.008)+min(.38*totalSpecular,vec3(.81));
        diffuseColor.a+=reflectance*(1.-diffuseColor.a);
        outgoingLight=(through*(1.-reflectance)+glare)/diffuseColor.a;
        // Isolated beads left on the outer corners catch grazing sky.
        vec2 st=onGlass.xy*41.;
        float fine=1.-smoothstep(.076,.24,length(fwidth(st)));
        float margin=smoothstep(.31,.575,abs(onGlass.x));
        if(fine*margin>0.){
          vec3 seed=fract(floor(st).xyx*vec3(.1031,.1137,.0973));
          seed+=dot(seed,seed.yzx+31.32);
          vec3 rnd=fract((seed.xxy+seed.yzz)*seed.zyx);
          vec2 d=(fract(st)-.5-.62*(rnd.xy-.5))/(.048+.104*rnd.z);
          float body=fine*margin*smoothstep(.57,.71,rnd.z)*(1.-smoothstep(.66,1.13,dot(d,d)));
          float spot=1.-smoothstep(.0,.64,dot(d-vec2(.04,.39),d-vec2(.04,.39)));
          outgoingLight=mix(outgoingLight,vec3(.08,.14,.13)+.85*spot,.72*body);
          diffuseColor.a=mix(diffuseColor.a,.68,body);
        }
        #include <opaque_fragment>
      `);
  };
  tint.forceSinglePass=true;
  glass.mesh(parent,tint,'Tinted windscreen');
}

function wheelMesh(parent,material){
  const wheel=new Surface();
  // A bentwood hoop over a steel core. Keep the rim tangent continuous
  // under the hands and leave room for the gauge behind the spokes.
  const hoop=(radius,tube,z,coat,paint,n=76)=>{
    wheel.grid(12,n,(u,t)=>{
      const a=t*TAU,b=u*TAU,r=radius+tube*cos(b);
      return [r*sin(a),r*cos(a),z+tube*sin(b),paint,coat,.82-.17*sin(b)];
    });
  };
  hoop(.147,.015,0,7.265,0x9f4f2b);
  hoop(.145,.0016,-.0144,CHROME,0xba946a);
  for(const s of [-1,0,1]){
    const a=s*1.881;
    for(const offset of [-1,1]){
      const point=(r,d,z)=>[r*sin(a)+d*offset*cos(a),-r*cos(a)+d*offset*sin(a),z];
      wheel.tube(0xd2d4d2,.0045,[point(.027,.015,-.003),
        point(.068,.007,0),point(.119,.004,0),point(.143,.009,0)],CHROME);
    }
  }
  wheel.oval(SILVER,0,0,-.008,.04,.04,.021,CHROME,22);
  wheel.oval(NAVY,0,0,-.024,.029,.029,.013,.37,22);
  hoop(.027,.0017,-.03,CHROME,0xe6ba83,32);
  // Recessed screws and the two ridges of the Alpine badge.
  for(let i=0;i<6;i++){
    const x=.033*sin(TAU*i/6),y=.033*cos(TAU*i/6);
    wheel.oval(DARK,x,y,-.0203,.0025,.0025,.0013,.59,6);
    wheel.oval(0xbb9a70,x,y,-.0213,.00155,.00155,.0008,CHROME,6);
  }
  wheel.tube(0xe6b377,.0012,[[-.015,-.006,-.036],[.001,.008,-.038],[.013,-.006,-.036]],.32);
  wheel.tube(IVORY,.0009,[[-.003,-.006,-.0375],[.006,.002,-.038],[.016,-.006,-.036]],.27);
  const mesh=wheel.mesh(parent,material,'Three-spoke helm');
  mesh.position.set(driverX,wheelY,wheelZ);
  mesh.rotation.x=.31;
  return mesh;
}

function skipperHead(parent,material) {
  const face=new Surface(), cloth=.81, shell=0xa38b6c, band=0x634835;
  const taper=(x,p)=>Math.sign(x)*pow(abs(x),p);
  const fade=(x,w)=>Math.exp(-(x*x)/(w*w));
  // Chin, lips, cheeks and temples share one continuous surface. Denser
  // angular samples down the centre keep the mouth and nose in profile.
  const jaw=[ // height, half width, front, back, light
    [-.107,.005,.074,.064,.48],[-.104,.023,.088,.048,.66],
    [-.099,.035,.096,.024,.76],[-.090,.047,.100,-.007,.85],
    [-.079,.055,.100,-.026,.81],[-.074,.058,.102,-.034,.87],
    [-.070,.060,.105,-.04,.98],[-.066,.061,.103,-.046,.78],
    [-.064,.062,.106,-.048,.92],[-.061,.063,.105,-.053,.97],
    [-.055,.065,.102,-.059,.96],[-.046,.068,.102,-.066,.86],
    [-.038,.069,.103,-.073,.99],[-.029,.072,.102,-.083,1],
    [-.019,.075,.101,-.088,.96],[-.008,.076,.099,-.094,.79],
    [.005,.075,.098,-.098,.67],[.025,.076,.094,-.094,.54],
    [.057,.071,.091,-.085,.59],[.082,.060,.084,-.066,.53]
  ];
  face.grid(44,jaw.length-1,(u,t,i)=>{
    let a=u*TAU;a-=.54*sin(a);
    const [y,w,front,back,light]=jaw[i];
    const c=cos(a),f=smooth(.18,.73,c),fold=y>=-.079&&y<=-.055;
    const jawWidth=fold?.055+.010*(y+.079)/.024:w;
    const x=jawWidth*sin(a),h=abs(x),mouth=f*(1-smooth(.011,.032,h));
    const lip=mouth*smooth(-.079,-.070,y)*(1-smooth(-.061,-.054,y));
    const cheek=fade(h-.041,.023)*fade(y+.027,.024)*f;
    const jawline=fade(h-.05,.021)*fade(y+.075,.025)*f;
    const whisker=f*fade(y+.056,.008)*(1-smooth(.017,.034,h));
    const beard=clamp(smooth(-.049,-.082,y)+whisker+.82*smooth(.035,.069,h)*
      smooth(-.022,-.052,y)+.62*smooth(.067,.073,h),0,1)*(1-.95*lip);
    const ridge=fold?.10+.002*(y+.079)/.024:front;
    const base=fold?-.026-.033*(y+.079)/.024:back;
    const z=(base+ridge)*.5+(ridge-base)*.5*c+.007*jawline+.008*cheek
      +.67*(front-ridge)*mouth-.0014*lip*fade(h,.0032)*fade(y+.06,.0037)
      +f*.007*fade(h,.015)*fade(y+.035,.029);
    const yy=y+.004*smooth(-.071,-.108,y)+lip*(.0008*fade(h-.007,.006)+.00065*sin(39*x));
    const color=lip>.46?(i===7?0x532d26:0x895342):cheek>.36?0xa97155:0xa66f50;
    const tone=fold?.90+(light-.9)*mouth:light;
    const shade=(.9+(tone-.84)*(.51+.49*f))*(1-.35*fade(h-.023,.027)*fade(y+.019,.021)*f)
      *(.52+.48*smooth(-.111,-.039,y))*(.68+.32*f)*(1-.3*smooth(.01,.056,y));
    const k=sin(1407*x+814*y);
    // Short stubble softens the jaw and leaves a small patch below the lip.
    const stubble=Math.max(beard,.65*fade(h,.012)*fade(y+.079,.006)*f);
    return [x,yy,z,color,.71,shade*(1-stubble*(.46+.049*k))];
  });
  // The bridge runs up behind the glasses. Darker nostril recesses sit
  // below the rounded tip and the two wings of the nose.
  face.rings(0xb57252,[[-.048,.004,.005,.106,.45],[-.045,.008,.013,.111,.63],
    [-.042,.012,.015,.111,.82],[-.038,.0125,.016,.112,.96],[-.032,.011,.015,.111,1],
    [-.013,.009,.015,.105,.74],[.01,.011,.013,.098,.54]],.61,.88,14);
  for(const s of sides){
    face.oval(0x9f6048,s*.0107,-.040,.108,.0078,.0063,.0107,.68,8);
    face.oval(0x5a3328,s*.01,-.0449,.114,.004,.0014,.0048,.78,7);
    // A recessed ear, canted back at the top.
    const pinna=[[.04,-.021,.43],[.87,-.011,.52],[1,0,.60],[.87,.008,.9],
      [.70,.007,.77],[.56,.003,.56],[.36,.005,.68],[.02,.002,.33]];
    face.grid(14,pinna.length-1,(u,t,j)=>{
      const [r,offset,light]=pinna[j],a=u*TAU,y=.030*r*cos(a);
      return [s*(.077+offset+.002*r*sin(a)+.10*y),y-.017,
        .003+r*.015*sin(a)-.24*y,0xad684e,.68,light];
    },true,s<0);
  }
  // Short, swept hair follows the back of the skull into the temples.
  face.grid(46,6,(u,t)=>{
    const a=(u-.5)*3.75+PI-.095*t*sin(TAU*u),curl=sin(27*a+5*t+sin(9*a));
    const tail=1-cos(a),rise=smooth(1.55,.88,tail);
    const edge=.004*sin(13*a)+.0026*cos(41*a)+.004*curl;
    const y=-.07+.023*(2-tail)+.012*rise+edge;
    const r=.84+.138*sin(.87*PI*t)+.009*curl-.08*rise;
    const ear=fade(cos(a),.21);
    return [(.085-.005*rise)*r*sin(a),y+(.045-y)*t+.054*ear*(1-t),
      .102*r*cos(a)-.003,0x503d33,.76,(.83+.18*curl-.19*t)*(.86+.14*sin(9*a+2*t))];
  },false);
  // Smoke lenses and a narrow curved acetate frame, flush at the temples.
  // Finish 8 takes the clear dielectric reflection path. Its upper
  // edge catches the sky while the smoke tint darkens the lower lens.
  const frame=0x211f1c,dielectric=8.24;
  for(const s of sides){
    // Keep the reflective glass apart from the rim so the interpolator
    // never crosses unrelated material codes at the boundary.
    for(const glass of [true,false]){
      const profile=glass?[.001,.29,.58,.79,.907]:[.884,.93,.973,1];
      face.grid(24,profile.length-1,(u,t,j)=>{
        const a=u*TAU,r=profile[j],h=taper(cos(a),.79)*r,b=taper(sin(a),.73)*r;
        const x=.043+.0355*h+.002*b;
        const y=.006+.025*b+.003*h+.003*h*h;
        const lip=glass?0:j===0?.00065:j===3?-.0006:.00165;
        const z=.1185-.031*pow(x/.079,2.22)-.0038*b*b-.0032*b+lip;
        const color=b>.06?0x638f9d:0x233a41;
        return [s*x,y,z,glass?color:frame,glass?dielectric:.44,glass?.75+.24*b-.09*h:.82];
      },true,s>0);
    }
    face.tube(frame,.0043,[[s*.075,.021,.086],[s*.080,.019,.071],[s*.081,.015,.029],
      [s*.08,.012,.002],[s*.079,.003,-.013]],.38,false,9);
    face.oval(0x846a49,s*.0798,.02,.078,.0026,.002,.004,.37,6);
  }
  face.tube(frame,.0035,[[-.012,.013,.117],[0,.017,.117],[.012,.013,.117]],.4);
  // Washed cotton crown. Pinch each seam and curve the brim down at
  // the edges. Its darker underside and bound edge read in silhouette.
  const crown=[[.017,.083,.102,.54],[.024,.086,.105,.78],[.037,.087,.108,.94],
    [.062,.086,.105,1],[.087,.078,.092,.95],[.106,.060,.069,.95],[.12,.033,.039,.92],
    [.124,.008,.009,.82],[.125,.001,.001,.86]];
  face.grid(36,crown.length-1,(u,t,j)=>{
    const [y,w,d,shade]=crown[j],a=u*TAU;
    const seam=cos(6*a+PI),pinch=sin(t*PI)*(.0018*seam+.0012*sin(13*a+.5*t));
    return [(w+pinch)*sin(a),y+.010*cos(a)*(1-t),
      (d+pinch)*cos(a)-.006,shell,cloth,shade*(.96+.085*seam-.05*cos(13*a))];
  });
  face.oval(band,0,.126,-.006,.008,.004,.009,cloth,8);
  face.pad(0x533f30,0,.020,-.111,.061,.018,.004,.74);
  face.pad(0x937c60,.008,.020,-.114,.048,.010,.003,.72);
  const rim=[[.01,0],[.28,0],[.76,0],[.95,0],[1,-.001],[1,-.003],[.93,-.004],[.1,-.0044]];
  face.grid(28,rim.length-1,(u,t,j)=>{
    const [r,dy]=rim[j],a=u*TAU,x=.087*r*sin(a),z=.106+.065*r*cos(a);
    return [x,.043-.023*(x/.087)**2-.18*(z-.108)+dy,z,j>4?NAVY:shell,cloth,j>3?.72:.91];
  },true,true);
  const badge=face.pos.length;
  face.grid(16,2,(u,t)=>{
    const a=u*TAU,r=.02+.98*t;
    return [.022*r*taper(cos(a),.43),.069+.012*r*taper(sin(a),.43),.100,0x7e4d34,.76,1-.25*t*t];
  },true,true);
  face.tube(0xd6b782,.00125,[[-.014,.064,.1015],[-.003,.075,.1015],[.003,.069,.1015],
    [.008,.072,.1015],[.014,.064,.1015]],cloth,false,9);
  for(let i=badge;i<face.pos.length;i+=3)face.pos[i+2]-=7.6*face.pos[i]**2+.32*(face.pos[i+1]-.069)+.0013;
  return face.mesh(parent,material,'Canvas cap and sunglasses');
}

// Local +x on the port grip points towards the outside of the hoop.
// Resolve a radial offset at each finger's height on the curved rim.
const hoopRadius=.147,gripAngle=.643;
function helmGrip(skin,hand,side){
  const hide=6.63,cloth=6.78,tan=5.68,outer=0x253037,leather=0x734932;
  // The forearm narrows where the ulna meets the heel of the hand.
  skin.rings(0xb37452,[[-.046,.008,.009,0,.43],[-.042,.019,.019,0,.50],[-.031,.033,.033,0,.52],
    [-.009,.044,.044,.002,.64],[.023,.049,.045,.002,.68],
    [.051,.052,.047,.004,.87],[.082,.050,.046,.003,.94],[.112,.045,.042,.001,.99],
    [.151,.039,.037,-.002,.97],[.192,.034,.034,-.001,.95],[.217,.032,.031,0,side>0?.54:.84],
    [.232,.032,.031,0,side>0?.42:.89],[.248,.031,.029,0,.68],[.257,.030,.028,0,.52],
    [.274,.027,.027,0,.43]],tan,.97,20,(a,t)=>
    .0022*sin(3*a+.84*t)+.0012*cos(a*5+2.6*t)*smooth(.14,.78,t));
  // The watch face uses this case's centre and the same arm transform.
  if(side>0){
    skin.rings(0x4d3425,[[.221,.0325,.033],[.223,.035,.036],[.243,.034,.035],[.246,.031,.032]],hide,.95,16);
    skin.oval(SILVER,0,.233,-.038,.019,.02,.006,CHROME);
  }
  skin.rings(outer,[[.249,.029,.031,0,.49],[.252,.034,.034,0,.86],[.256,.035,.035,0,1],
    [.263,.033,.034],[.269,.036,.035],[.275,.035,.035],[.288,.030,.032],[.295,.022,.023]],cloth,.91,18);
  skin.rings(0x97704d,[[.254,.0352,.0354],[.256,.0355,.0357]],hide,.91,18);

  const arc=(x,y)=>side*(sqrt((hoopRadius+x)**2-y*y)-hoopRadius);
  const palm=[ // tangent, width, thickness, depth, offset, shade
    [-.043,.006,.005,-.032,.009,.64],[-.039,.020,.013,-.036,.009,.72],
    [-.031,.027,.019,-.038,.008,.89],[-.018,.033,.024,-.04,.008,.97],
    [0,.034,.024,-.04,.007,1],[.018,.031,.021,-.036,.008,1],
    [.032,.028,.018,-.034,.009,.93],[.039,.020,.013,-.032,.008,.83],
    [.042,.008,.005,-.029,.007,.63]
  ];
  hand.grid(18,palm.length-1,(u,t,j)=>{
    const [y,w,d,z,x,light]=palm[j],a=u*TAU;
    return [arc(x+w*sin(a),y),y,z+d*cos(a),outer,cloth,light];
  },true,side<0);
  // Finger sections [curl in radians, radius scale, outward lift,
  // exposed skin]. Compress the pad by 0.6 mm against the varnish.
  const joints=[
    [-1.05,.76,.013],[-.84,1,.01],[-.59,1.04,.006],[-.30,1,.002],
    [-.13,.98,.001],[-.065,1.07,.001],[.01,1.04,.001],
    [.047,.94,0,1],[.32,.98,0,1],[.61,1,0,1],[.82,.97,0,1],
    [.92,.91,0,1],[1.08,1,0,1],[1.36,.96,0,1],[1.72,.91,0,1],
    [1.87,.87,0,1],[2.06,.91,0,1],[2.29,.82,0,1],[2.49,.57,0,1],[2.59,.13,0,1]
  ];
  for(let i=0;i<4;i++){
    const y0=[-.029,-.011,.008,.027][i],r=[.0082,.0091,.00955,.00925][i];
    hand.grid(8,joints.length-1,(u,t,j)=>{
      const [angle,width,lift,bare]=joints[j],b=u*TAU;
      const y=y0+r*width*sin(b)+.0018*sin(angle)*(i-1.6);
      const a=angle-(i===0?.27:i===3?.075:0)*smooth(.48,1,t);
      const rad=.0144+lift+r*width*(1+cos(b));
      const shade=(.69+.23*cos(b)+.06*sin(b))*(j===11||j===15?.8:1);
      const paint=bare?(j>=16&&abs(sin(b))<.75&&cos(b)>0?0xb47e64:0xa66c4d):j>=2?leather:outer;
      return [arc(rad*cos(a),y),y,rad*sin(a),paint,tan,shade];
    },true,side<0);
    // Bound leather reinforcement lies on the back of each knuckle.
    hand.oval(leather,arc(.021,y0),y0,-.05,.010,r*.92,.006,hide,8);
  }
  // The thumb crosses the inside of the wheel, above the index finger.
  const thumb=[[-.002,.01,-.041],[-.011,.024,-.034],[-.019,.036,-.023],
    [-.025,.043,-.012],[-.026,.047,0],[-.024,.048,.009]];
  const path=points=>points.map(([x,y,z])=>[arc(x,y),y,z]);
  hand.tube(leather,.013,path(thumb.slice(0,3)),hide);
  hand.tube(0xb67957,.0108,path(thumb.slice(2)),tan,false,9);
  hand.oval(0xb67957,arc(-.024,.048),.048,.009,.0106,.0106,.0104,tan,9);
  hand.tube(0x936b49,.0013,path([[.022,-.03,-.053],[.016,-.016,-.063],
    [.012,0,-.064],[.011,.016,-.058],[.014,.031,-.052]]),hide);
}

function skipper(parent,material,wheel,headPoint) {
  const coat=new Surface(), chinos=new Surface();
  const linen=0x748998, denim=0x344855, navy=0x172b35, trim=0xad603c;
  // The seat is fixed. The rib cage and head can turn independently.
  chinos.oval(0x79593f,driverX,.287,-.323,.176,.079,.149,.79,14);
  for(const s of sides) {
    // A continuous fold around the knee, from thigh to shoe. The top
    // and underside follow different paths through the seated bend.
    const fold=[ // [outer y,z, inner y,z, half-width]
      [.353,-.368,.24,-.368,.081],[.383,-.286,.232,-.286,.094],
      [.382,-.177,.23,-.177,.092],[.375,-.114,.23,-.114,.091],
      [.379,-.092,.234,-.092,.086],[.373,-.073,.232,-.073,.085],
      [.382,-.046,.229,-.047,.088],[.379,-.018,.222,-.021,.086],
      [.372,.012,.212,.004,.083],[.357,.048,.204,.02,.08],
      [.338,.101,.196,.04,.078],[.317,.131,.183,.052,.077],
      [.28,.163,.16,.072,.074],[.246,.178,.14,.094,.069],
      [.209,.19,.115,.119,.067],[.174,.213,.102,.161,.059],
      [.143,.241,.092,.194,.056]
    ];
    chinos.grid(18,fold.length-1,(u,t,j)=>{
      const [y,z,a,b,w]=fold[j],angle=u*TAU,k=.5+.5*cos(angle);
      const p=sin(angle),rise=smooth(.06,.4,t);
      const gather=.004*sin(5*angle+21*t+1.2*s)*rise;
      return [driverX+s*(.098+.019*t)+p*(w+gather),a+(y-a)*k+k*gather,
        b+(z-b)*k+.008*sin(angle+.6*s)*rise,0x967053,.78,
        (.58+.42*k)*(.93+.07*sin(angle*4+19*t))*(1-.26*smooth(.34,.98,t))];
    },true,true);
    chinos.oval(NAVY,driverX+.118*s,.135,.237,.057,.05,.124,.56);
  }
  chinos.mesh(parent,material,'Seat and lap',true);
  // A softer shirt runs under the vest, from the waistband up to the
  // shoulder joint. Expose it again along the neck and in each armhole.
  const crinkle=(a,t)=>.0027*sin(7*a+14*t)+.003*cos(31*t-2*a+sin(4*a));
  coat.rings(linen,[[.002,.134,.107],[.055,.149,.115],[.10,.141,.101],
    [.192,.135,.102],[.325,.15,.095],[.392,.16,.088,.002],
    [.427,.178,.075,.005],[.45,.17,.067,.005],[.47,.121,.060,.006],
    [.479,.069,.056,.005]],.79,.91,24,crinkle);
  // Sew the belts and coloured yoke into the station curves. The centre
  // dips at the throat, with wider padded panels on the back and sides.
  const seams=[ // height, half-width, depth, paint, occlusion
    [.078,.133,.104,navy,.58],[.097,.16,.125,denim,.74],[.119,.167,.134,denim,.84],
    [.127,.167,.135,navy,.59],[.131,.172,.142,navy,.94],[.156,.173,.143,navy,1],
    [.16,.169,.137,navy,.71],[.166,.166,.135,denim,.69],[.195,.166,.137,denim,.94],
    [.212,.166,.137,denim,.69],[.216,.169,.141,navy,.63],[.22,.173,.145,navy,.94],
    [.243,.175,.146,navy,1],[.247,.171,.143,navy,.71],[.252,.170,.138,denim,.69],
    [.277,.174,.143,denim,.98],[.314,.176,.147,denim,1],[.342,.166,.143,denim,.97],
    [.363,.154,.139,denim,.86],[.369,.154,.14,trim,.99],[.382,.15,.137,trim,1],
    [.388,.148,.134,denim,.86],[.42,.142,.127,denim,.94],[.446,.139,.112,denim,1],
    [.47,.137,.097,denim,.94],[.482,.106,.081,navy,.79],[.472,.085,.068,navy,.62],
    [.459,.056,.046,navy,.47]
  ];
  function panel(a,j,raise=0){
    const [y,w,d]=seams[j],side=sin(a),front=cos(a),x=side*(w+raise);
    const middle=1-smooth(.003,.115,abs(x));
    const throat=middle*smooth(.331,.467,y)*smooth(.22,.82,front);
    const back=middle*smooth(.25,.83,-front);
    const slope=smooth(.261,.46,y),foam=.004*sin(8*a-2*y)*smooth(.25,.32,y);
    const pleat=.007*smooth(.11,.32,y)*(1-smooth(.001,.034,abs(x)))*smooth(.5,.9,front);
    const z=Math.sign(front)*pow(abs(front),.80)*(d+raise+foam)-pleat;
    return [x,y-.031*throat-.028*back*sin(PI*smooth(.27,.46,y))-.016*side*side*slope,
      z-.009*throat+.008*slope];
  }
  coat.grid(40,seams.length-1,(u,t,j)=>{
    const a=TAU*u,[,,,paint,shade]=seams[j];
    const channel=1-.22*smooth(.264,.31,seams[j][0])*pow(abs(cos(5*a)),12);
    return [...panel(a,j),paint,.78,shade*channel*(.95+.049*cos(13*a+5*t))];
  });
  const zipper=seams.slice(2,25).map((_,i)=>panel(0,i+2,.005));
  coat.tube(0x13222d,.006,zipper,.69,false,22);
  coat.tube(0x706a54,.0023,zipper.map(([x,y,z])=>[x,y,z+.005]),.63,false,18);
  const [pullX,pullY,pullZ]=zipper[19];
  coat.pad(0x9a7950,pullX,pullY,pullZ+.006,.012,.023,.005,.51,-.2);
  // A narrow bound edge follows each armhole and the panel underneath.
  for(const side of sides){
    for(const dir of [1,-1]){
      const anchors=[1.28,1.18,1.07,1.02,.995,.94,.92,.91,.96,1.05,1.26];
      const edge=anchors.map((v,i)=>panel(side*(dir>0?v:PI-v),15+i,.001));
      coat.tube(navy,.0044,edge,.78,false,10);
      const rows=[22,23,24];
      coat.grid(4,2,(u,t,j)=>{
        const a=.62+.22*u;
        return [...panel(side*(dir>0?a:PI-a),rows[j],.004),j===1?0xb7c1ba:0x566776,.66,.93];
      },false,side*dir<0);
    }
    // Slightly canted pocket lips hug the chest when the skipper leans.
    const lip=[.21,.34,.51,.66,.77].map(a=>panel(side*a,16,.0028));
    coat.tube(navy,.0047,lip,.73,false,6);
    const [px,py,pz]=lip[1];
    coat.pad(trim,px,py-.008,pz+.005,.008,.024,.006,.65,side*.47);
  }
  for(const j of [4,11]){
    const [x,y,z]=panel(0,j,.006);
    coat.pad(DARK,x,y+.012,z,.052,.033,.01,.58);
    coat.pad(0x455359,x,y+.014,z+.006,.032,.013,.004,.66);
  }
  // Fold the facing back over the throat so a downward deck view
  // sees the inside of the collar even with the cap clipped away.
  const neck=coat.pos.length;
  coat.rings(linen,[[.459,.095,.085,0,.70],[.477,.096,.087],[.488,.091,.082],
    [.5,.088,.079],[.505,.085,.076],[.507,.08,.07,0,.84],[.501,.072,.062,0,.6],
    [.49,.06,.055,0,.45],[.475,.025,.021,0,.3],[.472,.0001,.0001,0,.27]],.79,.95,24);
  for(let i=neck;i<coat.pos.length;i+=3){
    const z=coat.pos[i+2];
    coat.pos[i+1]-=.028*smooth(-.005,.079,z);
  }
  coat.rings(0x99654b,[[.446,.062,.054,.016,.41],[.476,.056,.058,.017,.54],
    [.54,.052,.061,.018,.74],[.59,.065,.068,.017,.64],[.61,.072,.065,.018,.59]],.73,.96,18);
  // Occlusion from the backrest, collar and sleeves is baked once.
  for(let i=0;i<coat.pos.length;i+=3){
    const x=abs(coat.pos[i]),y=coat.pos[i+1],z=coat.pos[i+2];
    const seat=smooth(.11,.29,y);
    const collar=smooth(.385,.489,y)*(1-smooth(.06,.127,x));
    const shade=(.36+.64*seat)*(1-.41*collar)
      *(1-.44*smooth(.121,.167,x)*(1-smooth(.043,.117,abs(z))));
    for(let c=0;c<3;c++)coat.col[i+c]*=shade;
    coat.pos[i+1]*=shoulderY/.424;
  }
  const torso=coat.mesh(parent,material,'Flotation vest over chambray');
  torso.position.set(driverX,hipY,hipZ);
  const head=skipperHead(parent,material);

  // Carry the grip and wrist together as the helm turns. The two bones
  // terminate at the heel of the hand, behind the rim.
  const upperLength=.293,lowerLength=.276;
  const arms=sides.map(side=>{
    const cotton=new Surface(), skin=new Surface(), palm=new Surface();
    const sleeve=[[-.064,.004,.004],[-.057,.031,.033],[-.042,.056,.057],[-.017,.067,.068],
      [.022,.071,.073],[.067,.068,.071],[.094,.063,.07],[.118,.067,.071],[.146,.061,.063],
      [.163,.063,.067],[.181,.055,.06],[.198,.06,.064],[.213,.056,.058],[.227,.050,.050],
      [.237,.055,.055],[.245,.053,.053],[.26,.048,.046],[.268,.042,.042],[.273,.035,.034],
      [.276,.029,.029],[.279,.018,.019]];
    const fabric=(u,t,j)=>{
      const a=u*TAU,[h,w,d]=sleeve[j],fold=smooth(.11,.5,t);
      const crease=sin(a*4+14*t+side)+.59*sin(7*a+32*t+side)+.4*sin(10*a-9*t);
      const r=fold*(.0036*crease+.0023*cos(3*a-47*t));
      const y=h+.006*fold*sin(3*a+1.8*t)+.005*fold*sin(a-24*t);
      const seam=(.62+.38*smooth(-.7,.12,sin(a)*side))*(1-.18*pow(Math.max(0,sin(a)*side),26));
      const shade=(.7+.14*cos(PI*(t-.28))+.14*crease*fold)*seam;
      return [sin(a)*(w+r),y,cos(a)*(d+r),linen,6.77,shade];
    };
    cotton.grid(20,sleeve.length-1,fabric);
    const cuff=[[.221,.053,.56],[.222,.064,.77],[.228,.067,1],[.241,.065,.91],
      [.25,.064,.76],[.254,.066,1],[.264,.064,.91],[.274,.064,.87],
      [.278,.063,.92],[.279,.054,.63],[.274,.038,.47]];
    cotton.grid(18,cuff.length-1,(u,t,j)=>{
      const a=u*TAU,[h,w,light]=cuff[j],warp=sin(3*a+.8)+.48*sin(7*a+4*t);
      const r=w+.0017*warp;
      return [sin(a)*r,h+.005*warp+.006*cos(a),cos(a)*r,0x778d98,6.83,
        light*(1+.071*warp)*(.76+.24*sin(a)*side)];
    });
    helmGrip(skin,palm,side);
    const hand=palm.mesh(wheel,material,'Helm grip');
    hand.position.set(hoopRadius*cos(gripAngle)*side,hoopRadius*sin(gripAngle),0);
    hand.rotation.z=gripAngle*side;
    const wrist=V(.009*side,-.012,-.058).applyQuaternion(hand.quaternion).add(hand.position);
    const upper=cotton.mesh(parent,material,'Rolled sleeve'),lower=skin.mesh(parent,material,'Forearm');
    const shoulder=V(),elbow=V(),reach=V(),axis=V(),bend=V(),up=V(0,1,0);
    return ()=>{
      reach.copy(wrist).applyQuaternion(wheel.quaternion).add(wheel.position);
      shoulder.set(side*.164,shoulderY-.022,.015).applyQuaternion(torso.quaternion).add(torso.position);
      axis.subVectors(reach,shoulder);
      const d=axis.length();
      axis.multiplyScalar(1/d);
      const a=(upperLength**2-lowerLength**2+d*d)/(2*d);
      bend.set(side*.47,-.92,-.34);
      bend.addScaledVector(axis,-bend.dot(axis)).normalize();
      elbow.copy(shoulder).addScaledVector(axis,a).addScaledVector(bend,sqrt(Math.max(0,upperLength**2-a*a)));
      upper.position.copy(shoulder);
      upper.quaternion.setFromUnitVectors(up,axis.subVectors(elbow,shoulder).normalize());
      lower.position.copy(elbow);
      lower.quaternion.setFromUnitVectors(up,axis.subVectors(reach,elbow).normalize());
    };
  });
  const animate=(steer,turn,speed,time)=>{
    wheel.rotation.z=clamp(-turn*.68+steer*.12,-.62,.62);
    const bank=parent.rotation.z;
    torso.rotation.set(.062+.053*smooth(2,11,speed)-.48*parent.rotation.x,
      .057*turn,-.09*turn-.51*bank,'YXZ');
    head.position.set(0,headY,.038).applyQuaternion(torso.quaternion).add(torso.position);
    headPoint.copy(head.position);
    head.rotation.set(.042-.8*parent.rotation.x,.276*turn+.028*sin(.94*time)-.118*steer,
      -.065*turn-.76*bank,'YXZ');
    for(const align of arms)align();
  };
  return {animate,head};
}

export function buildLaunch(sunDir=V(.33,.48,.81),{reflection,water,params,sim,landscape}={}){
  const boat=new T.Group(),head=V(driverX,.84,-.24),lakeState=new T.Vector2();
  const material=varnish(sunDir,head,reflection,water,lakeState,landscape?.maps);
  boat.name='Alpine · cedar runabout';
  const gear=hull(boat,material,reflection);
  const wheel=wheelMesh(boat,material);
  const pose=skipper(boat,material,wheel,head);
  const instruments=fitInstruments(boat);
  function animate(steer,turn,speed,time) {
    pose.animate(steer,turn,speed,time);
    lakeState.set(params?.wind??1,sim?surfaceLevel(sim,boat.position.z):boat.position.y);
    gear(wheel.rotation.z,speed,time);
    instruments(speed,wheel.rotation.z,time);
  }
  return {boat,animate,head:pose.head};
}
