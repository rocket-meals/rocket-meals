// Display the same two-dimensional solution as the surge, one hydraulic tick
// behind. All GPU samples still share the existing river stage texture.
import {center,clamp,smooth,width,ZMIN,ZMAX} from './world.js';
import {bankCells as cells,bankDx as dx,bankStart as start,bankRows as rows,bankFirst} from './flood-bank.js';

// Keep all existing stage lookups at x=.5. The two columns on each
// side each contain seven contiguous profiles along the 56 m reach.
// One guard row at each end leaves hardware filtering in z intact.
const perColumn=cells/2,stations=ZMAX-ZMIN;
// Each outer column contains pairs of downstream velocities. Four
// components hold the two neighbours for each of the inner two lanes.
// The shader can then interpolate a full vector with one extra fetch.
export const bankWidth=7;
const middle=bankWidth>>1,channels=5;
const columns=2*cells+1;
export const overbank=rise=>2.95*smooth(0,.11,rise)+5.65*rise;
const stride=columns*channels;
const map=new WeakMap();
function create(sim){
  const data=new Float32Array((rows+2)*stride);
  const tangent=new Float32Array(rows*2);
  for(let j=0;j<rows;j++){
    const z=start+j+.5;
    for(let s=0;s<2;s++)tangent[2*j+s]=.5*((center(z+1)-center(z-1))+(s?1:-1)*(width(z+1)-width(z-1)));
  }
  let stamp,previous;
  function update(){
    const banks=sim.flood.banks,t=sim.flowHistory?.().fraction??1;
    if(stamp===sim.revision&&t===previous)return data;
    stamp=sim.revision;previous=t;
    for(let j=0;j<rows;j++){
      const mid=(j+1)*stride+channels*cells;
      const rise=sim.stageAtRow(bankFirst+j);
      const fade=smooth(0,4,Math.min(j,rows-1-j));
      for(let s=0;s<2;s++){
        const d=s?channels:-channels,k0=(j*2+s)*cells;
        let wetWidth=0,eta=rise;
        for(let i=0;i<cells;i++){
          const k=k0+i,a=mid+(i+1)*d;
          const h=banks.previous[k]+t*(banks.depth[k]-banks.previous[k]);
          const u=banks.priorVelocity[k]+t*(banks.velocity[k]-banks.priorVelocity[k]);
          const v=banks.downstream?banks.priorDownstream[k]+t*(banks.downstream[k]-banks.priorDownstream[k]):0;
          const wet=smooth(.0005,.008,h);
          // Extend a dry surface below the sill. At the front, approach
          // the resolved free surface continuously over the last 8 mm.
          const dry=Math.min(eta,Math.max(0,banks.bed[k]-.012));
          eta=dry+wet*(banks.bed[k]+h-dry);
          data[a]=fade*(eta-rise);
          data[a+3]=(s?1:-1)*wet*u;
          data[a+4]=wet*v;
          // A boulder may split a row into two wet intervals. Move
          // the outer mesh limit to the furthest connected patch,
          // with the same film fade as the level interpolation.
          wetWidth=Math.max(wetWidth,dx*(i+1)*wet);
        }
        // The mesh already extends 1.05 m past each bank at rest.
        data[mid+2+s]=fade*(Math.max(0,wetWidth-.28)-overbank(rise));
      }
    }
    for(let j=0;j<rows;j++){
      const mid=(j+1)*stride+channels*cells;
      for(let s=0;s<2;s++){
        const d=s?channels:-channels,along=tangent[2*j+s];
        for(let i=1;i<=cells;i++){
          const a=mid+i*d;
          const x=(s?1:-1)*(data[a-d]-data[i===cells?a:a+d])/(2*dx);
          data[a+1]=x;
          data[a+2]=(data[a-stride]-data[a+stride])*.5-along*x;
        }
      }
    }
    return data;
  }
  return {update};
}
function display(sim){
  let f=map.get(sim);
  if(!f){f=create(sim);map.set(sim,f);}
  return f.update();
}

export function writeBankProfile(sim,values){
  if(!sim.flood?.banks)return;
  const data=display(sim);
  for(let j=0;j<rows;j++){
    const mid=(j+1)*stride+channels*cells;
    for(let side=0;side<2;side++){
      const sign=side?1:-1;
      values[4*((j+bankFirst)*bankWidth+middle)+2+side]=data[mid+2+side];
      for(let i=0;i<cells;i++){
        const col=middle+sign*(i<perColumn?1:2),row=(i%perColumn)*(rows+2)+j+1;
        const start=mid+channels*(i+1)*sign,pixel=4*(row*bankWidth+col);
        for(let c=0;c<4;c++)values[pixel+c]=data[start+c];
        const pair=4*(row*bankWidth+middle+3*sign)+(i<perColumn?0:2);
        values[pair]=data[start+4];
        values[pair+1]=data[start+4+(i===cells-1?0:sign*channels)];
      }
    }
  }
}

// Append the lateral level correction to the end of the existing
// moisture texture. A zero texel leaves the original height unchanged.
export function writeContact(sim,bytes,bands){
  if(!sim.flood?.banks)return false;
  const data=display(sim);
  let changed=false;
  for(let j=0;j<rows;j++){
    const mid=(j+1)*stride+channels*cells;
    for(let i=0;i<2*cells;i++){
      const a=2*((stations+j)*bands+i);
      const k=i<cells?-1-i:i-cells+1;
      const offset=Math.round(data[mid+channels*k]*400);
      const pos=Math.max(0,offset),neg=Math.max(0,-offset);
      if(pos!==bytes[a]||neg!==bytes[a+1]){
        bytes[a]=pos;bytes[a+1]=neg;changed=true;
      }
    }
  }
  return changed;
}

