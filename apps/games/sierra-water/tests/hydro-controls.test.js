import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHydro} from '../src/hydro.js';
import {center} from '../src/world.js';

const tick=1/8;

function sameRiver(a,b){
  assert.deepEqual(a.grid,b.grid);
  assert.deepEqual(a.stats,b.stats);
  assert.deepEqual(a.grains,b.grains);
  assert.deepEqual(a.flood.rise,b.flood.rise);
  assert.equal(a.bedRevision,b.bedRevision);
}

test('A control edit landing on a tick matches an explicit paused preview, including waves',()=>{
  const direct=createHydro(),preview=createHydro();
  for(const s of [direct,preview])s.release();
  for(let i=0;i<8;i++){
    if(i===2){
      for(const s of [direct,preview]){
        s.disturb(center(-45),-45);
        s.stir(11,164);
      }
    }
    const change={flow:i%2?2.5:.35,sediment:(i%3)*1.5,speed:2,erosion:i!==5};
    const dt=i%2?tick-.011:.011;
    direct.update(dt,change);
    preview.update(0,change);
    preview.update(dt,change);
    sameRiver(direct,preview);
    assert.equal(direct.revision,preview.revision);
  }
  // Multiple supply edits between bed updates must still refresh the load.
  const before=direct.grid.turbidity.slice();
  for(const sediment of [0,1.5,3]){
    const p={flow:2.5,sediment};
    direct.update(0,p);
    preview.update(0,{...p,flow:1}); // force a fresh momentum solve
    preview.update(0,p);
    sameRiver(direct,preview);
    if(!sediment)assert.notDeepEqual(direct.grid.turbidity,before);
  }
});

test('Consecutive slider edits suppress stale forecasts and resume on the first stable frame',()=>{
  const client=createHydro(),remote=createHydro(),local=createHydro();
  let packet=null,requests=0;
  const port={
    postMessage(p,transfer){
      assert.equal(packet,null);
      packet=structuredClone(p,{transfer});
      requests++;
    },
    terminate(){}
  };
  client.background(port);
  function deliver(){
    assert.ok(packet);
    remote.runForecast(packet);
    const data=structuredClone(packet,{transfer:[packet.buffer]});
    packet=null;
    port.onmessage({data});
  }
  for(const key of ['flow','sediment','speed']){
    client.reset();
    local.reset();
    const prepared=client.work.prepared;
    requests=0;
    const params={};
    for(let i=0;i<12;i++){
      if(i<8)params[key]=1+(i+1)*.1;
      client.update(tick/4,params);
      local.update(tick/4,params);
      if(i===(key==='flow'?4:0))deliver(); // also test a late reply during a drag
      if(i<8)assert.equal(requests,1);
      if(i===8){assert.equal(requests,2);deliver();}
      sameRiver(client,local);
    }
    assert.equal(client.work.prepared,prepared+1);
    deliver();
  }
});

test('Bed revision follows committed exchange and reset independently of the day counter',()=>{
  const s=createHydro(),steady={speed:0};
  let version=s.bedRevision;
  s.release();
  s.disturb(11,164);
  s.update(tick,steady);
  assert.equal(s.bedRevision,version);
  assert.ok(s.stir(11,164));
  s.update(tick/2,steady);
  assert.equal(s.bedRevision,version);
  s.update(tick/2,steady);
  assert.ok(s.stats.suspended>0);
  assert.equal(s.bedRevision,++version);
  s.update(tick,steady);
  assert.ok(s.stats.deposited>0);
  assert.equal(s.stats.days,0);
  assert.equal(s.bedRevision,++version);
  s.update(tick,{erosion:false});
  assert.equal(s.bedRevision,version);
  s.update(tick);
  assert.equal(s.bedRevision,++version); // bed and parcels in one commit
  s.reset();
  assert.equal(s.bedRevision,++version);
  assert.equal(s.stats.days,0);
});
