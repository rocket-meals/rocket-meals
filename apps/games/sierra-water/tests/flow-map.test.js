import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {flowMap} from '../src/flow-map.js';
import {createHydro} from '../src/hydro.js';

for(const full of [true,false]){
  test('One '+(full?'32':'16')+'-bit upload carries two hydraulic states and the current load',()=>{
    const grid={nx:4,nz:7},length=grid.nx*grid.nz;
    const fields=['vx','vz','wave','turbulence','foam','depth','turbidity'];
    for(const [k,name] of fields.entries()){
      grid[name]=Float32Array.from({length},(_,i)=>(i-7)*.135+(k-2)/3);
    }
    const previous={fraction:0};
    for(const [k,name] of ['vx','vz','baseWave','turbulence','impact'].entries()){
      previous[name]=Float32Array.from({length},(_,i)=>(k*length+i)/256);
    }
    const sim={grid,revision:0,flood:{rise:Float32Array.from({length:grid.nz},(_,j)=>.158*j)},flowHistory:()=>previous};
    const {upload,channel,flowTime}=flowMap(sim,{extensions:{has:name=>name==='OES_texture_float_linear'&&full}});
    assert.equal(channel.isDataArrayTexture,true);
    assert.equal(channel.image.depth,4);
    assert.equal(channel.type,full?T.FloatType:T.HalfFloatType);
    assert.equal(channel.magFilter,T.LinearFilter);
    assert.equal(channel.minFilter,T.LinearFilter);
    assert.equal(channel.wrapS,T.ClampToEdgeWrapping);
    const pixels=channel.image.data;
    assert.equal(pixels.length,16*length);
    function verify(){
      const before=Float32Array.from(previous.baseWave,(v,i)=>v+previous.impact[i]);
      for(let i=0;i<length;i++){
        const x=i%grid.nx;
        const slope=a=>[a[i-(x?1:0)]-a[i+(x<grid.nx-1?1:0)],
          a[i>=grid.nx?i-grid.nx:i]-a[i+grid.nx<length?i+grid.nx:i]];
        const expected=[previous.vx[i],previous.vz[i],grid.vx[i],grid.vz[i],
          before[i],previous.turbulence[i],...fields.slice(2).map(name=>grid[name][i]),
          sim.surging?sim.flood.rise[Math.floor(i/grid.nx)]:0,...slope(before),...slope(grid.wave)];
        expected.forEach((value,k)=>{
          const actual=pixels[4*i+k%4+4*length*Math.floor(k/4)];
          assert.equal(actual,full?Math.fround(value):T.DataUtils.toHalfFloat(value));
        });
      }
    }
    verify();
    const v=channel.version;
    assert.equal(flowTime.value,0);
    previous.fraction=.25;
    upload();
    assert.equal(flowTime.value,.25);
    upload(false); // instantaneous diagnostic maps
    assert.equal(flowTime.value,1);
    sim.surging=true;
    grid.vx[15]=-.257;
    previous.impact[4]=.13;
    upload();
    assert.equal(channel.version,v);
    sim.revision++;
    upload();
    assert.equal(channel.version,v+1);
    verify();
  });
  test('A '+(full?'32':'16')+'-bit pressure upload can skip two layers only after the base reaches the GPU',()=>{
    const sim=createHydro(),render={extensions:{has:()=>full}};
    const map=flowMap(sim,render),channel=map.channel;
    const count=sim.grid.nx*sim.grid.nz*4;
    const gpu=channel.image.data.slice();
    function draw(expected){
      map.upload();
      assert.deepEqual([...channel.layerUpdates],expected);
      if(expected.length){
        for(const j of expected)gpu.set(channel.image.data.subarray(j*count,(j+1)*count),j*count);
      }else gpu.set(channel.image.data);
      channel.clearLayerUpdates();
      channel.onUpdate();
      const fresh=flowMap(sim,render).channel.image.data;
      assert.deepEqual(gpu,fresh);
    }
    function splash(){assert.ok(sim.disturb(11,164))}
    splash();
    draw([]); // splash arrived before first draw
    splash();
    draw([1,3]);
    sim.update(.045);
    draw([1,3]);
    const restore=sim.checkpoint();
    sim.update(.08);
    map.upload(); // no draw
    splash();
    draw([]);
    sim.update(0,{flow:2.1});
    draw([]);
    splash();
    map.upload();
    assert.equal(channel.layerUpdates.size,2);
    map.invalidate(); // all layers needed after a GPU reset
    draw([]);
    splash();
    map.upload();
    restore();
    draw([]);
    sim.reset();
    draw([]);
  });
}

