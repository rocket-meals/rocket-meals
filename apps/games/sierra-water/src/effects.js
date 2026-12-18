import {bowFragment,createSprayBow} from './spray-bow.js'
import {lakeSwellGLSL} from './lake-swell.js'
import {wakeCoordGLSL} from './wake.js'
import {gravityGLSL} from './breeze.js'
import {shoalGLSL,windX,windZ} from './shoal.js'
import * as THREE from 'three'
import {rollerGLSL} from './rollers.js'
import { center, width, level, rapids, LIP, TOE, ZMIN, ZMAX, rocks, rand, clamp, smooth, noise } from './world.js'
import { fallImpacts } from './falls.js'
import {impactGLSL} from './impact.js'
import {shoreGain} from './swash.js'
import {makeSpindrift} from './spindrift.js'
import {createPropellerAir} from './propeller-air.js'
import {createChine,sprayArc} from './chine.js'

const TAU = Math.PI * 2

// Match the bank taper in the surface vertex shader. The channel mapping
// is fixed, so interpolate quarter-metre samples instead of rerunning the
// entire terrain profile for every leaf and strand of foam on every frame.
const banks = new Float32Array(((ZMAX-ZMIN)*4+1)*2)
for (let i=0;i<banks.length;i+=2) {
  banks[i] = center(ZMIN+i/8)
  banks[i+1] = width(ZMIN+i/8)
}
function shoreline(x,z) {
  const q = clamp((z-ZMIN)*4,0,banks.length/2-1.001)
  const i = Math.floor(q), k = i*2, t = q-i
  const mid = banks[k]+t*(banks[k+2]-banks[k])
  const half = banks[k+1]+t*(banks[k+3]-banks[k+1])
  return shoreGain(x-mid,half,z)
}

// Vapor density is baked once into an 8-bit mip chain. Two moving samples per
// fragment give each expanding billow some internal motion at low fill cost.
function densityTexture() {
  const n = 128, data = new Uint8Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let d = 0, weight = .58
    for (let k = 4; k <= 128; k *= 2) {
      const u = x / n, v = y / n
      const h = (a, b) => noise(a * k + k, b * k + 111)
      // Cross-fade corners for seamless wrap.
      d += weight * ((1 - v) * ((1 - u) * h(u, v) + u * h(u - 1, v))
        + v * ((1 - u) * h(u, v - 1) + u * h(u - 1, v - 1)))
      weight *= .68
    }
    data[y * n + x] = clamp(128 + 186 * d, 0, 255)
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}


const particleVertex = /* glsl */ `
#include <fog_pars_vertex>
attribute vec3 origin;
attribute vec3 direction;
attribute vec4 shape; // width, length, opacity, variation
uniform float tick;
uniform vec3 sunDir;
#if defined(PLUME) || defined(DROP) || defined(SHEET)
  varying float sunlight;
  #ifdef SPRAY_SHADOW
    uniform highp sampler2DShadow sprayDepth;
    uniform mat4 sprayMatrix;
  #endif
  // A small spray packet shares one visibility across its corners. Use
  // the existing filtered shadow depth, avoiding a second lighting pass.
  float lightAt(vec3 p,float outsideMap) {
    #ifdef SPRAY_SHADOW
      vec4 q=sprayMatrix*vec4(p,1.);
      vec3 coord=q.xyz/q.w;
      if(all(greaterThan(coord,vec3(0.)))&&all(lessThan(coord,vec3(1.))))
        return texture(sprayDepth,coord-vec3(0.,0.,.00016));
    #endif
    return outsideMap;
  }
  float lightAt(vec3 p) { return lightAt(p,1.); }
#endif
varying vec2 st;
varying vec2 intensity;
#ifdef SHEET
  varying vec4 tearing;
#endif
varying float backlight;
#ifdef SHEET
  uniform bool motor;
#endif
#ifdef DROP
  uniform vec3 eyeSpeed;
  varying vec2 optics;
#endif
#ifdef PLUME
  uniform int bowCount;
  varying vec4 clipPos;
  varying float poolClearance;
#endif
#if defined(STREAK) || defined(LEAF)
  attribute vec3 current; // local turbulence, speed, shoreline taper
  uniform sampler2D waveAtlas;
  ${rollerGLSL}
  ${impactGLSL}
  uniform float windForce,headSea;
  ${gravityGLSL}
  uniform sampler2D wakeMap;
  ${wakeCoordGLSL}
  #ifdef SPECTRAL
    uniform sampler2D windHeight;
    #ifdef SHOAL
      ${shoalGLSL}
      ${lakeSwellGLSL}
    #endif
  #endif
#endif
void main(){
  st = uv;
  intensity = shape.zw;
  vec4 mvPosition = modelViewMatrix * vec4(origin, 1.);
  float distanceFromEye = -mvPosition.z;
  backlight = smoothstep(.3,.97,dot(normalize(origin-cameraPosition),sunDir));
  #if defined(PLUME) || defined(DROP) || defined(SHEET)
    sunlight=1.;
  #endif
  #ifdef PLUME
    // Every corner shares the same centre fade. Shear can bring a
    // completely transparent card back through the near clip plane.
    if(distanceFromEye<=.3) {
      gl_Position=vec4(0.,0.,2.,1.);
      return;
    }
    // Shear the top toward the wind in world space. The trailing edge
    // lengthens when seen across the wind, and foreshortens downwind.
    // The fall's drift has a fixed slope. Use its spare component for the
    // coarse fraction. River spray still carries both wind components.
    vec3 wind=vec3(direction.x,0.,shape.w<1. ? .27*direction.x : direction.z);
    sunlight=0.;
    if(shape.w>=2.) sunlight=lightAt(origin);
    else if(gl_InstanceID<bowCount && direction.z>0.){
      // Bound the full sheared card before taking a shadow comparison.
      vec3 v=origin-cameraPosition;
      float d=length(v),r=.5*length(shape.xy)+length(wind);
      if(abs(-dot(v,sunDir)-.772*d)<.042*d+1.82*r) sunlight=direction.z*lightAt(origin,0.);
    }
    vec3 drift = mat3(viewMatrix) * wind;
    mvPosition.xy += position.xy * shape.xy;
    mvPosition.xyz += drift * position.y;
    mvPosition.x += position.x * abs(drift.x) * (shape.w>=1. ? .18 : 1.);
    // Let a low wisp thin into the pool before the water depth test clips
    // its underside. The local grade below the falls is -0.006 m/m.
    poolClearance = dot(viewMatrix[1].xyz,mvPosition.xyz)+cameraPosition.y+.006*origin.z-direction.y;
    intensity.x *= smoothstep(.3, max(1.6,shape.x*.55), distanceFromEye);
  #elif defined(STREAK) || defined(LEAF)
    // Bend the filament around the local streamline and through the same
    // capillary chop and standing rolls as the water surface.
    vec3 across = vec3(direction.z, 0., -direction.x);
    #ifdef LEAF
      float bend = .035*sin(uv.y*6.1+shape.w*29.);
    #else
      float bend = .26*sin(uv.y*6.1 + shape.w*29. + .52*tick);
    #endif
    vec3 q = origin + across * (position.x + bend)*shape.x + direction * position.y*shape.y;
    q.y += position.z*shape.x;
    float swell = texture2D(waveAtlas, q.xz*vec2(.023,.042)+tick*vec2(-.016,-.034)).b;
    float ripple = texture2D(waveAtlas, q.xz*vec2(.053,.067)+tick*vec2(.013,-.087)).b;
    float energy = smoothstep(.17,.65,current.x)*smoothstep(.48,3.1,current.y)*(.43+.84*swell);
    float roll=energy>.0001?train(q.xz,swell).z*energy:0.;
    q.y += current.z*((.038+.21*current.x)*(swell+ripple-1.) + roll + impactWave(q.xz,tick).z);
    #ifdef SPECTRAL
      vec2 phasePoint=q.xz;
      float crossing=0.,gain=1.;
      #ifdef SHOAL
        vec4 shoal=localShoal(q.xz);
        phasePoint+=windBearing*shoal.x;
        gain=shoal.w;
        crossing=lakeHeight(q.xz);
      #endif
      q.y += (.88*texture2D(windHeight,phasePoint/26.4).r+crossing)*gain*current.z*windForce*(1.-.72*current.x);
    #else
      vec3 waveS,waveC;
      gravityWaves(q.xz,tick,headSea,waveS,waveC);
      q.y += dot(waveS,vec3(.014,.011,.009))*current.z*windForce*(.68+.57*swell)*(1.-.72*current.x);
    #endif
    // Match wakeCoord in the surface shader. Only the immediate hull
    // footprint follows the fractional step since the last solve.
    if (wakeRegion.z>0.) {
      vec2 wake=wakeCoord(q.xz);
      if (max(abs(wake.x),abs(wake.y))<.5)
        q.y += texture2D(wakeMap,.5+wake).r*wakeGain(q.xz)*current.z;
    }
    mvPosition = modelViewMatrix * vec4(q,1.);
  #elif defined(SHEET)
    // Aerated water ejected in ribbons. Shape.y is time since launch.
    // A fresh packet spans the splash. As it tears free, only a short
    // filament near the leading beads retains a continuous surface.
    tearing=vec4(0.);
    bool rail=motor && shape.w<1.;
    float detach=rail ? smoothstep(.016,.102,shape.y) : 0.;
    float t=shape.y*(.02+.98*uv.y+.57*detach*(1.-uv.y));
    vec3 q = origin + direction*t;
    q.y -= 4.905*t*t;
    vec3 across = normalize(vec3(direction.z,.017,-direction.x));
    // The runabout casts a narrow spray fan at each chine.
    if(rail){
      float fan=smoothstep(.002,.085,shape.y*length(direction));
      float u=uv.y, a=shape.w*23.;
      float curl=sin(6.8*u+a);
      float spread=(.38+.27*u+.86*u*(1.-u))*(.21+.79*fan);
      float width=shape.x*spread;
      q+=across*(position.x+.262*curl)*width;
      q.y+=width*(.11+.128*shape.w)*sin(uv.x*3.02+u*5.4+a)*(.21+.79*u);
      intensity.x*=(.33+.66*fan)*(1.-.64*detach);
    }else if(shape.w>=2.){
      // A glancing view through the sheet projects its whole width into
      // a bright line. Let the entrained mist and separate beads carry
      // the silhouette as the projected area of the sheet approaches zero.
      float seed=fract(shape.w);
      float a=21.*shape.w;
      float side=2.*position.x;
      float v=uv.y;
      float jet=length(direction);
      float reach=jet*shape.y;
      float stretch=reach/(.098+shape.x);
      float strain=smoothstep(.62,2.90,stretch);
      // The thin outer sheet slows down first. The fastest beads
      // separate and continue on their own ballistic trajectories.
      t*=1.-(.142+.126*strain)*v*(.5+.5*sin(a*1.01+side*4.59));
      float drag=1.74+.81*strain;
      float decay=exp(-drag*t);
      float travel=(1.-decay)/drag;
      q=origin+direction*travel;
      q.y-=(t-travel)*(9.81/drag);
      vec3 path=direction*decay-vec3(0.,9.81*travel,0.);
      vec3 face=cross(across,path);
      vec3 eye=cameraPosition-q;
      float d2=max(.01,dot(eye,eye));
      float facing=abs(dot(face,eye))*inversesqrt(max(1e-8,dot(face,face)*d2));
      float resolved=smoothstep(.00007,.0017,shape.x*shape.x/d2);
      intensity.x*=1.-.93*resolved*(1.-smoothstep(.047,.39,facing));
      float twist=sin(7.*v+a);
      float spread=(.58+1.18*v+.212*strain*v);
      q+=across*(position.x+.095*twist)*shape.x*spread;
      q.y+=shape.x*(.124+.135*seed)*sin(uv.x*3.14+v*1.67+a)*v;
      tearing=vec4(shape.y,stretch,resolved,reach);
      sunlight=lightAt(q);
    }else{
      float warp = .12*sin(uv.y*7.+shape.w*21.);
      q += across * (position.x+warp) * shape.x * (.71+1.08*uv.y);
      q.y += shape.x*(.09+.14*shape.w)*sin(uv.x*3.14+uv.y*2.1)*uv.y;
    }
    mvPosition = modelViewMatrix * vec4(q,1.);
  #elif defined(DROP)
    // A distant bead stands in for many unresolved glints. Resolve the
    // nearest ones into a narrow highlight with a short, translucent tail.
    if(shape.w<0.) sunlight=lightAt(origin);
    float z = max(.12,distanceFromEye);
    float unit = z / projectionMatrix[1][1];
    float w = max(shape.x,z*(abs(shape.w)>=1. ? .00124 : .00172));
    float excess = max(0.,w-.008*unit);
    float resolved = max(1.-smoothstep(1.2,2.5,z),smoothstep(.008,.022,w/unit));
    // Depth changes shift off-axis beads, especially beside the helmet.
    // The camera pass sees the rock or hull behind this transparent quad.
    vec3 v = mat3(modelViewMatrix) * direction;
    vec3 cameraMotion = mat3(viewMatrix) * eyeSpeed;
    vec2 velocity = v.xy + resolved*((v.z-cameraMotion.z)*mvPosition.xy/z-cameraMotion.xy);
    float speed = length(velocity);
    vec2 along = speed > .0001 ? velocity/speed : vec2(0.,1.);
    w -= excess*excess/w;
    float h = max(w,1.08*min(w,shape.x) + speed*mix(shape.y,min(shape.y,.008),resolved));
    float tail = max(0.,h-.041*unit);
    h -= tail*tail/h;
    mvPosition.xy += vec2(along.y, -along.x) * position.x * w + along * position.y * h;
    intensity.x *= min(1.,shape.x*1.56/w)*smoothstep(.12,.95,distanceFromEye);
    // Dilute the highlight over its swept length. Light falls toward
    // the opposite edge of a clear drop, leaving the background visible.
    intensity.x *= mix(1.,.43+.34*w/h,resolved);
    optics = vec2(resolved,dot((mat3(viewMatrix)*sunDir).xy,vec2(along.y,-along.x)));
  #endif
  gl_Position = projectionMatrix * mvPosition;
  #ifdef PLUME
    clipPos = gl_Position;
    // Interpolate the numerator, never the angle between opposite corners.
    if(gl_InstanceID<bowCount) clipPos.z=-dot(mvPosition.xyz,mat3(viewMatrix)*sunDir);
  #endif
  #include <fog_vertex>
}`

