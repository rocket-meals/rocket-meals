import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';
import {createHydro} from '../src/hydro.js';
import {center,level,width,ground,rocks} from '../src/world.js';

function rig(sim,controls={},water){
  const camera=new T.PerspectiveCamera(64,16/9,.12,1400);
  const game=createGame({scene:new T.Scene(),camera,sim,water},
    {axis:()=>controls.steer??0,accelerate:()=>controls.throttle??0});
  return {camera,game};
}

test('A traveling surge lifts the slalom and leaves all ten gates steerable',()=>{
  const sim=createHydro(),controls={};
  const {camera,game}=rig(sim,controls);
  const gates=game.group.children.filter(g=>g.position.z>1);
  const surface=z=>level(z)+sim.stage(z);
  for(const flow of [.35,1,2.5]){
    sim.reset();
    sim.release();
    // Time the start for the crest to reach the boat just above gate one.
    for(let i=0;i<108;i++)sim.update(.125,{flow});
    controls.throttle=flow>2?-1:0;
    game.start();
    let peak=0;
    for(let i=0;i<1300&&!game.finished;i++){
      const p=game.boat.position,gate=gates[game.passed].position;
      const offset=(p.x-center(p.z))-(gate.x-center(gate.z));
      controls.steer=Math.abs(offset)>(flow>2?.30:.65)?Math.sign(offset):0;
      const before=p.z;
      sim.update(.05,{flow});
      game.update(.05);
      peak=Math.max(peak,sim.stage(p.z));
      assert(p.z>before);
      assert(Math.abs(p.y-surface(p.z))<.32,'hull follows stage without adding it twice');
      assert(camera.position.y>surface(camera.position.z)+.65);
      for(const g of gates)assert.equal(g.position.y,surface(g.position.z));
    }
    assert(peak>.3);
    assert(game.finished);
    assert.equal(game.hits,10,'Missed a gate with surge at '+flow*60+' m³/s');
    const time=game.elapsed;
    sim.reset();game.update(.05);
    assert.equal(game.elapsed,time);
    assert.equal(gates.at(-1).position.y,level(gates.at(-1).position.z));
  }
});

test('Blade contact uses the visible stage and adds short waves once',()=>{
  const sim={
    sample:(x,z,out)=>Object.assign(out,{vx:0,vz:0,turbulence:0,wave:.017,rise:.32}),
    stage:()=>.28,rise:()=>.32,disturb(){}
  };
  const {game}=rig(sim,{}, {surfaceAt:()=>.026});
  game.startLake();
  for(let i=0;i<100;i++){
    game.update(.025);
    const {boat:{position:p},blade}=game;
    const h=.28+.017+.026;
    assert(Math.abs(p.y-level(p.z)-h+.016)<1e-6);
    assert(Math.abs(blade.y-level(blade.z)-h)<1e-6);
  }
});

test('A submerged orbit clears the shelf and granite while the lake rises',()=>{
  const sim={
    sample:(x,z,out)=>Object.assign(out,{vx:.22,vz:.67,turbulence:.19,wave:.11*Math.sin(z*.7+x)}),
    rise:z=>.25*(1+Math.sin(.123*z)),disturb(){}
  };
  const controls={throttle:1};
  const {camera,game}=rig(sim,controls);
  const stones=rocks.filter(r=>r.z>140);
  for(const start of ['startLake','startLaunch']){
    game[start]();
    game.submersed=true;
    for(let i=0;i<3000;i++){
      controls.steer=.17*Math.sin(.04*i);
      if(i%70===25){game.orbit(670,-40);game.zoom(400)}
      game.update(.05);
      const p=camera.position;
      if(i>4)assert(p.y<level(p.z)+sim.rise(p.z));
      assert(p.y>ground(p.x,p.z)+.35);
      assert(Math.abs(p.x-center(p.z))<width(p.z));
      for(const r of stones){
        if(Math.abs(p.z-r.z)>Math.max(r.rx,r.rz)+.15)continue;
        const c=Math.cos(r.rot),s=Math.sin(r.rot),dx=p.x-r.x,dz=p.z-r.z;
        assert(Math.hypot((dx*c-dz*s)/(r.rx+.12),(dx*s+dz*c)/(r.rz+.12),(p.y-r.y)/(r.ry+.12))>1);
      }
    }
    game.submersed=false;
    // The lens now follows a continuous ascent through the interface.
    for(let i=0;i<10;i++)game.update(.05);
    const eye=camera.position;
    assert(eye.y>level(eye.z)+sim.rise(eye.z)+.55);
  }
});

test('The bow throws spray on re-entry and stops when carried with the water',()=>{
  let wave=0;
  const sim={sample:(x,z,s)=>Object.assign(s,{vx:0,vz:4,turbulence:0,wave,depth:1}),disturb(){}};
  const {game}=rig(sim);
  for(const hz of [20,60,120]){
    const dt=1/hz;
    wave=0;game.start();
    assert.equal(game.bowImpact,0);
    wave=-.2;game.update(dt);
    assert.equal(game.bowImpact,0);
    wave=.04;game.update(dt);
    assert(game.bowImpact>.9);
    for(let j=0;j<hz/2;j++)game.update(dt);
    assert(game.bowImpact<.02);
    game.startLake();
    assert.equal(game.bowImpact,0);
  }
});
