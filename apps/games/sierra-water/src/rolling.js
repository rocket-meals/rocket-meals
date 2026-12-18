// Near-bed tracers for the optional surface gravel route. The simulation
// records only accepted transfers. The trajectory between those endpoints
// is an illustration at game speed, independent of the erosion clock.
import * as T from 'three';
import {hash} from './bed-tracks.js';
import {bedSampler} from './aquatic.js';
import {surfaceLevel} from './river-level.js';
import {clamp,smooth,noise} from './world.js';

const g=9.81*(1-1/2.65);
const fract=x=>x-Math.floor(x);

// Height under buoyancy and quadratic drag, calibrated to the same
// terminal speed w as the hydraulic solver. With q = launch speed / w,
// ascent lasts atan(q) / k and descent lasts asinh(q) / k, k = g / w.
// Match the sampled airtime with two Newton steps from the inverse series.
export function saltation(t,duration,w){
  if(t<=0||t>=duration)return 0;
  const k=g/w,r=.5*k*duration;
  let q=r*(1+r*r*(.25+.05*r*r));
  for(let i=0;i<2;i++){
    const d=1/(1+q*q);
    q-=(Math.atan(q)+Math.asinh(q)-2*r)/(d+Math.sqrt(d));
  }
  const u=k*t-Math.atan(q);
  const ratio=Math.sqrt(1+q*q)*(u<0?Math.cos(u):1/Math.cosh(u));
  return w/k*Math.log(Math.max(1,ratio));
}

export function rollSample(data,i,elapsed,out,settling){
  const speed=data[i+3],seed=data[i+4];
  const age=elapsed-.125*fract(seed*43.23);
  const dx=data[i+2]-data[i],length=Math.sqrt(1+dx*dx);
  const life=clamp(length/(.08+speed*(.36+.28*fract(seed*33.9))),.8,3);
  const t=age/life;
  if(t<=0||t>=1)return false;
  const steps=Math.ceil(life*(4.25+1.35*fract(seed*51.3)));
  const phase=t*steps,step=phase|0,u=phase-step;
  // Slow as the chip comes back into contact and accelerate on release.
  // The integrated speed is always positive and ends at the receiver.
  const pulse=.047+.077*fract(seed*89.9+step*.381966);
  const progress=t-pulse*Math.sin(2*Math.PI*u)/steps;
  const drift=.027*Math.sin(3*Math.PI*progress+seed*36)*Math.sin(Math.PI*progress);
  const speedRatio=smooth(.42,1.97,speed);
  const launch=fract(seed*83.4+step*(.353+.32*seed+.174*step));
  let height=0;
  if(launch<.18+.28*speedRatio){
    // Vary the release with roughness while retaining a contact interval.
    const w=.71+.27*fract(91.7*seed+step*.692);
    const a=(u-.5*(1-w))*life/steps,duration=w*life/steps;
    height=saltation(a,duration,settling);
  }
  out.x=data[i]+dx*progress+drift/length;
  out.z=data[i+1]+progress-drift*dx/length;
  out.tx=dx/length;out.tz=1/length;
  out.seed=seed;
  out.lift=height;
  const r=out.radius=.00645+.00235*fract(73.6*seed);
  const rotation=length*(.38+.17*seed)/r;
  out.spin=27*seed+Math.min(rotation,(14+8*fract(57.9*seed))*life)*progress;
  out.show=smooth(0,.11,age)*smooth(0,.15,life-age);
  return true;
}

