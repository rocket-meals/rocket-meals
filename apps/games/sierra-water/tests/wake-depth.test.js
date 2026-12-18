import {test} from 'node:test';
import assert from 'node:assert/strict';
import {level,ground,ZMIN} from '../src/world.js';
import {bedSize,makeWakeBed} from '../src/wake-bed.js';
import {makeWake} from '../src/wake.js';

function channel(){
  const nx=44,nz=460;
  return {
    revision:0,stats:{days:0},surging:false,flood:{rise:new Float64Array(nz)},
    grid:{nx,nz,erosion:new Float32Array(nx*nz)},
    sample(x,z,out){out.vx=0;out.vz=.25;}
  };
}

function depthAt(tile,x,z){
  const i=Math.floor(x-tile.x),j=Math.floor(z-tile.z);
  assert.ok(i>=0&&i<bedSize&&j>=0&&j<bedSize);
  return (tile.texture.image.data[j*bedSize+i]-32)/64;
}

test('An incoming runabout brings a short trail, without repeating or clipping the live steps',()=>{
  for(const low of [false,true]){
    const sim=channel(),calls=[],n=low?192:384;
    let target,clipped,box;
    const wake=makeWake({
      extensions:{has:()=>true},getRenderTarget:()=>null,
      setRenderTarget(t){target=t;clipped=t?.scissorTest;box=t?.scissor.clone();},
      render(mesh){
        const u=mesh.material.uniforms;
        const z=u.pose.value.y+u.origin.value.y;
        assert.equal(target.height,n);
        assert.ok(Math.abs(u.speedHead.value-5.75**2/9.81)<1e-9);
        if(clipped){
          assert.ok(box.x>=0&&box.y>=0&&box.x+box.z<=n&&box.y+box.w<=n);
          const cx=n*.5+u.pose.value.x/u.dx.value;
          const cy=n*.5+u.pose.value.y/u.dx.value;
          assert.ok(cx>=box.x&&cx<=box.x+box.z&&cy>=box.y&&cy<=box.y+box.w);
          assert.ok(box.z*box.w<.17*n*n);
        }
        calls.push({fresh:u.fresh.value,z,time:u.drive.value.w,clipped});
      }
    },low,sim);
    const boat={position:{x:11.2,z:168.2},rotation:{y:0,z:0}};
    const game={active:true,launch:true,elapsed:0,speed:6,throttle:.52,boat,
      blade:{x:0,z:0,wet:0,side:1}};
    wake.update(0,game);
    assert.equal(calls.length,36);
    assert.equal(calls.filter(p=>p.fresh).length,1);
    assert.equal(calls.filter(p=>p.clipped).length,33);
    assert.equal(target,null);
    assert.equal(calls.at(-1).time,0);
    wake.update(0,game);
    assert.equal(calls.length,36);
    boat.position.z+=.2;game.elapsed+=1/30;
    wake.update(1/30,game);
    assert.equal(calls.length,38);
    assert(!calls.slice(-3).some(p=>p.clipped));
    for(let i=1;i<calls.length;i++){
      assert.ok(Math.abs(calls[i].z-calls[i-1].z-.1)<1e-9);
      assert.ok(Math.abs(calls[i].time-calls[i-1].time-1/60)<1e-9);
    }
    game.active=false;wake.update(0,game);
    assert.equal(wake.region.value.z,0);
  }
});

test('Local grain exchange refreshes shoal depth with a stationary morphology clock',()=>{
  const sim=channel(),bed=makeWakeBed(sim);
  sim.bedRevision=0;
  bed.update(-10,225);
  const original=depthAt(bed,-9.5,232.5),version=bed.texture.version;
  sim.revision+=4;bed.update(-10,225);
  assert.equal(bed.texture.version,version);
  sim.grid.erosion.fill(-.125);sim.bedRevision++;
  bed.update(-10,225);
  assert.equal(depthAt(bed,-9.5,232.5),original+.125);
});

