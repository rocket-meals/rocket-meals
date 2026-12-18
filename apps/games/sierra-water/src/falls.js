import {portClip} from './waterline.js';
import * as THREE from 'three';
import { LIP, level, noise, rand, smooth } from './world.js';

import {westShelf,fallImpacts,fallSections} from './landings.js';
export {fallImpacts} from './landings.js';

// The shallow-water grid remains continuous for field visualizations.
// In natural mode shadeRiver culls its steep face, leaving the lip and toe.
export const fallsGLSL = /* glsl */`
  vec3 waterfall(vec3 bedColor, float lighting) {
    float t = vProfile.y;
    float lip = 1.-smoothstep(.065,.13,t);
    float eddies = texture2D(atlas, vec2(.16*vProfile.x,t-.64*clock)).b;
    vec3 edge = mix(vec3(.042,.128,.106),vec3(.62,.71,.72),smoothstep(.32,.69,eddies));
    return mix(bedColor, edge*(.54+.46*lighting), lip);
  }

  vec3 sheetAlongRay(vec3 color,vec3 ray,bool beneath) {
    if (ray.z > -.07 || vWorld.z <= lipToe.y || vWorld.z > 55.) return color;
    float distanceToSheet = (fallPlane.y+.68-vWorld.z)/ray.z;
    float crest=1.;
    if(beneath){
      // Intersect the outgoing ray with the central ballistic arc. Its
      // normalized flight t follows y=lip-drop*t*t, z=lipZ+run*t.
      float slope=ray.y/max(.01,-ray.z);
      float run=${(fallImpacts[0].z-LIP).toFixed(2)},drop=fallPlane.w;
      float b=.5*slope*run/drop;
      float disc=b*b+(fallPlane.z+drop-vWorld.y-slope*(vWorld.z-lipToe.x))/drop;
      float t=b+sqrt(max(0.,disc));
      crest=smoothstep(-.018,.018,disc)*(1.-smoothstep(1.,1.13,t));
      distanceToSheet=(lipToe.x+run*min(t,1.)-vWorld.z)/ray.z;
    }
    vec2 p = vWorld.xy + ray.xy*distanceToSheet;
    float height = (p.y-fallPlane.z)/fallPlane.w;
    float flight = sqrt(saturate(1.-height));
    float spread = smoothstep(.0,.49,.53-height);
    float trunk = abs(p.x-mix(-2.48,-4.08,flight))/(3.58+.64*flight);
    float west = abs(p.x-mix(-8.14,-9.77,flight)+1.86*(1.-smoothstep(.0,.24,height)))/1.53;
    float east = abs(p.x-2.65+1.83*spread)/1.76;
    float far = abs(p.x-2.65-1.76*spread)/1.57;
    float outline = min(min(trunk,west),min(east,far));
    float coverage = smoothstep(-.08,.04,height)*(1.-smoothstep(.94,1.03,height))
                   * (1.-smoothstep(.66,1.17,outline));
    if(beneath){
      vec2 uv=vec2(p.x+.64*flight,flight-.64*sheetClock);
      vec4 rope=textureLod(atlas,uv*vec2(.235,.64),.65);
      vec4 lace=textureLod(atlas,uv*vec2(.64,1.73)+.067*(rope.rg-.5),.78);
      float density=.66*rope.b+.42*lace.b+.22*flight-.15*outline;
      float beads=smoothstep(.348,.794,density);
      vec3 spray=mix(vec3(.084,.14,.148),vec3(.576,.663,.693),beads);
      spray*=.71+.54*lace.g-.37*climate.y;
      float fringe=smoothstep(-.02,.064,height)*(1.-smoothstep(.72,1.14,outline+.24*(rope.b-.51)));
      return mix(color,spray,crest*fringe*.91);
    }
    float pulse = texture2D(atlas,vec2(p.x*.128,(flight-clock*.64)*.44)).b;
    vec3 shade = mix(vec3(.042,.083,.095),vec3(.52,.61,.64),
                     smoothstep(.25,.71,pulse-.17*outline+.14*flight));
    return mix(color,shade,.76*coverage);
  }
`;

