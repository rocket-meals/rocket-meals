import {renderTarget} from './targets.js';
// Two independent finite-fetch wave bands. World wavelengths are in metres.
// The spectrum follows a directional k^-4 tail, a soft low-k cutoff and a
// short-wave cap. The variance parameter is RMS surface slope (dimensionless).
// These are art-directed inland wind conditions, not measured wind speeds.
import * as T from 'three';
import {rand,smooth} from './world.js';

export const periods=[26.4,5.82];
export const waveBands=[
  {length:periods[0],peak:4.6,heading:0.48,spread:3.9,rms:.081},
  {length:periods[1],peak:.96,heading:.26,spread:2.25,rms:.051}
];
const tau=2*Math.PI,cutoff=.45;
export const dispersion=(k)=>Math.sqrt(9.81*k+.000074*k**3);
export const spatialFrequency=(i,n)=>i<n/2?i:i-n;

// Both bands use the long sea's peak for direction. The second band
// resolves the short tail while keeping its own radial energy spectrum.
const peakK=tau/waveBands[0].peak,peakRate=dispersion(peakK);
// Match the integrated power of max(cos(theta),0)^spread. Integrate one
// quadrant once at startup. Divide by sqrt(2*pi) for each Gaussian.
const branchMass=waveBands.map(({spread})=>{
  const step=Math.PI/1024;
  let sum=0;
  for(let i=0;i<512;i++)sum+=Math.cos((i+.5)*step)**spread;
  return sum*step/Math.sqrt(tau);
});

// Directional density relative to the band heading. The existing peak and
// return lobe survive. Shorter waves turn either side of the wind, using
// the wrapped pair in Grainger et al. (2023), Eq. 2.4 and Appendix A.
// The crossfade, finite split and widths are art-directed for this lake.
export function windSpread(ca,k,band){
  const {spread}=waveBands[band];
  let forward=Math.max(0,ca)**spread;
  const weight=smooth(1.15,2.75,k/peakK);
  if(weight>0){
    const inv=peakRate/dispersion(k);
    // At 45 degrees the pair contributes equal along- and crosswind
    // slope variance. Wider angles would make crosswind slopes dominate.
    const angle=Math.min(Math.PI/4,2*Math.exp(-2.12*inv));
    const width=.43-(.145/3)*(4*inv*inv-inv**8);
    const theta=Math.acos(Math.min(1,Math.max(-1,ca)));
    const a=(theta-angle)/width,b=(theta+angle)/width;
    const c=(theta+angle-tau)/width; // nearest wrap on [0,pi]
    const pair=(Math.exp(-.5*a*a)+Math.exp(-.5*b*b)+Math.exp(-.5*c*c))*branchMass[band]/width;
    forward+=weight*(pair-forward);
  }
  return .012+.96*forward+.08*Math.max(0,-ca)**(spread*.53);
}

export function waveSeeds(n,fromLake=false) {
  const data=new Float32Array(4*n*n), random=rand(3847103);
  const sign=fromLake?-1:1;
  waveBands.forEach(({length,peak,heading,rms},band)=>{
    const step=length/n,frequency=tau/length, kp=tau/peak;
    let slopeVariance=0;
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const x=spatialFrequency(i,n),z=spatialFrequency(j,n);
      const m=Math.hypot(x,z);
      if(!m||m>=n*cutoff)continue;
      const k=frequency*m, ca=sign*(Math.cos(heading)*z+Math.sin(heading)*x)/m;
      const directional=windSpread(ca,k,band);
      // The two bands overlap gently. Suppress the high-frequency edge
      // before the Nyquist limit, where differences underresolve the slope.
      const taper=1-smooth(.24,cutoff,m/n);
      const density=directional*taper*taper*Math.exp(-1.28*(kp/k)**2)/(k**4);
      const amp=Math.sqrt(-2*Math.log(Math.max(1e-7,random()))*density);
      const phase=tau*random(), idx=4*(i+j*n)+2*band;
      data[idx]=amp*Math.cos(phase);
      data[idx+1]=amp*Math.sin(phase);
      const dx=Math.sin(tau*x/n)/step, dz=Math.sin(tau*z/n)/step;
      slopeVariance+=.5*amp*amp*(dx*dx+dz*dz);
    }
    const factor=rms/Math.sqrt(slopeVariance);
    for(let i=band*2;i<data.length;i+=4){
      data[i]*=factor; data[i+1]*=factor;
    }
  });
  return data;
}

