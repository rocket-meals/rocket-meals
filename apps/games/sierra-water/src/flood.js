// Positive excess flow carried on top of the steady hydraulic solution.
// The channel stores B * rise * dz per section. Overbank cells in The
// Narrows store additional event water and exchange it in both directions.
// The rating is independent of base discharge, so changing the steady river
// cannot create or remove event water. Channel routing is downstream only.
import {FloodBanks,bankFirst,bankRows,bankSignal} from './flood-bank.js';
import {FloodPlain,maxSide} from './flood-plain.js';
import {ZMIN,ZMAX,width,smooth} from './world.js';

const dz=1, n=(ZMAX-ZMIN)/dz, tick=1/8;
const section=j=>ZMIN+(j+.5)*dz;
const sourceZ=-49, halfSpan=8, start=(sourceZ-halfSpan-ZMIN)/dz;
const peak=75, climb=6, recession=34, duration=climb+recession;
const volume=peak*duration/2;
// Illustrative river section for the reference rating. A 24 m wide
// rectangular channel at depth 1.25 m, Manning n = .030 and grade .006
// gives Q = B H^(5/3) sqrt(S)/n ≈ 90 m³/s. Hold this reference rating
// through the sill. Narrower cells store less per unit rise, so the wave
// travels faster there. The lake uses an effective 3 m long-wave depth.
const qRef=90, hRef=1.25, power=5/3, lakeSpeed=Math.sqrt(9.81*3);
const field=()=>new Float64Array(n);
const area=field(), tributary=field(), river=field(), lake=field();

// Integrate a raised-cosine lateral inflow over the length of each 1 m row.
// Its support straddles the tributary, avoiding a step in head at the inlet.
function sourceFraction(z) {
  const u=(z-sourceZ)/halfSpan;
  if(u<=-1)return 0;
  if(u>=1)return 1;
  return .5*(1+u+Math.sin(Math.PI*u)/Math.PI);
}

// Wide-channel Manning Q proportional to depth^(5/3) at a reference
// operating point, minus the reference flow. In the widening lake, blend
// into the outgoing long-wave relation dQ = B * sqrt(g H) * d(stage).
// expm1/log1p retain relative precision as the hydrograph recedes.
function rate(j,h) {
  return river[j]*Math.expm1(power*Math.log1p(h/hRef))+lake[j]*h;
}

let maxSpeed=0;
for(let j=start;j<n;j++) {
  const z=section(j), b=2*width(z), mix=smooth(150,185,z);
  area[j]=b*dz;
  tributary[j]=sourceFraction(z+dz/2)-sourceFraction(z-dz/2);
  river[j]=(1-mix)*qRef;
  lake[j]=mix*b*lakeSpeed;
  // Bracket the prescribed peak and bound dQ/dA by convexity. Allow
  // extra drain on the banked reach. With zero lateral inlet velocity,
  // each face can remove at most h * signal / 2 per metre per second.
  // The full-release test checks these bounds including return flow.
  let upper=.625;
  while(rate(j,upper)<peak)upper*=2;
  const slope=river[j]*power/hRef*(1+upper/hRef)**(power-1)+lake[j];
  const side=j>=bankFirst&&j<bankFirst+bankRows?bankSignal*maxSide*dz:0;
  maxSpeed=Math.max(maxSpeed,(slope+side)/b);
}

// Cumulative volume under a cubic smoothstep rise and mirrored recession.
// Difference consecutive values to inject the exact substep volume.
const integral=u=>u*u*u*(1-.5*u);
function cumulative(t) {
  if(t>=duration)return volume;
  if(t<climb)return peak*climb*integral(t/climb);
  return volume-peak*recession*integral((duration-t)/recession);
}

// The optional subdivision count permits time refinement at the same
// spatial resolution. All callers see one hydraulic tick per step().
export function createFlood({substeps=2,banks=true}={}) {
  const dt=tick/substeps;
  if(!Number.isSafeInteger(substeps)||substeps<1||dt*maxSpeed/dz>1)
    throw new RangeError('Flood substeps must satisfy the Courant limit');
  const rise=field(), excess=field();
  const bank=!banks?null:banks==='strips'?new FloodBanks():new FloodPlain();
  const flood={rise,excess,banks:bank,active:false,elapsed:0,peakZ:sourceZ,maxRise:0,
    narrowsExcess:0,injected:0,stored:0,exported:0,release,step,copyFrom,reset};

  function reset() {
    rise.fill(0);
    excess.fill(0);
    bank?.reset();
    flood.active=false;
    flood.narrowsExcess=0;
    flood.peakZ=sourceZ;
    flood.elapsed=flood.maxRise=flood.injected=flood.stored=flood.exported=0;
  }
  function release() {
    if(flood.active)return false;
    reset();
    flood.active=true;
    return true;
  }
  function copyFrom(other) {
    if(bank?.constructor!==other.banks?.constructor)throw new RangeError('Incompatible flood profiles');
    if(bank)bank.copyFrom(other.banks);
    rise.set(other.rise);
    excess.set(other.excess);
    flood.active=other.active;
    flood.narrowsExcess=other.narrowsExcess;
    flood.elapsed=other.elapsed;
    flood.peakZ=other.peakZ;
    flood.maxRise=other.maxRise;
    flood.injected=other.injected;
    flood.stored=other.stored;
    flood.exported=other.exported;
    return flood;
  }
  function step() {
    if(!flood.active)return;
    if(bank){
      bank.previous.set(bank.depth);
      bank.priorVelocity.set(bank.velocity);
      if(bank.downstream)bank.priorDownstream.set(bank.downstream);
    }
    // Capture the same integrated face flux that enters the bank reach.
    // The excess at bankFirst is its first cell's outflow, after storage
    // and side exchange. The local pressure tile starts one face earlier.
    let incomingNarrows=0;
    for(let k=1;k<=substeps;k++) {
      incomingNarrows+=excess[bankFirst-1];
      const next=cumulative(flood.elapsed+k*dt);
      const added=next-flood.injected;
      flood.injected=next;
      bank?.advance(dt,rise);
      let incoming=0;
      for(let j=start;j<n;j++) {
        // Positive characteristic speeds make the Godunov face flux
        // the left cell's rating. Use that same flux in both neighbours.
        const outgoing=excess[j];
        const exchange=bank&&j>=bankFirst&&j<bankFirst+bankRows?bank.exchange[j-bankFirst]:0;
        const h=rise[j]+((incoming-outgoing)*dt+tributary[j]*added-exchange)/area[j];
        rise[j]=h;
        excess[j]=rate(j,h);
        incoming=outgoing;
      }
      flood.exported+=incoming*dt;
    }
    flood.narrowsExcess=incomingNarrows/substeps;
    flood.elapsed+=tick;
    let held=0, high=0, q=0, crest=start;
    for(let j=start;j<n;j++) {
      held+=area[j]*rise[j];
      if(rise[j]>high)high=rise[j];
      if(excess[j]>=q){q=excess[j];crest=j;}
    }
    held+=bank?.stored??0;
    flood.stored=held;
    flood.maxRise=high;
    flood.peakZ=section(crest);
    // Finish only after the open boundary has passed all but a microscopic
    // residual. Include it in the outlet budget and restore exact rest.
    if(flood.elapsed>=duration && held<1e-10) {
      flood.exported+=held;
      flood.active=false;
      flood.narrowsExcess=0;
      flood.stored=flood.maxRise=0;
      rise.fill(0);
      excess.fill(0);
      bank?.finish();
    }
  }
  return flood;
}
