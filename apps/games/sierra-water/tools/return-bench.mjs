// Run with Node 24. Independent CPU source integral and software models of
// the six- and eight-sample return-light.js filters. No renderer or assets.
import assert from 'node:assert/strict';
import {returnWind} from '../src/return-light.js';
import {waveSeeds,periods,spatialFrequency,dispersion} from '../src/spectrum.js';

const {sqrt,sin,cos,floor,max,min,abs,PI,f16round:half}=Math;
assert(half,'Use Node 24 or newer for Math.f16round');
const args=new Set(process.argv.slice(2));
const tuning=args.has('--downstream'),quick=args.has('--quick');
const frames=(tuning?[0,2,4,6]:[1,3,5,7]).slice(0,quick?1:4);
const elevations=quick?[.249]:[.249,.132,.812,.367];
const winds=quick?[1]:[.25,1,1.9];
const spacing=args.has('--fine') ? .0025 : .004;
const variants=['raw8','balanced8','raw6','balanced6','aperture6','sierra'];
const N=128,W=384,H=80,step=.015,X=3.24,Z=220.15;
const empty=()=>new Float64Array(W*H);
const clamp=(x,l,u)=>max(l,min(u,x));
function smooth(a,b,x){
  const u=clamp((x-a)/(b-a),0,1);
  return u*u*(3-2*u);
}
function fresnel(c){
  const n=1.333,t=sqrt(1-(1-c*c)/(n*n));
  return .5*(((c-n*t)/(c+n*t))**2+((t-n*c)/(t+n*c))**2);
}
function sun(c){
  const s=sqrt(1-c*c),ex=(c>.7?-.374:-.351)/s,ez=sqrt(1-ex*ex);
  return {c,s,ex,ez,flat:s*fresnel(c)};
}

// Independent unnormalised inverse DFT by two separable sums. The input
// complex modes, dispersion and periods are the game's. Take the real part.
const seeds=waveSeeds(N,!tuning);
const cs=Float64Array.from({length:N*N},(_,i)=>cos(2*PI*(i%N)*floor(i/N)/N));
const sn=Float64Array.from({length:N*N},(_,i)=>sin(2*PI*(i%N)*floor(i/N)/N));
function band(b,t){
  const length=periods[b],size=N*N;
  let re=new Float64Array(size),im=new Float64Array(size);
  for(let i=0;i<size;i++){
    const k=2*PI*Math.hypot(spatialFrequency(i%N,N),spatialFrequency(floor(i/N),N))/length;
    const a=dispersion(k)*t,p=seeds[4*i+2*b],q=seeds[4*i+2*b+1];
    re[i]=p*cos(a)+q*sin(a);
    im[i]=q*cos(a)-p*sin(a);
  }
  for(let pass=0;pass<2;pass++){
    const r=new Float64Array(size),j=new Float64Array(size);
    for(let z=0;z<N;z++)for(let x=0;x<N;x++){
      let a=0,b=0;
      for(let i=0;i<N;i++){
        const idx=i+z*N,h=cs[i+x*N],v=sn[i+x*N];
        a+=re[idx]*h-im[idx]*v;
        b+=im[idx]*h+re[idx]*v;
      }
      r[z+N*x]=a;
      j[z+N*x]=b;
    }
    re=r;im=j;
  }
  const h=re.map(half),gain=1.1*N/length;
  const m=new Float64Array(2*size);
  for(let z=0;z<N;z++)for(let x=0;x<N;x++){
    const i=2*(x+N*z);
    m[i]=half(.5+gain*(h[((x-1)&127)+z*N]-h[((x+1)&127)+z*N]))-.5;
    m[i+1]=half(.5+gain*(h[x+N*((z-1)&127)]-h[x+N*((z+1)&127)]))-.5;
  }
  const mip=[m];
  for(let n=N/2;n>=1;n/=2){
    const a=mip.at(-1),out=new Float64Array(2*n*n);
    for(let i=0;i<out.length;i++){
      const k=4*(floor(i/2)%n)+8*n*floor(i/(2*n))+(i&1);
      out[i]=half(.5+.25*(a[k]+a[k+2]+a[k+4*n]+a[k+4*n+2]))-.5;
    }
    mip.push(out);
  }
  return {length,h,mip};
}
const fields=frames.map(frame=>periods.map((_,b)=>band(b,(12+frame*22)/10)));

