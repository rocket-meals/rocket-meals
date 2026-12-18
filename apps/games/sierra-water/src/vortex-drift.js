import * as T from 'three';
import {rand,smooth} from './world.js';
import {SPIN,DRAW,CORE,parcelRadius,potential} from './vortex-flow.js';
import {sinkUniforms,sinkVertex} from './vortex-shader.js';
import {createPaperFleet} from './regatta-boats.js';

// A single, partly stripped pine limb with a fork and several broken
// twig stubs. Reuse the geometry at different sizes and bark colours.
function limb(){
  const p=[],rgb=[];
  const rnd=rand(1887);
  const wood=[.45,.248,.106],bark=[.105,.061,.033];
  function side(a,b,c,l,tint=bark){
    p.push(...a,...b,...c);
    for(let i=0;i<3;i++)rgb.push(l*tint[0],l*tint[1],l*tint[2]);
  }
  function branch(a,b,r0,r1){
    const ax=new T.Vector3(...b).sub(new T.Vector3(...a)).normalize();
    const x=ax.clone().cross(new T.Vector3(0,1,0)).normalize();
    const y=ax.clone().cross(x);
    const ring=(base,r)=>{
      const verts=[];
      for(let i=0;i<7;i++){
        const t=i*6.283185/7,o=r*(.85+.32*rnd());
        verts.push(new T.Vector3(...base).addScaledVector(x,o*Math.cos(t))
          .addScaledVector(y,o*Math.sin(t)).toArray());
      }
      return verts;
    };
    const from=ring(a,r0),to=ring(b,r1);
    for(let i=0;i<7;i++){
      const j=(i+1)%7,v=.67+1.07*rnd(),tint=rnd()<.12?wood:bark;
      side(from[i],from[j],to[i],v,tint);side(from[j],to[j],to[i],v*.87,tint);
      side(a,from[j],from[i],1.,wood);side(b,to[i],to[j],1.1,wood);
    }
  }
  branch([-.018,.0,-.53],[.009,.029,.09],.066,.048);
  branch([.009,.029,.065],[-.046,.024,.52],.051,.031);
  branch([.0,.03,-.036],[.141,.105,.16],.031,.021);
  branch([.141,.105,.16],[.22,.095,.385],.024,.012);
  branch([-.008,.032,-.235],[-.173,.146,-.152],.019,.011);
  branch([-.034,.026,.259],[-.126,.07,.435],.017,.009);
  branch([-.023,.045,.159],[.006,.19,.25],.017,.012);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geo.computeVertexNormals();
  return geo;
}

