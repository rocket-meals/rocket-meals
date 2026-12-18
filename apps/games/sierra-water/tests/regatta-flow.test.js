import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRegatta} from '../src/regatta-flow.js';
import {createHydro} from '../src/hydro.js';
import {center,width,level,rocks} from '../src/world.js';

const settings={flow:.5,erosion:false};
function river(){
  const sim=createHydro({narrows:'table'});
  sim.flowHistory();
  sim.update(0,settings);
  return sim;
}

test('A thousand independently drifting folds round the bend and cross the gate in order',()=>{
  const sim=river(),race=createRegatta(sim);
  const red=race.boats[0];
  assert.equal(race.boats.length,1000);
  assert(race.boats.slice(1).every((b,i)=>b.id===i+1&&b.length<red.length));
  assert.equal(race.winner,null);
  let changes=0,previous=race.leader,grounded=false;
  for(let i=0;i<660;i++){
    const x=red.x,z=red.z;
    sim.update(1/30,settings);
    race.update(1/30);
    assert(Math.hypot(red.x-x,red.z-z)<.12);
    if(race.leader!==previous)changes++;
    previous=race.leader;
    if(i%15!==0)continue;
    for(const b of race.boats){
      assert(Math.abs(b.x-center(b.z))<width(b.z),'boat escaped a bank');
      assert(Number.isFinite(b.yaw+b.pitch+b.roll+b.vx+b.vz));
      if(b.grounded)grounded=true;
    }
  }
  const order=race.boats.filter(b=>b.rank).sort((a,b)=>a.finishTime-b.finishTime);
  assert(grounded&&race.boats.some(b=>b.capsized));
  assert(changes>=2);
  assert.equal(race.time,22);
  assert.equal(order.length,race.finished);
  assert(order.length>20&&order.length<200);
  assert.equal(race.winner,order[0]);
  assert(red.finishTime>18&&red.finishTime<21&&race.heroRank<=10);
  assert.equal(red.rank,race.heroRank);
  for(const [i,b] of order.entries())assert.equal(b.rank,i+1);
});

test('The same field and release replay exactly, but changing the chosen lane changes the result',()=>{
  const sim=river(),race=createRegatta(sim,{count:64});
  const red=race.boats[0];
  race.update(22);
  const end=structuredClone(race.boats);
  race.reset();
  assert.equal(race.time,0);
  assert.equal(race.finished,0);
  assert.equal(red,race.boats[0]);
  assert.equal(red.finishTime,null);
  for(let i=1;i<=22*48;i++){
    const timestamp=i/48;
    race.update(timestamp-race.time-race.fraction);
    assert(Math.abs(race.time+race.fraction-timestamp)<1e-10);
  }
  assert.deepEqual(race.boats,end);
  const other=createRegatta(sim,{count:64,redX:-15});
  other.update(22);
  assert(other.boats[0].rank>1);
  assert.notEqual(other.boats[0].rank,red.rank);
});

const still={
  sample(x,z,out){
    out.vx=out.vz=out.turbulence=out.wave=0;
    out.depth=1;
  }
};

test('Off-centre impacts transfer both forward momentum and rotation',()=>{
  const race=createRegatta(still,{count:2,wind:0});
  const [a,b]=race.boats;
  Object.assign(a,{x:-9,z:147,vx:1,yaw:0});
  Object.assign(b,{x:a.x+a.r+b.r,z:a.z+.15,yaw:0});
  race.update(1/60);
  // Drag is applied before the collision. The remaining x momentum
  // must be transferred between the hulls, irrespective of their mass.
  const before=(1-a.drag/60)/a.invMass;
  assert(Math.abs(a.vx/a.invMass+b.vx/b.invMass-before)<1e-9);
  assert(b.vx>0&&a.vx<1-a.drag/60);
  assert(Math.abs(b.spin)>.01);
  assert(b.x-a.x>a.r+b.r-.003);
});

test('The shallow crown in the middle of the reach turns an approaching hull',()=>{
  const rock=rocks.find(r=>r.x>-10&&r.x< -9&&r.z>141&&r.z<142);
  const radius=Math.max(rock.rx,rock.rz)*Math.sqrt(1-((level(rock.z)-.045-rock.y)/rock.ry)**2);
  const race=createRegatta({sample(x,z,out){
    still.sample(x,z,out);
    out.vz=1.2;
  }},{count:1,wind:0});
  const b=race.boats[0];
  Object.assign(b,{x:rock.x+.10,z:rock.z-.9,yaw:0});
  let nearest=Infinity;
  for(let i=0;i<120;i++){
    race.update(1/60);
    const x=rock.x-b.x,z=rock.z-b.z;
    const k=Math.max(-b.k,Math.min(b.k,x*b.dx+z*b.dz));
    nearest=Math.min(nearest,Math.hypot(x-k*b.dx,z-k*b.dz)-radius-b.r);
  }
  assert(nearest>-.00001&&nearest<.002);
  assert(b.z>rock.z&&Math.abs(b.x-rock.x)>.17);
});

test('A slow frame awards a close finish by bow crossing time, irrespective of array order',()=>{
  const race=createRegatta(still,{count:2,wind:0});
  for(const b of race.boats){
    b.x=2+b.id;
    b.tip=race.finishZ-(b.id?.003:.01);
    b.z=b.tip-.5*b.length;
    b.vz=1;b.yaw=0;
  }
  race.update(1/30);
  assert.equal(race.winner.id,1);
  assert.equal(race.heroRank,2);
  assert(race.winner.finishTime>0&&race.boats[0].finishTime<1/60);
  race.update(.1);
  assert.equal(race.finished,2);
});

test('With neither flow nor wind the keel remains still, and an imposed current pulls it away',()=>{
  let speed=0;
  const race=createRegatta({sample(x,z,out){
    still.sample(x,z,out);
    out.vz=speed;
  }},{count:1,wind:0});
  const b=race.boats[0],z=b.z,x=b.x;
  race.update(1);
  assert.equal(b.x,x);assert.equal(b.z,z);
  speed=1;
  race.update(1);
  assert(b.z>z+.75&&b.z<z+1.2&&b.vz>.8);
});
