import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Worker} from 'node:worker_threads';
import {createHydro} from '../src/hydro.js';
import {createGrainExchange,createStrata} from '../src/strata.js';
import {createBedload,mobility,reference} from '../src/bedload.js';
import {center} from '../src/world.js';

const close=(x,y,eps=1e-11)=>assert.ok(Math.abs(x-y)<=eps,x+' vs '+y);

test('Laboratory curve and two-fraction surface reference recover their limits',()=>{
  const Ds=.00046,Dg=.015;
  const [,s0,g0]=reference(0,Ds,Dg,[]);
  close(s0,g0);
  close(g0,1650*9.81*Dg*.035);
  const [,s1,g1]=reference(.2,Ds,Dg,[]);
  close(g1,3.025,5e-4);close(s1,.9713,5e-5);
  assert.ok(g1>s1);
  close(mobility(0),0);close(mobility(1),.002);
  close(mobility(.5),.002*.5**7.5);
  close(mobility(10),70*(1-.9079879965604887/10**.25)**4.5);
  let v=0;
  for(let i=1;i<=10000;i++){
    const m=mobility(i*.0003);
    assert.ok(m>v&&m<70);
    v=m;
  }
});

function fixture({layered=false,room=.05,block='',nz=2}={}){
  const nx=2,N=nx*nz;
  const field=(n=N,x=0)=>new Float64Array(n).fill(x);
  const grid={nx,nz,erosion:field(),depth:field(N,1),sand:field(),gravel:field()};
  grid.sand[0]=1;grid.gravel[1]=1;
  const store=[field(),field(),field()];
  store[1][0]=.1;store[2][1]=.1;
  for(let k=2;k<N;k++)store[0][k]=.1;
  const psi=field(nz*3),dx=field(nz,1);
  dx[0]=2;
  for(let j=0;j<nz;j++)psi.set([0,j?.75:.4,1],j*3);
  const grains=[0,1,2].map(()=>({rolled:0}));
  const inputs={grid,dx,dz:1,psi,store,grains,cover:field(),bottom:field(N,1),falls:field(nz),
    thickness:field(N,.1),ceiling:field(N,1),waterCapacity:[],
    sizes:[0,.00046,.015],settling:[.001,.065,.567],capacity:[0,1.6e-6,.52e-6]};
  inputs.ceiling[2]=room;
  if(block==='rock')inputs.cover[2]=1;
  if(block==='dry')grid.depth[2]=0;
  if(block==='uphill')inputs.bottom[2]=.1;
  if(block==='falls')inputs.falls[1]=1;
  const layers=layered?createStrata(inputs):null;
  layers?.reset();
  const rolling=createBedload(inputs);
  const stages=field(nz);
  const advance=()=>{
    for(let j=0;j<nz;j++){
      for(let i=0;i<2;i++)rolling.reserve(j,i,.6,20,.6,1,1e10,layers);
      rolling.route(j,stages,layers,()=>{});
    }
  };
  return {...inputs,layers,advance};
}

test('Two donors share room by volume across unequal cell areas and unequal flow overlaps',()=>{
  for(const layered of [false,true]){
    const {advance,store,grains,layers}=fixture({layered});
    const max=layered?.09:.1;
    const accepted=.05/(max+max*.35/.6);
    advance();
    const a=max*accepted,b=max*.35/.6*accepted,c=max*.25/.6;
    close(store[1][2],a);close(store[2][2],b);
    close(store[1][2]+store[2][2],.05);
    close(store[2][3],c);
    close(grains[1].rolled,a);close(grains[2].rolled,b+c);
    close(store[1][0],.1-a/2);close(store[2][1],.1-(b+c)/2);
    close(grains[0].rolled,0);
    if(layered){
      for(let k=0;k<4;k++)for(let g=0;g<3;g++){
        assert(layers.active[g][k]>=0);
        assert(layers.upper[g][k]>=layers.active[g][k]);
        assert(store[g][k]>=layers.upper[g][k]);
      }
    }
  }
});

test('A thin gravel patch can roll only half its initial and surviving stock',()=>{
  // One square metre per cell. Half of the water load settles and half
  // the gravel capacity is reserved for the near-bed route. At shear 13
  // times threshold the water route has mobility 1/2, giving a potential
  // thickness loss of 0.0065 m in one tick before footprint limits.
  const h=.003,seconds=1e5,loss=.0065,cover=.015/(1.5*.65);
  const pair=(a=0,b=a)=>Float64Array.of(a,b);
  for(const layered of [false,true])for(const feed of [0,1.3e-7]){
    const grid={nx:1,nz:2,depth:pair(1),erosion:pair(),sand:pair(),gravel:pair(1,0)};
    const store=[pair(),pair(),pair(h,0)],load=[pair(),pair(),pair()];
    const grains=store.map(()=>({rolled:0,eroded:0,deposited:0}));
    const inputs={grid,store,grains,dx:pair(1),dz:1,psi:[0,1,0,1],falls:pair(),
      bottom:pair(1),cover:pair(),thickness:pair(h,0),ceiling:pair(1),threshold:[1,1,1],
      settling:[0,0,Math.LN2],sizes:[0,.00046,.015],capacity:[0,0,.52e-6],waterCapacity:[0,0,0]};
    const mixture={...inputs,capacity:inputs.waterCapacity};
    const layers=layered?createStrata(mixture):null;
    layers?.reset();
    const transport=layers?.transport??createGrainExchange(mixture);
    const rolling=createBedload(inputs);
    rolling.reserve(0,0,1,13,0,1,seconds,layers);
    transport(0,1,seconds,1,13,0,1,[0,0,feed],1,load,false,rolling.contact);
    // Below one grain of cover the implicit end fraction is linear.
    const after=(h-.5*h*h/cover+.5*feed*seconds)/(1+(loss-.5*h)/cover);
    assert(after<cover&&(feed?after>h:after<h));
    close(store[2][0],after);
    grid.erosion[0]=after-h;
    rolling.reserve(1,0,1,13,0,1,seconds,layers);
    rolling.route(1,[0,0],layers,()=>{});
    const moved=.5*Math.min(h,after);
    close(grains[2].rolled,moved);
    close(store[2][0],after-moved);close(store[2][1],moved);
    close(store[2][0]+store[2][1]+seconds*load[2][0],h+seconds*feed);
  }
});