// Continuous height and its analytic derivatives on the periodic grid.
// The forward calculation never samples the filter's normal map or Jacobian.
const row=new Float64Array(4),dx=new Float64Array(4);
function cubic(t,a,b,c,d){
  return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(-a+3*b-3*c+d)));
}
function derivative(t,a,b,c,d){
  return .5*(c-a)+t*((2*a-5*b+4*c-d)+1.5*t*(-a+3*b-3*c+d));
}
let gx=0,gz=0;
function height(field,x,z,grad){
  const {h,length}=field,r=N/length;
  const a=r*x-.5,b=r*z-.5,i=floor(a),j=floor(b),u=a-i,v=b-j;
  for(let k=0;k<4;k++){
    const s=N*((j+k-1)&127);
    const l=h[s+((i-1)&127)],m=h[s+(i&127)],n=h[s+((i+1)&127)],o=h[s+((i+2)&127)];
    row[k]=cubic(u,l,m,n,o);
    if(grad)dx[k]=derivative(u,l,m,n,o);
  }
  if(grad){
    gx-=r*cubic(v,dx[0],dx[1],dx[2],dx[3]);
    gz-=r*derivative(v,row[0],row[1],row[2],row[3]);
  }
  return cubic(v,row[0],row[1],row[2],row[3]);
}
function occluded(m,w,x,z,h,sx,sz,sy,limit){
  if(sy>w*.48)return false;
  for(let d=.025;d<limit;d=1.34*d+.021){
    const y=h+d*sy;
    if(y>.175*w)break;
    const a=x+d*sx,b=z+d*sz;
    if(.902*w*(height(m[0],a,b,false)+height(m[1],a,b,false))>y)return true;
  }
  return false;
}
function reference(l,w,frame){
  const {c,s,ex,ez,flat}=l,m=fields[frame],out=empty();
  const du=spacing*clamp(s/c,.72,5),scale=spacing*du/(flat*step*step);
  const end=c>.7?6:args.has('--wide')?48:24;
  let seed=3591316267^((frames[frame]+9)*531379);
  function random(){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    return (seed>>>0)/4294967296;
  }
  for(let d=.5*du;d<end;d+=du){
    const span=Math.ceil((W*.5*step+.18+(.014+.14*w)*d)/spacing);
    for(let j=-span;j<span;j++){
      const u=d+.95*(random()-.5)*du,v=spacing*(j+.5+.95*(random()-.5));
      const x=X+u*ex-v*ez,z=Z+u*ez+v*ex;
      gx=gz=0;
      const h=.902*w*(height(m[0],x,z,true)+height(m[1],x,z,true));
      // Uniform radiance disk around the directional sun.
      let a,b;
      do{a=2*random()-1;b=2*random()-1;}while(a*a+b*b>1);
      a*=.00465;b*=.00465;
      const norm=1/sqrt(1+a*a+b*b);
      const la=(s-a*c)*norm,lb=b*norm,ly=(c+a*s)*norm;
      const na=.902*w*(gx*ex+gz*ez),nb=.902*w*(gz*ex-gx*ez);
      const n2=1+na*na+nb*nb,inc=ly+na*la+nb*lb;
      if(inc<=0)continue;
      const F=2*inc/n2,front=la-F*na,side=F*nb-lb,up=F-ly;
      if(front<=0)continue;
      const t=u/front,iy=(h+t*up)/step-.5,ix=(v+t*side)/step+W*.5-.5;
      if(iy<0||iy>=H-1||ix<0||ix>=W-1)continue;
      if(occluded(m,w,x,z,h,la*ex-lb*ez,la*ez+lb*ex,ly,40)||
         occluded(m,w,x,z,h,-front*ex-side*ez,-front*ez+side*ex,up,t))continue;
      // Power from the projected horizontal source area. The wall
      // projection is already present in the density of arriving rays.
      const power=scale*inc*fresnel(inc/sqrt(n2));
      const y=floor(iy),x0=floor(ix),dy=iy-y,dx=ix-x0,k=y*W+x0;
      out[k]+=power*(1-dy)*(1-dx);
      out[k+1]+=power*(1-dy)*dx;
      out[k+W]+=power*dy*(1-dx);
      out[k+W+1]+=power*dy*dx;
    }
  }
  return out;
}

