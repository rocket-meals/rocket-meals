import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHydro } from '../src/hydro.js';
import { makeFoam } from '../src/foam.js';
import { makePackets } from '../src/rollers.js';
import { makeWake } from '../src/wake.js';
import { center } from '../src/world.js';

const rates=[15,30,60,85,86,90,120];
const close=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} differs from ${b}`);

test('The hull and its near wake coincide on fractional frames, including turns and pauses',()=>{
  for(const hz of [15,25,30,32,59,60,85,120,144]){
    let applied;
    const renderer=recorder(u=>{applied=u.pose.value.clone()});
    const sim={sample(x,z,out){out.vx=out.vz=0}};
    const wake=makeWake(renderer,false,sim);
    const boat={position:{x:0,z:0},rotation:{y:0,z:0}};
    const game={active:true,launch:true,elapsed:0,speed:11.14,throttle:1,boat,
      blade:{x:0,z:0,wet:0,side:1}};
    wake.update(0,game);
    for(let i=1;i<=2*hz;i++){
      const t=game.elapsed=i/hz;
      const angle=boat.rotation.y=t*.72;
      const x=boat.position.x=11.14*(1-Math.cos(angle))/.72;
      const z=boat.position.z=11.14*Math.sin(angle)/.72;
      wake.update(1/hz,game);
      if(!applied)continue;
      // Relative rotation maps the bow of the displayed hull onto that of
      // the pressure stencil. Its translation must agree to sub-mm accuracy.
      const p=wake.region.value,r=wake.residual.value;
      const dx=1.82*Math.sin(angle),dz=1.82*Math.cos(angle);
      close(x-r.x+r.z*dx+r.w*dz,p.x+applied.x+1.82*applied.z);
      close(z-r.y+r.z*dz-r.w*dx,p.y+applied.y+1.82*applied.w);
      assert.ok(Math.hypot(r.x,r.y)<.186);
      const before=r.clone();
      wake.update(0,game);
      assert.deepEqual(r,before);
    }
    game.active=false;wake.update(0,game);
    assert.deepEqual(wake.residual.value.toArray(),[0,0,1,0]);
  }
});

// Record the inputs supplied to each GPU integration step. The browser
// regression suite separately reads back the actual framebuffer contents.
function recorder(visit){
  let target=null;
  return {
    extensions:{has:()=>true},
    getRenderTarget(){return target;},
    setRenderTarget(t){target=t;},
    render(mesh){visit(mesh.material.uniforms);}
  };
}

test('Rapid disturbances see the same current at each wave tick across display rates',()=>{
  const sim=createHydro();
  let reference;
  for(const hz of [32,15,30,60,120]){
    sim.reset();
    sim.disturb(center(52),52);
    for(let i=0;i<hz;i++)sim.update(1/hz,{erosion:false});
    reference??=sim.grid.wave.slice();
    assert.deepEqual(sim.grid.wave,reference);
    const revision=sim.revision;
    sim.update(1e-11,{erosion:false});
    assert.equal(sim.revision,revision,'no deferred tick at the second boundary');
  }
});

test('Foam integrates at 60 Hz, interpolates packet phases and seeds only on reset',()=>{
  for(const hz of rates){
    const packets=makePackets(),steps=[];
    const renderer=recorder(u=>steps.push({
      time:u.clock.value,step:u.stepSize.value,seed:u.reset.value,
      waves:u.wavePackets.value.slice()
    }));
    const foam=makeFoam({renderer},{foamHistory:{value:null},wavePackets:packets.uniform});
    foam.update(0,0);
    for(let i=1;i<=hz;i++){
      packets.advance(1/hz,1);
      foam.update(1/hz,i/hz);
    }
    foam.update(0,1);
    assert.equal(steps.length,61);
    const reference=makePackets();
    for(let i=0;i<=60;i++){
      const s=steps[i];
      close(s.time,i/60);
      close(s.step,1/60);
      assert.equal(s.seed,i===0);
      if(i)reference.advance(1/60,1);
      for(let k=0;k<s.waves.length;k+=4) {
        // The youngest group may not yet be present on the input frame.
        if(s.waves[k+3]>.001)close(s.waves[k+2],reference.uniform.value[k+2],2e-5);
      }
    }
    foam.clear();foam.update(0,1);
    assert.equal(steps.length,62);
    assert.equal(steps.at(-1).seed,true);
    assert.equal(renderer.getRenderTarget(),null);
  }
});

test('A steady hull and lifting blade deliver equal impulses at fractional render rates',()=>{
  for(const hz of rates){
    const samples=[];
    const renderer=recorder(u=>samples.push({
      force:u.stroke.value.z,drive:u.stroke.value.w,release:u.release.value,
      side:u.stroke.value.x,fresh:u.fresh.value
    }));
    const sim={sample(x,z,out){out.vx=out.vz=0;}};
    const wake=makeWake(renderer,false,sim);
    const game={active:true,elapsed:0,speed:3,boat:{position:{x:0,z:0},rotation:{y:0,z:0}},
      blade:{x:1,z:0,wet:1,side:1}};
    wake.update(0,game);
    for(let i=1;i<=hz;i++){
      game.elapsed=i/hz;
      game.boat.position.z=game.blade.z=3*game.elapsed;
      game.blade.wet=1-game.elapsed;
      wake.update(1/hz,game);
    }
    wake.update(0,game);
    assert.equal(samples.length,60);
    samples.forEach((s,i)=>{
      close(s.drive,.78);
      close(s.force,1-(i+1)/60);
      close(s.release,1/60);
      assert.equal(s.fresh,i===0);
    });
    game.elapsed+=1/30;
    game.blade.side=game.blade.x=-1;
    wake.update(1/30,game);
    assert.ok(samples.slice(-2).every(s=>s.side===-1&&s.release===0));
    game.active=false;wake.update(0,game);
    assert.equal(wake.region.value.z,0);
    game.active=true;game.elapsed=0;
    wake.update(0,game);
    assert.equal(wake.inspect(),null);
    game.elapsed=1/60;wake.update(1/60,game);
    assert.equal(samples.at(-1).fresh,true);
    assert.equal(renderer.getRenderTarget(),null);
  }
});
