import test from 'node:test';
import assert from 'node:assert/strict';
import {BufferGeometry,BufferAttribute} from 'three';
import {createReservoir,wetTriangle,MAX_DROP,FULL,measureBasin,lakeBed,levelTime,stageWeight,drawSpan,cycleLength} from '../src/reservoir.js';
import {level,ground,center,width} from '../src/world.js';
import {revealTrack,raceTrack} from '../src/film-track.js';
import {surfaceLevel} from '../src/river-level.js';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b);
function box(depth=20){
  const g=new BufferGeometry(),y=FULL-depth;
  g.setAttribute('position',new BufferAttribute(new Float64Array([0,y,200,30,y,200,30,y,220,0,y,220]),3));
  g.setIndex([0,1,2,0,2,3]);
  return g;
}
test('Clipping a sloping face integrates only its submerged part',()=>{
  for(const [a,b,c,depth] of [[0,0,0,0],[1,2,3,2],[-1,-1,2,8/27],[-2,1,1,8/27],[-2,-2,-3,0],[0,0,1,1/3],[1,-1,0,1/6]]){
    for(const tri of [[a,b,c],[a,c,b],[c,a,b],[c,b,a],[b,a,c],[b,c,a]])near(wetTriangle(...tri),depth);
  }
});
test('Constant-area basin matches storage and analytic orifice drain time',()=>{
  const table=measureBasin(box());
  near(table.capacity,12000);
  near(table.remaining,600*(20-MAX_DROP));
  near(table.amount(6),8400);
  const seconds=2*600*(Math.sqrt(MAX_DROP+.6)-Math.sqrt(.6))/(1.7*.63*Math.sqrt(19.62));
  near(table.seconds,seconds,.01);
  for(let i=0;i<=100;i++){
    const f=i/100;
    near(table.amount(table.fillAt(f)),table.remaining+(table.capacity-table.remaining)*f);
    if(i)assert.ok(table.drainAt(f)>table.drainAt(f-.01));
  }
});
test('Manual level is reversible through the nonlinear drain and refill',()=>{
  const b=createReservoir();b.attach(box());
  const [open,dry,fill,close]=drawSpan;
  near(b.sample(open),0);near(b.sample(dry),MAX_DROP);
  near(b.sample(fill),MAX_DROP);near(b.sample(close),0);
  for(let i=0;i<=100;i++){
    const fraction=i/100;
    b.set(levelTime(fraction,t=>b.sample(t)/MAX_DROP));
    near(1-b.drop.value/MAX_DROP,fraction,4e-6);
    near(b.displaced,600*b.drop.value);
    near(surfaceLevel({reservoir:b},223),FULL-b.drop.value);
    near(surfaceLevel({reservoir:b},125),level(125));
  }
  b.set(cycleLength);near(b.displaced,0);
  assert.equal(stageWeight(164),0);assert.equal(stageWeight(191),1);
});
test('Reservoir alters only the flooded interior. Dry banks and river keep their original elevation',()=>{
  for(let z=120;z<300;z+=2){
    for(const side of [-1,1]){
      const x=center(z)+side*(width(z)+3);
      near(lakeBed(x,z),ground(x,z));
    }
    if(z<=181||z>=271)near(lakeBed(0,z),ground(0,z));
  }
});
test('Every shot is finite, clear of the water and has a defined view direction',()=>{
  const b=createReservoir();b.attach(box());
  for(let i=0;i<=1500;i++){
    const t=i/60;b.set(t);
    const hero={x:-13+.95*t,z:144+1.055*t};
    for(const wide of [false,true]){
      const drain=revealTrack(t,b.level,wide),race=raceTrack(t,hero,wide);
      assert.ok(drain[1]>b.level&&race[1]>level(hero.z));
      for(const pose of [drain,race]){
        assert.ok(pose.every(Number.isFinite));
        const [x,y,z,a,c,d,fov]=pose;
        assert.ok(fov>20&&fov<80);
        assert.ok(Math.hypot(x-a,y-c,z-d)>.1);
      }
    }
  }
});
