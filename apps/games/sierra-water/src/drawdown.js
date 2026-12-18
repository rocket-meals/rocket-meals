// Flood marks follow the displayed stage, including its one-tick lag. Each
// section stores a profile at 2 cm intervals above the regular waterline.
// The 64 cm range includes the entire release (peak below 55 cm).
import * as THREE from 'three';
import {bankCells,bankDx,bankStart,bankEnd,bankRows} from './flood-bank.js';
import {writeContact} from './flood-front.js';
import {ZMIN,ZMAX,clamp,smooth} from './world.js';

const stations=ZMAX-ZMIN, bands=32, bandHeight=.02;
const textureRows=stations+bankRows;
const levelScale=1024, radix=4096;

// Two optical stores for the exposed terrain. The short game clock
// advances only during play. Scripted comparisons and film cuts keep
// their authored weather without disturbing the player's wet surfaces.
export function rainWetness(state) {
  let thickness=0,pores=0,previous;
  function reset(){previous=undefined;}
  function update(dt,time,intensity,scripted=false){
    const rain=clamp(intensity||0,0,1);
    if(scripted){
      state.set(rain,time,rain,rain);
      return;
    }
    if(previous===undefined||time<previous){
      // The initial preset, a reset or a rewind establishes equilibrium.
      thickness=pores=rain;
    }else if(dt>0){
      if(rain>0){
        // A heavy shower can supply 0.10 mm in 3.6 s at 100 mm/h.
        // Approach the wet limit as the collecting area fills.
        thickness=rain+(thickness-rain)*Math.exp(-dt/3.6);
        pores=rain+(pores-rain)*Math.exp(-dt/6);
      }else if(thickness>0||pores>0){
        // Drain a 0.10 mm vertical film over 12 cm, then lose the
        // diffuse wet mark on the same optical clock as flood marks.
        // h/h0 solves dh/dt = -g h^3 / (3 nu L).
        thickness/=Math.sqrt(1+.545*dt*thickness*thickness);
        pores=Math.max(0,(pores+.018)*Math.exp(-dt/21)-.018);
        if(!pores&&thickness<=.24)thickness=0;
      }
    }
    previous=time;
    state.set(rain,time,smooth(.24,.90,thickness),pores);
  }
  return {reset,update};
}

export function bankMoisture(sim,maps) {
  const levels=new Float32Array(stations);
  maps.bankLevels={value:levels,needsUpdate:false};
  maps.banksWet={value:false};
  const data=new Uint8Array(textureRows*bands*2);
  const profile=new THREE.DataTexture(data,bands,textureRows,THREE.RGFormat);
  profile.minFilter=profile.magFilter=THREE.LinearFilter;
  profile.needsUpdate=true;
  maps.bankHistory={value:profile};

  const age=new Float32Array(stations*bands).fill(Infinity);
  const pores=new Float32Array(age.length);
  const previous=new Float64Array(stations);
  const frame=new Float64Array(stations);
  // The shared vertex table bounds history lookups to exposed surfaces.
  const peak=new Float32Array(stations);
  const top=new Uint8Array(stations);
  let span=0,dry=0;
  function reset() {
    levels.fill(0);
    age.fill(Infinity);
    pores.fill(0);
    previous.fill(0);
    frame.fill(0);
    peak.fill(0);
    top.fill(0);
    data.fill(0);
    span=dry=0;
    maps.bankLevels.needsUpdate=maps.banksWet.value=false;
    profile.needsUpdate=true;
  }

  // Pores fill towards saturation in water and drain after emergence.
  // Water contact replenishes the thin surface sheet immediately.
  function advance(j,h,fill,loss,drying) {
    const last=previous[j],base=j*bands;
    const n=Math.min(bands,Math.max(top[j],Math.floor(h/bandHeight+.5+1e-9)));
    previous[j]=h;
    top[j]=0;
    for(let k=base;k<base+n;k++){
      const y=(k-base+.5)*bandHeight;
      let t=age[k],s=pores[k];
      if(last>=y && h>=y){
        s=1-(1-s)*fill;
        t=0;
      }else if(last<y && h<y){
        s=Math.max(0,(s+.018)*loss-.018);
        t+=drying;
      }else{
        // Linearly interpolate the crossing, then apply each exponential
        // for its own interval. This also resolves very short immersions.
        const f=(y-last)/(h-last);
        if(h>=y){
          s=Math.max(0,(s+.018)*loss**f-.018);
          s=1-(1-s)*fill**(1-f);
          t=0;
        }else{
          s=1-(1-s)*fill**f;
          s=Math.max(0,(s+.018)*loss**(1-f)-.018);
          t=(1-f)*drying;
        }
      }
      // An initially 0.19 mm film drains down 12 cm of vertical face.
      // dh/dt = -g h³/(3 ν L), with ν = 10⁻⁶ m²/s. End the tail once
      // its optical contribution vanishes even on the gentlest slope.
      data[2*k]=t<80?Math.round(255/Math.sqrt(1+1.97*t)):0;
      data[2*k+1]=Math.round(255*s);
      if(data[2*k] || data[2*k+1]){
        top[j]=k-base+1;
        pores[k]=s;
        age[k]=t;
      }else{
        pores[k]=0;
        age[k]=Infinity;
      }
    }
  }

  function update(dt,rain=0) {
    const surging=sim.surging || sim.flood?.active;
    if(!surging && !maps.banksWet.value)return;
    // The live level is continuous. Sample the profile on fixed 1/8 s
    // boundaries, interpolating across the last partial renderer frame.
    dt=Math.max(0,dt);
    // Rain partially replenishes the film and slows drying.
    const rate=1-.58*rain;
    span+=dt;
    dry+=dt*rate;
    const interval=.125*Math.floor(8*span+1e-9);
    const remainder=Math.max(0,span-interval);
    const lag=dt>0?remainder/dt:0;
    if(interval)dry-=remainder*rate;
    const fill=interval?Math.exp(-interval/1.6):1;
    const loss=interval?Math.exp(-dry/21):1;
    let wet=false;
    for(let i=0;i<stations;i++) {
      const z=ZMIN+i+.5;
      const rise=surging ? (sim.stageAtRow?.(i) ?? sim.stage?.(z) ??
        sim.rise?.(z) ?? sim.flood?.rise?.[i] ?? 0) : 0;
      const h=clamp(rise,0,(radix-1)/levelScale);
      if(interval)advance(i,h+(frame[i]-h)*lag,fill,loss,dry);
      frame[i]=h;
      const live=Math.round(h*levelScale);
      peak[i]=Math.max(h,Math.min(peak[i],top[i]*bandHeight));
      const trace=Math.max(0,Math.round(peak[i]*levelScale)-live);
      levels[i]=live*radix+trace;
      if(levels[i]>0)wet=true;
    }
    const changed=surging&&writeContact(sim,data,bands);
    if(changed||(interval&&(wet||maps.banksWet.value)))profile.needsUpdate=true;
    if(interval){
      span=remainder;
      dry=remainder*rate;
    }
    maps.bankLevels.needsUpdate=maps.banksWet.value=wet;
  }
  return {reset,update};
}

