// Depth-integrated, quasi-steady hydraulics and conservative graded sediment
// transport. See MODEL.md for the discretization and the two time scales.
import {ZMIN, ZMAX, LIP, TOE, center, width, level, depth, clamp, smooth, moraine,
        rapids, rocks, noise} from './world.js';
import {createShedding} from './shedding.js';
import {createRockCurrent} from './rock-current.js';
import {createNarrows} from './narrows.js';
import {applyResponse} from './narrows-response.js';
import {createPoolReach} from './pool-reach.js';
import {createFlood} from './flood.js';
import {createSuspension} from './suspension.js';
import {createBedTracks} from './bed-tracks.js';
import {createBedload} from './bedload.js';
import {createSlump} from './slump.js';
import {createCutbank} from './cutbank.js';
import {grainSizes as sizes,coverDepth} from './entrainment.js';
import {createStrata,createGrainExchange,readCore} from './strata.js';

const nx = 44, nz = 460, size = nx*nz, stride = nx+1;
const dz = (ZMAX-ZMIN) / nz, day = 86400;
const field = () => new Float32Array(size);
const station = j => ZMIN + (j+.5)*dz;
const axis = i => (2*i+1)/nx - 1;
const bell = x => Math.exp(-x*x);

// Quartz-density grains in 20 C water. Ferguson & Church (2004), C1=18, C2=1.
const settling = sizes.map(d => 1.65*9.81*d*d / (18e-6 + Math.sqrt(.75*1.65*9.81*d*d*d)));
const threshold = sizes.map((d,g) => g === 0 ? .55 : .045*1650*9.81*d);
const capacity = [48e-6, 1.6e-6, .52e-6]; // equivalent bed volume / water volume
const inlet = [11e-6, .85e-6, .07e-6];