const attributes=/* glsl */`
  attribute vec4 site,roll,bedSlope;
  uniform vec3 sunDir;
  uniform float light;
  vec3 shape(float seed){
    return vec3(.8+.36*fract(17.*seed),.66+.28*fract(31.*seed),1.17);
  }
  // Exact support of the three icosahedron vertex families on
  // the local bed plane. The x deformation leaves this unchanged.
  float support(vec2 scale,float c,float s){
    vec2 r=scale*abs(vec2(c,s));
    return max(.8506508*r.x,.5257311*r.x+.8506508*r.y);
  }
`;
const stoneVertex=attributes+/* glsl */`
  varying vec3 localPoint,facet,normal0,tint;
  void main(){
    vec3 up=normalize(vec3(-bedSlope.x,1.,-bedSlope.y));
    vec3 forward=normalize(vec3(roll.x,dot(roll.xy,bedSlope.xy),roll.y));
    mat3 basis=mat3(cross(up,forward),up,forward);
    float seed=roll.w;
    float c=cos(roll.z),s=sin(roll.z);
    vec3 scale=shape(seed);
    vec3 n=position/scale,p=position*scale;
    p.x+=.19*p.y*p.z;
    localPoint=p;
    mat2 turn=mat2(c,s,-s,c);
    p.yz=turn*p.yz;n.yz=turn*n.yz;
    facet=basis*p;normal0=basis*n;
    float radius=support(scale.yz,c,s);
    float y=site.w*(radius-2.34*(1.-bedSlope.w))+bedSlope.z*bedSlope.w;
    vec3 world=site.xyz+facet*site.w;
    world.y+=y/up.y;
    tint=mix(vec3(.069,.052,.041),vec3(.46,.395,.323),seed*(.56+.44*seed));
    tint*=mix(.54,1.,smoothstep(.31,1.,bedSlope.w));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
  }
`;
const stoneFragment=/* glsl */`
  varying vec3 localPoint,facet,normal0,tint;
  uniform vec3 sunDir;
  uniform float light;
  void main(){
    vec3 n=normalize(normal0+.73*normalize(cross(dFdx(facet),dFdy(facet))));
    vec3 L=-refract(-sunDir,vec3(0.,1.,0.),.7502);
    float mica=smoothstep(.74,.98,sin(dot(localPoint,vec3(4.1,6.2,3.8))));
    vec3 color=(tint+.055*mica)*(.34+.16*n.y+light*max(0.,dot(n,L)));
    gl_FragColor=vec4(color,1.);
  }
`;
const contactVertex=attributes+/* glsl */`
  varying vec2 point;
  varying float shade;
  void main(){
    float lift=bedSlope.z;
    float c=cos(roll.z);
    float reach=site.w*(1.66+.35*c*c)+.34*lift;
    vec2 offset=vec2(position.x,-position.y)*reach
      -.78*sunDir.xz*(.42*site.w+lift);
    vec3 v=site.xyz+vec3(offset.x,.00053+dot(offset,bedSlope.xy),offset.y);
    point=position.xy;
    float radius=support(shape(roll.w).yz,c,sin(roll.z));
    float exposed=1.-1.17*(1.-bedSlope.w)/radius;
    shade=smoothstep(.03,.86,exposed)*(.57+.21*light)/(1.+57.*lift);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
  }
`;
const contactFragment=/* glsl */`
  varying vec2 point;
  varying float shade;
  void main(){
    float contact=1.-smoothstep(.025,.998,dot(point,point));
    gl_FragColor=vec4(.01,.011,.008,shade*contact);
  }
`;

