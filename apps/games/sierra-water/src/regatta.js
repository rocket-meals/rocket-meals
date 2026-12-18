import * as T from 'three';
import {level,center,width,clamp} from './world.js';
import {createRegatta} from './regatta-flow.js';
import {createPaperFleet} from './regatta-boats.js';

// A low, reflective edge where the folds meet the water, followed by
// a pair of diverging capillary trains. The contact patch is independent
// of Sierra's cached mountain shadow map and travels with each hull.
function contacts(count){
  const geo=new T.PlaneGeometry(1,1);
  geo.rotateX(-Math.PI/2);
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    uniforms:{t:{value:0}},
    vertexShader:`
      varying vec2 q;
      varying float seed;
      void main(){
        q=vec2(position.x*1.13,position.z*1.88-.44);
        vec4 world=instanceMatrix*vec4(q.x,.009,q.y,1.);
        gl_Position=projectionMatrix*viewMatrix*world;
        seed=fract(float(gl_InstanceID)*.618)*16.;
      }`,
    fragmentShader:`
      varying vec2 q;
      varying float seed;
      uniform float t;
      void main(){
        float x=abs(q.x),y=q.y;
        float shade=1.-smoothstep(.33,1.08,length(q*vec2(4.68,2.23)));
        float bow=length(vec2(x,y-.204)*vec2(1.2,1.));
        float rim=abs(bow-.137);
        float p=clamp(.28-y,0.,1.7);
        float fan=x-.107-.236*p-.011*sin(11.*p+t*7.+seed);
        float wobble=cos(p*31.-t*13.+seed+q.x*38.);
        float waves=exp(-abs(fan)*85.)+.44*exp(-abs(fan-.095)*100.);
        waves*=smoothstep(.0,.32,p)*(1.-smoothstep(.31,1.37,p))*(.62+.35*wobble);
        float light=.32*waves+.34*exp(-rim*72.)*smoothstep(.203,.299,y);
        float alpha=.55*shade+light;
        gl_FragColor=vec4(mix(vec3(.004,.022,.016),vec3(.79,.94,.90),light/max(.0001,alpha)),alpha);
      }`
  });
  const mesh=new T.InstancedMesh(geo,mat,count);
  mesh.name='Travelling bowlets and fold shadows';
  mesh.renderOrder=30;
  mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return mesh;
}

