import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createHydro} from '../src/hydro.js';
import {createLandscape} from '../src/landscape.js';
import {orderBedGrid} from '../src/bed-grid.js';
import {views} from '../src/views.js';

test('Grid strips keep each pair of triangles intact, including short edge blocks',()=>{
  assert.throws(()=>orderBedGrid([0,1,2],1,true),RangeError);
  for(const across of [false,true])for(const [w,h] of [[1,1],[14,11],[52,69],[64,113]]){
    const index=Uint32Array.from({length:w*h*6},(_,i)=>i+70000);
    const offsets=orderBedGrid(index,w,across);
    assert.equal(offsets[0],0);assert.equal(offsets.at(-1),index.length);
    for(let j=1;j<offsets.length;j++){
      const n=offsets[j]-offsets[j-1];
      assert.ok(n>0&&n<=6*5*6&&n%6===0);
    }
    const seen=new Uint8Array(w*h);
    for(let i=0;i<index.length;i+=6){
      const cell=(index[i]-70000)/6;
      assert.equal(seen[cell]++,0);
      for(let k=1;k<6;k++)assert.equal(index[i+k],index[i]+k);
    }
  }
});

function range(mesh,camera,off=false){
  const g=mesh.geometry;
  mesh.onBeforeRender(null,{overrideMaterial:off},camera,g);
  const {start,count}=g.drawRange;
  mesh.onAfterRender(null,null,camera,g);
  assert.equal(g.drawRange.start,0);
  assert.equal(g.drawRange.count,Infinity);
  return [start,start+count];
}

for(const low of [false,true])test('The falls block hidden terrain after maximum bed movement on '+(low?'Economy':'High'),t=>{
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.Texture());
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(57,16/9,.12,1400);
  const land=createLandscape({scene,camera,sim:createHydro(),params:{},low});
  scene.updateMatrixWorld();
  const guards=land.group.children.filter(m=>m.geometry?.userData.sillGuard);
  const upper=land.group.children.filter(m=>m.geometry?.userData.sill);
  assert.equal(guards.length,3);
  assert.ok(upper.length>0);
  const {front,back}=upper[0].geometry.userData.sill;
  // Cast against the actual triangular mesh. Deliberately steepen the
  // valley floor at the near row and scour the top of the ridge.
  const position=land.bedGeo.attributes.position.clone(),index=[];
  for(let i=0;i<position.count;i++){
    const dz=(position.getZ(i)-back)/(front-back);
    position.setY(i,position.getY(i)+(dz>.5?.7:-.7));
  }
  for(let i=0;i<land.bedGeo.index.count;i+=3){
    const a=land.bedGeo.index.getX(i),b=land.bedGeo.index.getX(i+1),c=land.bedGeo.index.getX(i+2);
    if(position.getZ(a)>=back&&position.getZ(c)<=front)index.push(a,b,c);
  }
  const wall=new T.Mesh(new T.BufferGeometry().setAttribute('position',position).setIndex(index));
  const ray=new T.Raycaster(),point=new T.Vector3(),clip=new T.Vector3();
  for(const spot of [0,1]){
    const {eye,target}=views[spot];
    camera.position.fromArray(eye);camera.lookAt(...target);camera.updateMatrixWorld();
    let tested=0;
    for(const m of upper){
      const [a,b]=range(m,camera,true),[u,v]=range(m,camera);
      guards[0].visible=false;
      assert.deepEqual(range(m,camera),[a,b]);
      guards[0].visible=true;
      for(let k=a;k<b;k+=573){
        if(k>=u&&k<v)continue;
        const i=m.geometry.index.getX(k);
        point.fromBufferAttribute(land.bedGeo.attributes.position,i);
        point.y+=tested%2?.7:-.7;
        clip.copy(point).project(camera);
        if(Math.max(Math.abs(clip.x),Math.abs(clip.y),Math.abs(clip.z))>=1)continue;
        ray.setFromCamera(clip,camera);
        const hit=ray.intersectObject(wall)[0];
        assert.ok(hit);
        const z=hit.point.project(camera).z;
        assert.ok(z> -1&&z<clip.z-1e-6);
        tested++;
      }
    }
    assert.ok(tested>8);
  }
  // A near plane beyond the crest cuts the occluder away.
  camera.near=camera.position.z-back+16;
  camera.updateProjectionMatrix();
  for(const m of upper)assert.deepEqual(range(m,camera),range(m,camera,true));
});
