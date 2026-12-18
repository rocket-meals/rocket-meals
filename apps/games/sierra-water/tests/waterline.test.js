import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';
import {createHydro} from '../src/hydro.js';
import {level,ground} from '../src/world.js';
import {portRadius,setMedium,throughPort} from '../src/waterline.js';

const rates=[15,30,60,120], band=.17, speed=2.14;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} differs from ${b}`);

test('The eye follows the visible lake stage and invalidates on each medium or waterline change',()=>{
  const camera=new T.PerspectiveCamera(64,16/9,.12,1400);
  let changes=0;
  const ctx={camera,params:{view:'natural'},submerged:false,waterline:false,
    sim:{surging:true,stage:()=>.27,rise:()=>.36},invalidate(){changes++}};
  function check(h,submerged,waterline,z=191,view='natural'){
    const before=changes,changed=ctx.submerged!==submerged||ctx.waterline!==waterline;
    ctx.params.view=view;
    camera.position.set(0,level(z)+.27+h,z);
    setMedium(ctx);
    setMedium(ctx);
    assert.equal(changes,before+Number(changed));
    assert.equal(ctx.submerged,submerged);
    assert.equal(ctx.belowSurface,z>=159&&h<0);
    assert.equal(ctx.waterline,waterline);
    const near=waterline?.019:.12;
    assert.equal(camera.near,near);
    // Check the actual projection as well as the near-plane setting.
    close(new T.Vector3(0,0,-near).applyMatrix4(camera.projectionMatrix).z,-1);
    if(waterline){
      const corner=new T.Vector3(1,1,-1).applyMatrix4(camera.projectionMatrixInverse);
      assert.ok(corner.length()+band<portRadius,'near plane fits inside the glass');
    }
  }
  check(.406,false,false);
  check(.404,false,true);
  check(.03,false,true);
  check(0,false,true);
  check(-.001,true,true);
  check(-.404,true,true);
  check(-.406,true,false);
  check(-.15,true,true,159);
  check(-.15,false,false,158.999);
  check(-.15,true,true);
  check(-.15,false,false,191,'flow');
  check(-.15,false,false,191,'sediment');
  check(-.15,false,false,191,'erosion');
  check(.15,false,false,191,'erosion');
  check(-.15,true,true);
  ctx.sim.surging=false;
  setMedium(ctx);
  assert.equal(ctx.submerged,false,'receding water uncovers a stationary eye');
  assert.equal(ctx.waterline,true);
});

test('Only time after entry counts toward the travel limit in either direction',()=>{
  for(const sign of [-1,1])for(const dt of [...rates.map(hz=>1/hz),.08]){
    const move=(a,b)=>sign*throughPort(sign*a,sign*b,sign,dt);
    close(move(-1,-.5),-.5);
    close(move(portRadius,1),1);
    close(move(.1,-.8),-.8);
    close(move(0,.001),.001);
    // Reach the port one quarter of the way through this frame.
    close(move(-portRadius-.1,-portRadius+.3),-portRadius+.75*dt*speed);
    close(move(0,1),dt*speed);
    let p=-1,n=0;
    while(p<portRadius&&n++<100){
      const next=move(p,1);
      assert.ok(next>p&&next-Math.max(p,-portRadius)<=speed*dt+1e-10);
      p=next;
    }
    assert.ok(p>=portRadius);
    close(move(p,1),1);
  }
  assert.equal(throughPort(0,1,1,0),1,'zero-time camera placement bypasses the limiter');
});

for(const [boat,start] of [['kayak','startLake'],['launch','startLaunch']]){
  test(`${boat} dives and resurfaces smoothly at 15–120 Hz, including from a raised orbit`,()=>{
    const camera=new T.PerspectiveCamera(64,16/9,.12,1400),eye=camera.position;
    const ctx={camera,sim:createHydro(),scene:new T.Scene(),params:{view:'natural'},invalidate(){}};
    const game=createGame(ctx,{axis:()=>0,accelerate:()=>0});
    // Keep a steady hydraulic field. The actual boat and camera still
    // advance, so horizontal travel includes the motion of the hull.
    const height=()=>eye.y-level(eye.z);
    function frame(dt){
      game.update(dt);
      setMedium(ctx);
      assert.ok(eye.z>=159&&eye.y>ground(eye.x,eye.z)+.35,'eye clears the lake bed');
    }
    for(const [hz,raised] of [...rates.map(hz=>[hz,false]),[60,true]]){
      const dt=1/hz;
      ctx.sim.reset();
      game[start]();
      frame(0);
      if(raised){
        game.orbit(0,160);
        for(let i=0;i<20;i++)frame(dt);
        assert.ok(height()>3);
      }
      for(const direction of [-1,1]){
        // The U action toggles the chase camera without resetting the boat.
        game.submersed=!game.submersed;
        const label=`${boat} ${hz} Hz ${direction<0?'dive':'ascent'}${raised?' from raised orbit':''}`;
        let samples=0,transitions=0;
        const hull=game.boat.position;
        for(let i=0;i<hz;i++){
          const a=direction*height(),under=ctx.submerged,oldY=eye.y;
          const before=eye.clone(),pose=camera.quaternion.clone();
          const boom=eye.clone().sub(hull);
          frame(dt);
          if(!raised){
            const angular=pose.angleTo(camera.quaternion)/dt,velocity=before.distanceTo(eye)/dt;
            assert.ok(angular<2.45,`${label} hit ${angular} rad/s`);
            assert.ok(velocity<24,`${label} hit ${velocity} m/s`);
          }
          const b=direction*height();
          if(ctx.submerged!==under)transitions++;
          if(Math.abs(b)<=band){
            samples++;
            assert.ok(ctx.waterline&&camera.near<.02,label);
          }
          if(Math.min(a,b)<=band&&Math.max(a,b)>=-band){
            // Once inside the port, count all travel, including the
            // last partial frame of the crossing.
            // The mean surface still slopes at the inlet. Compare both
            // world heights to the same section to isolate vertical travel.
            const entry=direction*(oldY-level(eye.z));
            const travel=b-Math.max(entry,-portRadius);
            assert.ok(b>=a&&travel<=speed*dt+1e-9,`${label} moved ${travel} m inside port`);
            // At cruise the larger boom is under 7 m long and retracts
            // 13.4% with damping 9.1/s, for an initial rate below 9 m/s.
            boom.sub(eye).add(hull);
            assert.ok(Math.hypot(boom.x,boom.z)<9*dt,`${label} boom jumped`);
          }
          if(!raised&&direction>0&&a>=portRadius&&a<.58){
            // At default zoom both cruise cameras target less than 2.5 m
            // above the water with 10/s damping. Clearing the port must
            // not teleport the camera to the usual .58 m minimum height.
            const maxAscent=(2.5-a)*(1-Math.exp(-10*dt));
            assert.ok(eye.y-oldY<=maxAscent,`${label} jumped from ${a} to ${b} m`);
          }
        }
        assert.ok(samples>=Math.floor(2*band/(speed*dt)),label);
        assert.equal(transitions,1,label);
        assert.equal(ctx.submerged,direction<0,label);
        assert.equal(ctx.waterline,false,label);
        assert.ok(direction*height()>.405,label);
      }
    }
  });
}
