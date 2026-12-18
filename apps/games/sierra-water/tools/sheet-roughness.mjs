// CPU arithmetic only. Sample the two surfaces of the moving water core
// just before contact. Neither mist, spray shell nor shelf impacts count.
import {aerationTexture,launchGeometry} from '../src/falls.js';
import {fallImpacts,fallSections} from '../src/landings.js';
import {smooth,clamp} from '../src/world.js';

const a=launchGeometry([]).attributes,tex=aerationTexture().image.data;
function at(x,y,channel){
 x=x*256-.5;y=y*256-.5;
 const i=Math.floor(x),j=Math.floor(y),A=i&255,B=(i+1)&255,C=256*(j&255),D=256*((j+1)&255);
 x-=i;y-=j;
 return ((1-y)*((1-x)*tex[4*(A+C)+channel]+x*tex[4*(B+C)+channel])
         +y*((1-x)*tex[4*(A+D)+channel]+x*tex[4*(B+D)+channel]))/255;
}
const mix=(a,b,x)=>a+(b-a)*x;
const nz=fallSections().map(({cols,rows})=>[cols,rows]);
const offsets=nz.map(([c,r],k)=>nz.slice(0,k).reduce((p,[n,m])=>p+(n+1)*(m+1),0));
function prepare(i){
 const xyz=Array.from(a.position.array.subarray(i*3,i*3+3));
 const n=Array.from(a.normal.array.subarray(i*3,i*3+3)),scale=Math.hypot(...n);
 const [across,duration,t,w]=a.stream.array.subarray(i*4,i*4+4);
 const [R,u,ridges,fork]=a.profile.array.subarray(i*4,i*4+4);
 return {across,duration,t,w,R,u,ridges,fork,x:xyz[0],y:xyz[1],z:xyz[2],
         nx:n[0]/scale,ny:n[1]/scale,nz:n[2]/scale};
}
// Match the inner sheet in falls.js at base stage. Revisit after
// edits to the vertex program, animation chart or texture addressing.
function core(v,f,t0) {
 const {across,duration,t,w,R,u,fork,x,y,z,nx,ny,nz}=v;
 const T=duration-t0,U=across+.415*T;
 const sr=at(U*.132,T*.42,0),sg=at(U*.132,T*.42,1);
 const ar=at(U*.217,T*.69,0),ag=at(U*.217,T*.69,1);
 const disturbance=(.85*(sr-.5)+.43*(ag-.5))*(.62+.38*f);
 const spread=w*(.065+.52*t)*(1-.31*fork);
 const outward=disturbance*spread+(f-1)*R*.51;
 let h=y+.31*disturbance*w*(1-smooth(.08,.39,t))*(1-fork);
 let q=x+(sg-.5)*spread*(.62+.86*smooth(.72,1,t)*Math.abs(u));
 const kick=fork*smooth(.02,.18,t)*(1-smooth(.31,.59,t));
 q+=kick*(.38*(sr-.5)+.29*u*disturbance);
 h+=kick*.52*disturbance;
 const plume=1-smooth(.45,4.34,h);
 q+=plume*u*(.27+.77*sr)*(1-.38*fork);
 return [q+nx*outward,h+ny*outward,z+plume*(.19+.43*ar)+(f-1)*.62*t*w+nz*outward];
}
function trace(i,k){
 const [cols,rows]=nz[i],indices=Array.from({length:rows+1},(_,r)=>prepare(offsets[i]+(cols+1)*r+k));
 return (f,T,H)=>{
   let j=indices.findLastIndex(p=>p.y>=H);
   if(j<0||j===indices.length-1)throw Error('section missing');
   let A=core(indices[j],f,T),B=core(indices[j+1],f,T);
   while(A[1]<H){j--;B=A;A=core(indices[j],f,T)}
   while(B[1]>H){j++;A=B;B=core(indices[j+1],f,T)}
   const r=(H-A[1])/(B[1]-A[1]);
   return [mix(A[0],B[0],r),mix(A[2],B[2],r)]
 };
}
const mean=ns=>ns.reduce((s,v)=>s+v,0)/ns.length;
const sd=ns=>{const m=mean(ns);return Math.sqrt(mean(ns.map(v=>(v-m)**2)))};
function testPair(i,id,k,q,h,n){
 const [cols]=nz[i],P=trace(i,k),N=trace(i,(cols/2-k+cols)%cols);
 const t=k/cols*Math.PI*2,u=Math.sin(t)*(.84+.16*Math.sin(t)**2);
 const H=fallImpacts[id].y+h,f=clamp(Math.sqrt(q/60),.57,1.55);
 const a=[],b=[],thick=[],width=[],offset=[];
 for(let j=0;j<n;j++){
   const t0=j/30,[xa,za]=P(f,t0,H),[xb,zb]=N(f,t0,H);
   a.push(za);b.push(zb);thick.push(za-zb);offset.push((za+zb)/2);width.push(xa-xb);
 }
 return {id,q,h,k,u,e:.5*(sd(a)+sd(b)),sense:sd(offset),varicose:sd(thick),meanThickness:mean(thick),s_a:sd(a),s_b:sd(b),s_x:sd(width)};
}
const out=[],all=[];
for(const q of [21,60,225])for(const [id,i] of [[0,0],[1,5],[3,3],[4,4]])for(const h of [.10,.30,.60]){
 const n=nz[i][0],arr=[];
 for(let k=-Math.floor(n/4);k<=Math.floor(n/4);k++){
   if(Math.abs(k/n)>.18)continue;
   arr.push(testPair(i,id,(k+n)%n,q,h,1800));
 }
 const pick=(a,p='e')=>mean(a.map(r=>r[p]));
 const core=arr.filter(k=>Math.abs(k.u)<.75);
 const item={id,q,h,n:arr.length,total:pick(arr),core:pick(core),central:pick(core.filter(k=>Math.abs(k.u)<.4)),front:pick(core,'s_a'),back:pick(core,'s_b'),sin:pick(core,'sense'),varicose:pick(core,'varicose'),meanThickness:pick(core,'meanThickness')};
 out.push(item);all.push(...arr);
 if(!process.argv.includes('--json')&&h===.3)console.log('jet',id,'Q',q,'moving edge sigma (mm), core total central front back',...[item.core,item.total,item.central,item.front,item.back].map(x=>Math.round(x*1000)));
}
if(process.argv.includes('--json'))console.log(JSON.stringify({out,all}));
