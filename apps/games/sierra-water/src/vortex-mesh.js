import * as THREE from 'three';
import {EYE_X,EYE_Z} from './vortex-flow.js';

// Bisect a shared edge based solely on its length and midpoint. Both
// triangles make the same decision, including across lake tile borders.
// Draw ranges remain expressible in the original reach-strip coordinates.
export function refineOutlet(source,low=false){
  const src=source.index.array, attr=source.attributes;
  const n=attr.position.count;
  const xx=[],zz=[],parents=[],halves=new Map(),idx=[];
  const range=new Uint32Array(src.length/3+1);
  for(let i=0;i<n;i++){
    xx.push(attr.position.getX(i)-EYE_X);
    zz.push(attr.position.getZ(i)-EYE_Z);
  }
  const spacing=low?.188:.097;
  function score(a,b){
    const dx=xx[a]-xx[b],dz=zz[a]-zz[b];
    const x=xx[a]+xx[b],z=zz[a]+zz[b];
    const d2=.25*(x*x+z*z);
    if(d2>16*16)return 0;
    const edge=spacing*(1+d2*.043);
    return (dx*dx+dz*dz)/(edge*edge);
  }
  function split(a,b,c){
    const ab=score(a,b),bc=score(b,c),ca=score(c,a);
    if(ab<=1&&bc<=1&&ca<=1){idx.push(a,b,c);return}
    if(bc>ab&&bc>=ca){const t=a;a=b;b=c;c=t}
    else if(ca>ab&&ca>bc){const t=a;a=c;c=b;b=t}
    const key=a<b?a*1048576+b:b*1048576+a;
    let m=halves.get(key);
    if(m===undefined){
      m=xx.length;halves.set(key,m);
      xx.push(.5*(xx[a]+xx[b]));zz.push(.5*(zz[a]+zz[b]));
      parents.push(a,b);
    }
    split(a,m,c);split(m,b,c);
  }
  for(let i=0;i<src.length;i+=3){
    range[i/3]=idx.length;
    const a=src[i],b=src[i+1],c=src[i+2];
    if(Math.abs(xx[a])>23||Math.abs(zz[a])>23)idx.push(a,b,c);
    else split(a,b,c);
  }
  range[src.length/3]=idx.length;
  if(!parents.length)return null;
  const geo=new THREE.BufferGeometry();
  for(const [name,base] of Object.entries(attr)){
    const size=base.itemSize;
    const dst=new base.array.constructor(xx.length*size);
    dst.set(base.array);
    for(let j=0,m=n*size;j<parents.length;j+=2){
      const a=parents[j]*size,b=parents[j+1]*size;
      for(let k=0;k<size;k++)dst[m++]=.5*(dst[a+k]+dst[b+k]);
    }
    geo.setAttribute(name,new THREE.BufferAttribute(dst,size,base.normalized));
  }
  geo.setIndex(idx);
  return {geo,range};
}

export function outletTiles(low){
  const tiles=[],cache=new Map();
  let shown=false;
  return {
    add(mesh){tiles.push({mesh,source:null,active:null})},
    apply(enabled){
      if(!enabled&&!shown)return;
      shown=enabled;
      for(const slot of tiles){
        const {mesh}=slot;
        const src=mesh.geometry===slot.active?slot.source:mesh.geometry;
        slot.source=src;
        if(!enabled){mesh.geometry=src;slot.active=null;continue}
        if(!mesh.visible)continue;
        if(!cache.has(src))cache.set(src,refineOutlet(src,low));
        const tile=cache.get(src);
        if(!tile)continue;
        const {geo,range}=tile,{start,count}=src.drawRange;
        const first=range[start/3],end=range[Math.min(src.index.count,start+count)/3];
        geo.setDrawRange(first,end-first);
        slot.active=mesh.geometry=geo;
      }
    }
  };
}
