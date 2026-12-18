// A short reconstruction of each committed failure. The actual grains
// move once in cutbank.js. These clods carry no additional inventory.
import * as T from 'three';
import {center,width,level,rand,clamp,smooth} from './world.js';
import {bedSampler} from './aquatic.js';

const {abs,min,max,sqrt,cbrt,exp,hypot}=Math;
const count=26,duration=1.34,gravity=9.81;

function geometry(){
  const geo=new T.IcosahedronGeometry(1,1),p=geo.attributes.position;
  const colors=new T.BufferAttribute(new Float32Array(p.count*3),3);
  // A broken clump has a flaky, roughly level top and jagged lower
  // edges. Coincident vertices use identical offsets to seal the mesh.
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const wobble=Math.sin(7.73*x+4.37*y-7.12*z);
    const a=1+.191*wobble+.139*Math.cos(13.3*z+4.2*x-7.1*y);
    p.setXYZ(i,a*x+.13*y,min(y*a,.65+.08*x+.09*z),a*z+.24*x);
    const crumb=.85+.34*wobble+.39*y;
    colors.setXYZ(i,crumb,crumb*(.91+.21*smooth(.51,.78,y)),crumb*.90);
  }
  geo.computeVertexNormals();
  geo.setAttribute('color',colors);
  return geo;
}

