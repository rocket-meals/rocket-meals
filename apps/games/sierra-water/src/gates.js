import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {clamp,level,smooth} from './world.js';

const up=new T.Vector3(0,1,0),across=new T.Vector3(1,0,0);
const flip=new T.Quaternion(0,1,0,0);
const segments=8, attachment=1.76;

function finishLine(half){
  const g=new T.PlaneGeometry(half*2,.292,16,2).toNonIndexed();
  const p=g.attributes.position,colors=[];
  for(let i=0;i<p.count;i++){
    const tile=Math.floor(i/6),odd=(tile+Math.floor(tile/16))%2;
    const sag=1-(p.getX(i)/half)**2;
    p.setY(i,p.getY(i)-.096*sag);
    p.setZ(i,.075*sag);
    if(odd)colors.push(.92,.91,.83);else colors.push(.012,.018,.025);
  }
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  return new T.Mesh(g,new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true}));
}

function pole(r,h,y,top=r){
  return new T.CylinderGeometry(top,r,h,8).translate(0,y,0);
}

// One geometry per material, instanced at the two independent moorings.
function pair(model,pieces,material){
  const mesh=new T.InstancedMesh(mergeGeometries(pieces),material,2);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  // Include both tips through the full range of heave, lean and flutter.
  mesh.boundingSphere=new T.Sphere(new T.Vector3(0,.9,0),4.75);
  model.add(mesh);
  return mesh;
}

// Only the last 18 vertices of the coloured batch flex in local space.
function flutter(geometry,t,force){
  const {position:p,normal:n}=geometry.attributes;
  const first=p.count-2*(segments+1);
  for(let i=0;i<=segments;i++){
    const u=i/segments,phase=7.4*u-t;
    const wave=.095+.076*force*Math.sin(phase);
    const y=1.706-.145*(1-force)*u*u+.032*u*force*Math.sin(phase*.73);
    const z=u*wave;
    const slope=(wave+u*.076*force*7.4*Math.cos(phase))/.66;
    const nz=1/Math.sqrt(1+slope*slope);
    for(let j=0;j<2;j++){
      const k=first+i+j*(segments+1);
      p.setXYZ(k,.026+.66*u,y+(.208-.203*u)*(1-2*j),z);
      n.setXYZ(k,-slope*nz,0,nz);
    }
  }
  for(const a of [p,n]){
    a.clearUpdateRanges();
    a.addUpdateRange(first*3,(a.count-first)*3);
    a.needsUpdate=true;
  }
}