// The flags hang above the far bank and do not occlude the racing line.
// A narrow chequered cord sits just below the surface, running between
// the two posts. Only the boats' leading ends count for the finish.
function finishLine(z){
  const y=level(z),left=center(z)-width(z)+.25,right=center(z)+width(z)-.25;
  const group=new T.Group();
  group.name='Mooring posts and pennants';
  const xyz=[],rgb=[],color=new T.Color();
  const brick=0xb7371a,ivory=0xfdf3cf,navy=0x162735;
  function tri(a,b,c,tint){
    color.setHex(tint);
    for(const p of [a,b,c]){xyz.push(...p);rgb.push(color.r,color.g,color.b)}
  }
  function quad(a,b,c,d,tint){tri(a,b,d,tint);tri(b,c,d,tint)}
  const postMaterial=new T.MeshStandardMaterial({color:0x714328,roughness:.88});
  const postGeometry=new T.CylinderGeometry(.102,.137,6.2,11);
  for(const x of [left,right]){
    const pole=new T.Mesh(postGeometry,postMaterial);
    pole.position.set(x,y+.79,z);
    pole.castShadow=true;pole.receiveShadow=true;
    group.add(pole);
    for(let j=0;j<4;j++)for(let i=0;i<6;i++){
      let p=(u,v)=>[x+.24*u,y+3.77-.202*v-.053*Math.sin(u),z+.093*Math.sin(u*.89+v*.24)];
      quad(p(i,j),p(i,j+1),p(i+1,j+1),p(i+1,j),(i+j)%2?ivory:navy);
    }
  }
  const sag=u=>y+3.07-.96*4*u*(1-u);
  const point=(u,h=0,d=0)=>[left+(right-left)*u,sag(u)+h,z+d];
  const n=Math.round((right-left)/.57);
  for(let i=0;i<n;i++){
    const u=i/n,v=(i+1)/n;
    quad(point(u),point(v),point(v,.017),point(u,.017),0x684733);
    tri(point(u+.15/n),point(v-.15/n),point((u+v)*.5,-.48,.14*Math.sin(i*1.5)+.09),
        [ivory,brick,ivory,navy][i%4]);
  }
  const groundStart=xyz.length/3;
  const cells=Math.ceil((right-left)/.18);
  for(let j=0;j<2;j++)for(let i=0;i<cells;i++){
    const p=(a,b)=>[left+(right-left)*a/cells,y-.042,z+(b-1)*.115];
    quad(p(i,j),p(i+1,j),p(i+1,j+1),p(i,j+1),(i+j)%2?ivory:navy);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geo.computeVertexNormals();
  const banner=new T.Mesh(geo,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  banner.receiveShadow=true;
  // The finish camera sits directly over the line. Keep the cord in
  // shot, but let the camera look through the near-side bunting.
  group.overhead=value=>geo.setDrawRange(value?groundStart:0,Infinity);
  group.add(banner);
  return group;
}

export const releaseTime=.55;
export function paperRace(ctx){
  const {sim,water}=ctx;
  const race=createRegatta(sim);
  const fleet=createPaperFleet(race.boats.length),contact=contacts(race.boats.length);
  const gate=finishLine(race.finishZ);
  ctx.landscape.group.add(fleet.group,gate);
  ctx.effects.group.add(contact);
  const matrix=new T.Matrix4(),attitude=new T.Euler(),size=new T.Vector3(),s={};
  let elapsed=0;
  function step(t,restart=false){
    const raceTime=Math.max(0,t-releaseTime);
    // An input on the exact release frame can change velocity at time zero.
    if(restart||raceTime<elapsed-1e-7){race.reset();elapsed=0}
    race.update(raceTime-elapsed);
    elapsed=raceTime;
  }
  function sync(t){
    gate.overhead(t>=18.7-1e-8&&t<21.75-1e-8&&!ctx.feature?.wide);
    contact.material.uniforms.t.value=t;
    const hero=race.boats[0];
    for(const b of race.boats){
      sim.sample(b.x,b.z,s,true);
      const height=level(b.z)+s.wave+water.surfaceAt(b.x,b.z,s);
      const l=b.length;
      const lift=.18*l*Math.max(0,-Math.cos(b.roll));
      b.y=height+lift+.003;
      let pitch=b.pitch,roll=b.roll;
      // Finite-size response for the folds closest to the tracking lens.
      if((hero.x-b.x)**2+(hero.z-b.z)**2<12){
        const at=(dx,dz)=>{
          const x=b.x+dx,z=b.z+dz;
          sim.sample(x,z,s,true);
          return level(z)+s.wave+water.surfaceAt(x,z,s);
        };
        const r=.292*l;
        const front=at(b.dx*r,b.dz*r),back=at(-b.dx*r,-b.dz*r);
        pitch+=clamp((back-front)/(.58*l),-.17,.17);
        const right=at(b.dz*r,-b.dx*r),left=at(-b.dz*r,b.dx*r);
        roll+=clamp((right-left)/(.58*l),-.15,.15);
      }
      fleet.place(b.id,b.x,b.y,b.z,b.yaw,pitch,roll,l);
      attitude.set(pitch,b.yaw,Math.sin(roll)*.4,'YXZ');
      matrix.makeRotationFromEuler(attitude).scale(size.setScalar(l)).setPosition(b.x,height,b.z);
      contact.setMatrixAt(b.id,matrix);
    }
    fleet.commit();
    contact.instanceMatrix.needsUpdate=true;
  }
  return {race,sync,step,objects:[fleet.group,gate,contact]};
}
