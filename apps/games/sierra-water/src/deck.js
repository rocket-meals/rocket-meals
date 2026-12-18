// A helmet or helm view follows the head position without inheriting
// each shoulder twist. It never feeds back into the physics of the boat.
import * as T from 'three';
import {clamp,smooth} from './world.js';

export const mirrorOnly=1;

export function deckCamera(ctx){
  const {camera}=ctx;
  const eye=new T.Vector3(),saved=new T.Vector3(),rotation=new T.Quaternion();
  const damp=T.MathUtils.damp;
  const solids=[];
  let head=null,launch=false,fov=0,hold=0,yaw=0,pitch=0,zoom=1;
  let aim=0,tilt=0,scale=1,bearing=0,roll=0,nod=0;
  function close(restore=true){
    if(!head)return;
    head.layers.set(0);
    for(const mesh of solids)mesh.renderOrder=0;
    solids.length=0;
    head=null;
    if(!restore)return;
    camera.position.copy(saved);camera.quaternion.copy(rotation);
    camera.fov=fov;
    camera.updateProjectionMatrix();
    ctx.invalidate?.();
  }
  function open(rig,motor){
    if(head)return;
    head=rig.head;
    launch=motor;
    // Keep a whole person in reflections. Only the main view looks
    // out from inside the head.
    head.layers.set(mirrorOnly);
    // From the seat the deck can cover nearly half the river. Let its
    // opaque draws seed depth before the surface. The windscreen and
    // spray still composite in the original transparent queue.
    rig.boat.traverse(mesh=>{
      if(!mesh.isMesh||mesh.renderOrder||mesh.material.transparent||!mesh.material.depthWrite)return;
      mesh.renderOrder=-1;
      solids.push(mesh);
    });
    hold=yaw=pitch=tilt=aim=roll=nod=0;
    scale=zoom=1;
    bearing=rig.boat.rotation.y;
    fov=camera.fov;
    follow(rig.boat,0,true);
    ctx.invalidate?.();
  }
  function look(dx,dy){
    // Horizontal field of regard stops ahead of the near shoulder.
    yaw=clamp(yaw-.0048*dx,-1.34,1.34);
    pitch=clamp(pitch+.0038*dy,-.68,.78);
    hold=2.4;
  }
  function lens(delta){
    zoom=clamp(zoom*Math.exp(.00084*delta),.67,1.14);
  }
  function follow(boat,dt,save){
    if(!head)return;
    if(save){
      // The chase rig keeps tracking behind the scenes. Switching
      // views also works with the physics paused at an arbitrary tick.
      saved.copy(camera.position);
      rotation.copy(camera.quaternion);
    }
    hold=Math.max(0,hold-dt);
    if(!hold){yaw=damp(yaw,0,3,dt);pitch=damp(pitch,0,3,dt)}
    aim=dt?damp(aim,yaw,19,dt):yaw;
    tilt=dt?damp(tilt,pitch,19,dt):pitch;
    scale=dt?damp(scale,zoom,16,dt):zoom;
    // Compensate most roll at the neck. Keep the horizon steadier
    // for a reduced-motion preference and keep the paddle in reach.
    const steady=ctx.reducedMotion;
    const a=boat.rotation;
    const diff=a.y-bearing;
    bearing+=Math.atan2(Math.sin(diff),Math.cos(diff))*(1-Math.exp(-(launch?19:12)*dt));
    roll=damp(roll,steady?0:a.z*(launch?.28:.16),7,dt);
    nod=damp(nod,steady?0:a.x*(launch?.45:.27),9,dt);
    eye.copy(head.position);
    if(!launch)eye.x*=.34;
    eye.y+=launch?.046:.029;
    eye.z+=launch?-.014:.019;
    eye.applyQuaternion(boat.quaternion).add(boat.position);
    camera.position.copy(eye);
    camera.rotation.set(-(launch?.225:.255)-nod-tilt,Math.PI+bearing+aim,-roll,'YXZ');
    const wide=smooth(.60,1.46,camera.aspect);
    const field=clamp((83-12*wide)*scale,43,92);
    if(camera.fov!==field){
      camera.fov=field;camera.updateProjectionMatrix();
    }
  }
  return {open,close,look,lens,follow,get active(){return !!head}};
}
