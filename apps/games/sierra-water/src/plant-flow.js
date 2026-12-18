// One damped bend per rooted cluster, shared by all render passes.
import * as T from 'three'
import {level,smooth,clamp,center,width,ZMIN,ZMAX} from './world.js'
import {lakeModes} from './lake-swell.js'
import {poolWeight} from './pool-reach.js'
import {windX,windZ} from './shoal.js'
import {waveBands,dispersion} from './spectrum.js'

const roots=1024
const peak=2*Math.PI/waveBands[0].peak,frequency=dispersion(peak)

// Roots never move across the bank. Cache the hydraulic cell and its
// metric so a pressure wave can pass through between the 8 Hz flow ticks.
function cell(s,{nx,nz}){
  const {x,z}=s,u=(x-center(z))/width(z)
  const i=clamp((.5+.5*u)*nx-.5,0,nx-1.000001)
  const j=clamp((z-ZMIN)*nz/(ZMAX-ZMIN)-.5,0,nz-1.000001)
  s.k=(j|0)*nx+(i|0);s.n=nx
  s.u=i%1;s.v=j%1;s.dx=.5*nx/width(z);s.dz=nz/(ZMAX-ZMIN)
  s.skew=center(z+.5)-center(z-.5)+u*(width(z+.5)-width(z-.5))
}
function read({k,n,u,v},r){
  return (1-v)*((1-u)*r[k]+u*r[k+1])+v*((1-u)*r[k+n]+u*r[k+n+1])
}

