import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';
import {level,smooth} from '../src/world.js';

function rig(){
  const state={height:()=>0,drive:0};
  const sim={sample:(x,z,s)=>Object.assign(s,{vx:0,vz:0,wave:0,turbulence:0}),disturb(){}};
  const water={surfaceAt:(x,z,s,lead=0)=>state.height(x,z,lead)};
  state.game=createGame({sim,water,scene:new T.Scene(),camera:new T.PerspectiveCamera()},
    {axis:()=>0,accelerate:()=>state.drive});
  return state;
}

test('A passing lake crest leaves momentum in heave, pitch and roll, cleared at restart',()=>{
  const trial=rig(),flat=rig();
  const g=trial.game,b=g.boat;
  for(const start of ['startLaunch','startLake']){
    trial.height=()=>0;
    g[start]();flat.game[start]();
    const a=g.boat,other=flat.game.boat;
    const {x,z}=a.position;
    const step=()=>{
      g.update(1/60);flat.game.update(1/60);
      return [a.position.y-other.position.y,other.rotation.x-a.rotation.x,a.rotation.z-other.rotation.z];
    };
    // A short, inclined patch under the bow, followed by level water.
    trial.height=(X,Z)=>.035*(1+X-x+Z-z);
    const first=step();
    trial.height=()=>0;
    const next=step();
    for(let i=0;i<3;i++)assert(first[i]>0&&next[i]>first[i]);
    const pose=a.quaternion.clone(),p=a.position.clone();
    g.update(0);
    assert(a.quaternion.equals(pose)&&a.position.equals(p));
    g[start]();flat.game[start]();
    assert.deepEqual(step(),[0,0,0]);
    if(!g.launch)assert.equal(g.boat,b);
  }
});

test('Both lake hulls ride long swells while attenuating fast chop across display rates',()=>{
  const state=rig(),g=state.game;
  for(const start of ['startLaunch','startLake'])for(const hz of [15,60,120]){
    function response(frequency){
      const amplitude=.04;
      state.height=(x,z,lead)=>amplitude*Math.sin(2*Math.PI*frequency*(g.elapsed+lead));
      g[start]();
      const p=g.boat.position;
      let sum=0;
      for(let i=0;i<4*hz;i++){
        g.update(1/hz);
        const h=p.y-level(p.z)-g.planingLift+(g.launch?0:.016);
        if(i>=2*hz)sum+=h*h;
      }
      return Math.sqrt(sum/hz)/amplitude;
    }
    assert(Math.abs(response(.5)-1)<.03);
    assert(response(4)<.23);
  }
});

test('Runabout acceleration lifts the bow and slowing lets it fall through steady trim',()=>{
  const state=rig(),g=state.game;
  g.startLaunch();
  const change=lever=>{
    state.drive=lever;
    for(let i=0;i<36;i++)g.update(1/60);
    const steady=-.068*smooth(1,6,g.speed)+.026*smooth(3.7,10.6,g.speed);
    return g.boat.rotation.x-steady;
  };
  assert(change(1)<-.007);
  assert(change(-1)>.007);
});