// The two directional distributions share the same random phases at k.
// Their cross term therefore survives time averaging. Use the same centred
// differences as waveSeeds. The common 1/(2 step²) cancels in the ratio.
function slopeCorrelation(a,b,n,band){
  let aa=0,ab=0,bb=0;
  const d=Float64Array.from({length:n},(_,i)=>Math.sin(tau*spatialFrequency(i,n)/n)**2);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=4*(i+j*n)+2*band, w=d[i]+d[j];
    aa+=w*(a[k]*a[k]+a[k+1]*a[k+1]);
    ab+=w*(a[k]*b[k]+a[k+1]*b[k+1]);
    bb+=w*(b[k]*b[k]+b[k+1]*b[k+1]);
  }
  return ab/Math.sqrt(aa*bb);
}
const gain=(back,rho)=>1/Math.sqrt(1-2*back*(1-back)*(1-rho));

// A probe set (the boat, a gate, the paddle) samples different points at
// one instant. Rotate the spectrum once per instant. Integer spatial
// frequencies then need only the first complex exponential on each axis.
function buoyancy(seeds,size){
  const dominant=Array.from({length:size*size},(_,i)=>i*4)
    .sort((i,j)=>seeds[j]**2+seeds[j+1]**2-seeds[i]**2-seeds[i+1]**2)
    .slice(0,896);
  // Opposite travelling waves share one spatial sine and cosine, but
  // retain both complex amplitudes and the full time dependence.
  const pairs=new Map();
  for(const i of dominant){
    const u=spatialFrequency(i/4%size,size),v=spatialFrequency(Math.floor(i/4/size),size);
    const sign=v<0||(v===0&&u<0)?-1:1;
    const x=sign*u,z=sign*v,key=z*(size+1)+x;
    let m=pairs.get(key);
    if(!m){m={x,z,r:x*x+z*z,a:0,b:0,c:0,d:0};pairs.set(key,m);}
    m.a+=seeds[i];m.b+=seeds[i+1];
    m.c+=sign*seeds[i+1];m.d-=sign*seeds[i];
  }
  const modes=[...pairs.values()].sort((a,b)=>a.r-b.r);
  // Dispersion depends only on |k|. Each shell of the integer lattice
  // shares a single rotation, including waves moving upstream.
  const shells=[];
  const coeff=new Float64Array(modes.length*4);
  const rotated=new Float64Array(modes.length*2);
  const coords=new Uint16Array(rotated.length);
  const limit=Math.max(...modes.map(({x,z})=>Math.max(Math.abs(x),Math.abs(z))));
  for(const [j,{x,z,a,b,c,d,r}] of modes.entries()){
    if(r!==shells.at(-1)?.r)shells.push({r,omega:dispersion(Math.sqrt(r)*tau/periods[0])});
    shells.at(-1).end=2*j+2;
    coeff[4*j]=a; coeff[4*j+1]=b; coeff[4*j+2]=c; coeff[4*j+3]=d;
    coords[2*j]=2*(x+limit); coords[2*j+1]=2*(z+limit);
  }
  const ex=new Float64Array(4*limit+2),ez=new Float64Array(ex.length);
  // The mean response of linear interpolation across a texel is sinc².
  // Match the centred finite difference used in the GPU slope texture.
  const filter=new Float64Array(limit+1),derivative=new Float64Array(ex.length);
  for(let j=1;j<=limit;j++){
    const a=Math.PI*j/size,d=Math.sin(2*a)*size/periods[0];
    filter[j]=(Math.sin(a)/a)**2;
    derivative[2*(limit+j)]=d;derivative[2*(limit-j)]=-d;
  }
  // Step through integer powers of exp(i theta). Negative orders are
  // complex conjugates. Start each probe afresh to avoid temporal drift.
  function axis(out,pos,filtered){
    const theta=tau*(pos/periods[0]-.5/size);
    const c=Math.cos(theta),s=Math.sin(theta),mid=2*limit;
    let re=1,im=0;
    out[mid]=1;
    for(let i=2;i<=mid;i+=2){
      const r=re*c-im*s;
      im=re*s+im*c;
      re=r;
      const scale=filtered?filter[i>>1]:1;
      out[mid+i]=out[mid-i]=re*scale;
      out[mid+i+1]=im*scale; out[mid-i+1]=-im*scale;
    }
  }
  // The coarse water mesh interpolates a second time. Approximate its
  // footprint by a separable tent. Step through sin(j*a) with a single
  // recurrence per axis, reusing the response for all modes of order j.
  function footprint(out,pitch){
    if(!pitch)return;
    const a=Math.PI*pitch/periods[0],twice=2*Math.cos(a),mid=2*limit;
    let prev=0,s=Math.sin(a);
    for(let j=1;j<=limit;j++){
      const f=(s/(j*a))**2,i=j*2;
      out[mid+i]*=f;out[mid-i]*=f;
      out[mid+i+1]*=f;out[mid-i+1]*=f;
      const next=twice*s-prev;prev=s;s=next;
    }
  }
  let previous=NaN;
  return (x,z,time,slope,cell)=>{
    if(previous!==time){
      previous=time;
      let i=0;
      for(const shell of shells){
        const c=Math.cos(shell.omega*time),s=Math.sin(shell.omega*time);
        for(;i<shell.end;i+=2){
          rotated[i]=coeff[2*i]*c+coeff[2*i+1]*s;
          rotated[i+1]=coeff[2*i+2]*c+coeff[2*i+3]*s;
        }
      }
    }
    axis(ex,x,slope); axis(ez,z,slope);
    let sum=0;
    if(slope){
      if(cell){footprint(ex,cell[0]);footprint(ez,cell[1]);}
      let dx=0,dz=0;
      for(let i=0;i<rotated.length;i+=2){
        const j=coords[i],k=coords[i+1];
        const a=ex[j],b=ex[j+1],c=ez[k],d=ez[k+1];
        const re=a*c-b*d,im=a*d+b*c;
        sum+=rotated[i]*re-rotated[i+1]*im;
        const dh=-rotated[i]*im-rotated[i+1]*re;
        dx+=dh*derivative[j];dz+=dh*derivative[k];
      }
      slope[0]=dx;slope[1]=dz;
      return sum;
    }
    for(let i=0;i<rotated.length;i+=2){
      const j=coords[i],k=coords[i+1];
      const a=ex[j],b=ex[j+1],c=ez[k],d=ez[k+1];
      sum+=rotated[i]*(a*c-b*d)-rotated[i+1]*(a*d+b*c);
    }
    return sum;
  };
}