// Compare software filters on exactly the same wall. In these local
// coordinates a points horizontally toward the sun and b along the wall.
function tap(field,l,a,b,lod){
  const x=(X+a*l.ex-b*l.ez)/field.length,z=(Z+a*l.ez+b*l.ex)/field.length;
  let dx=0,dz=0;
  for(let j=floor(lod);j<=floor(lod)+1;j++){
    const map=field.mip[j],m=N>>j;
    const u=x*m-.5,v=z*m-.5;
    for(let i=0;i<4;i++){
      const ix=floor(u)+(i&1),iz=floor(v)+(i>>1);
      const w=(1-abs(lod-j))*(1-abs(ix-u))*(1-abs(iz-v));
      const k=2*((ix&(m-1))+m*(iz&(m-1)));
      dx+=map[k]*w;
      dz+=map[k+1]*w;
    }
  }
  return [l.ex*dx+l.ez*dz,l.ex*dz-l.ez*dx];
}
function patch(map,l,x,z,s,t,lod,axial){
  if(axial){
    const p=tap(map,l,x+s,z,lod),m=tap(map,l,x-s,z,lod);
    return p.map((v,i)=>[.5*(v+m[i]),.5*(v-m[i])/s,0]);
  }
  const a=tap(map,l,x+s,z+t,lod),b=tap(map,l,x+s,z-t,lod);
  const c=tap(map,l,x-s,z+t,lod),d=tap(map,l,x-s,z-t,lod);
  return a.map((p,i)=>[
    .25*(p+b[i]+c[i]+d[i]),
    .25*(p+b[i]-c[i]-d[i])/s,
    .25*(p-b[i]+c[i]-d[i])/t
  ]);
}
function filter(l,w,frame,axial){
  const {c,s,flat}=l,u=s/c,amp=.41*w,uv=1+u*u;
  const pixel2=(step*max(1,u))**2,pitch=periods[1]/N;
  const [long,short]=fields[frame],base=empty(),balanced=empty();
  const aperture=empty(),sierra=empty();
  // Use the same per-sky correction as the game. Only the angular
  // term below is a software analogue of the fragment shader.
  const broad=returnWind({set:(_force,y)=>y},w,c);
  for(let i=0;i<H;i++){
    const h=step*(i+.5),x=h*u,radius=(.00465+.0095*w)*h/c;
    const U=pixel2+(radius/c)**2,V=pixel2+radius**2;
    const lod=.5*Math.log2(1.74+(.46*U+.54*V)/(pitch*pitch));
    const v=(.18+.041*lod)**2;
    // Box-filter variance, in units of the cross-sun short-wave radius.
    const variance=v+pixel2/(12*(.00118+.43*V));
    const fold=h*w/(c*c);
    const share=.91/sqrt(1+.196*fold)*(1-smooth(1.8,3.7,lod));
    const bias=.32*smooth(.12,.90,fold)*(1-smooth(1.45,4.2,fold));
    for(let j=0;j<W;j++){
      const z=(j+.5-W*.5)*step,k=i*W+j;
      const [A,B]=patch(long,l,x,z,sqrt(.027+.61*U),sqrt(.027+.61*V),max(0,lod-1.77),axial);
      const ax=2*h*amp*uv*A[0],az=2*h*amp*B[0],d=1/sqrt(1+6.25*(ax*ax+az*az));
      const [C,D]=patch(short,l,x-d*ax+.16*A[0],z-d*az+.16*B[0],
        sqrt(.00118+.43*U),sqrt(.00118+.43*V),lod,false);
      const a=amp*(A[0]+C[0]),b=amp*(B[0]+D[0]);
      const aa=1+2*h*amp*uv*(A[1]+C[1])-u*a;
      const ab=2*h*amp*uv*(A[2]+C[2])-u*b;
      const ba=2*h*amp*(B[1]+D[1]),bb=1+2*h*amp*(B[2]+D[2]);
      const area=aa*bb-ab*ba;
      const mag=aa*aa+ab*ab+ba*ba+bb*bb;
      const inv=min(5.5,(1+v)/sqrt(area*area+v*(mag+v)));
      const resolved=min(5.5,(1+variance)/sqrt(area*area+variance*(mag+variance)));
      const inc=c+s*a,n2=1+a*a+b*b,R=2*inc/n2,y=R-c;
      const projection=max(0,s-R*a)*smooth(.005,.132,y);
      const ratio=clamp(inc/max(.08,y),.55,1.78);
      const sharp=projection/flat*share*ratio*fresnel(clamp(inc/sqrt(n2),0,1));
      const ambient=projection/s*(1-share);
      base[k]=ambient+sharp*inv;
      balanced[k]=ambient*broad+sharp*inv*(1-bias);
      aperture[k]=ambient+sharp*resolved;
      const loss=bias*(1.75-.65*sqrt(resolved))*v/variance;
      sierra[k]=ambient*broad+sharp*resolved*(1-loss);
    }
  }
  return {base,balanced,aperture,sierra};
}