function material(maps){
  const m=new T.MeshPhongMaterial({vertexColors:true,flatShading:true,
    specular:0x28211a,shininess:21});
  m.onBeforeCompile=shader=>{
    shader.uniforms.debrisFine=maps.fine;
    shader.vertexShader='varying vec3 crumb;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ncrumb=position;');
    shader.fragmentShader='varying vec3 crumb;\nuniform sampler2D debrisFine;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec3 soil=texture2D(debrisFine,.085*crumb.xz+vec2(.054,.067)*crumb.y).rgb;
        diffuseColor.rgb*=.225+6.9*soil;
      `);
  };
  return m;
}

// After an initial tumble, a submerged clod relaxes toward the local
// current and its settling speed. Integrating that velocity preserves
// both position and velocity at the water entry time.
export function fallPath(out,t,height,vx,vz,currentX,currentZ,terminal){
  const contact=sqrt(2*height/gravity),wet=max(0,t-contact),dry=min(t,contact);
  const tau=terminal/gravity;
  const coast=-tau*Math.expm1(-wet/tau);
  out.x=(dry+coast)*vx+(wet-coast)*currentX;
  out.z=(dry+coast)*vz+(wet-coast)*currentZ;
  out.y=height-.5*gravity*dry*dry-terminal*(wet-coast)-gravity*dry*coast;
  out.wet=wet;
  return out;
}

export function bankDebris(ctx,group,bed,maps){
  const {sim,camera}=ctx;
  const floor=bedSampler(bed);
  const mesh=new T.InstancedMesh(geometry(),material(maps),count*sim.cutbank.sites.length);
  mesh.name='Collapsing soil and gravel';
  mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.receiveShadow=true;
  group.add(mesh);
  const transform=new T.Object3D(),tint=new T.Color(),probe={},path={};
  let n=0,jets=0;
  const strikes=new Float32Array(6*8*sim.cutbank.sites.length);
  function fragments(bank,site,age,distance){
    const {index:i,side,z,normal}=site;
    const random=rand(11931+311*i+bank.failures[i]*1337);
    const roof=bank.height[i]-bank.toe[i],span=bank.critical[i];
    const volume=roof*span;
    const tx=center(z)-side*(.36-width(z));
    const signal=sim.sample(tx,z,probe);
    const slope=center(z+.5)-center(z-.5)+side*(width(z+.5)-width(z-.5));
    // The falling cap breaks along the bank in a handful of sections.
    // The remaining crumbs tumble across exposed soil towards the toe.
    const pieces=5+Math.floor(random()*4);
    const stage=sim.stage(z);
    for(let k=0;k<count;k++){
      const large=k<pieces;
      const offset=large?(k+.12+.76*random())/pieces-.5:random()-.5;
      const t=age-.061*random()-.051*abs(offset);
      const z0=z+offset;
      const edge=center(z0)+side*width(z0);
      const x0=edge+side*(.065+.133*random());
      const size=cbrt(volume*(large?.77/pieces:.23/(count-pieces))*.2387)*(.54+.47*random());
      const a=size*(.66+.34*random()),b=size*(.62+.39*random()),c=size*(.92+.61*random());
      const surface=level(z0)+stage;
      const lip=clamp(floor(x0,z0)-surface+.024+.38*b,.057,.229);
      const out=side*(.92+.63*random())*sqrt(2*gravity*lip)*normal;
      const roll=random()-.5,spin=.9+2.67*random();
      const shade=.68+.78*random(),sink=.53+.22*random();
      if(t<0||(!large&&distance>11*11))continue;
      const hit=sqrt(2*lip/gravity);
      if(large&&t>=hit&&t<hit+.47){
        const start=6*jets++;
        strikes[start]=x0-out*hit;
        strikes[start+1]=z0+(out*slope+.26*roll)*hit;
        strikes[start+2]=t-hit;
        strikes[start+3]=out;
        strikes[start+4]=slope;
        strikes[start+5]=i*1024+k*59+bank.failures[i];
      }
      fallPath(path,t,lip,-out,out*slope+.26*roll,.68*signal.vx,.68*signal.vz,
        sqrt(1.6*gravity*size));
      const x=x0+path.x,w=z0+path.z;
      const bottom=floor(x,w);
      const settle=1.-smooth(.86*sink,1.17,t);
      if(settle<.013)continue;
      const ratio=.06+.51*smooth(.071,.31,t);
      const y=max(surface+path.y,bottom+ratio*b);
      const bury=(1.-settle)*(1.44*b+.023);
      // Roll rapidly over the lip. Water damps the rotation and the
      // irregular face sinks into the receiving gravel as it settles.
      const rotation=spin*(1-exp(-4.7*t));
      transform.position.set(x,y-bury,w);
      transform.rotation.set(roll*(.74+rotation),Math.atan(slope)+1.19*roll,
        side*rotation+.28*roll,'YXZ');
      transform.scale.set(a,b,c).multiplyScalar(smooth(0,.052,t)*(.52+.48*settle));
      transform.updateMatrix();
      const wet=y<surface?.75:1;
      tint.setRGB(.27,.226,.179).multiplyScalar(wet*shade);
      mesh.setColorAt(n,tint);
      mesh.setMatrixAt(n++,transform.matrix);
    }
  }
  function update(dt){
    n=jets=0;
    const bank=sim.cutbank;
    if(bank&&ctx.params.view==='natural'&&camera){
      const eye=camera.position;
      for(const site of bank.sites){
        const age=sim.bankAge(site);
        if(age>duration)continue;
        const {x,z,side,index:i}=site;
        const d=(eye.x-x)**2+(eye.z-z)**2+(eye.y-level(z))**2;
        if(d>28*28)continue;
        if(age>=.125-1e-9&&age<.125+dt-1e-9){
          const volume=(bank.height[i]-bank.toe[i])*bank.critical[i];
          ctx.audio?.splash?.(x-.33*side,z,.38+.32*smooth(.005,.024,volume));
        }
        fragments(bank,site,age,d);
      }
    }
    mesh.count=n;
    mesh.visible=n>0;
    if(n){
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0,n*16);
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0,n*3);
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true;
    }
    return n>0;
  }
  // Every clod strikes independently along the failed edge. Reuse the
  // existing spray batch and let a fast downstream current deflect it.
  function spray(drops,base,capacity){
    for(let i=0;i<6*jets;i+=6){
      const x=strikes[i],z=strikes[i+1],age=strikes[i+2],out=strikes[i+3];
      const slope=strikes[i+4],r=rand(strikes[i+5]);
      const sample=sim.sample(x,z,probe,true);
      const top=level(z)+sample.wave+sim.stage(z);
      const amount=ctx.low?19:39;
      for(let j=0;j<amount&&base<capacity;j++){
        const t=age-.068*r();
        const a=r()*6.2831853,h=.18+.78*r();
        const vx=Math.cos(a)*h-.247*out+.12*sample.vx;
        const vz=Math.sin(a)*h+.248*out*slope+.12*sample.vz;
        const vy=.4+(1.06+.32*abs(out))*r()**1.65,life=vy/4.905;
        const diameter=.003+.014*r()**2,seed=r();
        if(t<0||t>=life)continue;
        const alpha=.63*smooth(0,.043,t/life)*(1-smooth(.6,1,t/life));
        drops.put(base++,x+vx*(t+.044),top+t*(vy-4.905*t),z+vz*(t+.044),
          vx,vy-9.81*t,vz,diameter,diameter*1.55,alpha,-seed);
      }
    }
    return base;
  }
  return {update,spray};
}
