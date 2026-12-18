import {standGrid,branches} from './stand-grid.js';
import {Box3,Frustum,Matrix4,Object3D,StaticDrawUsage,Vector3} from 'three';
import {sillEye,behindSill} from './bed-grid.js';

// At draw time each buffer retains its prepared order. Bounding short spans
// separately lets an oblique mirror or a low eye skip the hidden ends of a
// large patch without splitting the remaining triangles into more draws.
const stride=240*3;

// The terrain generator emits independent six-index cells. Traverse up
// to five rows together so the next column can reuse the same six
// vertices. Keep each 240-triangle interval intact for span culling.
// Pass just the side grid for a cliff with an irregular cap and trees.
export function orderTerrainGrid(indices,columns,cells=indices.length/6){
  if(!Number.isInteger(columns)||columns<1||!Number.isInteger(cells)||cells<0||cells*6>indices.length)
    throw new RangeError('Invalid terrain grid');
  const scratch=new Uint32Array(stride);
  for(let base=0;base<cells;base+=stride/6){
    const after=Math.min(cells,base+stride/6);
    let k=0;
    for(let row=Math.floor(base/columns);row*columns<after;row+=5){
      for(let x=0;x<columns;x++){
        for(let y=row;y<row+5;y++){
          const cell=y*columns+x;
          if(cell<base||cell>=after)continue;
          for(let j=6*cell;j<6*cell+6;j++)scratch[k++]=indices[j];
        }
      }
    }
    for(let i=0;i<k;i++)indices[6*base+i]=scratch[i];
  }
}

// New stones and plants append vertices in independent runs. Keep the
// old 240-triangle boundaries and separate nearby runs only when their
// horizontal anchors are over two metres apart. This is a batching
// heuristic. Every referenced vertex still contributes to its actual box.
function spanOffsets(index,position){
  const offsets=[];
  let last=-1,x=0,z=0;
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
    const k=Math.min(a,b,c);
    if(i%stride===0||k>last){
      const px=position.getX(k),pz=position.getZ(k);
      if(i%stride===0||(px-x)**2+(pz-z)**2>4){
        offsets.push(i);x=px;z=pz;
      }
    }
    last=Math.max(last,a,b,c);
  }
  offsets.push(index.count);
  return Uint32Array.from(offsets);
}

function spanBounds(geometry) {
  const {index,attributes:{position,normal,billboard,flutter,grain}}=geometry;
  const mobile=geometry.userData.mobileBed,bankGrass=geometry.userData.bankGrass;
  const offsets=geometry.userData.bedSpans??spanOffsets(index,position);
  const boxes=new Float32Array(6*(offsets.length-1));
  const point=new Vector3(),box=new Box3();
  for(let n=0;n<offsets.length-1;n++){
    box.makeEmpty();
    let moves=!!grain;
    for(let i=offsets[n];i<offsets[n+1];i++){
      const k=index.getX(i);
      if(mobile&&k>=mobile.first&&k<mobile.end)moves=true;
      point.fromBufferAttribute(position,k);
      if(!flutter && !billboard) {
        box.expandByPoint(point);
        continue;
      }
      // Match canopyMaterial: rotate about the trunk for any camera
      // heading, then bound the two wind harmonics at maximum gust.
      const r=billboard ? Math.abs(billboard.getX(k)) : 0;
      if(r) {
        const nx=normal.getX(k),nz=normal.getZ(k);
        const scale=r/Math.sqrt(nx*nx+nz*nz);
        point.x-=nx*scale;
        point.z-=nz*scale;
      }
      const sway=flutter ? Math.abs(flutter.getX(k)) : 0;
      // The submerged grass can lean up to 25 degrees in any
      // direction. Its 0.84 h lever drops by at most 0.078 h. Here
      // flutter is 0.095 h at the tips and zero at the roots.
      const tip=bankGrass!==undefined&&k>=bankGrass?sway:0;
      const dx=r+1.35*sway+3.8*tip,dz=r+.44*sway+3.8*tip;
      point.x-=dx;
      point.z-=dz;
      point.y-=.84*tip;
      box.expandByPoint(point);
      point.x+=2*dx;
      point.z+=2*dz;
      point.y+=.84*tip;
      box.expandByPoint(point);
    }
    // Both the bed and loose stones follow grain.w. Scour is limited to 65 cm and
    // deposition to 48 cm. The flood itself moves just the wet line.
    if(moves) {box.min.y-=.7;box.max.y+=.7;}
    box.expandByScalar(.01);
    box.min.toArray(boxes,6*n);
    box.max.toArray(boxes,6*n+3);
  }
  return {offsets,boxes};
}

