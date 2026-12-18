import {Matrix4,FrontSide} from 'three';

const identity=new Matrix4();

export function prepareBedTile(geometry,box,columns,sill){
  const data=geometry.userData;
  // Long reaches run along z, wide terraces and the lake across x.
  const across=box.max.x-box.min.x>1.5*(box.max.z-box.min.z);
  data.bedSpans=orderBedGrid(geometry.index.array,columns,across);
  if(!sill)return;
  if(box.min.z<=sill.back&&box.max.z>=sill.front)data.sillGuard=true;
  if(box.max.z>=sill.back-5)return;
  data.sill=sill;
  data.footprint=new Float64Array([
    box.min.x-.01,box.min.y-.71,box.min.z-.01,box.max.x+.01,box.max.y+.71,box.max.z+.01]);
}

// The bed is a continuous grid, but a camera usually sees a strip of
// each tile. Traverse short strips across the longer world-space axis
// and split each strip into small boxes. Only the ends are culled, so
// the draw stays contiguous and the shadow still gets the full tile.
export function orderBedGrid(index,columns,across){
  const rows=index.length/(6*columns);
  if(!Number.isInteger(columns)||columns<1||!Number.isInteger(rows)||rows<1)
    throw new RangeError('Invalid bed grid');
  const bands=across?columns:rows,runs=across?rows:columns;
  const stepBand=across?1:columns,stepRun=across?columns:1;
  const strip=6,block=5;
  const offsets=new Uint32Array(1+Math.ceil(bands/strip)*Math.ceil(runs/block));
  const original=index.slice();
  let offset=0,k=0;
  // Two adjacent columns of seven vertices fit a 16-entry cache.
  for(let b=0;b<bands;b+=strip){
    const last=Math.min(bands,b+strip);
    for(let r=0;r<runs;r++){
      if(r%block===0)offsets[k++]=offset;
      for(let y=b;y<last;y++){
        const cell=6*(y*stepBand+r*stepRun);
        for(let t=0;t<6;t++)index[offset++]=original[cell+t];
      }
    }
  }
  offsets[k]=offset;
  return offsets;
}

// Two rows of the continuous, opaque bed at the falls. A ray that
// crosses above the first row and below the second must hit terrain
// between them. Include 70 cm of possible bed motion and 30 cm of
// extra clearance on both sides, even on dry rock.
export function measureSill(position,cols,lip,toe){
  const p=position;
  if(!Number.isInteger(cols)||cols<2||!p.count||p.count%cols)return null;
  const row=z=>{
    let k=0;
    while(k+cols<p.count && p.getZ(k)<z)k+=cols;
    return k;
  };
  const a=row(toe),b=row(lip-1.5);
  const front=p.getZ(a),back=p.getZ(b);
  if(!(front>back))return null;
  const ramp=new Float32Array(32).fill(-Infinity);
  let radius=Infinity,low=Infinity;
  for(let k=b;k<=a;k+=cols){
    if(k>b&&p.getZ(k)<=p.getZ(k-cols))return null;
    radius=Math.min(radius,-p.getX(k),p.getX(k+cols-1));
    for(let i=k+1;i<k+cols;i++){
      if(p.getX(i)<=p.getX(i-1)||p.getZ(i)!==p.getZ(k))return null;
    }
  }
  for(let i=b;i<b+cols;i++)low=Math.min(low,p.getY(i)-1);
  // An envelope at increasing radii about x=0. Include both ends of
  // every edge touching a bin, including the partially covered edges.
  for(let i=a+1;i<a+cols;i++){
    const start=Math.floor(Math.max(0,p.getX(i-1),-p.getX(i)));
    const high=Math.max(p.getY(i-1),p.getY(i))+1;
    for(let j=start;j<ramp.length;j++)ramp[j]=Math.max(ramp[j],high);
  }
  return {front,back,radius:radius-1,ramp,low};
}

// The bed and the camera share world coordinates. Disable the
// shortcut if any of the three strips spanning the falls is missing
// or if clipping, the material or a transform changes that assumption.
export function sillEye(mesh,guards,camera,renderer,scene){
  const material=mesh.material,e=camera.projectionMatrix.elements;
  if(guards.length!==3||!camera.isPerspectiveCamera||camera.reversedDepth||
     e[14]>=-.15||e[15]!==0||scene?.overrideMaterial||renderer?.clippingPlanes?.length||
     !mesh.matrixWorld.equals(identity)||material.wireframe||material.transparent||
     !material.depthWrite||material.side!==FrontSide||material.clippingPlanes?.length)return null;
  for(const guard of guards){
    const g=guard.geometry;
    if(!guard.visible||guard.parent!==mesh.parent||!guard.layers.test(camera.layers)||
       guard.material!==material||!guard.matrixWorld.equals(identity)||
       g.drawRange.start||g.drawRange.count<g.index.count)return null;
  }
  return camera.matrixWorld.elements;
}

// Perspective rays project to one screen position. A nearer point
// on the same ray has smaller depth when the clip translation is
// negative. Both the ordinary and oblique camera obey this rule.
export function behindSill(sill,eye,near,box,p){
  const x=eye[12],y=eye[13],z=eye[14];
  const x0=box[p],y0=box[p+1],z0=box[p+2];
  const x1=box[p+3],y1=box[p+4],z1=box[p+5];
  if(y0<=y||z<=sill.front+4||z>380||z1>sill.back-5)return false;
  // The most distant crossing of the back row and the entire footprint
  // on the front row must both stay on the correct side of the bed.
  const end=1/(z-z1);
  if(y+(y1-y)*(z-sill.back)*end>=sill.low)return false;
  const lo=(z-sill.front)/(z-z0),hi=(z-sill.front)*end;
  const l=x+(x0-x)*(x0<x?hi:lo),r=x+(x1-x)*(x1>x?hi:lo);
  const radius=Math.floor(Math.max(-l,r));
  const bottom=y+(y0-y)*lo;
  if(radius>=sill.ramp.length||bottom<=sill.ramp[radius]||
    Math.max(Math.abs(x),-x0,x1)>sill.radius)return false;
  // The projection is perspective. Along a visible ray the side planes
  // and far plane cannot cut a closer point, but the mirror's oblique
  // near plane can. Test the entire front footprint against that plane.
  const n=near.normal;
  return n.x*(n.x<0?r:l)+n.y*(n.y<0?y+(y1-y)*hi:bottom)+
    n.z*sill.front+near.constant>.2;
}
