// Optional near-camera samples of actual downstream gravel transfers.
// The transport solver is the sole owner of volume. A visual sample can
// never spend stock, affect a forecast, or move between two rejected cells.
import {center,width,ZMIN} from './world.js';

const maxPerTick=32,stride=8,frames=26;
const pebble=Math.PI/6*.015**3;
const buffer=()=>new Float32Array(maxPerTick*stride);
export function hash(x){
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return ((x^(x>>>16))>>>0)/4294967296;
}

// Return a compact observation request for the worker or local solver.
// A hidden camera sends no window. Keep the committed history independent
// of the reusable worker packet, even when a checkpoint is restored twice.
export function createBedTracks(){
  let x,z,time=0,serial=0;
  const history=Array.from({length:frames},()=>({at:0,count:0,data:buffer()}));
  function reset(){
    for(const f of history)f.count=0;
    time=serial=0;
  }
  function focus(px,pz){x=px;z=pz;}
  function request(days,old){
    if(!(days>0)||x===undefined)return;
    const packet=old??{data:buffer()};
    packet.count=0;
    packet.x=x;packet.z=z;
    packet.stamp=serial+1;
    // Thin the equivalent number of 15 mm grains by 100. Above one
    // model day per second, sample the flux at that nominal clock.
    // The particles never race across the frame at the erosion speed.
    packet.scale=.65/(100*pebble*Math.max(1,8*days));
    return packet;
  }
  function commit(packet){
    if(!packet)return;
    const f=history[serial%frames];
    f.at=time;f.count=packet.count;
    f.data.set(packet.data.subarray(0,f.count*stride));
    serial++;
  }
  function checkpoint(){
    const savedTime=time,savedSerial=serial,px=x,pz=z;
    const rows=history.map(f=>({at:f.at,count:f.count,data:f.data.slice(0,stride*f.count)}));
    return ()=>{
      time=savedTime;serial=savedSerial;x=px;z=pz;
      for(let i=0;i<frames;i++){
        const f=history[i],p=rows[i];
        f.at=p.at;f.count=p.count;f.data.set(p.data);
      }
    };
  }
  return {history,focus,request,commit,checkpoint,reset,advance(dt){time+=dt;},
    get time(){return time;},get serial(){return serial;}};
}

// r and i are donor and receiver columns. Sample a shared cumulative
// discharge coordinate so both endpoints lie on the accepted streamtube.
export function recordGravel(p,grid,psi,j,r,i,g,receiving){
  if(!(g>0))return;
  const {nx,vx,vz}=grid;
  const src=(j-1)*nx+r,dst=j*nx+i;
  const key=src*64+i,noise=hash(key);
  const n=Math.min(2.25,g*p.scale);
  const q=noise+p.stamp*.61803398875;
  if(n<=q-Math.floor(q))return;
  const a=(j-1)*(nx+1)+r,b=receiving?i:j*(nx+1)+i,to=receiving??psi;
  const left=Math.max(psi[a],to[b]),right=Math.min(psi[a+1],to[b+1]);
  if(!(right>left))return;
  for(let k=q-Math.floor(q);k<n;k++){
    const id=(key^Math.imul(p.stamp,0x9e3779b1)^Math.imul(k|0,0x63d83595))|0;
    const u=left+(right-left)*hash(id+1);
    const A=r+(u-psi[a])/(psi[a+1]-psi[a]);
    const B=i+(u-to[b])/(to[b+1]-to[b]);
    // Randomize the longitudinal offset within each cell while keeping
    // both samples on their respective mapped columns.
    const z=ZMIN+j-.5+.74*(hash(id+2)-.5);
    const X=center(z)+width(z)*(2*A/nx-1);
    const Y=center(z+1)+width(z+1)*(2*B/nx-1);
    const d2=(p.x-.5*(X+Y))**2+(p.z-z-.5)**2;
    if(d2>10.24||Math.abs(Y-X)>2.65)continue;
    const data=p.data;
    let off=p.count*stride;
    if(p.count===maxPerTick){
      // Preserve the closest transfers when an intense, wide front
      // needs more slots than a single packet is allowed to carry.
      off=0;
      for(let j=stride;j<data.length;j+=stride)if(data[j+7]>data[off+7])off=j;
      if(d2>=data[off+7])continue;
    }else p.count++;
    data[off]=X;data[off+1]=z;data[off+2]=Y;
    data[off+3]=.5*Math.hypot(vx[src]+vx[dst],vz[src]+vz[dst]);
    data[off+4]=hash(id+3);
    data[off+5]=key;data[off+6]=g;data[off+7]=d2;
  }
}
