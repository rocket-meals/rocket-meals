import {outletTiles} from './vortex-mesh.js';
import {sinkUniforms,sinkVertex,sinkFragment} from './vortex-shader.js';
import {sinkHeight} from './vortex-flow.js';
import {wakeDetail} from './wake-detail.js';
import {lakeSwell,lakeSwellGLSL,crossingContact} from './lake-swell.js';
import {createSkyline} from './snell.js';
import {portPack} from './port-normal.js';
import {makeCrowns,rollerReliefGLSL,rollerHead,maxRollerShift} from './crowns.js';
import {makePoolVolume} from './pool-volume.js';
import {flowGLSL,flowMap} from './flow-map.js';
import {bankGLSL} from './flood-front.js';
import {stageProfile,rockWakeGLSL} from './river-level.js';
import {softenSun} from './sun.js';
import {hullLightGLSL} from './hull-light.js';
import {impactGLSL,impactHeight} from './impact.js';
import {bankPitch,swashGLSL,swashHeight} from './runup.js';
import {shoreGain,waterColumn} from './swash.js';
import {portRadius} from './waterline.js';
import {createSilt,stirPatch,siltGLSL,siltSurfaceGLSL} from './silt.js';
import {reachIndices,reachStations,sheetSpacing} from './reach-grid.js';
import {createReachCuller} from './reach-culling.js';
import {breakingGLSL} from './breaking.js';
import {windowGLSL} from './dive.js';
import * as THREE from 'three';
import { opticsGLSL } from './optics.js';
import { makePackets, rollerGLSL } from './rollers.js';
import {coupleReturn} from './return-light.js';
import { makeWind } from './capillary.js';
import { breeze, gravityHeight, gravityGLSL } from './breeze.js';
import { windExposure } from './fetch.js';
import { buildShoal, shoalGLSL, windX, windZ } from './shoal.js';
import { makeFoam, supportsFoam } from './foam.js';
import { makeStones, stoneGLSL } from './stones.js';
import { createRain } from './rain.js';
import { makeWake,wakeCoordGLSL } from './wake.js';
import { ZMIN, ZMAX, LIP, TOE, DROP, width, center, level, noise, clamp, smooth, rand, rocks } from './world.js';

