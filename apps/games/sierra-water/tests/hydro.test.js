import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHydro } from '../src/hydro.js';
import { ZMIN, ZMAX, TOE, center, width } from '../src/world.js';

function advance(sim, seconds, params={}, fps=32) {
  for(let i=0;i<Math.round(seconds*fps);i++) sim.update(1/fps,params);
}

function close(actual, expected, tolerance=1e-6) {
  assert.ok(Math.abs(actual-expected)<=tolerance, `${actual} ≠ ${expected} ± ${tolerance}`);
}

// Integrate a field in physical metres, accounting for varying channel width.
function volume(grid, field) {
  let total=0;
  const {nx,nz}=grid, dz=(ZMAX-ZMIN)/nz;
  for(let j=0;j<nz;j++) {
    const area=2*width(ZMIN+(j+.5)*dz)*dz/nx;
    for(let i=0;i<nx;i++) total+=field[j*nx+i]*area;
  }
  return total;
}

function checkBudgets(sim, flow) {
  const {grid, stats}=sim;
  const {nx,nz,discharge}=grid;
  for(let j=0;j<nz;j++) {
    let q=0;
    for(let i=0;i<nx;i++) {
      const local=discharge[j*nx+i];
      assert.ok(local>=0);
      q+=local;
    }
    close(q,60*flow,5e-6);
  }
  const net=stats.deposited-stats.eroded;
  for(const g of sim.grains) close(g.deposited-g.eroded,g.imported-g.exported,1e-6);
  close(net,stats.imported-stats.exported,1e-6);
  close(net,volume(grid,grid.erosion),1e-3);
}

function checkBounds(grid) {
  for(const array of Object.values(grid)) {
    if(ArrayBuffer.isView(array)) assert.ok(array.every(Number.isFinite));
  }
  for(const key of ['foam','turbidity','turbulence','silt','sand','gravel']) {
    assert.ok(grid[key].every(v=>v>=0 && v<=1),key);
  }
  assert.ok(grid.depth.every(v=>v>=0));
  assert.ok(grid.erosion.every(v=>v>=-.66 && v<=.481));
  for(let k=0;k<grid.depth.length;k++) close(grid.silt[k]+grid.sand[k]+grid.gravel[k],1);
}

test('Mapped discharge is conserved at every cross section, including the waterfall',()=>{
  const sim=createHydro();
  checkBudgets(sim,1);
  const z=0, x=center(z);
  sim.update(0,{flow:.35,sediment:0});
  const slow=sim.sample(x,z);
  checkBudgets(sim,.35);
  sim.update(0,{flow:2.5,sediment:3});
  const spate=sim.sample(x,z);
  checkBudgets(sim,2.5);
  assert.ok(spate.vz>slow.vz*3);
  assert.ok(spate.turbidity>slow.turbidity);
  assert.equal(sim.stats.days,0);
  checkBounds(sim.grid);
});

test('Boulders divert flow, wakes oscillate, and whitewater dissipates into the lake',()=>{
  const sim=createHydro();
  const sample=z=>sim.sample(center(z),z);
  const rock=sim.sample(-6.29,-2.70);
  const jet=sim.sample(-4.18,-2.70);
  const lee=sim.sample(-6.29,-.39);
  assert.ok(rock.depth<.1 && jet.vz>rock.vz+1);
  assert.ok(lee.turbulence>.3);
  advance(sim,.5,{erosion:false});
  assert.ok(Math.abs(sim.sample(-6.29,-.39).vx-lee.vx)>.01);
  assert.ok(sample(TOE).foam>.9);
  assert.ok(sample(64).foam>sample(240).foam+.4);
  assert.ok(sample(64).gravel>sample(240).gravel);
  assert.ok(sample(240).silt>sample(64).silt);
});

