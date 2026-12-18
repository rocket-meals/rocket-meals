import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createGame} from '../src/kayak.js';
import {buildBoat} from '../src/paddler.js';
import {createHydro} from '../src/hydro.js';
import {center, width, level, ground, rocks} from '../src/world.js';

test('The active blade sweeps the water from catch to exit on alternate sides',()=>{
  const sim={
    sample:(x,z,out)=>Object.assign(out,{wave:.022,vx:0,vz:0,turbulence:0}),
    disturb(){}
  };
  const water={surfaceAt:()=>.04};
  const game=createGame({scene:new T.Scene(),camera:new T.PerspectiveCamera(),sim,water},
    {axis:()=>0,accelerate:()=>0});
  game.startLake();
  const {blade,boat}=game;
  const startY=boat.position.y;
  let active,previous=0,strokes=0;
  for(let i=0;i<240;i++) {
    game.update(1/60);
    assert.ok(Math.abs(boat.position.y-startY)<.002,'no artificial heave in calm water');
    assert.ok(Math.abs(blade.y-level(blade.z)-.062)<.0001,'wind and hydraulic heights both count');
    if(blade.wet>0) {
      assert.ok(blade.tip.y<blade.y);
      assert.ok((blade.x-boat.position.x)*blade.side>.37,'blade clears the gunwale');
      const reach=blade.z-boat.position.z;
      if(!active) {
        assert.notEqual(blade.side,previous);
        active={side:blade.side,catch:reach,depth:0};
      }
      assert.equal(blade.side,active.side);
      active.depth=Math.max(active.depth,blade.y-blade.tip.y);
      active.exit=reach;
    } else if(active) {
      assert.ok(active.depth>.30&&active.depth<.46,'most of the blade is submerged');
      assert.ok(active.catch>.45&&active.exit<.05,'the blade pulls toward the hip');
      previous=active.side;
      active=null;
      strokes++;
    }
  }
  assert.ok(strokes>=4);
});

test('Both grips stay connected and the paddle clears the helmet on a steep bank',()=>{
  const {boat,animate}=buildBoat();
  const paddle=boat.children.find(p=>p.name.includes('paddle'));
  const head=boat.children.find(p=>p.name.includes('helmet'));
  const cuffs=boat.children.filter(p=>p.name.includes('dry cuff'));
  assert.equal(cuffs.length,2);
  const wrist=new T.Vector3(),axis=new T.Vector3(),local=new T.Vector3();
  for(const bank of [-1,1])for(const pitch of [-.136,.185]) {
    boat.rotation.set(pitch,0,.23*bank,'YXZ');
    for(let k=0;k<180;k++) {
      animate(k*Math.PI/90,-bank,()=>0);
      axis.set(0,1,0).applyQuaternion(paddle.quaternion);
      for(const arm of cuffs) {
        wrist.set(0,.336,0).applyQuaternion(arm.quaternion).add(arm.position).sub(paddle.position);
        assert.ok(Math.abs(Math.abs(axis.dot(wrist))-.37)<.001);
        assert.ok(wrist.cross(axis).length()<.001);
      }
      local.copy(head.position).sub(paddle.position);
      assert.ok(local.cross(axis).length()>.174,'shaft stays outside the visor');
    }
  }
});

test('Lake paddling supports wakes, steering, braking, orbit and a clean race restart',()=>{
  let steering=0, throttle=0;
  const sim=createHydro(), camera=new T.PerspectiveCamera(64,16/9,.12,1400);
  const game=createGame({scene:new T.Scene(),camera,sim},
    {axis:()=>steering,accelerate:()=>throttle});
  const gates=game.group.children.filter(o=>o.position.z>1);
  game.startLake();
  const p=game.boat.position;
  const offset=()=>camera.position.clone().sub(p);
  const steps=n=>{for(let i=0;i<n;i++)game.update(.05)};
  assert.ok(game.active && game.lake && !game.finished);
  assert.equal(gates.length,10);
  assert.ok(gates.every(g=>!g.visible));
  assert.ok(p.z>=166 && p.z<168 && p.x>=12 && p.x<=14);
  const initial=offset(), revision=sim.revision;
  steps(20);
  assert.ok(p.z>170 && sim.revision>revision);
  game.orbit(230,-120);
  game.zoom(-240);
  steps(20);
  assert.ok(Math.abs(offset().x)>2 && offset().length()<initial.length());
  assert.ok(camera.position.y>level(camera.position.z)+.4);
  steps(50);
  assert.ok(Math.abs(offset().x)<.15 && offset().z<0);
  steering=1;
  steps(20);
  assert.ok(game.boat.rotation.y<-.65);
  throttle=-1;
  steps(20);
  const stopped=p.clone();
  steps(20);
  assert.ok(p.distanceTo(stopped)<1);

  // Cross the lake several times with a fixed flow field, including automatic
  // turns at both banks. Check the camera and hull against the actual shore.
  throttle=1;
  steering=0;
  const shore=rocks.filter(r=>r.z>150 && r.y+r.ry>level(r.z)-.12);
  for(let i=0;i<1200;i++) {
    if(i%60===0)game.orbit(450, i%120===0?160:-160);
    steps(1);
    assert.ok(p.z>=166 && p.z<=246);
    assert.ok(Math.abs(p.x-center(p.z))<width(p.z)-1.6);
    assert.ok(camera.position.y>level(camera.position.z)+.55);
    assert.ok(camera.position.y>ground(camera.position.x,camera.position.z)+.35);
    for(const r of shore) {
      const eye=camera.position;
      if(Math.abs(eye.z-r.z)<Math.max(r.rx,r.rz)) {
        const c=Math.cos(r.rot), s=Math.sin(r.rot);
        const dx=eye.x-r.x, dz=eye.z-r.z;
        assert.ok(Math.hypot((dx*c-dz*s)/r.rx,(dx*s+dz*c)/r.rz,(eye.y-r.y)/r.ry)>1);
      }
      if(Math.abs(p.z-r.z)>r.rz+2)continue;
      assert.ok(Math.hypot(p.x-r.x,p.z-r.z)>Math.max(r.rx,r.rz)+.45);
    }
  }
  assert.ok(game.active && game.lake && !game.finished);
  assert.equal(game.passed,0);
  game.start();
  assert.equal(game.lake,false);
  assert.ok(gates.every(g=>g.visible));
  assert.equal(game.elapsed,0);
  assert.ok(game.boat.position.z<0);
});

