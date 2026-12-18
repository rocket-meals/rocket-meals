// Refraction and shoaling of the longer spectral band. At the entrance to
// shallow water, hold frequency fixed and solve for the new wavenumber.
// A stationary map bends the wave coordinates, so no per-frame FFTs or
// texture uploads are needed beyond the existing deep-water transform.
import * as T from 'three';
import {clamp,depth,smooth} from './world.js';
import {lakeModes} from './lake-swell.js';
import {waveBands} from './spectrum.js';

const {peak,heading}=waveBands[0];
const k0=2*Math.PI/peak;
export const windX=Math.sin(heading),windZ=Math.cos(heading);
const x0=-112,z0=144,nx=224,nz=188;


// Airy gravity waves. Capillary effects here are negligible at 4.6 m.
// k tanh(kh) = k0. With constant ray width the energy flux scales as
// amplitude² times group velocity. Exact group-velocity ratio follows
// from differentiating the finite-depth dispersion relation.
export function fixedFrequency(h,reference=k0){
  if(!(h>0))throw new RangeError('Depth must be positive');
  if(h>16)return {k:reference,gain:1};
  let k=Math.sqrt(reference*reference+reference/h);
  for(let i=0;i<5;i++){
    const t=Math.tanh(k*h);
    k-=(k*t-reference)/(t+k*h*(1-t*t));
  }
  const t=Math.tanh(k*h);
  return {k,gain:1/Math.sqrt(t+k*h*(1-t*t))};
}

// Solve |grad T| = k(h)/k0 using a first-order upwind discretization on
// a 1 m grid. T has units of equivalent deep-water path length. The two
// upwind edges carry an incoming plane wave. Dry cells extend that wind
// forcing through the shore with index 1, allowing new fronts to enter.
// This is a stationary phase model, with no reflection or diffraction.
function wavefront(index,bx=windX,bz=windZ){
  const t=new Float64Array(nx*nz);
  for(let j=0,a=0;j<nz;j++)for(let i=0;i<nx;i++,a++)
    t[a]=i&&j ? 1e6 : bx*i+bz*j;
  function sweep(di,dj){
    let change=0;
    for(let j=dj>0?1:nz-1;j>=1&&j<nz;j+=dj){
      for(let i=di>0?1:nx-1;i>=1&&i<nx;i+=di){
        const a=i+j*nx, n=index[a];
        const x=Math.min(t[a-1],i+1<nx?t[a+1]:1e6);
        const z=Math.min(t[a-nx],j+1<nz?t[a+nx]:1e6);
        const d=Math.abs(x-z);
        // Solve (T-x)² + (T-z)² = n² using only upwind neighbours.
        const candidate=d>=n ? Math.min(x,z)+n : .5*(x+z+Math.sqrt(2*n*n-d*d));
        if(candidate<t[a]){
          change=Math.max(change,t[a]-candidate);
          t[a]=candidate;
        }
      }
    }
    return change;
  }
  let change,cycles=0;
  do{
    change=Math.max(sweep(1,1),sweep(-1,1),sweep(-1,-1),sweep(1,-1));
  }while(++cycles<8&&change>1e-7);
  for(let j=0,a=0;j<nz;j++)for(let i=0;i<nx;i++,a++)
    t[a]=Math.max(0,t[a]-(bx*i+bz*j));
  return {delay:t,cycles,change};
}

// At the river join a front travelling upstream has already crossed the
// lake. Fade its accumulated delay linearly over 20 m, rounding the ends
// over two metres to limit stretching without kinks in the normals.
function riverTaper(z){
  if(z<=149)return 0;
  if(z<151)return (z-149)**2/80;
  if(z<=169)return (z-150)/20;
  if(z<171)return 1-(171-z)**2/80;
  return 1;
}

