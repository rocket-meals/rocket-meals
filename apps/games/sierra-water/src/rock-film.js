import {DataTexture,LinearFilter,LinearMipmapLinearFilter,RepeatWrapping} from 'three';
import {rocks,center,width,ZMIN,ZMAX,smooth,rand,clamp} from './world.js';

const lo=-176,hi=157;

// A film on the exposed granite fringe. Each texel holds the previous and
// next spray reach and its receding wet mark, in metres above river stage.
// Column zero stores the channel transform, leaving the mesh untouched.
export function rockFilm(sim,maps) {
  const {nx,nz,wave,vx,vz,turbulence,foam}=sim.grid;
  const dz=(ZMAX-ZMIN)/nz,stride=nx+1;
  const rows=Math.round((hi-lo)/dz);
  const data=new Uint8Array(4*stride*rows);
  const texture=new DataTexture(data,stride,rows);
  texture.magFilter=texture.minFilter=LinearFilter;
  texture.needsUpdate=true;
  const phase=maps.coatPhase={value:0};
  maps.rockFilm={value:texture};
  maps.runoffMap={value:drainageMap()};
  const size=nz*nx,spread=new Float32Array(size);
  const peak=new Float32Array(size),scale=new Float32Array(size);
  const touched=new Uint8Array(size);
  const row=j=>ZMIN+dz*(j+.5);

  // A pair of halo cells carries pressure around the obstruction. Keep
  // the waterfall, submerged till and dry talus out of the update list.
  for(const {x,z,rx,rz} of rocks) {
    if(z<lo||z>hi||z>-57&&z< -29)continue;
    const reach=1.2*Math.max(rx,rz);
    const a=Math.floor((z-reach-ZMIN)/dz)-2,b=Math.ceil((z+reach-ZMIN)/dz)+2;
    for(let j=a;j<=b;j++){
      const half=width(row(j)),dx=2*half/nx,bank=center(row(j))-half;
      const first=Math.max(1,Math.floor((x-reach-bank)/dx)-2);
      const last=Math.min(nx-2,Math.ceil((x+reach-bank)/dx)+2);
      for(let i=first;i<=last;++i)touched[j*nx+i]=1;
    }
  }
  const active=[],start=Math.round((lo-ZMIN)/dz);
  for(let j=start;j<start+rows;j++){
    const z=row(j),offset=(j-start)*stride;
    // Fixed-point metre values. Decode after linear interpolation so
    // fractional positions still work across a low-byte carry.
    const mid=Math.round((center(z)+32)*1024),span=Math.round(width(z)*1024);
    data[4*offset]=mid>>8;data[4*offset+1]=mid&255;
    data[4*offset+2]=span>>8;data[4*offset+3]=span&255;
    if(z>-54&&z< -31)continue;
    const fade=smooth(lo,lo+6,z)*(1-smooth(hi-6,hi,z));
    for(let i=1;i<nx-1;i++) {
      const k=j*nx+i;
      if(!touched[k])continue;
      const u=(2*i+1)/nx-1;
      scale[k]=fade*(1-smooth(.82,1.,Math.abs(u)));
      active.push(k,offset+i+1);
    }
  }
  const index=Uint16Array.from(active);
  let revision=-1,last=0;
  function reset(){revision=-1;last=0;}
  function update(time){
    const f=phase.value=sim.flowHistory().fraction;
    if(revision===sim.flowRevision)return;
    revision=sim.flowRevision;
    const stamp=time+(1-f)*.125;
    const retreat=Math.max(0,stamp-last)*.166;
    const first=last===0||stamp<last-.00001;
    last=stamp;
    for(let a=0;a<index.length;a+=2){
      const k=index[a];
      // Only a fraction of the local kinetic head reaches the wall.
      // Use the aerated fraction and the turbulent fraction as proxies
      // for how strongly the obstacle redirects the stream upwards.
      const head=(vx[k]*vx[k]+vz[k]*vz[k])/(2*9.81);
      const lift=(.32*foam[k]+.68*turbulence[k])*Math.min(.68,.228*head);
      spread[k]=Math.max(0,(wave[k]+lift)*scale[k]);
    }
    for(let a=0;a<index.length;a+=2){
      const k=index[a],m=4*index[a+1];
      // The cell inside a granite obstruction has no liquid velocity.
      // Let jets around its edge splash across it, losing reach en route.
      const far=.61*Math.max(spread[k-2],spread[k+2],spread[k+nx+1],spread[k+nx-1],spread[k-nx+1],spread[k-nx-1]);
      const near=.82*Math.max(spread[k-1],spread[k+1],spread[k+nx],spread[k-nx]);
      const jet=scale[k]*Math.max(spread[k],near,far);
      const cap=jet+scale[k]*.17*foam[k];
      const wet=peak[k]=first?cap:Math.max(cap,peak[k]-retreat);
      if(!first){data[m]=data[m+2];data[m+1]=data[m+3];}
      data[m+2]=Math.min(255,jet*255+.5);
      data[m+3]=Math.min(255,wet*255+.5);
      if(first){data[m]=data[m+2];data[m+1]=data[m+3];}
    }
    texture.needsUpdate=true;
  }
  return {update,reset};
}