const tick=.125;
test('The display retains the previous tick across pauses and updates impulses at contact',()=>{
  const sim=createHydro(),prev=sim.flowHistory();
  assert.equal(prev,sim.flowHistory());
  const initial=prev.data.slice(),n=sim.grid.vx.length;
  assert.deepEqual(prev.vx,sim.grid.vx);
  sim.update(1.25*tick,{erosion:false});
  assert.equal(prev.fraction,.25);
  assert.deepEqual(prev.data,initial);
  assert.ok(prev.vx.some((v,i)=>Math.abs(v-sim.grid.vx[i])>.02));
  const latest=sim.grid.vx.slice(),water=sim.grid.wave.slice();
  sim.update(0,{erosion:false,sediment:2});
  assert.deepEqual(prev.data,initial);
  assert.equal(prev.fraction,.25);
  assert.ok(sim.disturb(11,164));
  assert.ok(prev.impact.some(v=>v!==0));
  assert.deepEqual(prev.data,initial);
  assert.ok(water.every((v,k)=>Math.fround(v+prev.impact[k])===sim.grid.wave[k]));
  sim.update(.75*tick,{erosion:false,sediment:2});
  assert.equal(prev.fraction,0);
  assert.deepEqual(prev.vx,latest);
  assert.deepEqual(prev.baseWave,water);
  const restore=sim.checkpoint(),before=prev.data.slice(),impact=prev.impact.slice();
  sim.update(2.5*tick,{flow:.35});
  restore();
  assert.deepEqual(prev.data,before);
  assert.deepEqual(prev.impact,impact);
  sim.update(0,{flow:1.6});
  assert.deepEqual(prev.vx,sim.grid.vx);
  assert.ok(prev.data.some((v,k)=>k<n&&v!==before[k]));
  sim.reset();
  assert.deepEqual(prev.data,initial);
  assert.ok(prev.impact.every(v=>v===0));
});

test('After multiple commits in a frame, the last two states bracket the displayed time',()=>{
  const sim=createHydro(),prev=sim.flowHistory(),ref=createHydro();
  sim.release();
  ref.release();
  sim.update(3.75*tick);
  ref.update(2*tick);
  assert.equal(prev.fraction,.75);
  for(const k of ['vx','vz','turbulence'])assert.deepEqual(prev[k],ref.grid[k]);
  assert.deepEqual(prev.baseWave,ref.grid.wave);
  ref.update(1.75*tick);
  assert.deepEqual(sim.grid,ref.grid);
});
for(const full of [true,false]){
  test('Pressure staging matches a full '+(full?'FP32':'FP16')+' rebuild after skipped frames and retreating waves',()=>{
    const sim=createHydro(),render={extensions:{has:()=>full}};
    const map=flowMap(sim,render),alt=flowMap(sim,render);
    // Force the independent reference to rebuild all four layers.
    const ref=flowMap(sim,render);
    function verify(reader){
      reader.upload();
      ref.invalidate();
      ref.upload();
      assert.deepEqual(reader.channel.image.data,ref.channel.image.data);
    }
    verify(map);
    assert(sim.disturb(11,164));
    verify(map);
    sim.update(.03125);
    verify(map);
    verify(alt);
    const restore=sim.checkpoint();
    assert(sim.disturb(-2,48));
    verify(map);
    sim.update(.073);
    verify(map);
    restore();
    verify(alt);
    for(let i=0;i<30;i++){
      sim.update(.112);
      verify(map);
      sim.update(.013);
      verify(map);
      if(!(i%5))verify(alt);
    }
    sim.reset();
    verify(alt);
    assert(sim.disturb(11,164,.00002,.65)); // becomes sub-threshold in one tick
    verify(map);
    sim.update(.03125);
    verify(map);
    verify(alt);
  });
}
