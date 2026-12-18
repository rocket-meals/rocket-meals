import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeWake} from '../src/wake.js';
import {bedSize,makeWakeBed} from '../src/wake-bed.js';

function sample({pitch=-.042,lift=.072,speed=11,current=0,hz=60,low=false}={}){
  const steps=[];
  const renderer={
    extensions:{has:()=>true},getRenderTarget:()=>null,setRenderTarget(){},
    render(mesh){
      const u=mesh.material.uniforms;
      steps.push({hop:u.longHop.value.clone(),cell:u.dx.value,
        head:u.speedHead.value,pressure:u.weight.value.w,tip:u.tipTransfer.value.clone()});
    }
  };
  const sim={sample(x,z,out){out.vx=0;out.vz=current;}};
  const wake=makeWake(renderer,low,sim);
  const boat={position:{x:0,z:0},rotation:{x:pitch,y:0,z:0}};
  const game={active:true,launch:true,planingLift:lift,speed,throttle:0,elapsed:0,
              boat,blade:{side:0,wet:0,x:0,z:0}};
  wake.update(0,game);
  steps.length=0;
  for(let i=1;i<=hz;i++){
    game.elapsed=i/hz;boat.position.z=game.elapsed*speed;
    wake.update(1/hz,game);
  }
  return steps;
}

test('The afterbody pressure integrates to the volume carried by planing lift',()=>{
  // Integration of the hull stations in launch.js against a flat water
  // plane with the still-water trim settings from kayak.js. Cubic metres.
  for(const [pitch,lift,volume] of [[0,0,0],[-.0613,.0357,.076],[-.042,.072,.2636]]){
    const {pressure,tip}=sample({pitch,lift})[0];
    assert.ok(Math.abs(pressure*Math.PI*.59*1.22-volume)<.002);
    assert.ok(tip.y>0&&tip.y<tip.x&&tip.x<.2);
  }
  const drift=sample({speed:6,current:6});
  assert.ok(drift.every(({head})=>head<1e-20));
});

test('Four wide pairs preserve isotropic long waves at either quality and display cadence',()=>{
  for(const low of [false,true]){
    const reference=sample({low});
    for(const hz of [20,60,144]){
      const steps=sample({hz,low});
      assert.equal(steps.length,60);
      let xx=0,xz=0,zz=0;
      for(let i=0;i<steps.length;i++){
        const {hop,cell}=steps[i],{x,y,z}=hop;
        assert.deepEqual(hop,reference[i].hop);
        for(const d of [x,y])assert.ok(Math.abs(d/cell-Math.round(d/cell))<1e-9);
        xx+=x*x*z;xz+=x*y*z;zz+=y*y*z;
      }
      assert.ok(Math.abs(xz)<1e-12);
      assert.ok(Math.abs(xx-zz)<1e-12);
      assert.ok(Math.abs(xx/steps.length*60*60-4.4)<1e-9);
    }
  }
});

test('Wide bed flags dry neighbours and refreshes on a depth revision',()=>{
  const bed=makeWakeBed({}),n=bedSize,m=n/2,k=m*n+m,data=bed.texture.image.data;
  const wide=bed.wideBed(),raw=wide.image.data,version=wide.version;
  assert.equal(raw[2*k+1],255);
  assert.equal(raw[1],255,'Uniform fallback stays open at the tile boundary');
  assert.equal(bed.wideBed().version,version);
  data[k]=33; // 1.56 cm, below the 3 cm dry threshold
  bed.texture.needsUpdate=true;
  assert.equal(bed.wideBed(),wide);
  assert.equal(wide.version,version+1);
  for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
    const p=k+i+n*j;
    assert.equal(raw[2*p],data[p]);
    assert.equal(raw[2*p+1],Math.max(Math.abs(i),Math.abs(j))<=1?0:255);
  }
  data[k]=34; // 3.125 cm, just wet
  bed.texture.needsUpdate=true;
  assert.equal(bed.wideBed().image.data[2*k+1],255);
  data[n+1]=0;
  bed.texture.needsUpdate=true;
  assert.equal(bed.wideBed().image.data[1],0,'The corner still sees a dry neighbour');
});