// Match a small receiver footprint. The outer three columns and rows of
// the convolution are unused, so the edge policy cannot change the scores.
function blur(a){
  const K=Float64Array.from({length:7},(_,i)=>Math.exp(-.5*((i-3)/.65)**2));
  const sum=K.reduce((a,b)=>a+b);
  const tmp=empty(),out=empty();
  for(let i=3;i<a.length-3;i++)for(let j=-3;j<=3;j++)tmp[i]+=a[i+j]*K[j+3]/sum;
  for(let i=3*W;i<a.length-3*W;i++)for(let j=-3;j<=3;j++)out[i]+=tmp[i+j*W]*K[j+3]/sum;
  return out;
}
function pack(frames,lo,hi){
  const result=new Float64Array(frames.length*(W-8)*(hi-lo));
  let i=0;
  for(const a of frames)for(let row=lo;row<hi;row++){
    result.set(a.subarray(row*W+4,(row+1)*W-4),i);
    i+=W-8;
  }
  return result;
}
function metrics(data,ref){
  const n=data.length;
  let sum=0,sq=0,err=0,cross=0;
  for(let i=0;i<n;i++){
    sum+=data[i];sq+=data[i]*data[i];
    if(ref){err+=(data[i]-ref.data[i])**2;cross+=data[i]*ref.data[i];}
  }
  const mean=sum/n,sd=sqrt(max(0,sq/n-mean*mean));
  const a=data.slice().sort(),p=.95*(n-1),q=floor(p);
  const p95=a[q]+(p-q)*(a[q+1]-a[q]);
  const m={mean,cv:sd/mean,p95};
  if(!ref)return {data,sd,m};
  const r=(cross/n-mean*ref.m.mean)/max(1e-10,sd*ref.sd);
  return {...m,r,rmse:sqrt(err/n)};
}
const results=[];
console.error('Wall means for', ['ray',...variants].join(', '));
for(const c of elevations){
  const l=sun(c);
  const check=filter(l,0,0,true).sierra;
  assert(check.every(v=>abs(v-1)<1e-9),'Flat wall must return the Fresnel projection');
  for(const wind of winds){
    const maps=frames.map((_,i)=>{
      const ref=reference(l,wind,i);
      const a=filter(l,wind,i,false),b=filter(l,wind,i,true);
      return {ray:blur(ref),raw8:blur(a.base),balanced8:blur(a.balanced),
              raw6:blur(b.base),balanced6:blur(b.balanced),
              aperture6:blur(b.aperture),sierra:blur(b.sierra)};
    });
    const rows=[];
    for(const [lo,hi] of [[8,71],[8,20],[20,40],[40,71]]){
      const ref=metrics(pack(maps.map(m=>m.ray),lo,hi));
      const row={minHeight:lo*step,maxHeight:hi*step,ray:ref.m};
      for(const key of variants)
        row[key]=metrics(pack(maps.map(m=>m[key]),lo,hi),ref);
      rows.push(row);
    }
    results.push({c,wind,rows});
    console.error('sun',c,'wind',wind,'wall means',
      ...['ray',...variants].map(k=>rows[0][k].mean.toFixed(3)));
  }
}
const errors={};
for(const key of variants){
  const e={mean:0,cv:0,p95:0,rmse:0};
  for(const {rows:[r]} of results)for(const k of Object.keys(e)){
    e[k]+=abs(r[key][k]-(r.ray[k]??0))/results.length;
  }
  errors[key]=e;
}
console.log(JSON.stringify({fromLake:!tuning,times:frames.map(i=>(12+22*i)/10),step,spacing,
  wide:args.has('--wide'),errors,results},null,2));
