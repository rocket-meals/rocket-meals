import * as T from 'three';
import {cameraWheel} from './embed-input.js';
import { center, ground, level, width, clamp, rocks, smooth } from './world.js';
import { bedSampler } from './aquatic.js';
import { poolMargin, chuteMargin, throughPort } from './waterline.js';
// Bin each expanded, oriented rock by every eight-metre reach it touches.
// Keep swept camera checks local even on a long pan across the valley.
const rockBins=new Map(),empty=[];
for(const {x,y,z,rx,ry,rz,rot} of rocks){
  // The inclined, blocky shoulders of the big outcrops overhang their
  // hydraulic footprints. At the falls the exact ledge roof takes over.
  const scale=z> -50&&z< -22?1.2:1.2+.19*smooth(1.2,2.2,Math.max(rx,rz));
  const a=scale*rx+.3,b=scale*rz+.3,pad=Math.max(a,b);
  const rock={x,y,z,a,b,pad,h:1.2*ry,c:Math.cos(rot),s:Math.sin(rot)};
  for(let j=Math.floor((z-pad)/8);j<=Math.floor((z+pad)/8);j++){
    if(!rockBins.has(j))rockBins.set(j,[]);
    rockBins.get(j).push(rock);
  }
}
// At the falls the opaque water leaves the hydraulic grid and travels
// several metres beyond it. Keep free flight above its ballistic envelope
// at peak flow, with room for a wide lens. Allow spray to cross the eye.
function jetFloor(x,z) {
  if(z<=-40.4||z>=-26.5||x<=-13||x>=7.2)return 0;
  // Both side channels leave secondary ledges nearer the pool.
  const flank=Math.max(smooth(4.8,6.2,-x),smooth(-1.7,1.9,x));
  const span=7.6+2.1*flank;
  const t=Math.max(0,z+37)/span;
  return Math.min(12.8+.9*smooth(-40.4,-38.5,z),13.7*(1-t*t));
}
export const views=[
  {name:'Granite Falls',eye:[-1.4,2.15,7.7],target:[-5.4,1.87,-30],fov:57},
  {name:'The Narrows',eye:[center(71)-2,level(71)+2.05,71],target:[center(47),level(47)+.1,47],fov:57},
  {name:'Pine Bend',eye:[center(-81)+4,level(-81)+4.45,-81],target:[center(-105),level(-105)+.6,-105],fov:56},
  {name:'Mirror Lake',eye:[-2.7,level(168)+3.3,168],target:[-1.2,level(191)-.4,191],fov:62},
  {name:'High Overlook',eye:[center(87)+28,55,87],target:[-4,1,-14],fov:55},
  {name:'Emerald Point',eye:[-29,8,239],target:[2,-5,176],fov:56},
  {name:'River mouth',eye:[-10.45,-3.83,142.84],target:[.7,-5.72,166.4],fov:56}
];
// A low, fixed view across the west bank of The Narrows. Keep the
// same foreground lupines and the advancing sheet in portrait framing.
export const bankView={
  name:'Lupine Bank',eye:[-11.83,-.19,44.12],target:[-15.12,-1.27,43.1],fov:58
};

// A step into the basin. Frame the mist against the shadow on the
// right bank. This is the same position reached by flying from view 1.
export const sprayView={
  eye:[-3.616,1.995,-13.182],target:[-3.25,2.38,-29.1],fov:46
};

// Along the sunny edge of the shelf. The positions are relative to the
// undisturbed lake. A passing crest moves both the entrance and the aim.
export const diveView={
  eye:[10.206,level(185.547)-.863,185.547],
  target:[8.739,level(191.9)+.984,191.9],fov:76
};

// Look across the mixed gravel on the eastern lip of the inlet.
export const rollingView={
  eye:[20.06,level(175.22)-.485,175.22],
  target:[19.75,level(174.55)-.717,174.55],fov:60
};

// The sand patch in the field film. A small pocket extending into
// the inlet gives the player the same view and room to swim back out.
export const siltView={
  eye:[9.7,-6.53,163.95],target:[11,-7,164],fov:74
};
function swimReach(x,z){
  // Signed distance to the union of the main lake and the pocket.
  // Stay inside the submerged renderer's domain, which begins at 159 m.
  if(z>=172||Math.abs(x-10)>=6)return z-166;
  return Math.max(z-166,5.8-Math.hypot(x-10,z-166));
}