test('The runabout planes, banks, slows to idle and yields the controls back to the kayak',()=>{
  const sim=createHydro(), camera=new T.PerspectiveCamera(60,16/9,.12,1400);
  let steering=0,throttle=0;
  const game=createGame({scene:new T.Scene(),camera,sim},
    {axis:()=>steering,accelerate:()=>throttle});
  const steps=n=>{for(let i=0;i<n;i++)game.update(.05)};
  const gates=game.group.children.filter(o=>o.position.z>1);
  game.startLake();
  const kayak=game.boat;
  game.startLaunch();
  const motor=game.boat, p=motor.position;
  assert.ok(game.active&&game.lake&&game.launch&&!game.finished);
  assert.notEqual(motor,kayak);
  assert.equal(kayak.parent,null);
  assert.equal(game.length,4.1);
  assert.equal(game.beam,1.52);
  assert.ok(gates.every(o=>!o.visible));
  assert.ok(game.speed>5.8&&game.speed<6.2);
  assert.equal(game.blade.wet,0);
  const cruise=p.y-level(p.z);
  const revision=sim.revision;
  throttle=1;
  steps(1);
  assert.ok(game.speed<6.5,'acceleration takes time');
  steps(66);
  assert.ok(game.speed>10.5&&game.speed<11.3);
  assert.ok(game.throttle>.98&&game.throttle<=1);
  assert.ok(sim.revision>revision);
  assert.ok(p.y-level(p.z)>cruise+.012,'planing lifts the hull');
  steering=1;
  steps(20);
  assert.ok(motor.rotation.y<-.35&&motor.rotation.z>.04);
  throttle=-1;
  steering=0;
  steps(100);
  assert.ok(game.speed<.32&&game.throttle<.01);
  assert.ok(Math.abs(motor.rotation.z)<.03);
  steering=-1;
  const yaw=motor.rotation.y;
  steps(24);
  assert.ok(motor.rotation.y>yaw+.2,'low-speed steering remains available');
  steering=0;
  throttle=1;
  game.orbit(244,-86);
  game.zoom(-320);
  const near=rocks.filter(r=>r.z>156&&r.y+r.ry>level(r.z)-.15);
  for(let i=0;i<900;i++){
    steps(1);
    assert.ok(p.z>=166&&p.z<=246);
    assert.ok(Math.abs(p.x-center(p.z))<width(p.z)-4);
    assert.ok(camera.position.y>level(camera.position.z)+.55);
    assert.ok(camera.position.y>ground(camera.position.x,camera.position.z)+.35);
    for(const r of near) {
      if(Math.abs(p.z-r.z)>r.rz+3)continue;
      assert.ok(Math.hypot(p.x-r.x,p.z-r.z)>Math.max(r.rx,r.rz)+2.05);
    }
    assert.equal(game.blade.wet,0);
  }
  assert.equal(game.passed,0);
  assert.equal(game.finished,false);
  game.startLake();
  assert.equal(game.boat,kayak);
  assert.equal(game.launch,false);
  assert.equal(game.length,2.76);
  assert.ok(game.blade.wet>0);
  game.startLaunch();
  assert.equal(game.boat,motor);
  game.start();
  assert.ok(!game.launch&&!game.lake&&game.active);
  assert.equal(game.boat,kayak);
  assert.equal(motor.parent,null);
  assert.ok(gates.every(o=>o.visible));
});