// Two 12-bit levels per station fit exactly in a highp float. The same
// 115 vertex uniform vectors feed all three shoreline materials.
export const bankVertex = /*glsl*/`
  uniform bool banksWet;
  #ifdef RIVERBED
    uniform sampler2D bankHistory;
  #endif
  uniform highp vec4 bankLevels[${stations/4}];
  vec2 bankAt(int row) {
    highp float pair=bankLevels[row/4][row%4];
    highp float live=floor(pair/${radix}.);
    return vec2(live,pair-live*${radix}.)/${levelScale}.;
  }
  vec2 bankStage(float z) {
    float row=clamp(z-(${ZMIN+.5}),0.,${stations-1}.);
    int i=min(int(row),${stations-2});
    vec2 mark=mix(bankAt(i),bankAt(i+1),row-float(i));
    #ifdef RIVERBED
      // Both banks of this reach straddle x=0. In the appended rows
      // the first and second blocks correspond to west and east.
      if(z>${bankStart}.&&z<${bankEnd}.&&vSite.y>0.){
        float col=clamp(vSite.y/${bankDx},.5,${bankCells-.5});
        if(position.x>0.)col+=${bankCells}.;
        vec2 uv=vec2(col/${bands}.,clamp(z-${bankStart}.,.5,${bankRows-.5})/${textureRows}.+${stations}./${textureRows}.);
        vec2 contact=textureLod(bankHistory,uv,0.).rg;
        float delta=(contact.r-contact.g)*(255./400.)*smoothstep(0.,${.5*bankDx},vSite.y);
        mark.x=max(0.,mark.x+delta);
        mark.y=max(0.,mark.y-max(0.,delta));
      }
    #endif
    return mark;
  }
`;

export const drawdownGLSL = /*glsl*/`
  uniform sampler2D bankHistory;
  // Exclude the water, the dry uplands and sections without a mark.
  bool exposedBank(float height) {
    vec3 limits=vec3(height,vMarks.y,vMarks.y+.068-height);
    return all(greaterThan(limits,vec3(0.)));
  }

  // Red is the remaining fraction of a vertical film. Rescale its
  // drainage by sin(slope), with a minimum for unresolved roughness.
  // Green is pore saturation. Coarse gravel and exposed granite faces
  // lose their dark appearance faster than fine sand and deep joints.
  vec2 floodMark(float height,float pores,float fineGrains,float upY) {
    // A short capillary fringe climbs further up fine, porous surfaces.
    float rise=.004+.042*fineGrains*pores+.009*pores;
    vec2 uv=vec2((vSite.x-rise)/${bands*bandHeight},clamp(vLandPos.z-(${ZMIN}.),.5,${stations-.5})/${textureRows}.);
    vec2 moisture=textureLod(bankHistory,uv,0.).rg;
    float slope=sqrt(max(.0289,1.-max(0.,upY)*upY));
    float film=moisture.r*inversesqrt(mix(moisture.r*moisture.r,1.,slope));
    float sheet=smoothstep(.225,.58,film*(.84+.32*pores))*
                (1.-smoothstep(.0,.012,height-vMarks.y));
    float damp=mix(moisture.g*moisture.g,moisture.g,fineGrains);
    damp*=1.-smoothstep(.035,.068,height-vMarks.y);
    // Blend into the moving meniscus and keep the first millimetres
    // of exposure from lighting the entire capillary fringe at once.
    float exposed=smoothstep(.0,.038,height)*smoothstep(.0,.025,vMarks.y);
    return vec2(sheet,damp*(2.-damp))*exposed*(1.-.32*max(rainState.z,rainState.w));
  }
`;
