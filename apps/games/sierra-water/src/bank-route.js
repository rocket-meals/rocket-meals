import {center,width,ground,level,rocks} from './world.js';
import {bankRows,bankStart,bankCells as C,bankDx as dx} from './flood-bank.js';
const stride=2*C,n=stride*bankRows;
const field=()=>new Float64Array(n);

// Minimum crest height among all four-neighbour routes back to the
// channel. Each edge requires a small positive slope in the return
// direction. Work in absolute elevations to preserve the valley grade.
export function drainPaths(raw,datum,grade=.004){
  const h=field(),link=new Int32Array(n);
  h.fill(Infinity);link.fill(-1);
  const heap=new Int32Array(n+1),order=new Int32Array(n);
  let end=0;
  function raise(i,y,parent){
    const w=Math.max(raw[i],y);
    if(w>=h[i])return;
    h[i]=w;link[i]=parent;
    // A decrease in the required sill may also require moving an
    // existing entry up the queue. Each cell only ever owns one slot.
    let p=order[i]||++end;
    while(p>1 && h[heap[p>>1]]>w){
      heap[p]=heap[p>>1];order[heap[p]]=p;p>>=1;
    }
    heap[p]=i;order[i]=p;
  }
  for(let j=0;j<bankRows;j++)for(let s=0;s<2;s++)
    raise(j*stride+s*C,datum[j]+dx*grade,-1);
  while(end){
    const i=heap[1],last=heap[end--];
    let p=1;
    while(2*p<=end){
      let child=2*p;
      if(child<end&&h[heap[child+1]]<h[heap[child]])child++;
      if(h[last]<=h[heap[child]])break;
      heap[p]=heap[child];order[heap[p]]=p;
      p=child;
    }
    if(end){heap[p]=last;order[last]=p;}
    order[i]=0;
    const d=i%C;
    if(d>0)raise(i-1,h[i]+dx*grade,i);
    if(d+1<C)raise(i+1,h[i]+dx*grade,i);
    if(i>=stride)raise(i-stride,h[i]+grade,i);
    if(i<n-stride)raise(i+stride,h[i]+grade,i);
  }
  return {floor:h,link};
}

// A submerged shoulder can be overtopped. Use the same ellipsoid
// as the pressure and shear model inside the channel.
export function bankTerrain(scale=1,grade=.004){
  const raw=field(),datum=new Float64Array(bankRows),stone=field(),bed=field();
  const X=field();
  for(let j=0;j<bankRows;j++){
    const z=bankStart+j+.5,c=center(z),w=width(z);
    datum[j]=level(z);
    for(let s=0;s<2;s++)for(let d=0;d<C;d++){
      const i=j*stride+s*C+d;
      X[i]=c+(s?1:-1)*(w+(d+.5)*dx);
      raw[i]=ground(X[i],z);
    }
  }
  if(scale>0)for(const r of rocks){
    const size=Math.max(r.rx,r.rz)*scale;
    if(r.z+size<=bankStart||r.z-size>=bankStart+bankRows)continue;
    const cs=Math.cos(r.rot),sn=Math.sin(r.rot);
    const first=Math.max(0,Math.floor(r.z-size-bankStart));
    const last=Math.min(bankRows,Math.ceil(r.z+size-bankStart));
    for(let j=first;j<last;j++){
      const z=bankStart+j+.5-r.z;
      for(let i=j*stride;i<(j+1)*stride;i++){
        const x=X[i]-r.x;
        if(Math.abs(x)>=size)continue;
        const a=(cs*x-sn*z)/(scale*r.rx),b=(sn*x+cs*z)/(scale*r.rz);
        const radius=1-a*a-b*b;
        if(radius<=0)continue;
        const cap=r.y+r.ry*Math.sqrt(radius);
        if(cap>raw[i]){
          stone[i]+=cap-raw[i];
          raw[i]=cap;
        }
      }
    }
  }
  const {floor,link}=drainPaths(raw,datum,grade);
  for(let i=0;i<n;i++)bed[i]=floor[i]-datum[(i/stride)|0];
  return {raw,datum,link,bed,stone};
}
