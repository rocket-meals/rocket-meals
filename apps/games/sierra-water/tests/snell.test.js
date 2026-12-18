import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSkyline} from '../src/snell.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1.e-6,a+' ≠ '+b);

test('Snell’s window keeps the tallest crown and wraps the downstream seam',()=>{
  const cover=createSkyline(new Float32Array([
    0,20,195,3,0,8,195,4,10,10,180,2,-10,10,180,2
  ]));
  cover.update(0,0,180);
  const data=cover.profile.value;
  assert.equal(data.byteLength,1024);
  close(data[0],.8);
  close(data[64],Math.SQRT1_2);
  close(data[192],Math.SQRT1_2);
  close(data[128],0);
  assert.ok(data[2]>0&&data[2]<data[0]);
  close(data[2],data[254]);
  assert.ok(data.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
});

test('The upstream rock roof follows submersion and stays out of the lake',()=>{
  let taps=0;
  const cover=createSkyline([], (x,z)=>{
    taps++;
    return z< -34&&Math.abs(x)<2?10:0;
  });
  cover.update(0,.14,-25);
  const data=cover.profile.value;
  const old=data[129],count=taps;
  assert.ok(old>.69&&old<.75);
  assert.equal(data[1],0);
  cover.update(.005,.15,-25.01);
  assert.equal(taps,count,'small movements should reuse the survey');
  cover.update(0,.7,-25);
  assert.ok(taps>count);
  assert.ok(data[129]<old,'higher stage leaves less exposed rock');
  const end=taps;
  cover.update(15,-6.182,190);
  assert.equal(taps,end);
  assert.ok(data.every(v=>v===0));
});
