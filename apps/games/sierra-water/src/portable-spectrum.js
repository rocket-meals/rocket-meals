// The alternate 64² spectral path uses ordinary sampled textures. WebGL 2
// can filter binary16 even when the device cannot draw into a float target.
import * as T from 'three';
import {dispersion,periods,spatialFrequency,waveSeeds,slopeCorrelation,
        spectrumGain,spectrumProbe} from './spectrum.js';

const n=64, size=n*n, mask=n-1, tau=2*Math.PI;

// Reverse the three base-four digits while scattering frequency pairs.
// Each axis then needs three in-place radix-four stages in natural order.
const reverse=i=>((i&3)<<4)|(i&12)|((i>>4)&3);

function twiddles(){
  const w=new Float64Array(n/4*6);
  for(let k=0;k<n/4;k++)for(let p=1;p<=3;p++){
    const a=tau*k*p/n, i=6*k+2*(p-1);
    w[i]=Math.cos(a); w[i+1]=Math.sin(a);
  }
  return w;
}
const turns=twiddles();

// Positive-exponent transform. Keep the sum unscaled as in the shader.
function transform(f,step,line){
  for(let row=0;row<n;row++){
    const start=row*line, end=start+n*step;
    // A length-four butterfly needs three complex twiddle factors.
    // The 16- and 4-point stages use a subset of the 64-point table.
    for(let group=1;group<n;group*=4){
      const stride=group*step, delta=turns.length/group;
      for(let base=start;base<end;base+=4*stride){
        for(let k=0,a=base;k<turns.length;k+=delta,a+=step){
          const b=a+stride,c=b+stride,d=c+stride;
          const br=f[b]*turns[k]-f[b+1]*turns[k+1],bi=f[b]*turns[k+1]+f[b+1]*turns[k];
          const cr=f[c]*turns[k+2]-f[c+1]*turns[k+3],ci=f[c]*turns[k+3]+f[c+1]*turns[k+2];
          const dr=f[d]*turns[k+4]-f[d+1]*turns[k+5],di=f[d]*turns[k+5]+f[d+1]*turns[k+4];
          const er=f[a]+cr,ei=f[a+1]+ci,fr=f[a]-cr,fi=f[a+1]-ci;
          const or=br+dr,oi=bi+di,gr=br-dr,gi=bi-di;
          f[a]=er+or;f[a+1]=ei+oi;f[c]=er-or;f[c+1]=ei-oi;
          f[b]=fr-gi;f[b+1]=fi+gr;f[d]=fr+gi;f[d+1]=fi-gr;
        }
      }
    }
  }
}

// Frequencies k and -k share a dispersion rate. Store half the lattice
// grouped by squared radius, with a single rotation per shell and band.
function plan(seeds,lake,rho) {
  const layers=[];
  for(let j=0;j<n;j++)for(let i=0;i<n;i++) {
    const index=i+j*n,other=((-i)&mask)+((-j)&mask)*n;
    // Both bands and directions use the same radial support.
    if(other<=index||!(seeds[4*index]||seeds[4*index+1]))continue;
    const r=spatialFrequency(i,n)**2+spatialFrequency(j,n)**2;
    (layers[r]??=[]).push(index);
  }
  const shells=[],coords=[],pairs=[];
  for(let r=1;r<layers.length;r++){
    if(!layers[r])continue;
    for(const index of layers[r]){
      const x=index&mask,z=Math.floor(index/n);
      coords.push(2*(reverse(x)+n*reverse(z)),2*(reverse(-x)+n*reverse(-z)));
      const i=4*index,j=4*(((-x)&mask)+n*((-z)&mask));
      // Project the two independent travelling directions onto one
      // Hermitian pair with H(k)=.5*(A(k,t)+conj(A(-k,t))).
      for(const seed of [seeds,lake])for(let b=0;b<4;b+=2){
        const p=i+b,q=j+b;
        pairs.push(.5*(seed[p]+seed[q]),.5*(seed[p+1]+seed[q+1]),
                   .5*(seed[p+1]-seed[q+1]),.5*(seed[q]-seed[p]));
      }
    }
    const k=tau*Math.sqrt(r);
    shells.push({end:coords.length,long:dispersion(k/periods[0]),short:dispersion(k/periods[1])});
  }
  const indices=new Uint16Array(coords),modes=new Float64Array(pairs);
  return function project(f,t,back){
    f.fill(0);
    const g=spectrumGain(back,rho[0]),h=spectrumGain(back,rho[1]);
    let index=0,p=0;
    for(let i=0;i<shells.length;i++){
      const {end,long,short}=shells[i];
      const c=Math.cos(t*long)*g,s=Math.sin(t*long)*g;
      const u=Math.cos(t*short)*h,v=Math.sin(t*short)*h;
      for(;index<end;p+=16){
        const a=indices[index++],b=indices[index++];
        const x=c*modes[p]+s*modes[p+1],y=c*modes[p+2]+s*modes[p+3];
        const z=u*modes[p+4]+v*modes[p+5],w=u*modes[p+6]+v*modes[p+7];
        const h0=x+back*(c*modes[p+8]+s*modes[p+9]-x);
        const h1=y+back*(c*modes[p+10]+s*modes[p+11]-y);
        const h2=z+back*(u*modes[p+12]+v*modes[p+13]-z);
        const h3=w+back*(u*modes[p+14]+v*modes[p+15]-w);
        // H_long + i H_short. One complex inverse FFT yields two heights.
        f[a]=h0-h3;f[a+1]=h1+h2;
        f[b]=h0+h3;f[b+1]=h2-h1;
      }
    }
  };
}