function smoothDelay(delay){
  // Smooth curvature discontinuities across one cell before computing
  // the chain-rule correction for the reflected sky and highlights.
  const phase=Float32Array.from(delay);
  for(let j=1;j<nz-1;j++)for(let i=1;i<nx-1;i++){
    const a=i+nx*j;
    phase[a]=.50*delay[a]+.125*(delay[a-nx]+delay[a+nx]+delay[a-1]+delay[a+1]);
  }
  return phase;
}

function writeChart(texels,delay,gain,reverse){
  const half=T.DataUtils.toHalfFloat,phase=smoothDelay(delay);
  // Differentiate the tapered phase so the chain rule includes the fade.
  if(reverse)for(let j=0;j+z0<171;j++){
    const fade=riverTaper(j+z0);
    for(let i=0;i<nx;i++)phase[j*nx+i]*=fade;
  }
  for(let j=0,a=0;j<nz;j++)for(let i=0;i<nx;i++,a++){
    texels[4*a]=half(phase[a]);
    texels[4*a+1]=half(.5*(phase[i+1<nx?a+1:a]-phase[i?a-1:a]));
    texels[4*a+2]=half(.5*(phase[j+1<nz?a+nx:a]-phase[j?a-nx:a]));
    texels[4*a+3]=half(gain[a]);
  }
}

// One signed angular delay and two derivatives per crossing mode. Each
// RGBA texel covers all four waves at a single position. Solve separately
// in the two wind directions rather than interpolating between rays.
const stride=4*nx*nz;
function writeCrossing(data,mode,layer,delay,k,flip){
  const half=T.DataUtils.toHalfFloat,p=smoothDelay(delay);
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){
    const a=nx*j+i,t=layer*stride+4*((flip?nz-j-1:j)*nx+i)+mode;
    data[t]=half(k*p[a]);
    data[t+stride]=half(.5*k*(p[i+1<nx?a+1:a]-p[i?a-1:a]));
    data[t+2*stride]=half((flip?-.5:.5)*k*(p[j+1<nz?a+nx:a]-p[j?a-nx:a]));
  }
}

