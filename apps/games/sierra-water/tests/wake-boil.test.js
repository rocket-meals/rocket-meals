import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeWake} from '../src/wake.js';

function trace(hz,{low=false,current=0,skid=0,turn=0}={}){
  const samples=[];
  const renderer={extensions:{has:()=>true},getRenderTarget:()=>null,setRenderTarget(){},
    render(mesh){samples.push(mesh.material.uniforms.boil.value.toArray());}};
  const wake=makeWake(renderer,low,{sample(x,z,out){out.vx=skid;out.vz=current;}});
  const boat={position:{x:0,z:0},rotation:{x:0,y:0,z:0}};
  const game={active:true,launch:true,speed:6,throttle:.52,elapsed:0,boat,
              blade:{side:0,wet:0,x:0,z:0}};
  wake.update(0,game);
  samples.length=0;
  for(let i=1;i<=2*hz;i++){
    const t=game.elapsed=i/hz;
    game.throttle=t<1?.52+.48*t:2-t;
    const yaw=boat.rotation.y=t*turn;
    boat.position.x+=6*Math.sin(yaw)/hz;
    boat.position.z+=6*Math.cos(yaw)/hz;
    wake.update(1/hz,game);
  }
  assert.equal(samples.length,120);
  return samples;
}

test('Propeller load follows the axial inflow and unwinds after a throttle cut',()=>{
  const reference=trace(60);
  assert.equal(reference[0][0],0);
  assert.equal(reference[59][0],1);
  assert.equal(reference.at(-1)[0],0);
  const following=trace(60,{current:1.5}),opposing=trace(60,{current:-1.5});
  assert.ok(following[16][0]>reference[16][0]&&reference[16][0]>opposing[16][0]);
  for(const hz of [15,24,85,120]){
    const cross=trace(hz,{low:hz<30,skid:2});
    for(let i=0;i<120;i++){
      assert.ok(Math.abs(cross[i][0]-reference[i][0])<1e-10);
      assert.ok(cross[i][1]===0);
    }
  }
});

test('A sweeping transom leaves the surfacing jet on the earlier stern track',()=>{
  const a=trace(60,{turn:.6}),b=trace(60,{turn:-.6});
  for(let i=0;i<120;i++){
    assert.ok(a[i][1]>0&&a[i][1]<=.22);
    assert.equal(a[i][1],-b[i][1]);
    assert.equal(a[i][0],b[i][0]);
  }
});