// In the deep pocket downstream of the main jet. Keep part of the
// air–water interface and the boulder below the west shelf in view.
export const plungeView={
  eye:[-3.72,level(-24.88)-1.41,-24.88],
  target:[-4.57,level(-31.36)-.02,-31.36],fov:70
};

// Follow the lake as it broadens. Leave a strip of shallow water in
// front of the wooded shoreline, with the existing room over river banks.
function flightRadius(z){return Math.max(32,width(z)-3.5);}
function flightEdge(z,side){return center(z)+side*flightRadius(z);}

// A submerged eye beside the confluence of two fast streams below
// the boulder garden. The aim clears the gravel in the foreground.
export const chuteView={
  eye:[-5.46,level(67.8)-.56,67.8],
  target:[-8.21,level(62.9)+.48,62.9],fov:76
};

export function createNavigation(ctx,canvas) {
  const {camera}=ctx, keys=new Set(),touch=new Map(),steer=new Set();
  const rise=z=>ctx.sim?.stage?.(z)??ctx.sim?.rise?.(z)??0;
  const surface=z=>level(z)+rise(z);
  let pitch=0,yaw=0, zoom=1, orbit=null;
  let lastRise=0;
  let bed,bedAt,bedVersion,lastAspect,lastFov;
  const offset=new T.Vector3(), look=new T.Vector3(),pan=new T.Vector3();
  camera.rotation.order='YXZ';
  const api={go,dive,update,index:0,bank:false,chute:false,free:false,clearBed:()=>accommodate(camera.position.y,-1),
    axis:()=>Number(keys.has('d')||keys.has('arrowright')||steer.has('right'))-Number(keys.has('a')||keys.has('arrowleft')||steer.has('left')),
    accelerate:()=>Number(keys.has('w')||keys.has('arrowup')||steer.has('up'))-Number(keys.has('s')||keys.has('arrowdown')||steer.has('down')),
    get nearFalls(){
      const p=camera.position;
      return poolMargin(p.x,p.z)>0||(api.index===0&&p.z<159);
    },
    steer,clearInput:clear,detach};
  const portrait=()=>api.bank?1-smooth(.55,1.15,camera.aspect):0;
  function fov(){
    const base=api.bank?bankView.fov+11*portrait():views[api.index].fov;
    camera.fov=clamp(base/zoom,20,81);
    camera.updateProjectionMatrix();
  }
  function go(index,bank=false,spray=false){
    index=(index%views.length+views.length)%views.length;
    api.bank=bank&&index===1;
    api.chute=false;
    const mist=spray&&index===0;
    const view=api.bank?bankView:mist?sprayView:views[index];
    api.index=index;
    api.free=mist;
    zoom=mist?views[0].fov/view.fov:1;
    fov();
    camera.position.fromArray(view.eye);
    lastRise=rise(camera.position.z);
    look.fromArray(view.target);
    if(mist)look.x+=1.85*(1-smooth(.56,1.22,camera.aspect));
    const shift=portrait();
    look.x-=.18*shift;look.y-=.43*shift;look.z+=.56*shift;
    camera.lookAt(look);
    pitch=camera.rotation.x;
    yaw=camera.rotation.y;
    pan.set(0,0,0);
    keys.clear();
    ctx.invalidate();
  }
  function dive(pool=false,rolling=false){
    const chute=pool==='chute';
    const inlet=pool==='inlet';
    clear();
    const p=camera.position;
    if(!inlet&&(chute?api.chute&&chuteMargin(p.x,p.z)>0:pool?poolMargin(p.x,p.z)>0:swimReach(p.x,p.z)>=0)&&p.y<surface(p.z)){
      accommodate(surface(p.z)+1.34,1);
    }else{
      go(chute?1:pool&&!inlet?0:3);
      api.chute=chute;
      const view=inlet?siltView:chute?chuteView:pool?plungeView:rolling?rollingView:diveView;
      const [x,y,z]=view.eye,[a,b,c]=view.target;
      zoom=views[api.index].fov/view.fov; fov();
      camera.position.set(x,y+rise(z),z);
      api.clearBed();
      camera.lookAt(a,b+rise(c),c);
      pitch=camera.rotation.x;
      yaw=camera.rotation.y;
    }
    lastRise=rise(camera.position.z);
    api.free=true;
    ctx.invalidate();
  }
  const blocked=()=>ctx.feature?.active||ctx.study?.active||ctx.tour?.active||ctx.game?.active||document.querySelector('dialog[open]');
  function clear(){keys.clear();touch.clear();steer.clear();orbit=null;pan.set(0,0,0);}
  function press(e){
    if(ctx.feature?.active||ctx.study?.active||e.ctrlKey||e.metaKey||e.altKey||e.target.matches?.('input,select,textarea'))return;
    keys.add(e.key.toLowerCase());
  }
  const release=e=>keys.delete(e.key.toLowerCase());
  window.addEventListener('blur',clear);
  window.addEventListener('keydown',press);
  window.addEventListener('keyup',release);
  function detach(){
    window.removeEventListener('blur',clear);
    window.removeEventListener('keydown',press);
    window.removeEventListener('keyup',release);
  }
  canvas.addEventListener('pointerdown',e=>{
    if(blocked()) return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    touch.set(e.pointerId,new T.Vector2(e.clientX,e.clientY));
    orbit={button:e.button};
  });
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.addEventListener('pointermove',e=>{
    const prev=touch.get(e.pointerId);
    if(!prev||blocked()||!orbit)return;
    const cur=new T.Vector2(e.clientX,e.clientY);
    const dx=cur.x-prev.x,dy=cur.y-prev.y;
    if(touch.size>1) {
      const other=[...touch.values()].find(t=>t!==prev);
      zoom=clamp(zoom*cur.distanceTo(other)/Math.max(1,prev.distanceTo(other)),.69,2.6);
      fov();
    }else if(orbit.button===2){
      offset.set(-dx*.031,dy*.031,0).applyQuaternion(camera.quaternion);
      // Several pointer events can arrive between displayed frames.
      // Integrate them together so the port cannot skip a crossing.
      pan.add(offset);
    }else{
      const k=.0029/zoom;
      pitch=clamp(pitch-dy*k,-1.47,1.42);
      yaw-=dx*k;
      camera.rotation.set(pitch,yaw,0,'YXZ');
    }
    prev.copy(cur);
    api.free=true;
  });
  canvas.addEventListener('lostpointercapture',e=>touch.delete(e.pointerId));
  canvas.addEventListener('wheel',e=>{
    if(blocked())return;
    const delta=cameraWheel(e);
    if(!delta)return;
    e.preventDefault();
    zoom=clamp(zoom*Math.exp(-delta*.001),.69,2.6);
    fov();api.free=true;
  },{passive:false});
  // On steep banks and the moraine the triangles can sit above the
  // hydraulic bed. Clear the mesh under the whole near plane as we turn.
  function terrainFloor(x,z,base) {
    if(bed!==ctx.landscape?.bedGeo){
      bed=ctx.landscape?.bedGeo;
      bedAt=bedSampler(bed);
    }
    const hy=Math.tan(camera.fov*Math.PI/360);
    const r=.12*Math.hypot(1,hy,hy*camera.aspect);
    // Loose till projects up to 13 cm above the analytic bed. Its height
    // stays fixed while the adjacent sand moves.
    const stone=clamp((2-level(z)+base)*3,0,1);
    let floor=base+Math.max(.269,r+.17*stone);
    if(!bed)return floor;
    const clearance=Math.max(.269,r+.025);
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      floor=Math.max(floor,bedAt(x+i*r,z+j*r)+clearance);
    }
    // The toppled branch and large cobbles stand above the moving bed.
    if(poolMargin(x,z)>0&&ctx.landscape?.poolFloor)
      floor=Math.max(floor,ctx.landscape.poolFloor(x,z,r)+clearance);
    if(api.chute&&chuteMargin(x,z)>0&&ctx.aquatic?.chuteFloor){
      // Use the full near-plane diagonal for the footprint. Only the
      // rolled part of its width contributes to vertical clearance.
      const roll=Math.abs(Math.sin(camera.rotation.z));
      const height=.12*Math.hypot(1,hy*(1+camera.aspect*roll));
      floor=Math.max(floor,ctx.aquatic.chuteFloor(x,z,r)+Math.max(.269,height+.025));
    }
    return floor;
  }
  function protect(x,y,z,side){
    const p=camera.position,dx=x-p.x,dz=z-p.z;
    z=clamp(z,-112,246);
    let mid=center(z);
    const radius=flightRadius(z);
    if(Math.abs(x-mid)>radius){
      // Slide along the boundary. Clamping just x on the inside of a
      // bend can push the eye backwards against a held strafe key.
      const s=Math.sign(x-mid);
      const slope=(flightEdge(z+.1,s)-flightEdge(z-.1,s))*5;
      const excess=x-(mid+s*radius);
      z=clamp(z+excess*slope/(1+slope*slope),-112,246);
      x=flightEdge(z,s);
      const u=x-p.x,v=z-p.z;
      if(dx*u+dz*v<0||u*u+v*v>dx*dx+dz*dz){
        z=clamp(p.z,-112,246);
        x=clamp(p.x+dx,flightEdge(z,-1),flightEdge(z,1));
      }
      mid=center(z);
    }
    const lake=Math.min(swimReach(x,z),width(z)-.88-Math.abs(x-mid));
    const pool=poolMargin(x,z)>0||api.chute&&chuteMargin(x,z)>0;
    const stage=rise(z),water=level(z)+stage;
    const base=ground(x,z);
    let floor=terrainFloor(x,z,base);
    // At the lake, ease onto the shallow inlet shelf. The plunge pool
    // has a deep bed right up to the fast water. Stop at that boundary
    // until the diver rises instead of pushing them up an artificial ramp.
    if(!pool&&lake<3){
      const bank=Math.max(base+1.05,water+.66);
      if((poolMargin(p.x,p.z)>0||api.chute&&chuteMargin(p.x,p.z)>0)&&y<bank)return false;
      floor+=Math.max(0,bank-floor)*(1-smooth(0,3,lake));
    }
    for(const r of rockBins.get(Math.floor(z/8))??empty){
      const dx=x-r.x,dz=z-r.z;
      if(Math.abs(dz)>r.pad||Math.abs(dx)>r.pad)continue;
      const d=((dx*r.c-dz*r.s)/r.a)**2+((dx*r.s+dz*r.c)/r.b)**2;
      if(d<1){
        // An inflated shoulder can start above the waterline. As at
        // the falls, stop lateral travel until the player climbs.
        const roof=r.y+r.h*Math.sqrt(1-d)+.55;
        const run=Math.hypot(x-p.x,z-p.z);
        if(run>0&&roof>Math.max(p.y,y)+.82*run)return false;
        floor=Math.max(floor,roof);
      }
    }
    // Approach a vertical cliff horizontally until it blocks travel. An
    // explicit rise can clear the ledge without a snap to the summit.
    if(z> -50&&z< -22&&ctx.landscape?.ledgeAt){
      const top=ctx.landscape.ledgeAt(x,z);
      const jets=jetFloor(x,z);
      if(top>0||jets>0){
        floor=Math.max(floor,top+.39,jets);
        const run=Math.hypot(x-p.x,z-p.z);
        if(run>0&&floor>Math.max(p.y,y)+.82*run)return false;
      }
    }
    // Crossing the waterline takes E/Q, a vertical pan or the Dive action.
    // A rising shelf blocks lateral travel before it can force a surfacing.
    if(floor>water-.1){
      if(side<0||(y<water&&p.y<level(p.z)+lastRise&&(x!==p.x||z!==p.z)))return false;
      y=Math.max(y,water+.04);
    }else if(side<0)y=Math.min(y,water-.04);
    else if(side>0)y=Math.max(y,water+.04);
    y=clamp(y,floor,92);
    // A stem blocks the attempted step without moving the camera to
    // the top of the tree or forcing a nearby diver out of the lake.
    if((x!==p.x||z!==p.z||p.y>=floor)&&ctx.forest?.trunkAt?.(x,y,z)
        &&!ctx.forest.trunkAt(p.x,p.y,p.z))return true;
    p.set(x,y,z);
    bedVersion=ctx.landscape?.bedGeo?.attributes.grain?.version;
    lastAspect=camera.aspect;
    lastFov=camera.fov;
    lastRise=stage;
    return true;
  }
  function accommodate(y,side){
    const p=camera.position;
    if(protect(p.x,y,p.z,side))return;
    // Rare stationary case: retreat to nearby deeper water if a bar rises
    // around a diver, or falling runoff leaves too little headroom.
    for(let r=.12;r<12;r*=1.6)for(let i=0;i<8;i++){
      const angle=i*Math.PI/4;
      if(protect(p.x+r*Math.cos(angle),y,p.z+r*Math.sin(angle),side))return;
    }
    protect(p.x,y,p.z,0);
  }
  function move(delta,vertical,dt){
    const p=camera.position;
    const margin=api.chute?Math.max(poolMargin(p.x,p.z),chuteMargin(p.x,p.z)):poolMargin(p.x,p.z);
    const lake=swimReach(p.x,p.z);
    const swim=lake>0||margin>0;
    const under=swim&&p.y<level(p.z)+lastRise;
    const side=under?(vertical>0?0:-1):(vertical<0?0:1);
    // Check the swept path too. Shift and fast right-drags can otherwise
    // cross an entire shallow bar in one frame.
    // A fast diagonal descent can start outside the pool and enter it
    // within the same frame. Limit the vertical speed on that step too.
    const approaching=margin> -Math.hypot(delta.x,delta.z);
    if(vertical&&delta.y*vertical>0&&(swim||approaching||lake> -Math.hypot(delta.x,delta.z))){
      const h=p.y-level(p.z)-lastRise;
      // Leave room for impact waves above and below the mean stage.
      delta.y=throughPort(h,h+delta.y,Math.sign(vertical),dt,api.chute&&approaching?1.09:approaching?.53:undefined)-h;
    }
    const n=clamp(Math.ceil(Math.hypot(delta.x,delta.y,delta.z)/.24),1,576);
    for(let i=0;i<n;i++){
      if(!protect(p.x+delta.x/n,p.y+delta.y/n,p.z+delta.z/n,side)){
        // Stop forward motion as a whole at the edge of the deep pool.
        // A blocked swimmer can still ascend or descend with E and Q.
        if(vertical||margin<=0)accommodate(p.y+delta.y*(n-i)/n,side);
        break;
      }
    }
  }
  function update(dt){
    if(blocked()){pan.set(0,0,0);return;}
    // Fixed viewpoints stay anchored to the valley. Near the surface a
    // stationary free camera keeps its clearance or its diving depth even
    // while the wave passes, including when the river is reset.
    const p=camera.position, change=rise(p.z)-lastRise;
    const shifted=(swimReach(p.x,p.z)>0||poolMargin(p.x,p.z)>0||api.chute&&chuteMargin(p.x,p.z)>0)
      &&bedVersion!==ctx.landscape?.bedGeo?.attributes.grain?.version;
    const lensChanged=lastAspect!==camera.aspect||lastFov!==camera.fov;
    if(api.free&&(lensChanged||((change||shifted)&&p.y<level(p.z)+lastRise+1.8))){
      accommodate(p.y+change,p.y<level(p.z)+lastRise?-1:1);
    }else lastRise+=change;
    const forward=api.accelerate(),right=api.axis(),vertical=Number(keys.has('e'))-Number(keys.has('q'));
    if(!forward&&!right&&!vertical&&pan.lengthSq()===0)return;
    const step=dt*(keys.has('shift')?21:camera.position.y<surface(camera.position.z)+.66?1.85:7);
    offset.set(right,0,-forward).applyQuaternion(camera.quaternion);
    offset.y+=vertical;
    offset.multiplyScalar(step);
    const intended=vertical*step+pan.y;
    offset.add(pan);
    const dy=offset.y;
    move(offset,intended,dt);
    // Finish a long pointer gesture after emerging from the thin
    // interface. Key travel is continuously resampled from current input.
    const pending=Math.min(Math.abs(pan.y),Math.abs(dy-offset.y));
    pan.set(0,pending>1e-7?Math.sign(pan.y)*pending:0,0);
    api.free=true;
  }
  go(0);
  return api;
}
