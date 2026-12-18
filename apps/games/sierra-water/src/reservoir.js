import {vortexState} from './vortex-flow.js';
// A flooded glacial valley. The former river hugs the east side of the
// settlement. All measurements and shoreline intersections use metres.
import {ground,level,center,width,smooth,noise,clamp} from './world.js';

export const FULL=level(230);
export const MAX_DROP=15.42;
export const drawSpan=[1,12,16,22.5];
export const cycleLength=23;
export const stageWeight=z=>smooth(164,191,z);
export function riverAxis(z){
  return 6+18.9*smooth(181,218,z)-10*smooth(243,272,z)
    +2.35*Math.sin(.127*(z-185))+.71*Math.sin(.294*z);
}
export function lakeBed(x,z,original=ground(x,z)){
  if(z<=181||z>=271)return original;
  const inner=width(z)-Math.abs(x-center(z));
  if(inner<1.2)return original;
  const variation=noise(x*.095,z*.131);
  const ribs=noise(x*.177,z*.209+11);
  const delta=1.32*variation+.62*ribs+.24*noise(x*.9,z*.73);
  const approach=smooth(182,208,z+delta);
  const outer=smooth(1.4,22,inner+delta);
  const back=1-smooth(248,270,z+delta);
  const dale=approach*outer*back;
  // Raised benches on the alluvial fan seat the cottages and chapel.
  const mesa=smooth(6,26,inner)*(1-smooth(252,266,z));
  const crags=(1-mesa)*.9*variation;
  const terrace=.40*noise(x*.077+21,z*.08)+.17*variation+.062*ribs+.043*noise(x*.6,z*.9);
  const thalweg=x-riverAxis(z);
  // Widen the outside bend where the coarsest bed triangles span 11 m.
  // Both ends of that span need to lie below the final water level.
  const bend=1-smooth(1.5,6.7,Math.abs(z-235.5));
  const trench=3.94*Math.exp(-Math.pow(thalweg/(3.24+.62*variation+2.82*bend),2));
  const toe=1.72*Math.exp(-Math.pow((x-26)/8.3,2))*(1-smooth(20,34,Math.abs(z-228)));
  const d=13.53+terrace+crags+trench+toe+.26*Math.cos(.158*z-.05*x);
  const basin=original+Math.min(0,FULL-d-original)*dale;
  // The exposed granite on either shore sits on a shallow rock bench,
  // which falls away before reaching the old river or the landing.
  const bench=12.1+1.5*smooth(22,37,Math.abs(x))+7.9*smooth(37,52,-x)+.75*delta;
  const flank=smooth(189,200,z)*(1-smooth(232,250,z))*smooth(1.2,6,inner)
    *smooth(15,25,Math.abs(x))*(1-smooth(bench,bench+12,inner));
  const y=basin+Math.max(0,FULL-1.58+.58*variation+.31*ribs-basin)*flank;
  if(z<=244)return y;
  // Beyond the last houses the moraine climbs to a shallow, broken
  // shoulder supporting the granite outcrops. Keep a notch in the sill
  // where the old channel entered, and let the far arm resume behind it.
  const channel=1-smooth(2.3,9.5,Math.abs(thalweg));
  const village=1-smooth(11,20,Math.abs(x-2));
  const fold=delta+1.35*Math.sin(.16*x+.03*z)+1.42*ribs-1.65*channel;
  const apron=smooth(244,247,z-3.4*village)*smooth(245,255,z+fold-2.3*village)*(1-smooth(264,271,z));
  const shelf=FULL-1.24+.54*variation+.32*ribs-1.92*channel;
  return y+Math.max(0,shelf-y)*apron;
}

// Integral of the positive part of a linear depth over a triangle,
// divided by its plan area. Where one corner is wet the footprint is a
// similar triangle and its two linear scale factors multiply. With two
// wet corners, subtract the (negative) dry cap from the full integral.
export function wetTriangle(a,b,c){
  if(a>b){const t=b;b=a;a=t}
  if(b>c){const t=c;c=b;b=t}
  if(a>b){const t=b;b=a;a=t}
  if(c<=0)return 0;
  if(a>=0)return (a+b+c)/3;
  if(b<=0)return c*c*c/((c-a)*(c-b)*3);
  return (a+b+c-a*a*a/((b-a)*(c-a)))/3;
}