// Model slack in the mooring with a damped horizontal oscillator. Project
// contacts on the real shaft and the hull after the boat has taken its
// step, so a gate can never steer the player or change the scoring line.
function moveFloat(e,x,y,z,dt,craft){
  const lastX=e.ox,lastZ=e.oz;
  let dx=e.ox,dz=e.oz;
  if(dx||dz||e.vx||e.vz){
    // Exact solution of p'' + 9p' + 56.25p = 0. The first swing back
    // falls to under one tenth of the deflection after half a second.
    const drag=Math.exp(-4.5*dt),s=drag*Math.sin(6*dt)/6,c=drag*Math.cos(6*dt);
    const a=c+4.5*s,b=c-4.5*s;
    dx=a*e.ox+s*e.vx;dz=a*e.oz+s*e.vz;
    e.vx=b*e.vx-56.25*s*e.ox;e.vz=b*e.vz-56.25*s*e.oz;
    if(Math.abs(dx)+Math.abs(dz)+.17*(Math.abs(e.vx)+Math.abs(e.vz))<.0005)
      dx=dz=e.vx=e.vz=0;
  }
  e.ox=dx;e.oz=dz;
  if(!craft){e.px=e.pz=undefined;return}
  const {boat,blade}=craft,p=boat.position;
  // In a ferry glide the hull travels obliquely. Measure its actual
  // track before deciding which side of the bow will reach the float.
  const vx=p.x-(e.px??p.x),vz=p.z-(e.pz??p.z);
  e.px=p.x;e.pz=p.z;
  if(Math.abs(x-p.x)>3.4||Math.abs(z-p.z)>3.3){e.side=0;return}
  const a=Math.cos(boat.rotation.y),b=Math.sin(boat.rotation.y);
  const moving=vx*vx+vz*vz>1e-9;
  const slip=clamp((vx*a-vz*b)/Math.max(.01,vx*b+vz*a),-1.4,1.4);
  const front0=(x-p.x)*b+(z-p.z)*a,side0=(x-p.x)*a-(z-p.z)*b;
  const path=side0-slip*front0;
  if(!e.side&&front0<2.42&&front0>1.16&&Math.abs(side0)<1.08&&Math.abs(path)<.76&&moving)
    e.side=Math.sign(path)||Math.sign(side0)||Math.sign(e.dx);
  // A ball moves farther away when struck by the lower blade. The
  // upper blade only needs to clear the narrow shaft above it.
  const m=blade.center,t=blade.tip;
  const fx=t.x-m.x,fy=t.y-m.y,fz=t.z-m.z;
  // Short constraint sweeps let an end settle between the shaft
  // and the hull while a blade is passing the collar.
  for(let sweep=0;sweep<2;sweep++){
    for(let j=0;j<2;j++){
      const vy=j?0:fy;
      const lean=e.lean+.205*e.ox-.026*e.vx;
      const pull=e.pull+.205*e.oz-.026*e.vz;
      const wx=j?fx-fy*lean:fx,wz=j?fz-fy*pull:fz;
      const u=m.x-x-e.ox-(j?(m.y-y)*lean:0);
      const w=m.z-z-e.oz-(j?(m.y-y)*pull:0);
      const f=clamp(-(u*wx+w*wz+vy*(m.y-y-.043))/(wx*wx+vy*vy+wz*wz+.00001),-1,1);
      const h=m.y-y+fy*f;
      if(j?(h<.13||h>2.):(h<-.31||h>.41))continue;
      const r=(j?.093:.241)+.034+.10*smooth(.44,.67,Math.abs(f));
      const rx=u+f*wx,rz=w+f*wz;
      const r2=r*r-(j?0:(h-.043)**2),d2=rx*rx+rz*rz;
      if(d2>=r2)continue;
      const distance=Math.sqrt(d2),depth=Math.sqrt(r2)-distance;
      const kick=distance>.0001?depth/distance:0;
      // Let a moving blade shed a float toward its tip. A purely
      // normal impulse traps the float between the blade and the hull.
      const slide=moving?1.5*Math.min(6.6*dt,depth)*(e.side||Math.sign(side0)):0;
      e.ox+=a*slide-rx*kick;
      e.oz+=(kick?-rz*kick:depth)-b*slide;
    }
    // The signed bow profile steers a crossing float around the tip
    // before the hull reaches full beam. Let it close behind the stern.
    const rx=x+e.ox-p.x,rz=z+e.oz-p.z;
    const front=rx*b+rz*a,side=rx*a-rz*b;
    const gap=front>0?.598-1.67*smooth(1.13,2.51,front):.598*(1-smooth(.958,1.82,-front));
    if(front< -1.82||front>2.45)e.side=0;
    else{
      if(!e.side&&Math.abs(side)<gap)e.side=Math.sign(side)||Math.sign(e.dx);
      if(e.side&&e.side*side<gap){
        const dist=e.side*gap-side;
        e.ox+=a*dist;e.oz-=b*dist;
      }
    }
  }
  // Transfer some of the contact impulse to the float. The tether
  // sheds energy during a prolonged rub along the side of the kayak.
  if(dx!==e.ox||dz!==e.oz){
    const reach=Math.hypot(e.ox,e.oz);
    const tether=1.79;
    if(reach>tether){
      e.ox*=tether/reach;e.oz*=tether/reach;
      // A taut tether can pull a passing float back into the rounded
      // stern. Slide it along the tether circle to clear the after end.
      const hx=p.x-.92*b-x,hz=p.z-.92*a-z;
      const rx=e.ox-hx,rz=e.oz-hz,r=.55;
      if(rx*b+rz*a<0&&rx*rx+rz*rz<r*r){
        // Intersect the two circles. Of the two roots take the one
        // farther astern, then apply the usual limit on float speed.
        const d2=hx*hx+hz*hz;
        const t=(tether*tether+d2-r*r)/(2*d2);
        const q=(Math.sign(hz*b-hx*a)||e.side||1)*Math.sqrt(Math.max(0,tether*tether/d2-t*t));
        e.ox=t*hx-q*hz;e.oz=t*hz+q*hx;
      }
    }
    // Both contact sweeps share one speed limit. A stationary overlap
    // on the reset frame still separates in a single projection.
    const travel=Math.hypot(e.ox-lastX,e.oz-lastZ);
    if(moving&&travel>dt*10.5){
      const f=dt*10.5/travel;
      e.ox=lastX+(e.ox-lastX)*f;e.oz=lastZ+(e.oz-lastZ)*f;
    }
    const gain=.37/Math.max(.01,dt);
    e.vx=clamp(e.vx+(e.ox-dx)*gain,-1.8,1.8);
    e.vz=clamp(e.vz+(e.oz-dz)*gain,-1.8,1.8);
  }
}

