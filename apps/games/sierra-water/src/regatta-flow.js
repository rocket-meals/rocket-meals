// Paper boats on the last bend of the river. Metres, seconds, yaw from +z.
// A boat has two ends joined by a straight keel, with a rounded waterline.
// Contacts act off-centre so a nudge on the bow can turn the whole hull.
import {center,width,level,rocks,rand,clamp,ZMAX} from './world.js';

const step=1/60, startZ=144, finishZ=168;
const {abs,sin,cos,sqrt,max,min}=Math;

// Tabulate both banks and their slopes. Use the same submerged rock caps
// as the game, allowing a few cm of draft for the submerged paper folds.
const banks=new Float32Array((ZMAX+1)*4*2);
for(let i=0;i<banks.length/2;i++){
  const z=i*.25,c=center(z),w=width(z);
  banks[2*i]=c-w;
  banks[2*i+1]=c+w;
}
const stoneRows=Array.from({length:ZMAX+1},()=>[]);
for(const {x,y,z,rx,ry,rz} of rocks){
  if(z<116||y+ry<level(z)-.045)continue;
  const f=clamp((level(z)-.045-y)/ry,0,1);
  const radius=max(rx,rz)*sqrt(1-f*f);
  const cap={x,z,radius};
  for(let j=Math.floor(z-radius-.5);j<=z+radius+.5;j++)stoneRows[j]?.push(cap);
}

function hull(id,x,z,length,yaw,random){
  const invMass=.30/(length*length*(.8+.4*random()));
  return {id,x,z,length,yaw,roll:0,pitch:0,vx:0,vz:0,spin:0,
    dx:sin(yaw),dz:cos(yaw),r:.232*length,k:.264*length,
    invMass,invInertia:invMass*6.5/(length*length),
    drag:7.4+.9*invMass+2*random(),phase:Math.PI*2*random(),windage:.75+.5*random(),
    wave:0,vorticity:0,trim:0,hit:0,grounded:false,capsized:false,heel:0,
    finishTime:null,rank:0,tip:z+.5*length*cos(yaw)};
}

// A broad fan released at once, with the edge of each row staggered.
// Leave room around the boulders and the longer folded red hull.
function lineup(count,seed,redX){
  const random=rand(seed),boats=[];
  for(let row=0;boats.length<count;row++){
    const reach=startZ-.70*row,c=center(reach),w=width(reach)*.855;
    const columns=Math.floor(2*w/.37);
    for(let j=0;j<columns&&boats.length<count;j++){
      const u=(2*j+1)/columns-1;
      const x=c+u*w+.055*(random()-.5)+.065*(row%2);
      const z=reach-.5*u*u+.18*sin(.79*x+.21*row)+.21*(random()-.5);
      if(stoneRows[Math.floor(z)].some(o=>(x-o.x)**2+(z-o.z)**2<(o.radius+.36)**2))continue;
      boats.push(hull(boats.length,x,z,.493+.083*random(),(random()-.5)*.40,random));
    }
  }
  let slot=0;
  for(let i=1;i<boats.length;i++){
    const a=boats[i],b=boats[slot];
    if(a.z>startZ-.6&&abs(a.x-redX)<abs(b.x-redX))slot=i;
  }
  const {x,z}=boats[slot];
  boats[slot]=boats[0];
  boats[slot].id=slot;
  boats[0]=hull(0,x,z,.682,.016,random);
  // The front row lines up with the release rope. Boats farther back
  // are free to turn and spread, then settle under the same contact
  // constraints used during the race.
  const scatter=rand(seed^0x7a2de);
  for(const b of boats){
    const f=clamp((startZ-1-b.z)*.65,0,1);
    b.x+=.42*f*(scatter()-.5);
    b.z+=.76*f*(scatter()-.5);
    b.yaw+=1.4*f*(scatter()-.5);
    b.dx=sin(b.yaw);b.dz=cos(b.yaw);
  }
  return boats;
}

// Both keels are capsules. Two projections locate the interacting sections
// without a polygon intersection. Starting halfway along their overlap
// avoids fictitious torques when two parallel boats touch broadside.
function collide(a,b,dx,dz){
  const along=dx*a.dx+dz*a.dz,dot=a.dx*b.dx+a.dz*b.dz;
  const end=dx*b.dx+dz*b.dz,angle=1-dot*dot;
  const t=clamp(angle>.005?(along-dot*end)/angle:.5*along,-a.k,a.k);
  const v=clamp(t*dot-end,-b.k,b.k);
  const u=clamp(along+v*dot,-a.k,a.k);
  dx+=v*b.dx-u*a.dx;
  dz+=v*b.dz-u*a.dz;
  const limit=a.r+b.r,d2=dx*dx+dz*dz;
  if(d2>=limit*limit)return;
  const d=sqrt(d2),nx=d?dx/d:a.dz,nz=d?dz/d:-a.dx;
  const ma=a.invMass,mb=b.invMass;
  const correction=.86*(limit-d)/(ma+mb);
  a.x-=ma*correction*nx;a.z-=ma*correction*nz;
  b.x+=mb*correction*nx;b.z+=mb*correction*nz;
  const la=u*(a.dz*nx-a.dx*nz),lb=v*(b.dz*nx-b.dx*nz);
  const approach=(a.vx-b.vx)*nx+(a.vz-b.vz)*nz+a.spin*la-b.spin*lb;
  if(approach<=0)return;
  const j=1.08*approach/(ma+mb+la*la*a.invInertia+lb*lb*b.invInertia);
  a.vx-=ma*j*nx;a.vz-=ma*j*nz;a.spin-=j*la*a.invInertia;
  b.vx+=mb*j*nx;b.vz+=mb*j*nz;b.spin+=j*lb*b.invInertia;
  a.hit-=j*ma*(a.dz*nx-a.dx*nz);
  b.hit+=j*mb*(b.dz*nx-b.dx*nz);
}

