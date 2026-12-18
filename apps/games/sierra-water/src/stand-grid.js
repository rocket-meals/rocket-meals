// Preserve the relative order of stones that could touch or tie in depth.
// Require a full metre of horizontal separation, independent of burial or
// scour. A stable sort keeps the original sequence within a bucket.
// This scan only runs at creation, on isolated 55-metre granite batches.
function rockCell(boxes,cell,j,s){
  const k=6*j,x0=boxes[k]-1,x1=boxes[k+3]+1,z0=boxes[k+2]-1,z1=boxes[k+5]+1;
  for(let i=0,p=0;i<j;i++,p+=6){
    if(cell[i]>s&&boxes[p]<=x1&&boxes[p+3]>=x0&&boxes[p+2]<=z1&&boxes[p+5]>=z0)s=cell[i];
  }
  return s;
}

// Keep the motion envelope of each existing span. Put spans on the long
// axis of the stand, weighted by the number of triangles in each crown.
// Only indices move. Root probes, colour, wind and billboard data stay put.
function order(geometry,offsets,boxes){
  const length=offsets.length-1;
  const {herbs:grass,rockBar}=geometry.userData;
  // The densely modelled stands end at z = 214. Beyond them, keep the
  // islet trees in their own suffix so the mirror can skip them together.
  if(length<16||(!rockBar&&!grass&&geometry.boundingSphere?.center.z>214))return;
  const indices=geometry.index.array;
  let x=0,z=0,xx=0,xz=0,zz=0;
  for(let j=0,k=0;j<length;j++,k+=6){
    const a=(boxes[k]+boxes[k+3])*.5,b=(boxes[k+2]+boxes[k+5])*.5;
    const w=(offsets[j+1]-offsets[j])/indices.length;
    x+=w*a;z+=w*b;
    xx+=w*a*a;xz+=w*a*b;zz+=w*b*b;
  }
  // Bias the axis toward the river. Double downstream variance in the
  // forest. For granite, stretch the z coordinate so sorting stays along
  // the riparian terraces until they open out into the broad delta.
  const stretch=rockBar?2.6:1;
  const angle=.5*Math.atan2(2*stretch*(xz-x*z),(rockBar?stretch*stretch:2)*(zz-z*z)-(xx-x*x));
  const edge=Math.abs(x)+Math.sqrt(Math.max(0,xx-x*x));
  // Start with the near end for the usual views. The falls and rapids
  // are seen looking upstream. Follow the flow below the Narrows,
  // then approach the islets from the east side of the inlet.
  const facing=rockBar&&(z<55||z>220)?-.5:.5;
  const dx=facing*Math.sin(angle),dz=facing*Math.cos(angle);
  // Most views above the playable channel look back towards the falls.
  // Start with their nearer foliage. Below it, follow the boat route.
  const direction=!rockBar&&z<0?-1:1;
  const cell=new Int32Array(length);
  let lo=Infinity,hi=-Infinity,last=-1;
  for(let j=0,k=0;j<length;j++,k+=6){
    const a=boxes[k]+boxes[k+3],b=boxes[k+2]+boxes[k+5];
    // A distant ridge can be the only visible part of a stand in the
    // oblique mirror. Move the outer slope toward one end of its strip.
    const ridge=rockBar||grass?0:Math.max(0,.5*Math.abs(a)-edge);
    // A fixed-length cut can fall inside the rings of a stem. Keep
    // adjacent spans that share vertices in their original sequence.
    let first=Infinity,end=-1;
    for(let i=offsets[j];i<offsets[j+1];i++){
      first=Math.min(first,indices[i]);
      end=Math.max(end,indices[i]);
    }
    let s=first<=last?cell[j-1]:direction*Math.floor(a*dx+b*dz+ridge);
    if(rockBar)s=rockCell(boxes,cell,j,s);
    last=Math.max(last,end);
    cell[j]=s;
    lo=Math.min(lo,s);hi=Math.max(hi,s);
  }
  // Stable one-metre buckets keep neighbouring triangles together.
  const next=new Uint32Array(hi-lo+1),sequence=new Uint32Array(length);
  for(let i=0;i<length;i++)next[cell[i]-lo]++;
  for(let i=0,p=0;i<next.length;i++){
    const n=next[i];
    next[i]=p;
    p+=n;
  }
  for(let i=0;i<length;i++)sequence[next[cell[i]-lo]++]=i;
  const src=indices.slice(),starts=offsets.slice(),bounds=boxes.slice();
  for(let j=0,q=0;j<length;j++){
    const i=sequence[j];
    offsets[j]=q;
    for(let p=starts[i];p<starts[i+1];p++)indices[q++]=src[p];
    for(let t=0;t<6;t++)boxes[6*j+t]=bounds[6*i+t];
  }
  geometry.index.needsUpdate=true;
}

// A level bounds eight consecutive children at a time. Every parent
// uses exactly its children's motion envelopes, including wet grass.
export const branches=8;
export function standGrid(geometry,offsets,boxes){
  order(geometry,offsets,boxes);
  const levels=[];
  while(boxes.length>24*6){
    const n=Math.ceil(boxes.length/(6*branches));
    const parent=new Float32Array(6*n);
    for(let j=0;j<n;j++){
      const k=j*6,a=k*branches,b=Math.min(boxes.length,a+6*branches);
      for(let t=0;t<6;t++)parent[k+t]=boxes[a+t];
      for(let i=a+6;i<b;i+=6)for(let t=0;t<3;t++){
        parent[k+t]=Math.min(parent[k+t],boxes[i+t]);
        parent[k+t+3]=Math.max(parent[k+t+3],boxes[i+t+3]);
      }
    }
    levels.push(parent);
    boxes=parent;
  }
  return levels;
}