// Positive corner test from Frustum.intersectsBox, using the packed
// bounds directly. No per-frame allocations or copies for the mirror.
function visible(planes,boxes,n){
  const p=6*n;
  for(let i=0;i<6;i++){
    const {normal:{x,y,z},constant}=planes[i];
    if(x*boxes[p+(x>0?3:0)]+y*boxes[p+(y>0?4:1)]+z*boxes[p+(z>0?5:2)]+constant<0)return false;
  }
  return true;
}

function interval(offsets,value){
  let lo=0,hi=offsets.length-1;
  while(lo+1<hi){
    const mid=(lo+hi)>>1;
    if(offsets[mid]<=value)lo=mid;
    else hi=mid;
  }
  return lo;
}

export function installSpanCulling(group,forest=false) {
  const clip=new Matrix4(),volume=new Frustum();
  const guards=group.children.filter(m=>m.geometry?.userData.sillGuard);
  // Only the static meshes already assembled by the terrain or forest.
  // Fish, animated actors and instanced geometry have separate bounds.
  for(const mesh of group.children) {
    const g=mesh.geometry;
    if(!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.isBatchedMesh ||
       g.isInstancedBufferGeometry || !g.index || g.morphAttributes.position ||
       (g.attributes.position.usage!==StaticDrawUsage&&!g.userData.mobileBed&&g.userData.bankGrass===undefined) ||
       g.index.usage!==StaticDrawUsage ||
       mesh.onBeforeRender!==Object3D.prototype.onBeforeRender ||
       mesh.onAfterRender!==Object3D.prototype.onAfterRender)continue;
    const {boxes,offsets}=spanBounds(g);
    const whole=(forest||g.userData.rockBar)&&!g.groups.length&&!g.drawRange.start&&g.drawRange.count>=g.index.count;
    const levels=whole?standGrid(g,offsets,boxes):null;
    const {sill,footprint}=g.userData;
    let start,count;
    mesh.onBeforeRender=function(_renderer,_scene,camera,geometry) {
      if(geometry!==g)return;
      ({start,count}=g.drawRange);
      const end=Math.min(g.index.count,start+count);
      if(start>=end || start%3)return;

      // The renderer has already applied temporal jitter or mirror clipping.
      // Work in object space so the same bounds survive parent transforms.
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(this.matrixWorld);
      volume.setFromProjectionMatrix(clip,camera.coordinateSystem,camera.reversedDepth);
      // An undercut can lower an entire fan after the forest was batched.
      if(g.userData.rootDrop)for(const plane of volume.planes)
        plane.constant+=Math.max(0,-plane.normal.y)*g.userData.rootDrop;
      const eye=sill&&sillEye(this,guards,camera,_renderer,_scene);
      const near=volume.planes[5];
      if(eye&&behindSill(sill,eye,near,footprint,0)){
        g.setDrawRange(start,0);
        return;
      }
      let first=start?interval(offsets,start):0;
      let after=end===g.index.count?offsets.length-1:interval(offsets,end-1)+1;
      // For complete patches rule out groups of spans at once.
      // Partial requests retain their exact original subrange semantics.
      if(levels&&levels.length&&!start&&end===g.index.count){
        for(let j=levels.length-1;j>=0;j--){
          const bounds=levels[j];
          after=Math.min(after,bounds.length/6);
          while(first<after&&!visible(volume.planes,bounds,first))first++;
          if(first===after){g.setDrawRange(start,0);return;}
          while(after>first+1&&!visible(volume.planes,bounds,after-1))after--;
          first*=branches;
          after*=branches;
        }
        after=Math.min(after,offsets.length-1);
      }
      while(first<after && (!visible(volume.planes,boxes,first)||
        eye&&behindSill(sill,eye,near,boxes,first*6)))first++;
      if(first===after) {
        g.setDrawRange(start,0);
        return;
      }
      while(after>first+1 && (!visible(volume.planes,boxes,after-1)||
        eye&&behindSill(sill,eye,near,boxes,(after-1)*6)))after--;
      const from=Math.max(start,offsets[first]);
      g.setDrawRange(from,Math.min(end,offsets[after])-from);
    };
    // Shadow draws bypass both callbacks. Never leave the last eye's
    // interval on a shared buffer for the shadow camera or another mesh.
    mesh.onAfterRender=function(_renderer,_scene,_camera,geometry) {
      if(geometry===g)g.setDrawRange(start,count);
    };
  }
}