function deflect(b,nx,nz,dist,lever){
  b.x+=nx*dist;b.z+=nz*dist;
  const cross=b.dz*nx-b.dx*nz;
  const r=lever*cross;
  const normal=b.vx*nx+b.vz*nz+r*b.spin;
  if(normal>=0)return;
  const impulse=-normal/(b.invMass+b.invInertia*r*r);
  b.vx+=impulse*b.invMass*nx;
  b.vz+=impulse*b.invMass*nz;
  b.spin+=impulse*r*b.invInertia;
  b.hit+=impulse*b.invMass*cross;
}

function shore(b){
  const z=clamp(b.z,0,ZMAX-.25),i=Math.floor(z*4)*2,t=4*z-i*.5;
  const lo=banks[i]+t*(banks[i+2]-banks[i]);
  const hi=banks[i+1]+t*(banks[i+3]-banks[i+1]);
  if(b.x-lo<.9||hi-b.x<.9){
    const left=b.x-lo<hi-b.x,edge=left?i:i+1;
    const slope=(banks[edge+2]-banks[edge])*4;
    const nx=(left?1:-1)/sqrt(1+slope*slope),nz=-slope*nx;
    const normal=b.dx*nx+b.dz*nz;
    const dist=b.r+.04+b.k*abs(normal)-nx*(b.x-(left?lo:hi));
    if(dist>0)deflect(b,nx,nz,dist,normal>0?-b.k:b.k);
  }
  const stones=stoneRows[Math.floor(z)];
  for(let j=0;j<stones.length;j++){
    const o=stones[j],limit=o.radius+b.r;
    let dx=b.x-o.x,dz=b.z-o.z;
    if(abs(dx)>limit+b.k||abs(dz)>limit+b.k)continue;
    const arm=clamp(-dx*b.dx-dz*b.dz,-b.k,b.k);
    dx+=arm*b.dx;dz+=arm*b.dz;
    const d2=dx*dx+dz*dz;
    if(d2>=limit*limit)continue;
    const d=sqrt(d2);
    deflect(b,d?dx/d:1,d?dz/d:0,limit-d,arm);
  }
  if(b.z>=ZMAX-1){b.z=ZMAX-1;b.vx=b.vz=b.spin=0;}
}