// A periodic height field for mobile beads. Their downhill edges are
// rounder and steeper than their tails. Different runs overlap freely.
// Encode the surface gradient so minification can average actual slopes.
function drainageMap(){
  const nx=128,ny=256,grid=new Float32Array(nx*ny),random=rand(249);
  const index=(x,y)=>(y&(ny-1))*nx+(x&(nx-1));
  for(let i=0;i<326;i++){
    const u=nx*random(),v=ny*random();
    const w=1.15+3.38*random()**1.5;
    const h=w*(1.01+3.4*random());
    const lift=w*(.16+.63*random());
    const lean=.62*(random()-.5);
    for(let y=Math.floor(v-w);y<v+h;y++){
      const dz=(y-v)/(y>v?h:w);
      const c=u+lean*(y-v);
      for(let x=Math.floor(c-w);x<c+w;x++){
        const dx=(x-c)/w;
        const rim=Math.max(0,1-dx*dx-dz*dz);
        grid[index(x,y)]+=lift*rim*rim;
      }
    }
  }
  const bytes=new Uint8Array(4*grid.length);
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
    const k=index(x,y);
    const dx=.5*(grid[index(x-1,y)]-grid[index(x+1,y)]);
    const dz=.5*(grid[index(x,y-1)]-grid[index(x,y+1)]);
    bytes[4*k]=clamp(128+114*dx,0,255);
    bytes[4*k+1]=clamp(128+114*dz,0,255);
    bytes[4*k+2]=Math.min(255,143*grid[k]);
    bytes[4*k+3]=Math.min(255,255*(dx*dx+dz*dz));
  }
  const texture=new DataTexture(bytes,nx,ny);
  texture.magFilter=LinearFilter;
  texture.minFilter=LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.wrapS=texture.wrapT=RepeatWrapping;
  texture.needsUpdate=true;
  return texture;
}

