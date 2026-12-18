import * as T from 'three';
import {clamp,rand,smooth} from './world.js';
import {surfaceLevel} from './river-level.js';

// Each instance is a short section of the propeller slipstream. Keep a
// history above water so a dive into a turn reveals the curved trail.
const hz=32,sections=72,stride=16;

const vertexShader=/* glsl */`
  attribute vec4 pattern;
  attribute vec4 origin,travel,jet,water;
  uniform float clock,viewportHeight,light;
  uniform float coverage;
  uniform vec3 sunDir;
  varying vec3 halfVector;
  varying vec3 radiance;
  varying vec3 film;
  void main(){
    float delay=position.x/${hz}.;
    float age=clock-origin.w-delay;
    vec4 seed=fract(pattern+origin.w*vec4(21.73,38.57,13.79,24.28));
    float life=.81+1.31*seed.y;
    if(age<0.||age>=life||jet.w<.004){
      gl_PointSize=1.;
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    // Integrate a decaying jet in its original heading. The rudder
    // deflects it outboard. Farther aft the local lake current takes over.
    vec3 p=origin.xyz+travel.xyz*delay;
    float speed=length(travel.xz-water.xy);
    float fast=smoothstep(2.5,9.5,speed);
    float spin=1.-exp(-5.4*age);
    // Every fourth sample represents many unresolved, light-scattering
    // bubbles. The others keep a glint and a dark centre at close range.
    bool veil=(gl_VertexID&3)==0;
    bool upper=seed.z<.19*fast;
    float blade=floor(position.z*3.);
    float theta=travel.w+2.094395*blade+.407-(3.+1.86*speed)*delay;
    float fuzz=fract(position.z*3.)-.5;
    // A short helical trail for each of the three blades. As the
    // tip vortex breaks down its younger, denser packets remain together.
    float a=theta-(2.64+4.3*jet.w)*spin;
    a+=fuzz*(.27+.49*spin)+(.68*spin+.025)*sin(13.*seed.x+seed.w);
    a+=spin*spin*2.37*(seed.y-.5);
    float filaments=.5+.5*cos(a*2.+origin.w*6.2+position.x*.19);
    float group=sin(15.26*origin.w+blade*2.67+position.x*.51);
    float distanceAft=(.35+1.41*jet.w)*(.90+.23*seed.w+.082*group)*(1.-exp(-3.35*age));
    float radius=.084+.054*position.y+(.014+.18*seed.y+.025*group)*spin;
    float outward=cos(a)*radius-.23*jet.z*distanceAft+.062*sin(7.*age+32.*seed.w)*spin;
    if(upper){
      // Aeration at the two sides of the transom, near the surface.
      // These parcels follow the faster, shallower bands of froth.
      outward=.56*sign(.5-position.z)+.19*seed.x*cos(a)+.18*spin*cos(10.*seed.z+a);
      p.y=water.z-.045-.053*position.y;
      distanceAft*=.51;
    }
    p.xz+=water.xy*age-distanceAft*jet.xy+outward*vec2(jet.y,-jet.x);
    // Bubbles start on a 14 cm blade tip orbit. The inclined shaft
    // drives them downward briefly, then larger bubbles rise faster.
    float size=seed.x*seed.x*seed.x;
    float rise=(.125+.154*size+.091*seed.w)*(age-.105*spin);
    if(upper)p.y+=rise*.45-.064*spin+.035*spin*sin(7.*age+4.*seed.y);
    else{
      p.y+=.97*radius*sin(a)+rise-.11*distanceAft+.067*spin*sin(10.*age+18.*seed.z);
      p.xz-=.22*radius*sin(a)*jet.xy;
    }
    vec4 eye=viewMatrix*vec4(p,1.);
    float depth=-eye.z;
    float fade=smoothstep(.002,.027,age)*(1.-smoothstep(.47*life,life,age));
    fade*=smoothstep(.045,.165,water.z-p.y)*smoothstep(.015,.152,p.y-water.w);
    fade*=smoothstep(.24,.83,depth)*(1.-smoothstep(7.,14.,depth));
    // Cover subpixel glints with a small filtered footprint. Resolved
    // bubbles near the glass show a darker centre and a rounded rim.
    float mag=.5*viewportHeight*projectionMatrix[1][1]/max(.24,depth);
    float pixels=(.0029+.012*size)*mag*sqrt(coverage);
    float cloud=(.013+(.036+.158*spin)*(.82+.33*seed.x))*1.39*mag;
    gl_PointSize=veil?clamp(cloud,1.6,58.):clamp(pixels+1.,1.8,13.);
    gl_Position=projectionMatrix*eye;
    vec3 towardSun=-refract(-sunDir,vec3(0.,1.,0.),.7502);
    vec3 L=mat3(viewMatrix)*towardSun;
    vec3 V=normalize(-eye.xyz);
    halfVector=normalize(L+V+vec3(.0001));
    float catchLight=.5+.5*sin(18.*seed.z+age*(6.+9.*seed.y));
    float glint=catchLight*catchLight*(.67+.33*cos(a));
    float forward=pow(max(0.,dot(-V,L)),4.);
    radiance=vec3(.743,.819,.854)*(.64+light*(.43+1.26*glint+.55*forward));
    film.x=fade*jet.w*min(.83,.62*pixels)*1.13;
    if(veil){
      float packet=coverage*(.53+.18*filaments+.42*group)*(.38+.74*fast);
      film.x=fade*jet.w*.111*packet*exp(-2.78*age);
      radiance=vec3(.66,.755,.76)*(.56+light*(.59+.71*glint+.44*forward))*1.43;
    }
    film.z=veil?1.:0.;
    film.x=min(.94,film.x*(.9+.47*group));
    film.y=smoothstep(.89,3.8,pixels);
  }
`;