test('A blocked face cannot debit a donor. A new deposit cannot travel a second row inside a tick',()=>{
  for(const block of ['','rock','dry','falls','uphill']){
    const {advance,store,grains}=fixture({room:block?.05:0,block,nz:3});
    advance();
    close(store[1][0],.1);close(grains[1].rolled,0);
    close(store[2][2],0);
    close(store[2][3],block==='falls'?0:.1*.25/.6);
    close(store[1][4]+store[2][4]+store[1][5]+store[2][5],0);
  }
});

test('Frozen, zero-day and preview paths leave the bed and bedload ledger unchanged',()=>{
  const sim=createHydro({bedload:true,strata:true});
  assert.equal(sim.bedload,true);
  const init=sim.grid.erosion.slice();
  for(const flow of [.35,2.5,1]){
    for(const sediment of [3,0,1]){
      sim.update(0,{flow,sediment,speed:30});
      sim.update(.125,{flow,sediment,speed:0});
      sim.update(.125,{flow,sediment,speed:30,erosion:false});
    }
  }
  assert.deepEqual(sim.grid.erosion,init);
  assert.equal(sim.stats.rolled,0);
  sim.update(.125,{flow:1.5,speed:30});
  assert(sim.stats.rolled>0);
  assert.equal(sim.grains[0].rolled,0);
  assert.equal(sim.grains[1].rolled+sim.grains[2].rolled,sim.stats.rolled);
  for(const g of sim.grains)close(g.imported+g.eroded,g.exported+g.deposited+g.suspended,1e-8);
  sim.reset();
  assert(sim.bedload);
  assert.deepEqual(sim.grid.erosion,init);
  assert.equal(sim.stats.rolled,0);
});

test('Production forecast and checkpoint reproduce synchronous bedload with no new transferable arrays',async t=>{
  const entry=new URL('../src/bed.worker.js',import.meta.url).href;
  const text="import {parentPort} from 'node:worker_threads';"+
    "selfShim(); function selfShim(){globalThis.self={postMessage:(d,t)=>parentPort.postMessage(d,t)}}"+
    "await import("+JSON.stringify(entry)+");parentPort.on('message',data=>self.onmessage({data}));";
  const worker=new Worker(new URL('data:text/javascript,'+encodeURIComponent(text)));
  t.after(()=>worker.terminate());
  let packet=null;
  const port={
    postMessage(p,list){
      assert(!packet);
      packet=structuredClone(p,{transfer:list});
      assert(packet.bedload);
      assert.equal(packet.buffer.byteLength,44*460*(12*4+(packet.strata?9:3)*8)+2*460*8+packet.phases.byteLength);
    },
    terminate(){assert.fail('Worker disabled');}
  };
  async function deliver(){
    assert(packet);
    const m=once(worker,'message');
    worker.postMessage(packet,[packet.buffer]);
    packet=null;
    port.onmessage({data:(await m)[0]});
  }
  const direct=createHydro({bedload:true}),workerBacked=createHydro({bedload:true});
  workerBacked.background(port);
  const q={flow:1.7,speed:10};
  const both=fn=>[direct,workerBacked].forEach(fn);
  const check=()=>{
    assert.deepEqual(workerBacked.stats,direct.stats);
    assert.deepEqual(workerBacked.grains,direct.grains);
    assert.deepEqual(workerBacked.grid,direct.grid);
  };
  both(s=>s.update(0,q));
  await deliver();
  both(s=>s.update(.125,q));check();
  const restore=[direct,workerBacked].map(s=>s.checkpoint());
  let expected;
  for(let trial=0;trial<2;trial++){
    both(s=>{s.reset({strata:true});s.update(0,q);s.release()});
    await deliver(); // Late mixed reply
    await deliver();
    both(s=>{s.stir(center(34),34,2,0,1,true);s.update(.125,q)});check();
    restore.forEach(f=>f());check();
    await deliver(); // Late layered reply
    await deliver();
    both(s=>s.update(.125,q));check();
    if(expected)assert.deepEqual(direct.stats,expected);
    expected={...direct.stats};
  }
  assert.equal(workerBacked.work.prepared,5);
});
