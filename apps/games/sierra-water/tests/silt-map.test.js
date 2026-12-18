import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createHydro} from '../src/hydro.js';
import {createSilt} from '../src/silt.js';

test('Only a dive or split view refreshes the suspended-grain mip chain',()=>{
  const sim=createHydro(),camera=new T.PerspectiveCamera(54,16/9,.12,1400);
  camera.position.set(9,-4.8,162);
  camera.lookAt(11,-6.17,164);
  assert.ok(sim.stir(11,164));
  sim.update(.20,{speed:0});
  for(const low of [false,true])for(const half of [false,true]){
    let current=null;
    const draws=[];
    const renderer={
      extensions:{has:()=>half},domElement:new EventTarget(),
      getRenderTarget:()=>current,
      setRenderTarget(t){
        // First allocation and first bind after restoration need every level.
        if(t)assert.equal(t.texture.generateMipmaps,true);
        current=t;
      },
      getClearColor(){},getClearAlpha:()=>1,setClearColor(){},
      render(){draws.push(current.texture.generateMipmaps)}
    };
    const ctx={renderer,low,camera,sim,params:{view:'natural'}};
    const {uniforms,update}=createSilt(ctx,new T.Texture());
    const map=uniforms.siltMap.value;
    let disposed=0;
    map.renderTarget.addEventListener('dispose',()=>disposed++);
    for(const [submerged,waterline] of [[false,false],[false,true],[true,true],[true,false],[false,false]]){
      Object.assign(ctx,{submerged,waterline});
      update(0);update(0); // A repeat must keep the same complete map.
      assert.ok(uniforms.siltRegion.value.z>0);
      assert.equal(current,null);
      assert.equal(map.generateMipmaps,true);
      if(submerged&&!waterline)renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
    }
    assert.equal(disposed,1);
    ctx.params.view='sediment';
    update(0);
    assert.equal(uniforms.siltRegion.value.z,0);
    assert.deepEqual(draws,[false,true,true,true,false]);
  }
});

function stirred(){
  const sim=createHydro(),camera=new T.PerspectiveCamera(54,16/9,.12,1400);
  camera.position.set(3,-4.8,149);
  camera.lookAt(11,-6.17,164);
  const params={speed:0,view:'natural',erosion:true};
  assert.ok(sim.stir(11,164));
  sim.update(3/16,params);
  const grain=new T.Texture();
  let current=null;
  const draws=[];
  const renderer={
    extensions:{has:()=>true},domElement:new EventTarget(),
    getRenderTarget:()=>current,setRenderTarget(t){current=t;},
    getClearColor(){},getClearAlpha:()=>1,setClearColor(){},
    render(mesh){draws.push(mesh.geometry.attributes.site.data.array.slice(0,8));}
  };
  const cloud=createSilt({sim,camera,renderer,params,submerged:true},grain);
  cloud.update(0);
  assert.equal(cloud.count,1);
  return {sim,params,camera,renderer,grain,cloud,draws};
}

test('A stationary plume survives pause and redraws on visibility, clock or resource changes',()=>{
  const {sim,params,camera,renderer,grain,cloud,draws}=stirred();
  const region=cloud.uniforms.siltRegion.value,initial=region.clone();
  for(let i=0;i<60;i++)cloud.update(0);
  params.erosion=false;sim.update(.25,params);cloud.update(.25);
  assert.equal(draws.length,1);
  assert.deepEqual(region,initial);
  camera.lookAt(-8,0,134);cloud.update(0);
  assert.equal(cloud.count,0);assert.equal(region.z,0);
  camera.lookAt(11,-6.17,164);cloud.update(0);
  params.view='sediment';cloud.update(0);
  assert.equal(region.z,0);
  params.view='natural';cloud.update(0);
  assert.equal(draws.length,3);
  assert.deepEqual(draws[2],draws[0]);
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'));
  cloud.update(0);assert.equal(draws.length,4);
  params.erosion=true;cloud.update(1/60);assert.equal(draws.length,5);
  const render=renderer.render;
  grain.needsUpdate=true;
  renderer.render=()=>{throw Error('draw failed');};
  assert.throws(()=>cloud.update(0),/draw failed/);
  assert.equal(renderer.getRenderTarget(),null);
  renderer.render=render;cloud.update(0);assert.equal(draws.length,6);
  sim.release();cloud.update(0);assert.equal(draws.length,7);
});

test('Only committed forecasts, interpolation and checkpoint restores change the paused map',()=>{
  const {sim,params,cloud,draws}=stirred(),remote=createHydro();
  const restore=sim.checkpoint();
  let packet;
  const worker={postMessage(p,transfer){packet=structuredClone(p,{transfer});},terminate(){}};
  function deliver(){
    remote.runForecast(packet);
    worker.onmessage({data:structuredClone(packet,{transfer:[packet.buffer]})});
  }
  sim.background(worker);sim.update(0,params);
  deliver();cloud.update(0);assert.equal(draws.length,1);
  sim.update(1/8,params);cloud.update(0);
  assert.equal(sim.work.prepared,1);
  assert.equal(sim.suspension.alpha,.5);
  assert.equal(draws.length,2);
  assert.notDeepEqual(draws[1],draws[0]);
  restore();cloud.update(0);
  assert.deepEqual(draws[2],draws[0]);
  deliver();cloud.update(0); // A late reply from the discarded timeline.
  assert.equal(draws.length,3);
  sim.update(1/32,params);cloud.update(0);
  assert.equal(draws.length,4);
  assert.notDeepEqual(draws[3],draws[2]);
  sim.reset();cloud.update(0);
  assert.equal(cloud.count,0);
  assert.equal(cloud.uniforms.siltRegion.value.z,0);
});