const fragmentShader=/* glsl */`
  varying vec3 halfVector;
  varying vec3 radiance;
  varying vec3 film;
  void main(){
    vec2 q=vec2(gl_PointCoord.x,1.-gl_PointCoord.y)*2.-1.;
    float r=dot(q,q);
    float edge=1.-smoothstep(.19,1.,r);
    if(film.z>.5){
      float falloff=max(0.,1.-r);
      gl_FragColor=vec4(radiance,film.x*falloff*falloff);
      return;
    }
    vec3 normal=vec3(q,sqrt(max(0.,1.-r)));
    float spark=pow(max(0.,dot(normal,halfVector)),22.);
    float rim=smoothstep(.12,.59,r);
    vec3 color=radiance*mix(1.,.21+.94*rim,film.y)+film.y*spark*vec3(1.78,1.82,1.67);
    gl_FragColor=vec4(color,film.x*edge);
  }
`;

export function createPropellerAir(ctx){
  const {sim,low,params}=ctx;
  const group=new T.Group();
  group.name='Air in the propeller slipstream';
  group.visible=false;
  const rng=rand(376216),count=low?64:172;
  const points=new Float32Array(count*3),pattern=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    points.set([(i+rng())/count,Math.sqrt(rng()),rng()],3*i);
    pattern.set([rng(),rng(),rng(),rng()],4*i);
  }
  const data=new Float32Array(stride*sections);
  const history=new T.InstancedInterleavedBuffer(data,stride).setUsage(T.DynamicDrawUsage);
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(points,3));
  geometry.setAttribute('pattern',new T.BufferAttribute(pattern,4));
  for(const [i,key] of ['origin','travel','jet','water'].entries())
    geometry.setAttribute(key,new T.InterleavedBufferAttribute(history,4,4*i));
  geometry.instanceCount=sections;
  // Use the same 72 world-space segments at both frame budgets.
  // Compensate for sparser coverage in Economy with a larger footprint.
  const uniforms={coverage:{value:low?2.1:1},sunDir:{value:ctx.sunDir},clock:{value:0},viewportHeight:{value:0},light:{value:1}};
  const material=new T.ShaderMaterial({
    name:'Propeller aeration',uniforms,vertexShader,fragmentShader,transparent:true,depthWrite:false,
    // The lens reads the underlying surface/scene identifier from alpha.
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,blendEquationAlpha:T.AddEquation
  });
  const cloud=new T.Points(geometry,material);
  cloud.frustumCulled=false;
  cloud.renderOrder=22;
  group.add(cloud);

  const hub=new T.Vector3(),lastHub=new T.Vector3(),velocity=new T.Vector3(),probe={};
  let previous=-1,lastYaw=0,lastAir=-10,dirty=false,rotor,hull;
  function update(dt,time){
    const game=ctx.game;
    group.visible=false;
    if(!game?.active||!game.launch){previous=-1;return;}
    const {boat,speed,throttle,elapsed}=game;
    const yaw=boat.rotation.y;
    if(boat!==hull){hull=boat;rotor=hull.getObjectByName('Three-blade bronze propeller');}
    // Store the actual displayed blade phase at release. Rewind
    // fractional emission times using the visual shaft rate in launch.js.
    const phase=rotor?.rotation.z??0;
    // Eight centimetres aft of the hub on the inclined shaft in launch.js.
    hub.set(0,-.48,-1.69).applyQuaternion(boat.quaternion).add(boat.position);
    const span=elapsed-previous;
    let turn=0;
    if(previous<0||span<0||span>.25||lastHub.distanceToSquared(hub)>9){
      data.fill(0);
      previous=elapsed-Math.min(.08,dt)-1e-7;
      lastAir=-10;
      velocity.set(speed*Math.sin(yaw),0,speed*Math.cos(yaw));
    }else if(span>0){
      velocity.subVectors(hub,lastHub).multiplyScalar(1/span);
      turn=clamp(Math.sin(yaw-lastYaw)/span,-1,1);
    }
    for(let j=Math.floor(previous*hz+1e-9)+1;j<=Math.floor(elapsed*hz+1e-9);j++){
      if(j<0)continue;
      const born=j/hz,lag=elapsed-born,angle=yaw-turn*lag;
      const x=hub.x-velocity.x*lag,y=hub.y-velocity.y*lag,z=hub.z-velocity.z*lag;
      sim.sample(x,z,probe);
      const surface=surfaceLevel(sim,z);
      const pulse=.86+.13*Math.sin(7.9*born)+.078*Math.sin(13.1*born);
      const thrust=Math.sqrt(throttle)*pulse*smooth(.23,.65,probe.depth);
      let k=(j%sections)*stride;
      data[k++]=x;data[k++]=y;data[k++]=z;data[k++]=born;
      data[k++]=velocity.x;data[k++]=velocity.y;data[k++]=velocity.z;data[k++]=phase+(3+1.86*speed)*lag;
      data[k++]=Math.sin(angle);data[k++]=Math.cos(angle);data[k++]=turn;data[k++]=thrust;
      data[k++]=probe.vx;data[k++]=probe.vz;data[k++]=surface;data[k]=surface-probe.depth;
      if(thrust>.004)lastAir=born;
      dirty=true;
    }
    previous=elapsed;lastYaw=yaw;lastHub.copy(hub);
    if(!(ctx.submerged||ctx.waterline)||params.view!=='natural'||elapsed-lastAir>2.12)return;
    group.visible=true;
    uniforms.clock.value=elapsed;
    uniforms.light.value=1-.73*(params.storm??0)-.18*(params.warm??0);
    uniforms.viewportHeight.value=ctx.renderer.domElement.height;
    if(dirty){history.needsUpdate=true;dirty=false;}
  }
  return {group,update};
}