export const rockFilmGLSL=/* glsl */`
  uniform sampler2D rockFilm,runoffMap;
  uniform float coatPhase;
  vec2 coatAt(vec3 p){
    float y=(p.z-(${lo.toFixed(1)}))/${(hi-lo).toFixed(1)};
    float stepX=1./float(textureSize(rockFilm,0).x);
    vec4 bank=textureLod(rockFilm,vec2(.5*stepX,y),0.);
    vec2 span=(256.*bank.rb+bank.ga)*(255./1024.);
    float u=.5+.5*(p.x+32.-span.x)/max(1.,span.y);
    if(u<=.015||u>=.985)return vec2(0.);
    vec4 trace=textureLod(rockFilm,vec2(mix(stepX,1.,u),y),0.);
    return mix(trace.rg,trace.ba,coatPhase);
  }

  // The water film follows gravity on steep faces. On top it drains
  // downstream. Its optical response fades beneath the moving surface.
  vec4 rockWash(vec3 positionW,float waterline,vec3 up,float tint,vec4 exposure,
                float crevice,float growth,out vec4 runoffBump) {
    float splash=0.,rinse=0.,wetted=0.,flash=0.;
    runoffBump=vec4(0.);
    // Resolve the surface gradient before the sparse wet-only branch.
    vec3 X=1.72*positionW,dPdx=dFdx(X),dPdy=dFdy(X);
    if(waterline>-.175&&waterline<1.25&&positionW.z> -177.&&positionW.z<158.){
      vec2 coat=coatAt(positionW)*1.13;
      float jet=smoothstep(.05,.48,coat.y);
      float breakUp=.10*(exposure.a-.5)+.11*(growth-.17)-.081*exposure.b+.08*(crevice-.56);
      float crown=waterline+breakUp;
      float cover=jet*(1.-smoothstep(.015,.24,crown-coat.y));
      if(cover>.003){
        vec2 offset=.027*(exposure.rg-.5)+tint*vec2(.247,.114);
        vec2 uvX=vec2(X.x,.50*(X.y-X.z));
        vec2 uvZ=vec2(X.z,.50*X.y);
        vec4 drop=textureGrad(runoffMap,uvX+offset+vec2(0.,.127*rainState.y),
          vec2(dPdx.x,.5*(dPdx.y-dPdx.z)),vec2(dPdy.x,.5*(dPdy.y-dPdy.z)));
        vec4 beadZ=textureGrad(runoffMap,uvZ+offset.yx+vec2(0.,.193*rainState.y),
          vec2(dPdx.z,.5*dPdx.y),vec2(dPdy.z,.5*dPdy.y));
        float g=up.x*up.x;
        vec2 ax=(255.*drop.rg-128.)/114.,bz=(255.*beadZ.rg-128.)/114.;
        vec3 drips=mix(vec3(ax.x,ax.y,-ax.y),vec3(0.,bz.yx),g);
        float fresh=1.-smoothstep(-.013,.226,crown-coat.x);
        splash=cover*smoothstep(-.12,.027,waterline);
        float bead=mix(drop.b,beadZ.b,g);
        flash=mix(drop.a,beadZ.a,g);
        float wick=.34+.66*smoothstep(.17,.79,exposure.g+.22*exposure.b+.32*(1.-crevice));
        wetted=cover*(.41+.59*wick);
        rinse=splash*(.57+.43*fresh)*(.39+.45*wick+.16*bead);
        runoffBump.xyz=1.57*rinse*drips;

        // A new jet or a just-exposed shoulder can carry a thin sheet.
        // Let that sheet break up sooner than the dark capillary stain.
        float reach=mix(coat.x,coat.y,.38);
        if(reach>.09 && crown<reach+.06 && waterline>-.04){
          float supply=smoothstep(.09,.27,reach)*smoothstep(-.04,.04,waterline)
                     *(1.-smoothstep(-.08,.06,crown-reach));
          float pitch=smoothstep(-.25,.13,up.y)*(1.-smoothstep(.65,.95,up.y));
          float lee=.27+.73*smoothstep(-.6,.38,up.z);
          float coatFlow=supply*pitch*lee*(.27+.73*wick);
          // Texture derivatives come from the same world-space basis
          // as the beads. Blend both steep faces to avoid a stretched
          // stripe on a rock seen side-on. Only the fluid travels.
          vec2 scale=vec2(.79,.19);
          float time=(.167+.117*tint)*rainState.y;
          vec4 front=textureGrad(weather,X.xy*scale+offset+vec2(tint,time),
                      dPdx.xy*scale,dPdy.xy*scale);
          vec4 edge=textureGrad(weather,X.zy*scale+offset.yx+vec2(0.,1.19*time),
                      dPdx.zy*scale,dPdy.zy*scale);
          float side=smoothstep(.18,.87,abs(up.x)/(.01+abs(up.x)+abs(up.z)));
          vec4 swell=mix(front,edge,side);
          float ridge=smoothstep(.53,.84,swell.g+.22*(swell.r-.5)+.32*(swell.a-.5));
          float ripple=.23*(swell.a-.5)+.54*(swell.g-.5);
          runoffBump.xyz+=vec3(.57,1.05,-.31)*(ripple*coatFlow);
          // At close range the small beads resolve separately. Keep
          // granite visible in the gaps between those moving highlights.
          float footprint=min(dot(dPdx,dPdx),dot(dPdy,dPdy));
          float resolved=clamp(.93*bead+flash+.86*(swell.a-.34),0.,1.);
          float fill=mix(.33+.67*resolved,1.,smoothstep(.00025,.0013,footprint));
          runoffBump.w=coatFlow*ridge*fill;
        }
      }
    }
    return vec4(splash,rinse,wetted,flash);
  }

  vec3 coatingLight(vec3 up,vec3 micro,vec3 eye,vec3 skyIrr,vec4 flow,float chip,
                     float gloss,float ambient,float grain) {
    vec3 coatN=normalize(up+.96*(micro-up*dot(micro,up)));
    float gleam=clamp(dot(eye,coatN),0.,1.);
    vec3 ray=reflect(-eye,coatN);
    // The view down the open river has a lower horizon than the banks.
    float horizon=.08+.36*ray.x*ray.x+.185*(grain-.5);
    float openSky=smoothstep(horizon-.13,horizon+.12,ray.y);
    float bright=1.-gleam;
    float coatR=.021+.85*bright*bright*bright*bright*bright;
    float filmAO=.54+.46*clamp(ambient,0.,1.);
    vec3 foamLight=vec3(.56,.64,.65)*flow.y*(1.-smoothstep(-.44,-.14,ray.y));
    vec3 trees=vec3(.055,.093,.077)*(1.-openSky);
    vec3 sheen=mix(trees+foamLight,skyIrr*(1.45-.46*ray.y),openSky);
    vec3 spark=coatR*sheen*(.38+.77*chip)*filmAO*gloss*1.16;
    vec3 beadLight=vec3(.87,.92,.95)*flow.w*flow.w*flow.y*(.14+.86*openSky)*filmAO*.196;
    return spark+beadLight;
  }
`;