// The first texel lies half a cell away from the channel edge. Match
// the GPU's linear filtering on the bank and along the river.
export function bankSample(sim,x,z){
  if(!sim.surging||!sim.flood?.banks||z<=start||z>=start+rows)return null;
  const side=x-center(z),edge=Math.abs(side)-width(z);
  if(edge<=0)return null;
  const data=display(sim),b=z-start+.5,j=Math.floor(b),v=b-j;
  const s=side>0?1:0,d=s?channels:-channels,mid=j*stride+channels*cells;
  const read=k=>data[k]+v*(data[k+stride]-data[k]);
  const q=clamp(.5+edge/dx,1,cells),i=Math.min(cells-1,Math.floor(q)),u=q-i;
  const p=mid+i*d,fade=smooth(0,.5*dx,edge);
  const level=sim.stage(z),rise=level+fade*((1-u)*read(p)+u*read(p+d));
  const velocity=(1-u)*read(p+3)+u*read(p+d+3);
  const downstream=(1-u)*read(p+4)+u*read(p+d+4);
  // Measure the signed speed perpendicular to this bank. The map is
  // x = centre(z) ± [width(z) + distance], with unit Jacobian magnitude.
  const sign=s?1:-1,z0=Math.floor(z);
  const m=sign*(center(z0+1)-center(z0))+width(z0+1)-width(z0);
  const length=Math.sqrt(1+m*m);
  const crossflow=(sign*velocity-m*downstream)/length;
  const along=(downstream+m*sign*velocity)/length;
  const reach=Math.max(0,overbank(level)+read(mid+2+s));
  return {rise,velocity,downstream,crossflow,along,reach,outward:crossflow>0,resolved:edge<=dx*cells};
}

export const bankGLSL=/*glsl*/`
  vec4 shelfCell(float i,float side,float z){
    float lane=step(${perColumn}.,i);
    float row=z-${start}.+1.+(i-lane*${perColumn}.)*${rows+2}.;
    return texture2D(riverStage,vec2(.5+side*(1.+lane)/${bankWidth}.,row/${stations}.));
  }
  vec4 bankFront(float edge,float side,float z,out float downstream){
    float p=clamp(edge/${dx}-.5,0.,${cells-1}.);
    float i=min(${cells-2}.,floor(p));
    float lane=step(${perColumn}.,i);
    float row=z-${start}.+1.+(i-lane*${perColumn}.)*${rows+2}.;
    vec4 pair=texture2D(riverStage,vec2(.5+side*3./${bankWidth}.,row/${stations}.));
    vec2 v=mix(pair.xy,pair.zw,lane);
    downstream=mix(v.x,v.y,p-i);
    return mix(shelfCell(i,side,z),shelfCell(i+1.,side,z),p-i);
  }
`;

// Cache world-to-grid mapping for many fixed probes within both banks.
// The returned array interleaves rise and signed world-x current, plus
// signed world-z current for a vector probe. Read
// the same time-interpolated cells as bankSample, including thin films.
export function bankProbes(sites,vector=false){
  const n=sites.length,count=vector?3:2;
  const addresses=new Uint16Array(2*n),weights=new Float32Array(3*n),out=new Float32Array(count*n);
  for(let i=0;i<n;i++){
    const {x,z}=sites[i],lateral=x-center(z),edge=Math.abs(lateral)-width(z);
    if(edge<=0||edge>cells*dx||z<start+.5||z>start+rows-.5)throw Error('Root outside bank strip');
    const r=z-start-.5,j=Math.floor(r);
    const cell=cells+Math.sign(lateral)*clamp(.5+edge/dx,1,cells);
    const col=Math.min(2*cells-1,Math.floor(cell));
    addresses[i*2]=bankFirst+j;
    addresses[i*2+1]=stride*(j+1)+channels*col;
    weights[i*3]=cell-col;
    weights[i*3+1]=r-j;
    weights[i*3+2]=smooth(0,.5*dx,edge);
  }
  return function sample(sim){
    const data=display(sim);
    for(let i=0;i<n;i++){
      const j=addresses[i*2],a=addresses[i*2+1],b=a+stride;
      const x=weights[i*3],z=weights[i*3+1],fade=weights[i*3+2];
      const h0=data[a]+x*(data[a+channels]-data[a]),h1=data[b]+x*(data[b+channels]-data[b]);
      const u0=data[a+3]+x*(data[a+channels+3]-data[a+3]),u1=data[b+3]+x*(data[b+channels+3]-data[b+3]);
      const stage=sim.stageAtRow(j);
      out[count*i]=stage+z*(sim.stageAtRow(j+1)-stage)+fade*(h0+z*(h1-h0));
      out[count*i+1]=u0+z*(u1-u0);
      if(vector){
        const v0=data[a+4]+x*(data[a+channels+4]-data[a+4]);
        const v1=data[b+4]+x*(data[b+channels+4]-data[b+4]);
        out[count*i+2]=v0+z*(v1-v0);
      }
    }
    return out;
  }
}
