import {test} from 'node:test';
import assert from 'node:assert/strict';
import {queuePrograms,surfaceUpgrade} from '../src/graphics.js';
import {prepareSurface} from '../src/water.js';

function rig(){
  const home={},refraction={},camera={},scene={};
  let target=home;
  const gl={
    lost:false,LINK_STATUS:0x8b82,
    isContextLost(){return this.lost},
    getProgramParameter(handle,property){
      assert.equal(property,this.LINK_STATUS);
      assert.equal(handle.ready,true,'link status would block an unfinished shader');
      handle.checks++;
      return handle.linked;
    }
  };
  const renderer={
    properties:new Map(),submissions:0,
    getContext:()=>gl,getRenderTarget:()=>target,setRenderTarget(t){target=t},
    compile(mesh,eye,world){
      assert.equal(target,refraction);
      assert.equal(eye,camera);
      assert.equal(world,scene);
      this.submissions++;
      return new Set([mesh.material]);
    }
  };
  function mesh(){
    const material={};
    const handle={ready:false,linked:true,checks:0};
    const p={program:handle,isReady:()=>handle.ready};
    renderer.properties.set(material,{currentProgram:p});
    return {material,handle,p};
  }
  const changes=[];
  const water={detailMesh:mesh(),useDetail(value){changes.push(value)}};
  const ctx={renderer,refraction,scene,camera,water,invalidate(shadows){assert.equal(shadows,true);changes.push('refresh')}};
  return {gl,renderer,ctx,home,mesh,changes,detail:water.detailMesh.handle};
}

test('Overlapping shader batches restore the target immediately and check each link once',()=>{
  const {ctx,renderer,home,mesh}=rig(),a=mesh(),b=mesh();
  const poll=queuePrograms(ctx,[a,b,a]);
  assert.equal(renderer.getRenderTarget(),home);
  assert.equal(poll(),'pending');
  b.handle.ready=true;
  assert.equal(poll(),'pending');
  a.handle.ready=true;
  assert.equal(poll(),'ready');
  assert.equal(a.handle.checks,1);
  assert.equal(b.handle.checks,1);
});

test('A lost context or a replaced Three cache never polls the old program',()=>{
  const {ctx,gl,renderer,mesh}=rig(),a=mesh();
  const poll=queuePrograms(ctx,[a]);
  a.p.isReady=()=>assert.fail('polled a discarded program');
  gl.lost=true;
  assert.equal(poll(),'lost');
  gl.lost=false;
  renderer.properties=new Map();
  assert.equal(poll(),'lost');
});

test('An invalid or rejected startup program cannot be marked ready',()=>{
  const {ctx,mesh}=rig(),a=mesh();
  a.handle.ready=true;
  a.handle.linked=false;
  assert.equal(queuePrograms(ctx,[a])(),'failed');
  a.p.program=undefined;
  assert.equal(queuePrograms(ctx,[a])(),'failed');
});

test('The full surface takes over once, and restarts from the working 3D pass on reset',()=>{
  const {ctx,renderer,gl,changes,detail}=rig();
  const upgrade=surfaceUpgrade(ctx);
  assert.equal(upgrade.update(),false);
  assert.deepEqual(changes,[]);
  detail.ready=true;
  assert.equal(upgrade.update(),true);
  assert.equal(upgrade.update(),false);
  assert.deepEqual(changes,[true,'refresh']);
  gl.lost=true;
  upgrade.reset();
  assert.equal(upgrade.update(),false);
  assert.equal(renderer.submissions,1);
  gl.lost=false;
  assert.equal(upgrade.update(),true);
  assert.deepEqual(changes,[true,'refresh',false,true,'refresh']);
  assert.equal(renderer.submissions,2);
});

test('A failed optional pass keeps live 3D and does not try again on every frame',()=>{
  for(const throws of [false,true]){
    const {ctx,renderer,home,changes,detail}=rig();
    const upgrade=surfaceUpgrade(ctx);
    detail.ready=true;
    detail.linked=false;
    if(throws)renderer.compile=function(){this.submissions++;throw Error('driver rejected this pass')};
    assert.equal(upgrade.update(),false);
    assert.equal(upgrade.update(),false);
    assert.deepEqual(changes,[]);
    assert.equal(renderer.getRenderTarget(),home);
    assert.equal(renderer.submissions,1);
  }
});

test('Water vertex shadows avoid the ANGLE D3D11 vs_5_0 comparison-LOD failure',()=>{
  for(const low of [false,true]){
    const {starter,detail}=prepareSurface({renderer:{},low,sim:{},sunDepth:{value:null},progressive:true});
    for(const {vertexShader} of [starter,detail]){
      assert.match(vertexShader,/texture\s*\(\s*sunlightDepth\s*,/);
      assert.doesNotMatch(vertexShader,/textureLod\s*\(\s*sunlightDepth\s*,/);
    }
  }
});

test('Progressive water shares live uniforms and keeps the reservoir in both programs',()=>{
  const ctx={renderer:{},sim:{reservoir:{}},low:true,progressive:true};
  const {starter,detail,uniforms}=prepareSurface(ctx);
  assert.notEqual(starter,detail);
  assert.equal(starter.defines.STARTER_WATER,1);
  assert.equal(detail.defines.STARTER_WATER,undefined);
  uniforms.lakeDrop={value:10};
  for(const material of [starter,detail]){
    assert.equal(material.uniforms.lakeDrop,uniforms.lakeDrop);
    assert.equal(material.defines.RESERVOIR,1);
    assert.equal(material.defines.SIMPLE_SHADOW,1);
  }
  const single=prepareSurface({...ctx,progressive:false});
  assert.equal(single.starter,single.detail);
});