// Pressure changes fling droplets off the turning crest. Each short arc
// has a ballistic vertical component, and keeps its parent's tangential
// speed. A second, longer-lived population rides down the funnel wall.
function makeSpray(ctx,basin){
  const total=ctx.low?1560:5100,rng=rand(5130);
  const geo=new T.BufferGeometry(),data=new Float32Array(total*4);
  for(let i=0;i<data.length;i++)data[i]=rng();
  geo.setAttribute('position',new T.BufferAttribute(new Float32Array(total*3),3));
  geo.setAttribute('dropSeed',new T.BufferAttribute(data,4));
  const uniforms={intakeEye:{value:new T.Vector4()},intake:{value:new T.Vector2()},planeY:{value:0},screenH:{value:0}};
  const mat=new T.ShaderMaterial({
    uniforms,defines:{RESERVOIR:1},transparent:true,depthWrite:false,
    vertexShader:sinkUniforms+sinkVertex+/* glsl */`
      attribute vec4 dropSeed;
      uniform float planeY,screenH;
      varying float intensity,opacity,fluff;
      void main(){
        float t=intake.x;
        float g=dropSeed.x;
        float life=.25+.49*dropSeed.y;
        float age=fract(t/life+dropSeed.z);
        float a=dropSeed.w*6.2831853;
        float r=1.63+6.22*g*g;
        float flight=(age-.5)*life;
        float acceleration=flight/(r*r+4.35);
        r-=8.3*r*acceleration;
        a+=27.4*acceleration;
        float crest=a+2.42*log(.65+r)-.75*t;
        float sine=sin(3.*crest+.69*sin(2.*crest+1.4*t));
        float pressure=smoothstep(-.4,.95,sine+.21*sin(9.*crest+.81*r-.42*t));
        float arc=4.905*life*life*age*(1.-age);
        vec2 p=r*vec2(cos(a),sin(a));
        float height=planeY+drawdown(p);
        fluff=smoothstep(.82,1.,dropSeed.z);
        float jump=.009+arc*(.11+.71*pressure);
        height+=jump-.045+.03*sin(a+t*2.);
        vec2 xz=intakeEye.xy+p*intakeEye.w;
        vec4 mv=modelViewMatrix*vec4(xz.x,height,xz.y,1.);
        gl_Position=projectionMatrix*mv;
        float size=.011+.041*dropSeed.y*dropSeed.y+.173*fluff;
        float pixels=screenH*size*projectionMatrix[1].y/max(.6,-mv.z);
        gl_PointSize=clamp(pixels,1.,32.);
        intensity=(.46+.76*dropSeed.y)*(.45+.51*smoothstep(1.4,4.3,r));
        opacity=intake.y*smoothstep(0.,.14,age)*(1.-smoothstep(.62,1.,age))*
          (.084+.76*pressure)*min(1.,pixels*pixels)*mix(1.,.137,fluff);
      }
    `,
    fragmentShader:/* glsl */`
      varying float intensity,opacity,fluff;
      void main(){
        vec2 xy=gl_PointCoord*2.-1.;
        float r2=dot(xy,xy);
        if(r2>1.)discard;
        float a=1.-smoothstep(.13,.98,r2);
        gl_FragColor=vec4(vec3(.96,1.14,1.22)*intensity,opacity*a*mix(1.,a,fluff));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const points=new T.Points(geo,mat);
  points.frustumCulled=false;points.renderOrder=5;
  points.name='Spindrift over the air core';
  function sync(){
    const s=basin.swirl;
    points.visible=s.strength>.002;
    if(!points.visible)return;
    uniforms.intakeEye.value.set(s.x,s.z,s.depth,s.radius);
    uniforms.intake.value.set(s.clock,s.strength);
    uniforms.planeY.value=basin.level;
    uniforms.screenH.value=ctx.renderer.domElement.height*.5;
  }
  return {points,sync};
}

export function createSpindrift(ctx,basin,bed){
  const group=new T.Group();
  ctx.effects.group.add(group);
  const spray=makeSpray(ctx,basin);
  group.add(spray.points);
  const count=ctx.low?23:42;
  const sticks=new T.InstancedMesh(limb(),new T.MeshLambertMaterial({
    side:T.DoubleSide,vertexColors:true}),count);
  sticks.frustumCulled=false;
  sticks.name='Drawn-in branches';
  group.add(sticks);
  const paper=createPaperFleet(1);
  group.add(paper.group);
  const rng=rand(877),motions=[];
  const color=new T.Color(),pose=new T.Object3D();
  for(let i=0;i<count;i++){
    const r=i===0?8.62:Math.sqrt(19+201*rng());
    motions.push({r,p:potential(r),a:i===0?2.7:6.2831853*rng(),spin:(rng()-.5)*3,
       size:i===0?1.57:i===1?1.24:.18+.57*rng()**2.2});
    sticks.setColorAt(i,color.setRGB(.9+.5*rng(),.68+.44*rng(),.5+.55*rng()));
  }
  const sample={};
  function height(x,z){
    ctx.sim.sample(x,z,sample,true);
    return basin.level+sample.wave+ctx.water.surfaceAt(x,z,sample);
  }
  function update(t){
    spray.sync();
    const s=basin.swirl;
    const tail=smooth(21.4,23,t),time=t>20?0:s.clock;
    const scale=(1-smooth(8.35,11,t))+tail;
    sticks.visible=!!scale;
    paper.group.visible=!!scale;
    if(!scale)return;
    for(let i=0;i<count;i++){
      const o=motions[i],q=o.p-DRAW*time;
      const r=q> -3.3?parcelRadius(q):0;
      const a=o.a+SPIN/DRAW*Math.log(o.r/Math.max(.25,r));
      const x=s.x+Math.cos(a)*r,z=s.z+Math.sin(a)*r;
      const l=o.size*scale*smooth(.67,1.46,r);
      const isBoat=i===0;
      if(!l||height(x,z)<bed(x,z)+l*.12){
        if(isBoat)paper.group.visible=false;
        pose.scale.setScalar(0);pose.updateMatrix();sticks.setMatrixAt(i,pose.matrix);
        continue;
      }
      const yaw=-a-.29+o.spin*(.57+.36*Math.sin(t*.77+i))*(isBoat?.18:1);
      const dx=.32*l*Math.sin(yaw),dz=.32*l*Math.cos(yaw);
      const fore=height(x+dx,z+dz),aft=height(x-dx,z-dz),mid=height(x,z);
      const pitch=Math.atan2(aft-fore,.64*l);
      const roll=Math.atan2(height(x+dz,z-dx)-height(x-dz,z+dx),.64*l);
      const y=Math.max(mid,.32*mid+.34*(fore+aft));
      if(isBoat){
        paper.place(0,x,y+.009,z,yaw,pitch,roll,l);
        ctx.water.foldPose.value.set(x,z,Math.sin(yaw)/l,Math.cos(yaw)/l);
        pose.scale.setScalar(0);
      }else{
        pose.position.set(x,y+.012*l,z);
        pose.rotation.set(pitch,yaw,roll,'YXZ');
        pose.scale.setScalar(l);
      }
      pose.updateMatrix();sticks.setMatrixAt(i,pose.matrix);
    }
    sticks.instanceMatrix.needsUpdate=true;
    paper.commit();
  }
  return {group,update};
}