const particleFragment = /* glsl */ `
#include <fog_pars_fragment>
uniform sampler2D density;
uniform float tick;
varying vec2 st;
varying vec2 intensity;
#ifdef SHEET
  varying vec4 tearing;
#endif
varying float backlight;
#if defined(SHEET) || defined(DROP) || defined(STREAK) || defined(PLUME)
  uniform vec3 sprayLight;
#endif
#if defined(PLUME) || defined(DROP) || defined(SHEET)
  varying float sunlight;
#endif
#ifdef SHEET
  uniform bool motor;
#endif
#ifdef DROP
  varying vec2 optics;
#endif
#ifdef PLUME
  ${bowFragment}
  uniform vec2 nearFar;
  uniform sampler2D depthTex;
  uniform float terrainScale;
  varying vec4 clipPos;
  varying float poolClearance;
#endif
#if defined(STREAK) || defined(SHEET)
  uniform sampler2D waveAtlas;
#endif
void main(){
  float seed = intensity.y;
  float opacity = intensity.x;
  vec2 p = st*2. - 1.;
  float r = max(0., 1. - dot(p,p));
  vec3 col;
  #ifdef PLUME
    bool fine = seed >= 2.;
    bool shattered = seed >= 1.;
    seed = fract(seed);
    vec2 advect = vec2(seed*3.31 + tick*.013, seed*.75 - tick*.049);
    float cloud = texture2D(density, st*vec2(.79,.5)+advect).r;
    vec2 detail = shattered ? vec2(3.72,2.26) : vec2(1.9,1.31);
    float grain = texture2D(density, st*detail-advect*.68 + vec2(cloud*.22,0.)).r;
    float vapor = smoothstep(.32,.75,cloud*.67 + grain*.33 - (1.-r)*.11);
    if (shattered) vapor = smoothstep(.435,.687,.38*cloud+.62*grain-.09*(1.-r));
    opacity *= smoothstep(0.,.85,r)*vapor;
    // Soft contact with the opaque terrain, notably plunge-pool boulders.
    vec2 projected=clipPos.xy/clipPos.w*.5+.5;
    projected.y=1.+(projected.y-1.)*terrainScale;
    float d = texture2D(depthTex,projected).r;
    float bed = nearFar.x*nearFar.y / (nearFar.y - d*(nearFar.y-nearFar.x));
    opacity *= smoothstep(.0,shattered ? .14 : .71,bed - clipPos.w);
    if (!shattered) opacity *= smoothstep(-.028,.33,poolClearance);
    float scatter = clamp(.12+cloud*.41+p.y*.13+backlight*.19+.18*(1.-vapor),0.,1.);
    col = mix(vec3(.24,.335,.40),vec3(1.28,1.32,1.38),scatter);
    if (shattered) col = mix(vec3(.41,.53,.61),vec3(1.48,1.59,1.65),.31*backlight+.68*grain);
    if(bowCount>0 && !shattered && sunlight>0. && opacity>0.){
      // Invert the jittered lens at this fragment. The eye ray is the same
      // through every layer, even as wind shears a packet across the view.
      vec2 xy=(clipPos.xy+clipPos.w*bowLens.zw)*bowLens.xy;
      float mu=clipPos.z*inversesqrt(dot(xy,xy)+clipPos.w*clipPos.w);
      col+=sunlight*primaryBow(mu,scatter);
    }
    if (fine) {
      // Unresolved drops scatter a narrow lobe into the light. Normal
      // alpha blending lets a shadowed tuft darken the white foam.
      float lobe=backlight*backlight*backlight;
      vec3 beam=vec3(.44,.48,.45)+vec3(2.18,2.11,1.94)*lobe;
      col=vec3(.083,.113,.137)+sprayLight*sunlight*beam*(.48+.79*grain);
      opacity*=.58+.56*grain;
    }
  #elif defined(SHEET)
    // The curling edge of a breaking wave transmits a thin band of light.
    // Hull sheets use the original lower range of the seed.
    bool rapid=seed>=2.;
    float edge = max(0.,seed-(rapid?2.:1.));
    seed = fract(seed);
    vec2 q = st*vec2(.83,.71) + vec2(seed*4.5,seed);
    if(rapid){
      // The leading parcel keeps its texture as new rows leave the root.
      // Stretch coordinates across the widening fan, keeping a fine tip.
      q=vec2(1.31*p.x*(.71+.36*st.y),1.34*tearing.w*(1.-st.y));
      q+=vec2(seed*5.18,seed*3.64);
    }
    float veil=texture2D(density,q).r;
    vec4 chips=texture2D(waveAtlas,q*vec2(.86,1.74)+veil*.19);
    float spray = smoothstep(.36,.76,veil*.54+chips.b*.61-st.y*.09);

    if(rapid){
      float u=st.y;
      float resolve=tearing.z;
      float strain=smoothstep(.672,3.15,tearing.y);
      float age=smoothstep(.024,.198,tearing.x);
      float open=(.62*strain+.38*age)*(.21+.76*u);
      float seam=abs((chips.r-.5)+.71*(chips.g-.5));
      float column=abs(p.x+.46*(chips.b-.5)-.64*(chips.r-.5)+.24*(chips.g-.5));
      float span=(1.-smoothstep(.49,.98,column))*(1.-smoothstep(.863,.99,abs(p.x)));
      float scallop=1.-smoothstep(.70,.964,u+.179*(.5-chips.r)+.174*(.55-veil)+.189*(column*column-.132));
      float edges=smoothstep(.015,.158,u)*scallop*(1.-smoothstep(.869,.986,u));
      float mass=.31*veil+.39*chips.b+.30*chips.g;
      float torn=mass+.37*(seam-.27)+.71*(chips.a-.45);
      float fragments=smoothstep(.171,.539,torn-.414*open);
      float air=mix(.645,1.,open)*resolve;
      float lace=mix(.43+.59*spray,fragments,air);
      float film=span*edges*lace;
      opacity*=film*(1.-.66*open);
      float beam=(.32+.68*backlight)*sunlight;
      float rim=smoothstep(.28,.85,torn);
      col=mix(vec3(.17,.264,.349),vec3(.79,.902,.984),.47*rim+.46*spray);
      col*=sprayLight*(vec3(.29,.46,.58)+beam*(.95+1.1*rim));
      float glint=seam*seam;
      col+=beam*glint*glint*3.11;
    }else{
      float fray=smoothstep(.18,.79,1.-abs(p.x+.63*(chips.r-.5)));
      opacity*=(.25+.75*spray)*fray*smoothstep(.0,.27,r);
      col=mix(vec3(.34,.48,.58),vec3(1.49,1.61,1.66),.64*spray+.36*backlight);
      col+=.92*edge*backlight*fray*spray;
    }
    if(motor && intensity.y<1.) {
      // Uneven entrainment tears holes along the two moving margins. Both
      // channels are already sampled. Keep the holes in material space.
      float core=smoothstep(.11,.73,r+.68*(chips.g-.5)+.33*(veil-.5));
      float pore=.39*veil+.29*chips.b+.32*(1.-chips.a);
      float torn=smoothstep(.38,.68,pore-.12*st.y+.18*(chips.r-.5));
      opacity*=(.18+.805*core)*(.11+.74*torn);
      col*=(.77+.25*spray)*sprayLight;
    }
  #elif defined(LEAF)
    float rib = 1. - smoothstep(.02,.11,abs(p.x));
    float flecks = texture2D(density,st+seed).r;
    col = mix(vec3(.116,.127,.029),vec3(.38,.135,.026),seed);
    col *= .54+.65*flecks+.36*rib+.26*p.x+.23*backlight;
  #elif defined(STREAK)
    // Drifting rafts have a thin continuous spine, a broken rim of small
    // bubbles, and clear holes in the middle where larger bubbles collapse.
    // Wakes use the upper seed interval in the STREAK and DROP buffers.
    bool rail=seed>=1.;
    seed=fract(seed);
    vec2 q = st*vec2(.42,1.52)*(rail?.83:1.) + vec2(seed*3.,seed+.024*tick);
    float veil = texture2D(density,q).r;
    vec4 cells = texture2D(waveAtlas,q*vec2(.83,1.56) + vec2(.064*veil,seed)).rgba;
    float edge = 1.-smoothstep(.025,.32,cells.a);
    float spine = 1.-smoothstep(.02,.47,abs(p.x+.61*(veil-.5)+.31*(cells.r-.5)));
    float flecks = smoothstep(.39,.75,veil*.58+cells.b*.5+edge*.17);
    float fade = (1.-smoothstep(.17,.96,abs(p.y))) * (1.-smoothstep(.32,.96,abs(p.x)));
    col = mix(vec3(.26,.39,.45),vec3(.97,1.06,1.12),.26*edge+.59*flecks+.15*backlight);
    if(rail){
      // Fresh spray lands in clusters around bubbles, leaving much of
      // the surface reflective. Reserve the highlights for those rims.
      float pores=smoothstep(.29,.62,.42*veil+.36*cells.b+.29*edge+.037*spine);
      float crest=smoothstep(.34,.66,.47*veil+.34*cells.b+.081*spine+.23*edge);
      opacity*=fade*(.074*spine+pores*(.33+.64*crest));
      col*=(.71+.54*crest)*sprayLight;
    }else{
      opacity*=fade*(.18*spine+.82*flecks)*smoothstep(.32,.61,veil+.12*edge);
      // Dissolve resolved trails into chains of bubble rims.
      float detail=smoothstep(.12,.38,gl_FragCoord.w);
      float bubble=smoothstep(.29,.68,.30*spine+.47*edge+.23*cells.g);
      opacity*=mix(1.,.12+.88*bubble,detail);
    }
  #elif defined(DROP)
    bool impact=seed<0.;
    bool rail=seed>=1.;
    seed=fract(abs(seed));
    float rim = smoothstep(.19,.84,p.x+p.y*.36);
    col = mix(vec3(.35,.51,.62),vec3(1.58,1.72,1.78),.33*seed+.21*rim+.43*backlight);
    float glint = 1.-smoothstep(.0,.49,abs(p.x-.50*optics.y));
    col *= 1.+optics.x*glint*(.36+.94*backlight);
    opacity *= mix(smoothstep(.02,.88,r),r*r*(.57+.61*glint),optics.x);
    if(rail)col*=sprayLight;
    if(impact) {
      // Only a portion of the drop catches the small solar highlight.
      // The shaded rim reflects the darker land under a breaking wave.
      float flare=backlight*backlight*glint;
      col=col*vec3(.168,.207,.24)+sprayLight*sunlight*col*(.57+1.62*flare);
      if(intensity.y< -1.) col+=sprayLight*sunlight*(.81+1.72*flare);
    }
  #endif
  #if defined(STREAK) || defined(LEAF) || defined(SHEET)
    // The pressure field already carries the wash at the glass. A long
    // sliver of foam crossing the port would cover the entire horizon.
    // Fade by per-fragment eye depth so one corner cannot fill the lens.
    opacity *= 1.-smoothstep(.82,2.74,gl_FragCoord.w);
  #endif
  gl_FragColor = vec4(col, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`