// One periodic tile supplies two wave slopes, an intensity field and the
// distance to the nearest bubble edge. Built once, so all octaves mip cleanly.
function surfaceAtlas() {
  const n = 256, m = n - 1, size = n * n;
  let seed = 0x719cada;
  function rng() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const randomTable = () => Float32Array.from({length: size}, rng);
  const random = randomTable();
  function tile(x, y, cells, offset) {
    x *= cells;
    y *= cells;
    const i = Math.floor(x), j = Math.floor(y), wrap = cells - 1;
    const a = (i & wrap) + offset, b = ((i + 1) & wrap) + offset;
    const c = (j & wrap) * n, d = ((j + 1) & wrap) * n;
    x -= i;
    y -= j;
    x *= x * (3 - 2 * x);
    y *= y * (3 - 2 * y);
    return (random[c + a] * (1 - x) + random[c + b] * x) * (1 - y)
         + (random[d + a] * (1 - x) + random[d + b] * x) * y;
  }
  const foamX = randomTable(), foamY = randomTable();
  function edge(x, y) {
    x *= 16;
    y *= 16;
    const ix = Math.floor(x), iy = Math.floor(y);
    let d1 = 10, d2 = 10;
    for (let j = iy - 1; j <= iy + 1; j++) {
      for (let i = ix - 1; i <= ix + 1; i++) {
        const p = (i & 15) + (j & 15) * 16;
        const dx = i + foamX[p] - x, dy = j + foamY[p] - y;
        const d = dx * dx + dy * dy;
        d2 = Math.min(d2, Math.max(d1, d));
        d1 = Math.min(d1, d);
      }
    }
    return Math.sqrt(d2) - Math.sqrt(d1);
  }
  const data = new Uint8Array(size * 4);
  const height = new Float32Array(size);
  const packed = x => Math.min(255, Math.max(0, Math.round(255 * x)));
  for (let i = 0; i < size; i++) {
    const u = (i & m) / n, v = (i >> 8) / n;
    const x = u + 0.066 * tile(u, v, 8, 0) + 0.012 * tile(u, v, 16, 16);
    const y = v + 0.065 * tile(u, v, 8, 32) + 0.012 * tile(u, v, 16, 48);
    const a = tile(x, y, 4, 60);
    const b = tile(x, y, 8, 64);
    const c = tile(x, y, 16, 72);
    const d = tile(x, y, 32, 88);
    const e = tile(x, y, 64, 120);
    height[i] = 0.43 * b + 0.33 * c + 0.17 * d + 0.07 * e;
    data[4 * i + 2] = packed(a * 0.41 + b * 0.29 + c * 0.19 + d * 0.18 + e * 0.13 - 0.1);
    data[4 * i + 3] = packed(edge(x, y) * 1.64);
  }
  for (let i = 0; i < size; i++) {
    const row = i & ~m;
    const dx = height[row + ((i + 1) & m)] - height[row + ((i - 1) & m)];
    const dz = height[(i + n) & (size - 1)] - height[(i - n) & (size - 1)];
    data[4 * i] = packed(0.5 - dx * 3.6);
    data[4 * i + 1] = packed(0.5 - dz * 3.6);
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Resolve narrow wakes below the width of a solver cell. Bake distances to
// exposed boulder rims and paired downstream shear layers in channel space.
// The live solution supplies both the energy and advection of the resulting
// foam. This texture alone contains no moving water.
export function wakeTexture(stones=rocks) {
  const nx = 256, nz = 2048;
  const stride = (ZMAX-ZMIN)/nz;
  const data = new Uint8Array(nx*nz*4);
  const sq = x => x*x;
  for (const stone of stones) {
    const {x,z,rx,ry,rz,y,rot} = stone;
    if (z >= 154 || Math.abs(x-center(z)) > width(z)+rx*.86 ||
        (z>LIP-1 && z<TOE) || y+ry<level(z)-.23 || rx<.18) continue;
    const scale = Math.sqrt(1 - sq(clamp((level(z)-y)/ry,0,.88)));
    const head=clamp((y+ry-level(z))/1.5,0,1);
    const w = width(z), u = (x-center(z))/w;
    // The hydraulic obstacle is rotated. Use its projected width for
    // the wake and keep the waterline fixed to the rock in world space.
    const cs=Math.cos(rot),sn=Math.sin(rot);
    const r=Math.hypot(rx*cs,rz*sn)*scale,l=Math.hypot(rx*sn,rz*cs);
    const radius=Math.sqrt(rx*rz);
    const side = 1.55*r+1.28, tail = 2.4 + 3.1*r;
    const lo = Math.max(0,Math.floor((z-l-.9-ZMIN)/stride));
    const hi = Math.min(nz,Math.ceil((z+Math.max(tail,l+.9)-ZMIN)/stride));
    for (let j=lo; j<hi; j++) {
      const row = ZMIN+(j+.5)*stride, d = row-z, span = width(row);
      const drift = smooth(.1,2.8,d);
      const mid=center(row),shift=(mid+span*u-x)*drift;
      const left=x+shift-mid;
      // Bake the band swept by the waterline up to the 0.625 m
      // stage bound in flood.js. The mesh hides its inner edge
      // until rising water reaches that part of the crown.
      const dip=level(row)-y;
      const rim=Math.sqrt(1-sq(clamp(dip/ry,0,.88)));
      const inner=Math.sqrt(1-sq(clamp((dip+.625)/ry,0,1)));
      const exposed=1-.90*smooth(0,.34,dip-ry);
      const contact=d<l+.9?shift:0;
      const start = Math.max(0,Math.floor((.5+.5*(left-side-Math.max(0,contact))/span)*nx));
      const last = Math.min(nx,Math.ceil((.5+.5*(left+side-Math.min(0,contact))/span)*nx));
      const curl = .24 * Math.sin(d*3.1/(r+.38) + z) * drift;
      for (let i=start; i<last; i++) {
        const offset = (2*(i+.5)/nx-1)*span-left;
        const idx = (j*nx+i)*4;
        // Only the detached shear layers follow the bend. Evaluate the
        // bow in the local granite axes, including the channel grade.
        const across=offset+shift;
        const radial=Math.sqrt(sq((cs*across-sn*d)/rx)+sq((sn*across+cs*d)/rz));
        const gap=radial-clamp(radial,inner,rim);
        const crest=exposed*Math.exp(-sq(gap*radius/(.17+.132*r)));
        const lateral = Math.abs(offset-curl);
        const lane = r*(1.0-.27*drift);
        const width = .13 + .16*r+.031*d;
        const wake = smooth(-.08,.36,d)*(1-smooth(.12*tail,tail,d))
                     * Math.exp(-sq((lateral-lane)/width));
        const bow=Math.round(255*crest),tailStrength=Math.round(255*wake);
        if(bow>data[idx]){
          // Local roof height lets the outer rim drown first. The
          // detached wake retains the height of the whole stone.
          const roof=ry*Math.sqrt(Math.max(0,1-radial*radial))-dip;
          data[idx]=bow;
          data[idx+2]=Math.round(bow*clamp(roof/1.5,0,1));
        }
        if(tailStrength>data[idx+1]){data[idx+1]=tailStrength;data[idx+3]=Math.round(tailStrength*head);}
      }
    }
  }
  const texture = new THREE.DataTexture(data,nx,nz,THREE.RGBAFormat);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const lipRocks = rocks.filter(r => Math.abs(r.z - LIP) < r.rz &&
  r.y + r.ry > level(LIP) && Math.abs(r.x - center(LIP)) < width(LIP));
function sheetStrength(dx) {
  let attenuation = 0;
  for (const r of lipRocks) {
    const gap = Math.abs(dx + center(LIP) - r.x)/r.rx;
    attenuation = Math.max(attenuation,.78*(1.-smooth(.12,1.04,gap)));
  }
  return .43*noise(dx*.81,90)+.16*noise(dx*2.43,34)-attenuation;
}

// The curtain follows a ballistic arc. Its edges spread with the channel but
// the main jet stays about as wide as the sill, leaving cliff faces exposed.
function reach(begin,end,dz,columns,sheetStep,shoal=false,first=0,total=columns) {
  const stations=reachStations(begin,end,dz,sheetStep);
  const rows=stations.length-1,stride=columns+1;
  const n = (rows + 1) * stride;
  const index=reachIndices(rows,columns);
  const p = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const profile = new Float32Array(n * 4), section = new Uint8Array(3*n);
  const head = level(LIP);
  for (let j = 0; j <= rows; j++) {
    const z=stations[j];
    const x0 = center(z), w = width(z), y = level(z);
    const drop = clamp((head - y) / (head - level(TOE)), 0, 1);
    const arc = Math.sqrt(drop);
    const curtain = smooth(LIP - 0.07, LIP + .39, z) * (1 - smooth(TOE - .15, TOE, z));
    // Once the mean grade reaches zero the same field carries the bank tangent.
    const slope = (level(z - .08) - level(z + .08)) / .16;
    // At constant normalized cross-stream position u, the water column
    // moves sideways by (center' + u width') metres per downstream metre.
    const shift=(center(z+.08)-center(z-.08))/.16;
    const taper=(width(z+.08)-width(z-.08))/.16;
    const shore=shoal&&z>166&&z<250;
    const left=shore?bankPitch(z,-1):slope,right=shore?bankPitch(z,1):slope;
    for (let i = 0; i <= columns; i++) {
      const v = j * stride + i;
      const dx = waterColumn(first+i,total,w,z);
      const jet = (z >= LIP - 1 && z <= TOE + 1) ? sheetStrength(dx) : 0;
      const fallZ = LIP + (TOE - LIP) * arc + jet * arc * (1 - smooth(.77, 1, drop));
      p[3*v] = x0 + dx;
      p[3*v+1] = y;
      p[3*v+2] = z + (fallZ - z) * curtain;
      uv[2*v] = .5 + .5 * dx / w;
      uv[2*v+1] = (z - ZMIN) / (ZMAX - ZMIN);
      profile[4*v] = dx;
      // The fall trajectory is only used at the fall. Reuse the same
      // interpolant in the lake without another texture or sampler.
      profile[4*v+1] = z>135 ? windExposure(x0+dx,z) : arc;
      if(z>135)section[3*v]=Math.round(255*windExposure(x0+dx,z,1));
      section[3*v+1]=Math.min(255,Math.round(255*6/w));
      section[3*v+2]=clamp(Math.round(128+38*(shift+taper*dx/w)),0,255);
      profile[4*v+2] = z>=160 ? shoreGain(dx,w,z) : jet;
      profile[4*v+3] = dx<0 ? left : right;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('sectionData', new THREE.BufferAttribute(section, 3, true));
  g.setAttribute('profile', new THREE.BufferAttribute(profile, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

const shared = /* glsl */`
  #include <common>
  uniform sampler2D atlas, wakeMask, windMap;
  ${flowGLSL}
  uniform sampler2D windHeight;
  uniform float headSea, gustClock;
  uniform vec3 rollerPace;
  #ifdef SHOAL
    ${shoalGLSL}
    varying vec4 vShoal;
  #endif
  uniform vec4 fallPlane;
  uniform vec4 climate; // warm sun, storm fraction, optical clarity, polarizer
  uniform sampler2D frothMap, foamHistory;
  #ifdef HISTORY
    uniform vec2 foamBand;
    float detailWeight(float y) {
      float z=460.*y-200.;
      float d=min(z-foamBand.x,foamBand.y-z);
      return smoothstep(12.,32.,d);
    }
  #endif
  vec4 detail(vec2 uv0){
    #ifdef HISTORY
      if(uv0.y>=.78)return vec4(0.);
      float weight=detailWeight(uv0.y);
      if(weight<=0.)return vec4(0.);
      vec4 local=texture2D(foamHistory,uv0*vec2(1.,460./360.));
      local.ba*=weight;
      return local*(1.-smoothstep(.749,.78,uv0.y));
    #else
      return vec4(0.);
    #endif
  }
  ${wakeCoordGLSL}
  varying vec2 vHull;
  uniform float clock, sheetClock, windForce;
  #ifdef STARTER_WATER
    // Compile just the existing 3D motion path for the first frames.
    const bool moving=true;
  #elif defined(SIMPLE_SHADOW)
    uniform bool moving;
  #else
    // The coarse moving camera path is exclusive to Economy. Let the
    // compiler remove it from both stages of the full water material.
    const bool moving=false;
  #endif
  varying vec4 vHydro;
  varying vec3 vLoad;
  varying float vLight, vRoll;
  uniform vec2 lipToe;
  uniform vec2 ends;
  uniform float sillWidth;
  uniform mat4 mirrorMatrix;
  varying vec4 vClip, vMirror, vProfile;
  varying vec3 vWorld, vPlane;
  varying vec2 vGrid;
  ${sinkUniforms}
`;

const vertexShader = shared + /* glsl */`
  #include <fog_pars_vertex>
  #include <shadowmap_pars_vertex>
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform highp sampler2DShadow sunlightDepth;
    // A solar radius of .00465 rad covers 41 cm at 88 m. Approximate
    // the disk for distant pines at vertex rate using the same depth
    // attachment as the fragment pass. Keep a point sample in the river.
    float disk(vec3 p,vec2 axis){
      vec3 a=vec3(axis,0.),b=vec3(-axis.y,axis.x,0.);
      return texture(sunlightDepth,p+a)+texture(sunlightDepth,p-a)
            +texture(sunlightDepth,p+b)+texture(sunlightDepth,p-b);
    }
    float lakeSun(vec4 coord,float z){
      vec3 p=coord.xyz/coord.w;
      p.z+=directionalLightShadows[0].shadowBias;
      if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,vec3(1.))))return 1.;
      float lit=texture(sunlightDepth,p);
      if(z>147.){
        #ifdef SIMPLE_SHADOW
          float wide=(lit+disk(p,vec2(.927,.375)*(.33/152.)))*.2;
          lit=mix(lit,wide,moving?.62:1.);
        #else
          float outer=disk(p,vec2(.927,.375)*(.41/152.));
          float inner=disk(p,vec2(.308,.680)*(.41/152.));
          lit=(lit+outer+inner)/9.;
        #endif
      }
      return mix(1.,lit,directionalLightShadows[0].shadowIntensity);
    }
  #endif
  ${rollerGLSL}
  ${rollerReliefGLSL}
  ${impactGLSL}
  uniform sampler2D riverStage,wakeMap;
  #ifdef RESERVOIR
    uniform float lakeDrop;
  #endif
  uniform bool rising,rapidCamera;
  ${bankGLSL}
  attribute vec4 profile;
  attribute vec3 sectionData;
  ${gravityGLSL}
  ${lakeSwellGLSL}
  ${swashGLSL}
  ${sinkVertex}
  uniform vec2 deltaGrid;
  void main() {
    vec4 hydro = flowAt(uv);
    vec2 st = position.xz;
    float foamZone = hydro.a;
    float z = mix(ends.x, ends.y, uv.y);
    float fall = smoothstep(lipToe.x - 0.2, lipToe.x + 0.42, z)
               * (1. - smoothstep(lipToe.y - .15, lipToe.y + .32, z));
    float fade = z>=160. ? profile.z :
      (1. - smoothstep(.87, 1.02, abs(uv.x * 2. - 1.))) * (1. - fall);
    vec4 swell = texture2D(atlas, st * vec2(.023, .042) + vec2(-.016,-.034)*clock);
    vec4 ripple = texture2D(atlas, st * vec2(.053,.067) + vec2(.013,-.087)*clock);
    float amp = (.038 + .21*foamZone) * fade;
    vec3 world = position;
    float bankWeight=0.;
    vec2 bankNormal=vec2(0.);
    vec2 stage=vec2(0.);
    // 1/(4 * half-width), and dx/dz at constant u. The factor four
    // includes the full width and the two-sided difference stencil.
    vec2 metric=vec2(sectionData.y/24.,(255.*sectionData.z-128.)/38.);
    if(rising){
      vec4 section=texture2D(riverStage,vec2(.5,uv.y));
      stage=section.rg;
      // The mesh continues 1.05 m past the channel edge. Spread the
      // front across those vertices too, to avoid a stretched triangle
      // where the surface first meets an advancing bank.
      float strip=smoothstep(28.5,32.5,z)*(1.-smoothstep(79.5,83.5,z));
      float band=.14+4.2*metric.x*strip;
      float f=saturate((abs(uv.x*2.-1.)-.86)/band);
      float wing=f*f*(3.-2.*f);
      float reach=2.95*smoothstep(.0,.11,stage.x)+5.65*stage.x;
      if(z>28.&&z<84.&&wing>0.){
        float side=sign(profile.x);
        reach=max(0.,reach+(side>0.?section.a:section.b));
        float edge=abs(profile.x)*(1.-1./abs(uv.x*2.-1.))+wing*reach;
        if(edge>0.){
          float along;
          vec4 bank=bankFront(edge,side,z,along);
          float lateral=smoothstep(.0,.1875,edge);
          bankWeight=lateral*smoothstep(.001,.035,stage.x)*strip;
          bankNormal=bank.yz*lateral;
          world.y+=bank.x*lateral;
          // Fast runout ruffles the sky reflection along the waterline.
          // Stay below the threshold for a whitewater roller.
          vec2 wash=vec2(bank.w,along);
          float rough=.14*smoothstep(.025,.88,length(wash));
          hydro=mix(hydro,vec4(wash,0.,rough),bankWeight);
          fade*=1.-bankWeight;
        }
      }
      world.y+=stage.x;
      world.x+=sign(profile.x)*wing*reach;
      metric.x/=1.+reach*(24./band)*f*(1.-f)*metric.x;
      float t=saturate(stage.x/.11);
      metric.y-=sign(profile.x)*wing*stage.y*(5.65+(2.95*6./.11)*t*(1.-t));
    }
    world.y+=hydro.z*fade+amp*(1.-bankWeight)*(swell.b+ripple.b-1.);
    #ifdef SPECTRAL
    vec2 phasePoint=st;
    float strength=fade*windForce*(1.-.72*foamZone);
    #ifdef SHOAL
      vShoal=localShoal(st);
      phasePoint+=windBearing*vShoal.x;
      strength*=vShoal.w;
    #endif
    float swellHeight=texture2D(windHeight,phasePoint/26.4).r;
    world.y += swellHeight*.88*strength;
    #ifdef SHOAL
      vec2 crossSlope=vec2(0.);
      if(st.y>160.){
        vec3 packet=lakePacket(st);
        world.y+=strength*packet.z;
        crossSlope=strength*packet.xy;
      }
    #endif
    // The shallow circular orbit sharpens windward crests and softens
    // troughs. Move the mesh opposite its local normal on the open lake.
    // Upstream only the wind height contributes. Leave the orbital
    // texture fetch inside its nonzero part of the inlet taper.
    float orbit=smoothstep(148.,173.,z);
    if(orbit>0.){
      vec2 tilt=texture2D(windMap,phasePoint/26.4).rg-.5;
      #ifdef SHOAL
        tilt+=vShoal.yz*dot(tilt,windBearing);
      #endif
      world.xz-=.154*strength*tilt*orbit;
    }
    #else
    // The portable path keeps a few gravity components on the mesh.
    vec3 waveS,waveC;
    gravityWaves(st,clock,headSea,waveS,waveC);
    vec3 ampW = vec3(.014,.011,.009)*fade*windForce*(.68+.57*swell.b)*(1.-.72*foamZone);
    world.y += dot(waveS,ampW);
    vec3 dW = waveC*ampW;
    #endif
    // Six overlapping groups travel across each standing jump. Reuse
    // the same height and its derivatives for buoyancy, air and light.
    float energy = fade*smoothstep(.17,.65,foamZone)*smoothstep(.48,3.1,length(hydro.rg));
    energy *= .43+.84*swell.b;
    vec3 packet=energy>.0001?train(st,swell.b)*energy:vec3(0.);
    packet+=impactWave(st,clock)*fade;
    vec2 slope=packet.xy;
    #ifdef SHOAL
      slope+=crossSlope;
    #endif
    float grade=profile.w;
    #ifdef SHOAL
      if(position.z>166. && position.z<250.){
        grade=0.;
        float r=abs(2.*uv.x-1.);
        if(r>.29 && fade>0.){
          float margin=abs(profile.x)*(1.-r)/r;
          vec3 lap=shoreWaves(position.z,profile.x,margin,profile.w)
            *(fade*windForce*(1.-.72*foamZone));
          world.y+=lap.z;
          slope+=lap.xy;
        }
      }
    #endif
    vRoll=packet.z;
    world.y += vRoll;
    #ifdef HISTORY
      // Only a breaking crown carries a raised layer of froth. Modulate
      // its thickness with the local upstroke, never the lake swell.
      vec4 boil=detail(uv);
      float crown=smoothstep(.025,.171,hydro.z+vRoll+boil.b)*min(1.,energy);
      float lift=crown*boil.r*detailWeight(uv.y)*(.017+.022*ripple.b+.015*smoothstep(-.12,.15,boil.a));
      float boilHeight=(boil.b+lift)*fade;
      #ifdef SIMPLE_SHADOW
        // Filter the head and the short fold to the coarser crests.
        float live=smoothstep(0.,.54,energy)*detailWeight(uv.y);
        float p=hydro.z+vRoll+boil.b;
        vec3 fold=lipFold(atlas,st,clock,p,boil,live,swell.b,ripple.b);
        float rise=.82*rollerRise(p,boil,live)+fold.z;
        world.xz+=.81*rollerShift(packet.xy,live,hydro.xy,p,boil);
        world.y+=rise;
        float lip=live*smoothstep(.068,.2,p);
        slope+=fold.xy+lip*.537*packet.xy;
        vRoll+=.44*rise;
      #else
        // Orbital motion crowds the front of the advancing wave. Only
        // the pressurised, rising part of the crest travels over it.
        float live=smoothstep(0.,.54,energy)*detailWeight(uv.y);
        float p=hydro.z+vRoll+boil.b;
        vec3 fold=lipFold(atlas,st,clock,p,boil,live,swell.b,ripple.b);
        float rise=rollerRise(p,boil,live)+fold.z;
        slope+=fold.xy;
        world.xz+=rollerShift(packet.xy,live,hydro.xy,p,boil);
        world.y+=rise;
        vec2 along=hydro.xy*inversesqrt(1.+dot(hydro.xy,hydro.xy));
        float lip=live*smoothstep(.068,.2,p);
        slope+=lip*(.42*packet.xy+.65*along*min(0.,dot(along,packet.xy)));
        vRoll+=.44*rise;
      #endif
      world.y+=boilHeight;
      vRoll+=boilHeight;
    #endif
    world.y += .25 * profile.z * (1.-smoothstep(.35,1.5,abs(z-lipToe.x)));
    // Skip the curtain texture away from the falling sheet.
    if(fall>0.)world.z += fall * .32 * (texture2D(atlas, vec2(profile.x * .12, profile.y - sheetClock * .66)).b-.42);

    // Slopes from the simulated surface provide smooth crests over the
    // background channel gradient, even at a low geometric resolution.
    vec2 hydraulic=flowSlope(uv,deltaGrid);
    hydraulic*=vec2(metric.x,.5/460.)/deltaGrid;
    hydraulic.y-=metric.y*hydraulic.x;
    vPlane = normalize(vec3(hydraulic.x * fade - slope.x+bankNormal.x, 1.,
                 grade + hydraulic.y * fade - slope.y + stage.y+bankNormal.y));
    #ifndef SPECTRAL
      vPlane.xz -= vec2(dot(dW,vec3(.88,-1.5,.21)),dot(dW,vec3(1.87,1.23,3.11)));
    #endif
    if(wakeRegion.z>0.){
      vec2 q=wakeCoord(world.xz);
      float d=max(abs(q.x),abs(q.y));
      // Displace the broad part of each diverging wake on the mesh. The
      // pixel pass samples the uncropped gradients at full tile resolution.
      if(d<.5)world.y+=texture2D(wakeMap,.5+q).r*wakeGain(world.xz)*fade;
    }
    // A rising lip can reach the near plane even at the river's 66 cm
    // flight floor. Ease the highest crests close to the lens and keep
    // the two diving areas independent of this adjustment.
    float high=world.y-cameraPosition.y+.311;
    if(!rapidCamera && high>0. && cameraPosition.z>10. && cameraPosition.z<147.){
      vec2 d=world.xz-cameraPosition.xz;
      float r2=dot(d,d);
      if(r2<.98*.98){
        float lens=1.-smoothstep(.31*.31,.98*.98,r2);
        lens*=smoothstep(10.,18.,cameraPosition.z)*(1.-smoothstep(139.,147.,cameraPosition.z));
        // At the centre the excess tends to 9.5 cm, leaving 21.6 cm
        // of headroom. Apply the same derivative to the broad slope.
        float t=high/(high+.095);
        world.y-=lens*high*t;
        vPlane.xz*=1.-lens*t*(2.-t);
        vPlane=normalize(vPlane);
      }
    }
    #ifdef RESERVOIR
      stage.x-=lakeDrop*smoothstep(164.,191.,position.z);
      world.y-=lakeDrop*smoothstep(164.,191.,position.z);
      pullSurface(world,vPlane);
    #endif
    vWorld = world;
    float exposure=z>135.?mix(profile.y,sectionData.x,headSea):profile.y;
    // The waterfall occupies negative z. Reuse its cross-stream varying
    // on the disjoint flood reach, with a full metre of unused margin.
    vProfile = vec4(z>0.?bankWeight:profile.x,exposure,stage.x,fall);
    vGrid = uv;
    vec2 rel = world.xz - hullPose.xy;
    vHull = vec2(dot(rel,vec2(hullPose.w,-hullPose.z)),dot(rel,hullPose.zw));
    vec4 worldPosition = vec4(world, 1.);
    vec4 mvPosition = viewMatrix * worldPosition;
    vec3 transformedNormal = mat3(viewMatrix) * vPlane;
    vClip = projectionMatrix * mvPosition;
    vMirror = mirrorMatrix * worldPosition;
    gl_Position = vClip;
    #include <shadowmap_vertex>
    vLight = 1.;
    vHydro = hydro;
    // Moving Economy shades from interpolated loads. Every other path
    // uses this same interpolant for the local grid metric.
    vLoad = vec3(metric,0.);
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      // Height already added to this vertex by the advected crown.
      vLoad.z=lift*fade;
    #endif
    if(moving)vLoad=loadAt(uv).rgb;
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      if(world.z>147.||moving)vLight=lakeSun(vDirectionalShadowCoord[0],world.z);
    #endif
    #include <fog_vertex>
    #ifdef USE_FOG
      // The solar path and the thin layer of air over the lake use radial range.
      if(world.z>148.)vFogDepth=mix(vFogDepth,.9*length(mvPosition.xyz),smoothstep(148.,173.,world.z));
    #endif
  }
`;

const fragmentShader = shared + /* glsl */`
  #include <packing>
  #include <fog_pars_fragment>
  #include <shadowmap_pars_fragment>
  uniform sampler2D reflection, vesselReflection, reflectDepth, sceneColor, sceneDepth, rainMap;
  uniform sampler2D wakeSurface,wakeDrift;
  uniform vec4 wakeAdvection;
  uniform vec4 floatPair;
  uniform bool wakeResolved;
  uniform mat4 projectionMatrix, mirrorInverse;
  uniform vec2 clipPlanes;
  uniform vec3 sunDir;
  uniform bool waterline;
  float interfaceTag;
  #ifdef PORT_NORMAL
    ${portPack}
  #endif
  uniform int mode;

  ${rockWakeGLSL}
  ${breakingGLSL}
  float sunVisibility(float openWater) {
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      DirectionalLightShadow light = directionalLightShadows[0];
      #if defined(SIMPLE_SHADOW) && !defined(SINGLE_PCF)
        vec3 p = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
        if (any(lessThan(p,vec3(0))) || any(greaterThan(p,vec3(1)))) return 1.;
        vec2 texel = 1. / light.shadowMapSize;
        vec2 f = fract(p.xy * light.shadowMapSize - .5);
        vec2 base = p.xy - f * texel;
        float cmp = p.z + light.shadowBias;
        float a = texture2DCompare(directionalShadowMap[0],base,cmp);
        float b = texture2DCompare(directionalShadowMap[0],base + vec2(texel.x,0.),cmp);
        float c = texture2DCompare(directionalShadowMap[0],base + vec2(0.,texel.y),cmp);
        float d = texture2DCompare(directionalShadowMap[0],base + texel,cmp);
        return mix(.12,1.,mix(mix(a,b,f.x),mix(c,d,f.x),f.y));
      #else
        #ifndef SIMPLE_SHADOW
          // In deep water only a small share of the direct light still
          // needs per-pixel occlusion. One bilinear comparison suffices.
          if(openWater>=.999){
            vec3 p=vDirectionalShadowCoord[0].xyz/vDirectionalShadowCoord[0].w;
            p.z+=light.shadowBias;
            if(any(lessThan(p,vec3(0.)))||any(greaterThan(p,vec3(1.))))return 1.;
            return mix(1.,texture(sunlightDepth,p),light.shadowIntensity);
          }
        #endif
        return getShadow(directionalShadowMap[0], light.shadowMapSize, light.shadowIntensity,
          light.shadowBias, light.shadowRadius, vDirectionalShadowCoord[0]);
      #endif
    #else
      return 1.;
    #endif
  }
  uniform float terrainScale;
  vec2 terrainUV(vec2 uv){
    return vec2(uv.x,1.+(uv.y-1.)*terrainScale);
  }
  float thickness(vec2 uv) {
    return max(0., -perspectiveDepthToViewZ(textureLod(sceneDepth,terrainUV(uv),0.).r,
                    clipPlanes.x,clipPlanes.y) - vClip.w);
  }
  // Limit refraction along the ray before sampling depth. A fade tied to
  // the projected endpoint can reverse the UV gradient and show a doubled
  // band of gravel. Keep a positive gradient to all four screen edges.
  float availableRefraction(vec2 uv,vec2 offset){
    vec2 space=max(vec2(.00001),.5+(.5-uv)*sign(offset));
    vec2 fraction=abs(offset)/space;
    float m=max(fraction.x,fraction.y)/.674;
    return inversesqrt(1.+m*m);
  }
  float bedRange(vec2 screen,vec2 travel){
    // Use more of the new area only for downward travel. Preserve the
    // full headroom on the three unpadded edges. Even on the deepest
    // guard, the limiting displacement consumes at most .8425 of the
    // distance to the bottom of the target.
    float bias=min(.2,2.6*(1.-terrainScale));
    float y=travel.y-bias*min(0.,travel.y);
    return availableRefraction(terrainUV(screen),vec2(travel.x,y*terrainScale));
  }
  // The inverse view depth of a plane varies linearly along a
  // screen segment. Intersect the projected refracted ray with the
  // chord through two samples of the bed. The second sample can be
  // shorter than a full step near the edge of the render target.
  vec2 bedIntersection(float first,float last,float w,float dw,float edge){
    float top=edge*first*(w+last);
    float gap=w*(first-last)+edge*dw*(w+first)*(w+last)/max(.001,w+dw);
    // In a shallow view the initial covering plane may be too near.
    // Allow a longer path in the interior. This upper limit is itself
    // a smooth edge compression with the same limiting fraction as the first step.
    float ee=edge*edge, border=max(0.,1.-ee);
    float hi=edge*inversesqrt(sqrt(.0625*ee*ee+border*border));
    // The texture coordinate must stay on screen. Absorption and
    // focusing instead use the physical distance along the bent ray.
    float t=clamp(top/max(.000003,gap),.04*edge,2.);
    return vec2(min(t,hi),t);
  }
  // The signed gap to a surface at inverse axial depth d is
  // 1 - t*dw/(w+dw) - w*d. Keep the tightest sign-changing interval
  // among the two rightmost samples, falling back to the ray origin.
  float bedCorrection(float first,float last,float w,float dw,float e,float t,float d){
    float k=dw/max(.001,w+dw);
    float g=1.-t*k-w*d;
    float other=last/(w+last)-e*k;
    bool bracket=g*other<0.;
    float a=bracket?abs(other):first/(w+first);
    float b=bracket?abs(g):max(0.,-g);
    float delta=(bracket?e:0.)-t;
    return delta*b/max(.000001,a+b)*smoothstep(.002,.035,abs(g)*w);
  }
  // Refract the view into the bed. Both lenses consume the same
  // colour coordinate, water path and unbent terrain depth gap.
  vec4 bedRay(vec2 screen,vec3 V,vec3 ray,float depth){
    float basePath=thickness(screen);
    float radial=length(cameraPosition-vWorld)/max(.01,vClip.w);
    float vertical=min(depth,max(0.,basePath*radial*max(.21,V.y)));
    float distanceAlongRay=vertical/max(.52,-ray.y);
    // Project only the displacement to keep precision in the far lake.
    vec3 shift=mat3(viewMatrix)*ray*distanceAlongRay;
    vec4 projected=vClip+projectionMatrix*vec4(shift,0.);
    vec2 toBed=.5+.5*projected.xy/max(.001,projected.w)-screen;
    float edgeMask=bedRange(screen,toBed);
    float closestT=thickness(screen+toBed*edgeMask);
    float valid=smoothstep(.009,.12,closestT)*step(.001,projected.w);
    float dw=projected.w-vClip.w;
    vec2 hit=bedIntersection(basePath,closestT,vClip.w,dw,edgeMask);
    #ifndef SIMPLE_SHADOW
      // At a ledge the two samples can belong to different surfaces.
      // If the fitted crossing moved away from the sample, check the
      // predicted depth there and tighten the bracket once.
      float refine=smoothstep(158.,165.,vWorld.z)*smoothstep(.07,.25,abs(hit.x-edgeMask))
                   *valid*smoothstep(.045,.64,edgeMask);
      if(refine>0.){
        vec2 uv=screen+toBed*hit.x;
        float d=textureLod(sceneDepth,terrainUV(uv),0.).r;
        float inverseZ=(1.-d)/clipPlanes.x+d/clipPlanes.y;
        hit+=refine*bedCorrection(basePath,closestT,vClip.w,dw,edgeMask,hit.x,inverseZ);
      }
    #endif
    vec2 uvBed=screen+toBed*(valid*hit.x);
    float stepLength=hit.y*vClip.w/max(.001,vClip.w+(1.-hit.y)*dw);
    float section=min(distanceAlongRay,basePath*radial);
    float confidence=valid*smoothstep(.045,.64,edgeMask);
    float path=mix(section,distanceAlongRay*min(1.77,stepLength),confidence);
    return vec4(uvBed,path,basePath);
  }
  vec3 swashLine(vec3 color,float h,float light,vec3 waves,vec3 curls){
    if(vWorld.z<=166. || h>=.144 || abs(vGrid.x-.5)<.36)return color;
    float crest=vWorld.y-(${level(166).toFixed(5)})-vProfile.z;
    float edge=1.-smoothstep(.016,.144,h);
    float flecks=smoothstep(.49,.8,curls.g+.62*(waves.r-.5)+.39*(curls.b-.5));
    float spill=smoothstep(.003,.056,crest)*smoothstep(166.,181.,vWorld.z);
    float foam=spill*edge*(.057+.71*flecks)*smoothstep(.002,.019,h);
    vec3 bubbles=vec3(.69,.78,.75)*(.24+.83*light)*(.68+.58*waves.b);
    return mix(color,bubbles,foam);
  }
  vec3 flowColor(float speed) {
    vec3 blue = vec3(.024,.065,.166);
    vec3 cyan = vec3(.024,.418,.355);
    vec3 yellow = vec3(1.22,.7,.18);
    return mix(mix(mix(blue,cyan,smoothstep(0.,2.5,speed)),yellow,smoothstep(2.5,5.,speed)),
               vec3(2.),smoothstep(5.,6.,speed));
  }

  // Sample velocity at each arrow origin using the local channel mapping.
  // The arrows remain rigid across shear zones and bends.
  float directionGlyph(vec2 worldXZ) {
    vec2 cell = mod(worldXZ + 1.25, 2.5) - 1.25;
    mat2 worldJ = mat2(dFdx(worldXZ),dFdy(worldXZ));
    mat2 hydroJ = mat2(dFdx(vGrid),dFdy(vGrid));
    if (abs(determinant(worldJ)) < 1.e-9) return 0.;
    vec2 centerUV = vGrid - hydroJ * inverse(worldJ) * cell;
    vec2 flow = flowAt(centerUV).rg;
    if(vWorld.z>1.&&vProfile.x>.5)flow=vHydro.xy;
    float speed = length(flow);
    vec2 dir = flow / max(.0001,speed);
    vec2 r = vec2(abs(dot(cell,vec2(-dir.y,dir.x))),dot(cell,dir));
    float len = .34 + .38*smoothstep(0.,6.,speed);
    float line = length(r-vec2(0.,clamp(r.y,-len,len)));
    vec2 tip = r - vec2(0.,len);
    vec2 wing = vec2(.21,-.27);
    float barb = length(tip-wing*saturate(dot(tip,wing)/dot(wing,wing)));
    float aa = min(.07,max(length(worldJ[0]),length(worldJ[1]))*.5);
    return (1.-smoothstep(.038-aa,.043+aa,min(line,barb)))
      * smoothstep(.12,.32,speed)*(1.-smoothstep(27.,55.,vClip.w));
  }

  ${fallsGLSL}

  ${opticsGLSL}
  ${siltGLSL}
  ${siltSurfaceGLSL}
  ${windowGLSL}

  // The patch is much finer than a lake triangle. Apply its actual height
  // differences to reflection and refraction without moving coarse vertices.
  vec4 wavelet(vec2 xz) {
    if(wakeRegion.z<=0.)return vec4(0.);
    vec2 q=wakeCoord(xz);
    if(max(abs(q.x),abs(q.y))>.498)return vec4(0.);
    q+=.5;
    vec4 w=texture2D(wakeSurface,q);
    vec2 slope=w.rg;
    if(!wakeResolved){
      vec2 d=vec2(wakeRegion.z*wakeRegion.w,0.);
      slope=vec2(texture2D(wakeSurface,q-d).r-texture2D(wakeSurface,q+d).r,
                 texture2D(wakeSurface,q-d.yx).r-texture2D(wakeSurface,q+d.yx).r);
    }else{
      // In the outer half texel the old pair of clamped heights sees
      // less than a full difference. Restore that fraction on each axis.
      slope*=min(vec2(1.),.5+min(q,1.-q)*vec2(textureSize(wakeSurface,0)));
    }
    return vec4(clamp(slope*(.48/wakeRegion.w),vec2(-.57),vec2(.57)),w.ba);
  }

  ${hullLightGLSL}
  float boatSun() {
    return 1.-.91*boatShade(vHull,sunDir,0.);
  }

  // Mist scatters diffuse light back into foam in the shadow of the
  // lip. Only the landing fans and their immediate surroundings brighten.
  vec3 foamIllumination(float light,vec4 fan,float grain){
    if(vWorld.z< -17.){
      float bounce=.27*max(fan.w,fan.z)+.16*(1.-smoothstep(-30.,-17.,vWorld.z));
      light+=(1.-light)*(.84+.38*grain)*bounce*smoothstep(-35.,-32.,vWorld.z);
    }
    return mix(vec3(.141,.182,.209),vec3(.966,1.04,1.02),light);
  }
  vec3 crestLightThrough(vec3 N,vec3 V,vec2 slope,float surge,float tke,float light,float fresnel){
    // Forward scattering belongs on the thin face of a breaking crest.
    // A static pressure hump in a deep pool used to turn an entire
    // sunlit triangle solid green. Preserve its reflected radiance.
    float thin=smoothstep(.015,.234,vRoll+surge)
      *smoothstep(.135,.57,tke+.28*length(slope))
      *(.32+.68*smoothstep(.1,.47,dot(N,sunDir)));
    float through=smoothstep(.09,.96,dot(-V,sunDir));
    return vec3(.026,.212,.158)*thin*through*light*(1.-fresnel);
  }

  // Subsurface air and the film at the surface have distinct sources
  // and lifetimes. Scatter under the interface before reflecting the sky.
  vec3 aerated(vec3 water,vec3 load,vec4 churn,vec2 gradG,vec3 ray,float path,
               vec3 N,float lit,vec3 breakup,float pockets){
    if(vWorld.z>=149.)return water;
    float depth=clamp(path,0.,.34);
    float air=.6*load.r;
    #ifdef HISTORY
      // Linearize the refracted sample at a mean depth of 9 cm. Reuse
      // the G values from the same taps that provided the film slopes.
      float dist=min(depth,.09/max(.54,-ray.y));
      float offset=clamp(dot(gradG,ray.xz)*dist,-.26,.26);
      air=mix(air,max(churn.g+offset,.24*load.r),detailWeight(vGrid.y));
    #endif
    float body=clamp(air+.28*dot(breakup-.5,vec3(.48,.52,.62)),0.,1.);
    // A wet roller leaves a pale trail below the gaps in its film.
    // Use the overlap of the two transported populations. Old rafts
    // without air underneath and the clear lanes keep their old depth.
    float cloud=0.;
    #ifdef HISTORY
      float overlap=min(churn.g,.79*churn.r+.21*air);
      cloud=smoothstep(3.,15.,vWorld.z)*detailWeight(vGrid.y)
            *smoothstep(.282,.593,overlap+.18*clamp(pockets,-1.,1.));
    #endif
    float thick=max(0.,body-.315+.156*cloud);
    // Projected bubble area for an effective 1 mm population. Average
    // transmittance over an exponential distribution of subpixel paths.
    float tau=48.*thick*thick*depth;
    float alpha=(1.-smoothstep(129.,149.,vWorld.z))*tau/(1.+tau);
    #if defined(HISTORY) && defined(SIMPLE_SHADOW)
      // The wide subsurface texels smear across the troughs.
      alpha*=1.-.16*detailWeight(vGrid.y)*smoothstep(-6.,4.,vWorld.z);
    #endif
    float face=clamp(.63+.84*max(0.,dot(N,sunDir))-.132*dot(gradG,sunDir.xz),.29,1.46);
    vec3 mint=mix(vec3(.012,.046,.044),vec3(.061,.17,.135),lit);
    vec3 pearl=mix(vec3(.106,.161,.164),vec3(.36,.518,.47),lit);
    vec3 bounce=mix(mint,pearl,.82*smoothstep(.544,.94,body));
    // The light returned by a dense cloud varies across its folds,
    // even where the transported air field has reached its ceiling.
    face*=1.+smoothstep(-9.,8.,vWorld.z)*clamp(pockets,-.62,.62);
    // Dense pockets return more diffuse light in the shade of a lip.
    float streak=cloud*smoothstep(.302,.693,body+.16*pockets);
    vec3 plume=mix(vec3(.125,.239,.201),vec3(.399,.718,.574),lit);
    return mix(water,mix(bounce*face,plume*(.25+.798*face),streak),alpha);
  }

  // Scatter from the submerged jet before evaluating the glossy surface.
  // Return a sparser layer of floating bubbles to lay over its reflection.
  vec4 propellerWash(inout vec3 water,vec3 ray,float path,float silt,vec4 waves,
                     vec4 swirls,vec4 trail,float lit){
    if(!motor || max(trail.a,trail.b)<=.002)return vec4(0.);
    vec2 q=vWorld.xz+texture2D(wakeDrift,.5+wakeCoord(vWorld.xz)).rg;
    q+=.097*(swirls.gr-.5)+.096*trail.rg;
    // Stop at the bed or the bottom of a 24 cm bubble layer. The
    // cloud rides the same current as the surface film, but its centre
    // lies halfway along the visible part of the refracted ray.
    float column=min(path,.24/max(.54,-ray.y));
    vec2 at=q+ray.xz*(.5*column);
    vec3 cloud=texture2D(frothMap,mat2(.82,.57,-.57,.82)*at*.41-.026*clock+wakeAdvection.xy,.84).rgb;
    vec3 film=texture2D(frothMap,q*.87+.038*waves.rg+clock*vec2(-.025,.013)+wakeAdvection.zw).rgb;
    float aft=-vHull.y-2.05;
    float core=(1.-smoothstep(.27,.89,abs(vHull.x)+.27*(waves.g-.5)))
              *(1.-smoothstep(.06,1.42,aft+.38*(cloud.b-.5)));
    // Some of the propeller stream is visible below the reflective
    // gap before any of the entrained air has reached the surface.
    float mass=cloud.r-.5,clump=cloud.b-.5,grain=film.b-.5;
    float plume=trail.a+.077*trail.b;
    float flocs=max(0.,1.+2.44*mass+2.34*clump+1.12*grain);
    float tau=2.43*plume*column*(1.-.84*core)*flocs;
    vec3 light=mix(vec3(.089,.153,.165),vec3(.298,.391,.366),lit);
    light*=1.-vec3(.08,.24,.32)*smoothstep(.105,.55,silt);
    water=mix(water,light*(1.-.38*climate.y),tau/(1.+tau));
    // At cruising speed the jet can release air through a thin film.
    // Resolve fresh patches where the two tracers overlap, with larger
    // rafts in the red channels and small bubble clumps in blue.
    float breaking=smoothstep(.109,.348,trail.a)*smoothstep(.034,.157,trail.b);
    float rafts=.39*mass+.45*(film.r-.5)+.36*(cloud.g-.5)+.57*clump+.59*grain;
    float fresh=smoothstep(-.084,.302,rafts+.058*(trail.a-.35));
    float islands=.88*trail.b+.22*trail.a+.65*mass+.79*clump+.56*grain;
    float aged=smoothstep(.38,.82,islands)*smoothstep(.026,.235,trail.b+.145*trail.a);
    // Count overlapping surface patches once. Allow a little diffuse
    // fill from the dense bright cloud just beneath the fresh bubbles.
    float density=(1.-.97*core)*max(.298*aged,.434*fresh*breaking);
    float foamLight=mix(lit,1.,.08*breaking);
    vec3 bubbles=mix(vec3(.15,.21,.25),vec3(.79,.87,.864),foamLight)*(.62+.54*grain+.19*clump)*(1.-.35*climate.y);
    return vec4(bubbles,density);
  }

  // Outside the foam history and the falls, a fast current can be
  // perfectly clear. With no breaking crest the wash below bounds both
  // film models. At .0021 the film is zero, and even the darkest hole
  // attenuates the surface by at most .375*smoothstep(0,.59,.0021)
  // or 0.00143%. Keep the contact, craft and wind terms in either case.
  bool clearLake(float z,float speed,vec4 flow,float foam,vec2 wake,float contact) {
    return z>162. && (
      (speed<.39 && foam<.075 && flow.a<.20) ||
      (vGrid.y>=.78 && flow.b+vRoll+.076*vPlane.z<=.021 &&
       max(.33*foam,max(.71*wake.x,.52*wake.y))+contact*.25*flow.a<=.0021)
    );
  }

  // On slower devices in motion, use interpolated hydraulics and
  // simplified shadows. Retain the projected bed over the lake.
  vec3 movingWater(vec2 screen, vec3 V, vec4 waves, vec4 swirls, vec4 trail, float visibility, vec2 aFine, vec2 bFine, float kFine, float gainFine) {
    float lit=visibility*vSunBeam;
    vec3 load = vLoad.rgb;
    // Downstream of the last channel rocks, spend these two reads
    // on terrain depth. Keep the advected ripples and wind spectrum.
    float lakeLens=smoothstep(158.,165.,vWorld.z);
    vec2 gustUV=vWorld.xz*vec2(.332,.59)+clock*vec2(-.19,-.16);
    vec2 rockUV=vGrid+(swirls.rg-.5)*vec2(.047,.0038);
    vec2 gustX=dFdx(gustUV),gustY=dFdy(gustUV);
    vec2 rockX=dFdx(rockUV),rockY=dFdy(rockUV);
    vec4 wind=vec4(.5,.5,waves.b,.5);
    vec2 wake=vec2(0.);
    if(vWorld.z<158.){
      vec4 gust=textureGrad(atlas,gustUV,gustX,gustY);
      wind=mix(gust,wind,smoothstep(155.,158.,vWorld.z));
      wake=rockWake(textureGrad(wakeMask,rockUV,rockX,rockY),vProfile.z);
    }
    vec2 slope = ((waves.rg-.5)*.77+(wind.rg-.5)*.58+(swirls.rg-.5)*.33)
               * (.058+.92*vHydro.a) * (1.+.78*wake.x+.58*wake.y);
    vec2 longSlope;
    slope+=surfaceWind(vWorld.xz,swirls.rg-.5,vHydro.a,longSlope);
    slope+=trail.rg+(motor?.216:.097)*trail.a*(waves.rg-.5);
    vec4 churn=detail(vGrid);
    // A shelf cell has lateral momentum, without the roller and
    // entrained air of the adjacent channel cell.
    float bankFilm=1.-.88*(vWorld.z>1.?vProfile.x:0.);
    load.r*=bankFilm;
    churn.rg*=bankFilm;
    #ifdef HISTORY
      // Use the fragment quad to estimate both slopes in metres on
      // the coarse film. This avoids four more reads during movement.
      float turbulent=smoothstep(.28,.82,vHydro.a);
      float filmRim=.036*turbulent*detailWeight(vGrid.y)*churn.r;
      vec3 filmPos=vec3(vWorld.x,.67*churn.b+filmRim,vWorld.z);
      vec3 grad=cross(dFdx(filmPos),dFdy(filmPos));
      vec2 detailSlope=grad.xz*(sign(grad.y)/max(2.e-7,abs(grad.y)));
      slope+=clamp(detailSlope,vec2(-.19),vec2(.19))*turbulent;
    #endif
    vec3 N = normalize(vPlane + vec3((.78+.22*lakeLens)*slope.x,0.,slope.y));
    vec3 ray=refract(-V,N,.7502);
    vec2 offset = vec2(dot(slope,vec2(viewMatrix[0].x,viewMatrix[2].x)),
                       dot(slope,normalize(V.xz+vec2(.0001))));
    float path = load.g / sqrt(.43722+.56278*V.y*V.y);
    vec2 toBed=-offset*.042*saturate(path);
    vec2 refractedUV=screen+toBed*bedRange(screen,toBed);
    float drop=load.g;
    if(lakeLens>0.){
      vec4 crossing=bedRay(screen,V,ray,load.g);
      refractedUV=mix(refractedUV,crossing.xy,lakeLens);
      path=mix(path,crossing.z,lakeLens);
      drop=mix(drop,crossing.z*max(.52,-ray.y),lakeLens);
    }
    vec3 bottom = texture2D(sceneColor,terrainUV(refractedUV)).rgb;
    if(wakeRegion.z>0. && drop<3.4){
      vec2 hit=vWorld.xz+mix(-.7502*V.xz,ray.xz,lakeLens)*path;
      bottom*=1.-.73*bottomShade(hit,sunDir,drop,N.xz)*(1.-.76*climate.y);
    }
    float shelf=smoothstep(161.,174.,vWorld.z)*(1.-smoothstep(.84,2.09,load.g));
    bottom*=mix(vec3(1.),vec3(1.08,1.23,.969),shelf);
    vec3 water = scatter(load,lit,lit,path,drop,bottom,waves.b,vHydro.z,N,V);
    water=stirredBed(water,ray,drop,lit,swirls.rg-.5);
    float pockets=dot(waves.rg-swirls.gr,vec2(.94,1.4))+.71*(waves.b-swirls.b);
    water=aerated(water,load,churn,vec2(0.),ray,path,N,lit,vec3(waves.b,swirls.b,wind.b),pockets);
    vec4 prop=propellerWash(water,ray,path,load.b,waves,swirls,trail,lit);
    // Project a point along the reflected ray in world space. Keep the
    // larger shifts for the distant horizon and soften the finest glints.
    vec3 R=reflect(-V,N);
    R.y=max(R.y,.006);
    vec4 reflected=mirrorMatrix*vec4(vWorld+R*36.,1.);
    vec2 mirrorUV=reflected.xy/max(.001,reflected.w);
    vec3 environment=texture2D(reflection,mirrorUV,-.35).rgb;
    float rim=max(abs(mirrorUV.x-.5),abs(mirrorUV.y-.5));
    vec3 sky=mix(vec3(.136,.219,.239),vec3(.39,.52,.641),smoothstep(.06,.4,R.y));
    environment=mix(min(environment*.88,vec3(.87)),sky,smoothstep(.441,.5,rim));
    float fresnel=filmFresnel(V,N,path);
    water = mix(water,environment,fresnel);
    water+=crestLightThrough(N,V,slope,vHydro.b,vHydro.a,lit,fresnel);
    water+=directSun(V,N,longSlope,visibility,vHydro.a,fresnel);
    float speed=length(vHydro.xy);
    if(!clearLake(vWorld.z,speed,vHydro,load.r,wake,0.)) {
      float fast=smoothstep(.39,2.04,speed);
      float front=spilling(dot(vPlane.xz,vHydro.xy)/(speed+.1),churn.a,waves.b);
      float crest=smoothstep(.021,.233,vHydro.b+vRoll+.076*vPlane.z)*(.31+.78*front);
      vec4 fan=plungePool(vWorld.xz,vProfile.z,waves.rgb);
      // The transported film returns to the coarse flow field outside
      // the active window and on GPUs without float colour attachments.
      float base=.33*load.r;
      float fanWash=.81*fan.z+.34*fan.w;
      #ifdef HISTORY
        float fine=detailWeight(vGrid.y);
        base=mix(base,max(churn.r*(.726+.088*fan.w),.11*load.r),fine);
        fanWash=mix(fanWash,.63*fan.z+.22*fan.w,fine);
        churn.r*=fine;
      #endif
      float wash=max(max(base,fast*max(.71*wake.x,.52*wake.y)),
                     max(fanWash,crest*(.48+.14*vHydro.a)*fast));
      wash=max(wash,.224*load.r+.198*crest*fast+.166*churn.r);
      wash+=.078*abs(churn.a);
      float rolling=max(fan.w,fast*smoothstep(.36,.86,vHydro.a));
      vec2 warp=.051*(waves.rg-.5)+.040*(swirls.gr-.5);
      vec2 size=vec2(.396,.350);
      vec3 grains=mix(texture2D(frothMap,aFine*size+warp).rgb,
                      texture2D(frothMap,bFine*size+warp).rgb,kFine);
      grains=.5+(grains-.5)*gainFine;
      float body=.69*(swirls.b-.5)+.59*(waves.b-.5);
      float weave=body+.55*(grains.r-.5)+.35*(grains.g-.5)
                  +.27*(grains.b-.5)+.22*(wind.b-.5);
      float opacity=wash+.84*weave;
      float cover=1.;
      #if defined(HISTORY) && defined(SIMPLE_SHADOW)
        // Two taps in motion. Split the film across the accelerating
        // rim using the same velocity and noise as the normal field.
        float strip=fine*fast*smoothstep(-9.,8.,vWorld.z)*(1.-smoothstep(129.,149.,vWorld.z))
                   *smoothstep(.105,.395,vHydro.a);
        float rim=strip*smoothstep(.14,.54,wash);
        float jet=clamp(7.45*churn.b+.81*churn.a,-1.,1.);
        float cells=.53*body+dot(grains.gb-.5,vec2(.86,.77));
        float gaps=smoothstep(.12,.54,-cells-.24*weave-.153*jet);
        opacity+=strip*(.55*cells-.75*max(0.,wash-.418));
        opacity+=rim*(.15*jet+.22*body-.41*gaps);
        cover-=.73*rim*gaps;
      #endif
      float froth=smoothstep(.314,.738,opacity)*smoothstep(.077,.354,wash)*cover;
      float face=.48+.52*saturate(dot(N,sunDir)+.39);
      face*=1.+clamp(dot(rolling*(wind.rg-.5),sunDir.xz),-.42,.52);
      float crestLight=crest*.52*smoothstep(.39,.82,swirls.b+.26*grains.b);
      crestLight+=rolling*(.18+.61*crest)*smoothstep(.51,.84,grains.b+.37*(wind.b-.5));
      #if defined(HISTORY) && defined(SIMPLE_SHADOW)
        crestLight*=1.-.32*strip;
        water*=1.-.19*strip*(1.-froth);
        face*=1.+rim*clamp(.86*cells+.22*jet-.71*gaps,-.69,.57);
      #endif
      vec3 foamLight=foamIllumination(lit,fan,grains.r);
      foamLight*=mix(vec3(1.),vec3(.68,.749,.792),climate.y)*mix(vec3(1.),vec3(1.16,.848,.664),climate.x);
      vec3 spume=foamLight*face*(.26+.65*grains.b+.43*grains.g+.19*wind.b+crestLight+.52*fan.z);
      float occlusion=smoothstep(.0,.59,wash)*(1.-smoothstep(.01,.25,grains.r));
      water*=1.-(.24+.135*rolling)*occlusion;
      water=mix(water,spume,froth*(.75+.24*grains.r));
    }
    water *= 1. - .19*wake.x - .26*(1.-smoothstep(0.,.22,load.g));
    water=swashLine(water,load.g,lit,waves.rgb,swirls.rgb);
    if (vProfile.w > .001) water = mix(water,waterfall(bottom,vLight*vSunBeam),vProfile.w);
    return mix(water,prop.rgb,prop.a);
  }

  // The solver supplies the waves drifting astern. In the immediate
  // vicinity of the hull, add a soft contact shadow and twin breaking ridges.
  vec3 hullWater(vec3 color, vec4 waves, vec4 swirls, vec4 trail, float lit) {
    if(!motor && trail.b>.002){
      vec2 q=vWorld.xz+.062*(swirls.gr-.5)+.13*trail.rg;
      q+=.061*trail.a*vec2(sin(clock*1.63+q.x*3.6),cos(q.y*5.8-clock*1.34));
      vec3 grain=texture2D(frothMap,mat2(.82,.57,-.57,.82)*q*.41-.026*clock+wakeAdvection.xy).rgb;
      vec3 bits=texture2D(frothMap,q*.87+.06*waves.rg+clock*vec2(-.025,.013)+wakeAdvection.zw).rgb;
      float islands=.895*trail.b+.49*(grain.r-.5)+.45*(grain.g-.5)+.54*(bits.g-.5)+.24*(bits.b-.5);
      float density=smoothstep(.19,.71,islands)*smoothstep(.027,.33,trail.b);
      float aerated=smoothstep(.0,.62,trail.b)*(.24+.28*trail.a);
      color=mix(color,vec3(.056,.128,.114),aerated);
      vec3 bubbles=mix(vec3(.15,.21,.25),vec3(.79,.87,.864),lit)*(.104+.68*bits.b+.34*grain.g)*(1.-.35*climate.y);
      color=mix(color,bubbles,density*(.59+.39*bits.g));
    }
    // The plastic sits in a narrow dark meniscus. Reflected light
    // reappears in tiny broken highlights at its outside edge.
    if(abs(vWorld.z-floatPair.y)<3.){
      vec2 r=vWorld.xz-(vWorld.x<.5*(floatPair.x+floatPair.z)?floatPair.xy:floatPair.zw);
      float d=length(r)+.021*(waves.r+swirls.b-1.);
      color*=1.-.67*(1.-smoothstep(.159,.284,d));
      float rim=1.-smoothstep(.002,.031,abs(d-.224));
      color+=vec3(.51,.58,.49)*rim*lit*smoothstep(.42,.78,swirls.r);
    }
    if (hullPose.x > 1.e4 || abs(vHull.x) > 2. || abs(vHull.y) > 3.5) return color;
    if(motor){
      // Match the curved stations and transom in launch.js. Occlusion
      // ends at the raised stem rather than extending ahead of the bow.
      float u=clamp(vHull.y/2.05,-1.,1.);
      float beam=u<0.?.76-.096*u*u:.76*pow(max(.00001,1.-pow(u,2.1)),.79);
      float fore=vHull.y-1.987;
      float stern=-2.05+.154*vHull.x*vHull.x-vHull.y;
      float gap=max(abs(vHull.x)-beam,max(fore,stern));
      float shadow=1.-smoothstep(-.12,.236,gap);
      return color*mix(vec3(1.),vec3(.105,.148,.164),shadow);
    }
    vec2 q = vHull * vec2(1.92,.71);
    float occlusion = 1. - smoothstep(.18,1.51,dot(q,q));
    color *= mix(vec3(1.),vec3(.115,.19,.24),occlusion);
    float lengthwise = .97 - vHull.y;
    float distanceToCrest = abs(abs(vHull.x) - .147 - .265*lengthwise
                                  + .24*(waves.r-.5) + .22*(swirls.b-.5));
    float edge = 1. - smoothstep(.03,.11+.064*max(0.,lengthwise),distanceToCrest);
    float taper = smoothstep(.0,.44,lengthwise)*(1.-smoothstep(1.25,4.35,lengthwise));
    float lace = smoothstep(.12,.86,waves.b+.5*(swirls.b-.5));
    return mix(color,vec3(.88,1.12,1.17), (wakeRegion.z>0.?.081:.295)*edge*taper*lace);
  }

  ${stoneGLSL}
  // When two independent samples are mixed, their variances add with
  // squared weights. Integral of k²+(1-k)² over this cycle is 26/35.
  // Preserve that average, easing off for nearby, correlated samples.
  float flowGain(float k,float amount) {
    return 1.+amount*(.861892*inversesqrt(1.-2.*k*(1.-k))-1.);
  }
  ${sinkFragment}
  vec3 shadeRiver(vec2 screen) {
    if (mode == 2) {
      // Keep the diagnostic grain / morphology palette visible on the bed.
      return mix(texture2D(sceneColor, terrainUV(screen)).rgb,vec3(.028,.165,.172),.031);
    }
    vec4 velocity = moving||(vWorld.z>1.&&vProfile.x>0.) ? vHydro : flowAt(vGrid);
    float z = mix(ends.x, ends.y, vGrid.y);
    vec2 st = vWorld.xz;
    vec3 V = normalize(cameraPosition - vWorld);
    float tke = velocity.a;
    #ifdef HISTORY
      // Keep a material coordinate over an advancing lip. Sampling only
      // in horizontal projection stretches the bubbles down a steep face.
      st.y=mix(st.y,z,.84*(1.-smoothstep(120.,145.,z))*smoothstep(.42,.87,tke));
    #endif

    // Two overlapping advections reset to zero distortion when invisible.
    // Keep the phase gradient below .036 cycles/m. Even one 8-bit step in
    // the old sampled offset moved a fast ripple several pixels at once.
    const float rate = 1.65;
    const vec2 spanA=vec2(.19,.09),spanB=vec2(-.071,.17);
    vec2 wavePhase=vec2(dot(st,spanA),dot(st,spanB));
    float offset=.112*sin(wavePhase.x)+.063*sin(wavePhase.y);
    float phase = fract(clock*rate + .365 + offset);
    float phaseB = fract(phase + .5);
    float k = smoothstep(0.,1.,abs(2. * phase - 1.));
    // In the fast downstream tongue the bubbly surface of a hydraulic
    // jump rolls back over the jet. Limit the speed of the little holes
    // in that skin, keeping the local direction. The transported foam,
    // spray, maps, boat forces and sediment still see the full current.
    float currentSpeed=length(velocity.rg);
    vec2 skin=velocity.rg;
    #ifdef HISTORY
      float run=smoothstep(-9.,8.,z)*(1.-smoothstep(129.,149.,z));
      float roller=run*smoothstep(.22,.69,tke)*smoothstep(1.2,2.39,currentSpeed);
      float forward=velocity.g/(currentSpeed+.01);
      roller*=.945*smoothstep(.35,.85,forward);
      float hold=1.-roller*max(0.,1.-rollerPace.x/(currentSpeed+.01));
      if(mode==0)skin*=hold;
    #endif
    // The hidden reset must not replay exactly the same eddies.
    // Subtract this continuous background drift from both local offsets.
    vec2 drift=vec2(.186,1.786);
    vec2 origin=st-drift*clock;
    #ifdef HISTORY
      // Keep the reset position close to the passing trains. Correct
      // the two short advections for that motion exactly once.
      origin.y-=run*rollerPace.y;
      drift.y+=run*rollerPace.z;
    #endif
    vec2 travel=(skin-drift)/rate;
    vec2 a=origin-travel*(phase-.5),b=origin-travel*(phaseB-.5);
    vec4 waveA=texture2D(atlas,a*vec2(.075,.169)),waveB=texture2D(atlas,b*vec2(.075,.169));
    vec4 swirlA=texture2D(atlas,a*vec2(.168,.081)),swirlB=texture2D(atlas,b*vec2(.168,.081));
    vec4 waves=mix(waveA,waveB,k),swirls=mix(swirlA,swirlB,k);
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      vec2 ownA=.052*(waveA.rg-.5)+.039*(swirlA.gr-.5);
      vec2 ownB=.052*(waveB.rg-.5)+.039*(swirlB.gr-.5);
    #endif
    if (mode == 1) {
      float speed = currentSpeed;
      float streaks = smoothstep(.60,.79,swirls.b+.34*(.42-waves.a));
      vec3 base = flowColor(speed) * (.93+.16*swirls.b) + vec3(streaks)*.33;
      vec3 arrow = mix(vec3(2.1), vec3(.017,.063,.07),smoothstep(2.2,3.9,speed));
      return mix(base,arrow,directionGlyph(st)*(1.-vProfile.w));
    }
    bool hiddenSheet=vProfile.w>.001 && vProfile.y>.059 && vProfile.y<.994;
    float contrast=.76*smoothstep(.22,.64,tke)*smoothstep(.03,.44,dot(travel,travel));
    float gain=flowGain(k,contrast);
    waves.rgb=.5+(waves.rgb-.5)*gain;
    swirls.rgb=.5+(swirls.rgb-.5)*gain;
    vec4 trail=wavelet(st);
    #ifdef RESERVOIR
      trail.rg+=sprayHere.xy;
    #endif
    if(stoneCount>0)trail.rg+=stoneSlope(st);
    // Offset the fine layer by a quarter turn. Its fastest blend now
    // coincides with a single undiluted sample in the broader layer.
    float pFine=fract(phase+.25);
    vec2 aFine=origin-travel*(pFine-.5),bFine=origin-travel*(fract(pFine+.5)-.5);
    float kFine=smoothstep(0.,1.,abs(2.*pFine-1.));
    float gainFine=flowGain(kFine,contrast);
    if (moving) {
      float lit=vLight*boatSun();
      vec3 color=movingWater(screen,V,waves,swirls,trail,lit,aFine,bFine,kFine,gainFine);
      if(hiddenSheet)discard;
      return hullWater(color,waves,swirls,trail,lit*vSunBeam);
    }
    if(hiddenSheet)discard;
    vec3 load = loadAt(vGrid).rgb;
    // Preserve tight shadows at shallow rocks. The hull projection is
    // close to its receiver everywhere, including over deep water.
    float openWater=smoothstep(149.,171.,vWorld.z)*mix(.075,1.,smoothstep(.23,1.43,load.g));
    #ifdef SIMPLE_SHADOW
      const float softness=.66;
    #else
      const float softness=.89;
    #endif
    float terrainLight=mix(sunVisibility(openWater),vLight,softness*openWater);
    float visibility=terrainLight*boatSun();
    float light=visibility*vSunBeam;
    vec4 caps = mix(texture2D(atlas,aFine*.502 + swirls.rg * .075),
                    texture2D(atlas,bFine*.502 + swirls.rg * .075),kFine);
    caps.rgb=.5+(caps.rgb-.5)*gainFine;
    vec4 swell = texture2D(atlas, st * vec2(.041,.072) + clock * vec2(-.005,-.045));
    vec4 wind = texture2D(atlas, st*vec2(.332,.59) + clock * vec2(-.19, -.16));
    vec2 rippleUV = mat2(.83,-.56,.56,.83)*st*vec2(.63,.84) - clock*vec2(.12,.35);
    vec4 fleck = texture2D(atlas,rippleUV);
    vec2 slope = ((waves.rg-.5) * .61 + (swell.rg-.5) * .46
                + (wind.rg-.5) * .39 + (caps.rg-.5) * .43 + (fleck.rg-.5)*.40) * vec2(.78,1.);
    slope *= .036 + tke * .76;
    vec2 longSlope;
    slope+=surfaceWind(st,swell.rg-.5,tke,longSlope);
    vec2 curls = (swirls.rg - .5) * vec2(.047,.0038) + (waves.rg-.5) * vec2(.028,.0018);
    // Use this lookup for the bottom once past the last channel rocks.
    vec2 rockUV=vGrid+curls;
    vec2 rockX=dFdx(rockUV),rockY=dFdy(rockUV);
    vec2 wake=vec2(0.);
    if(vWorld.z<158.)wake=rockWake(textureGrad(wakeMask,rockUV,rockX,rockY),vProfile.z);
    slope *= 1. + .87*wake.x + .62*wake.y;
    slope+=trail.rg+(motor?.216:.097)*trail.a*(waves.rg-.5);
    vec4 churn=detail(vGrid);
    vec2 foamTilt=vec2(0.),gradG=vec2(0.);
    #ifdef HISTORY
      #ifdef SIMPLE_SHADOW
        vec2 dxF=vec2(1./96.,0.), dzF=vec2(0.,1./1840.);
        vec2 invSpan=vec2(96.*vLoad.x,2.);
      #else
        vec2 dxF=vec2(1./240.,0.), dzF=vec2(0.,1./3680.);
        vec2 invSpan=vec2(240.*vLoad.x,4.);
      #endif
      // Reuse the wave stencil for the rim of the transported foam.
      vec3 left=detail(vGrid-dxF).rgb,right=detail(vGrid+dxF).rgb;
      vec3 back=detail(vGrid-dzF).rgb,ahead=detail(vGrid+dzF).rgb;
      vec3 dxB=left-right,dzB=back-ahead;
      #ifndef SIMPLE_SHADOW
        // Curvature at the resolution of a single patch of foam. A
        // hollow opens as the froth recedes between two rising lobes.
        vec3 bend=4.*churn.rgb-(left+right+back+ahead);
        float relief=clamp(13.*bend.b+1.4*bend.r,-1.,1.);
      #endif
      dxB*=invSpan.x;
      dzB=dzB*invSpan.y-vLoad.y*dxB;
      foamTilt=vec2(dxB.r,dzB.r)*(.046*detailWeight(vGrid.y)*smoothstep(.26,.77,tke));
      slope+=vec2(dxB.b,dzB.b)+foamTilt;
      gradG=-vec2(dxB.g,dzB.g);
    #endif
    float bankFilm=1.-.88*(z>1.?vProfile.x:0.);
    load.r*=bankFilm;
    churn.rg*=bankFilm;
    vec3 N = normalize(vPlane + vec3(slope.x,0.,slope.y));
    if(waterline ? !gl_FrontFacing : submerged){
      #ifdef PORT_NORMAL
        if(z<.0||rapidCamera)interfaceTag=undersideCode(normalize(mix(vPlane,N,.64)));
      #endif
      return underWindow(-V,N,trail,light,churn,load.g);
    }

    vec3 ray=refract(-V,N,.7502);
    vec4 crossing=bedRay(screen,V,ray,load.g);
    vec2 uvBed=crossing.xy;
    float path=crossing.z,basePath=crossing.w;
    // Put bottom shadows and focused light at this same crossing.
    vec3 point=vWorld+ray*path;
    float vertical=path*max(.52,-ray.y);
    vec3 bottom=texture2D(sceneColor,terrainUV(uvBed)).rgb;
    // The hull blocks light at the sun's entry, not the eye's exit.
    vec3 solar;
    float bedSun=terrainLight*vSunBeam;
    float beam=causticsOnBed(point.xz,vertical,bedSun,solar);
    if(hullPose.x<1.e4){
      #ifdef SPECTRAL
        float shade=entryShade(solar.xy,sunDir,solar.z);
      #else
        float shade=bottomShade(solar.xy,sunDir,solar.z,N.xz);
      #endif
      bedSun*=1.-shade;
      beam=mix(beam,1.,shade);
      bottom*=1.-vec3(.854,.794,.732)*shade*(1.-.76*climate.y);
    }
    bottom*=beam;
    float shelf=smoothstep(161.,174.,z)*(1.-smoothstep(.84,2.09,load.g));
    bottom*=mix(vec3(1.),vec3(1.08,1.23,.969),shelf);
    vec3 water=scatter(load,light,bedSun,path,vertical,bottom,waves.b,velocity.b,N,V);
    water=stirredBed(water,ray,vertical,light*(.51+.49*beam),.67*(swirls.rg-.5)+.33*(caps.gr-.5));
    // Keep the pockets distinct from the slopes reflecting the sky.
    // Alpha stores distance from a cell edge, with a tile mean of .435.
    float pockets=.71*gainFine*(.435-caps.a)+.84*(caps.b-.5)
                 +dot(waves.rg-swirls.gr,vec2(.66,1.02));
    water=aerated(water,load,churn,gradG,ray,path,N,light,vec3(waves.b,swirls.b,caps.b),pockets);
    vec4 prop=propellerWash(water,ray,path,load.b,waves,swirls,trail,light);
    float waterFace=smoothstep(149.,174.,z)*smoothstep(.24,.65,load.g);
    vec2 mirrorSlope=mix(slope,longSlope,.248*openWater+.438*waterFace);
    // A short advected ripple turns narrow reflections more sharply
    // than it shifts the bed. Bound the added tilt on steeper faces.
    float flash=0.;
    vec3 sunFace=N;
    if(z<149.&&vClip.w<32.&&tke>.23&&currentSpeed>1.5){
      flash=smoothstep(.23,.66,tke)*smoothstep(1.5,4.1,currentSpeed)
           *(1.-smoothstep(122.,149.,z))*(1.-smoothstep(11.,32.,vClip.w));
      vec2 tilt=(caps.rg-.5)*vec2(.73,1.);
      mirrorSlope+=tilt*(.495*flash*inversesqrt(.009+dot(tilt,tilt)));
      sunFace=normalize(vPlane+vec3(mirrorSlope.x,0.,mirrorSlope.y));
    }
    vec3 opticalN=normalize(vPlane+vec3(mirrorSlope.x,0.,mirrorSlope.y)*(.86+.228*waterFace));
    vec3 reflected=riverMirror(V,opticalN,flash,water);
    reflected=sheetAlongRay(reflected,reflect(-V,opticalN),false);
    float fresnel=filmFresnel(V,normalize(mix(sunFace,opticalN,.649*waterFace)),path);
    water=mix(water,reflected,fresnel);
    water+=crestLightThrough(N,V,slope,velocity.b,tke,light,fresnel);
    water+=directSun(V,sunFace,longSlope,visibility,tke,fresnel);

    // No rip-breaking film far out on the open lake. Keep the transom
    // wash, ripples, stone rings and shore contact, but bypass the four
    // high-frequency whitewater lookups and the roller shading there.
    float rimDepth=thickness(screen+vec2(0.,min(.012,.063/vClip.w)));
    float contactShade=.39*(1.-smoothstep(.01,.14,basePath))
                      +.28*(1.-smoothstep(.0,.24,rimDepth))+.19*wake.x;
    vec3 contactTint=1.-contactShade*vec3(.98,.88,.75);
    water=swashLine(water,vertical,light,waves.rgb,swirls.rgb);
    float contact=1.-smoothstep(.025,.134,basePath);
    if(clearLake(z,currentSpeed,velocity,load.r,wake,contact))
      return hullWater(mix(water*contactTint,prop.rgb,prop.a),waves,swirls,trail,light);

    // The aerated column outlives the surface bubbles. Broad compression
    // and ejection at boulders leave very different shapes on the water.
    vec4 pool=plungePool(st,vProfile.z,waves.rgb);
    #if defined(PLUNGE) && defined(HISTORY)
      // Only the core is prescribed. The surface solver now carries
      // the surrounding white streaks over the recirculating pool.
      pool.w*=mix(1.,.43+.39*churn.g,detailWeight(vGrid.y));
    #endif
    float plunge=pool.z;
    float fast=smoothstep(.39,2.04,currentSpeed);
    float ejection=fast*max(.71*wake.r,.52*wake.g);
    float front=spilling(dot(vPlane.xz,velocity.rg)/(currentSpeed+.1),churn.a,waves.b);
    float crest=smoothstep(.021,.233,velocity.b+vRoll+.076*vPlane.z)*(.31+.78*front);
    float ridge=fast*smoothstep(.30,.81,tke);
    float outlet=1.-smoothstep(129.,149.,z);
    #ifdef HISTORY
      // Stretch the two hole populations across the breaking lip.
      const vec2 web=vec2(.144,.181),speck=vec2(.468,.621);
    #else
      const vec2 web=vec2(.198,.17),speck=vec2(.682,.603);
    #endif
    vec2 warp=.084*(waves.rg-.5)+.062*(swirls.gr-.5);
    vec2 laceA=warp,laceB=warp,grainA=.54*warp,grainB=grainA;
    #ifdef HISTORY
      float fine=detailWeight(vGrid.y);
    #endif
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      float burst=ridge*outlet*fine;
      float rapid=burst*smoothstep(-6.,3.,z);
      if(rapid>0.){
        // A moving patch crosses the spatial phase offset. Its phase rate
        // is rate + dot(skin, grad(offset)). Correct only the film so
        // both layer clocks still reset with zero blend weight.
        vec2 change=vec2(.112,.063)*cos(wavePhase);
        float crossing=clamp(dot(skin,change.x*spanA+change.y*spanB),-.42,.42);
        float invRate=1./(rate+crossing);
        vec2 slip=travel*(rapid*crossing*invRate);
        // Follow the turn of the current over the short phase interval.
        // The mapped channel changes width and direction with distance.
        // Clip the inferred acceleration where the backtrace hits a rock.
        vec2 stepUV=.064*vec2(2.*vLoad.x*(skin.x-vLoad.y*skin.y),skin.y/460.);
        vec4 before=textureLod(channel,vec3(vGrid-stepUV,0.),0.);
        // Keep a turn in the velocity field, but damp acceleration
        // along a fast roller where the material speed has saturated.
        vec2 accel=(velocity.xy-mix(before.xy,before.zw,flowTime))*(hold/.064);
        vec2 along=velocity.xy/(currentSpeed+.01);
        accel-=along*(roller*dot(accel,along));
        accel*=min(1.,8.*inversesqrt(dot(accel,accel)+.001));
        vec2 turn=accel*(.5*rapid*invRate*invRate);
        // Warping both samples with a blended slope makes the visible one
        // move as the other fades in. Keep each warp on its own parcel.
        vec4 lag=vec4(phase,phaseB,pFine,fract(pFine+.5))-.5;
        vec2 fineWarp=warp*(.54-.41*rapid);
        laceA=mix(warp,ownA,rapid)+(slip+turn*lag.x)*lag.x*web;
        laceB=mix(warp,ownB,rapid)+(slip+turn*lag.y)*lag.y*web;
        grainA=fineWarp+(slip+turn*lag.z)*lag.z*speck;
        grainB=fineWarp+(slip+turn*lag.w)*lag.w*speck;
      }
    #endif
    vec3 lace=mix(texture2D(frothMap,a*web+laceA).rgb,
                  texture2D(frothMap,b*web+laceB).rgb,k);
    vec3 grains=mix(texture2D(frothMap,aFine*speck+grainA).rgb,
                    texture2D(frothMap,bFine*speck+grainB).rgb,kFine);
    lace=.5+(lace-.5)*gain;
    grains=.5+(grains-.5)*gainFine;
    float patches=(swirls.b-.5)*.63+(waves.b-.5)*.53+(lace.r-.5)*.81
                 +.37*(lace.g-.5)+.45*(grains.g-.5)+.17*(grains.b-.5);
    #ifdef HISTORY
      // The bright, short-lived lip gives way to transported foam and
      // a longer-lived cloud of air below the glassy part of the wave.
      float base=mix(.33*load.r,max(churn.r*(.726+.088*pool.w),.11*load.r),fine);
      float upwelling=mix(.81*plunge+.34*pool.w,.63*plunge+.22*pool.w,fine);
      churn.r*=fine;
    #else
      float base=.33*load.r;
      float upwelling=.81*plunge+.34*pool.w;
    #endif
    float shoulder=crest*(.48+.14*tke)*fast;
    // A standing jump sets the location, but the passing parcels set
    // film coverage. Use residual surface height and material rise speed
    // from the fine solver. Fade back to the hydraulic field at its ends.
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      float jet=clamp(8.*churn.b+.82*churn.a,-1.,1.);
      float froth=smoothstep(.21,.86,churn.r+.23*jet);
      float compress=clamp(.63*jet+.74*(froth-.64),-.83,.76);
      shoulder*=1.+burst*.78*compress;
      base*=1.+burst*.78*(.21*jet+.33*(froth-.49));
    #endif
    float turbulence=max(max(base,ejection),max(upwelling,shoulder));
    float wash=max(turbulence,.224*load.r+.198*crest*fast+.166*churn.r);
    wash+=contact*.25*tke+.078*abs(churn.a);
    // Leave narrow, irregular streamers between the direct impact and
    // the dark pool. The surface film only survives on the return flow.
    float strands=pool.w*smoothstep(.17,.69,lace.g+.45*churn.r+.49*(swirls.b-.5));
    wash=max(wash,.71*strands+.235*pool.w)+.119*strands;
    float boiling=wash+.84*patches+.12*strands;
    float rolling=max(pool.w,ridge)*outlet;
    float face=.48+.52*saturate(dot(N,sunDir)+.39);
    float surfaceCover=1.;
    // Let narrow channels of unbroken water show through the broader
    // film. Both noise scales and the curvature stencil are already live.
    #if defined(HISTORY) && defined(SIMPLE_SHADOW)
      vec2 curve=4.*churn.rb-(left+right+back+ahead).rb;
      float bend=clamp(1.14*curve.x+9.*curve.y,-1.,1.);
      float jet=clamp(7.45*churn.b+.81*churn.a,-1.,1.);
      float strip=fast*fine*run*smoothstep(.105,.395,tke);
      float rough=clamp(1.57*churn.r-.36+.31*jet+.13*bend,.0,1.);
      float lift=strip*smoothstep(.14,.54,wash);
      float cells=dot(vec4(waves.b,swirls.b,grains.b,lace.g)-.5,vec4(.51,.32,.66,.61));
      float trough=dot(vec3(grains.gb,lace.b)-.5,vec3(.69,.63,.78))+.56*(lace.g-.5)+.18*(swirls.r-.5);
      float gaps=smoothstep(.12,.54,-.73*trough-.41*cells-.176*bend-.153*jet);
      boiling-=.755*strip*max(0.,wash-.418);
      boiling+=strip*1.014*(.47*trough+.115*rough+.26*(grains.g-.52));
      boiling+=1.05*lift*(.143*jet+.108*bend+.265*cells+.59*(lace.b-.5)-.41*gaps);
      surfaceCover-=.73*lift*gaps;
      face*=1.+.98*lift*clamp(.31*bend+.645*cells+.47*trough-.71*gaps,-.69,.57);
    #endif
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      // Thin spots stretch into holes on the collapsing side of a lip.
      // Reuse the two advected bands to vary albedo and the self-shadow
      // inside a fold. Moving the textures alone leaves a fixed white cap.
      float strain=dot(vec4(swirls.b,waves.b,lace.g,grains.b)-.5,vec4(.46,.64,.45,.47));
      float trough=dot(vec3(grains.gb,lace.g)-.5,vec3(.68,.75,.89))-.08;
      // The broad transverse band opens a pocket. Keep the finer
      // quarter-phase grain on its rim without replacing the whole lobe.
      trough+=rapid*(.28*(waves.b-.5)+.14*(lace.b-.5)-.21*(grains.g-.5)-.12*(grains.b-.5));
      float washFront=rapid*smoothstep(.14,.54,wash);
      float valley=smoothstep(-.61,.22,-relief+.17*jet);
      float gaps=smoothstep(.09,.46,-.72*trough-(lace.b-.56)*.29-.37*strain-.26*relief);
      float holes=smoothstep(-.06,.42,-trough-.24*jet-.31*strain+.146*rapid*valley);
      // Folded crests can have almost twice the nominal foam coverage.
      // Compress the excess so moving slits still reach the green face.
      boiling-=.69*rapid*max(0.,wash-.52);
      surfaceCover-=.69*washFront*gaps;
      face*=1.+washFront*clamp(.48*relief+.43*(lace.g-.52)-.38*gaps,-.77,.54);
      boiling+=washFront*(.157*relief+.13*(waves.b-.5)+.082*(lace.g-.49)
                         +.052*(grains.g-.5)-.27*gaps);
      float torn=.54*holes*smoothstep(.23,.618,wash)*burst;
      float rise=.132*jet+.72*(lace.b-.5)+.33*(grains.b-grains.g)+.255*(waves.b-lace.r);
      rise+=rapid*(.13*(waves.b-swirls.b)+.10*(lace.g-grains.b));
      boiling+=burst*min(1.,wash*2.)*rise-torn;
      surfaceCover-=.35*torn;
      // Freshly rising bubbles gather on the falling side of the lip.
      // Keep open slots where the advected grain and lace bands part.
      float overlap=rapid*smoothstep(.254,.62,min(churn.g,churn.r));
      float emerging=overlap*(.185+.815*front)
        *smoothstep(-.489,.31,.42*strain+.52*trough+.22*relief-.105*jet);
      boiling+=.384*emerging;
      surfaceCover+=.47*emerging*(1.-surfaceCover);
      float curl=saturate(dot(foamTilt,vec2(.14,.86))*4.+.52);
      float cavity=smoothstep(-.05,.44,-.54*jet-.58*(lace.b-.5)-.33*strain+.38*(.54-curl));
      face*=1.+burst*clamp(.51*strain+.44*trough+.49*(lace.b-.5)-.59*cavity,-.74,.39);
    #endif
    float film=smoothstep(.314,.738,boiling)*smoothstep(.077,.354,wash)*surfaceCover;
    // Decimetre relief shades the inner crease. Finer advected slopes
    // pick out clumps of bright bubbles on the exposed side of the lip.
    float rake=dot(2.4*foamTilt+rolling*(caps.rg-.5),sunDir.xz);
    face*=1.+clamp(rake,-.42,.52);
    float crestLight=crest*.52*smoothstep(.39,.82,swirls.b+.26*grains.b);
    crestLight+=rolling*(.18+.61*crest)*smoothstep(.51,.84,grains.b+.37*(caps.b-.5));
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      crestLight*=1.-.32*rapid;
      water*=1.-.16*rapid*(1.-film);
    #endif
    #if defined(HISTORY) && defined(SIMPLE_SHADOW)
      crestLight*=1.-.32*strip;
      water*=1.-.19*strip*(1.-film);
    #endif
    vec3 foamLight=foamIllumination(light,pool,grains.r);
    foamLight*=mix(vec3(1.),vec3(.68,.749,.792),climate.y)*mix(vec3(1.),vec3(1.16,.848,.664),climate.x);
    vec3 spume=foamLight*face*(.19+.64*grains.b+.41*lace.g+.27*fleck.b+crestLight+.52*plunge);
    float occlusion=smoothstep(.0,.59,wash)*smoothstep(.75,.99,1.-lace.r);
    water*=1.-(.24+.135*rolling)*occlusion;
    vec3 filmColor=mix(water,spume,film*(.75+.24*grains.r));
    #if defined(HISTORY) && !defined(SIMPLE_SHADOW)
      // Near a rapid, look through a porous white cap into a wetter,
      // dimmer layer. The mesh has already lifted by vLoad.z metres.
      float closeFoam=run*fine*fast*smoothstep(.06,.27,max(tke,.74*wash))
                     *(1.-smoothstep(6.,12.,vClip.w));
      vec2 dxFoam=dFdx(st),dyFoam=dFdy(st);
      if(closeFoam>.01&&wash>.077){
        float head=smoothstep(.12,.83,wash+.14*crest+.08*jet);
        float pile=min(.054,.006+.67*vLoad.z+head*(.015+.010*front+.006*rolling));
        pile*=1.-.56*contact;
        vec3 roof=normalize(mix(vPlane,vec3(0.,1.,0.),.2));
        float mu=clamp(dot(roof,V),.33,1.);
        vec2 offsetUV=(V.xz/mu-roof.xz)*(.79*pile-.56*vLoad.z)*speck;

        // Project the cap on the same two advected parcels as the base.
        // Filter the fine holes by the geometric mean pixel footprint.
        float footprint=sqrt(dot(dxFoam,dxFoam)*dot(dyFoam,dyFoam));
        float mip=.5*log2(max(1.,1360000.*footprint));
        vec3 pores=mix(textureLod(frothMap,7.*(aFine*speck+grainA+offsetUV),mip).rgb,
                       textureLod(frothMap,7.*(bFine*speck+grainB+offsetUV),mip).rgb,kFine);
        pores=(pores-.5)*gainFine;
        float webbing=dot(pores,vec3(.27,.81,.83));
        float canal=dot(grains-.5,vec3(.67,.42,.24))+.32*(lace.g-.5);
        float packing=smoothstep(.09,.402,wash)*surfaceCover;
        float dry=packing*smoothstep(.426,.806,boiling+.18*canal+.49*webbing);
        float wet=packing*smoothstep(.31,.744,boiling+.22*(grains.r-.5)+.14*(lace.r-.5));
        float pore=smoothstep(.045,.45,-pores.b-.37*pores.r-.53*canal-.14*(caps.b-.49));
        // Cover only the unoccupied area. More bubbles survive in the
        // wet base than in the thin cap exposed above it.
        float frothAtFoot=emerging*smoothstep(-.48,.012,canal+.79*webbing);
        wet+=.615*frothAtFoot*(1.-wet);
        dry+=.414*frothAtFoot*(1.-dry);
        dry*=max(0.,1.-1.22*pore);
        wet*=max(0.,.84+.39*(grains.g-.5)-.62*pore);

        // A diffuse slab's transmission falls roughly as 1/(1+tau).
        // Bound the grazing path through a broken, finite patch.
        float tau=195.*pile*inversesqrt(mu);
        float capT=1./(1.+tau*dry),baseT=1./(1.+.48*tau*wet);
        vec3 support=foamLight*vec3(.30,.43,.44)*(.54+.34*grains.r+.41*saturate(face));
        support*=(.69+.31*capT)*(1.-.21*smoothstep(.05,.61,-rake));
        float shade=.39*canal+1.23*(.59*webbing+pores.b+.24*pores.g);
        vec3 cap=(foamLight*.21+.51*min(spume,foamLight*1.77))*clamp(.89+shade,.077,2.29);
        cap+=foamLight*.53*smoothstep(.11,.42,pores.b+.31*pores.g+.14*shade);
        vec3 stack=mix(1.24*cap,mix(support,water,baseT),capT);
        filmColor=mix(filmColor,stack,closeFoam);
      }
    #endif
    water=filmColor;

    water*=contactTint;

    if (vProfile.w > .001) {
      water = mix(water, waterfall(texture2D(sceneColor,terrainUV(screen)).rgb,light),vProfile.w);
    }

    return hullWater(mix(water,prop.rgb,prop.a),waves,swirls,trail,light);
  }

  void main() {
    if(waterline && distance(cameraPosition,vWorld)<${portRadius.toFixed(4)})discard;
    interfaceTag=waterline&&!gl_FrontFacing?.13:.43;
    #ifdef RESERVOIR
      intakeFilm();
    #endif
    vec3 colour=shadeRiver(.5 + .5*vClip.xy / vClip.w);
    #ifdef RESERVOIR
      colour=foldContact(shadeIntake(colour));
    #endif
    gl_FragColor=vec4(colour,interfaceTag);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #ifdef USE_FOG
      // The mirror and bed passes already include aerial attenuation.
      float waterFog=1.-exp(-.28*fogDensity*fogDensity*vFogDepth*vFogDepth);
      gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,waterFog);
    #endif
  }
`;

import {createRapidVolume} from './rapid-volume.js';
import { fallsGLSL, makeJets } from './falls.js';

// The GPU can begin linking as soon as the simulation features are known.
// Attach the maps to these same uniforms later, before the first draw.
export function prepareSurface(ctx){
  const {renderer,low,sim}=ctx;
  const wind=makeWind(renderer,low,ctx.software);
  const shoal=wind.height&&!low?buildShoal():null;
  const volume=low?null:makePoolVolume(sim);
  const uniforms=THREE.UniformsUtils.merge([THREE.UniformsLib.fog,THREE.UniformsLib.lights]);
  const defines={};
  if(supportsFoam(renderer))defines.HISTORY=1;
  if(low)defines.SIMPLE_SHADOW=1;
  if(wind.height)defines.SPECTRAL=1;
  if(shoal)defines.SHOAL=1;
  if(volume)defines.PLUNGE=1;
  if(renderer.extensions?.has?.('EXT_color_buffer_float'))defines.PORT_NORMAL=1;
  if(sim.reservoir)defines.RESERVOIR=1;
  const common={fog:true,lights:true,side:THREE.DoubleSide,uniforms};
  const detail=new THREE.ShaderMaterial({
    ...common,name:'Advected river',vertexShader,fragmentShader,defines
  });
  // Sample the same filtered depth attachment as trees and granite.
  softenSun(detail,ctx.sunDepth,low,true);
  const starter=ctx.progressive?new THREE.ShaderMaterial({
    ...common,name:'Starting river',
    vertexShader:detail.vertexShader,fragmentShader:detail.fragmentShader,
    defines:{...defines,STARTER_WATER:1}
  }):detail;
  return {wind,shoal,volume,uniforms,detail,starter};
}

export function createWater(ctx,prepared=prepareSurface(ctx)) {
  const {scene, camera, renderer, sim, params, sunDir, reflection, refraction, low} = ctx;
  const {wind,shoal,volume,uniforms,detail,starter}=prepared;
  const group = new THREE.Group();
  group.name = 'River';
  const stones=makeStones(ctx,group);
  const surface = surfaceAtlas();
  const turn = breeze(params);
  // Only the fine lake grid resolves these transverse wavelengths.
  const lake=shoal?lakeSwell():null;
  const crossing=lake&&crossingContact(lake,shoal);
  const packets=makePackets();
  const local = makeWake(renderer, low, sim);
  const field = flowMap(sim, renderer);
  const stage=stageProfile(sim);
  const cloud=createSilt(ctx,surface);
  const froth=renderer.setRenderTarget?new THREE.TextureLoader(ctx.assets).load(globalThis.sierraMaps?.['froth.webp']??'./terrain/froth.webp'):surface;
  froth.wrapS=froth.wrapT=THREE.RepeatWrapping;
  froth.anisotropy=low?1:2;
  Object.assign(uniforms,{
    ...cloud.uniforms,...lake?.uniforms,
    ...stones.uniforms, ...stage.uniforms, wavePackets:packets.uniform,rollerPace:packets.pace,
    floatPair:{value:new THREE.Vector4(0,-1e4,0,-1e4)},
    portPlane:{value:new Float32Array(3)},sheetClock:{value:0}, fallLift:{value:new THREE.Vector2()},
    frothMap:{value:froth},foamHistory:{value:null},foamBand:{value:new THREE.Vector2(-232,192)},
    rapidCamera:{value:false},submerged:{value:false},waterline:{value:false},moving: {value: false}, clock: {value: 0}, discharge: {value: params.flow}, mode: {value: 0},
    sunDir: {value: sunDir}, sunWater:ctx.sunWater, atlas: {value: surface},
    windMap: {value: wind.texture}, windForce: {value:1}, windHeight:{value:wind.height||null},
    shoalMap:{value:shoal?.atlas||null},headSea:turn.headSea,gustClock:turn.gustClock,
    vesselReflection:{value:reflection.vessel||null}, reflectDepth:{value:reflection.depthTexture||null}, mirrorInverse:{value:reflection.fromTexture||new THREE.Matrix4()},
    wakeSurface:{value:null},wakeResolved:{value:false},
    wakeMap:local.map,wakeRegion:local.region,wakeResidual:local.residual,
    wakeDrift:local.drift,wakeAdvection:local.advection,
    deltaGrid: {value: new THREE.Vector2(1 / sim.grid.nx, 1 / sim.grid.nz)},
    poolVolume:{value:volume?.texture||null},
    channel: {value:field.channel}, flowTime:field.flowTime, wakeMask: {value: wakeTexture()},
    climate:{value:new THREE.Vector4(0,0,1,0)}, motor:{value:false}, hullPose: {value: new THREE.Vector4(1e5,0,0,1)},
    fallPlane: {value: new THREE.Vector4(center(TOE),.5*(LIP+TOE),level(TOE),DROP)},
    clipPlanes: {value: new THREE.Vector2(camera.near, camera.far)},
    mirrorMatrix: {value: reflection.matrix}, reflection: {value: reflection.texture},
    terrainScale:refraction.terrainScale??{value:1},
    sceneColor: {value: refraction.texture}, sceneDepth: {value: refraction.depthTexture},
    lipToe: {value: new THREE.Vector2(LIP,TOE)}, ends: {value: new THREE.Vector2(ZMIN,ZMAX)},
    sillWidth: {value: width(LIP)}
  });
  const skyline=createSkyline(ctx.forest?.crowns,ctx.landscape?.ledgeAt);
  uniforms.skyline=skyline.profile;
  const rain=createRain(ctx,uniforms);
  if(rain.rain)group.add(rain.rain);
  uniforms.rainMap=rain.map;
  const aeration=makeFoam(ctx,uniforms,volume);
  coupleReturn(ctx,uniforms);
  const drainTiles=sim.reservoir?outletTiles(low):null;
  if(sim.reservoir){
    uniforms.foldPose={value:new THREE.Vector4(0,0,0,0)};
    uniforms.intakeEye={value:new THREE.Vector4(0,0,0,1)};
    uniforms.intake={value:new THREE.Vector2(0,0)};
    uniforms.lakeDrop=sim.reservoir.drop;
  }
  let material=starter;
  const columns = low ? 58 : 144;
  // Maximum travel from the bounded orbital term in the vertex shader.
  const reaches = createReachCuller(camera,renderer.domElement,aeration?maxRollerShift:0,sim.reservoir?.limit);
  const refine=shoal?wakeDetail(group,material):null;
  let sheet,rapidBed,rapid;
  const step=low?1.38:1;
  function append(start, end, spacing, tiles=1) {
    // Split only the broad, finely tessellated lake. Adjacent tiles
    // evaluate the exact same full-width column at their shared edge.
    const span=columns/tiles;
    for(let first=0;first<columns;first+=span){
      const detailed=reach(start,end,spacing*step,span,sheetSpacing*step,shoal,first,columns);
      if(start>=160&&end<=250)refine?.add(detailed,span,first);
      if(crossing&&start>=160)crossing.add(detailed,span);
      const segment=new THREE.Mesh(detailed,material);
      segment.receiveShadow=true;
      const coarse=low?reach(start,end,spacing*2.22,36,sheetSpacing*1.6):detailed;
      reaches.add(segment,span,coarse,36);
      group.add(segment);
      if(end>=202&&start<=240)drainTiles?.add(segment);
      if(end===TOE)sheet=segment;
      if(start===30)rapidBed=detailed;
    }
  }
  append(-254, -65, .98);
  append(-65, LIP, .46);
  append(LIP, TOE, sheetSpacing);
  append(TOE, 30, low?.37:.207);
  append(30, 96, low?.217:.175);
  append(96, 160, low?.71:.43);
  if(low)append(160, 328, 1.64);
  else {
    append(160, 202, .217, 4);
    append(202, 250, .331, 3);
    append(250, 328, 1.10);
  }
  const jets = makeJets(uniforms);
  group.add(jets);
  const crowns=makeCrowns(ctx,uniforms,aeration,group,crestAt);
  scene.add(group);
  // A compile-only mesh with the same attributes as the rendered river.
  const detailMesh=ctx.progressive?new THREE.Mesh(sheet.geometry,detail):null;
  function useDetail(enabled){
    const next=enabled?detail:starter;
    if(material===next)return;
    for(const child of group.children)if(child.material===material)child.material=next;
    refine?.setMaterial(next);
    material=next;
  }
  function update(dt,time) {
    const swirl=sim.reservoir?.swirl;
    if(drainTiles){
      uniforms.foldPose.value.set(0,0,0,0);
      uniforms.intake.value.set(swirl?.clock||0,swirl?.strength||0);
      if(swirl?.strength>0)uniforms.intakeEye.value.set(swirl.x,swirl.z,swirl.depth,swirl.radius);
    }
    uniforms.rapidCamera.value=!!ctx.chute;
    uniforms.submerged.value=!!ctx.submerged;
    uniforms.waterline.value=!!ctx.waterline;
    if(ctx.submerged||ctx.waterline){
      const {x,z}=camera.position;
      skyline.update(x,level(z)+(sim.surging?sim.stage(z):0),z);
    }
    uniforms.clipPlanes.value.x=camera.near;
    stage.update();
    field.upload(params.view==="natural");
    packets.advance(dt,params.flow);
    const back=turn.update(dt);
    lake?.update(time,back);
    const pair=uniforms.floatPair.value;
    if(ctx.game?.active&&ctx.game.floatPair)pair.copy(ctx.game.floatPair);
    else pair.set(0,-1e4,0,-1e4);
    if (params.view === 'natural'){
      wind.update(time,back);
      if(camera.position.z<0&&(ctx.submerged||ctx.waterline))volume?.update();
      aeration?.update(dt,time);
    }
    local.update(dt,ctx.game);
    const screen=renderer.domElement;
    const pixels=screen&&params.view==='natural'?screen.width*screen.height:0;
    uniforms.wakeSurface.value=local.surface(pixels);
    uniforms.wakeResolved.value=uniforms.wakeSurface.value!==local.map.value;
    cloud.update(dt);
    const pose = uniforms.hullPose.value;
    uniforms.motor.value=Boolean(ctx.game?.active&&ctx.game?.launch);
    if (ctx.game?.active) {
      const {position,rotation} = ctx.game.boat;
      pose.set(position.x,position.z,Math.sin(rotation.y),Math.cos(rotation.y));
    } else pose.x = 1e5;
    refine?.update(uniforms.motor.value&&params.view==='natural'&&local.region.value.z>0?pose:null);
    // Submerged rays see the spillways through the water interface.
    // Only the dry part of the port can see the air geometry directly.
    jets.visible=params.view==='natural'&&(!ctx.submerged||ctx.waterline);
    if(ctx.portPlane)uniforms.portPlane.value=ctx.portPlane;
    uniforms.clock.value = time;
    uniforms.windForce.value = params.wind ?? 1;
    // The top and bottom of the sheet do not rise in lockstep. The
    // upper tributary changes the inlet velocity before the pool fills.
    const lip=sim.surging?sim.stage(LIP):0;
    const pool=sim.surging?sim.stage(TOE+1.5):0;
    const flow=params.flow+(sim.surging?sim.extra(LIP)/60:0);
    uniforms.fallLift.value.set(lip,pool);
    uniforms.fallPlane.value.z=level(TOE)+pool;
    uniforms.fallPlane.value.w=DROP+lip-pool;
    uniforms.discharge.value=flow;
    uniforms.sheetClock.value+=dt*(.88+flow*.12);
    uniforms.climate.value.set(params.warm??0,params.storm??0,params.clarity??1,params.polar?1:0);
    rain.update(dt,time);
    stones.update(dt);
    crowns.update(time);
    if(ctx.chute&&(ctx.waterline||ctx.submerged)){
      rapid??=createRapidVolume(ctx,rapidBed,columns,uniforms,vertexShader,shared,material.defines);
      rapid.update(time);
    }else rapid?.clear();
    uniforms.mode.value = params.view === 'natural' ? 0 : params.view === 'flow' ? 1 : 2;
    // Surveys skip the mirror. Binding its depth sampler after a resize
    // could allocate immutable storage at the old size before Three
    // attaches the depth texture to the newly sized framebuffer.
    uniforms.reflectDepth.value=uniforms.mode.value?null:reflection.depthTexture||null;
  }
  function setMoving(moving) {
    uniforms.moving.value = moving;
    reaches.update(moving,sim.surging,wind.height?(params.wind??1):0);
    drainTiles?.apply(uniforms.intake.value.y>0);
    // Flow and bed surveys still draw the complete hydraulic surface.
    // A mode switch at rest can leave the camera and draw range intact.
    sheet.visible=uniforms.mode.value!==0 && sheet.geometry.drawRange.count>0;
  }
  // Sample the same moving waves under the boat and at spray takeoff
  // points. The optional lead predicts how far the crest will travel while
  // the hull responds. Both outputs exclude the hydraulic head in sim.wave.
  const atlas=surface.image, probe={};
  function textureHeight(u,v) {
    const { width:n, data } = atlas, mask = n-1
    const x = n*u-.5, y = n*v-.5, i = Math.floor(x), j = Math.floor(y)
    const a = i & mask, b = (i+1) & mask, c = n*(j & mask), d = n*((j+1) & mask)
    const f = x-i, g = y-j
    return ((data[4*(a+c)+2]*(1-f)+data[4*(b+c)+2]*f)*(1-g)
      + (data[4*(a+d)+2]*(1-f)+data[4*(b+d)+2]*f)*g)/255
  }
  function crestAt(x,z,sample,lead=0,fade=shoreGain(x-center(z),width(z),z)){
    const t=uniforms.clock.value+lead;
    const swell=textureHeight(x*.023-t*.016,z*.042-t*.034);
    const ripple=textureHeight(x*.053+t*.013,z*.067-t*.087);
    const speed=Math.hypot(sample.vx,sample.vz);
    const energy=smooth(.17,.65,sample.turbulence)*smooth(.48,3.1,speed)*(.43+.84*swell);
    const packet=fade*(impactHeight(x,z,t,uniforms.discharge.value)
      + (energy>.0001?energy*packets.height(x,z,swell,lead):0));
    const head=aeration&&z<149?(low?.82:1)*rollerHead(sample.wave+packet,energy*fade):0;
    return fade*(.038+.21*sample.turbulence)*(swell+ripple-1)+packet+head;
  }
  const shoalPair=[0,1,0,0],slope=[0,0],pitch=[0,0];
  const lakeOrbit=shoal&&wind.height.image.width===128;
  function primaryAt(x,z,t,back,strength=1,cell){
    const weight=lakeOrbit&&z>160&&z<250?smooth(160,165,z)*(1-smooth(247,250,z)):0;
    if(shoal)shoal.sample(x,z,shoalPair,back,null,weight>0);
    const px=x+windX*shoalPair[0],pz=z+windZ*shoalPair[0];
    const gain=shoalPair[1];
    if(!weight)return .88*gain*wind.heightAt(px,pz,0,t,back);
    // The shader shifts a vertex by .154 * 2.2 * strength * gain
    // times the local gradient. Invert once at the contact, including
    // the shoaling map's chain rule. Only the primary wave is corrected.
    const h=wind.heightAt(px,pz,0,t,back,slope,cell);
    const proj=slope[0]*windX+slope[1]*windZ;
    const dx=slope[0]+proj*shoalPair[2],dz=slope[1]+proj*shoalPair[3];
    const shift=.154*2.2*strength*gain*smooth(148,173,z)*(dx*dx+dz*dz);
    const original=weight<1?wind.heightAt(px,pz,0,t,back):0;
    return .88*gain*((1-weight)*original+weight*(h-shift));
  }
  function surfaceAt(x,z,s=sim.sample(x,z,probe,true),lead=0){
    const dx=x-center(z),half=width(z),fade=shoreGain(dx,half,z);
    const base=crestAt(x,z,s,lead,fade)+sinkHeight(x,z,sim.reservoir?.swirl);
    if(params.wind===0||fade===0)return base;
    const t=uniforms.clock.value+lead;
    const back=turn.at(lead);
    const strength=fade*(params.wind??1)*(1-.72*s.turbulence);
    const cross=crossing&&z>160?crossing.heightAt(x,z,t,back,
      ctx.game?.active&&ctx.game.launch?refine.blend(x,z):0,lakeOrbit&&z<250?pitch:null):0;
    const w=wind.heightAt ? primaryAt(x,z,t,back,strength,pitch)
      : gravityHeight(x,z,t,back)*(.68+.57*textureHeight(x*.023-t*.016,z*.042-t*.034));
    const lap=shoal?swashHeight(z,dx,half,t,back):0;
    return base+(w+cross+lap)*strength;
  }
  function clearFoam(){rapid?.clear();aeration?.clear();crowns.clear();}
  function invalidate(){
    field.invalidate();
    volume?.invalidate();
    wind.invalidate?.();
    clearFoam();
    local.update(0); // Drop the lost wake textures, keep the boat.
  }
  // The reach culler applies both the motion mesh choice and the jitter
  // guard before the stage asks. Include the launch refinement, which
  // shares this material but has independent visibility.
  const reflects=mesh=>mesh.visible&&mesh.material===material;
  return {group,detailMesh,useDetail,get mirrorVisible(){return group.children.some(reflects);},get rapids(){return ctx.chute?rapid:null;},volume,update,setMoving,invalidate,splash:stones.splash,clearStones:stones.clear, atlas:surface, wind, shoal, lake, crossing, headSea:turn.headSea, cloud, primaryAt, surfaceAt, crestAt, refine, packetUniform:packets.uniform,
          stir:(...args)=>stirPatch(sim,...args),
          wakeMap:local.map, wakeRegion:local.region, wakeResidual:local.residual, hullPose:uniforms.hullPose, foldPose:uniforms.foldPose,
          motor:uniforms.motor,discharge:uniforms.discharge,inspectWake:local.inspect,
          inspectFoam:aeration?.inspect, clearFoam};
}