test('Grain exchange changes depth and sorting while preserving bed and outlet budgets',()=>{
  const sim=createHydro(), {grid}=sim;
  const depth=grid.depth.slice(), sand=grid.sand.slice();
  advance(sim,5,{speed:4},16);
  close(sim.stats.days,20);
  checkBudgets(sim,1);
  checkBounds(grid);
  assert.ok(grid.erosion.some(v=>v<-.04));
  assert.ok(grid.erosion.some(v=>v>.04));
  assert.ok(grid.sand.some((v,k)=>Math.abs(v-sand[k])>.05));
  assert.ok(grid.depth.some((v,k)=>Math.abs(v-depth[k])>.04));
  const frozen=grid.erosion.slice(), stats={...sim.stats};
  advance(sim,.5,{erosion:false,speed:30,flow:2.5});
  assert.deepEqual(sim.stats,stats);
  assert.deepEqual(grid.erosion,frozen);
  sim.reset();
  assert.deepEqual(grid.depth,depth);
  assert.deepEqual(grid.sand,sand);
  assert.ok(Object.values(sim.stats).every(v=>v===0));
});

test('Constant forcing gives the same evolution at 15 and 60 frames per second',()=>{
  const sim=createHydro(), params={flow:1.7,sediment:1.4,speed:6};
  advance(sim,1,params,15);
  const first=sim.grid.erosion.slice();
  close(sim.stats.days,6);
  sim.reset();
  advance(sim,1,params,60);
  close(sim.stats.days,6);
  for(let k=0;k<first.length;k++) close(sim.grid.erosion[k],first[k],1e-6);
});

test('Alternating flood, low water and sediment starvation leave bounded inventories',()=>{
  const sim=createHydro();
  for(const [flow,sediment] of [[2.5,3],[.35,0],[2.5,0],[.35,3]]) {
    advance(sim,1.5,{flow,sediment,speed:30});
    checkBounds(sim.grid);
    checkBudgets(sim,flow);
  }
  close(sim.stats.days,180);
});

test('A pulse displaces water locally, drifts, propagates, and decays without moving the bed',()=>{
  const sim=createHydro(), reference=createHydro();
  const {nx,nz}=sim.grid, dt=(ZMAX-ZMIN)/nz;
  const x=center(0);
  assert.equal(sim.disturb(x+500,0),false);
  assert.equal(sim.disturb(x,0),true);
  const difference=()=>sim.grid.wave.map((h,k)=>h-reference.grid.wave[k]);
  close(volume(sim.grid,difference()),0,1e-5);
  assert.ok(sim.sample(x,0).wave-reference.sample(x,0).wave>.1);
  const run=t=>{ for(const s of [sim,reference]) advance(s,t,{erosion:false}); };
  run(.75);
  let energy=0,moment=0;
  difference().forEach((h,k)=>{
    energy+=h*h;
    moment+=h*h*(ZMIN+(Math.floor(k/nx)+.5)*dt);
  });
  assert.ok(moment/energy>.3);
  assert.ok(Math.abs(sim.sample(x,4).wave-reference.sample(x,4).wave)>.002);
  run(1.5);
  const remaining=difference().reduce((sum,h)=>sum+h*h,0);
  assert.ok(remaining<energy*.2);
  assert.deepEqual(sim.grid.erosion,reference.grid.erosion);
});

test('Standing crests remain anchored in the riffle and grow with flow',()=>{
  const sim=createHydro();
  const {grid}=sim;
  function measure(flow,z0,z1) {
    sim.reset();
    sim.update(0,{flow});
    const start=grid.wave.slice();
    advance(sim,1.375,{flow,erosion:false});
    let before=0,after=0,cross=0,n=0;
    for(let j=z0-ZMIN;j<z1-ZMIN;j++)for(let i=8;i<grid.nx-8;i++){
      const k=j*grid.nx+i;
      if(grid.depth[k]<.3)continue;
      before+=start[k]**2;
      after+=grid.wave[k]**2;
      cross+=start[k]*grid.wave[k];
      n++;
    }
    assert(n>500);
    return {rms:Math.sqrt(before/n),correlation:cross/Math.sqrt(before*after)};
  }
  const shallow=measure(.35,44,70);
  const rapids=measure(1,44,70);
  const lake=measure(1,182,228);
  assert(rapids.rms>1.2*shallow.rms && rapids.rms>.06);
  assert(rapids.rms>20*lake.rms);
  assert(rapids.correlation>.93 && rapids.correlation<1);
});
