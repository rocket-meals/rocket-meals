// Subdivide only the immediate neighbourhood of a moving pressure source.
// The extra rows end on the original lake lattice. At the outer edge they
// collapse onto the nearest coarse endpoint, recovering the original b-c diagonal.
import * as T from 'three';
import {level,smooth} from './world.js';
const {min,max,abs}=Math;
export const wakeLead=1.52;
const inner=3.4,outer=6.5;
const width=145,stride=12,capacity=19000;
const radius2=outer*outer;
function makeGrid(material,group){
  const vertices=new Float32Array(capacity*stride);
  const store=new T.InterleavedBuffer(vertices,stride).setUsage(T.DynamicDrawUsage);
  const index=new T.BufferAttribute(new Uint16Array(capacity*6),1).setUsage(T.DynamicDrawUsage);
  const geo=new T.BufferGeometry();
  for(const [name,size,offset] of [['position',3,0],['uv',2,3],['profile',4,5],['sectionData',3,9]])
    geo.setAttribute(name,new T.InterleavedBufferAttribute(store,size,offset));
  geo.setIndex(index);
  const mesh=new T.Mesh(geo,material);
  mesh.name='Planing surface';mesh.frustumCulled=false;
  mesh.receiveShadow=true;mesh.visible=false;group.add(mesh);
  function show(n,count){
    mesh.visible=count>0;
    geo.setDrawRange(0,count);
    if(!count)return;
    if(n>capacity||count>index.array.length)throw Error('Exceeded wake refinement capacity '+n+' '+count);
    store.clearUpdateRanges();store.addUpdateRange(0,n*stride);store.needsUpdate=true;
    index.clearUpdateRanges();index.addUpdateRange(0,count);index.needsUpdate=true;
  }
  return {mesh,vertices,indices:index.array,show};
}
function rowAt(z){
  return {z,points:new Float32Array(width*stride),slot:new Int32Array(width-1),tiles:[],
    edge:new Float32Array(width),lo:0,hi:0,base:0,first:0,last:0};
}
function collect(tiles){
  const stations=new Map();
  for(const tile of tiles){
    const {geometry:g,span,first}=tile;
    const a=g.attributes,p=a.position.array;
    const index=g.index.array;
    tile.original=index.slice();
    const wide=span+1,n=p.length/(3*wide);
    const rows=[];
    for(let j=0;j<n;j++){
      const z=p[3*wide*j+2];
      let row=stations.get(z);
      if(!row){row=rowAt(z);stations.set(z,row)}
      rows.push(row);
      const v=row.points;
      for(let i=0;i<=span;i++){
        const q=j*wide+i,k=(first+i)*stride;
        for(let c=0;c<3;c++)v[k+c]=p[q*3+c];
        v[k+3]=a.uv.array[q*2];v[k+4]=a.uv.array[q*2+1];
        for(let c=0;c<4;c++)v[k+5+c]=a.profile.array[q*4+c];
        for(let c=0;c<3;c++)v[k+9+c]=a.sectionData.array[q*3+c]/255;
        if(j<n-1&&i<span)row.tiles[first+i]=tile;
      }
    }
    for(let k=0;k<index.length;k+=6){
      const v=index[k],row=rows[Math.floor(v/wide)];
      row.slot[first+v%wide]=k;
    }
  }
  // Spacing grows from 17 cm inside the inlet to 1.25 m offshore.
  // Keep each station's split count fixed as the boat turns.
  for(const row of stations.values()){
    const p=row.points;
    row.splits=min(8,max(2,Math.ceil((p[stride*73]-p[stride*72])/.168)));
  }
  return [...stations.values()].sort((a,b)=>a.z-b.z);
}
// Only index data for newly covered or uncovered coarse cells changes.
function replace(row,a,b,hidden){
  for(let i=a;i<b;i++){
    const tile=row.tiles[i],idx=tile.geometry.index.array;
    const k=row.slot[i];
    if(hidden)idx.fill(0,k,k+6);
    else for(let m=k;m<k+6;m++)idx[m]=tile.original[m];
    tile.start=min(tile.start,k);
    tile.end=max(tile.end,k+6);
  }
}
function mask(row,l,r){
  if(row.first===l&&row.last===r)return;
  const a=row.first,b=row.last;
  if(l>a)replace(row,a,min(l,b),false);
  if(b>r)replace(row,max(a,r),b,false);
  if(l<a)replace(row,l,min(a,r),true);
  if(r>b)replace(row,max(l,b),r,true);
  row.first=l;row.last=r;
}
function interpolate(out,k,p,a,b,f){
  for(let m=0;m<stride;m++)out[k+m]=p[a+m]+(p[b+m]-p[a+m])*f;
}
export function wakeDetail(group,material){
  const tiles=[];
  let rows,grid,oldX=Infinity,oldZ=Infinity;
  function add(geometry,span,first){
    tiles.push({geometry,span,first,start:Infinity,end:0});
  }
  function blend(x,z){
    if(!grid?.mesh.visible)return 0;
    const dx=x-oldX,dz=z-oldZ;
    return smooth(160,163,z)*(1-smooth(247,250,z))*
      (1-smooth(inner*inner,radius2,dx*dx+dz*dz));
  }
  function update(pose){
    const x=pose?pose.x-wakeLead*pose.z:Infinity;
    const z=pose?pose.y-wakeLead*pose.w:Infinity;
    if(x===oldX&&z===oldZ)return;
    oldX=x;oldZ=z;
    rows??=collect(tiles);
    grid??=makeGrid(material,group);
    const {vertices:v,indices:idx}=grid;
    let n=0,count=0;
    // Weights are shared by all incident faces, including across lake tiles.
    for(const row of rows){
      const p=row.points,dz=row.z-z;
      row.lo=width;row.hi=0;
      if(abs(dz)>=outer)continue;
      const fade=smooth(160,163,row.z)*(1-smooth(247,250,row.z));
      if(!fade)continue;
      const dz2=dz*dz;
      row.edge.fill(0);
      for(let i=0;i<width;i++){
        const d=p[stride*i]-x,q=d*d+dz2;
        if(q>=radius2)continue;
        const amount=fade*(1-smooth(inner*inner,radius2,q));
        if(amount<.0015)continue;
        row.lo=min(i,row.lo);row.hi=i+1;
        row.edge[i]=amount;
      }
    }
    for(let j=0;j<rows.length;j++){
      const row=rows[j],p=row.points;
      const below=rows[j-1],above=rows[j+1];
      const l=min(row.lo,below?.lo??width,above?.lo??width);
      const r=max(row.hi,below?.hi??0,above?.hi??0);
      if(!r)continue;
      const left=max(0,l-1),right=min(width-1,r);
      const splits=row.splits;
      row.base=n-left*splits;
      // As the hull leaves a station, first reunite each split edge.
      // A zero-weight edge consists only of repeated exact endpoints.
      for(let i=left;i<right;i++){
        const a=i*stride,u=row.hi?row.edge[i]/splits:0,w=row.hi?row.edge[i+1]/splits:0;
        for(let k=0;k<splits;k++){
          const t=2*k<=splits?k*u:1-(splits-k)*w;
          interpolate(v,stride*n++,p,a,a+stride,t);
        }
      }
      for(let k=0;k<stride;k++)v[n*stride+k]=p[right*stride+k];
      n++;
    }
    for(let j=0;j+1<rows.length;j++){
      const a=rows[j],b=rows[j+1];
      if(!a.hi&&!b.hi){mask(a,0,0);continue}
      const left=max(0,min(a.lo,b.lo)-1),right=min(width-1,max(a.hi,b.hi));
      mask(a,left,right);
      const splits=a.splits;
      const start=left*splits,end=right*splits,mid=n-start;
      // A change of lateral density has one transition band.
      // Stitch ordered samples, taking the lower edge first on ties.
      if(splits!==b.splits){
        const other=b.splits;
        for(let i=left;i<right;i++){
          const av=a.base+i*splits,bv=b.base+i*other;
          // Take the lower central gap first when both edges collapse.
          const ma=splits>>1,mb=other>>1;
          let m=0,k=0;
          while(m<splits||k<other){
            idx[count++]=av+m;idx[count++]=bv+k;
            const lower=k===mb&&m<=ma?true:m===ma&&k<mb?false:(m+1)*other<=(k+1)*splits;
            idx[count++]=lower?av+(++m):bv+(++k);
          }
        }
        continue;
      }
      // Each mid-row vertex slides on the line joining corresponding
      // samples. Each subcell therefore stays inside its own trapezoid.
      // When two subcolumns collapse to the same endpoints they
      // must interpolate to the *same* midpoint too. Follow the
      // actual row weights including the inlet and far-end tapers.
      for(let col=left;col<right;col++){
        const w=a.hi&&b.hi?.5*min(a.edge[col],b.edge[col]):0;
        const r=a.hi&&b.hi&&col+1<right?.5*min(a.edge[col+1],b.edge[col+1]):0;
        const leftRate=w<.002?0:w,rightRate=r<.002?0:r;
        for(let i=col*splits;i<(col+1)*splits;i++){
          const t=2*(i-col*splits)<=splits?leftRate:rightRate;
          interpolate(v,stride*n++,v,(a.base+i)*stride,(b.base+i)*stride,i===start?0:t);
        }
      }
      interpolate(v,stride*n++,v,(a.base+end)*stride,(b.base+end)*stride,0);
      // profile.w changes from river grade to bank tangent at the lake.
      // Interpolating across this row tilts an otherwise flat strip of
      // water by the slope of the shore. Keep collapsed endpoints exact.
      if(a.z<=166&&b.z>166){
        for(let i=start;i<=end;i++){
          const k=(mid+i)*stride,z=v[k+2];
          if(z===a.z)continue;
          v[k+8]=z<=166?(level(z-.08)-level(z+.08))/.16:v[(b.base+i)*stride+8];
        }
      }
      // Draw both halves of a column together. The next column can
      // reuse all three vertices along their common edge.
      for(let i=start;i<end;i++){
        const lo=a.base+i,m=mid+i,hi=b.base+i;
        idx[count++]=lo;idx[count++]=m;idx[count++]=lo+1;
        idx[count++]=m;idx[count++]=m+1;idx[count++]=lo+1;
        idx[count++]=m;idx[count++]=hi;idx[count++]=m+1;
        idx[count++]=hi;idx[count++]=hi+1;idx[count++]=m+1;
      }
    }
    for(const tile of tiles)if(tile.end>tile.start){
      const src=tile.geometry.index;
      // During a camera cut several updates can precede the next
      // submission. Coalesce pending uploads for a hidden tile.
      if(src.updateRanges.length){
        const pending=src.updateRanges[0];
        tile.start=min(tile.start,pending.start);
        tile.end=max(tile.end,pending.start+pending.count);
        src.clearUpdateRanges();
      }
      src.addUpdateRange(tile.start,tile.end-tile.start);
      src.needsUpdate=true;tile.start=Infinity;tile.end=0;
    }
    grid.show(n,count);
  }
  function setMaterial(next){
    material=next;
    if(grid)grid.mesh.material=next;
  }
  return {add,update,blend,setMaterial,get mesh(){return grid?.mesh}};
}
