// Presentation of an excess-stage hydrograph. The hydraulic field updates
// eight times per second. The surface is continuous in space and time.
import * as T from 'three';
import {overbank,bankWidth,writeBankProfile,bankSample} from './flood-front.js';
import {halfWriter} from './flow-map.js';
export {overbank,bankSample};
import { center, ground, level, width } from './world.js';

export function surfaceLevel(sim,z,x){
  if(sim.reservoir)return level(z)+sim.reservoir.offsetAt(z);
  if(!sim.surging)return level(z);
  const local=x===undefined?null:bankSample(sim,x,z);
  return level(z)+(local?.rise??sim.stage(z));
}

// A null result denotes a regular hydraulic sample. Outside the channel
// use the displayed margin, clipped to the extent of the water mesh.
export function marginDepth(sim,x,z){
  const edge=Math.abs(x-center(z))-width(z);
  if(edge<=0)return null;
  if(!sim.surging)return 0;
  const local=bankSample(sim,x,z),rise=local?.rise??sim.stage(z);
  return edge<=(local?.reach??overbank(rise))+1.05 ? Math.max(0,level(z)+rise-ground(x,z)) : 0;
}

export function stageProfile(sim) {
  const n=sim.grid.nz;
  const rows=new Float32Array(n);
  const values=new Uint16Array(n*bankWidth*4);
  // Convert the whole RGBA range in one pass, with the same truncation
  // as the flow texture. This avoids 12,880 scalar conversions per frame.
  let staging,pack;
  const profile=new T.DataTexture(values,bankWidth,n,T.RGBAFormat,T.HalfFloatType);
  profile.minFilter=profile.magFilter=T.LinearFilter;
  profile.needsUpdate=true;
  const uniforms={riverStage:{value:profile},rising:{value:false}};
  function update(){
    uniforms.rising.value=!!sim.surging;
    if(!sim.surging)return;
    if(!pack){
      staging=new Float32Array(values.length);
      pack=halfWriter(staging,values);
    }
    for(let j=0;j<n;j++)rows[j]=sim.stageAtRow(j);
    for(let j=0;j<n;j++){
      const lo=Math.max(0,j-1),hi=Math.min(n-1,j+1);
      const k=4*(j*bankWidth+(bankWidth>>1));
      staging[k]=rows[j];
      // The longitudinal normal component is the negative surface slope.
      staging[k+1]=(rows[lo]-rows[hi])/(hi-lo);
    }
    writeBankProfile(sim,staging);
    pack(0,staging.length);
    profile.needsUpdate=true;
  }
  return {uniforms,update};
}

// The first two components of the static mask locate the bow ring and
// wake. The other two track local roof height and whole-stone height
// respectively, premultiplied for filtering. A submerged obstruction can still
// create a wave, but its sharp white outline fades as the river rises.
export const rockWakeGLSL=/* glsl */`
  vec2 rockWake(vec4 mask, float rise) {
    if(rise<=0.)return mask.rg;
    vec2 head=1.5*mask.ba/max(mask.rg,vec2(.004));
    vec2 damping=smoothstep(vec2(.0),vec2(.34),rise-head);
    return mask.rg*(1.-vec2(.90,.67)*damping);
  }
`;
