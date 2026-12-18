// Offline horizon integration for light blocked by rocks on the lake bed.
// Regenerate both tiers after changing the lake or its stones. Requires ffmpeg.
import {execFileSync} from 'node:child_process';
import {writeFileSync,unlinkSync,mkdtempSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import * as T from 'three';
import {createLandscape} from '../src/landscape.js';
import {createHydro} from '../src/hydro.js';
import {bedSampler,createAquatic} from '../src/aquatic.js';
import {level,smooth} from '../src/world.js';

const output=process.argv[2]??fileURLToPath(new URL('../public/terrain/',import.meta.url));
// A 100 m square, in world metres. WebGL samples the raw data with flipY off.
const x0=-42,z0=151,length=100;
const loader=T.TextureLoader.prototype.load;
T.TextureLoader.prototype.load=()=>new T.Texture();
try{
  for(const low of [true,false])bake(low);
}finally{T.TextureLoader.prototype.load=loader;}

// The meadow is a shared mesh for stone and swaying vegetation. Each
// pebble has its own indexed surface, emitted in one contiguous packet.
// Keep only those spanning at least two texels and 16 cm on average.
function meadowStones(geometry,pitch){
  const {position:p,blade}=geometry.attributes,tri=geometry.index.array;
  const indices=[];
  let count=0;
  for(let i=0;i<tri.length;){
    // The same test as the meadow fragment shader. Stems have |z| <= 1.
    if(blade.getZ(tri[i])<1.5){i+=3;continue;}
    const first=tri[i],start=i;
    let end=first;
    do{
      end=Math.max(end,tri[i],tri[i+1],tri[i+2]);
      i+=3;
    }while(i<tri.length&&Math.min(tri[i],tri[i+1],tri[i+2])<=end);
    let left=Infinity,right=-Infinity,near=Infinity,far=-Infinity;
    for(let v=first;v<=end;v++){
      if(blade.getZ(v)<1.5||blade.getX(v)!==0)throw Error('Unexpected meadow topology');
      left=Math.min(left,p.getX(v));right=Math.max(right,p.getX(v));
      near=Math.min(near,p.getZ(v));far=Math.max(far,p.getZ(v));
    }
    if(far<z0||near>z0+length||right<x0||left>x0+length)continue;
    if((right-left)*(far-near)<Math.max(.16,2*pitch)**2)continue;
    for(let j=start;j<i;j++)indices.push(tri[j]);
    count++;
  }
  return {geometry,indices,count};
}

function bake(low){
  const n=low?800:1600,pitch=length/n;
  const sim=createHydro(),params={view:'natural',storm:0};
  const land=createLandscape({scene:new T.Scene(),low,params,sim});
  const terrain=bedSampler(land.bedGeo);
  const camera=new T.PerspectiveCamera();
  const aquatic=createAquatic({landscape:land,low,params,camera,sunDir:new T.Vector3(0,1,0)});
  const meadows=aquatic.group.children.filter(m=>m.geometry.attributes.blade)
    .map(m=>meadowStones(m.geometry,pitch)).filter(m=>m.count);
  const count=meadows.reduce((n,m)=>n+m.count,0);
  if(!count)throw Error('No large meadow contacts');
  console.log({low,meadowStones:count});
  const meshes=land.group.children.filter(m=>m.name==='Granite erratics and cobble bars');
  const top=new Float32Array(n*n),rgb=Buffer.alloc(n*n*3);
  const rays=[];
  for(let i=0;i<24;i++){
    const angle=2*Math.PI*(i+.5)/24,ray=[];
    for(const d of [1,1.7,2.6,3.9,5.5,7.4,10.1,13.4,17.2,22,28]){
      const dx=Math.round(d*Math.cos(angle)),dz=Math.round(d*Math.sin(angle));
      const r=pitch*Math.hypot(dx,dz);
      if(r>1.84||ray.some(p=>p.dx===dx&&p.dz===dz))continue;
      ray.push({dx,dz,k:dx+n*dz,r2:r*r,fade:1-smooth(.25,1.84,r)});
    }
    rays.push(ray);
  }
  // Treat each visible triangle as an opaque canopy seen from above.
  // Rasterize actual geometry so even a tilted stone has the right outline.
  function raster(p,t){
    for(let i=0;i<t.length;i+=3){
      const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3;
      const ax=(p[a]-x0)/pitch-.5,az=(p[a+2]-z0)/pitch-.5;
      const bx=(p[b]-x0)/pitch-.5,bz=(p[b+2]-z0)/pitch-.5;
      const cx=(p[c]-x0)/pitch-.5,cz=(p[c+2]-z0)/pitch-.5;
      const l=Math.max(0,Math.ceil(Math.min(ax,bx,cx)));
      const r=Math.min(n-1,Math.floor(Math.max(ax,bx,cx)));
      const u=Math.max(0,Math.ceil(Math.min(az,bz,cz)));
      const v=Math.min(n-1,Math.floor(Math.max(az,bz,cz)));
      if(l>r||u>v)continue;
      const det=(bx-ax)*(cz-az)-(cx-ax)*(bz-az);
      if(Math.abs(det)<1e-9)continue;
      for(let z=u;z<=v;z++)for(let x=l;x<=r;x++){
        const w=((x-ax)*(cz-az)-(z-az)*(cx-ax))/det;
        const q=((z-az)*(bx-ax)-(x-ax)*(bz-az))/det;
        if(w<0||q<0||w+q>1)continue;
        const y=p[a+1]+w*(p[b+1]-p[a+1])+q*(p[c+1]-p[a+1]);
        top[z*n+x]=Math.max(top[z*n+x],y);
      }
    }
  }
  const heights=[-.48,0,.48];
  for(const [channel,shift] of heights.entries()){
    sim.grid.erosion.fill(shift);
    land.refreshBed();land.update(0);
    top.fill(-Infinity);
    for(const {geometry} of meshes)raster(geometry.attributes.position.array,geometry.index.array);
    // Touch the habitat at each meadow so that its usual visibility cull
    // never leaves stale bed offsets. Match the plant shader's ceiling.
    for(const {geometry,indices} of meadows){
      camera.position.copy(geometry.boundingSphere.center);
      aquatic.update(0,0);
      const {position,shift}=geometry.attributes;
      const p=position.array.slice(),ceiling=level(190)-.162;
      for(let j=0;j<position.count;j++)p[3*j+1]=Math.min(ceiling,p[3*j+1]+shift.getX(j));
      raster(p,indices);
    }
    // Exclude buried material. Evaluate rock height above the local
    // terrain so sloping banks alone never produce a false shadow.
    const active=new Uint8Array(n*n);
    for(let j=0;j<top.length;j++){
      if(!Number.isFinite(top[j]))continue;
      const x=j%n,z=Math.floor(j/n);
      top[j]-=terrain(x0+(x+.5)*pitch,z0+(z+.5)*pitch);
      if(top[j]<=0)continue;
      const r=Math.ceil(Math.min(1.84,top[j]*3+.15)/pitch);
      const l=Math.max(0,x-r),h=Math.min(n,x+r+1);
      for(let row=Math.max(0,z-r);row<=Math.min(n-1,z+r);row++)
        active.fill(1,n*row+l,n*row+h);
    }
    let count=0,peak=0;
    for(let j=0;j<top.length;j++){
      if(!active[j])continue;
      // The cosine-weighted solid angle in a sector under an obstruction
      // of elevation a equals sin²(a) = h²/(h²+d²).
      let sum=0;
      const x=j%n,z=Math.floor(j/n);
      const edge=Math.min(x,n-1-x,z,n-1-z);
      for(const ray of rays){
        let horizon=0;
        for(const {dx,dz,k,r2,fade} of ray){
          if(edge<29&&(x+dx<0||x+dx>=n||z+dz<0||z+dz>=n))continue;
          const h=top[j+k];
          if(!(h>0))continue;
          horizon=Math.max(horizon,fade*h*h/(r2+h*h));
        }
        sum+=horizon;
      }
      const blocked=Math.min(1,sum/rays.length+.45*smooth(0,.11,top[j]));
      const a=Math.round(255*blocked*smooth(.12,1.1,edge*pitch));
      rgb[3*j+channel]=a;
      if(a>0)count++;
      peak=Math.max(peak,a);
    }
    if(!count||peak<128||count>.7*top.length)throw Error('Check generated contact map');
    console.log({low,shift,n,count,peak});
  }
  const file=resolve(output,low?'contact-small.webp':'contact.webp');
  const temp=mkdtempSync(resolve(tmpdir(),'sierra-bake-')),raw=resolve(temp,'rgb.raw');
  writeFileSync(raw,rgb);
  try{
    execFileSync('ffmpeg',['-nostdin','-loglevel','error','-y','-f','rawvideo','-s',n+'x'+n,
      '-pix_fmt','rgb24','-i',raw,'-frames:v','1','-c:v','libwebp','-lossless','1',file],
      {timeout:60000});
  }finally{unlinkSync(raw);rmdirSync(temp);}
}