export function createPlantFlow(ctx){
  const data=new Float32Array(roots*4)
  const texture=new T.DataTexture(data,roots,1,T.RGBAFormat,T.FloatType)
  texture.needsUpdate=true
  const pair=[0,1],shift=new Float64Array(8),waves=new Float64Array(16)
  const column={}
  let count=0,clock=0,last,dt,history,boat,revision,wind,back,sea
  let a,b,c,d,decay,head,facing,start,end,published
  function attach(root,h,cluster){
    if(count===roots)throw Error('Meadow exceeds bend texture')
    const {x,y,z,first}=root
    return {x,y,z,h,first,cluster,id:count++,last:NaN,revision:NaN,px:0,pz:0,vx:0,vz:0,
      depth:0,gain:0,offset:0,basis:null,pool:z<0?poolWeight(x,z):0}
  }
  function begin(step,time,craft){
    last=Math.abs(time-clock-step)<1e-5?clock:NaN
    clock=time;dt=step;boat=craft;published=false
    const {sim,params,water}=ctx
    history=sim?.flowHistory?.()
    if(history){
      start=(history.firstImpact-1)*sim.grid.nx
      end=(history.lastImpact+1)*sim.grid.nx
    }
    revision=sim?.flowRevision??time
    wind=params.wind??1
    back=water?.headSea?.value??(params.fromLake===false?0:1)
    sea=water?.lake
    const norm=wind/Math.sqrt((1-back)**2+back**2)
    head=norm*(1-back);facing=norm*back
    if(sea)for(let i=0;i<4;i++){
      const p=lakeModes[i].omega*time
      waves[i]=head*Math.cos(p);waves[i+4]=head*Math.sin(p)
      waves[i+8]=-facing*Math.cos(p);waves[i+12]=facing*Math.sin(p)
    }
    // Solve x″ + 2 f x′ + (w² + f²)(x − target) = 0 over the frame.
    // Use game seconds even when the bed advances by days.
    const f=5.4,w=7.5,e=Math.exp(-f*dt)
    b=e*Math.sin(w*dt)/w
    a=e*Math.cos(w*dt)+f*b
    c=-(w*w+f*f)*b
    d=a-2*f*b
    decay=Math.exp(-2.4*dt)
  }
  function crossing(s){
    // Sample both incident directions once, with their own shoaling phase.
    const {x,z}=s,r=s.basis=new Float32Array(16)
    ctx.water.shoal.sample(x,z,pair,.5,shift)
    for(let j=0;j<4;j++){
      const m=lakeModes[j],p=m.x*x+m.z*z,f=p+m.f+shift[j],b=p+m.r+shift[j+4]
      const scale=pair[1]*smooth(160,174,z)*m.a*m.omega/Math.hypot(m.x,m.z)
      r[j]=scale*Math.cos(f);r[j+4]=scale*Math.sin(f)
      r[j+8]=scale*Math.cos(b);r[j+12]=scale*Math.sin(b)
    }
    return r
  }
  function update(s,offset){
    const {x,z,h,id}=s,i=4*id,{sim,game}=ctx
    const reset=s.last!==last
    if(!reset&&dt===0)return
    s.last=clock
    // The local pool replaces the surface current at the grass canopy.
    // Elsewhere shelter the depth-averaged current close to the bed.
    if(reset||s.revision!==revision||s.offset!==offset){
      s.revision=revision;s.offset=offset
      const field=sim?.grid
      const depth=level(z)-s.y-offset+(sim?.surging?sim.stage(z):0)
      s.depth=Math.max(.24,depth)
      const shade=.25+.14*smooth(.1,.88,h)
      if(field){
        if(s.k===undefined)cell(s,field)
        s.vx=read(s,field.vx)*shade
        s.vz=read(s,field.vz)*shade
      }
      if(s.pool&&sim?.pool){
        sim.pool.sample(x,z,depth-.63*h,column)
        s.vx+=s.pool*(column.vx-s.vx)
        s.vz+=s.pool*(column.vz-s.vz)
      }
      const band=ctx.low?peak:1
      s.gain=smooth(.2,.52,depth)*Math.cosh(band*Math.min(.63*h,s.depth))/Math.sinh(band*s.depth)
    }
    let vx=s.vx,vz=s.vz
    if(wind&&sea&&z>160){
      // Airy orbital velocity in the long crossing band, k ~ 1 rad/m.
      const r=s.basis||crossing(s)
      for(let j=0;j<4;j++){
        const u=s.gain*(r[j]*waves[j]+r[j+4]*waves[j+4]+r[j+8]*waves[j+8]+r[j+12]*waves[j+12])
        vx+=lakeModes[j].x*u;vz+=lakeModes[j].z*u
      }
    }else if(wind&&!sea&&ctx.water?.wind?.heightAt){
      // Economy has no crossing band. Share a staggered 8 Hz sample
      // of the spectral water height among adjacent shoots.
      const g=s.cluster,tick=Math.floor(8*clock+g.phase)
      if(g.tick!==tick){
        const sample=ctx.water.wind.heightAt
        const f=head?head*sample(g.x,g.z,0,clock,0):0
        const r=facing?facing*sample(g.x,g.z,0,clock,1):0
        g.velocity=.88*frequency*(f-r)
        g.tick=tick
      }
      vx+=windX*g.velocity*s.gain;vz+=windZ*g.velocity*s.gain
    }
    if(reset)s.px=s.pz=0
    s.px*=decay;s.pz*=decay
    const k=s.k
    if(history&&k>=start&&k<end){
      // du/dt = -g grad(eta) for the live impact and long wake alone.
      const {u,v}=s,j=k+s.n,r=history.impact
      const gx=s.dx*((1-v)*(r[k+1]-r[k])+v*(r[j+1]-r[j]))
      const gz=s.dz*((1-u)*(r[j]-r[k])+u*(r[j+1]-r[k+1]))-s.skew*gx
      const g=9.81*(1-decay)/2.4
      s.px-=g*gx;s.pz-=g*gz
    }
    vx+=s.px;vz+=s.pz
    if(boat){
      const u=x-boat.x,v=z-boat.z
      // The hydraulic grid misses narrow sheets and the screw. Follow the
      // footprints in wake.js and silt.js, tapering down to canopy depth.
      if(game.launch&&u*u+v*v<72){
        const side=u*boat.c-v*boat.s,across=Math.abs(side)
        const aft=-u*boat.s-v*boat.c-2,drive=game.throttle??0
        const reach=1-smooth(.64,1.21+.55*drive,s.depth-.72*h)
        const r=.395+.155*Math.max(0,aft)
        const jet=drive*Math.exp(-side*side/(r*r))*smooth(-.56,.23,aft)*(1-smooth(.28,4.93,aft))
        const sheet=Math.min(1,game.speed*.124)*smooth(.23,.65,across)*
          (1-smooth(1.83,3.1,across))*smooth(-2.83,-1.91,aft)*(1-smooth(1.03,5.89,aft))
        const out=Math.sign(side)*reach*(1.28*sheet+.68*jet)
        vx+=out*boat.c-reach*2.67*jet*boat.s
        vz-=out*boat.s+reach*2.67*jet*boat.c
      }else if(!game.launch&&game.blade?.wet>0){
        const o=game.blade
        const near=o.wet*(1-smooth(.34,.74,s.depth-.72*h))*
          (1-smooth(.02,.42,(x-o.x)**2+(z-o.z)**2))
        vx+=.37*o.side*near;vz-=.53*near
      }
    }
    // Drag starts quadratic in speed. Bending reduces the exposed area.
    const speed2=vx*vx+vz*vz
    const bend=.78*Math.sqrt(speed2)/(speed2+.175)
    const gx=vx*bend,gz=vz*bend
    if(reset){
      data[i]=gx;data[i+1]=gz;data[i+2]=data[i+3]=0
    }else{
      const x=data[i]-gx,z=data[i+1]-gz,u=data[i+2],v=data[i+3]
      data[i]=gx+x*a+u*b
      data[i+1]=gz+z*a+v*b
      data[i+2]=x*c+u*d
      data[i+3]=z*c+v*d
    }
    if(!published){published=true;texture.needsUpdate=true}
  }
  function gauge(x,z){
    return {x,z,phase:count*.618%1,tick:NaN,velocity:0}
  }
  return {texture,attach,gauge,begin,update}
}
