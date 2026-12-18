import {Box3,Matrix4,Ray,Vector3} from 'three';

// Short runs of indices stay close together in each terrain tile and
// boulder batch. Cache only their static bounds, never a sediment height.
const stride=96*3, cache=new WeakMap();
function bounds(geometry){
  const {index,attributes:{position,grain}}=geometry;
  const previous=cache.get(geometry),mobile=geometry.userData.mobileBed;
  if(previous?.position===position&&previous.index===index&&
     (mobile||previous.pv===position.version)&&previous.iv===index?.version)return previous.boxes;
  const length=index?.count??position.count,boxes=[];
  // Static landscape buffers have tightly packed XYZ positions and
  // unsigned indices. Read those arrays directly on the first click.
  const xyz=position.array,indices=index?.array;
  for(let start=0;start<length;start+=stride){
    const end=Math.min(length,start+stride);
    let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity,moves=!!grain;
    for(let i=start;i<end;i++){
      const vertex=indices?indices[i]:i,k=3*vertex;
      if(mobile&&vertex>=mobile.first&&vertex<mobile.end)moves=true;
      const x=xyz[k],y=xyz[k+1],z=xyz[k+2];
      if(x<x0)x0=x;if(x>x1)x1=x;
      if(y<y0)y0=y;if(y>y1)y1=y;
      if(z<z0)z0=z;if(z>z1)z1=z;
    }
    const box=new Box3(new Vector3(x0,y0,z0),new Vector3(x1,y1,z1));
    // Mobile vertices never change x or z. An open vertical interval also
    // works immediately after a reset or between two GPU uploads.
    if(moves){box.min.y=-Infinity;box.max.y=Infinity;}
    boxes.push(box);
  }
  cache.set(geometry,{position,index,pv:position.version,iv:index?.version,boxes});
  return boxes;
}

function nearest(ctx,raycaster,limit=Infinity){
  const {group,bedGeo}=ctx.landscape;
  if(group?.visible===false)return null;
  const {ray,near=0,far=Infinity}=raycaster;
  const local=new Ray(),inverse=new Matrix4();
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),p=new Vector3();
  let best=Math.min(far,limit),hit=null,hasTiles=false;

  function scan(g,world,bed){
    local.copy(ray);
    if(world)local.applyMatrix4(inverse.copy(world).invert());
    const {index,attributes:{position,grain},drawRange}=g;
    function reaches(bound){
      if(bound.containsPoint(local.origin))return true;
      const hit=bound.isSphere?local.intersectSphere(bound,p):local.intersectBox(bound,p);
      if(!hit)return false;
      if(world)p.applyMatrix4(world);
      return ray.origin.distanceToSquared(p)<=best*best;
    }
    // drawTiles pads the rendered tiles for all possible bed motion.
    // The unsplit source geometry has no such padding.
    if(g!==bedGeo&&!g.userData.mobileBed&&g.boundingBox&&!reaches(g.boundingBox))return;
    if(!bed&&g.boundingSphere&&!reaches(g.boundingSphere))return;

    function read(v,i){
      const k=index?index.getX(i):i;
      v.fromBufferAttribute(position,k);
      if(grain)v.y+=grain.getW(k);
    }
    const end=Math.min(index?.count??position.count,drawRange.start+drawRange.count);
    const boxes=bounds(g);
    for(let start=0;start<end;start+=stride){
      if(!reaches(boxes[start/stride]))continue;
      const stop=Math.min(start+stride,end);
      for(let i=Math.max(start,drawRange.start);i+2<stop;i+=3){
        read(a,i);read(b,i+1);read(c,i+2);
        if(!local.intersectTriangle(a,b,c,false,p))continue;
        if(world)p.applyMatrix4(world);
        const d=ray.origin.distanceTo(p);
        if(d<near||d>best||(d===best&&hit&&bed))continue;
        best=d;
        hit={bed,distance:d,point:p.clone()};
      }
    }
  }

  // Landscape owns the direct static meshes. The animated habitat is
  // nested in a separate group and must never become a picking surface.
  for(const mesh of group?.children??[]){
    if(!mesh.isMesh||mesh.isInstancedMesh)continue;
    const bed=mesh.geometry.attributes.position===bedGeo?.attributes.position;
    hasTiles||=bed;
    if(!mesh.visible||mesh.material?.visible===false||!mesh.layers.test(raycaster.layers))continue;
    mesh.updateWorldMatrix(true,false);
    scan(mesh.geometry,mesh.matrixWorld,bed);
  }
  if(bedGeo&&!hasTiles)scan(bedGeo,group?.matrixWorld,true);
  return hit;
}

// A hit on exposed granite, driftwood or an islet hides the sediment.
export function pickBed(ctx,raycaster){
  const hit=nearest(ctx,raycaster);
  return hit?.bed?{distance:hit.distance,point:hit.point}:null;
}

export function occludesWater(ctx,raycaster,distance){
  const hit=nearest(ctx,raycaster,distance);
  return !!hit&&hit.distance<distance;
}
