import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,PerspectiveCamera} from 'three';
import {createHydro} from '../src/hydro.js';
import {createStory} from '../src/story.js';
import {releaseTime} from '../src/regatta.js';

test('A starting tap survives the countdown, respects pause and clears on replay',()=>{
  const sim=createHydro({narrows:'table'}),params={flow:.5,erosion:false};
  sim.update(0,params);
  const ctx={sim,params,camera:new PerspectiveCamera(),landscape:{group:new Group()},
    effects:{group:new Group()},aquatic:{group:new Group()},nav:{go(){}},invalidate(){}};
  const story=createStory(ctx,'race');
  story.enable(true);
  const red=story.race.boats[0],start=red.vx;
  assert.equal(story.finished,false);
  assert.equal(story.nudge(-1),true);
  assert.equal(story.nudge(1),true);
  assert.equal(red.vx,start);
  story.advance(releaseTime);
  assert(Math.abs(red.vx-start-2.3)<1e-8,'only the last tap should fire');
  assert.equal(story.nudge(-1),false,'hold off repeated pushes');
  story.reset();
  assert.equal(red.vx,start,'a reset at the instant of release must clear the impulse');
  story.advance(releaseTime+.4);
  story.pause(true);
  assert.equal(story.nudge(1),false);
  story.pause(false);
  assert.equal(story.nudge(1),true);
  story.reset();
  assert.equal(red.vx,start);
  story.nudge(-1);
  story.reset();
  story.advance(releaseTime);
  assert.equal(red.vx,start);
  red.rank=1;
  assert(story.finished);
  assert.equal(story.nudge(1),false);
});