export function makeMarkers(ctx,x,z,half,finish){
  const model=new T.Group();
  model.name='Slalom gate';
  model.position.set(x,level(z),z);
  const sleeve=new T.MeshStandardMaterial({color:0xffb720,roughness:.32,
    emissive:0xffb720,emissiveIntensity:.086,side:T.DoubleSide});
  const white=new T.MeshStandardMaterial({color:0xfffced,roughness:.46});
  const posts=pair(model,[pole(.047,1.79,1.04,.034),pole(.065,.05,.294,.059),
    pole(.18,.022,.162,.168)],white);
  const points=[[0,-.156],[.081,-.14],[.132,-.107],[.173,-.042],[.19,.022],
    [.191,.092],[.17,.151],[.142,.207],[.102,.242],[.08,.25],[.076,.284],[0,.284]];
  const shells=[new T.LatheGeometry(points.map(([r,y])=>new T.Vector2(r,y)),14)];
  for(let i=0;i<4;i++)shells.push(pole(.054,.204,.44+i*.394,.053));
  shells.push(new T.PlaneGeometry(1,1,segments,1));
  const buoys=pair(model,shells,sleeve);
  posts.name='Masts';
  buoys.name='Floats and pennants';
  const cloth=buoys.geometry;
  cloth.attributes.position.setUsage(T.DynamicDrawUsage);
  cloth.attributes.normal.setUsage(T.DynamicDrawUsage);
  const line=finish?finishLine(half):null;
  if(line){line.name='Finish ribbon';model.add(line)}
  const sample={},v=new T.Vector3(),m=new T.Matrix4(),q=new T.Quaternion();
  const a=new T.Vector3(),b=new T.Vector3();
  const ends=[{dx:-half},{dx:half}];
  const contact=new T.Vector4(x-half,z,x+half,z);
  let time=0;
  function update(dt,distance,reset,craft){
    if(!reset&&(!dt||!model.visible||distance>=55))return;
    const fade=1-smooth(34,55,distance);
    const force=smooth(0,1.4,ctx.params?.wind??1);
    time=reset?z*.79:time+(5+7*force)*dt;
    for(let i=0;i<2;i++){
      const e=ends[i];
      if(reset){
        e.ox=e.oz=e.vx=e.vz=e.side=0;
        e.px=e.pz=undefined;
      }else moveFloat(e,x+e.dx,model.position.y+e.y,z,dt,craft);
      let height=0,lean=0,pull=0;
      if(fade){
        const px=x+e.dx+e.ox,pz=z+e.oz;
        ctx.sim.sample(px,pz,sample,true);
        // The water clock advances after the game. Lead the small amount
        // of damping so the float still meets fast crests at low frame rates.
        const lead=dt?dt+Math.max(0,.033-.5*dt):0;
        const h=sample.wave+(ctx.water?.surfaceAt?.(px,pz,sample,lead)??0);
        height=clamp(h+(e.oz?level(pz)-level(z):0),-.56,.56)*fade;
        lean=clamp(.022*sample.vx,-.051,.051)*fade;
        pull=clamp(.021*sample.vz,-.09,.129)*fade;
      }
      const previous=e.y;
      e.y=reset?height:T.MathUtils.damp(e.y,height,30,dt);
      const lift=reset||!dt?0:clamp((e.y-previous)/dt,-1.6,1.6);
      e.lean=reset?lean:T.MathUtils.damp(e.lean,lean,7,dt);
      e.pull=reset?pull:T.MathUtils.damp(e.pull,pull-.036*lift,8,dt);
      q.setFromUnitVectors(up,v.set(e.lean+.205*e.ox-.026*e.vx,1,
        e.pull+.205*e.oz-.026*e.vz).normalize());
      if(!i)q.multiply(flip);
      m.makeRotationFromQuaternion(q).setPosition(e.dx+e.ox,e.y,e.oz);
      contact.setComponent(i*2,x+e.dx+e.ox);
      contact.setComponent(i*2+1,z+e.oz);
      posts.setMatrixAt(i,m);
      buoys.setMatrixAt(i,m);
      if(line)(i?b:a).set(0,attachment,0).applyMatrix4(m);
    }
    posts.instanceMatrix.needsUpdate=buoys.instanceMatrix.needsUpdate=true;
    flutter(cloth,time,force);
    if(line){
      line.position.lerpVectors(a,b,.5);
      v.subVectors(b,a);
      line.scale.x=v.length()/(2*half);
      line.quaternion.setFromUnitVectors(across,v.normalize());
    }
  }
  function paint(color){
    sleeve.color.setHex(color);
    sleeve.emissive.copy(sleeve.color);
  }
  return {model,paint,update,contact};
}