export function createHydro({strata=false,cutbank=false,rooted=true,bedload=false,bends=false,narrows=false,plunge=false,plungeStart=null}={}) {
  const grid = {
    nx, nz, vx: field(), vz: field(), wave: field(), turbulence: field(), foam: field(),
    depth: field(), turbidity: field(), erosion: field(), silt: field(), sand: field(),
    gravel: field(), discharge: field()
  };
  const steerCurrent=createRockCurrent(rocks,grid);
  let reduced=narrows==='table';
  let reach=narrows&&!reduced?createNarrows(grid):null;
  let basin=plunge?createPoolReach(grid,plungeStart):null;
  const stats = {days: 0, eroded: 0, deposited: 0, imported: 0, exported: 0, suspended: 0, slumped: 0, rolled: 0, banked: 0};
  const grains = ['silt','sand','gravel'].map((name,g)=>({
    name, diameter:sizes[g], settling:settling[g], criticalShear:threshold[g],
    eroded:0, deposited:0, imported:0, exported:0, suspended:0, slumped:0, rolled:0, banked:0
  }));
  const flood=createFlood(),previousStage=new Float64Array(nz);
  function section(array,z) {
    const row=clamp((z-ZMIN)/dz-.5,0,nz-1);
    const j=Math.min(nz-2,row|0);
    return array[j]+(array[j+1]-array[j])*(row-j);
  }
  const rise=z=>flood.active?section(flood.rise,z):0;
  const extra=z=>flood.active?section(flood.excess,z):0;
  // Render between committed hydraulic solutions, one tick behind the
  // solver. The final draining interval retains its previous surface.
  function stageAtRow(j){
    return previousStage[j]+(flood.rise[j]-previousStage[j])*(elapsed*8);
  }
  function stage(z){
    if(!sim.surging)return 0;
    const row=clamp((z-ZMIN)/dz-.5,0,nz-1);
    const j=Math.min(nz-2,row|0),a=stageAtRow(j);
    return a+(stageAtRow(j+1)-a)*(row-j);
  }
  // Only pressure waves change between the slower hydraulic revisions.
  // Track both clocks monotonically, including across checkpoint restores.
  let flowRevision=0;
  function publishFlow(){flowRevision++;sim.revision++;}
  const sim = {grid, stats, grains, update, reset, checkpoint, sample, sampleParticle, core, disturb, flood, release,
    get narrowsMethod(){return reach?'live':reduced?'table':'base';},
    get narrows(){return reach?.budget()??null;},
    get pool(){return basin;},
    get bedload(){return !!rolling;},
    get bends(){return rolling?.bends??false;},
    get strata(){return !!layers;},
    get cutbank(){return bank;},
    // Time since a committed block broke away, in real game seconds.
    bankAge(site){return site.age+elapsed;},
    get flowRevision(){return flowRevision;},
    rise, extra, stage, stageAtRow, surging:false, revision: 0, bedRevision: 0};
  const dx = new Float32Array(nz), falls = new Float32Array(nz), riffle = new Float32Array(nz);
  const x = field(), bankSlope = field(), crossBias = field(), standing = field();
  const bottom = field(), clearance = field().fill(Infinity), cover = field();
  const wake = field(), bow = field(), ribs = field();
  const eddyX0=field(),eddyZ0=field(),bedSpeedSquared=field(),bedTurbulence=field();
  const thickness = field(), ceiling = field();
  const fractions = [grid.silt,grid.sand,grid.gravel];
  const initial = sizes.map(() => field());
  // Double precision inventories keep tiny changes at very slow time scales.
  const store = sizes.map(() => new Float64Array(size));
  const resistance = field(), psi = new Float64Array(nz*stride);
  const load = sizes.map(() => new Float64Array(size));
  const incoming = new Float64Array(3);
  let pending = 0, elapsed = 0, segmentStart = 0;
  let lastFlow = 1, lastSpeed = 1, lastSupply = 1, lastErosion = true;
  const step=1/8;
  // Only split a hydraulic tick at changes in the erosion clock. Summing
  // one product per display frame rounds differently from the worker's
  // forecast and the difference can grow as a thin deposit is reworked.
  function tickDays(){
    return lastErosion?pending+(step-segmentStart)*lastSpeed:0;
  }

  const baseWave = field(), height = field(), rate = field();
  const tempHeight = field(), tempRate = field();
  let first=nz, last=-1, waveClock=0;

  // Render between consecutive hydraulic samples, just as the surge
  // level does. Keep the faster impact field separate so it still
  // responds on contact. The bed worker needs no render history.
  let history;
  function rememberFlow(){
    history.vx.set(grid.vx);
    history.vz.set(grid.vz);
    history.baseWave.set(baseWave);
    history.turbulence.set(grid.turbulence);
    basin?.remember();
  }
  sim.flowHistory=()=>{
    if(!history){
      const data=new Float32Array(4*size);
      history={data,impact:height,vx:data.subarray(0,size),vz:data.subarray(size,2*size),
        baseWave:data.subarray(2*size,3*size),turbulence:data.subarray(3*size),
        // Outside this inclusive row range the live impact is zero.
        // first > last denotes an empty field, including after reset.
        get firstImpact(){return first},get lastImpact(){return last},
        get fraction(){return clamp(elapsed*8,0,1)}};
      rememberFlow();
    }
    return history;
  };

  // Workers forecast the slow bed exchange only. The live parcels stay
  // here, and change the same double-precision stock after each commit.
  let localBedChanged=false,layers=null;
  function refreshLocalBed(k,stage){
    localBedChanged=true;
    if(layers)refreshLayers(k,stage);
    else refreshBed(k,stage);
  }
  const bed={dx,thickness,ceiling,store,cover,refreshBed:refreshLocalBed,layers};
  const suspension=createSuspension(sim,bed);
  const waterCapacity=capacity.slice();
  const mixture={store,thickness,ceiling,cover,capacity:waterCapacity,threshold,settling,grains};
  const mixedTransport=createGrainExchange(mixture);
  let rolling=null,tracks,localWatch;
  // Opt-in visual records are produced only on accepted transfers. A
  // forecast is private until stepBed commits that exact hydraulic tick.
  sim.observeBed=()=>rolling?(tracks??=createBedTracks()):null;
  function selectBedload(enabled,steer=false){
    if(!!rolling===!!enabled&&sim.bends===steer)return;
    waterCapacity[1]=capacity[1];waterCapacity[2]=capacity[2];
    rolling=enabled?createBedload({grid,dx,dz,bottom,cover,falls,thickness,ceiling,
      store,psi,settling,sizes,capacity,waterCapacity,grains,bends:steer}):null;
  }
  function selectLayers(enabled){
    if(!!enabled===!!layers)return;
    layers=enabled?createStrata(mixture):null;
    bed.layers=layers;
    packet=null; // Transfer buffers have a different length in each mode.
  }
  let bank=null;
  function selectBank(enabled,rooted){
    if(!!enabled===!!bank&&(!bank||bank.rooted===rooted))return;
    bank=enabled?createCutbank({grid,bottom,dx,dz,cover,thickness,ceiling,store,grains,initial,
      bedSpeedSquared,bedTurbulence,crossBias,rooted}):null;
    packet=null;
  }
  sim.suspension=suspension.view;
  sim.stir=(x,z,energy=1,axisX=0,axisZ=0,atBed=false)=>
    lastErosion&&suspension.queue(x,z,energy,axisX,axisZ,atBed);

  function buildDomain() {
    for (let j=0;j<nz;j++) {
      const z=station(j), mid=center(z), w=width(z);
      dx[j]=2*w/nx;
      const bend=clamp((center(z+6)-2*mid+center(z-6)) * w/36,-.6,.6);
      const midSlope=(center(z+1)-center(z-1))*.5;
      const edgeSlope=(width(z+1)-width(z-1))*.5;
      riffle[j]=rapids(z);
      falls[j]=smooth(LIP-1,LIP+1,z)*(1-smooth(TOE+2,TOE+10,z));
      for (let i=0;i<nx;i++) {
        const k=j*nx+i, u=axis(i);
        x[k]=mid+u*w;
        standing[k]=.072*noise(x[k]*.49,z*.61);
        // Stationary wave trains in the riffles. Warp the phase across the
        // channel and shorten the downstream face of each breaking crest.
        if(riffle[j]>0){
          const s=u*w, bend=noise(.122*s,.085*z);
          const a=1.33*z+.56*s+2.3*bend+.8*Math.sin(.31*z-.37*s);
          const b=1.07*z-.79*s+1.8*noise(.15*s+20,.12*z);
          const crest=Math.cos(a+.29*Math.sin(a))*.69+Math.cos(b)*.47;
          ribs[k]=riffle[j]*(.7+.3*noise(.25*s,.11*z))*(crest+.145);
        }
        bottom[k]=depth(x[k],z);
        bankSlope[k]=midSlope+u*edgeSlope;
        crossBias[k]=1-.7*u*bend; // higher conveyance along the outside of a bend
      }
    }
    for (const rock of rocks) projectRock(rock);
    for (let j=0;j<nz;j++) {
      const z=station(j), lake=smooth(155,224,z);
      for (let i=0;i<nx;i++) {
        const k=j*nx+i, u=axis(i), h=bottom[k];
        const patch=noise(.19*x[k],.12*z), outcrop=cover[k];
        // Fine bars form on the inside of bends and in the lee of obstructions.
        const energy=clamp(.20+.58*riffle[j]+.6*falls[j]+.35*h/(1+h)
          -.28*u*u +.7*(crossBias[k]-1) +.29*patch -.25*wake[k] -.48*lake,0,1);
        // Wave exposure has winnowed fines on the submerged ridge.
        const till=moraine(x[k],z);
        const silt=.025+.69*(1-energy)**3*(1-.86*till);
        const gravel=.035+.85*energy*energy+.165*till;
        const exposed=(1-outcrop)*(1-.82*falls[j])*smooth(0,.4,h);
        thickness[k]=(.57-.24*energy+.08*patch)*exposed;
        ceiling[k]=Math.min(.48,.43*h)*exposed;
        initial[0][k]=silt;
        initial[1][k]=1-silt-gravel;
        initial[2][k]=gravel;
      }
    }
  }

  // Analytic ellipsoid intersection in the rock's local frame. The soft
  // footprint avoids a binary dry mask on obstacles smaller than one cell.
  function projectRock({x:rx,z:rz,y,rx:a,ry:b,rz:c,rot}) {
    const r=Math.max(a,c), cs=Math.cos(rot), sn=Math.sin(rot);
    const relative=(rx-center(rz))/width(rz);
    const j0=Math.max(0,Math.floor((rz-2*r-ZMIN)/dz));
    const j1=Math.min(nz,Math.ceil((rz+8*r-ZMIN)/dz));
    for (let j=j0;j<j1;j++) {
      const z=station(j), ds=z-rz;
      const w=width(z), surface=level(z);
      const lee=ds/Math.max(.56,r);
      const anchor=rx+(center(z)+relative*w-rx)*smooth(0,3,lee);
      for (let i=0;i<nx;i++) {
        const k=j*nx+i, dxr=x[k]-rx, lateral=(x[k]-anchor)/Math.max(.48,r);
        if (Math.abs(dxr)<r && Math.abs(ds)<r) {
          const t=((cs*dxr-sn*ds)/a)**2+((sn*dxr+cs*ds)/c)**2;
          if (t<1) {
            const top=y+b*Math.sqrt(1-t), gap=surface-top;
            // Retain the height of emergent rock. A rise can inundate a
            // shoulder without creating a water film across the entire top.
            clearance[k]=Math.min(clearance[k],gap);
            cover[k]=Math.max(cover[k],smooth(0,.5,1-gap/bottom[k]));
          }
        }
        if (Math.abs(lateral)>3.6) continue;
        const influence=smooth(-.4,.1,(y+b-surface)/b)*Math.min(1,1.5*r);
        const head=influence*bell((lee+1)*1.9)*bell(lateral*.9);
        bow[k]=Math.max(bow[k],head);
        if (lee<0) continue;
        const trail=influence*bell((lee-1.1)*.36)*bell(lateral/(1+.13*lee));
        wake[k]=Math.max(wake[k],trail);
        const arm=lee-.87-1.12*Math.abs(lateral);
        ribs[k]+=.74*influence*bell(lee*.24)*(bell(arm*1.32)-.52*bell((arm+.95)*1.43));
        // The steady recirculation pair uses the same footprint as the foam.
        const sigma=1+.13*lee, dX=-2*lateral/(sigma*sigma);
        const dZ=-2*.36*.36*(lee-1.1)-.13*lateral*dX/sigma;
        eddyX0[k]+=.85*trail*lateral*dZ;
        eddyZ0[k]-=.85*trail*(1+lateral*dX);
      }
    }
  }

  // At fixed stage the normalized streamfunction depends on geometry and
  // roughness alone. Reuse it when scrubbing the discharge or supply slider.
  // Restoring a snapshot or committing a worker result may invalidate
  // local transport coefficients while the displayed current is valid.
  let needsConveyance=true,flowBehindBed=false;
  function waterColumn(k,stage) {
    return Math.max(0,Math.min(bottom[k]-grid.erosion[k],clearance[k])+stage);
  }
  function refreshBed(k,stage) {
    const total=store[0][k]+store[1][k]+store[2][k];
    grid.erosion[k]=total-thickness[k];
    for(let g=0;g<3;g++)fractions[g][k]=total>1e-9?store[g][k]/total:initial[g][k];
    grid.depth[k]=waterColumn(k,stage);
  }
  function refreshLayers(k,stage){
    // All stock contributes to bed elevation, only the exposed surface
    // controls entrainment, Manning roughness and the visible grain mix.
    const a=layers.active,h=a[0][k]+a[1][k]+a[2][k];
    grid.erosion[k]=store[0][k]+store[1][k]+store[2][k]-thickness[k];
    for(let g=0;g<3;g++)fractions[g][k]=h>0?a[g][k]/h:initial[g][k];
    grid.depth[k]=waterColumn(k,stage);
  }
  function updateConveyance(stages) {
    // Normalized discharge streamfunction on transverse faces. No flow
    // through banks, psi=0 and psi=1. Start from local Manning conveyance.
    for (let j=0;j<nz;j++) {
      const b=j*stride, stage=stages[j];
      let sum=0;
      const filmScale=1-.87*falls[j];
      for (let i=0;i<nx;i++) {
        const k=j*nx+i, h=grid.depth[k]=waterColumn(k,stage);
        // In the falling sheet use a jet thickness, not the empty recess.
        const film=h*filmScale;
        const rough=1+.42*grid.gravel[k]+.68*wake[k]+.95*cover[k];
        const conductance=.0004+film**(5/3)*crossBias[k]/rough;
        resistance[k]=1/conductance;
        sum+=conductance;
        psi[b+i+1]=sum;
      }
      for(let i=1;i<nx;i++) psi[b+i]/=sum;
      psi[b+nx]=1;
    }
    // Minimize discharge weighted by local resistance. Project Gauss-Seidel
    // iterates onto increasing psi, so the downstream sweep stays upwind.
    for(let sweep=0;sweep<5;sweep++) {
      for(let l=1;l<nz-1;l++) {
        const j=sweep%2===0 ? l : nz-1-l;
        const aspect=Math.min(3,dx[j]*dx[j]/(dz*dz));
        for(let m=1;m<nx;m++) {
          const i=sweep%2===0 ? m : nx-m, k=j*nx+i, p=j*stride+i;
          const left=resistance[k-1], right=resistance[k];
          const side=aspect*2*left*right/(left+right);
          const a=psi[p-1], b=psi[p+1];
          const next=(left*a+right*b+side*(psi[p-stride]+psi[p+stride]))/(left+right+2*side);
          // Project only at a bound. The interior value feeds the next
          // face in this serial sweep, so keep its common path short.
          const high=b-1e-9,low=a+1e-9;
          const down=next>high?high:next;
          psi[p]=down<low?low:down;
        }
      }
    }
    needsConveyance=false;
  }

  // With flow and bed held fixed, changing only the inlet cannot alter
  // local carrying capacity, settling distance or the live foam field.
  // Cache the two double-precision coefficients for each grain only when
  // previewing supply edits. A new momentum solve ends their lifetime.
  let coefficients=null,previewReady=false;
  // The instantaneous wake changes every tick even on a frozen bed.
  // Only the independent-phase variance enters the transport solve,
  // so a second zero-day tick at fixed discharge has the same loads.
  let steadyFlow=NaN,steadySupply=NaN;
  function solve(flow,water=flood,dt=0,cacheOnly=false) {
    if(needsConveyance||flow!==steadyFlow)steadySupply=NaN;
    previewReady=false;
    if(needsConveyance) updateConveyance(water.rise);
    shedding.sample(dt,flow,water);
    for(let j=0;j<nz;j++) {
      const Q=60*flow+water.excess[j];
      const intensity=Math.min(1.7,flow+water.excess[j]/60);
      const before=j===0?0:stride, after=j===nz-1?0:stride;
      const L=before===0||after===0?dz:2*dz;
      const filmScale=1-.87*falls[j], damp=1-falls[j], cellWidth=dx[j];
      const rowRoughness=.016+.30*riffle[j]*intensity+.98*falls[j];
      for(let i=0;i<nx;i++) {
        const p=j*stride+i, k=j*nx+i;
        const q=Q*(psi[p+1]-psi[p]);
        grid.discharge[k]=q;
        const lateral=.5*Q*(psi[p-before]+psi[p+1-before]-psi[p+after]-psi[p+1+after])/L;
        const h=Math.max(.18,grid.depth[k]*filmScale);
        const speed=q/cellWidth/h;
        const v=speed*bankSlope[k]+lateral/h;
        const f=smooth(0,.18,grid.depth[k]);
        // Bounded tracers in thin films. Transport below uses actual discharge.
        const meanZ=(13*Math.tanh(speed/13)+eddyZ0[k]*intensity)*f;
        const meanX=(6*Math.tanh(v/6)+eddyX0[k]*intensity)*f;
        const rough=rowRoughness+(.58*wake[k]+.48*bow[k])*intensity;
        // The accelerated bed integrates hours or days per step. Use the
        // independent-phase second moment here. Keep instantaneous velocity
        // for live parcels, wave direction, boats, foam and spray.
        const m2=bedSpeedSquared[k]=meanX*meanX+meanZ*meanZ+f*f*shedding.energy[k];
        bedTurbulence[k]=Math.min(1,rough+.39*Math.min(1,.36*m2/(9.81*h)));
        if(cacheOnly)continue;
        const swirlX=f*(eddyX0[k]*intensity+shedding.X[k]);
        const vz=grid.vz[k]=meanZ+f*shedding.Z[k];
        const vx=grid.vx[k]=meanX+f*shedding.X[k];
        const froude2=(vz*vz+vx*vx)/(9.81*h);
        const boil=Math.min(1,.36*froude2);
        const t=grid.turbulence[k]=Math.min(1,.39*boil+rough);
        const relief=ribs[k]*Math.min(.245,.18*froude2,.35*h)*f*damp;
        baseWave[k]=clamp((bow[k]*.10-.045*wake[k])*intensity
          +t*standing[k]+.028*swirlX+relief,-.21,.32);
        grid.wave[k]=baseWave[k]+height[k];
      }
    }
    if(cacheOnly)return;
    steerCurrent.project(water.rise);
    if(reduced)applyResponse(grid,flow,water,baseWave,height);
    reach?.update(flow,water,dt,baseWave,height);
    steerCurrent.commit();
    basin?.update(flow,water,dt,baseWave,height);
  }

  // With the model clock stopped, evaluate the same flux in the
  // limit of a short step. A full bed can still receive grains into
  // space freed by simultaneous scour. The rest stays in the water.
  function previewLimit(k,dilution){
    if(thickness[k]+ceiling[k]-(store[0][k]+store[1][k]+store[2][k])>1e-14)return;
    const a=incoming[0]*dilution-load[0][k];
    const b=incoming[1]*dilution-load[1][k];
    const c=incoming[2]*dilution-load[2][k];
    if(a+b+c<=0)return;
    const left=(a+b+c)/(Math.max(0,a)+Math.max(0,b)+Math.max(0,c));
    if(a>0)load[0][k]+=left*a;
    if(b>0)load[1][k]+=left*b;
    if(c>0)load[2][k]+=left*c;
  }
  function reportLoad(k){
    const concentration=load[0][k]+load[1][k]*1.4+load[2][k]*.3;
    grid.turbidity[k]=1-Math.exp(-concentration*12200);
  }

  // Steady finite-volume transport. Route the outflow of row j-1 to row j
  // by exact overlap in discharge coordinates, including deflections around
  // rocks. Each upstream parcel is accounted for once; no backtracing loss.
  function transport(days,flow,supply,water=flood,preview=false,watch) {
    const reuse=preview&&previewReady;
    const save=preview&&!previewReady;
    if(save)coefficients??=new Float64Array(6*size);
    const base=60*flow, seconds=days*day;
    const transfer=layers?.transport??mixedTransport;
    const publish=layers?refreshLayers:refreshBed;
    const steady=!days&&steadySupply===supply&&steadyFlow===flow;
    for(let j=0;j<nz;j++) {
      let upstream=(j-1)*stride, prev=(j-1)*nx;
      const area=dx[j]*dz, stage=water.rise[j], Q=base+water.excess[j];
      // Sediment is routed quasi-steadily. A tributary or changing water
      // storage alters dilution, but it cannot add or remove grain volume.
      const dilution=j?(base+water.excess[j-1])/Q:1;
      for(let i=0;i<nx;i++) {
        const k=j*nx+i, p=j*stride+i;
        const left=psi[p], right=psi[p+1], q=Q*(right-left);
        let froth=0;
        if (j===0) {
          for(let g=0;g<3;g++) incoming[g]=inlet[g]*supply;
        } else {
          let edge=left,silt=0,sand=0,gravel=0;
          while(edge<right) {
            const end=Math.min(psi[upstream+1],right);
            const share=(end-edge)/(right-left);
            silt+=share*load[0][prev];
            sand+=share*load[1][prev];
            gravel+=share*load[2][prev];
            froth+=share*grid.foam[prev];
            edge=end;
            if(edge===psi[upstream+1]) { upstream++; prev++; }
          }
          incoming[0]=silt;incoming[1]=sand;incoming[2]=gravel;
        }
        if(reuse){
          // Route the new supply through the same overlaps in the same
          // order. Keep both operations with q to preserve rounding.
          for(let g=0;g<3;g++){
            const c=incoming[g]*dilution,b=6*k+2*g;
            const flux=(c-coefficients[b])*q*coefficients[b+1];
            load[g][k]=Math.max(0,c-flux/q);
          }
          previewLimit(k,dilution);
          reportLoad(k);
          continue;
        }
        const h=Math.max(.12,grid.depth[k]);
        const v2=bedSpeedSquared[k], t=bedTurbulence[k], live=grid.turbulence[k];
        const life=area*h/(q+.0001);
        const source=Math.min(.99,live*live*(1.10+.35*bow[k]+.25*wake[k]));
        grid.foam[k]=Math.min(1,source+(1-source)*froth*Math.exp(-life/.99));
        if(steady)continue;
        // A cell covered entirely by rock has zero mobile thickness
        // and no room to deposit grains. Keep outlet accounting and
        // the rolling route's row updates on the general path.
        if(seconds>0&&!rolling&&cover[k]===1&&j<nz-1){
          for(let g=0;g<3;g++)load[g][k]=Math.max(0,incoming[g]*dilution);
          reportLoad(k);
          continue;
        }
        // Dimensionless Shields mobility from a skin-friction estimate.
        const shear=1000*.0023*v2*crossBias[k]*(1+.7*t);
        // Faster water can carry a larger concentration. A low mound of
        // recently deposited sediment is more exposed than an incised pocket.
        const exposure=(.67+.17*Math.sqrt(v2))*Math.exp(1.7*grid.erosion[k]);
        rolling?.reserve(j,i,q,shear,t,exposure,seconds,layers);
        if(seconds>0){
          transfer(k,area,seconds,q,shear,t,exposure,incoming,dilution,load,j===nz-1,rolling?.contact);
          publish(k,stage);
          reportLoad(k);
          continue;
        }
        // Preview at frozen bed geometry. Retain the cover limit on
        // entrainment even when no grain inventory is being advanced.
        for(let g=0;g<3;g++) {
          const excess=Math.max(0,shear/threshold[g]-1);
          const mobility=excess/(excess+12);
          const fraction=Math.min(fractions[g][k],store[g][k]/coverDepth[g]);
          const eq=waterCapacity[g]*fraction*mobility*(1+.85*t)*exposure;
          // Exponential adaptation towards local capacity, including settling.
          const adapt=rolling?rolling.contact[g]:-Math.expm1(-settling[g]*area/q)*(1-cover[k]);
          if(save){
            const b=6*k+2*g;
            coefficients[b]=eq;
            coefficients[b+1]=adapt;
          }
          const concentration=incoming[g]*dilution;
          const flux=(concentration-eq)*q*adapt;
          load[g][k]=Math.max(0,concentration-flux/q);
        }
        previewLimit(k,dilution);
        reportLoad(k);
      }
      if(seconds>0)rolling?.route(j,water.rise,layers,layers?refreshLayers:refreshBed,watch);
    }
    previewReady=preview;
    steadyFlow=flow;
    steadySupply=days?NaN:supply;
    if(seconds>0){
      slump(water.rise,layers,layers?refreshLayers:refreshBed);
      bank?.advance(seconds,water.rise,layers,layers?refreshLayers:refreshBed);
      needsConveyance=true;
    }
    for(let g=0;g<3;g++)grains[g].imported+=(base+water.excess[0])*seconds*supply*inlet[g];
    sumGrains();
  }

  function sumGrains(){
    stats.eroded=stats.deposited=stats.imported=stats.exported=stats.suspended=stats.slumped=stats.rolled=stats.banked=0;
    for(let g=0;g<3;g++){
      const grain=grains[g];
      stats.imported+=grain.imported;
      stats.exported+=grain.exported;
      stats.eroded+=grain.eroded;
      stats.deposited+=grain.deposited;
      stats.suspended+=grain.suspended;
      stats.slumped+=grain.slumped;
      stats.rolled+=grain.rolled;
      stats.banked+=grain.banked;
    }
  }

  // Disturbances ride on the hydraulic solution in real time, independently
  // of the accelerated sediment clock. Each pulse raises a crest and removes
  // the same initial volume from a neighbouring trough, even beside a bank.
  function disturb(x0,z0,strength=.23,radius=1.2) {
    if(z0<ZMIN || z0>ZMAX || Math.abs(x0-center(z0))>width(z0)) return false;
    const r=clamp(radius,.65,4);
    const lo=Math.max(0,Math.floor((z0-3*r-ZMIN)/dz));
    const hi=Math.min(nz-1,Math.floor((z0+3*r-ZMIN)/dz));
    let mass=0, volume=0;
    for(let j=lo;j<=hi;j++) {
      const ds=(station(j)-z0)/r;
      for(let k=j*nx;k<(j+1)*nx;k++) {
        const d2=ds*ds+((x[k]-x0)/r)**2;
        const w=d2<9 ? Math.exp(-.5*d2)*smooth(.02,.35,grid.depth[k]) : 0;
        tempHeight[k]=w;
        tempRate[k]=w*(1-.5*d2);
        mass+=w*dx[j];
        volume+=tempRate[k]*dx[j];
      }
    }
    if(mass<1e-6) return false;
    for(let k=lo*nx;k<(hi+1)*nx;k++) {
      const eta=strength*(tempRate[k]-tempHeight[k]*volume/mass);
      height[k]=clamp(height[k]+eta,-.35,.35);
      grid.wave[k]=baseWave[k]+height[k];
    }
    first=Math.min(lo,first);
    last=Math.max(hi,last);
    sim.revision++;
    return true;
  }

  // Linearized shallow-water wave equation, harmonic face depths, closed
  // rock boundaries. Step at 32 Hz (maximum mapped-grid Courant number 0.60).
  function waves(dt) {
    if(first>last) return;
    const step=1/32;
    waveClock+=dt;
    if(waveClock+1e-10<step) return;
    const h=grid.depth;
    while(waveClock+1e-10>=step && first<=last) {
      waveClock=Math.max(0,waveClock-step);
      const lo=Math.max(first-2,0), hi=Math.min(last+2,nz-1);
      for(let j=lo;j<=hi;j++) {
        const scale=1/(dx[j]*dx[j]);
        for(let i=0;i<nx;i++) {
          const k=j*nx+i, a=h[k], v=height[k];
          if(a<.02) { tempHeight[k]=tempRate[k]=0; continue; }
          const l=i>0?k-1:k, r=i<nx-1?k+1:k;
          const u=j>0?k-nx:k, d=j<nz-1?k+nx:k;
          const lap=scale*(h[l]*(height[l]-v)/(a+h[l])+h[r]*(height[r]-v)/(a+h[r]))
            +(h[u]*(height[u]-v)/(a+h[u])+h[d]*(height[d]-v)/(a+h[d]))/(dz*dz);
          const accel=2*9.81*a*lap;
          const drag=1/(1+step*(.64+1.3*grid.turbulence[k]+5*falls[j]));
          tempRate[k]=(rate[k]+step*accel)*drag;
          tempHeight[k]=v+step*tempRate[k];
        }
      }
      // Semi-Lagrangian drift in mapped coordinates. Restrict work to rows
      // with measurable wave energy and their immediate neighbours.
      first=nz;
      last=-1;
      for(let j=lo;j<=hi;j++) {
        let energy=0;
        for(let i=0;i<nx;i++) {
          const k=j*nx+i;
          const sx=clamp(i-(grid.vx[k]-bankSlope[k]*grid.vz[k])*step/dx[j],0,nx-1.000001);
          const sz=clamp(j-grid.vz[k]*step/dz,lo,hi-.000001);
          const p=(sz|0)*nx+(sx|0), u=sx-(sx|0), v=sz-(sz|0);
          const a=(1-u)*(1-v), b=u*(1-v), c=(1-u)*v, d=u*v;
          const eta=a*tempHeight[p]+b*tempHeight[p+1]+c*tempHeight[p+nx]+d*tempHeight[p+nx+1];
          const vel=a*tempRate[p]+b*tempRate[p+1]+c*tempRate[p+nx]+d*tempRate[p+nx+1];
          const active=h[k]>=.02 && Math.abs(eta)+step*Math.abs(vel)>1e-4;
          height[k]=active ? clamp(eta,-.35,.35) : 0;
          rate[k]=active ? clamp(vel,-5,5) : 0;
          grid.wave[k]=baseWave[k]+height[k];
          if(active) energy++;
        }
        if(energy) { first=Math.min(first,j); last=j; }
      }
    }
    if(first>last)waveClock=0;
    sim.revision++;
  }

  // Solve the next quasi-steady state independently of the small, live
  // pressure waves. Only one transferable snapshot is in flight at a time.
  // UI edits and a late worker must never delay or rewind the simulation.
  const bedKeys=['erosion','silt','sand','gravel'];
  const stateKeys=Object.keys(grid).filter(key=>ArrayBuffer.isView(grid[key]));
  const work={enabled:false,prepared:0,synchronous:0,discarded:0};
  let executor=null,busy=false,packet=null,tick=0,consecutiveEdits=0;
  // Predict water only once per tick, even when a slider edit forces a
  // second sediment forecast. The committed arrays always stay local.
  let nextFlood=null,forecastTick=-1;
  function predictedWater(){
    if(!flood.active)return flood;
    if(forecastTick!==tick){
      nextFlood??=createFlood();
      nextFlood.copyFrom(flood);
      nextFlood.step();
      forecastTick=tick;
    }
    return nextFlood;
  }
  function release(){
    if(!flood.release())return false;
    sim.surging=true;
    tick++; // An in-flight prediction across the release is now stale.
    publishFlow();
    schedule(lastFlow,lastSupply);
    return true;
  }
  function advanceFlood(){
    if(!flood.active){
      if(sim.surging){previousStage.fill(0);sim.surging=false;}
      return;
    }
    previousStage.set(flood.rise);
    if(forecastTick===tick)flood.copyFrom(nextFlood);
    else flood.step();
    needsConveyance=true;
  }
  function snapshot(){
    const count=layers?.fields.length??0;
    const bankBytes=bank?.fields.reduce((bytes,f)=>bytes+f.byteLength,0)??0;
    const buffer=new ArrayBuffer(size*(stateKeys.length*4+(3+count)*8)+2*nz*8
      +shedding.phase.byteLength+(reach?.state.byteLength??0)+(basin?.state.byteLength??0)+bankBytes);
    const fields={};
    let offset=0;
    for(const key of stateKeys){
      fields[key]=new Float32Array(buffer,offset,size);
      offset+=4*size;
    }
    const stores=store.map((_,i)=>new Float64Array(buffer,offset+i*8*size,size));
    offset+=3*8*size;
    const strataFields=layers?layers.fields.map((_,i)=>new Float64Array(buffer,offset+i*8*size,size)):null;
    offset+=count*8*size;
    const rise=new Float64Array(buffer,offset,nz),excess=new Float64Array(buffer,offset+nz*8,nz);
    const phases=new Float64Array(buffer,offset+2*nz*8,shedding.phase.length);
    offset=phases.byteOffset+phases.byteLength;
    const narrowsState=reach?new Float64Array(buffer,offset,reach.state.length):null;
    offset+=narrowsState?.byteLength??0;
    const plungeState=basin?new Float64Array(buffer,offset,basin.state.length):null;
    offset+=plungeState?.byteLength??0;
    const bankFields=bank?bank.fields.map(field=>{
      const view=new Float64Array(buffer,offset,field.length);
      offset+=view.byteLength;
      return view;
    }):null;
    return {buffer,phases,reduced,narrowsState,plungeState,bankFields,rooted:bank?.rooted,
      fields,stores,bedload:!!rolling,bends:sim.bends,strata:!!layers,strataFields,rise,excess,
      grains:grains.map(g=>({...g})),stats:{...stats}};
  }
  function copyTo(p,keys){
    // A packet can be reused across comparisons with the same layout.
    p.bedload=!!rolling;p.bends=sim.bends;
    if(bank){
      p.rooted=bank.rooted;
      for(let i=0;i<bank.fields.length;i++)p.bankFields[i].set(bank.fields[i]);
    }
    p.phases.set(shedding.phase);
    if(reach)p.narrowsState.set(reach.state);
    if(basin)basin.save(p.plungeState);
    for(const key of keys)p.fields[key].set(key==='wave'?baseWave:grid[key]);
    for(let g=0;g<3;g++){
      p.stores[g].set(store[g]);
      Object.assign(p.grains[g],grains[g]);
    }
    if(layers)for(let i=0;i<layers.fields.length;i++)p.strataFields[i].set(layers.fields[i]);
    Object.assign(p.stats,stats);
  }
  function copyFrom(p,keys){
    shedding.phase.set(p.phases);
    reduced=!!p.reduced;
    if(p.narrowsState){
      reach??=createNarrows(grid);
      reach.state.set(p.narrowsState);
    }else reach=null;
    if(p.plungeState){
      basin??=createPoolReach(grid,p.plungeSetup);
      if(p.plungeSetup)p.plungeSetup=null;
      // Forecast advances and packs the next volume immediately.
      basin.restore(p.plungeState,keys!==bedKeys);
    }else basin=null;
    selectBedload(p.bedload,p.bends);
    selectLayers(p.strata);
    selectBank(!!p.bankFields,p.rooted);
    if(bank)for(let i=0;i<bank.fields.length;i++)bank.fields[i].set(p.bankFields[i]);
    for(const key of keys)(key==='wave'?baseWave:grid[key]).set(p.fields[key]);
    for(let g=0;g<3;g++){
      store[g].set(p.stores[g]);
      Object.assign(grains[g],p.grains[g]);
    }
    if(layers)for(let i=0;i<layers.fields.length;i++)layers.fields[i].set(p.strataFields[i]);
    Object.assign(stats,p.stats);
    // Conductance is an internal cache. Recompute on the next local solve.
    needsConveyance=true;
  }
  // Worker transfer packets are reusable and may arrive after skipped
  // ticks or a restore. Trust the previous conveyance only after comparing
  // every hydraulic input that affects it, never just a packet counter.
  let forecastRevision=-1;
  function flatStage(p){
    for(let j=0;j<nz;j++)if(p.rise[j]||p.excess[j])return false;
    return true;
  }
  function stableForecast(p){
    if(needsConveyance||forecastRevision!==sim.revision||p.strata!==!!layers||p.bedload!==!!rolling||p.bends!==sim.bends)return false;
    for(const key of bedKeys){
      const src=p.fields[key],local=grid[key];
      for(let k=0;k<size;k++)if(src[k]!==local[k])return false;
    }
    return true;
  }
  function runForecast(p){
    const steadyStage=!p.days&&flatStage(p);
    const reuse=steadyStage&&stableForecast(p);
    copyFrom(p,bedKeys);
    if(reuse)needsConveyance=false;
    solve(p.flow,p,.125);
    transport(p.days,p.flow,p.sediment,p,false,p.watch);
    forecastRevision=steadyStage?sim.revision:-1;
    copyTo(p,stateKeys);
    return p;
  }
  function disable(){
    if(executor)executor.terminate();
    executor=packet=null;
    busy=work.enabled=false;
  }
  // Send the two compact pressure potentials once per worker. The
  // normal packet already carries the live state after pre-roll.
  let plungeSetup=null;
  function background(worker){
    disable();
    plungeSetup=worker&&basin&&plungeStart?.pressure?
      {key:plungeStart.key,pressure:plungeStart.pressure}:null;
    if(!worker)return;
    executor=worker;
    work.enabled=true;
    worker.onmessage=event=>{
      if(worker!==executor)return;
      packet=event.data.strata===!!layers&&!!event.data.bankFields===!!bank?event.data:null;
      busy=false;
      if(packet?.tick!==tick&&consecutiveEdits<2)schedule(lastFlow,lastSupply);
    };
    worker.onerror=worker.onmessageerror=event=>{
      event.preventDefault?.();
      console.warn('River solver is continuing on the main thread.');
      if(worker===executor)disable();
    };
  }
  function schedule(flow,sediment){
    if(!executor||busy)return;
    const days=tickDays();
    if(packet?.tick===tick && packet.flow===flow && packet.sediment===sediment &&
       packet.days===days)return;
    const p=packet??snapshot();
    if(p.tick===tick)work.discarded++;
    Object.assign(p,{tick,flow,sediment,days});
    if(tracks)p.watch=tracks.request(days,p.watch);
    const water=predictedWater();
    if(reach)p.narrowsExcess=water.narrowsExcess;
    p.rise.set(water.rise);
    p.excess.set(water.excess);
    copyTo(p,bedKeys);
    if(plungeSetup){p.plungeSetup=plungeSetup;plungeSetup=null;}
    busy=true;packet=null;
    try{executor.postMessage(p,[p.buffer]);}catch{disable();}
  }
  function stepBed(days,flow,sediment){
    if(history)rememberFlow();
    advanceFlood();
    // The worker predicts the bed only. Keep each real-time fall local
    // and compare counts on either side of the actual committed step.
    if(bank)for(const site of bank.sites)site.previous=bank.failures[site.index];
    if(packet?.tick===tick && packet.flow===flow &&
      packet.sediment===sediment && packet.days===days){
      copyFrom(packet,stateKeys);
      // Preserve the 32 Hz disturbances, including those applied after the
      // forecast started. They never change the quasi-steady flow solve.
      for(let k=0;k<size;k++)grid.wave[k]=baseWave[k]+height[k];
      tracks?.commit(packet.watch);
      work.prepared++;
    }else{
      solve(flow,flood,.125);
      localWatch=tracks?.request(days,localWatch);
      transport(days,flow,sediment,flood,false,localWatch);
      tracks?.commit(localWatch);
      work.synchronous++;
    }
    if(bank)for(const site of bank.sites){
      const {index:i,x,z,j,side}=site;
      site.age=bank.failures[i]>site.previous?0:site.age+.125;
      if(site.age!==.125)continue;
      // The first chips strike the water after about 8 cm of free fall.
      // The grains are already in the bed. Pick up a small share of that
      // inventory with the same conservative exchange as a paddle strike.
      const volume=(bank.height[i]-bank.toe[i])*bank.critical[i]*dz;
      const contact=x-side*(.29+.29*dx[j]);
      disturb(contact,z,Math.min(.058,2.8*volume),.71);
      if(lastErosion)suspension.queue(contact,z,Math.min(2.6,122*volume),-.51*side,.28,true);
    }
    tick++;
  }
  Object.assign(sim,{background,work,runForecast});

  // One private, reusable snapshot per retained closure. Never transfer its
  // buffer to the worker. Static geometry and recomputable work arrays stay
  // on this solver, while every live renderer-facing array keeps its identity.
  function checkpoint(){
    const saved=snapshot();
    copyTo(saved,stateKeys);
    const surge=createFlood().copyFrom(flood), priorStage=previousStage.slice();
    const priorFlow=history?.data.slice();
    const ages=bank?.sites.map(site=>site.age);
    const priorPool=history&&basin?.previous.slice();
    const displacement=height.slice(), velocity=rate.slice();
    const restoreSuspension=suspension.checkpoint(),restoreTracks=tracks?.checkpoint();
    const clock={pending,elapsed,segmentStart,lastFlow,lastSpeed,lastSupply,lastErosion,flowBehindBed,
      consecutiveEdits,first,last,waveClock,surging:sim.surging};
    return ()=>{
      // Keep ticks and render revisions monotonic across any number of
      // restores. A worker reply from either timeline is now obsolete.
      tick++;
      copyFrom(saved,stateKeys);
      if(bank)for(let i=0;i<ages.length;i++)bank.sites[i].age=ages[i];
      flood.copyFrom(surge);
      previousStage.set(priorStage);
      if(history){
        if(priorFlow){
          history.data.set(priorFlow);
          if(priorPool)basin.previous.set(priorPool);
        }
        else rememberFlow();
      }
      ({pending,elapsed,segmentStart,lastFlow,lastSpeed,lastSupply,lastErosion,flowBehindBed,
        consecutiveEdits,first,last,waveClock,surging:sim.surging}=clock);
      height.set(displacement);
      rate.set(velocity);
      // The transferable snapshot format stores baseWave in fields.wave.
      for(let k=0;k<size;k++)grid.wave[k]=baseWave[k]+height[k];
      restoreSuspension();
      if(restoreTracks)restoreTracks();else tracks?.reset();
      sim.bedRevision++;
      publishFlow();
      if(consecutiveEdits<2)schedule(lastFlow,lastSupply);
    };
  }

  function reset({strata=!!layers,bends=sim.bends,bedload=!!rolling,cutbank=!!bank,rooted=bank?.rooted??true}={}) {
    tick++;
    selectBedload(bedload||!!bends,bends);
    selectLayers(strata);
    selectBank(cutbank,rooted);
    bank?.reset();
    flood.reset();
    suspension.reset();
    tracks?.reset();
    sim.surging=false;
    previousStage.fill(0);
    needsConveyance=true;
    first=nz;
    last=-1;
    waveClock=0;
    height.fill(0);
    rate.fill(0);
    for(const g of grains) g.eroded=g.deposited=g.imported=g.exported=g.suspended=g.slumped=g.rolled=g.banked=0;
    for (const key of Object.keys(stats)) stats[key]=0;
    pending=elapsed=segmentStart=0;
    flowBehindBed=false;
    shedding.phase.fill(0);
    consecutiveEdits=0;
    lastFlow=lastSpeed=lastSupply=1;
    lastErosion=true;
    grid.erosion.fill(0);
    for(let g=0;g<3;g++) {
      fractions[g].set(initial[g]);
      for(let k=0;k<size;k++) store[g][k]=initial[g][k]*thickness[k];
    }
    // Assign roundoff from the initial Float32 fractions to sand, so the
    // initial mass equals the depth-integrated layer volume exactly.
    for(let k=0;k<size;k++) store[1][k]=thickness[k]-store[0][k]-store[2][k];
    layers?.reset();
    reach?.reset();
    basin?.reset();
    solve(1);
    if(history)rememberFlow();
    transport(0,1,1);
    sim.bedRevision++;
    publishFlow();
  }

  function update(dt,{flow=1, speed=1, sediment=1, erosion=true}={}) {
    // Apply changes immediately, even while paused. A pulse which crosses
    // a hydraulic tick must see the new current on the far side of it.
    const changed=flow!==lastFlow || sediment!==lastSupply || erosion!==lastErosion;
    const edited=changed || (erosion && speed!==lastSpeed);
    consecutiveEdits=edited ? consecutiveEdits+1 : 0;
    if(erosion!==lastErosion || speed!==lastSpeed){
      if(lastErosion)pending+=(elapsed-segmentStart)*lastSpeed;
      segmentStart=elapsed;
    }
    lastSpeed=speed;
    if(changed) {
      if(!erosion)suspension.cancel();
      // A tick replaces the preview before it could be displayed. Only a
      // live pressure wave can sample the current before that tick. Supply
      // alone leaves the current unchanged on a clean bed/stage cache.
      const preview=elapsed+dt+1e-10<step;
      if((flow!==lastFlow||needsConveyance)&&(preview||first<=last)){
        // A paused supply edit can need the local transport coefficients
        // without replacing either end of the displayed pressure interval.
        const cacheOnly=flow===lastFlow&&!flowBehindBed;
        solve(flow,flood,0,cacheOnly);
        if(history&&!cacheOnly)rememberFlow();
        flowBehindBed=false;
      }
      if(preview)transport(0,flow,sediment,flood,flow===lastFlow&&sediment!==lastSupply);
      lastFlow=flow;
      lastSupply=sediment;
      lastErosion=erosion;
      publishFlow();
    }
    while(elapsed+dt+1e-10>=step) {
      const span=step-elapsed;
      waves(span);
      if(erosion)tracks?.advance(span);
      dt=Math.max(0,dt-span);
      const days=tickDays();
      elapsed=segmentStart=0;
      if(erosion)pending=0;
      stepBed(days,flow,sediment);
      localBedChanged=false;
      if(erosion&&suspension.active){
        suspension.step(step);
        if(localBedChanged)needsConveyance=true;
        sumGrains();
      }
      // A local deposit or pickup can change the bed at zero days/s.
      // Publish a single revision after both kinds of exchange commit.
      flowBehindBed=days>0||localBedChanged;
      if(flowBehindBed)sim.bedRevision++;
      stats.days+=days;
      publishFlow();
    }
    waves(dt);
    elapsed+=dt;
    if(erosion)tracks?.advance(dt);
    if(erosion&&suspension.active)sim.suspension.alpha=Math.max(sim.suspension.alpha,elapsed/step);
    // Forecast an isolated edit immediately. During a continuous drag the
    // next frame invalidates the forecast, so resume on the first quiet one.
    if(consecutiveEdits<2)schedule(flow,sediment);
  }

  function core(x,z){
    const u=(x-center(z))/width(z);
    const a=clamp((.5+.5*u)*nx-.5,0,nx-1);
    const b=clamp((z-ZMIN)/dz-.5,0,nz-1);
    const i=Math.min(nx-2,a|0),j=Math.min(nz-2,b|0),k=j*nx+i,s=a-i,v=b-j;
    const A=(1-s)*(1-v),B=s*(1-v),C=(1-s)*v,D=s*v;
    return readCore(store,layers,f=>A*f[k]+B*f[k+1]+C*f[k+nx]+D*f[k+nx+1]);
  }

  // Pass the weights explicitly to avoid creating a local interpolation
  // function for every contact.
  function read(f,k,A,B,C,D) {
    return A*f[k]+B*f[k+1]+C*f[k+nx]+D*f[k+nx+1];
  }
  function sample(x,z,out={},surface=false) {
    return probe(x,z,out,surface);
  }
  // Offscreen tracers only need the velocity. A visible particle also
  // uses depth, foam, turbulence, wave height and surge discharge.
  function sampleParticle(x,z,out={},drift=false) {
    return probe(x,z,out,true,drift?'drift':'particle');
  }
  function probe(x,z,out,surface,fields) {
    const u=(x-center(z))/width(z);
    const a=clamp((.5+.5*u)*nx-.5,0,nx-1.000001);
    const b=clamp((z-ZMIN)/dz-.5,0,nz-1.000001);
    const i=a|0, j=b|0, k=j*nx+i, s=a-i, v=b-j;
    const A=(1-s)*(1-v), B=s*(1-v), C=(1-s)*v, D=s*v;
    out.vx=read(grid.vx,k,A,B,C,D);
    out.vz=read(grid.vz,k,A,B,C,D);
    // Surface contacts use the same 8 Hz interval as the natural water
    // shader. Movement, bed transport and survey probes use the latest solve.
    const interpolate=surface&&history;
    const w=interpolate?1-history.fraction:0;
    if(interpolate){
      out.vx+=w*(read(history.vx,k,A,B,C,D)-out.vx);
      out.vz+=w*(read(history.vz,k,A,B,C,D)-out.vz);
    }
    if(fields==='drift')return out;
    out.foam=read(grid.foam,k,A,B,C,D);
    out.depth=read(grid.depth,k,A,B,C,D);
    if(!fields){
      out.turbidity=read(grid.turbidity,k,A,B,C,D);
      out.erosion=read(grid.erosion,k,A,B,C,D);
      out.sand=read(grid.sand,k,A,B,C,D);
      out.silt=read(grid.silt,k,A,B,C,D);
      out.gravel=read(grid.gravel,k,A,B,C,D);
    }
    out.wave=read(grid.wave,k,A,B,C,D);
    out.turbulence=read(grid.turbulence,k,A,B,C,D);
    if(interpolate){
      out.turbulence+=w*(read(history.turbulence,k,A,B,C,D)-out.turbulence);
      // Both wave samples contain the same live impact displacement.
      out.wave+=w*(read(history.baseWave,k,A,B,C,D)-read(baseWave,k,A,B,C,D));
    }
    if(!fields)out.rise=rise(z);
    out.extra=extra(z);
    return out;
  }

  buildDomain();
  selectBedload(bedload||bends,bends);
  const slump=createSlump({grid,bottom,dx,dz,falls,cover,thickness,ceiling,store,grains});
  const shedding=createShedding(rocks,nx,nz,dx,psi,grid.depth);
  reset({strata,cutbank,rooted});
  return sim;
}
