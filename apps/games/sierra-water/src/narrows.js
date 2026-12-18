// Cartesian detail solve through the rock gardens at The Narrows.
// See MODEL.md for the coupling and the limits of the approximation.
import {center, width, level, ground, rocks, clamp, smooth, ZMIN} from './world.js';
import {finiteVolume} from './finite-volume.js';
import {initial} from './narrows-initial.js';

const left=-20,top=28,length=56,spacing=.5;
const inletRow=top-ZMIN,tailRow=inletRow+length-1;
const sq=x=>x*x;

// Also used by tools/narrows-start.mjs to prepare one equilibrium state.
export function narrowsGrid(dx=spacing,extra=0){
  const nx=Math.round(40/dx),nz=Math.round(length/dx),n=nx*nz;
  const X=i=>left+(i+.5)*dx,Z=j=>top+(j+.5)*dx;
  const water=finiteVolume(nx,nz,dx,{extra});
  const {bed,inlet,feed,side,tail}=water;
  const floor=new Float64Array(n),stone=new Float64Array(n).fill(-Infinity);
  for(let j=0;j<nz;j++){
    for(let i=0;i<nx;i++)floor[j*nx+i]=ground(X(i),Z(j));
  }
  // Use the same rotated ellipsoids as the transport and collision grids.
  for(const {x,z,y,rx,ry,rz,rot} of rocks){
    const r=Math.max(rx,rz),c=Math.cos(rot),s=Math.sin(rot);
    const j0=Math.max(0,Math.floor((z-r-top)/dx)),j1=Math.min(nz,Math.ceil((z+r-top)/dx));
    const i0=Math.max(0,Math.floor((x-r-left)/dx)),i1=Math.min(nx,Math.ceil((x+r-left)/dx));
    for(let j=j0;j<j1;j++){
      const d=Z(j)-z;
      for(let i=i0;i<i1;i++){
        const a=X(i)-x;
        const t=sq((c*a-s*d)/rx)+sq((s*a+c*d)/rz);
        if(t<1){
          const k=j*nx+i;
          stone[k]=Math.max(stone[k],y+ry*Math.sqrt(1-t));
        }
      }
    }
  }
  for(let k=0;k<n;k++)bed[k]=Math.max(stone[k],floor[k]);
  const upstream=level(Z(0)),downstream=level(Z(nz-1));
  const slope=center(top+dx)-center(top);
  function boundary(q,rise=0,back=0){
    let area=0;
    for(let i=0;i<nx;i++){
      const depth=Math.max(0,upstream+rise-bed[i]);
      inlet[i]=depth*Math.sqrt(depth);
      area+=inlet[i];
      tail[i]=Math.max(0,downstream+back-bed[n-nx+i]);
    }
    const scale=q/(dx*area);
    for(let i=0;i<nx;i++){
      const depth=Math.max(0,upstream+rise-bed[i]);
      feed[i]=Math.min(9,scale*Math.sqrt(depth));
      side[i]=feed[i]*slope/dx;
      inlet[i]*=scale;
    }
  }
  water.open();
  return Object.assign(water,{nx,nz,n,dx,X,Z,floor,stone,boundary});
}

// Packed depth and two velocity components. A single zero byte represents
// any dry cell. Wet cells keep 11, 10 and 10 bits respectively.
function restore({h,u,v,start}){
  const bytes=atob(initial);
  let k=0;
  for(let i=0;i<h.length;i++){
    const a=bytes.charCodeAt(k++);
    if(!a){h[i]=u[i]=v[i]=0;continue;}
    const bits=(a&127)|(bytes.charCodeAt(k++)<<7)|(bytes.charCodeAt(k++)<<15)|(bytes.charCodeAt(k++)<<23);
    h[i]=(bits&2047)*.002;
    u[i]=((bits>>11&1023)-512)*.02;
    v[i]=((bits>>21)-512)*.02;
  }
  if(k!==bytes.length)throw new Error('Invalid Narrows seed');
  start();
}