// The two independent travelling-wave fields are real after projection.
// Pack them as the real and imaginary parts of one complex Stockham FFT.
export function createSpectrum(renderer,low){
  const size=low?64:128;
  const seeds=waveSeeds(size),lake=waveSeeds(size,true);
  const rho=waveBands.map((_,band)=>slopeCorrelation(seeds,lake,size,band));
  // A small set of energetic modes gives buoyancy and blade contact the
  // same phase as the GPU without stalling for framebuffer downloads.
  const probe=buoyancy(seeds,size),lakeProbe=buoyancy(lake,size);
  const init=new T.DataTexture(seeds,size,size,T.RGBAFormat,T.FloatType);
  const reverse=new T.DataTexture(lake,size,size,T.RGBAFormat,T.FloatType);
  init.needsUpdate=reverse.needsUpdate=true;
  // Accumulating every butterfly in half precision introduced a small
  // systematic loss in low waves. Keep the two tiny scratch targets in
  // float32 and round just once to a filterable half-float height field.
  const scratch=(type=T.FloatType)=>renderTarget(renderer,size,size,{
    depthBuffer:false,type,format:T.RGFormat,minFilter:T.NearestFilter,magFilter:T.NearestFilter,
    wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping});
  const result=scratch(T.HalfFloatType),a=scratch(),b=scratch();
  result.texture.magFilter=T.LinearFilter;
  result.texture.minFilter=T.LinearFilter;
  const gradients=renderTarget(renderer,size,size,{depthBuffer:false,
    type:T.HalfFloatType,wrapS:T.RepeatWrapping,wrapT:T.RepeatWrapping,
    minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true});
  gradients.texture.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const camera=new T.Camera(), quad=new T.PlaneGeometry(2,2);
  const u={seed:{value:init},lake:{value:reverse},blend:{value:new T.Vector3(0,1,1)},
    clock:{value:0},inputMap:{value:null},vertical:{value:false},
    lengthPair:{value:new T.Vector2(...periods)}, subsize:{value:2}};
  function pass(code){
    const material=new T.ShaderMaterial({uniforms:u,depthTest:false,depthWrite:false,
      vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`const int n=${size};
        const float tau=6.283185307179586;
        uniform highp sampler2D seed, inputMap;
        uniform float clock;
        uniform vec2 lengthPair;
        uniform int subsize;
        uniform bool vertical;
        ${code}`});
    const mesh=new T.Mesh(quad,material);mesh.frustumCulled=false;
    return mesh;
  }
  const advance=pass(`
    uniform highp sampler2D lake;
    uniform vec3 blend;
    vec4 amplitude(ivec2 k){
      vec4 a=texelFetch(seed,k,0);
      if(blend.x>0.)a=mix(a,texelFetch(lake,k,0),blend.x)*blend.yyzz;
      return a;
    }
    void main(){
      ivec2 uv0=ivec2(gl_FragCoord.xy);
      vec2 modes=vec2((uv0+ivec2(n/2))%n-ivec2(n/2));
      // The same circular support as waveSeeds. Skip the seed
      // lookups and phase rotation where both amplitudes are zero.
      if(dot(modes,modes)>=${(size*cutoff)**2}){
        gl_FragColor=vec4(0.,0.,0.,1.);
        return;
      }
      vec2 k=(tau*length(modes))/lengthPair;
      vec2 omega=sqrt(9.81*k+.000074*k*k*k);
      // For each band H(k)=.5*(A(k,t)+conj(A(-k,t))). Each pair
      // shares a dispersion rate but the two directions keep independent
      // seeds. Packing after projection preserves both real wave fields.
      vec4 a=amplitude(uv0),b=amplitude((ivec2(n)-uv0)%n);
      vec2 c=cos(omega*clock),s=sin(omega*clock);
      vec2 re=.5*((a.xz+b.xz)*c+(a.yw+b.yw)*s);
      vec2 im=.5*((a.yw-b.yw)*c-(a.xz-b.xz)*s);
      gl_FragColor=vec4(re.x-im.y,im.x+re.y,0.,1.);
    }`);
  // Fuse two radix-2 Stockham stages. In the second stage the two source
  // indices are n/2 apart, so their first-stage twiddles coincide. Fetch
  // four quarter-spaced entries and calculate the shared rotation once.
  const butterfly=pass(`
    vec2 turn(vec2 x, vec2 w){
      return x*w.x+vec2(-x.y,x.x)*w.y;
    }
    void main(){
      ivec2 p=ivec2(gl_FragCoord.xy);
      int i=vertical?p.y:p.x;
      ivec2 axis=vertical?ivec2(0,1):ivec2(1,0);
      if(subsize==2){
        // One initial pair for an odd number of log2 stages.
        ivec2 a=vertical?ivec2(p.x,i/2):ivec2(i/2,p.y);
        vec2 x=texelFetch(inputMap,a,0).rg;
        vec2 y=texelFetch(inputMap,a+axis*(n/2),0).rg;
        gl_FragColor=vec4((i%2==0)?x+y:x-y,0.,1.);
        return;
      }
      // Every Stockham span is a power of two. Removing the two
      // quadrant bits leaves the index of the first fetch.
      int mask=(subsize>>2)-1;
      int j=((i>>2)&~mask)|(i&mask);
      ivec2 a=vertical?ivec2(p.x,j):ivec2(j,p.y);
      ivec2 d=axis*(n/4);
      float phase=tau*float(i&(subsize-1))/float(subsize);
      vec2 w=vec2(cos(phase),sin(phase));
      vec2 w2=vec2(w.x*w.x-w.y*w.y,2.*w.x*w.y);
      vec2 even=texelFetch(inputMap,a,0).rg+turn(texelFetch(inputMap,a+2*d,0).rg,w2);
      vec2 odd=texelFetch(inputMap,a+d,0).rg+turn(texelFetch(inputMap,a+3*d,0).rg,w2);
      gl_FragColor=vec4(even+turn(odd,w),0.,1.);
    }`);
  const derivatives=pass(`
    vec2 h(ivec2 q){return texelFetch(inputMap,(q+ivec2(n))%n,0).rg;}
    void main(){
      ivec2 p=ivec2(gl_FragCoord.xy),d=ivec2(1,0);
      vec2 dx=h(p-d)-h(p+d);
      vec2 dz=h(p-d.yx)-h(p+d.yx);
      vec2 k=1.1*float(n)/lengthPair;
      gl_FragColor=.5+vec4(dx.x,dz.x,dx.y,dz.y)*k.xxyy;
    }`);
  const draw=(mesh,target)=>{
    renderer.setRenderTarget(target);
    renderer.render(mesh,camera);
  };
  let last=-1,lastBack=0,dirty=false;
  function update(time,back=0){
    if(!dirty&&back===lastBack&&time-last<.006&&time>=last)return;
    dirty=false;
    last=time;
    lastBack=back;
    const old=renderer.getRenderTarget();
    u.clock.value=time;
    // Either settled direction costs just the original two seed reads.
    u.seed.value=back===1?reverse:init;
    u.blend.value.set(back===1?0:back,gain(back,rho[0]),gain(back,rho[1]));
    draw(advance,a);
    let source=a;
    for(let axis=0;axis<2;axis++) {
      u.vertical.value=axis!==0;
      for(let stride=size===128?2:4;stride<=size;stride*=4){
        u.subsize.value=stride;
        u.inputMap.value=source.texture;
        const dest=(stride===size&&axis===1)?result:(source===a?b:a);
        draw(butterfly,dest);
        source=dest;
      }
    }
    u.inputMap.value=result.texture;
    draw(derivatives,gradients);
    renderer.setRenderTarget(old);
  }
  // Regression hook used only by the test harness. It checks actual shader
  // output against the independent direct Fourier sum at selected positions.
  function inspect(){
    const previous=renderer.getRenderTarget(),gl=renderer.getContext();
    const values=new Float32Array(size*size*4);
    renderer.setRenderTarget(result);
    gl.readPixels(0,0,size,size,gl.RGBA,gl.FLOAT,values);
    renderer.setRenderTarget(previous);
    const errors=[], rms=[];
    for(let band=0;band<2;band++){
      let maxError=0,power=0;
      for(let i=band;i<values.length;i+=4)power+=values[i]**2;
      rms.push(Math.sqrt(power)/size);
      for(const [x,z] of [[0,0],[13,7],[size-5,size-1],[28,32],[26,5]]){
        let height=0;
        for(let j=0;j<size;j++)for(let i=0;i<size;i++){
          const fx=spatialFrequency(i,size), fz=spatialFrequency(j,size);
          const k=tau*Math.hypot(fx,fz)/periods[band];
          const phi=tau*(fx*x+fz*z)/size-dispersion(k)*last;
          const m=4*(i+j*size)+2*band;
          const re=(1-lastBack)*seeds[m]+lastBack*lake[m];
          const im=(1-lastBack)*seeds[m+1]+lastBack*lake[m+1];
          height+=re*Math.cos(phi)-im*Math.sin(phi);
        }
        height*=gain(lastBack,rho[band]);
        maxError=Math.max(maxError,Math.abs(height-values[4*(x+z*size)+band]));
      }
      errors.push(maxError);
    }
    // Compare point samples of the partial CPU basis used by the boat
    // with full GPU values at the corresponding texel centres.
    let sum=0,count=0,max=0;
    for(let j=0;j<size;j+=5)for(let i=0;i<size;i+=5){
      const x=(i+.5)*periods[0]/size,z=(j+.5)*periods[0]/size;
      const d=heightAt(x,z)-values[4*(i+j*size)];
      sum+=d*d;count++;max=Math.max(max,Math.abs(d));
    }
    return {errors,rms,size,buoyancy:{rmse:Math.sqrt(sum/count),max},glError:gl.getError()};
  }
  // Survey views skip the GPU transform. A boat can start from any
  // palette, so allow its CPU probes to follow the water clock directly.
  // An optional slope array selects the filtered, full lake probe.
  // Blend the two gradients before applying the inverse orbit.
  const reverseSlope=[0,0];
  function heightAt(x,z,lead=0,time=last,back=lastBack,slope,cell){
    const t=Math.max(0,time+lead);
    if(back===0)return probe(x,z,t,slope,cell);
    if(back===1)return lakeProbe(x,z,t,slope,cell);
    const a=probe(x,z,t,slope,cell),b=lakeProbe(x,z,t,slope&&reverseSlope,cell);
    const f=gain(back,rho[0]);
    if(slope)for(let i=0;i<2;i++)slope[i]=f*((1-back)*slope[i]+back*reverseSlope[i]);
    return f*((1-back)*a+back*b);
  }
  return {texture:gradients.texture,height:result.texture,update,inspect,heightAt,invalidate(){dirty=true}};
}

// The data-texture implementation uses the identical directional blend
// and instantaneous contact samples without creating a framebuffer.
export {slopeCorrelation, gain as spectrumGain, buoyancy as spectrumProbe};