export function createRegatta(sim,{count=1000,seed=926,wind=1,redX=-13.1}={}){
  if(!Number.isInteger(count)||count<1||count>1000)throw RangeError('Expected 1–1000 boats');
  const boats=[],crossings=[];
  const current={wave:0,turbulence:0},ahead={wave:0};
  const pairs=new Uint16Array(16*count);
  const sample=(sim.sampleParticle??sim.sample).bind(sim);
  const heads=new Int32Array(128*128),next=new Int32Array(count);
  let elapsed=0,tick=0,finished=0,winner=null,heroRank=0,leader=null;

  // Cell width exceeds every hull's length. Insert in order so each
  // pair is tested only once. No lists or pairs allocated per frame.
  function separate(){
    heads.fill(-1);
    let used=0;
    for(let i=0;i<count;i++){
      const b=boats[i],x=Math.floor(b.x/.70),z=Math.floor(b.z/.70);
      for(let row=z-1;row<=z+1;row++){
        const off=(row&127)<<7;
        for(let col=x-1;col<=x+1;col++){
          for(let j=heads[off+(col&127)];j>=0;j=next[j]){
            const a=boats[j],dx=b.x-a.x,dz=b.z-a.z;
            const reach=.5*(a.length+b.length);
            if(dx*dx+dz*dz<reach*reach){
              collide(a,b,dx,dz);
              if(used<pairs.length){pairs[used++]=i;pairs[used++]=j;}
            }
          }
        }
      }
      const key=((z&127)<<7)+(x&127);
      next[i]=heads[key];heads[key]=i;
    }
    for(let i=0;i<count;i++)shore(boats[i]);
    // A push can propagate through several hulls at once. Revisit
    // nearby pairs in both directions, then enforce shore clearance.
    for(let i=used;i>0;){
      const a=boats[pairs[--i]],b=boats[pairs[--i]];
      collide(a,b,b.x-a.x,b.z-a.z);
    }
    for(let i=0;i<count;i++)shore(boats[i]);
    for(let i=0;i<used;){
      const b=boats[pairs[i++]],a=boats[pairs[i++]];
      collide(a,b,b.x-a.x,b.z-a.z);
    }
    for(let i=0;i<count;i++)shore(boats[i]);
  }
  function positions(){
    const hero=boats[0];
    heroRank=hero.rank||1;leader=winner??hero;
    for(let i=1;i<count;i++){
      const b=boats[i];
      if(!hero.rank&&(b.rank||b.tip>hero.tip))heroRank++;
      if(!winner&&b.tip>leader.tip)leader=b;
    }
  }
  function reset(){
    elapsed=tick=finished=0;winner=null;
    const initial=lineup(count,seed,redX);
    for(let i=0;i<count;i++){
      if(boats[i])Object.assign(boats[i],initial[i]);
      else boats[i]=initial[i];
    }
    for(let i=0;i<10;i++)separate();
    for(const b of boats)b.tip=b.z+.5*b.length*b.dz;
    positions();
  }
  function drift(b,t){
    const {x,z}=b;
    sample(x,z,current);
    b.wave=current.wave;
    // Stagger the bow soundings. The velocity difference along the
    // fold gives the turning rate in local shear and the two wave
    // elevations give the inclination under the hull.
    if((tick+b.id)%5===0||tick===0){
      sample(x+b.k*b.dx,z+b.k*b.dz,ahead);
      const turn=((ahead.vx-current.vx)*b.dz-(ahead.vz-current.vz)*b.dx)/b.k;
      b.vorticity=clamp(turn,-2.4,2.4);
      b.trim=clamp((current.wave-ahead.wave)/b.k,-.19,.19);
    }
    const agitation=current.turbulence;
    // Small advected sub-grid vortices: the curl of two crossing
    // trigonometric stream functions. Nearby folds see the same eddy.
    const phase=1.78*x+.64*z-.91*t;
    const curl=1.09*x-1.63*z+1.55*t;
    const rough=(.043+.29*agitation)*min(1,4*(abs(current.vx)+abs(current.vz)));
    const a=rough*sin(phase),d=rough*sin(curl);
    const air=wind*b.windage*(b.capsized?.22:1)*(.038+.022*sin(.72*t+.21*x+.23*z));
    const u=current.vx+.36*a-.92*d+air;
    const v=current.vz-a-.61*d+.67*air;
    b.grounded=current.depth<.078;
    const grip=b.grounded?.10:1,drag=step*b.drag;
    b.vx+=drag*(u*grip-b.vx);b.vz+=drag*(v*grip-b.vz);
    // A damped keel comes into line with the current. Use its cross
    // product, which is continuous even when a boat turns broadside.
    const slip=b.dz*u-b.dx*v;
    const align=11*slip+3.8*b.vorticity+4.5*a;
    b.spin=clamp(b.spin+step*(align-5.6*b.spin),-3,3);
    b.yaw+=step*b.spin;b.dx=sin(b.yaw);b.dz=cos(b.yaw);
    b.x+=step*b.vx;b.z+=step*b.vz;
    b.hit*=.82;
    // Successive broadside blows can overcome the righting moment.
    // Once inverted the fold retains less windage but keeps drifting.
    if(!b.capsized&&abs(b.hit)>.78){b.capsized=true;b.heel=Math.sign(b.hit)*Math.PI;}
    const roll=b.capsized?b.heel:
      clamp(.23*b.hit-.095*b.spin+.36*d+.043*sin(t*4.5+b.phase),-.75,.75);
    b.roll+=step*(b.capsized?5:10)*(roll-b.roll);
    b.pitch+=8*step*(b.trim+.028*sin(5.7*t+b.phase)+.048*(v-b.vz)-b.pitch);
  }
  function advance(){
    const t=tick*step;
    for(let i=0;i<count;i++)drift(boats[i],t);
    separate();
    // Interpolate bow crossings, then time-sort only this tick's
    // finishers. Sub-frame differences count even on a slow display.
    crossings.length=0;
    for(let i=0;i<count;i++){
      const b=boats[i],tip=b.z+.5*b.length*b.dz;
      if(!b.rank&&tip>=finishZ){
        b.finishTime=t+step*(finishZ-b.tip)/(tip-b.tip);
        crossings.push(b);
      }
      b.tip=tip;
    }
    if(crossings.length){
      crossings.sort((a,b)=>a.finishTime-b.finishTime);
      for(const b of crossings)b.rank=++finished;
      winner??=crossings[0];
    }
    tick++;
  }
  function update(dt){
    if(!(dt>0)||!Number.isFinite(dt))return;
    elapsed+=dt;
    const ticks=Math.floor(elapsed/step+1e-8);
    while(tick<ticks)advance();
    positions();
  }
  reset();
  // A render-clock caller can advance to an absolute timestamp by
  // subtracting both the completed tick and the pending fraction.
  return {boats,finishZ,update,reset,get time(){return tick*step},
    get fraction(){return elapsed-tick*step},
    get winner(){return winner},get finished(){return finished},
    get heroRank(){return heroRank},get leader(){return leader}};
}
