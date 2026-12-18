import test from 'node:test';
import assert from 'node:assert/strict';
import {PlaneGeometry} from 'three';
import {
  EYE_X,EYE_Z,DRAW,SPIN,vortexStrength,vortexClock,vortexState,
  vortexDraw,sinkHeight,potential,parcelRadius,velocityAt
} from '../src/vortex-flow.js';
import {createReservoir,FULL,drawSpan,cycleLength} from '../src/reservoir.js';
import {refineOutlet,outletTiles} from '../src/vortex-mesh.js';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} ≠ ${b}`);
const dt=1e-5;

test('Advection clock follows the smooth gate and holds through refill',()=>{
  const dry=drawSpan[1];
  assert.equal(vortexClock(0),0);
  assert.equal(vortexStrength(0),0);
  assert.equal(vortexStrength(dry),0);
  assert.equal(vortexStrength(dry/2),1);
  for(let frame=0;frame<=cycleLength*30;frame++){
    const t=frame/30,f=vortexStrength(t);
    assert.ok(f>=0&&f<=1);
    near((vortexClock(t+dt)-vortexClock(t-dt))/(2*dt),f);
    if(t>=dry)near(vortexClock(t),vortexClock(dry));
  }
});

test('Closed-form parcel tracks have the local inward and turning velocities',()=>{
  for(const t of [.5,5,11]){
    const s=vortexState(t,4);
    for(const r of [.5,1.2,3,6,10])for(const angle of [0,1.6,3.7]){
      near(parcelRadius(potential(r)),r);
      // Work in the drifting eye's frame. The track must accelerate
      // and slow with the gate, even when sampled between frame times.
      function position(time){
        const d=parcelRadius(potential(r)-DRAW*(vortexClock(time)-s.clock));
        const a=angle+SPIN/DRAW*Math.log(r/d);
        return [d*Math.cos(a),d*Math.sin(a)];
      }
      const [x,z]=position(t),before=position(t-dt),after=position(t+dt);
      const {vx,vz}=velocityAt(x+s.x,z+s.z,s);
      assert.ok(x*vx+z*vz<0&&x*vz-z*vx>0);
      near((after[0]-before[0])/(2*dt),vx);
      near((after[1]-before[1])/(2*dt),vz);
    }
  }
});

test('Pressure has a finite core and the surrounding lake stays undisturbed',()=>{
  near(vortexDraw(0),1);
  let last=1;
  for(let i=1;i<=220;i++){
    const p=vortexDraw(i/10);
    assert.ok(p>=0&&p<=last);
    last=p;
  }
  near(last,0);
  for(const [t,drop] of [[0,0],[1,0],[5,4],[9,11],[11,15],[17,14],[23,0]]){
    const s=vortexState(t,drop);
    assert.ok(s.radius>0&&s.depth>=0&&s.depth+drop<20);
    near(sinkHeight(s.x,s.z,s),-s.depth);
    const core=velocityAt(s.x,s.z,s);
    near(core.vx,0);near(core.vz,0);
    for(let i=0;i<16;i++)for(const r of [.01,.5,1,2,4,9,16,21]){
      const x=s.x+r*Math.cos(i),z=s.z+r*Math.sin(i);
      const h=sinkHeight(x,z,s),{vx,vz}=velocityAt(x,z,s);
      assert.ok(h>=-s.depth-.2&&h<=.2);
      if(r>20||!s.strength){near(h,0);near(vx,0);near(vz,0)}
    }
  }
  assert.ok(vortexState(5,12).depth<vortexState(5,0).depth);
});

test('Seeking backward reconstructs the same vortex and level after refill',()=>{
  const basin=createReservoir();
  basin.attach(new PlaneGeometry(40,40).rotateX(-Math.PI/2).translate(EYE_X,FULL-20,EYE_Z));
  function snapshot(time){
    const drop=basin.set(time);
    return {drop,...basin.swirl};
  }
  const sample=snapshot(6.5);
  assert.ok(sample.depth>0&&sample.drop>0);
  assert.deepEqual(sample,{drop:sample.drop,...vortexState(6.5,sample.drop)});
  for(const t of [11,drawSpan[1],18,cycleLength]){
    const later=snapshot(t);
    if(t>=drawSpan[1])assert.equal(later.depth,0);
    assert.deepEqual(snapshot(6.5),sample);
  }
  const start=snapshot(0);
  assert.equal(start.drop,0);assert.equal(start.depth,0);assert.equal(start.clock,0);
});

const halfLake=side=>new PlaneGeometry(20,40,10,20)
  .rotateX(-Math.PI/2).translate(EYE_X+side*10,0,EYE_Z);

// Interior edges must be paired within each tile. A lone edge away
// from the rectangular boundary indicates a crack or a T-junction.
function seam(geo,side){
  const {position:p,uv}=geo.attributes,n=p.count,idx=geo.index.array,edges=new Map();
  // The reflection and water-detail passes also need interpolated UVs.
  assert.equal(uv.count,n);
  for(let i=0;i<n;i++){
    near(uv.getX(i),.5+(p.getX(i)-EYE_X-side*10)/20,1e-6);
    near(uv.getY(i),.5-(p.getZ(i)-EYE_Z)/40,1e-6);
  }
  for(let i=0;i<idx.length;i+=3)for(let j=0;j<3;j++){
    const a=idx[i+j],b=idx[i+(j+1)%3],key=Math.min(a,b)*n+Math.max(a,b);
    edges.set(key,(edges.get(key)||0)+1);
  }
  const spans=[];
  for(const [key,count] of edges){
    if(count===2)continue;
    assert.equal(count,1);
    const a=Math.floor(key/n),b=key%n;
    const x=p.getX(a)-EYE_X,u=p.getX(b)-EYE_X,z=p.getZ(a)-EYE_Z,v=p.getZ(b)-EYE_Z;
    if(x===0&&u===0)spans.push([Math.min(z,v),Math.max(z,v)]);
    else assert.ok(x===u&&x===side*20||z===v&&Math.abs(z)===20,'Open edge inside lake');
  }
  return spans.sort((a,b)=>a[0]-b[0]);
}

test('Detailed and mobile meshes stay local and meet across independent tiles',()=>{
  const left=halfLake(-1),right=halfLake(1);
  assert.equal(refineOutlet(halfLake(1).translate(60,0,0)),null);
  for(const low of [true,false]){
    const a=refineOutlet(left,low).geo,b=refineOutlet(right,low).geo;
    const extra=a.attributes.position.count+b.attributes.position.count-2*left.attributes.position.count;
    assert.ok(extra>0&&extra<(low?9000:32000),`Unexpected refinement cost: ${extra} vertices`);
    const edge=seam(a,-1);
    assert.ok(edge.length>20);
    assert.deepEqual(edge,seam(b,1));
  }
});

test('Switching reach detail preserves strip culling, cached tiles and original geometry',()=>{
  const source=halfLake(1),mesh={geometry:source,visible:false};
  const tiles=outletTiles(true);
  tiles.add(mesh);tiles.apply(true);
  assert.equal(mesh.geometry,source);
  mesh.visible=true;
  const halfway=source.index.count/2;
  source.setDrawRange(0,halfway);tiles.apply(true);
  const refined=mesh.geometry,first=refined.drawRange.count;
  assert.notEqual(refined,source);
  assert.ok(first>halfway);
  source.setDrawRange(halfway,halfway);tiles.apply(true);
  assert.equal(mesh.geometry,refined);
  assert.deepEqual(refined.drawRange,{start:first,count:refined.index.count-first});
  const coarse=halfLake(1);
  mesh.geometry=coarse;tiles.apply(true);
  assert.notEqual(mesh.geometry,refined);
  tiles.apply(false);
  assert.equal(mesh.geometry,coarse);
  mesh.geometry=source;tiles.apply(true);
  assert.equal(mesh.geometry,refined);
  tiles.apply(false);
  assert.equal(mesh.geometry,source);
  assert.deepEqual(source.drawRange,{start:halfway,count:halfway});
});