test('The wake tile retains the same world depths through motion, deposition and flooding',()=>{
  const sim=channel(),bed=makeWakeBed(sim);
  bed.update(-10,225);
  const x=-9.5,z=232.5,h=depthAt(bed,x,z);
  assert.ok(Math.abs(h-(level(z)-ground(x,z)))<=1/128);
  assert.ok(h>.7&&h<1.4,'submerged ridge');
  assert.ok(depthAt(bed,x,214.5)>3,'deep basin');
  const version=bed.texture.version;
  sim.revision++;
  bed.update(-9,226);
  assert.equal(bed.texture.version,version,'wave disturbances do not change depth');
  bed.update(-3,232);
  assert.equal(bed.texture.version,version+1);
  assert.equal(depthAt(bed,x,z),h);
  sim.stats.days++;
  sim.grid.erosion.fill(.125);
  bed.update(-3,232);
  assert.equal(depthAt(bed,x,z),h-.125);
  sim.surging=true;
  sim.flood.rise[Math.floor(z)-ZMIN]=.25;
  bed.update(-3,232);
  assert.equal(depthAt(bed,x,z),h+.125);
  sim.surging=false;
  bed.update(-3,232);
  assert.equal(depthAt(bed,x,z),h-.125);
});

test('A rock limits column depth independently of sediment, and a higher stage can overtop it',()=>{
  const sim=channel(),bed=makeWakeBed(sim);
  bed.update(0,33);
  const h=depthAt(bed,-2.5,46.5),dry=depthAt(bed,-3.5,46.5);
  assert.ok(h>.1&&h<.5&&dry<0);
  assert.ok(level(46.5)-ground(-2.5,46.5)>.8,'deeper mobile bed beneath the stone');
  sim.grid.erosion.fill(-.25);
  sim.stats.days++;
  bed.update(0,33);
  assert.equal(depthAt(bed,-2.5,46.5),h);
  sim.surging=true;
  sim.flood.rise.fill(.625);
  bed.update(0,33);
  assert.equal(depthAt(bed,-3.5,46.5),dry+.625);
  assert.ok(depthAt(bed,-3.5,46.5)>0);
});

test('The 60 Hz stencil uses current-relative speed, bounded dispersion, and a fixed bed under a drifting patch',()=>{
  for(const low of [true,false])for(const launch of [true,false]){
    let u,steps=0;
    const sim=channel();
    const wake=makeWake({
      extensions:{has:()=>true},getRenderTarget(){return null;},setRenderTarget(){},
      render(mesh){u=mesh.material.uniforms;steps++;}
    },low,sim);
    const boat={position:{x:-10,z:229},rotation:{y:0,z:0}};
    const game={active:true,launch,elapsed:0,speed:0,throttle:.5,boat,
      blade:{x:-9,z:229,wet:0,side:1}};
    wake.update(0,game);
    assert.equal(steps,0);
    for(const speed of [3,6,11]){
      game.speed=speed;
      game.elapsed+=1/60;
      boat.position.z+=speed/60;
      wake.update(1/60,game);
      assert.ok(Math.abs(u.speedHead.value-(speed-.25)**2/9.81)<1e-9);
      const {x:k,y:norm}=u.dispersion.value;
      const c2=9.81/k;
      assert.ok(Math.abs(u.c2.value-c2/(60*u.dx.value)**2)<1e-9);
      assert.ok(u.c2.value<.5,'2D Courant limit');
      assert.ok(Math.abs(norm*Math.tanh(k*2.5)-1)<1e-9);
      const {x,z:scale,y}=wake.region.value,origin=u.origin.value;
      assert.ok(Number.isInteger(x-origin.x)&&Number.isInteger(y-origin.y));
      const margin=.5/scale+u.dx.value+.5;
      assert.ok([origin.x,origin.y].every(v=>v>margin&&v<bedSize-margin));
      const tile={texture:u.bathymetry.value,x:x-origin.x,z:y-origin.y};
      assert.ok(Math.abs(depthAt(tile,-9.5,232.5)-(level(232.5)-ground(-9.5,232.5)))<=1/128);
    }
    const version=u.bathymetry.value.version;
    sim.stats.days++;
    wake.update(0,game);
    game.active=false;
    wake.update(1/60,game);
    assert.equal(u.bathymetry.value.version,version);
    assert.equal(steps,3);
  }
});
