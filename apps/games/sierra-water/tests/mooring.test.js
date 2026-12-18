import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';
import {coveStart} from '../src/cove-track.js';

test('A moored launch holds its position but follows the waves and can leave again',()=>{
  const sim={sample:(x,z,s)=>Object.assign(s,{wave:0,vx:.2,vz:1.7,turbulence:0}),disturb(){}};
  let t=0;
  const water={surfaceAt:(x,z,s,lead)=>.07*Math.sin(4*(t+lead)+x*.6+z*.25)};
  const game=createGame({scene:new T.Scene(),camera:new T.PerspectiveCamera(62,16/9,.12,1400),sim,water},
    {axis:()=>.7,accelerate:()=>1});
  game.startLaunch({...coveStart,fixed:true});
  const height=game.boat.position.y;
  let heave=0;
  for(let n=0;n<480;n++){
    t+=1/60;
    game.update(1/60);
    assert.equal(game.boat.position.x,coveStart.x);
    assert.equal(game.boat.position.z,coveStart.z);
    assert.equal(game.speed,0);
    assert.equal(game.throttle,0);
    heave=Math.max(heave,Math.abs(game.boat.position.y-height));
  }
  assert.ok(heave>.03);
  game.startLaunch();
  const z=game.boat.position.z;
  for(let n=0;n<60;n++)game.update(1/60);
  assert.ok(game.boat.position.z>z+3);
  assert.ok(game.speed>0);
});
