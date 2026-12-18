import * as T from 'three';
import {poolGrid} from './plunge.js';
import {halfWriter} from './flow-map.js';

const {left,top,nx,nz,dx,dy,layers,size}=poolGrid;
const slices=2*(layers+1);
export const poolExit=top+nz*dx;

// The two time levels share one 3D texture. Integer layer centres keep the
// final surface-only layer out of trilinear taps on the deepest velocity.
export function makePoolVolume(sim){
  if(!sim.pool)return null;
  const pixels=new Uint16Array(2*size);
  const texture=new T.Data3DTexture(pixels,nx,nz,slices);
  texture.name='Plunge currents and gas fraction';
  texture.type=T.HalfFloatType;
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.unpackAlignment=1;
  let revision=-1;
  const old=halfWriter(sim.pool.previous,pixels);
  const current=halfWriter(sim.pool.data,pixels.subarray(size));
  function update(){
    if(revision===sim.flowRevision)return false;
    revision=sim.flowRevision;
    old(0,size);current(0,size);
    texture.needsUpdate=true;
    return true;
  }
  return {texture,update,invalidate(){revision=-1;},dispose(){texture.dispose();}};
}
export const poolVolumeGLSL=/* glsl */`
  uniform highp sampler3D poolVolume;
  vec2 poolUV(vec2 pos){
    return (pos-vec2(${left}.,${top}.))/vec2(${(nx*dx).toFixed(4)},${(nz*dx).toFixed(4)});
  }
  float poolWeight(vec2 p){
    vec2 d=min(p,1.-p)*vec2(${(nx*dx).toFixed(4)},${(nz*dx).toFixed(4)});
    return smoothstep(0.,1.2,d.x)*smoothstep(0.,p.y<.5?1.35:5.,d.y);
  }
  vec4 poolRead(vec2 p,float slice,float alpha){
    vec3 uv=vec3(p,slice/${slices}.);
    return mix(textureLod(poolVolume,uv,0.),textureLod(poolVolume,uv+vec3(0.,0.,.5),0.),alpha);
  }
  vec4 poolJet(vec2 p,float depth,float alpha){
    return poolRead(p,clamp(depth/${dy},.5,${layers-.5}),alpha);
  }
  vec4 poolSkin(vec2 p,float alpha){
    return poolRead(p,${layers+.5},alpha);
  }
`;
