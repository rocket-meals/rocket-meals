// Depth-integrated water on square world-space cells. All face fluxes are
// per metre. The two cells sharing a face receive opposite mass and shear
// increments. A bed step or a wall takes the difference in normal impulse.
const g=9.81,p=.5*g;

export function finiteVolume(nx,nz,dx,{drag=.013,cfl=.84,extra=0}={}){
  if(nx<2||nz<2||!Number.isInteger(nx)||!Number.isInteger(nz)||
    !(dx>0&&cfl>0&&cfl<=1&&drag>=0))throw new RangeError('Invalid water grid');
  const n=nx*nz,field=()=>new Float64Array(n);
  // Transfer only the conserved water state, diagnostics and mixing seed.
  // Reconstruct geometry and forcing from the shared terrain and flood.
  const state=new Float64Array(8+3*n+extra);
  const h=state.subarray(8,8+n),u=state.subarray(8+n,8+2*n),v=state.subarray(8+2*n,8+3*n);
  const bed=field(),dh=field(),du=field(),dv=field();
  const inlet=new Float64Array(nx),feed=inlet.slice(),side=inlet.slice(),tail=inlet.slice();
  let open=false;
  const volume=()=>h.reduce((a,b)=>a+b,0)*dx*dx;
  function start(seed=8870213){
    state.fill(0,0,8);
    state[6]=volume();
    state[7]=seed;
  }
  function budget(){
    const [seconds,steps,added,exported,roundoff,negative,initial]=state;
    const stored=volume();
    return {seconds,steps,added,exported,stored,initial,roundoff,negative,
      residual:initial+added-exported-stored};
  }
  // Audusse et al. (2004) hydrostatic reconstruction. Subtract each
  // cell's g*h²/2 from both of its faces. The two contributions cancel.
  // HLL transports normal momentum. Tangential velocity follows its donor.
  function faces(offset,rows,cols,normal,tangent,dn,dt,record){
    let i=0;
    for(let row=0;row<rows;row++){
      const end=row*nx+cols;
      for(;i<end;i++){
        const j=i+offset,a=h[i],b=h[j];
        if(a+b<=0)continue;
        const jump=bed[j]-bed[i];
        const l=Math.max(0,a-Math.max(0,jump)),r=Math.max(0,b+Math.min(0,jump));
        const x=normal[i],y=normal[j];
        if(l+r<=0){
          // Impermeable step above the wet cell. Use the excess pressure
          // from a reflected state. Limit suction to a dry wall.
          if(a)dn[i]-=a*Math.max(-p*a,x*(x+Math.abs(x)+Math.sqrt(g*a)));
          else dn[j]+=b*Math.max(-p*b,y*(y-Math.abs(y)-Math.sqrt(g*b)));
          continue;
        }
        const cl=Math.sqrt(g*l),cr=Math.sqrt(g*r);
        const lx=x-cl,ly=y-cr,rx=x+cl,ry=y+cr;
        // Select the two HLL bounds with exact 0/1 weights. This
        // avoids unpredictable branches as waves cross the bed steps.
        const a0=+(lx<ly),a1=+(rx>ry);
        const neg=a0*lx+(1-a0)*ly;
        // A dry cell at rest can contribute -0 at a critical front.
        const left=neg===0?Math.min(lx,ly):Math.min(0,neg);
        const right=Math.max(0,a1*rx+(1-a1)*ry);
        const lq=right*l*(x-left),rq=left*r*(right-y),w=1/(right-left);
        const q=(lq+rq)*w;
        const drop=p*(r*r-l*l);
        const push=(lq*x+rq*y-left*drop)*w;
        const shear=q*tangent[q>0?i:j];
        dh[i]-=q;dh[j]+=q;
        dn[i]-=push;dn[j]+=push-drop;
        dt[i]-=shear;dt[j]+=shear;
        if(record)record[i]=q;
      }
      i+=nx-cols;
    }
  }
  function edges(dt,record,sz){
    for(let i=0;i<n;i+=nx){
      const j=i+nx-1,x=u[i],y=u[j];
      du[i]+=h[i]*Math.max(-p*h[i],x*(x-Math.abs(x)-Math.sqrt(g*h[i])));
      du[j]-=h[j]*Math.max(-p*h[j],y*(y+Math.abs(y)+Math.sqrt(g*h[j])));
    }
    let added=0,removed=0;
    for(let i=0;i<nx;i++){
      const j=i+n-nx,x=v[i],y=v[j];
      if(!open){
        dv[i]+=h[i]*Math.max(-p*h[i],x*(x-Math.abs(x)-Math.sqrt(g*h[i])));
        dv[j]-=h[j]*Math.max(-p*h[j],y*(y+Math.abs(y)+Math.sqrt(g*h[j])));
      }else{
        const q=inlet[i];
        dh[i]+=q;du[i]+=q*side[i];dv[i]+=q*feed[i];
        added+=q;
        // At subcritical outflow keep v+2c on the outgoing characteristic.
        // Let a supercritical jet leave freely and forbid reverse inflow.
        const c=Math.sqrt(g*h[j]);
        const speed=Math.max(0,Math.min(.5*(sz+y),y>=c?y:y+2*(c-Math.sqrt(g*tail[i]))));
        const out=speed*h[j];
        dh[j]-=out;dv[j]-=out*speed;du[j]-=out*u[j];
        if(record)record[j]=out;
        removed+=out;
      }
    }
    state[2]+=added*dt*dx;
    state[3]+=removed*dt*dx;
  }
  function advance(seconds,flux=null){
    // Keep the running maxima local. Only the outlet needs the
    // previous downstream bound, once per adaptive substep.
    let sx=0,sz=0;
    for(let i=0;i<n;i++)if(h[i]>0){
      const c=Math.sqrt(g*h[i]);
      sx=Math.max(sx,Math.abs(u[i])+c);sz=Math.max(sz,Math.abs(v[i])+c);
    }
    while(seconds>1e-12){
      // HLL can remove at most H*(S+un)/2 through a face, where S is
      // the largest |un|+sqrt(gH) on that axis. Opposite un terms cancel.
      // The summed two-axis Courant bound therefore keeps H nonnegative.
      const dt=Math.min(seconds,cfl*dx/Math.max(.01,sx+sz));
      const scale=dt/dx,loss=drag*dt;
      if(flux)flux.fill(0);
      faces(1,nz,nx-1,u,v,du,dv,null);
      faces(nx,nz-1,nx,v,u,dv,du,flux);
      edges(dt,flux,sz);
      sx=sz=0;
      for(let i=0;i<n;i++){
        const old=h[i],H=old+scale*dh[i];
        if(H>1e-11){
          const a=u[i]*old+scale*du[i],b=v[i]*old+scale*dv[i];
          // Semi-implicit quadratic drag. A millimetre floor regularizes
          // velocity alone. No water is discarded in shallow films.
          const den=Math.max(.001,H);
          const m=den+loss*Math.sqrt(a*a+b*b)/den;
          const x=a/m,z=b/m,c=Math.sqrt(g*H);
          h[i]=H;u[i]=x;v[i]=z;
          sx=Math.max(sx,Math.abs(x)+c);sz=Math.max(sz,Math.abs(z)+c);
        }else{
          u[i]=v[i]=0;
          if(H<0){state[4]-=H*dx*dx;state[5]++;h[i]=0;}
          else h[i]=H;
        }
        dh[i]=du[i]=dv[i]=0;
      }
      seconds-=dt;state[0]+=dt;state[1]++;
    }
  }
  // Unresolved shear eddies redirect some of the relative velocity of
  // nearby parcels. Rotate in each pair's centre-of-mass frame. The equal
  // and opposite impulses preserve total momentum and kinetic energy.
  // The angular variance scales with dt / local eddy turnover time.
  function mix(dt,intensity){
    let seed=state[7];
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
    const across=random()>.5,step=across?1:nx;
    const span=random()<.32?2:3,offset=span*step;
    const phase=Math.floor(random()*2*span);
    const scale=intensity*Math.sqrt(3*dt/(dx*span));
    const cols=nx-(across?span:0),rows=nz-(across?0:span);
    for(let row=0;row<rows;row++){
      if(!across&&(row+phase)%(2*span)>=span)continue;
      const end=row*nx+cols;
      for(let i=row*nx;i<end;i++){
        if(across&&(i+phase)%(2*span)>=span)continue;
        const j=i+offset,a=h[i],b=h[j];
        if(a<.08||b<.08||h[i+step]<.08||h[j-step]<.08)continue;
        const x=u[i]-u[j],y=v[i]-v[j],speed2=x*x+y*y;
        if(speed2<.015)continue;
        const t=(2*random()-1)*scale*Math.sqrt(Math.sqrt(speed2));
        // Cayley rotation by 2 atan(t), bounded without trigonometry.
        const r=2*t/((1+t*t)*(a+b)),px=-r*(y+x*t),pz=r*(x-y*t);
        u[i]+=b*px;u[j]-=a*px;
        v[i]+=b*pz;v[j]-=a*pz;
      }
    }
    state[7]=seed;
  }
  return {h,u,v,bed,state,inlet,side,feed,tail,start,budget,advance,mix,open(){open=true}};
}