function chartTexture(data,height){
  const texture=new T.DataTexture(data,nx,height,T.RGBAFormat,T.HalfFloatType);
  texture.magFilter=texture.minFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

function bilinear(texels,p,f,g){
  const from=T.DataUtils.fromHalfFloat,q=p+4*nx;
  return ((1-f)*from(texels[p])+f*from(texels[p+4]))*(1-g)
        +((1-f)*from(texels[q])+f*from(texels[q+4]))*g;
}

// The plane boundary is fixed for the lifetime of the chart. The alternate
// boundary is useful for comparing ray paths, independent of live wind.
export function buildShoal({riverIncident=false}={}){
  const factor=200,limit=6*factor;
  const table=Array.from({length:limit+1},(_,i)=>fixedFrequency(Math.max(.18,i/factor)));
  const index=new Float32Array(nx*nz),gain=new Float32Array(nx*nz);
  const bed=new Uint16Array(nx*nz),weight=new Float32Array(nx*nz);
  gain.fill(1);index.fill(1);
  for(let j=1;j<nz;j++){
    const z=z0+j,fade=smooth(149,163,z);
    if(!fade)continue;
    for(let i=1;i<nx;i++){
      const h=depth(x0+i,z);
      if(h<=0)continue;
      const a=j*nx+i;
      bed[a]=Math.min(limit,Math.round(h*factor));
      weight[a]=fade*smooth(.01,.36,h);
      const {k,gain:g}=table[bed[a]];
      // Prevent unbounded steepening at the moving waterline.
      index[j*nx+i]+=fade*smooth(.01,.36,h)*(Math.min(1.48,k/k0)-1);
      gain[j*nx+i]+=fade*(g*(.34+.66*smooth(.05,.35,h))-1);
    }
  }
  // Refraction depends on depth, not the wind envelope. With one FFT
  // for both directions, use a single stationary phase map. Its time
  // reverse follows the same paths. Mixing two delays here would add a
  // fictitious Doppler term to every carrier as the wind turns.
  const primary=wavefront(riverIncident?index:index.reverse());
  const data=new Uint16Array(8*stride);
  const down=data.subarray(0,stride),up=data.subarray(stride,2*stride);
  const source=riverIncident?down:up,opposite=riverIncident?up:down;
  writeChart(source,riverIncident?primary.delay:primary.delay.reverse(),gain,!riverIncident);
  // Keep both directional layers for CPU inspection and the eight-layer
  // atlas layout. Flip only the half-float sign of delay and derivatives.
  for(let i=0;i<stride;i++){
    const v=source[i];
    opposite[i]=v&&i%4!==3?v^0x8000:v;
  }
  const texture=chartTexture(down,nz),reverseTexture=chartTexture(up,nz);
  // The oblique modes all face +x. Mirror rows for those entering from +z.
  // The opposite wind reverses both axes in this local frame.
  for(const [mode,{x,z}] of lakeModes.entries()){
    const k=Math.hypot(x,z),bx=x/k,bz=Math.abs(z)/k,flip=z<0;
    const rate=Float64Array.from(table,(_,i)=>
      Math.min(1.48,fixedFrequency(Math.max(.18,i/factor),k).k/k)-1);
    for(let j=0,a=0;j<nz;j++)for(let i=0;i<nx;i++,a++)
      index[(flip?nz-j-1:j)*nx+i]=1+weight[a]*rate[bed[a]];
    writeCrossing(data,mode,2,wavefront(index,bx,bz).delay,k,flip);
    writeCrossing(data,mode,5,wavefront(index.reverse(),bx,bz).delay.reverse(),-k,flip);
  }
  const atlas=chartTexture(data,8*nz);

  // CPU contact and GPU displacement use the same half-float lookup.
  function sample(x,z,out,back=0,cross,gradient=false){
    if(z<148){out[0]=0;out[1]=1;if(gradient)out[2]=out[3]=0;return out;}
    const u=clamp(x-x0,0,nx-1),v=clamp(z-z0,0,nz-1);
    const i=Math.min(u|0,nx-2),j=Math.min(v|0,nz-2),a=4*(nx*j+i),f=u-i,g=v-j;
    const t=clamp(back,0,1);
    out[0]=bilinear(down,a,f,g);
    out[1]=bilinear(down,a+3,f,g);
    if(gradient)for(let m=1;m<=2;m++)out[m+1]=bilinear(down,a+m,f,g);
    // Only read directions with a nonzero weight at this probe time.
    if(cross&&z>=160)for(let m=0;m<4;m++){
      if(t<1)cross[m]=bilinear(data,2*stride+a+m,f,g);
      if(t>0)cross[m+4]=bilinear(data,5*stride+a+m,f,g);
    }
    return out;
  }
  return {texture,reverseTexture,atlas,sample,cycles:primary.cycles,change:primary.change,
    reverseCycles:primary.cycles,reverseChange:primary.change};
}

export const shoalDirectionGLSL=`
  const vec2 windBearing=vec2(${windX.toFixed(9)},${windZ.toFixed(9)});
`;
export const shoalLookupGLSL=/* glsl */`
  ${shoalDirectionGLSL}
  // Clamp to pixel centres within a layer before filtering the atlas.
  vec2 shoalUV(vec2 xz){
    vec2 ij=clamp(xz-vec2(${x0}.,${z0}.),vec2(0.),vec2(${nx-1}.,${nz-1}.));
    return (ij+.5)/vec2(${nx}.,${8*nz}.);
  }
`;
export const shoalGLSL=/* glsl */`
  ${shoalLookupGLSL}
  uniform sampler2D shoalMap;
  vec4 localShoal(vec2 xz){
    if(xz.y<148.)return vec4(0.,0.,0.,1.);
    return texture2D(shoalMap,shoalUV(xz));
  }
`;