function particles(group, uniforms, kind, count, order, bow) {
  const quad = new THREE.InstancedBufferGeometry()
  const leaf = kind === 'LEAF', streak = kind === 'STREAK' || leaf, stride = streak ? 13 : 10
  const rows = leaf ? 10 : streak || kind==='SHEET' ? 4 : 1, pos = [], uv = [], index = []
  const girth = [.029,.034,.28,.35,.327,.45,.413,.5,.33,.235,0]
  for (let j=0; j<=rows; j++) {
    const v = j/rows, columns = leaf ? 3 : 2
    for (let k=0;k<columns;k++) {
      const u=k/(columns-1), i=j*columns+k
      const curl=leaf ? .09*Math.abs(u-.5)+.34*(v-.35)**2 : 0
      pos.push((2*u-1)*(leaf?girth[j]:.5),v-.5,curl)
      uv.push(u,v)
      if (j<rows && k<columns-1) index.push(i,i+1,i+columns+1,i+columns+1,i+columns,i)
    }
  }
  if(kind === 'PLUME') {
    // Opacity is zero outside the unit circle in 2*uv-1. Cut the
    // four empty corners, padding the tangent by about .001 UV.
    // Shear, eye depth and clearance are affine across each card.
    const e=.208
    for(const [x,y] of [[-.5,-e],[-e,-.5],[e,-.5],[.5,-e],[.5,e],[e,.5],[-e,.5],[-.5,e]]) {
      pos.push(x,y,0)
      uv.push(x+.5,y+.5)
    }
    index.push(4,5,6, 4,6,11, 11,6,7, 11,7,10, 10,7,8, 10,8,9)
  }
  quad.setIndex(index)
  quad.setAttribute('position', new THREE.Float32BufferAttribute(pos,3))
  quad.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2))
  quad.instanceCount = count
  const data = new Float32Array(count * stride)
  const instance = new THREE.InstancedInterleavedBuffer(data, stride)
  instance.setUsage(THREE.DynamicDrawUsage)
  quad.setAttribute('origin', new THREE.InterleavedBufferAttribute(instance, 3, 0))
  quad.setAttribute('direction', new THREE.InterleavedBufferAttribute(instance, 3, 3))
  quad.setAttribute('shape', new THREE.InterleavedBufferAttribute(instance, 4, 6))
  if (streak) quad.setAttribute('current', new THREE.InterleavedBufferAttribute(instance,3,10))
  const material = new THREE.ShaderMaterial({
    vertexShader: particleVertex,
    fragmentShader: particleFragment,
    defines: { [kind]: 1, SPRAY_SHADOW: !!uniforms.sprayMatrix, SPECTRAL: !!uniforms.windHeight.value, SHOAL: !!uniforms.shoalMap.value },
    uniforms, fog: true, transparent: true, depthWrite: false,
    // Keep the underlying water face ID in alpha for split shots.
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, blendEquationAlpha: THREE.AddEquation,
    side: streak || kind === 'SHEET' ? THREE.DoubleSide : THREE.FrontSide,
    forceSinglePass: true
  })
  const mesh = new THREE.Mesh(quad, material)
  if(kind === 'PLUME') {
    // For small puffs the two original triangles are cheaper. Switch
    // when a two-metre billow at the main impact spans about 42 pixels.
    quad.setDrawRange(0,6)
    mesh.onBeforeRender = (renderer, _scene, camera) => {
      bow.prepare(camera)
      const reach = renderer.domElement.height * camera.projectionMatrix.elements[5] / 42
      const trim = camera.position.distanceToSquared(fallImpacts[0]) < reach*reach
      quad.setDrawRange(trim ? 6 : 0,trim ? 18 : 6)
    }
  }
  mesh.name = kind
  mesh.renderOrder = order
  mesh.frustumCulled = false
  group.add(mesh)
  return {
    mesh,
    upload(count) {
      quad.instanceCount = count
      instance.clearUpdateRanges()
      if (count) {
        instance.addUpdateRange(0, count * stride)
        instance.needsUpdate = true
      }
    },
    put(i, x, y, z, dx, dy, dz, w, h, opacity, seed, turbulence, speed) {
      i *= stride
      data[i++] = x; data[i++] = y; data[i++] = z
      data[i++] = dx; data[i++] = dy; data[i++] = dz
      data[i++] = w; data[i++] = h; data[i++] = opacity; data[i++] = seed
      if (streak) {
        data[i++] = turbulence; data[i++] = speed
        data[i] = shoreline(x,z)
      }
    }
  }
}

// Two small raptors circling in a thermal. The wrists and wingtips can flex
// independently during the short burst of flaps between gliding turns.
function raptors(group) {
  const mat = new THREE.MeshBasicMaterial({ color: 0x3d3733, side: THREE.DoubleSide })
  const birds = []
  for (let i = 0; i < 2; i++) {
    const body = new THREE.Group()
    const geo = new THREE.BufferGeometry()
    const pos = new THREE.Float32BufferAttribute([
      0,0,.42, -.11,0,.12, -.12,0,-.42, .12,0,-.42, .11,0,.12,
      -.54,.07,.18, -.58,.07,-.10, -1.03,.07,-.11,
      .54,.07,.18, .58,.07,-.10, 1.03,.07,-.11
    ], 3)
    geo.setAttribute('position', pos)
    geo.setIndex([0,1,4,1,2,4,4,2,3, 1,5,2,2,5,6,5,6,7, 4,8,3,3,8,9,8,9,10])
    body.add(new THREE.Mesh(geo, mat))
    body.scale.setScalar(.82 - i * .16)
    group.add(body)
    birds.push({body, pos})
  }
  return time => {
    for (let i = 0; i < birds.length; i++) {
      const {body, pos} = birds[i]
      const a = time * (.14 + .031 * i) + i * .49
      const r = 42 - i*9
      body.position.set(-2+r*Math.sin(a), 32 - 4*i + 3.1*Math.cos(.59*a), -83+r*Math.cos(a))
      body.rotation.set(.035 * Math.cos(a), a + Math.PI*.5, .28 * Math.cos(a * .82), 'YXZ')
      const burst = smooth(.65, .98, Math.sin(.63*time+3.42*i))
      for (const j of [5,8]) {
        pos.setY(j, .075 + .19*burst*Math.cos(time*13))
        pos.setY(j+1, pos.getY(j))
        pos.setY(j+2, .02 + .49*burst*Math.cos(time*13-.59))
      }
      pos.needsUpdate = true
    }
  }
}