// Preserve the global stage, erodible volume and cross-section discharges.
// Feed the terrain, hydrograph and downstream level into the finer grid,
// then publish the resolved pressure relief and part of the local shear.
export function createNarrows(grid){
  const w=grid.nx,m=w*length,first=w*inletRow;
  const field=()=>new Float64Array(m);
  const tile=narrowsGrid(spacing,m);
  const {nx,nz,n,dx,X,Z,h,u,v,floor,stone,bed}=tile;
  const mean=tile.state.subarray(8+3*n);

  // Bilinear maps both ways. The axes of the local solver stay Cartesian
  // through bends so there is no missing curvature term in its momentum.
  const row=new Uint32Array(n),xw=new Float32Array(n),zw=new Float32Array(n);
  for(let j=0;j<nz;j++){
    const z=Z(j),mid=center(z),W=width(z),b=z-ZMIN-.5;
    for(let i=0;i<nx;i++){
      const k=nx*j+i,a=((X(i)-mid)/W+1)*.5*w-.5;
      if(a<0||a>=w-1)continue;
      row[k]=(b|0)*w+(a|0);
      xw[k]=a-(a|0);
      zw[k]=b-(b|0);
    }
  }
  function updateBed(){
    const a=grid.erosion;
    for(let k=0;k<n;k++){
      const r=row[k];
      if(!r)continue;
      const l=a[r]+(a[r+1]-a[r])*xw[k],b=a[r+w]+(a[r+w+1]-a[r+w])*xw[k];
      bed[k]=Math.max(stone[k],floor[k]+l+(b-l)*zw[k]);
    }
  }
  const cell=new Uint32Array(m),fraction=field();
  const stage=new Float64Array(length),taper=stage.slice();
  for(let j=0;j<length;j++){
    const z=top+j+.5,W=width(z),mid=center(z);
    stage[j]=level(z);
    taper[j]=smooth(0,9,j)*(1-smooth(length-10,length-1,j));
    for(let i=0;i<w;i++){
      const a=(mid+W*((2*i+1)/w-1)-left)/dx-.5,k=w*j+i;
      cell[k]=nx*(j*2)+(a|0);
      fraction[k]=a-(a|0);
    }
  }

  // Wet-weighted restriction to the river grid. Exclude dry rock summits
  // from the averages or the bilinear filter can invent pressure spikes.
  const mass=field(),eta=field(),vx=field(),vz=field(),depth=field(),anomaly=field();
  const horizontal=field(),support=field();
  function restrict(dt){
    const relax=1-Math.exp(-dt/.62);
    for(let j=0;j<length;j++)for(let k=w*j;k<w*(j+1);k++){
      const r=cell[k],s=fraction[k];
      const a=(1-s)*Math.min(1,h[r]*8),b=s*Math.min(1,h[r+1]*8);
      const c=(1-s)*Math.min(1,h[r+nx]*8),d=s*Math.min(1,h[r+nx+1]*8);
      const sum=a+b+c+d;
      mass[k]=.5*sum*smooth(.03,.24,grid.depth[first+k]);
      if(!mass[k]){
        eta[k]=vx[k]=vz[k]=depth[k]=anomaly[k]=0;
        mean[k]=999;
        continue;
      }
      depth[k]=(a*h[r]+b*h[r+1]+c*h[r+nx]+d*h[r+nx+1])/sum;
      eta[k]=(a*(h[r]+bed[r])+b*(h[r+1]+bed[r+1])
        +c*(h[r+nx]+bed[r+nx])+d*(h[r+nx+1]+bed[r+nx+1]))/sum-stage[j];
      // Resolve the moving part of a crest independently of the steady
      // backwater. Pressure impulses can travel through a stationary jump.
      if(mean[k]===999)mean[k]=eta[k];
      anomaly[k]=eta[k]-mean[k];
      mean[k]+=relax*anomaly[k];
      vx[k]=(a*u[r]+b*u[r+1]+c*u[r+nx]+d*u[r+nx+1])/sum;
      vz[k]=(a*v[r]+b*v[r+1]+c*v[r+nx]+d*v[r+nx+1])/sum;
    }
    // Separable triangular kernel, roughly 2 m RMS in each direction.
    for(let j=0;j<length;j++)for(let i=0;i<w;i++){
      const k=w*j+i;
      let total=0,weight=0;
      for(let di=-Math.min(i,9),last=Math.min(w-i-1,9);di<=last;di++){
        const a=(10-Math.abs(di))*mass[k+di];
        total+=a*eta[k+di];
        weight+=a;
      }
      horizontal[k]=total;
      support[k]=weight;
    }
  }
  function project(flow,water,dt,baseWave,height){
    restrict(dt);
    for(let j=1;j<length-1;j++){
      const intensity=clamp(Math.sqrt(flow+water.excess[inletRow+j]/60),.55,1.14);
      // Weak discharge leaves the receiving channel only partly wet.
      // Retain the transport velocity as the local steering weight fades.
      const steer=smooth(.62,1,intensity);
      const lo=-Math.min(j,4),hi=Math.min(length-j-1,4);
      for(let i=0;i<w;i++){
        const k=w*j+i,g=k+first;
        if(!mass[k])continue;
        let total=0,weight=0;
        for(let dj=lo;dj<=hi;dj++){
          const t=5-Math.abs(dj);
          total+=t*horizontal[k+w*dj];
          weight+=t*support[k+w*dj];
        }
        const relief=eta[k]-total/weight;
        const blend=.78*taper[j]*mass[k];
        // The aerated surface roller of a jump extends upstream of the
        // sequent-depth maximum. Estimate the lost streamwise velocity
        // head over two metres. Require both deceleration and thickening.
        const downstream=k+2*w;
        let roller=0;
        if(downstream<m&&mass[downstream]&&vz[k]>0){
          const rise=eta[downstream]-eta[k];
          const head=(vz[k]*vz[k]-vz[downstream]*vz[downstream])/(2*9.81);
          // These are the zero ends of the same three smooth ramps.
          if(rise>.04&&head>.04&&depth[k]>.26){
            const front=smooth(.26,.84,depth[k])*smooth(.95,1.55,vz[k]/Math.sqrt(9.81*depth[k]))
              *smooth(.04,.32,rise)*smooth(.04,.36,head)*mass[downstream];
            const moving=anomaly[downstream]+.5*anomaly[k+w];
            roller=front*(.22+.16*Math.tanh(19*moving));
          }
        }
        const crest=clamp(.32*intensity*Math.tanh(relief/.27)+intensity*roller,-.21,.32);
        baseWave[g]+=blend*(crest-baseWave[g]);
        grid.wave[g]=baseWave[g]+height[g];
        grid.vx[g]+=blend*steer*.26*Math.tanh((vx[k]-grid.vx[g])/1.6);
        grid.vz[g]+=blend*steer*.34*Math.tanh((vz[k]-grid.vz[g])/2);
        // Convergence in a wet roller feeds the live whitewater source.
        const drop=Math.max(0,vz[k-w]-vz[k+w])*mass[k-w]*mass[k+w];
        grid.turbulence[g]=Math.min(1,grid.turbulence[g]+blend*intensity*Math.min(.22,.075*drop+.34*roller));
      }
    }
  }
  function update(flow,water,dt,baseWave,height){
    updateBed();
    if(dt){
      tile.boundary(60*flow+water.narrowsExcess,water.rise[inletRow],water.rise[tailRow]);
      for(let pass=0;pass<2;pass++){
        tile.mix(.5*dt,.89);
        tile.advance(.5*dt);
      }
    }
    project(flow,water,dt,baseWave,height);
  }
  return {state:tile.state,budget:tile.budget,reset(){restore(tile);mean.fill(999);},update};
}
