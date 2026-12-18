import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeWake} from '../src/wake.js';

test('Wake shading uses the idle target once per completed batch and never feeds the solver',()=>{
  for(const low of [false,true]){
    const home={},n=low?192:384,pixels=4*n*n;
    let target=home,lastState,steps=0,passes=0;
    const renderer={
      extensions:{has:()=>true},getRenderTarget:()=>target,setRenderTarget(t){target=t;},
      render(mesh){
        const u=mesh.material.uniforms;
        if(u.stateMap){
          assert.equal(u.stateMap.value,lastState);
          assert.notEqual(target.texture,lastState);
          assert.equal(target.scissorTest,false);
          passes++;
        }else{
          if(lastState)assert.equal(u.prior.value,lastState);
          assert.notEqual(u.prior.value,target.texture);
          lastState=target.texture;
          steps++;
        }
      }
    };
    const wake=makeWake(renderer,low,{sample(x,z,out){out.vx=out.vz=0;}});
    const boat={position:{x:0,z:0},rotation:{y:0,z:0}};
    const game={boat,active:true,elapsed:0,speed:3,blade:{x:1,z:0,side:1,wet:0}};
    wake.update(0,game);
    assert.equal(wake.surface(pixels),null);
    game.elapsed=1/30;wake.update(1/30,game);
    assert.equal(steps,2);
    assert.equal(wake.surface(pixels-1),lastState);
    assert.equal(passes,0);
    const cached=wake.surface(pixels);
    assert.notEqual(cached,lastState);
    assert.equal(target,home);
    game.elapsed+=1/120;wake.update(1/120,game);
    assert.equal(wake.surface(pixels),cached);
    assert.equal(passes,1);
    game.elapsed+=1/120;wake.update(1/120,game);
    assert.equal(steps,3);
    assert.equal(lastState,cached);
    assert.equal(wake.surface(0),lastState);
    assert.notEqual(wake.surface(pixels),lastState);
    assert.equal(passes,2);
    game.active=false;wake.update(0,game);
    assert.equal(wake.surface(pixels),lastState);
    Object.assign(game,{active:true,launch:true,speed:10,elapsed:0,throttle:.7});
    wake.update(0,game);
    assert.ok(steps>10,'Expected clipped run-in');
    assert.notEqual(wake.surface(pixels),lastState);
    assert.equal(passes,3);
    assert.equal(target,home);
  }
});

// Check one axis at a time. Bilinear filtering is a convex combination
// of two such interpolations along the other coordinate.
test('The filtered wake stencil commutes up to half-float storage, including both clamped rims',()=>{
  for(const [n,span,h] of [[384,22.5,.105],[384,38.4,.195],[192,15,.105],[192,26.4,.195]]){
    const height=Float16Array.from({length:n},(_,i)=>h*Math.sin(.23*i)*Math.sin(2.81*i));
    const sample=(a,x)=>a[Math.max(0,Math.min(n-1,x))];
    const mix=(a,x)=>{
      const i=Math.floor(x);
      return sample(a,i)+(x-i)*(sample(a,i+1)-sample(a,i));
    };
    const d=Float64Array.from(height,(_,i)=>sample(height,i-1)-sample(height,i+1));
    const packed=Float16Array.from(d);
    for(let i=0;i<=16*n;i++){
      const x=i/16-.5,edge=Math.min(1,1+x,n-x);
      const expected=mix(height,x-1)-mix(height,x+1);
      assert.ok(Math.abs(expected-mix(d,x)*edge)<1e-12);
      assert.ok(Math.abs(expected-mix(packed,x)*edge)*.48*n/span<.0006);
    }
  }
});
