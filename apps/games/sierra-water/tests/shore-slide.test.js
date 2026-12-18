import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';

test('Bank contact cannot move a lake boat faster than its drive allows',()=>{
  // With no current, travel is bounded by the previous speed and the
  // largest acceleration for this craft. Both courses reach rock tips
  // where the old lateral clamp could move a boat metres in one tick.
  const camera=new T.PerspectiveCamera(64,16/9,.12,1400);
  const sim={sample:(x,z,s)=>Object.assign(s,{vx:0,vz:0,wave:0,turbulence:0,depth:6}),disturb(){}};
  let helm=0,drive=0;
  const game=createGame({scene:new T.Scene(),camera,sim},{axis:()=>helm,accelerate:()=>drive});
  const turns=[0,1,1,0,-1,-1,0,1,-1,1,1,0,-1,0,0,0,0];
  const prev=camera.position.clone();
  for(const launch of [true,false]){
    helm=drive=0;
    if(launch)game.startLaunch();else game.startLake();
    const dt=1/60,accel=launch?3.6:12.4;
    let total=0;
    for(let i=0;i<68*60;i++){
      const t=(i+.5)*dt;
      helm=launch?turns[Math.floor(t/2.3)%turns.length]
        :Math.round(1.3*Math.sin(.2*t+.2)*Math.sin(.7*t+2.05));
      drive=launch||Math.sin(.72*t-.65)<=.91?1:-1;
      const p=game.boat.position,{x,z}=p;
      prev.copy(camera.position);
      const limit=(game.speed+accel*dt)*dt;
      game.update(dt);
      const step=Math.hypot(p.x-x,p.z-z);
      assert.ok(step<=limit+1e-9);
      assert.ok(prev.distanceTo(camera.position)<16*dt);
      total+=step;
    }
    assert.ok(total>(launch?480:210));
  }
});