// Conservative level-pool storage, evaluated once from the same triangle
// mesh the GPU draws. Partial wet cells are included. Upstream of the
// station at z=191 the creek remains a separately supplied boundary.
export function measureBasin(geometry,bins=384){
  const p=geometry.attributes.position,idx=geometry.index.array;
  const store=new Float64Array(bins+1);
  const step=MAX_DROP/bins;
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    const u=p.getZ(a),v=p.getZ(b),w=p.getZ(c);
    if((u+v+w)/3<191||Math.min(u,v,w)>328)continue;
    const d0=FULL-p.getY(a),d1=FULL-p.getY(b),d2=FULL-p.getY(c);
    const top=Math.max(d0,d1,d2);
    if(top<=0)continue;
    const area=.5*Math.abs((p.getX(b)-p.getX(a))*(w-u)-(p.getX(c)-p.getX(a))*(v-u));
    const limit=Math.min(bins,Math.ceil(top/step));
    for(let j=0;j<=limit;j++){
      const h=j*step;
      store[j]+=area*wetTriangle(d0-h,d1-h,d2-h);
    }
  }
  if(!(store[0]>store[bins]&&store[bins]>=0))throw Error('Empty reservoir cross-section');
  // The exposed outlet follows Q = Cd A sqrt(2gH). Integrate dt=dV/Q
  // along the storage curve. This is a time lapse of hours, not a claim
  // that the original mountain stream can refill the lake in six seconds.
  const drain=new Float64Array(store.length);
  const outletArea=1.7, Cd=.63;
  for(let i=1;i<=bins;i++){
    const head=MAX_DROP+.6-(i-.5)*step;
    drain[i]=drain[i-1]+(store[i-1]-store[i])/(Cd*outletArea*Math.sqrt(19.62*head));
  }
  function interpolate(table,j){
    const lo=Math.min(Math.floor(j),bins-1);
    return table[lo]+(table[lo+1]-table[lo])*(j-lo);
  }
  function indexOf(table,x){
    const increasing=table[bins]>table[0];
    let lo=0,hi=bins;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if((table[mid]<x)===increasing)lo=mid;
      else hi=mid;
    }
    return lo+clamp((x-table[lo])/(table[hi]-table[lo]||1),0,1);
  }
  const capacity=store[0],remaining=store[bins],seconds=drain[bins];
  return {capacity,remaining,seconds,
    amount:drop=>interpolate(store,clamp(drop/step,0,bins)),
    drainAt:f=>indexOf(drain,seconds*clamp(f,0,1))*step,
    fillAt:f=>indexOf(store,remaining+(capacity-remaining)*clamp(f,0,1))*step};
}

// Ease the gate on its way in and out without changing total mass.
function gateTime(f){
  const r=.105;
  return (f<r?.5*f*f/r:f>1-r?1-r-.5*(1-f)*(1-f)/r:f-.5*r)/(1-r);
}
export function createReservoir(){
  const drop={value:0};
  let table;
  const state={bed:lakeBed,drop,limit:MAX_DROP,swirl:vortexState(0,0),
    attach(geometry){table=measureBasin(geometry)},
    get table(){return table},
    get level(){return FULL-drop.value},
    get displaced(){return table?table.capacity-table.amount(drop.value):0},
    offsetAt(z){return -drop.value*stageWeight(z)},
    sample(time){
      const [open,empty,fill,close]=drawSpan;
      if(time<=open||time>=close)return 0;
      if(time<empty)return table.drainAt(gateTime((time-open)/(empty-open)));
      if(time<=fill)return MAX_DROP;
      return table.fillAt(gateTime((time-fill)/(close-fill)));
    },
    set(time){drop.value=state.sample(time);vortexState(time,drop.value,state.swirl);return drop.value}
  };
  return state;
}

// The physical drain curve is nonlinear. The manual control always maps
// left to low water and right to the spillway, including during refill.
export function levelTime(fraction,dropFraction){
  if(fraction>=1)return drawSpan[0];
  if(fraction<=0)return drawSpan[1];
  let low=drawSpan[0],high=drawSpan[1];
  for(let i=0;i<20;i++){
    const t=(low+high)/2;
    if(dropFraction(t)<1-fraction)low=t;else high=t;
  }
  return (low+high)/2;
}
