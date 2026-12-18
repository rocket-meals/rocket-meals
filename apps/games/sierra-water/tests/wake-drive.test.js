import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';
import {createHydro} from '../src/hydro.js';
import {makeWake} from '../src/wake.js';

function rig(sim,water){
  return createGame({scene:new T.Scene(),camera:new T.PerspectiveCamera(64,16/9,.12,1400),sim,water},
    {axis:()=>0,accelerate:()=>0});
}

test('A turning launch throws the outer fan across the slipstream, independently of heel',()=>{
  function run(rate,hz,skid=.144,speed=6){
    const samples=[];
    const renderer={
      extensions:{has:()=>true},getRenderTarget:()=>null,setRenderTarget(){},
      render(mesh){
        const {fans,drive}=mesh.material.uniforms;
        samples.push([fans.value.x,fans.value.y,drive.value.z]);
      }
    };
    const sim={sample(x,z,out){out.vx=rate?0:1.2;out.vz=0;}};
    const wake=makeWake(renderer,false,sim);
    const boat={position:{x:0,z:0},rotation:{y:0,z:0}};
    const game={active:true,launch:true,speed,throttle:.52,elapsed:0,boat,blade:{side:0,wet:0,x:0,z:0}};
    wake.update(0,game);
    assert.equal(samples.length,speed===6?36:0);
    assert.ok(samples.every(([left,right])=>left===1&&right===1));
    samples.length=0;
    for(let i=1;i<=hz;i++){
      game.elapsed=i/hz;
      const yaw=boat.rotation.y=rate*game.elapsed;
      boat.rotation.z=-.024*speed*rate;
      const course=yaw-rate*(skid+.5/hz);
      boat.position.x+=speed*Math.sin(course)/hz;
      boat.position.z+=speed*Math.cos(course)/hz;
      wake.update(1/hz,game);
    }
    assert.equal(samples.length,60);
    return [0,1,2].map(i=>samples.slice(12).reduce((sum,a)=>sum+a[i],0)/48);
  }
  const straight=run(0,60);
  assert.deepEqual(straight,[1,1,0],'straight cruise in a cross current');
  const [left,right,heel]=run(.6,60);
  assert.ok(heel>0&&left>1.5&&right>.55&&right<.7);
  assert.ok(run(.6,60,0)[0]<left,'outward skid increases throw at constant turn rate');
  assert.ok(run(.6,60,.144,.5)[0]<1,'no planing spray when turning at idle');
  for(const hz of [15,60,85,120]){
    const [a,b,h]=run(-.6,hz);
    assert.ok(Math.abs(a-right)<.01&&Math.abs(b-left)<.01&&Math.abs(h+heel)<1e-9);
  }
});

test('The long-wave source follows the stern across hydraulic ticks on a slow display',()=>{
  const points=[];
  const sim={sample:(x,z,out)=>Object.assign(out,{vx:0,vz:0,turbulence:0,wave:0}),
    disturb(x,z,power){points.push({x,z,power});}};
  const water={wakeRegion:{value:new T.Vector4(0,0,1/38.4,.1)}};
  const game=rig(sim,water);
  for(const start of ['startLaunch','startLake']){
    let reference;
    for(const hz of [15,30,60,85,120]){
      points.length=0;
      game[start]();
      for(let i=0;i<hz;i++)game.update(1/hz);
      game.update(0);
      assert.equal(points.length,32);
      for(let i=1;i<points.length;i++){
        const d=points[i].z-points[i-1].z;
        assert.ok(d>.09&&d<.20,'distinct, evenly spaced positions for every substep');
      }
      const total=points.reduce((sum,p)=>sum+p.power,0);
      reference??=total;
      assert.ok(Math.abs(total/reference-1)<.01);
    }
    water.wakeRegion.value.z=0;
    points.length=0;
    game[start]();
    for(let i=0;i<60;i++)game.update(1/60);
    assert.equal(points.length,5);
    assert.ok(Math.abs(reference/points.reduce((sum,p)=>sum+p.power,0)-.14)<.004);
    water.wakeRegion.value.z=1/38.4;
  }
  points.length=0;
  game.start();
  for(let i=0;i<60;i++)game.update(1/60);
  assert.equal(points.length,5,'the slalom still uses the full hydraulic drive');
});

test('Both wake resolutions limit instantaneous stern jumps while unsupported devices retain the original drive',()=>{
  const sim=createHydro(),disturb=sim.disturb;
  let peak=0;
  sim.disturb=(x,z,p,r)=>{
    const before=sim.sample(x,z).wave;
    const result=disturb(x,z,p,r);
    peak=Math.max(peak,Math.abs(sim.sample(x,z).wave-before));
    return result;
  };
  for(const {supported,low} of [{supported:true,low:false},{supported:true,low:true},{supported:false,low:true}]){
    const renderer={extensions:{has:()=>supported},getRenderTarget:()=>null,setRenderTarget(){},render(){}};
    const wake=makeWake(renderer,low,sim);
    const game=rig(sim,{wakeRegion:wake.region});
    for(const start of ['startLaunch','startLake']){
      sim.reset();peak=0;
      game[start]();
      for(let i=0;i<60;i++){
        sim.update(1/60,{erosion:false});
        game.update(1/60);
        wake.update(1/60,game);
      }
      if(supported)assert.ok(peak>.0005&&peak<.004,'millimetre-scale long waves');
      else assert.ok(peak>.04,'coarse wake remains visible without the float target');
    }
  }
});