function dataTexture(width,format){
  const count=format===T.RedFormat?1:4;
  const t=new T.DataTexture(new Uint16Array(width*width*count),width,width,format,T.HalfFloatType);
  t.wrapS=t.wrapT=T.RepeatWrapping;
  t.minFilter=t.magFilter=T.LinearFilter;
  return t;
}

function packer(data) {
  if(typeof Float16Array!=='undefined'){
    const half=new Float16Array(data.buffer);
    return f=>half.set(f);
  }
  return f=>{
    for(let i=0;i<f.length;i++)data[i]=T.DataUtils.toHalfFloat(f[i]);
  };
}

// Mirror the centred differences and channel order of the GPU. Supply
// each mip explicitly so filtering never requires float renderability.
function writeSurface(height,texture) {
  // The GPU rounds both heights to RG16F before differentiating.
  // The long-band red texture needs only the even words.
  const heights=new Uint16Array(2*size), packHeights=packer(heights);
  const rounded=typeof Float16Array==='undefined'?null:new Float16Array(heights.buffer);
  const slope=new Float32Array(4*size);
  const mips=[];
  for(let width=n;width>=1;width>>=1){
    const data=width===n?texture.image.data:new Uint16Array(width*width*4);
    texture.mipmaps.push({width,height:width,data});
    mips.push({width,values:width===n?slope:new Float32Array(data.length),write:packer(data)});
  }
  texture.minFilter=T.LinearMipmapLinearFilter;
  const long=1.1*n/periods[0],short=1.1*n/periods[1];
  return f=>{
    packHeights(f);
    if(rounded)f.set(rounded);
    else for(let i=0;i<f.length;i++)f[i]=T.DataUtils.fromHalfFloat(heights[i]);
    const red=height.image.data;
    for(let index=0;index<size;index++){
      const x=index&mask, p=index*2;
      const a=x===0?p+2*mask:p-2,b=x===mask?p-2*mask:p+2;
      const c=(p-2*n)&(2*size-1),d=(p+2*n)&(2*size-1);
      red[index]=heights[p];
      slope[2*p]=.5+long*(f[a]-f[b]);
      slope[2*p+1]=.5+long*(f[c]-f[d]);
      slope[2*p+2]=.5+short*(f[a+1]-f[b+1]);
      slope[2*p+3]=.5+short*(f[c+1]-f[d+1]);
    }
    mips[0].write(slope);
    for(let i=1;i<mips.length;i++){
      const src=mips[i-1].values, {width,values,write}=mips[i];
      const step=8*width;
      let k=0;
      for(let y=0;y<width;y++)for(let x=0;x<width;x++){
        const a=2*y*step+8*x;
        for(let j=a;j<a+4;j++)values[k++]=.25*(src[j]+src[j+4]+src[j+step]+src[j+step+4]);
      }
      write(values);
    }
    height.needsUpdate=texture.needsUpdate=true;
  };
}

export function createPortableSpectrum(renderer){
  const seeds=waveSeeds(n),lake=waveSeeds(n,true);
  const rho=periods.map((_,band)=>slopeCorrelation(seeds,lake,n,band));
  const project=plan(seeds,lake,rho);
  const probe=spectrumProbe(seeds,n),lakeProbe=spectrumProbe(lake,n);
  const f=new Float64Array(size*2);
  const height=dataTexture(n,T.RedFormat),texture=dataTexture(n,T.RGBAFormat);
  texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const publish=writeSurface(height,texture);
  let last=-1,lastBack=0,dirty=true;
  function update(time,back=0){
    if(!dirty&&back===lastBack&&time-last<.006&&time>=last)return;
    dirty=false; last=time; lastBack=back;
    project(f,time,back);
    transform(f,2,2*n);
    transform(f,2*n,2);
    publish(f);
  }
  function heightAt(x,z,lead=0,time=last,back=lastBack){
    const t=Math.max(0,time+lead);
    if(back===0)return probe(x,z,t);
    if(back===1)return lakeProbe(x,z,t);
    return ((1-back)*probe(x,z,t)+back*lakeProbe(x,z,t))*spectrumGain(back,rho[0]);
  }
  // The existing field inspector reads both half-precision heights.
  function inspect(){
    const errors=[0,0],rms=[0,0];
    for(let band=0;band<2;band++){
      for(let i=band;i<f.length;i+=2)rms[band]+=f[i]*f[i];
      rms[band]=Math.sqrt(rms[band]/size);
      for(const [x,z] of [[0,0],[13,7],[n-5,n-1],[28,32],[26,5]]){
        let h=0;
        for(let j=0;j<n;j++)for(let i=0;i<n;i++){
          const fx=spatialFrequency(i,n),fz=spatialFrequency(j,n);
          const k=tau*Math.hypot(fx,fz)/periods[band];
          const phase=tau*(fx*x+fz*z)/n-dispersion(k)*last;
          const m=4*(i+n*j)+2*band;
          const re=(1-lastBack)*seeds[m]+lastBack*lake[m];
          const im=(1-lastBack)*seeds[m+1]+lastBack*lake[m+1];
          h+=re*Math.cos(phase)-im*Math.sin(phase);
        }
        const delta=h*spectrumGain(lastBack,rho[band])-f[2*(x+z*n)+band];
        errors[band]=Math.max(errors[band],Math.abs(delta));
      }
    }
    let sum=0,count=0,max=0;
    for(let z=0;z<n;z+=5)for(let x=0;x<n;x+=5){
      const d=heightAt((x+.5)*periods[0]/n,(z+.5)*periods[0]/n)-f[2*(x+z*n)];
      sum+=d*d;count++;max=Math.max(max,Math.abs(d));
    }
    return {errors,rms,size:n,buoyancy:{rmse:Math.sqrt(sum/count),max},
      glError:renderer.getContext?.().getError(),portable:true};
  }
  return {texture,height,update,heightAt,inspect,invalidate(){dirty=true}};
}
