// A metre grid in world coordinates resolves the near-shore shelves more
// closely than the 44 cells across the whole lake. Cache the bed by row,
// and apply the hydraulic solution's live bed change and excess stage.
import * as T from 'three';
import {ZMIN,center,width,level,ground,rocks,clamp} from './world.js';

export const bedSize=64;

function section(z){
  const mid=center(z),w=width(z),water=level(z);
  const left=Math.floor(mid-w)-4,right=Math.ceil(mid+w)+4;
  const bottom=new Float32Array(right-left).fill(NaN);
  const gap=new Float32Array(right-left).fill(Infinity);
  // Keep stone clearance separate so deposition can bury a stone, and
  // higher stages can overtop it without moving it with the sand.
  for(const r of rocks){
    const radius=Math.max(r.rx,r.rz),v=z-r.z;
    if(Math.abs(v)>=radius)continue;
    const c=Math.cos(r.rot),s=Math.sin(r.rot);
    const end=Math.min(right,Math.ceil(r.x+radius));
    for(let x=Math.max(left,Math.floor(r.x-radius));x<end;x++){
      const u=x+.5-r.x;
      const a=((c*u-s*v)/r.rx)**2+((s*u+c*v)/r.rz)**2;
      if(a<1)gap[x-left]=Math.min(gap[x-left],water-r.y-r.ry*Math.sqrt(1-a));
    }
  }
  return {mid,w,water,left,right,bottom,gap};
}

export function makeWakeBed(sim){
  const data=new Uint8Array(bedSize*bedSize),rows=new Map();
  const texture=new T.DataTexture(data,bedSize,bedSize,T.RedFormat);
  texture.magFilter=texture.minFilter=T.LinearFilter;
  // The launch uses a 1.3 m stencil. A wet pair of endpoints can
  // straddle a dry rock. Cache depth and a conservative clearance flag
  // together so checking both costs no extra simulation texture reads.
  let wide,wideVersion=-1;
  function wideBed(){
    if(!wide){
      wide=new T.DataTexture(new Uint8Array(2*data.length),bedSize,bedSize,T.RGFormat);
      wide.magFilter=wide.minFilter=T.LinearFilter;
    }
    if(wideVersion===texture.version)return wide;
    const out=wide.image.data,n=bedSize;
    for(let j=0,k=0;j<n;j++)for(let i=0;i<n;i++,k++){
      // Raw 34 is 3.125 cm of water. Flag any dry node and all
      // neighbours a Chebyshev distance of one grid cell from it.
      // Match the texture's clamp-to-edge extension. In a uniform
      // fallback bed even probes beyond the tile see open water.
      const left=i?k-1:k,right=i+1<n?k+1:k;
      const down=j?n:0,up=j+1<n?n:0;
      const clear=Math.min(data[left-down],data[k-down],data[right-down],
                           data[left],data[k],data[right],
                           data[left+up],data[k+up],data[right+up])>=34;
      out[2*k]=data[k];
      out[2*k+1]=clear?255:0;
    }
    wideVersion=texture.version;
    wide.needsUpdate=true;
    return wide;
  }
  if(!sim.grid?.erosion){
    data.fill(255);texture.needsUpdate=true;
    return {texture,wideBed,x:0,z:0,update(){}};
  }
  const tile={texture,wideBed,x:0,z:0,update};
  let revision=-1,surging=false;
  function update(x,z){
    // The motor patch reaches 24.96 m astern at most. Leave another
    // metre for the stencil and several metres for motion between ticks.
    const x0=Math.floor(x)-bedSize/2,z0=Math.floor(z)-bedSize/2;
    // A paddle stroke changes wave heights but leaves the bed untouched.
    // Only a surge needs stage changes in addition to bed revisions.
    const version=sim.surging?sim.revision:(sim.bedRevision??sim.stats?.days??sim.revision);
    if(revision===version&&surging===sim.surging&&Math.abs(x0-tile.x)<5&&Math.abs(z0-tile.z)<5)return;
    revision=version;surging=sim.surging;
    tile.x=x0;tile.z=z0;
    const {nx,nz,erosion}=sim.grid;
    data.fill(0);
    for(let j=0;j<bedSize;j++){
      const row=z0+j,m=clamp(row-ZMIN,0,nz-1);
      if(!rows.has(row))rows.set(row,section(row+.5));
      const {mid,w,water,left,right,bottom,gap}=rows.get(row);
      const slope=nx/(2*w),rise=sim.surging?sim.flood.rise[m]:0;
      const end=Math.min(right,x0+bedSize);
      for(let i=Math.max(left,x0);i<end;i++){
        const k=i-left;
        if(!Number.isFinite(bottom[k]))bottom[k]=water-ground(i+.5,row+.5);
        const u=clamp((i+.5-mid)*slope+(nx-1)*.5,0,nx-1.00001),a=u|0,b=m*nx+a;
        const change=erosion[b]+(u-a)*(erosion[b+1]-erosion[b]);
        const h=Math.min(bottom[k]-change,gap[k])+rise;
        // Signed water column, -0.50 .. 3.48 m. Interpolate across the
        // shoreline before discarding dry cells, not after clamping.
        data[j*bedSize+i-x0]=clamp(Math.round(64*h)+32,0,255);
      }
    }
    texture.needsUpdate=true;
  }
  return tile;
}