export function createRolling(ctx){
  const {sim,landscape,camera,low,params}=ctx;
  const tracks=sim.observeBed(),settling=sim.grains[2].settling;
  const floor=bedSampler(landscape.bedGeo);
  const group=new T.Group();
  group.name='Moving bedload';
  landscape.group.add(group);
  const limit=low?88:160,capacity=limit+(low?230:540);
  const data=new Float32Array(12*capacity),distance=new Float32Array(limit);
  const buffer=new T.InstancedInterleavedBuffer(data,12).setUsage(T.DynamicDrawUsage);
  const light={value:1};
  function batch(ground){
    const geo=new T.InstancedBufferGeometry().copy(ground?new T.PlaneGeometry(2,2):new T.IcosahedronGeometry(1));
    for(const [i,name] of ['site','roll','bedSlope'].entries()){
      geo.setAttribute(name,new T.InterleavedBufferAttribute(buffer,4,4*i));
    }
    const mat=new T.ShaderMaterial({
      name:ground?'Bedload contact':'Rolling gravel',
      uniforms:{sunDir:{value:ctx.sunDir},light},
      vertexShader:ground?contactVertex:stoneVertex,
      fragmentShader:ground?contactFragment:stoneFragment,
      transparent:ground,depthWrite:!ground
    });
    const mesh=new T.Mesh(geo,mat);
    mesh.frustumCulled=false;group.add(mesh);
    return geo;
  }
  const stones=batch(false),shadows=batch(true);
  const ray=new T.Vector3(),frustum=new T.Frustum(),matrix=new T.Matrix4();
  const bounds=new T.Sphere(new T.Vector3(),.076),sample={};
  const far2=low?7.95:12.25;
  const eye=camera.position;
  // Close to the lake bed, leave partly buried chips in the gaps
  // between carriers. A tile's deterministic clusters emerge as the
  // measured surface gravel fraction increases. Both batches share
  // the same two draws and the depth of the visible mesh.
  const tile=new T.Sphere(new T.Vector3(),.34),bed={};
  const reach=low?1.48:2.08,extent=Math.ceil(4*reach+1);
  const tiles=[];
  for(let z=-extent;z<=extent;z++)for(let x=-extent;x<=extent;x++)
    if(x*x+z*z<=(4*reach+1.68)**2)tiles.push({x,z,d2:x*x+z*z});
  tiles.sort((a,b)=>a.d2-b.d2);
  function resting(){
    if(eye.z<164)return 0;
    let count=0;
    const a=Math.floor(eye.x*4),b=Math.floor(eye.z*4);
    for(const t of tiles){
      const i=a+t.x,j=b+t.z;
      const X=(i+.5)*.25,Z=(j+.5)*.25;
      if((eye.x-X)**2+(eye.z-Z)**2>(reach+.22)**2)continue;
      const Y=floor(X,Z);
      tile.center.set(X,Y,Z);
      if(!frustum.intersectsSphere(tile)||eye.distanceToSquared(tile.center)>(reach+.34)**2)continue;
      if(surfaceLevel(sim,Z,X)-Y<.09)continue;
      const load=sim.sample(X,Z,bed).gravel;
      const key=Math.imul(i,12698827)^Math.imul(j,65349569);
      if(load<.025)continue;
      // Streamwise streaks interrupted by small pockets of fine cover.
      const patch=load+.21*noise(3.9*X-5.7*Z,X+Z)+.093*noise(8*X,8*Z);
      if(patch<.032)continue;
      const dx=(floor(X+.028,Z)-Y)/.028,dz=(floor(X,Z+.028)-Y)/.028;
      if(dx*dx+dz*dz>1.14)continue;
      for(let v=0;v<9;v++){
        const id=(key+v*19603)|0;
        const threshold=.032+.405*hash(id+1);
        const exposed=smooth(.025,.125,load)*smooth(threshold,threshold+.087,patch);
        if(!exposed)continue;
        const cluster=key+((v/3)|0)*13829;
        const x=X+.205*(hash(cluster+16)-.5)+.091*(hash(id+2)-.5);
        const z=Z+.205*(hash(cluster+17)-.5)+.091*(hash(id+3)-.5),y=floor(x,z);
        const d2=(eye.x-x)**2+(eye.z-z)**2+(eye.y-y)**2;
        if(d2>reach*reach)continue;
        bounds.center.set(x,y,z);
        if(!frustum.intersectsSphere(bounds))continue;
        const show=exposed*(.51+.31*hash(id+4))*(1-smooth(.49*reach*reach,reach*reach,d2));
        if(show<.23)continue;
        const k=12*count++,yaw=6.28*hash(id+5);
        data[k]=x;data[k+1]=y;data[k+2]=z;data[k+3]=.0048+.0079*hash(id+6);
        data[k+4]=Math.sin(yaw);data[k+5]=Math.cos(yaw);data[k+6]=.58*(hash(id+7)-.5);
        data[k+7]=hash(id+8);
        data[k+8]=dx;data[k+9]=dz;data[k+10]=0;data[k+11]=show;
        if(count===capacity-limit)return count;
      }
    }
    return count;
  }
  // Leave the resting prefix in the instance buffer between bed and
  // camera revisions. The moving tail is evaluated in game seconds.
  const lastMatrix=new T.Matrix4();
  let lastBed=-1,lastMesh=-1,embedded=0;
  group.visible=false;
  function update(){
    group.visible=false;
    group.userData.rolling=0;
    if(params.view!=='natural'||(!ctx.submerged&&!ctx.waterline)){
      tracks.focus();
      return;
    }
    camera.getWorldDirection(ray);
    tracks.focus(eye.x+ray.x,eye.z+ray.z);
    light.value=1-.72*(params.storm||0)-.19*(params.warm||0);
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const version=landscape.bedGeo?.attributes.grain?.version;
    if(sim.surging||lastBed!==sim.bedRevision||version!==lastMesh||!lastMatrix.equals(matrix)){
      embedded=resting();
      lastBed=sim.surging?-1:sim.bedRevision;
      lastMesh=version;lastMatrix.copy(matrix);
    }
    let count=0,cut=Infinity;
    for(const f of tracks.history){
      const elapsed=tracks.time-f.at;
      if(elapsed<=0||elapsed>3.125)continue;
      for(let i=0;i<8*f.count;i+=8){
        if(!rollSample(f.data,i,elapsed,sample,settling))continue;
        const {x,z,lift,radius,show,tx,tz,spin,seed}=sample;
        let d2=(x-eye.x)**2+(z-eye.z)**2;
        if(d2>far2)continue;
        const y=floor(x,z);
        d2+=(y-eye.y)**2;
        if(d2>far2||d2<.032||surfaceLevel(sim,z,x)-y<.066)continue;
        bounds.center.set(x,y+.016,z);
        if(!frustum.intersectsSphere(bounds))continue;
        // Reconstruct the plane under this particle on the visible mesh,
        // including any displacement since the transfer was measured.
        const dx=(floor(x+.018,z)-y)/.018,dz=(floor(x,z+.018)-y)/.018;
        if(dx*dx+dz*dz>1.32)continue;
        let slot=count;
        if(count===limit){
          slot=0;
          for(let j=1;j<count;j++)if(distance[j]>distance[slot])slot=j;
          cut=Math.min(cut,Math.max(d2,distance[slot]));
          if(d2>=distance[slot])continue;
        }else count++;
        distance[slot]=d2;
        const k=(embedded+slot)*12;
        data[k]=x;data[k+1]=y;data[k+2]=z;data[k+3]=radius;
        data[k+4]=tx;data[k+5]=tz;data[k+6]=spin;data[k+7]=seed;
        data[k+8]=dx;data[k+9]=dz;data[k+10]=lift;
        data[k+11]=show*smooth(.032,.08,d2)*(1-smooth(.45*far2,far2,d2));
      }
    }
    // Fade those just inside a saturated draw budget, so a fast pan
    // or a burst of transport cannot switch distant grains on and off.
    if(cut<far2)for(let i=0;i<count;i++)
      data[(embedded+i)*12+11]*=1-smooth(.78*cut,cut,distance[i]);
    group.userData.rolling=count;
    count+=embedded;
    stones.instanceCount=shadows.instanceCount=count;
    if(!count)return;
    group.visible=true;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0,count*12);
    buffer.needsUpdate=true;
  }
  return update;
}