export function createEffects(ctx) {
  const { scene, camera, params, sim, low, refraction } = ctx
  const group = new THREE.Group()
  group.name = 'Mist, spray & wildlife'
  scene.add(group)
  const spindrift=makeSpindrift(ctx,group)
  const propellerAir=createPropellerAir(ctx)
  group.add(propellerAir.group)
  const random = rand(7223267)
  const sun=scene.children.find(obj=>obj.isDirectionalLight&&obj.castShadow)
  const shadow=sun?.shadow
  const bow=createSprayBow(ctx,sun)
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    ...bow.uniforms,
    tick: { value: 0 },
    eyeSpeed: { value: new THREE.Vector3() },
    sprayLight: { value: new THREE.Vector3(1,1,1) },
    ...ctx.water?.lake?.uniforms,
    wavePackets: ctx.water?.packetUniform,
    discharge: ctx.water?.discharge ?? {value:1},
    wakeMap: ctx.water?.wakeMap,
    wakeRegion: ctx.water?.wakeRegion,
    wakeResidual: ctx.water?.wakeResidual ?? { value:new THREE.Vector4(0,0,1,0) },
    hullPose: ctx.water?.hullPose ?? { value:new THREE.Vector4() },
    motor: ctx.water?.motor,
    sunDir: { value: ctx.sunDir },
    windForce: { value:1 },
    waveAtlas: { value: ctx.water?.atlas },
    windHeight: { value: ctx.water?.wind?.height },
    shoalMap: { value: ctx.water?.shoal?.atlas },
    headSea: ctx.water?.headSea ?? {value:1},
    nearFar: { value: new THREE.Vector2(camera.near, camera.far) },
    density: { value: densityTexture() },
    terrainScale:refraction.terrainScale??{value:1},
    depthTex: { value: refraction.depthTexture }
  }
  if(shadow&&ctx.sunDepth){
    uniforms.sprayMatrix={value:shadow.matrix}
    uniforms.sprayDepth=ctx.sunDepth
  }
  const nMist = low ? 152 : 265
  const chineSpray=createChine(ctx,group,uniforms.density)
  const nBank = low ? 294 : 562, nBasin = low ? 128 : 284, nHull = low ? 16 : 28
  const nFoam = low ? 724 : 1520, nLeaves = low ? 32 : 55
  const nPaddle = 48, nWake = low ? 53 : 84
  // Both craft share these draw buffers. The larger surface area of the
  // runabout needs a higher emission rate only while it is on the lake.
  const nMotor = low ? 56 : 96, nMotorWake = low ? 110 : 172
  const nFans = nBank+nBasin+nMotor, nBeads = 9
  // One additional fine wisp for alternating impact slots. Spills use
  // their original slot because they have no rock-skirt particle.
  const mist = particles(group, uniforms, 'PLUME', nMist+nBank+(nBank>>1), 13, bow)
  const flecks=low?1:3
  const capacity = nFans*nBeads+nPaddle+nBank*flecks
  const drops = particles(group, uniforms, 'DROP', capacity, 14)
  const sheets = particles(group, uniforms, 'SHEET', nFans, 12)
  const foam = particles(group, uniforms, 'STREAK', nFoam+nMotorWake, 11)
  const leaves = particles(group, uniforms, 'LEAF', nLeaves, 11)
  const birds = raptors(group)
  const sample = {}
  // Synthetic foam, leaves and spray follow the rendered current and
  // take their wave height from that same moment.
  const particle = sim.sampleParticle ?? ((x,z,out) => sim.sample(x,z,out,true))
  const sampleSurface = (x,z) => particle(x,z,sample)
  const sampleDrift = (x,z) => particle(x,z,sample,true)
  const forward = new THREE.Vector3(), eye = new THREE.Vector3(), rotation = new THREE.Quaternion()
  // Compact the draw buffers in place. Tiny droplets behind the camera or
  // beyond the useful viewing distance do not need an instance on the GPU.
  function visible(x, y, z, range) {
    const dx = x-eye.x, dy = y-eye.y, dz = z-eye.z
    return dx*dx + dy*dy + dz*dz < range*range &&
      dx*forward.x + dy*forward.y + dz*forward.z > -6
  }

  // One roll sample per fan at launch. After that each drop follows its
  // own ballistic path. CPU-only simulations can omit the wave renderer.
  const crestAt = ctx.water?.crestAt ?? (()=>0)
  const surfaceAt = ctx.water?.surfaceAt ?? crestAt

  // Hydraulic waves are relative to the local stage. The latter is
  // interpolated between ticks for rendering, including at the bore front.
  let surging=false, footShift=0, takeoff
  const stage = z => sim.stage?.(z) ?? sim.rise?.(z) ?? 0
  const grade = z => stage(z+.5)-stage(z-.5)

  // Sample the rotated ellipsoid's waterline, including its surface normal.
  // The upstream face sheds spray and both shoulders feed the wake.
  const sites = [], breaking = [], lee = []
  for (const r of rocks) {
    if (r.z < -158 || r.z > 152 || r.rx < .38 || r.y + r.ry < level(r.z) - .05) continue
    if (Math.abs(r.x - center(r.z)) > width(r.z) * .98 || (r.z > LIP - 1 && r.z < TOE)) continue
    const s = Math.sin(r.rot), c = Math.cos(r.rot)
    const section = Math.sqrt(1 - Math.min(.85, ((level(r.z)-r.y)/r.ry)**2))
    for (let i = -5; i <= 5; i++) {
      const ux = Math.sin(i*.39), uz = -Math.cos(i*.39)
      const a = (c*ux-s*uz)/r.rx, b = (s*ux+c*uz)/r.rz
      const d = section / Math.hypot(a,b) + .09
      const x = r.x + ux*d, z = r.z + uz*d
      if (Math.abs(x - center(z)) < width(z) * .99) {
        const len = Math.hypot(a/r.rx,b/r.rz)
        const site = { x, z, ux:(c*a/r.rx+s*b/r.rz)/len, uz:(c*b/r.rz-s*a/r.rx)/len }
        sites.push(site)
        if (rapids(z)>.21) {
          site.rock=r
          site.section=section
          sim.sample(x+site.ux*.17,z+site.uz*.17,sample)
          const weight = smooth(.03,.3,sample.depth)*smooth(.55,4.2,Math.hypot(sample.vx,sample.vz))
          // Keep a small chance of spray even at a low-flow site so rising
          // discharge can reactivate it later.
          const count = 1 + Math.round(weight*Math.min(5,r.rx*4)*(Math.abs(i)>=3?1.8:1))
          for (let j=0; j<count; j++) breaking.push(site)
        }
        if (Math.abs(i) === 4 && (r.z > TOE+.3 || r.z < LIP-6)) {
          const tailZ = z + r.rz*.36
          if (Math.abs(x-center(tailZ)) < width(tailZ)*.94) {
            const source = {x,z:tailZ,ux,scale:Math.min(r.rx,1.6)}
            lee.push(source)
            if (r.rx>.85) lee.push(source)
          }
        }
      }
    }
  }
  function pool(n) {
    return Array.from({ length:n }, () => ({
      age:0, life:0, x:0, y:0, z:0, vx:0, vy:0, vz:0, size:0, alpha:0, seed:0, spin:0, phase:0, curl:0
    }))
  }
  const vapor = pool(nMist), fans = pool(nFans), flakes = pool(nFoam)
  const bladeSpray = pool(nPaddle), raft = pool(nMotorWake), litter = pool(nLeaves)
  for(let i=0;i<nFans;i++)fans[i].wind=0
  for(const p of raft){p.driftX=0;p.driftZ=0}
  const impacts = [], toes = []
  for (const hit of fallImpacts) {
    const ledge = hit.y>2
    // The two right-hand branches hit shallower shelves, ejecting a
    // larger proportion of their flow than the deep central plunge pool.
    const aeration = ledge ? 3 : hit.x>3 ? 10.5 : hit.x>0 ? 6 : hit===fallImpacts[1] ? 6.4 : 3.6
    const weight = Math.ceil(hit.strength*hit.rx*aeration)
    for (let i=0;i<weight;i++) {
      impacts.push(hit)
      if (!ledge) toes.push(hit)
    }
  }

  // The fall has separate impact zones, including one partway up the face.
  // A short ballistic burst feeds a veil of small drops. Air drag rapidly
  // removes the latter's launch momentum, then a common gust carries it.
  function plumes(dt, time, flow, init) {
    let n = 0
    const wind = (params.wind ?? 1) * (.91+.64*noise(.51,time*.46))
    for (let i = 0; i < nMist; i++) {
      const p = vapor[i], spray = i<nMist*.56, skim = i>nMist*.84
      p.age += dt
      if (p.age >= p.life) {
        const hit = impacts[(random()*impacts.length)|0]
        const ledge = hit.y>2, scale = .52+.48*hit.strength
        p.life = ledge ? .49+.5*random() : spray ? .68+random()*.62 :
          skim ? 1.5+random()*1.7 : 1.94+random()*2.42
        p.age = init ? random()*p.life : random()*dt
        const dx = random()*2-1
        p.x = hit.x + dx*hit.rx*(ledge ? .65 : 1)
        p.z = hit.z + hit.rz*((ledge ? .54 : .17)+random()*.86)*Math.sqrt(1-dx*dx)
        if (surging && !ledge) p.z+=footShift
        p.y = hit.y + .055
        p.vx = (dx*2.55 + (random()-.5)*1.92)*scale*(ledge?.51:1)
        p.vz = (ledge ? 1.82 : skim ? 6.76 : 3.45)*(.46+.96*random())*scale
        p.vy = (ledge ? 2.93 : skim ? .63 : spray ? 4.22 : 2.47)*(.56+random())*scale
        p.seed = random()
        p.phase = random()*TAU
        p.spin = (random()-.5)*1.6
        p.size = (ledge ? 1.74 : spray ? 1.63 : skim ? 3.7 : 3.48)*(.53+.96*random())*scale
        p.alpha = (ledge ? .385 : spray ? .48 : skim ? .07 : .164)*(.69+random()*.48)*(low ? 1.5 : 1)
        if (hit.strength>.8) {
          // Consecutive impact packets lift different parts of the curtain.
          // This avoids a level wall of white across the whole plunge.
          const packet = noise(.68*p.x,.95*time)
          p.vy *= .94+.27*packet+.12*dx
          p.alpha *= (spray ? .53 : .75)*(1+.26*packet)
        }
        // Both contacts on the western chute turn the spray away from
        // the cliff. Tight spray at the shelf leaves the stream visible.
        p.curl = skim && !ledge ? .085+.23*p.seed : 0
        if (hit===fallImpacts[5]) {
          p.vx = .74+.48*p.vx
          p.vz += .74
          p.vy *= .73
          p.size *= .71
        } else if (hit===fallImpacts[1]) {
          p.curl *= .42
          p.vx = 1.46+.53*p.vx
          p.vz *= 1.14
          p.vy *= .91
          p.size *= .75
          p.life *= .87
        } else if (hit===fallImpacts[4]) {
          p.vx = .67*p.vx-.87
          p.vz += .42-.66*dx
          p.z -= .64*dx
        }
      }
      const t = p.age / p.life
      const airTime = p.age/(1 + p.age*(spray ? .97 : .65))
      const gust = noise(p.x*.16-.26*time,.47*time-.13*p.z)
      const shear = (wind + .76*gust)*(p.age-airTime)
      const angle = (skim ? 4.4+1.7*p.spin : 3.92)*t + .41*p.seed
      const x = p.x + p.vx*airTime + shear - p.curl*Math.sin(angle)
      const y = p.y + p.vy*airTime*Math.min(1.25,flow) - (spray ? .84 : skim ? .086 : .26)*p.age
          + (.065+.14*t)*Math.sin(p.phase + p.spin*p.age) + .57*p.curl*(1-Math.cos(angle))
      const z = p.z + p.vz*airTime + .51*shear
      const rise = surging && p.y<2 ? stage(z) : 0
      if (!visible(x,y+rise,z,220)) continue
      const w = p.size * (.65 + t*(skim ? 1.12 : 1.41))
      const h = w*(p.y>2 ? .88 : skim ? .28 : spray ? .98 : .53)
      const tilt = h*(p.spin*.32+.17*wind+.41*gust-.71*p.curl*Math.cos(angle))
      const dissolve = smooth(.02,.18,t)*(1-smooth(.21,1,t))
      const alpha = p.alpha*dissolve*flow*(.97+.37*gust)
      if (alpha>.006) {
        // Short ballistic packets carry coarse drops throughout. In the
        // longer-lived mist they settle through one packet height. The
        // slip fit follows a 1.5 mm drop with quadratic drag to 1.2 s.
        const a=p.age*p.age
        const coarse=spray||p.y>2 ? 1 : 1-smooth(.5*h,h,4.905*a/(1+.35*a))
        mist.put(n++,x,y+rise,z,tilt,rise,coarse,w,h,alpha,p.seed)
      }
    }
    bow.packets=n
    return n
  }

  // Release a brief, torn sheet at each collision. The water slides along
  // the boulder and a fraction of the incident momentum redirects upward.
  // Beads leave its lip at related velocities and separate under gravity.
  const sprayRng = rand(27338)
  const spillRng = rand(365362)
  // A fan has a narrow core and a few escaping droplets. Precompute the
  // spread in the launch frame, then turn it with each rock's deflection.
  const beads = Array.from({length:64*nBeads}, () => {
    const side=sprayRng()-.5, push=sprayRng()-.5, lift=.68+sprayRng()*.52
    const size=.005+.017*sprayRng()**1.5, seed=sprayRng(), delay=sprayRng()*.036
    // Effective diameter is a tenth of the unresolved packet size plus
    // 0.1 mm. Use 3 Cd rho_air / (4 rho_water) ≈ 0.000396.
    return {side,push,lift,size,seed,delay,drag:.00396/(size+.001),
      spread:side*(.32+.76*seed**3),reach:1+.39*push}
  })
  // Reuse a bank-spray slot only where a high roller pitches forward.
  // Sample down the actual flow direction so cross-channel and reversed
  // currents shed droplets from the leading edge too.
  function spill(p,dt,init) {
    const z=30+48*spillRng(), x=center(z)+(spillRng()-.5)*1.52*width(z)
    if (!visible(x,level(z),z,46)) return false
    sampleSurface(x,z)
    const speed=Math.hypot(sample.vx,sample.vz)
    if (speed<3 || sample.depth<.115 || sample.turbulence<.47) return false
    const lift=crestAt(x,z,sample,0,1)
    if (sample.wave+lift<.069) return false
    const ux=sample.vx/speed, uz=sample.vz/speed
    const drop=lift-crestAt(x+.32*ux,z+.32*uz,sample,0,1)
    if (drop<.035) return false
    const curl=smooth(.025,.12,drop)
    const speedOut=Math.min(4.32,.79+.43*speed)
    const side=(spillRng()-.5)*1.08
    p.seed=spillRng()
    p.phase=((spillRng()*64)|0)*nBeads
    p.x=x
    p.z=z
    p.y=level(z)+sample.wave+lift+.025
    p.vx=ux*speedOut-uz*side
    p.vz=uz*speedOut+ux*side
    p.vy=.97+.93*curl+.39*p.seed
    p.alpha=.42+.49*curl
    p.size=.19+.21*spillRng()
    p.life=.034+p.vy*.216
    p.age=spillRng()*(init?p.life:dt)
    return true
  }
  function launch(p,basin,flow,dt,init) {
    p.seed = sprayRng()
    p.phase = ((sprayRng()*64)|0)*nBeads
    if (basin) {
      const hit = impacts[(sprayRng()*impacts.length)|0]
      const dx = 2*sprayRng()-1, scale=.62+.38*hit.strength
      p.x = hit.x + hit.rx*dx*(hit.y>2 ? .67 : 1)
      p.z = hit.z + hit.rz*((hit.y>2 ? .64 : .26)+.77*sprayRng())*Math.sqrt(1-dx*dx)
      if (surging && hit.y<2) p.z+=footShift
      p.y = hit.y
      p.vx = (dx*2.46 + 2.9*(sprayRng()-.5))*scale
      p.vz = (1.25+3.3*sprayRng())*scale
      p.vy = (1.75+4.25*sprayRng()**1.48)*scale*Math.min(1.18,flow)*(hit.y>2?.78:1)
      p.alpha = (.51+.39*p.seed)*scale
      // The two outside jets turn back into the channel on impact.
      if (hit===fallImpacts[5] || hit===fallImpacts[1]) {
        p.vx = .47*p.vx+(hit.y>2 ? 1.12 : 1.65)
        p.vz *= 1.08
        p.vy *= hit.y>2 ? .62 : .93
      } else if (hit.y<2 && hit.x>0) {
        if (hit===fallImpacts[4]) p.z -= .64*dx
        p.vx -= hit.x>3 ? 1.19 : .74
        p.vz *= 1.19
        p.vy *= 1.12
        p.alpha *= 1.17
      }
    } else {
      const site = breaking[(sprayRng()*breaking.length)|0]
      const { ux, uz } = site
      const offset = .067+sprayRng()*.38, tangent = .46*(sprayRng()-.5)
      p.x = site.x+ux*offset-uz*tangent
      p.z = site.z+uz*offset+ux*tangent
      let cover=0
      if (surging) {
        // The wetted outline retreats toward the crown of a rounded
        // boulder. A drowned boulder sheds a boil rather than a tall fan.
        const r=site.rock, lift=stage(r.z)
        if (lift>0) {
          const dy=level(r.z)+lift-r.y
          const section=Math.sqrt(Math.max(.04,1-(dy/r.ry)**2))
          const change=section/site.section-1
          p.x+=(site.x-r.x)*change
          p.z+=(site.z-r.z)*change
          cover=smooth(.05,.53,dy-r.ry)
        }
      }
      sampleSurface(p.x,p.z)
      const speed = Math.hypot(sample.vx,sample.vz)
      const along = -uz*sample.vx+ux*sample.vz
      const impact = Math.max(0,-ux*sample.vx-uz*sample.vz)
      const stress = smooth(.025,.33,sample.depth)*smooth(1.47,4.8,speed)
        * smooth(.23,.79,sample.foam+.29*sample.turbulence)
      const taper = shoreline(p.x,p.z)
      const lift = crestAt(p.x,p.z,sample,0,taper)
      // The spray fan takes a quarter second or less to tear away.
      // Predict its root velocity from the same sample at takeoff.
      p.rootRate = !init && stress>.04 ? 4*(crestAt(p.x,p.z,sample,.25,taper)-lift) : 0
      p.skim = 1-impact/Math.max(1,speed)
      const breaker = smooth(-.091,.102,lift)
      p.y = level(p.z)+sample.wave+lift+.012
      const deflect = Math.min(2.3,.16+.29*impact+.25*p.seed)
      p.vx = ux*deflect - uz*along*.61
      p.vz = uz*deflect + ux*along*.61 + sample.vz*.16
      p.vy = Math.min(4.1,(.68+.28*speed+.22*impact)*(.48+.42*sprayRng()+.52*breaker))
      p.alpha = stress*(.39+.61*breaker)*(.89+.11*p.seed)
      if (surging) {
        const excess=sample.extra ?? sim.extra?.(p.z) ?? 0
        const pulse=smooth(0,1.6,excess/Math.max(12,60*params.flow))
        p.vy*=(1+.23*pulse)*(1-.43*cover)
        p.alpha=Math.min(1,p.alpha*(1+.42*pulse)*(1-.72*cover))
      }
    }
    p.life = .041+p.vy*.239
    p.age = init ? sprayRng()*p.life : sprayRng()*dt
    p.size = .19+.39*sprayRng()
  }

  // Local coordinates of the cedar runabout's wetted chine. The forward
  // contact retreats toward midships as the hull begins to plane.
  function chine(z) {
    if (z< -1) return .59+.1*(z+2)
    if (z<0) return .72+.03*z
    if (z<.8) return .72-.06*(z/.8)**2
    if (z<1.3) return .66-.32*(z-.8)
    return .5-.46*(z-1.3)
  }
  let lastElapsed = -1, lastX = 0, lastZ = 0, lastYaw = 0, lastHull = null
  const drive = {}
  function readDrive(game,dt,fresh) {
    const { position,rotation } = game.boat
    const speed = Math.max(0,game.speed)
    const moving = !fresh && dt>0
    drive.fx = Math.sin(rotation.y)
    drive.fz = Math.cos(rotation.y)
    drive.vx = moving ? (position.x-lastX)/dt : speed*drive.fx
    drive.vz = moving ? (position.z-lastZ)/dt : speed*drive.fz
    drive.omega = moving ? Math.sin(rotation.y-lastYaw)/dt : 0
    drive.load = drive.vx*drive.fz-drive.vz*drive.fx-6*rotation.z
    drive.trim = smooth(2.8,9.4,speed)*(.72+.28*smooth(.008,.069,-rotation.x))
    drive.power = smooth(.69,5.5,chineSpray.speed)
    drive.thrust = clamp(game.throttle,0,1)
    // Art-directed wind strength in the direction of the gravity band.
    drive.wind=3.1*(params.wind??1)*(1-2*uniforms.headSea.value)
  }
  // The side sheets and surface bubbles share contact positions. Prop
  // wash is driven by thrust, so it can build up before the boat moves.
  function motorContact(p,i,rng) {
    const game = ctx.game, {position} = game.boat
    const {fx,fz,trim,power,thrust,load,omega} = drive
    const side = i%2 ? 1 : -1, zone = (i>>1)%10
    const prop = zone>=8
    const along = prop ? -2.09-.22*rng()
      : zone===7 ? -1.81-.23*rng()
      : zone>=4 ? .04-1.71*rng()
      : .41+.94*rng()-.61*trim
    const beam = prop ? .21*rng() : chine(along)+.046*rng()
    const inset = prop ? 0 : chineSpray.retreat(side,along)
    const across = side*(beam-inset)*(game.beam/1.52)
    const dist = along*(game.length/4.1)
    p.x = position.x + fx*dist + fz*across - drive.vx*p.age
    p.z = position.z + fz*dist - fx*across - drive.vz*p.age
    const impact = clamp(1+.19*side*(load+omega*dist),.54,1.29)
    const lift = prop ? Math.sqrt(thrust) : power*impact
    p.spin = side*lift*(prop ? .31+.88*rng() : .76+1.59*rng()+.4*trim)
    p.spin += side*2.8*inset
    p.alpha = clamp(lift*(.57+.42*rng()),0,1)
    // Keep a short, turbulent strip centered just aft of the transom.
    // Adjacent rail spray fans outward and retains some forward momentum.
    p.vz = prop ? -thrust*(1.63+2.8*rng()) : (.07+.18*rng())*game.speed
    return prop
  }

  // Lift off the bow where the curved waterline meets the incoming flow.
  // Relative speed keeps the sheets small when the kayak is just drifting.
  const hullRng = rand(80977)
  function hullSpray(p,dt,i,fresh) {
    p.age = hullRng()*dt
    p.alpha = 0
    p.life = .13+.11*hullRng()
    const {boat,finished,launch} = ctx.game
    if (finished || (!fresh&&dt<=0) || (fresh&&!launch)) return
    if (launch) {
      const prop = motorContact(p,i,hullRng)
      if (p.alpha<.045) return
      const {fx,fz,trim} = drive
      p.vy = .43+p.alpha*(prop ? 1.07 : 1.52+.21*trim+.75*chineSpray.impact)*hullRng()**1.35
      p.life = .041+p.vy*.223
      // The boat is already moving on entry. Populate every part of
      // the ballistic arc, launching from the earlier point on the chine.
      if(fresh){
        const age=p.life*hullRng()
        p.x-=drive.vx*(age-p.age);p.z-=drive.vz*(age-p.age);p.age=age
      }
      sampleSurface(p.x,p.z)
      p.y = level(p.z)+sample.wave+surfaceAt(p.x,p.z,sample,-p.age)+.006
      p.vx = sample.vx*.72+p.vz*fx+p.spin*fz
      p.vz = sample.vz*.72+p.vz*fz-p.spin*fx
      p.seed = hullRng()
      p.phase = ((hullRng()*64)|0)*nBeads
      p.size = (prop ? .136 : .101)+.18*hullRng()
      p.wind=drive.wind
      // A submerged prop aerates the wash. Only the occasional spray
      // should break through the dark trough immediately aft of the hull.
      p.alpha *= smooth(.04,.27,sample.depth)*(prop ? .16 : 1)
      return
    }
    const side = i%2 ? 1 : -1
    const {position,rotation} = boat
    const vx = (position.x-lastX)/dt, vz = (position.z-lastZ)/dt
    const fx = Math.sin(rotation.y), fz = Math.cos(rotation.y)
    const along = hullRng()<.77 ? .31+.67*hullRng() : -.49-.52*hullRng()
    const beam = .342*(1-(along/1.38)**2)**.72*(1-.045*along)
    p.x = position.x + fx*along + side*fz*beam - vx*p.age
    p.z = position.z + fz*along - side*fx*beam - vz*p.age
    sampleSurface(p.x,p.z)
    const speed = Math.hypot(vx-sample.vx,vz-sample.vz)
    const power = smooth(.45,4.4,speed)
    const heave = surfaceAt(p.x,p.z,sample)
    p.y = level(p.z)+sample.wave+heave
    let impact = (along>0 ? 1 : .67)*power, entry = 0
    if (along>0 && !ctx.game.lake) {
      // The bow can bridge a trough while the paddler is still moving
      // quickly. Gate spray by the keel at the actual emission point.
      const draft = .151-.025*along-.085*along*along
      const gap = position.y-rotation.x*along-draft-p.y-(surging?stage(p.z):0)
      const touch = 1-smooth(.012,.088,gap)
      entry = (ctx.game.bowImpact??0)*touch*smooth(.35,.76,along)
      impact = Math.max(impact*touch,.88*entry)
    }
    const outward = ((.41+1.34*hullRng())*impact+.35*entry)*side
    p.vx = .74*sample.vx+.26*vx+outward*fz
    p.vz = .74*sample.vz+.26*vz-outward*fx
    p.vy = .38+(1.41*hullRng()**1.42+.49*sample.turbulence)*impact+.62*entry
    p.seed = hullRng()
    p.phase = ((hullRng()*64)|0)*nBeads
    p.size = .081+.12*hullRng()
    p.alpha = (.46+.39*p.seed)*impact*smooth(.02,.22,sample.depth)
    p.life = .041+p.vy*.22
  }

  const arc={drift:0,height:0,speed:0,vy:0}
  function droplets(dt, flow, init, plumeCount) {
    let n = 0, m = 0
    const game = ctx.game
    const fresh = lastElapsed<0 || game?.elapsed<lastElapsed || game?.boat!==lastHull
    const motor = game?.active && game.launch
    if (motor) readDrive(game,dt,fresh)
    const wind=1.87*(params.wind??1)*(1-2*uniforms.headSea.value)
    const count = nBank+nBasin+(game?.active && game.boat ? motor ? nMotor : nHull : 0)
    for (let i=0; i<count; i++) {
      const p = fans[i], hull = i>=nBank+nBasin, basin = i>=nBank && !hull
      if (i<nBank && !breaking.length) continue
      p.age += dt
      if (p.age>=p.life || (hull && fresh)) {
        if (hull) hullSpray(p,dt,i-nBank-nBasin,fresh)
        else {
          p.spill = !basin && i%3===1 && eye.z> -16 && eye.z<124 && spill(p,dt,init)
          if (!p.spill) launch(p,basin,flow,dt,init)
          // A gust affects new packets without shifting airborne ones.
          if (i<nBank) p.wind=wind
        }
        if (surging) takeoff[i]=basin && p.y>2 ? 0 : stage(p.z)
      }
      const range = basin ? (low ? 74 : 96) : low ? 46 : 63
      if (p.alpha<.045 || !visible(p.x,p.y,p.z,range)) continue
      const t = p.age/p.life
      // The attached sheet stays rooted in the water. Detached beads
      // conserve their launch elevation even as the surface recedes.
      const launchY=surging ? p.y+takeoff[i] : p.y
      const rock = i<nBank && !p.spill
      const rise = rock ? p.rootRate : 0
      const moved = rise*Math.min(.25,p.age)
      const rootY=(surging && !(basin && p.y>2) ? p.y+stage(p.z) : p.y)+moved
      const opacity = hull ? p.alpha : Math.min(1,1.24*p.alpha)
      // Break a rock sheet up before the tip can stretch into a rigid
      // strip across the bank. The faster drops keep travelling.
      const breakup = i<nBank ? Math.min(p.life*.48,.155+.09*p.seed) : p.life*.52
      if (p.age<breakup) {
        const f = p.age/breakup
        const fade = smooth(0,.16,f)*(1-smooth(.33,1,f))
        let width = hull ? p.size : p.size*(.52+.36*p.seed)
        // The coherent jet spreads from a narrow contact before reaching
        // its full width. Reserve the third seed interval for the rapids.
        if (i<nBank) {
          const vy=p.vy-rise-4.905*p.age
          const length=p.age*Math.sqrt(p.vx*p.vx+vy*vy+p.vz*p.vz)
          width=Math.min(width,.027+.72*length)
        }
        // Shift the foot without moving the leading parcel off its arc.
        sheets.put(m++,p.x,rootY,p.z,p.vx,p.vy-rise,p.vz,
          width,p.age,opacity*fade,hull ? p.seed : (basin?1:2)+p.seed)
      }
      // A broken veil of much smaller secondary droplets stays attached
      // to the root of a fast spray fan instead of rising like smoke.
      if (rock && t<.61 && p.alpha>.27 && p.vy>1.42) {
        const a = p.age
        // Air drag shortens the dense spray close to the impact. A
        // glancing strike sends a low skirt along the rock. Individual
        // large beads still follow the full ballistic arcs above it.
        const airTime = a/(1+a*(1.12+1.58*p.skim))
        const height = Math.max(.08,(p.vy-4.72*a)*airTime-.56*moved)
        const drift = .76*a/(1+.48*a*Math.hypot(p.vx,p.vz))
        const w = p.size*(.89+.92*t)+height*.20
        const fade = smooth(0,.12,t)*(1-smooth(.16,.61,t))
        mist.put(plumeCount++,p.x+.5*drift*p.vx,rootY+height*.46,p.z+.5*drift*p.vz,
          p.vx*drift,0,p.vz*drift,w,height*1.05+.08,
          p.alpha*fade*(low ? .46 : .39),1+p.seed)
      }
      // A fraction of energetic fans separates into fine spray. The
      // velocity approaches the wind exponentially with response time
      // tau. Integrate once from launch so frame rate and camera motion
      // cannot alter a parcel's position. The rising sheet carries air
      // upward, delaying the settling of the finest droplets.
      const rapid=i<nBank && p.z>28 && p.z<82 && p.alpha>.44
      if(rapid && (p.spill || !(i&1)) && p.vy>1.46 && t>.038 && t<.98){
        const strength=smooth(.44,.88,p.alpha)*smooth(1.46,2.55,p.vy+(p.spill ? .65 : 0))
        const dx=p.x-eye.x,dy=launchY-eye.y,dz=p.z-eye.z
        const range2=dx*dx+dy*dy+dz*dz
        const fade=smooth(2.89,10.,range2)*(1-smooth(800,1600,range2))*
          smooth(.038,.23,t)*(1-smooth(.42,.98,t))
        if(strength*fade>.018){
          const a=p.age-.038*p.life
          const tau=.096+.075*p.seed
          const drift=tau*(1-Math.exp(-a/tau)),drag=a-drift
          const cross=.68*(p.seed-.5)
          const wx=p.wind*windX+cross*windZ,wz=p.wind*windZ-cross*windX
          const x=p.x+p.vx*drift+wx*drag,z=p.z+p.vz*drift+wz*drag
          const y=launchY+p.vy*drift+(.53-9.81*tau)*drag
          const width=p.size*(.88+1.76*t)+.18
          const height=.125+.047*p.vy+.121*t
          mist.put(plumeCount++,x,y,z,wx*drag*.43,0,wz*drag*.43,width,height,
            strength*fade*(low ? .248 : .166),2+p.seed)
          // A few unresolved glints separate from each close filament.
          // Integrate the same drag over their spread of launch velocities.
          if(range2<625){
            const speed=1-drift/tau
            const length=drift+.31*drag, rate=.31+.69*speed
            const vx=wx+(p.vx-wx)*speed,vz=wz+(p.vz-wz)*speed
            const light=strength*fade*(1-smooth(484,625,range2))
            for(let j=0;j<flecks;j++){
              const b=beads[p.phase+j]
              const dx=1.31*b.side,dz=1.16*b.push
              const vy=p.vy*b.lift
              const flicker=.53+.47*b.seed
              const size=.0059+.0047*b.seed
              drops.put(n++,x+length*dx,y+(vy-p.vy)*drift,z+length*dz,
                vx+rate*dx,(vy-.53+9.81*tau)*speed+.53-9.81*tau,vz+rate*dz,
                size,.0056,light*flicker,-1-b.seed)
            }
          }
        }
      }
      const rail = hull&&motor
      const beadCount=rail ? (low||p.alpha<.84 ? 6 : 7) : hull ? 4 : nBeads
      // A rock shatters a sheet into fine, translucent spray. A short
      // shutter preserves isolated sun glints between the quicker beads.
      const shutter = rail ? .004+.003*p.seed : hull ? .014 : rock ? .0075+.002*p.seed : .016+.005*p.seed
      for (let j=0;j<beadCount;j++) {
        const b = beads[p.phase+j]
        const age = p.age-b.delay, vy = p.vy*b.lift
        const u = age*4.905/vy
        if (u<=0 || u>=1) continue
        const vx = hull ? p.vx+b.side*p.vy*.65 : p.vx*b.reach+p.vz*b.spread
        const vz = hull ? p.vz+b.push*1.4 : p.vz*b.reach-p.vx*b.spread
        if(rail){
          const wx=p.wind*windX,wz=p.wind*windZ
          const dx=vx-wx,dz=vz-wz
          const fraction=sprayArc(arc,age,dx,vy,dz,b.drag)
          if(fraction>=1)continue
          const fade=smooth(0,.091,fraction)*(1-smooth(.69,1,fraction))
          drops.put(n++,p.x+wx*age+dx*arc.drift,launchY+arc.height,p.z+wz*age+dz*arc.drift,
            wx+dx*arc.speed,arc.vy,wz+dz*arc.speed,b.size*.62,shutter,opacity*fade,1+b.seed)
          continue
        }
        const fade = smooth(0,.097,u)*(1-smooth(.71,1,u))
        const large = rock ? smooth(.006,.021,b.size) : 0
        const width = b.size*(hull ? .71 : rock ? .96+.16*large : 1.42)
        const light = rock ? opacity*(.58+.42*large) : opacity
        drops.put(n++,p.x+vx*age,launchY+(vy-4.905*age)*age,p.z+vz*age,
          vx,vy-9.81*age,vz,width,shutter,light*fade,rapid?-b.seed:b.seed)
      }
    }
    mist.upload(plumeCount)
    sheets.upload(m)
    return n
  }

  let bladeCursor = 0, carry = 0, lastStroke = -1, lastSide = 0
  const contact = new THREE.Vector3(), prevContact = new THREE.Vector3()
  function paddle(dt, n) {
    const game = ctx.game
    if (!game?.active || !game.boat || game.launch) { lastStroke = -1; return n }
    const { boat, phase, blade } = game
    const swing = Math.sin(phase), side = blade?.side ?? -Math.sign(swing)
    const wet = game.finished ? 0 : blade?.wet ?? smooth(.67,.96,Math.abs(swing))
    if (lastStroke<0 || lastStroke>game.elapsed) {
      for (const p of bladeSpray) p.life=0
      lastSide=carry=0
    }
    lastStroke = game.elapsed
    if (wet>0) {
      // Interpolate across the actual submerged stroke. When the blade lifts,
      // carried water keeps moving independently in the world frame.
      if (blade) contact.copy(blade)
      else contact.set(.89*side,0,.39+.24*side*Math.cos(phase)).applyQuaternion(boat.quaternion).add(boat.position)
      sampleSurface(contact.x,contact.z)
      if (!blade) contact.y=level(contact.z)+sample.wave+(surging?stage(contact.z):0)
      if (lastSide!==side) prevContact.copy(contact)
      const c = Math.cos(boat.rotation.y), s = Math.sin(boat.rotation.y)
      const inv = 1/Math.max(.01,dt)
      const pushX = clamp((contact.x-prevContact.x)*inv-sample.vx,-3,3)
      const pushZ = clamp((contact.z-prevContact.z)*inv-sample.vz,-3,3)
      carry += dt*wet*128
      while (carry>=1) {
        carry--
        const p = bladeSpray[bladeCursor]
        bladeCursor = (bladeCursor+1)%nPaddle
        const age = random(), sideSpeed = side*(random()-.16)*1.4
        p.x = contact.x + (prevContact.x-contact.x)*age + (random()-.5)*.14
        p.z = contact.z + (prevContact.z-contact.z)*age + (random()-.5)*.14
        p.y = contact.y + (prevContact.y-contact.y)*age + .01
        p.vx = sample.vx*.76 + pushX*.43 + sideSpeed*c
        p.vz = sample.vz*.76 + pushZ*.43 - sideSpeed*s
        p.vy = .44 + 1.47*random()**1.72
        p.age = (age-1)*dt
        p.life = p.vy/4.905
        p.seed = random()
        p.size = .004+.008*random()
      }
      prevContact.copy(contact)
    }
    lastSide = wet>0 ? side : 0
    for (const p of bladeSpray) {
      const t = p.age = Math.min(p.life,p.age+dt)
      if (t>=p.life) continue
      const alpha = .54*smooth(0,.066,t/p.life)*(1-smooth(.56,1,t/p.life))
      drops.put(n++,p.x+p.vx*t,p.y+p.vy*t-4.905*t*t,p.z+p.vz*t,
        p.vx,p.vy-9.81*t,p.vz,p.size,.014,alpha,p.seed)
    }
    return n
  }

  // A few fallen leaves mark the current in the quieter pools. Differential
  // velocity across a leaf turns it in eddies; the vertex shader fits its
  // curved blade to the same surface wave as the foam.
  const leafRng = rand(2067)
  function leafDrift(dt,init) {
    let n=0
    for (const p of litter) {
      p.age+=dt
      if (p.age>=p.life) {
        p.z=-18+leafRng()*34
        p.x=center(p.z)+width(p.z)*(leafRng()-.5)*1.73
        p.phase=TAU*leafRng()
        p.spin=(leafRng()-.5)*.82
        p.life=4+leafRng()*7
        p.age=init ? p.life*leafRng() : 0
        p.size=.094+.089*leafRng()
        p.seed=leafRng()
      }
      if (p.z>26) { p.life=0; continue }
      sampleSurface(p.x,p.z)
      if (sample.depth<.06) { p.life=0; continue }
      const vx=sample.vx, vz=sample.vz, speed=Math.hypot(vx,vz)
      const dx=Math.sin(p.phase), dz=Math.cos(p.phase)
      const u=p.age/p.life
      const alpha=smooth(0,.07,u)*(1-smooth(.81,1,u))*(1-smooth(16,26,p.z))
      if (visible(p.x,0,p.z,35) && alpha>.02) {
        let y=level(p.z)+sample.wave+.008, dy=-dz*.006
        if(surging){y+=stage(p.z);dy+=dz*grade(p.z)}
        leaves.put(n++,p.x,y,p.z,dx,dy,dz,p.size*.39,p.size,alpha,p.seed,sample.turbulence,speed)
      }
      sampleDrift(p.x+.21*dx,p.z+.21*dz)
      p.phase+=dt*clamp(p.spin+((sample.vx-vx)*dz-(sample.vz-vz)*dx)/.21,-2.8,2.8)
      p.x+=vx*dt; p.z+=vz*dt
    }
    leaves.upload(n)
  }

  function source(p, basin, trailing) {
    if (basin) {
      const hit = toes[(random()*toes.length)|0]
      p.x = hit.x + hit.rx*(random()*2-1)
      p.z = hit.z + .4+random()*5
      if(surging)p.z+=footShift
    } else if (trailing && lee.length) {
      const site = lee[(random()*lee.length)|0]
      p.x = site.x + site.ux*(.015+site.scale*(random()-.22)*.25)
      p.z = site.z + random()*.47
    } else if (random() < .19) {
      p.z = -27 + random()*44
      p.x = center(p.z) + width(p.z)*(random()*1.82-.91)
    } else if (sites.length && random() < .62) {
      const site = sites[(random()*sites.length)|0]
      const offset = random()*.55
      p.x = site.x + site.ux*offset
      p.z = site.z + site.uz*offset
    } else {
      p.z = 25 + random()*63
      p.x = center(p.z) + width(p.z)*(random()*1.76-.88)
    }
    sampleDrift(p.x, p.z)
  }

  // Release wake rafts in world space. Upon a turn, the last few metres of
  // foam follow the previous hull track and continue drifting in the river.
  const sternRng = rand(6691)
  function sternWake(n, dt) {
    const game = ctx.game
    if (!game?.active || !game.boat) { lastElapsed = -1; lastHull=null; return n }
    const { position, rotation } = game.boat
    const fx = Math.sin(rotation.y), fz = Math.cos(rotation.y)
    const fresh = lastElapsed < 0 || game.elapsed < lastElapsed || game.boat!==lastHull
    const dx = position.x-lastX, dz = position.z-lastZ
    const hullSpeed = fresh || !dt ? game.speed : Math.hypot(dx,dz)/dt
    lastElapsed = game.elapsed; lastHull = game.boat; lastYaw = rotation.y
    lastX = position.x; lastZ = position.z
    const motor = game.launch
    for (let i=0; i<(motor ? nMotorWake : nWake); i++) {
      const p = raft[i]
      const side = i%2 ? 1 : -1
      p.age += dt
      const release = fresh || p.age >= p.life
      if (release) {
        if (game.finished) continue
        p.seed = sternRng()
        if (fresh&&!motor) { p.life=1.33*sternRng(); p.age=0; p.alpha=0; continue }
        p.age = (fresh?.6:dt)*sternRng()
        if (motor) {
          const prop = motorContact(p,i,sternRng)
          p.life = (prop ? .72 : .41)+.83*sternRng()
          if(fresh){
            // Integrate the spin and the decaying propeller jet over
            // the short run-in. Continue in world coordinates from here.
            const age=Math.min(p.age,p.life*.98)
            const t=age/p.life
            sampleDrift(p.x,p.z)
            const spin=p.spin*age*(1-.5*t),jet=p.vz*age*(1-t+t*t/3)
            p.x+=sample.vx*age+drive.fx*(jet+game.speed*(p.age-age))+drive.fz*spin
            p.z+=sample.vz*age+drive.fz*(jet+game.speed*(p.age-age))-drive.fx*spin
            p.age=age
          }
          p.phase = rotation.y - p.spin*.118 + (sternRng()-.5)*(prop ? 1.09 : .28)
          p.size = prop ? .138+.25*sternRng()**1.62 : .078+.206*sternRng()**1.62
          // The pressure solver already sheds broken foam at each chine.
          // Streaks pick out just the stray, sunlight-catching fragments.
          p.alpha *= prop ? .41+.23*p.seed : .29+.37*p.seed
        } else {
          p.life = .74+1.05*sternRng()
          const middle = i%5 === 0
          const aft = (middle ? 1.21 : .45+.58*sternRng()) + p.age*hullSpeed
          const across = side*((middle ? .04 : .31)+.1*sternRng()+p.age*.62)
          p.x = position.x + across*fz - aft*fx
          p.z = position.z - across*fx - aft*fz
          p.spin = side*(.34+sternRng()*1.09)
          p.phase = rotation.y - p.spin*.18
          p.size = .041 + .128*sternRng()**1.72
          p.alpha = (middle ? .16 : .243+.32*sternRng())*clamp(hullSpeed*.39,0,1)
          p.vz = 0
        }
        p.vy = Math.max(1,hullSpeed-.82)
      }
      if (p.alpha<.014) continue
      // Carry the last resolved velocity into this interval. A new raft
      // already has its release position. A paused orbit can rebuild
      // the visible instances without moving them ahead of the clock.
      if (!release) {
        p.x += p.driftX*dt
        p.z += p.driftZ*dt
      }
      sampleSurface(p.x,p.z)
      if (sample.depth < .02) { p.life=0; continue }
      const t = p.age/p.life
      const vx = Math.sin(p.phase), vz = Math.cos(p.phase)
      const current = Math.hypot(sample.vx,sample.vz)
      let width=p.size*(1+.85*t)*(motor ? .88 : 1)
      let length=(.26+.51*p.seed)*(1+.31*t)*(motor ? 1.37 : 1)
      // A very thin filament disintegrates before stretching across the
      // whole wave. Redistribute that patch over the same surface area.
      if(motor&&length>5.1*width){
        const spread=Math.sqrt(length/(5.1*width))
        width*=spread
        length/=spread
      }
      // Give prop bubbles a spread of rise times, like the submerged
      // air reservoir in wake.js. Rail spray breaks the surface at once.
      const appear = motor && p.vz<0 ? smooth(.073,.195,t-.36*p.seed) : smooth(0,.037,t)
      const alpha = p.alpha*appear*(1-smooth(.28,1,t))*smooth(.01,.16,sample.depth)
      let h=level(p.z)+sample.wave+.013, dy=-vz*(.006+.081*rapids(p.z))
      if(surging){h+=stage(p.z);dy+=vz*grade(p.z)}
      foam.put(n++,p.x,h,p.z,vx,dy,vz,width,length,alpha,motor ? 1+p.seed : p.seed,sample.turbulence,current)
      const downstream = Math.min(p.vy,sample.vx*vx+sample.vz*vz)+p.vz*(1-t)**2
      const spread = p.spin*(1-t) + clamp(sample.vx*vz-sample.vz*vx,-2,2)*.56
      p.driftX = downstream*vx + spread*vz
      p.driftZ = downstream*vz - spread*vx
    }
    return n
  }

  const foamProbe={}
  let phase = 0
  function streaks(dt, init) {
    let n = 0
    const trail = 1-Math.exp(-11*dt)
    phase = (phase + 1) % 5
    for (let i = 0; i < nFoam; i++) {
      const p = flakes[i]
      const trailing = i >= nFoam*.18 && i < nFoam*.77
      p.age += dt
      if (p.age >= p.life) {
        source(p, i < nFoam*.18, trailing)
        p.vx = sample.vx; p.vz = sample.vz; p.y = level(p.z)
        p.seed = random()
        p.life = trailing ? 1.45+random()*3.35 : 1.9 + random()*4.8
        p.age = init ? random()*p.life : 0
        p.size = (trailing ? .071 : .038) + .149*random()**1.67
        if (init) {
          p.x += sample.vx*p.age*(trailing ? .37 : .61)
          p.z += sample.vz*p.age*(trailing ? .39 : .61)
        }
      }
      // Distant, offscreen flecks still move in the current, but only refresh
      // their velocity every fifth step until they enter the camera's range.
      if (!visible(p.x,p.y,p.z,low ? 84 : 122)) {
        if (i % 5 === phase) {
          sampleDrift(p.x,p.z)
          p.vx = sample.vx; p.vz = sample.vz
        }
        p.x += p.vx*dt; p.z += p.vz*dt
        continue
      }
      sampleSurface(p.x, p.z)
      p.vx += trail*(sample.vx-p.vx)
      p.vz += trail*(sample.vz-p.vz)
      // Tracers follow the local current even when a recirculation cell reverses it.
      const speed = Math.max(.001, Math.hypot(sample.vx, sample.vz))
      if (sample.depth < .02 || speed < .015 || (p.z > LIP-.92 && p.z < TOE+.16)) {
        p.life = 0
        continue
      }
      const axis = Math.max(.001,Math.hypot(p.vx,p.vz))
      const dx = p.vx/axis, dz = p.vz/axis
      let intensity = clamp(sample.foam + (sample.turbulence || 0)*.28, 0, 1)
      if(surging && sample.extra>0)
        intensity+=.32*(1-intensity)*smooth(0,65,sample.extra)*(sample.turbulence??0)
      const t = p.age / p.life
      const alpha = ((trailing ? .19 : .068) + .34*intensity) * smooth(0,.084,t)
        * (1 - smooth(.48,1,t))*smooth(.013,.17,sample.depth)
      p.y = level(p.z) + sample.wave + .011
      let len = trailing ? Math.min(1.27,.26 + .37*p.seed + speed*.113) : p.size*Math.min(6,2+speed)
      if (alpha>.017) {
        let dy=-dz*(.006+rapids(p.z)*.081)
        // Sample the longitudinal pressure slope under a nearby raft.
        // The finer ripples are added separately by the vertex shader.
        const r2=(p.x-eye.x)**2+(p.y-eye.y)**2+(p.z-eye.z)**2
        if(r2<32&&p.z<148&&len>.21&&sample.turbulence>.075){
          const near=(1-smooth(10,32,r2))*smooth(.075,.29,sample.turbulence)
          // In broken water a long thin patch separates into smaller clumps.
          const split=near*smooth(.27,.82,sample.turbulence)
          len-=split*Math.max(0,len-.12-3.3*p.size)
          const d=.4*len
          particle(p.x+dx*d,p.z+dz*d,foamProbe)
          const a=foamProbe.wave+level(p.z+dz*d)
          particle(p.x-dx*d,p.z-dz*d,foamProbe)
          const b=foamProbe.wave+level(p.z-dz*d)
          dy+=near*((a-b)/(2*d)-dy)
        }
        if(surging){p.y+=stage(p.z);dy+=dz*grade(p.z)}
        foam.put(n++,p.x,p.y,p.z,dx,dy,dz,p.size,len,alpha,p.seed,sample.turbulence,speed)
      }
      p.x += sample.vx*dt
      p.z += sample.vz*dt
    }
    foam.upload(sternWake(n,dt))
  }

  let init = true
  function update(dt, time) {
    spindrift.update(dt,time)
    propellerAir.update(dt,time)
    chineSpray.update()
    const natural = params.view === 'natural'
    const active = !!(sim.surging || sim.flood?.active)
    uniforms.windForce.value = params.wind ?? 1
    if(ctx.game?.launch || (camera.position.z> -36 && camera.position.z<146)){
      const warm=params.warm||0
      uniforms.sprayLight.value.set(1+.18*warm,1-.16*warm,1-.32*warm).multiplyScalar(1-.4*(params.storm||0))
    }
    leaves.mesh.visible = sheets.mesh.visible = mist.mesh.visible = drops.mesh.visible = foam.mesh.visible = natural
    if (!natural || (!init && !dt && active===surging && eye.equals(camera.position) && rotation.equals(camera.quaternion))) return
    // Measure translation only across a continuous interval. A camera
    // cut, a paused orbit or reduced motion must not drag spray with it.
    const speed = uniforms.eyeSpeed.value
    if (!init && dt>0 && params.blur!==0 && camera.position.distanceToSquared(eye)<324*dt*dt)
      speed.subVectors(camera.position,eye).multiplyScalar(1/dt)
    else speed.set(0,0,0)
    eye.copy(camera.position)
    rotation.copy(camera.quaternion)
    forward.set(0,0,-1).applyQuaternion(rotation)
    uniforms.tick.value = time
    surging=active
    let flow=Math.sqrt(params.flow)
    if(surging){
      takeoff??=new Float32Array(nFans)
      const extra=sim.extra?.(LIP)??0
      flow=Math.sqrt(Math.max(0,params.flow+extra/60))
      // Match the falling sheet's ballistic offset at t=1. Ease the
      // transition for non-default base flows at the start and tail.
      footShift=.62*(clamp(flow,.57,1.55)-1)*smooth(0,1,extra)
    } else if(takeoff) takeoff=null
    const plumeCount = plumes(dt, time, flow, init)
    const count = droplets(dt, flow, init, plumeCount)
    const used=paddle(dt,count)
    drops.upload(sim.cutbank&&ctx.landscape?.bankSpray?ctx.landscape.bankSpray(drops,used,capacity):used)
    leafDrift(dt,init)
    streaks(dt, init)
    birds(time)
    init = false
  }
  update(0,0)
  return { group, update }
}
