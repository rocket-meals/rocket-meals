import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {center,depth,ground,level,width,moraine} from '../src/world.js';
import {createHydro} from '../src/hydro.js';
import {windExposure} from '../src/fetch.js';
import {waveBands} from '../src/spectrum.js';
import {buildShoal,fixedFrequency,windX,windZ} from '../src/shoal.js';
import {marginDepth} from '../src/river-level.js';
import {shoreGain,waterColumn} from '../src/swash.js';

test('Banks retain a moving waterline on the lake, never exposing the outer mesh boundary',()=>{
  for(const z of [35,105,159.9,160,167,178,185,199,227,255,301]){
    const half=width(z);
    for(const columns of [36,58,144]){
      let prior=-Infinity;
      const outer=half+1.05;
      for(let i=0;i<=columns;i++){
        const x=waterColumn(i,columns,half,z);
        assert.ok(x>prior);
        assert.ok(Math.abs(x+waterColumn(columns-i,columns,half,z))<1e-12);
        const gain=shoreGain(x,half,z);
        assert.ok(gain>=0&&gain<=1);
        if(i===0||i===columns){
          assert.equal(Math.abs(x),outer);
          assert.equal(gain,0);
        }
        prior=x;
      }
      if(z>200){
        assert.ok(shoreGain(half,half,z)>.6);
        assert.equal(shoreGain(half-2,half,z),1);
        if(columns===144)assert.ok(outer-waterColumn(143,144,half,z)<.56);
      }
    }
  }
});

test('The fixed-frequency shelf solver satisfies dispersion and the energy flux derivative',()=>{
  const k0=2*Math.PI/waveBands[0].peak;
  for(const h of [.04,.18,.23,.5,.5848,1,2,3,7,80]){
    const {k,gain}=fixedFrequency(h);
    assert.ok(k>=k0);
    assert.ok(Math.abs(k*Math.tanh(k*h)-k0)<1e-10);
    const w=n=>Math.sqrt(9.81*n*Math.tanh(n*h));
    const cg=(w(k+1e-5)-w(k-1e-5))/(2e-5);
    assert.ok(Math.abs(cg*gain**2-.5*Math.sqrt(9.81/k0))<2e-9);
  }
  assert.throws(()=>fixedFrequency(0),RangeError);
});

test('The lake phase map has no coordinate folds, CPU interpolation matches GPU texels',()=>{
  const chart=buildShoal(),{data,width:w,height:h}=chart.texture.image;
  assert.ok(chart.cycles<8&&chart.change<1e-7);
  const errors=[];
  const from=T.DataUtils.fromHalfFloat;
  const sample=[],p=[],q=[];
  for(let j=0;j<h-1;j++)for(let i=0;i<w-1;i++){
    const a=4*(j*w+i);
    const delta=from(data[a]);
    const fx=from(data[a+4])-delta,fz=from(data[a+4*w])-delta;
    const fx1=from(data[a+4*w+4])-from(data[a+4*w]);
    const fz1=from(data[a+4*w+4])-from(data[a+4]);
    // The determinant of I + D grad(s)^T is 1 + D dot grad(s).
    // Check every corner of the bilinear interpolation cell.
    for(const sx of [fx,fx1])for(const sz of [fz,fz1])
      assert.ok(1+windX*sx+windZ*sz>.39);
    assert.ok(delta<=0&&delta> -7&&from(data[a+3])>0);
    assert.ok(Number.isFinite(from(data[a+1])+from(data[a+2])));
    if(j+144>=172&&j+144<=200){
      const water=depth(i-112,j+144);
      if(water>=.5&&water<=1){
        const wavelength=4.6/Math.hypot(windX+from(data[a+1]),windZ+from(data[a+2]));
        const expected=2*Math.PI/fixedFrequency(water).k;
        errors.push(Math.abs(wavelength/expected-1));
      }
    }
    if(i%5||j%5)continue;
    chart.sample(i-112+.5,144+j+.5,sample);
    for(const c of [0,3]){
      const average=(from(data[a+c])+from(data[a+c+4])+from(data[a+c+4*w])+from(data[a+c+4*w+4]))*.25;
      assert.equal(sample[c/3],average);
    }
  }
  chart.sample(40,180,p);chart.sample(0,220,q);
  assert.ok(depth(40,180)<.6&&p[0]< -3&&p[1]<.96);
  assert.ok(q[1]>.99);
  errors.sort((a,b)=>a-b);
  assert.equal(errors.length,685);
  assert.ok(errors[342]<.02&&errors[650]<.075);
  assert.deepEqual(chart.sample(0,20,[]),[0,1]);
});

test('Wind exposure is lower immediately downwind of the bank than in open water',()=>{
  for(let j=146;j<=310;j+=2){
    for(let i=-96;i<=96;i+=2){
      const access=windExposure(i,j);
      assert.ok(access>=0&&access<=1.000001);
    }
  }
  assert.ok(windExposure(-60,220)<.12&&windExposure(0,220)>.92);
});

test('The glacial sill is a navigable, sandy shoal in both the bed and the flow grid',()=>{
  const sim=createHydro(),chart=buildShoal();
  for(const [x,z] of [[-7,232],[-11,234]]){
    const p=sim.sample(x,z),[shift,gain]=chart.sample(x,z,[]);
    assert.ok(moraine(x,z)>.98&&p.depth>.9&&p.depth<1.2);
    assert.ok(Math.abs(p.depth-depth(x,z))<.07);
    assert.ok(p.sand>.65&&p.gravel>.18&&p.silt<.14);
    assert.ok(shift< -.7&&gain>.88&&gain<.97);
  }
  const pool=sim.sample(9,218);
  assert.ok(pool.depth>4.15&&pool.silt>.6&&chart.sample(9,218,[])[1]>.99);
  let shallow=0;
  for(let z=207;z<=256;z++)for(let x=-41;x<=32;x++){
    if(moraine(x,z)<.5)continue;
    const h=sim.sample(x,z).depth;
    assert.ok(h>.72);
    shallow+=h<1.3;
  }
  assert.ok(shallow>200);
});

test('Inspection distinguishes a wet gravel shelf outside the grid from a channel cell or dry bank',()=>{
  const z=48.5,x=center(z)+width(z)+.12;
  const sim={surging:false,stage:()=>.41};
  assert.equal(marginDepth(sim,center(z),z),null);
  assert.equal(marginDepth(sim,x,z),0);
  sim.surging=true;
  const d=marginDepth(sim,x,z);
  assert.ok(d>.1);
  assert.equal(d,level(z)+.41-ground(x,z));
  assert.equal(marginDepth(sim,x+7,z),0);
  sim.stage=()=>0;
  assert.equal(marginDepth(sim,x,z),0);
});