// A periodic cloud of entrained air travels with the stream. Mips preserve
// the overall brightness of the small bubbles at the far side of the pool.
export function aerationTexture() {
  const random = rand(11373), n = 256;
  const table = Float32Array.from({length:n*n},random);
  function tile(x,y,k,o) {
    x *= k; y *= k;
    const ix = Math.floor(x), iy = Math.floor(y), mask = k-1;
    x -= ix; y -= iy;
    x *= x*(3-2*x); y *= y*(3-2*y);
    const a = (ix & mask)+o, b = ((ix+1)&mask)+o;
    const c = (iy & mask)*n, d = ((iy+1)&mask)*n;
    return ((1-x)*table[c+a]+x*table[c+b])*(1-y)
         + ((1-x)*table[d+a]+x*table[d+b])*y;
  }
  const pack = x => Math.max(0,Math.min(255,Math.round(255*x)));
  const data = new Uint8Array(n*n*4);
  for (let j=0; j<n; j++) for (let i=0; i<n; i++) {
    const u=i/n,v=j/n,k=4*(i+j*n);
    const x = u+.102*tile(u,v,4,0)+.019*tile(u,v,16,9);
    const y = v+.117*tile(u,v,4,4)+.014*tile(u,v,32,33);
    const a=tile(x,y,4,25)-.5, b=tile(x,y,8,66)-.5;
    const c=tile(x,y,16,74)-.5, d=tile(x,y,32,90)-.5;
    const e=tile(x,y,64,124)-.5, f=tile(x,y,128,128)-.5;
    const broad=.84*a+.44*b+.26*c+.12*d;
    const detail=.78*c+.54*d+.31*e+.24*f;
    data[k]=pack(.50+broad);
    data[k+1]=pack(.49+.65*b+.38*c+.42*d+.46*e+.24*f);
    data[k+2]=pack(.5+detail);
    data[k+3]=pack(1.-Math.abs(2.8*detail+.92*broad));
  }
  const map = new THREE.DataTexture(data,n,n);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

// Closed transverse sections perpendicular to each launch velocity. Each
// fluid parcel retains its launch location and time as material coordinates.
// Independent horizontal momentum across the lip splits up the dense core.
export function launchGeometry(emitters) {
  const positions=[], normals=[], stream=[], profile=[], endLift=[], index=[];
  const gravity=9.81,launch=fallSections();
  // A collision inherits time and lateral position from the arriving
  // sheet. Sample the same broad swell on both sides of a split.
  function shelf(i,parent) {
    const hit=fallImpacts[i], {y:py,width:pw,vy:pv}=launch[parent];
    const age=(pv+Math.sqrt(pv*pv+2*gravity*(py-hit.y)))/gravity;
    const scale=i===5 ? 1 : pw/hit.rx;
    const seed=(parent+1)*17.63;
    return {hit,age,across:x=>seed+(x-hit.x)*scale};
  }
  const east=shelf(2,2),west=shelf(5,1);
  // Continue the parent through the rock so the exposed inner margin
  // falls uninterrupted. The outer margin strikes the shoulder at y≈3 m.
  const westTail={x:-9.77,y:level(-31.03)+.05,z:-31.03,rx:1.26,strength:.37};
  for (let i=0;i<launch.length;i++) {
    const {x:x0,z:z0,y:y0,width:w,thickness:depth,vy,cols,rows}=launch[i];
    const chute=i===5, source=chute ? west : i>2 ? east : null;
    const end=i===1?westTail:fallImpacts[chute?1:i];
    const flight=(vy+Math.sqrt(vy*vy+2*gravity*(y0-end.y)))/gravity;
    const seed=(i+1)*17.63;
    for (let j=0;j<=rows;j++) {
      // Submerge the inlet and continue below the impact surface.
      const age = -.21 + (flight+.32)*j/rows;
      const fraction=Math.max(0,age/flight);
      const inlet=smooth(-.21,.0,age);
      for (let k=0;k<=cols;k++) {
        const theta=2*Math.PI*k/cols;
        const lateral=Math.sin(theta), front=Math.cos(theta);
        const u=lateral*(.84+.16*lateral*lateral);
        const origin=u*w;
        const coarse=noise(origin*1.07,seed);
        const ridges=.57*coarse+.34*noise(origin*2.83,seed+4)+.16*noise(origin*6.4,seed+18);
        const fork=i>2;
        const vx=(end.x-x0+(end.rx-w)*u+(fork ? .18 : .33)*coarse)/flight;
        // The upper right stream must enter the top of the slab rather
        // than run through its front face below the fork in the water.
        const ledge = i===2;
        // The eastern tongue meets a slanted wall. Its inner edge
        // overshoots the outer edge instead of ending in a level shelf.
        const split=chute ? .44*ridges-.32*u : ledge ? -.77+.35*ridges :
          i===4 ? .78*ridges-.79*u : (fork ? .51 : .78)*ridges;
        const vz=(end.z-z0+split)/flight;
        const down=gravity*age-vy;
        const speed=Math.hypot(vz,down);
        // The jet thins as it accelerates. Breakup entrains air and fills
        // out its lower section at the plunge pool.
        const radius=depth*(.83+.24*ridges)*Math.sqrt(vz/speed)
                    + (.08+.42*fraction*fraction)*end.strength;
        const tangentY=vz/speed, tangentZ=down/speed;
        const x=x0+origin+vx*age;
        // Adjacent lobes lift off the uneven sill at slightly different
        // heights. The exposed face of the western shelf slopes east.
        const lip=i===0 ? .23*noise(.48*origin,seed+38) : chute ? -.20*u : 0;
        const y=y0+vy*age-.5*gravity*age*age+front*radius*tangentY
                  +(fork ? .25 : .15)*ridges*(1.-fraction)-.48*(1-inlet)
                  +lip*inlet*(1.-smooth(.07,.43,fraction));
        const z=z0+vz*(ledge?Math.min(flight,age):age)+front*radius*tangentZ;
        if (j===0 && k<cols && front>-.08) {
          emitters.push({x:x0+origin,y:y0,z:z0,vy,vx,vz,flight,u,
            front,thickness:depth*(.83+.24*ridges),strength:end.strength,ledge});
        }
        const id=positions.length/3;
        positions.push(x,y,z);
        normals.push(lateral*radius/w,front*tangentY,front*tangentZ);
        const exposure=ledge ? 1.-smooth(.82,1.04,fraction) : 1;
        const across=source ? source.across(x0+origin) : origin+seed;
        stream.push(across,age+(source?.age??0),fraction,inlet*exposure);
        profile.push(radius,u,ridges,fork?1:0);
        // Match the endpoints of the changed parabolic trajectory.
        // Jets starting or landing on the granite ledge stay pinned there.
        const f2=Math.min(1,fraction*fraction);
        endLift.push(fork?0:1-f2,ledge?0:f2);
        if (k<cols&&j<rows) {
          const next=id+cols+1;
          index.push(id,next,id+1,next,next+1,id+1);
        }
      }
    }
  }
  // A fraction of the impact momentum turns back upwards at each toe.
  // Sweep fans in different directions, overlapping the foot of the jet.
  // Their launch energy varies along the contact and with the incoming wave.
  // They share both draw calls and the moving air/water texture of the falls.
  const coreLength=index.length;
  const pulse=rand(2862);
  for (const [i,count] of [[0,8],[1,3],[3,3],[4,3]]) {
    const hit=fallImpacts[i];
    for (let m=0;m<count;m++) {
      const u=(m+.31+.38*pulse())*2/count-1;
      const x0=hit.x+u*hit.rx;
      const z0=hit.z+hit.rz*(.18+.7*pulse());
      const rises=(.56+.46*hit.strength)*(.82+.61*pulse())*(i===4?1.26:1);
      const flight=2*Math.sqrt(2*rises/gravity);
      const distance=(1.75+1.94*pulse())*(.81+.43*hit.strength);
      // Water leaving the western ramp carries lateral momentum through
      // the impact. Its narrow returning sheets turn away from the rock.
      const yaw=(i===1 ? .56+.36*u : i===4 ? -.59+.39*u : .72*u)+.76*(pulse()-.5);
      const fan=(.36+.32*pulse())*(i===1?.62:1), seed=pulse()*117;
      const cols=10,rows=11;
      for (let j=0;j<=rows;j++) for (let k=0;k<=cols;k++) {
        const t=j/rows, s=2*k/cols-1;
        const theta=yaw+fan*s;
        const dx=Math.sin(theta), dz=Math.cos(theta);
        const lobe=noise(seed+1.53*s,seed);
        const width=distance*(1+.15*lobe)*(i===1?.77:1);
        const peak=rises*(1-.47*s*s+.12*lobe);
        const vertical=4*peak*(1-2*t);
        const h=4*peak*t*(1-t);
        const id=positions.length/3;
        positions.push(x0+dx*(.46+t*width),hit.y-.41+h,z0+dz*(.46+t*width));
        normals.push(-vertical*dx,width,-vertical*dz);
        stream.push(seed+1.02*s,t*flight,t,h);
        profile.push(.32,s,lobe,-1);
        endLift.push(0,1);
        if (k<cols&&j<rows) {
          const next=id+cols+1;
          index.push(id,next,id+1,next,next+1,id+1);
        }
      }
    }
  }
  // The upper ledges shed spray where the core abruptly changes direction.
  // Store the launch state once in the fringe mesh. Each quad is a small
  // packet of droplets, with its own flight and arrival phase.
  const spray=rand(92366);
  for(const source of [east,west]){
    const {hit,age,across}=source, ramp=source===west;
    const count=ramp ? 166 : 284;
    for(let m=0;m<count;m++){
      // The eastern impact kicks out sideways. A thinner forward
      // component spills through the gap. The western ramp turns inward.
      const spill=m%5===0;
      const u=(spill ? .94 : 1.89)*(spray()-.5), x=hit.x+u*hit.rx;
      const y=hit.y+(ramp ? .08-.26*u : -.04-.18*u);
      const z=hit.z+hit.rz*(.61+.42*spray());
      const vx=(ramp ? .71+1.19*u : 1.83*u)+1.82*(spray()-.5);
      const vy=spill ? .11+.97*spray() : 1.05+(ramp ? 2.73 : 2.97)*spray();
      const vz=(ramp ? 2.31 : 2.92)+1.86*spray()+(spill ? 1.32 : 0);
      // Use a nominal free-fall time for the lifetime. Realised travel
      // depends on the launch pulse and the drag of each size class.
      const flight=(vy+Math.sqrt(vy*vy+2*gravity*1.23))/gravity;
      const seed=across(x);
      const size=spill||m%3===0 ? .13+.24*spray() : .007+.022*spray();
      const phase=spray();
      const id=positions.length/3;
      // For the -2 profile the normal holds launch velocity and the
      // stream packs the source coordinate, arrival, phase and lifetime.
      for(let k=0;k<4;k++){
        positions.push(x,y,z);
        normals.push(vx,vy,vz);
        stream.push(seed,age,phase,flight);
        profile.push(k===1||k===2 ? 1 : -1,k<2 ? -1 : 1,size,-2);
        endLift.push(0,0);
      }
      index.push(id,id+1,id+2,id,id+2,id+3);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('endLift',new THREE.Float32BufferAttribute(endLift,2));
  geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geometry.setAttribute('stream',new THREE.Float32BufferAttribute(stream,4));
  geometry.setAttribute('profile',new THREE.Float32BufferAttribute(profile,4));
  geometry.setIndex(index);
  geometry.userData.coreLength=coreLength;
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius+=1.55;
  return geometry;
}

const common = /* glsl */`
  #include <common>
  #include <packing>
  uniform sampler2D bubbles;
  uniform float clock,discharge;
  varying vec4 vMaterial,vSection;
  varying float vRim;
  varying vec3 vP,vN;
  varying float vShadow;
`;

const vertexShader = common+/* glsl */`
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform sampler2D directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
  #endif
  attribute vec4 stream,profile;
  attribute vec2 endLift;
  uniform vec2 fallLift;
  #ifdef SHELL
  vec3 ledgeSpray(float flow){
    vec3 p=position;
    // Follow the same packet of incoming water past the collision.
    // Its broad swell determines launch strength. Successive flights
    // inherit a new velocity while each released packet flies freely.
    float t=fract(clock/stream.w+stream.z),age=t*stream.w;
    vec2 uv=vec2(stream.x,stream.y+age-clock);
    uv.x+=.415*uv.y;
    vec4 wave=texture2D(bubbles,uv*vec2(.132,.42));
    float packet=smoothstep(.26,.71,wave.r);
    vec3 v=normal*(.77+.34*packet)*(.71+.29*flow)+vec3(wave.gba-.5)*1.43;
    // Integrate linear drag along the flight. Fine spray travels in
    // broader clouds that lose their forward speed before the beads.
    float diffuse=step(.095,profile.z);
    float drag=.25+1.51*diffuse;
    float damping=exp(-drag*age), travel=(1.-damping)/drag;
    p+=travel*v;
    p.y-=9.81*(age-travel)/drag;
    v*=damping;
    v.y-=9.81*travel;
    // Stretch along the projected velocity during a short exposure.
    vec3 eye=mat3(viewMatrix)*(p-cameraPosition);
    vec3 speed=mat3(viewMatrix)*v;
    vec2 d=speed.xy-speed.z*eye.xy/min(-.1,eye.z);
    vec2 dir=normalize(d+vec2(.0001));
    float radius=profile.z*(.6+.75*t)*(.72+.58*packet);
    vec2 off=profile.x*vec2(dir.y,-dir.x)*radius
            +profile.y*(dir*radius+d*(.009+.033*diffuse));
    float gate=smoothstep(.005,.16,t)*(1.-smoothstep(.53,.98,t));
    float alpha=gate*(.18+.82*packet)*mix(.8,.139,diffuse)*flow;
    // Cloud alpha is at most 1.82 * alpha * (1-r*r)^2. Crop where even
    // this envelope falls below .0016. Scale UVs with the quad so the
    // visible interior never shrinks as the spray fades.
    float support=sqrt(max(0.,1.-diffuse*sqrt(.000879/max(.000879,alpha))));
    p+=vec3(off*support,0.)*mat3(viewMatrix);
    vMaterial=vec4(profile.xy*support,t,alpha);
    vSection=vec4(wave.gb,diffuse,-2.);
    vRim=0.;
    vN=vec3(0.,1.,0.);
    return p;
  }
  #endif
  vec3 jet(float flow) {
    vec3 p=position;
    // Backtrack along the parabolic path to the disturbance at the lip.
    float t=stream.z;
    vec2 uvw=vec2(stream.x,stream.y-clock);
    // Disturbances sweep across the lip at 0.415 m/s. Age minus clock
    // stays constant on a parcel, so it keeps its pattern all the way
    // down while successive wraps sample different parts of the tile.
    uvw.x+=.415*uvw.y;
    vec4 swell=texture2D(bubbles,uvw*vec2(.132,.42));
    vec4 air=texture2D(bubbles,uvw*vec2(.217,.69));
    float disturbance=(.85*(swell.r-.5)+.43*(air.g-.5))*(.62+.38*flow);
    vec3 n=normalize(normal);
    float outward;
    if(profile.w<0.) {
      // The rising front swells as a packet hits. Its upper portion
      // accelerates outward and breaks into a much thinner fringe.
      float surge=stream.w;
      p.y+=surge*(.44*(flow-1.)+.42*disturbance+.08*(air.g-.5));
      p.x+=surge*.26*(swell.g-.5);
      p.z+=surge*(.39*(flow-1.)+.29*disturbance);
      outward=.10*surge*(air.b-.5);
    } else {
      float spread=stream.w*(.065+.52*t)*(1.-.31*profile.w);
      outward=disturbance*spread+(flow-1.)*profile.x*.51;
      p.y+=.31*disturbance*stream.w*(1.-smoothstep(.08,.39,t))*(1.-profile.w);
      p.x+=(swell.g-.5)*spread*(.62+.86*smoothstep(.72,1.,t)*abs(profile.y));
      // The redirected jet swells just beyond the stone. Pin both
      // the contact line itself and the trajectory into the lower pool.
      float kick=profile.w*smoothstep(.02,.18,t)*(1.-smoothstep(.31,.59,t));
      p.x+=kick*(.38*(swell.r-.5)+.29*profile.y*disturbance);
      p.y+=kick*.52*disturbance;
      // The tail entrains air and fans out just before striking the pool.
      float plume=1.-smoothstep(.45,4.34,p.y);
      p.x+=plume*profile.y*(.27+.77*swell.r)*(1.-.38*profile.w);
      p.z+=plume*(.19+.43*air.r);
      p.z+=(flow-1.)*.62*t*stream.w;
    }
    #ifdef SHELL
      outward+=stream.w*(.024+(.46+.51*air.b)*t*swell.g+.074*air.r)
               *(1.-.4*abs(profile.w))*(profile.w<0. ? .33 : 1.);
    #endif
    p+=n*outward;
    #ifdef SHELL
      // Entrained spray slips relative to the core. Lag in parcel time
      // grows quadratically, with zero slip at release. The outward
      // expansion still follows the original jet, as do the return fans.
      if(profile.w>=0.) {
        float slip=.183*t*t;
        uvw+=vec2(.415*slip+.39*t*(swell.r-.5),slip);
      }
    #endif
    p.y+=dot(endLift,fallLift);
    vN=n;
    vMaterial=vec4(uvw,t,min(stream.w,1.));
    vRim=abs(profile.y);
    // More air is entrained in the faster, deeper flood-stage flow.
    float density=.125*(profile.z+.91*(flow-1.))+.32*disturbance;
    // A protruding runnel whitens earlier than its sheltered neighbours.
    // Carry the sill relief and the swell of this particular launch together.
    float lead=clamp(.55*profile.z+.40*disturbance+.05,-.225,.225);
    vSection=vec4(profile.x*flow,density,lead,profile.w);
    return p;
  }
  void main() {
    float flow=clamp(sqrt(discharge),.57,1.55);
    vec3 p;
    #ifdef SHELL
      if(profile.w< -1.5) p=ledgeSpray(flow);
      else
    #endif
    p=jet(flow);
    vP=p;
    vShadow=1.;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      vec4 shadow=directionalShadowMatrix[0]*vec4(p,1.);
      vec3 s=shadow.xyz/shadow.w;
      if (all(greaterThan(s,vec3(0))) && all(lessThan(s,vec3(1)))) {
        float depth=unpackRGBAToDepth(texture2D(directionalShadowMap[0],s.xy));
        vShadow=.12+.88*step(s.z+directionalLightShadows[0].shadowBias,depth);
      }
    #endif
    vec4 mvPosition=viewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader=common+/* glsl */`
  #include <fog_pars_fragment>
  uniform sampler2D sceneColor,sceneDepth;
  uniform float terrainScale;
  uniform vec2 clipPlanes;
  uniform vec4 fallPlane,climate;
  uniform bool submerged,waterline;
  ${portClip}
  uniform vec3 sunDir;
  void main() {
    float t=vMaterial.z;
    vec2 p=vMaterial.xy;
    #ifdef SHELL
    if(vSection.w< -1.5){
      if(waterline&&wetToe(vP-cameraPosition,vP.y-fallPlane.z,1.))discard;
      vec4 fleck=texture2D(bubbles,vSection.xy+vec2(.128,.158)*p+vec2(.027*t,.083*t));
      float diffuse=vSection.z;
      float falloff=max(0.,1.-dot(p,p));
      float fine=smoothstep(.16,.83,.63*fleck.g+.37*fleck.b);
      float alpha=falloff*vMaterial.w*mix(.93,falloff*(.19+1.63*fine),diffuse);
      vec3 spray=mix(vec3(.50,.61,.68),vec3(1.36,1.50,1.58),vShadow);
      float forward=pow(saturate(dot(sunDir,normalize(vP-cameraPosition))),4.);
      spray*=.83+.34*fine+.54*forward*vShadow;
      spray*=mix(vec3(1.),vec3(1.16,.88,.68),climate.x*vShadow);
      spray*=mix(vec3(1.),vec3(.58,.67,.73),climate.y);
      gl_FragColor=vec4(spray,min(.9,alpha));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      return;
    }
    #endif
    // Thick, glassy channels gather air as they fall. The long eddies
    // shear apart into successively finer structures near the toe.
    vec2 uvw=p*vec2(.132,.42);
    vec4 low=texture2D(bubbles,uvw);
    vec2 shear=(low.rg-.5)*(.037+.071*t);
    vec4 ropes=texture2D(bubbles,p*vec2(.43,.57)+shear);
    // Fine strands lag the centre of the falling jet as drag tears
    // the surface apart. Preserve the common release time at the lip.
    vec2 skin=p+vec2(0.,.064*t*t);
    vec4 lace=texture2D(bubbles,skin*vec2(.59,1.62)+shear+.083*(ropes.rg-.5));
    if(waterline&&wetToe(vP-cameraPosition,vP.y-fallPlane.z,1.))discard;
    // The airborne mesh extends below a moving toe to avoid cracks
    // from above. From the pool the submerged jet is a 3D gas cloud.
    // Leaving the hidden skirt would show a straight underwater wall.
    if((submerged||waterline) && vP.y<fallPlane.z-.08+.21*(low.r-.5)+.13*(lace.b-.5))discard;
    float fork=max(vSection.w,0.);
    float surge=max(-vSection.w,0.);
    float ragged=smoothstep(.71-.13*fork-.3*surge+.25*(low.r-.5),1.,vRim)*(.27+.73*t+.26*fork+.39*surge);
    // Preserve the deeper runnels while allowing individual aerated
    // lobes to brighten and fade as they travel down the curtain.
    float density=.53+vSection.y+.092*(low.r-.5)
                  +.33*(ropes.r-.5)+.19*(lace.b-.5);
    float impact=mix(smoothstep(.78,1.04,t+.13*(low.g-.5)),4.*t*(1.-t),surge);
    float splashEdge=impact*smoothstep(.57,.96,vRim);
    float air=smoothstep(.25,.96,density+.13*t+.12*fork+.14*impact+.095*surge);
    // As it stretches, the core breaks into a bright, optically thick
    // mixture. Thin side channels retain their translucent borders.
    float trunk=(1.-smoothstep(.52,.91,vRim))*(1.-fork-surge);
    // Retain the release and landing clocks. For a fixed parcel the
    // slope of t + lead*4t(1-t) is always positive, at least .1.
    float shift=trunk*max(0.,4.*t*(1.-t))*vSection.z;
    float depth=t+shift+.157*(low.r-.5)+.115*(ropes.g-.5);
    float frothy=trunk*smoothstep(.265,.79,depth);
    air=mix(air,max(air,.796+.153*(lace.b-.5)),frothy);
    air+=2.2*shift*air*(1.-air);
    // Finer, stretched channels vent air in the gaps between ropes.
    // A continuous basal film remains even when the cap tears.
    float fullness=.46*ropes.g+.31*lace.r+.23*lace.b;
    float voids=1.-smoothstep(.23,.51,fullness);
    air*=1.-.33*voids*smoothstep(.09,.52,t)*(1.-.24*fork-surge);
    vec3 V=normalize(cameraPosition-vP);
    // The pool upstream is still visible through the glassy first roll
    // when looking down on the crest from the trail above the ledge.
    float crest=(1.-fork-surge)*(1.-smoothstep(.0,.23,t))*smoothstep(.01,.57,V.y);
    air*=1.-.38*crest;
    vec3 geometric=normalize(cross(dFdx(vP),dFdy(vP)));
    vec3 N=normalize(mix(normalize(vN),geometric,.31-.18*fork-.20*surge)
           +vec3(ropes.g-.5,.39*(lace.r-.5),.27*(ropes.b-.5)));
    float facing=abs(dot(N,V));
    float sun=saturate(dot(N,sunDir));
    float forward=pow(saturate(dot(sunDir,-V)),4.);
    // Compare the upstream bulge on the light ray with the local thickness.
    // It shades folds under the lip and the undersides of moving lobes.
    vec2 toSun=vec2(sunDir.x*.068,-sunDir.y*.104);
    float blocker=texture2D(bubbles,uvw+toSun).r;
    float shelter=smoothstep(.02,.43,blocker-low.r+.12*(.5-ropes.r));
    // Multiple scattering carries skylight into the sheltered parts of
    // the aerated core. Keep the solar term occluded by the cliff.
    float scatter=air*(.20+.42*frothy+.11*forward)*(1.-.31*fork-surge);
    float fill=mix(vShadow,1.,scatter);
    float irradiance=(.66+.48*fill+.36*sun*vShadow)*(1.-.44*shelter);
    float lightEdge=pow(1.-facing,2.)*(.22+.54*forward)*vShadow;
    vec3 foam=mix(vec3(.29,.37,.44),vec3(.81,.87,.88),fill);
    foam*=irradiance*(.64+.44*lace.r+.29*ropes.g+.21*impact);
    foam+=lightEdge*vec3(.69,.78,.81);
    foam*=1.+(.12+.25*forward)*smoothstep(.48,.77,fullness)*(1.-.24*fork-surge);
    foam*=1.-surge*(.11+.46*smoothstep(.51,.86,t));
    // Soft skylight fills the foam in overcast weather. Only the exposed
    // crowns pick up the warmer sun when it is grazing the valley.
    foam*=mix(vec3(1.),vec3(1.16,.88,.68),climate.x*vShadow);
    foam*=mix(vec3(1.),vec3(.58,.67,.73),climate.y);
    #ifdef SHELL
      // Air drag pulls the thin surface into loose knots. Denser
      // beads briefly veil the core, revealing clear water between them.
      float flecks=.58*lace.g+.47*ropes.b+.34*(lace.a-.5);
      float opacity=smoothstep(.43,.79,flecks+.29*(low.g-.5))
                   *(.09+.49*t+.25*air+.35*ragged)*vMaterial.w;
      opacity*=smoothstep(.035,.17,1.-vRim+.29*lace.r);
      opacity*=1.-.55*splashEdge;
      if(surge>.5) {
        vec4 fine=texture2D(bubbles,p*vec2(.91,1.87)+.11*lace.gb);
        float froth=fine.g;
        float body=.29+.42*lace.g+.29*ropes.g+.59*(froth-.5);
        opacity=.77*smoothstep(.12,1.04,body)*smoothstep(.065,.49,facing)
               *(1.-smoothstep(.27,.96,vRim))*smoothstep(.07,.64,vMaterial.w);
        float cloud=.45*lace.g+.39*froth+.29*fine.a+.27*(ropes.r-.5);
        float white=smoothstep(.26,.82,cloud);
        foam=mix(vec3(.066,.110,.129),foam*(.71+.53*white),white);
      }
      gl_FragColor=vec4(foam*(1.05+.51*lace.b),min(1.,opacity));
    #else
      // Following refraction to the opaque rocks, approximate path length
      // across a moving lenticular cross-section and limit it on contact.
      vec2 screen=gl_FragCoord.xy/vec2(textureSize(sceneDepth,0));
      screen.y+=1.-terrainScale;
      vec2 uv=screen+vec2(1.,terrainScale)*(mat3(viewMatrix)*N).xy*(.008+.016*(1.-air));
      float d=-perspectiveDepthToViewZ(texture2D(sceneDepth,uv).r,clipPlanes.x,clipPlanes.y);
      float gap=max(0.,d-1./gl_FragCoord.w);
      float path=min(.14+gap,vSection.x*(.30+1.76*facing));
      float fringe=.57*lace.g+.43*ropes.b;
      // Vent the thinnest part of each section first. An intermediate
      // veil attenuates the cliff instead of cutting a hard opaque flap.
      float edge=(.42+.16*smoothstep(.84,.99,vRim))*ragged+.21*splashEdge;
      if (fringe < edge-.028) discard;
      vec3 tau=exp(-path*(vec3(2.15,1.12,.91)+air*4.3));
      vec3 rock=texture2D(sceneColor,mix(screen,uv,smoothstep(.01,.23,gap))).rgb;
      vec3 inside=vec3(.021,.079,.084)*(.49+.77*irradiance);
      vec3 col=mix(inside,rock,tau);
      col=mix(col,rock,.63*crest*(1.-.83*vMaterial.w));
      float whitening=air*(.61+.31*air)*(.97+.13*lace.a);
      col=mix(col,foam,whitening);
      col+=vec3(.13,.16,.18)*pow(1.-facing,4.)*(1.-air);
      col*=.53+.47*smoothstep(.025,.34,gap);
      float coverage=smoothstep(edge-.043,1.26*edge+.027,fringe);
      col=mix(rock,col,coverage*(1.-.34*splashEdge));
      gl_FragColor=vec4(col,1.);
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

// Emit the fine edge spray from the very same cross sections. Position is
// evaluated from age on the GPU. Successive launches sample a different pulse
// and sideways speed, so the flecks never form rigid strings of white dots.
function edgeSpray(emitters,uniforms) {
  const geometry = new THREE.InstancedBufferGeometry();
  const origin=[],pulse=[],velocity=[],section=[],r=rand(611890);
  for (const e of emitters) {
    // Share the spray budget by flow strength, favouring free edges.
    const count=9+4*e.strength+(9+3*e.strength)*Math.abs(e.u);
    for (let i=0; i<count; i++) {
      origin.push(e.x+(r()-.5)*.25,e.y,e.z,e.flight);
      pulse.push(r(),r(),r(),r());
      velocity.push(e.vx,e.vy,e.vz,e.u);
      section.push(e.front,e.thickness,e.strength,e.ledge?1:0);
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([
    -.5,-.5,0,.5,-.5,0,.5,.5,0,-.5,.5,0
  ],3));
  geometry.setIndex([0,1,2,0,2,3]);
  for (const [name,data] of Object.entries({origin,pulse,velocity,section})) {
    geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(data),4));
  }
  geometry.instanceCount=origin.length/4;
  const shader=new THREE.ShaderMaterial({
    name:'Sheet breakup',transparent:true,depthWrite:false,fog:true,uniforms,
    vertexShader: `
      #include <fog_pars_vertex>
      attribute vec4 origin,pulse,velocity,section;
      uniform vec2 fallLift;
      uniform float clock,discharge;
      uniform vec3 sunDir;
      varying vec2 vUV;
      varying float vOpacity;
      void main() {
        float time=clock/origin.w+pulse.x;
        float t=fract(time);
        float cycle=fract(floor(time)*.61803399+pulse.y);
        float age=origin.w*t;
        vec3 vel=velocity.xyz;
        float u=velocity.w;
        vec3 p=origin.xyz+vel*age;
        p.y-=4.905*age*age;
        p.y+=mix(origin.z < -37.?fallLift.x:0.,(1.-section.w)*fallLift.y,t*t);
        vel.y-=9.81*age;
        float speed=length(vel.yz);
        float radius=section.y*sqrt(vel.z/speed)+(.08+.42*t*t)*section.z;
        float flow=clamp(sqrt(discharge),.57,1.55);
        float detach=.075+.51*pulse.z;
        float dt=max(0.,t-detach);
        float spread=(.14+1.55*cycle*cycle)*dt;
        p.x+=u*(spread+.16*pulse.z*t);
        float radial=(radius*section.x+.33*spread)*(.6+.4*flow);
        p.yz+=vec2(vel.z,-vel.y)*(radial/speed);
        p.z+=(flow-1.)*.62*t+(.08+cycle)*dt;
        vec4 mvPosition=viewMatrix*vec4(p,1.);
        // Resolve the velocity after shedding and project it into the
        // image plane. Foreshortened drops stay compact as the eye passes.
        vel.x+=u*(.14+1.55*cycle*cycle+.16*pulse.z)/origin.w;
        vel.z+=(.62*(flow-1.)+.08+cycle)/origin.w;
        vec3 v=mat3(viewMatrix)*vel;
        vec2 motion=v.xy-v.z*mvPosition.xy/min(-.1,mvPosition.z);
        vec2 dir=normalize(motion+vec2(.0001));
        float width=max(.008+.033*pulse.w*pulse.w,-mvPosition.z*.00079);
        float streak=width+(.003+.009*pulse.z)*min(1.65*speed,length(motion));
        mvPosition.xy+=position.x*vec2(dir.y,-dir.x)*width+position.y*dir*streak;
        vUV=position.xy*2.;
        vOpacity=smoothstep(.0,.164,dt)*(1.-smoothstep(.83-.14*section.w,1.,t))
          *(.24+.62*cycle)*(.5+.5*pulse.w)*(.44+.56*flow)
          *(.58+.42*smoothstep(.48,.95,dot(sunDir,normalize(p-cameraPosition))))
          *(1.-.63*smoothstep(16.,48.,-mvPosition.z));
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader:`
      #include <fog_pars_fragment>
      varying vec2 vUV;
      varying float vOpacity;
      void main() {
        float weight=max(0.,1.-dot(vUV,vUV));
        gl_FragColor=vec4(vec3(1.5,1.65,1.73),weight*vOpacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geometry,shader);
  mesh.renderOrder=7;
  return mesh;
}

export function makeJets(uniforms) {
  const group=new THREE.Group();
  group.name='Granite spillways';
  const emitters=[];
  const geometry=launchGeometry(emitters);
  const shared={...uniforms,bubbles:{value:aerationTexture()}};
  for (const shell of [false,true]) {
    const material=new THREE.ShaderMaterial({
      name:shell?'Aerated fringe':'Plunging water',
      uniforms:shared,lights:true,fog:true,
      defines:shell?{SHELL:1}:{},
      vertexShader,fragmentShader,
      transparent:shell,depthWrite:!shell
    });
    // During immersion the destination alpha identifies the side of the
    // waterline. A transparent fringe carries light across the port but
    // cannot turn an underwater ray into an above-water geometry hit.
    if(shell)Object.assign(material,{
      blending:THREE.CustomBlending,
      blendSrc:THREE.SrcAlphaFactor,blendDst:THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor
    });
    // The dilute return sprays use only the translucent pass. The opaque
    // water shares the same GPU buffers, ending before the spray indices.
    const buffers=shell ? geometry : new THREE.BufferGeometry();
    if (!shell) {
      for(const [key,value] of Object.entries(geometry.attributes)) buffers.setAttribute(key,value);
      buffers.setIndex(geometry.index);
      buffers.setDrawRange(0,geometry.userData.coreLength);
      buffers.boundingSphere=geometry.boundingSphere;
    }
    const mesh=new THREE.Mesh(buffers,material);
    mesh.receiveShadow=true;
    mesh.renderOrder=shell?14:0;
    group.add(mesh);
  }
  const flecks=edgeSpray(emitters,shared);
  flecks.boundingSphere=geometry.boundingSphere.clone();
  flecks.geometry.boundingSphere=flecks.boundingSphere;
  group.add(flecks);
  return group;
}
