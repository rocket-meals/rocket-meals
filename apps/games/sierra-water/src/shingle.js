import * as T from 'three'
import {clamp,level,noise,rand,rocks,smooth} from './world.js'
import {terrainSampler} from './landscape.js'
import {softenSun} from './sun.js'

const {sin,cos,sqrt,abs,min,max,floor}=Math
const left=-16,top=32,span=28,reach=56,strip=20,stride=12
// Approximate linear diffuse reflectances of wet granodiorite, basalt,
// quartzite, hornblende, ochre and iron-stained fragments.
const quartz=[
  [.34,.237,.149],[.089,.098,.113],[.61,.45,.255],[.137,.126,.079],
  [.402,.212,.077],[.375,.122,.038],[.052,.069,.092],[.397,.347,.303]
]

// Project one set of soft rock horizons onto the exact triangles which
// carry the mobile bed. The fourth channel holds height in 30 cm units.
function contactField(low){
  const k=low?14:24,n=span*k,m=reach*k,bytes=new Uint8Array(n*m*4)
  // Upload just the local section of the survey. The subarray shares the
  // CPU storage, so a return visit never needs a second rasterization.
  const size=n*strip*k*4,origin={value:top}
  const tex=new T.DataTexture(bytes.subarray(0,size),n,strip*k)
  let dirty=false
  function select(z){
    // Leave 3.71 m of overlap at full detail. A little hysteresis on
    // the way back prevents repeated uploads at a two-metre boundary.
    if(!dirty&&abs(z-origin.value-strip*.5)<3.25)return
    const row=clamp(2*floor((z-top-strip*.5)*.5)+1,0,reach-strip)
    if(!dirty&&top+row===origin.value)return
    const begin=4*row*k*n
    origin.value=top+row
    tex.image.data=bytes.subarray(begin,begin+size)
    tex.needsUpdate=true
    dirty=false
  }
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.generateMipmaps=true
  function stamp(x,z,a,b,c,s,h,g){
    dirty=true
    const X=(x-left)*k-.5,Z=(z-top)*k-.5
    const ax=k*(1.46*a+.025),bz=k*(1.44*b+.025)
    const l=max(0,Math.ceil(X-ax)),r=min(n-1,floor(X+ax))
    const end=min(m-1,floor(Z+ax))
    for(let j=max(0,Math.ceil(Z-ax));j<=end;j++){
      const y=j-Z
      for(let i=l;i<=r;i++){
        const dx=i-X, u=(c*dx+s*y)/ax,v=(c*y-s*dx)/bz,d=u*u+v*v
        if(d>=1)continue
        const p=4*(i+j*n),contact=1-smooth(.145,1,d)
        bytes[p+g]=max(bytes[p+g],Math.round(255*contact))
        if(d<.47)bytes[p+3]=max(bytes[p+3],Math.round(850*h*sqrt(1-d/.47)))
      }
    }
  }
  return {tex,stamp,select,origin}
}

// Sort a fixed lag at the first visit. Coarse armour aligns across the
// current and pitches towards upstream, fines gather behind larger stones.
// Every finished stone enters only those quarter-metre bins into which
// the centre of a later, smaller candidate could project.
function survey(sim,bed,low,map,horizon){
  const base=terrainSampler(bed)
  const samples=[],bins=[]
  const cell=(x,z)=>floor((x-left)*4)+112*floor((z-top)*4)
  const frame=rocks.filter(o=>o.z>=top-2&&o.z<=top+reach+2)
  const reachAt=Array.from({length:reach},(_,j)=>frame.filter(o=>abs(o.z-top-j-.5)<o.rz*1.36+1.16))
  const step=.5,cols=span/step
  const probe={}
  for(let z=top+.25;z<top+reach;z+=step)for(let x=left+.25;x<left+span;x+=step){
    sim.sample(x,z,probe)
    const {vx,vz,gravel}=probe
    const swift=smooth(.86,5.7,sqrt(vx*vx+vz*vz))
    const belt=noise(.82*x+.15*z,.67*z)
    const armor=clamp(.64*gravel+.37*swift+.28*belt,0,1)
    samples.push({y:level(z)-base(x,z),armor,swift,yaw:Math.atan2(-vx,vz||.001)})
  }
  const grains=low?2:3
  const grades=Array.from({length:grains},()=>Array.from({length:reach},()=>[]))
  const done=new Uint8Array(grains*reach)
  function place(g,x,z,a,b,h,angle,dip,tint,gain,seed){
    const c=cos(angle),s=sin(angle)
    const nearby=bins[cell(x,z)]
    if(nearby)for(const o of nearby){
      const dx=o.x-x,dz=o.z-z,d=dx*dx+dz*dz
      if(d>(a+o.a)*(a+o.a))continue
      // Distances to each ellipse's boundary along their centre line.
      const u=1/sqrt(((c*dx+s*dz)/a)**2+((c*dz-s*dx)/b)**2)
      const v=1/sqrt(((o.c*dx+o.s*dz)/o.a)**2+((o.c*dz-o.s*dx)/o.b)**2)
      if(u+v>(g===2?1.28:1.115))return
    }
    const o={x,z,a,b,c,s,y:0,h:0,left:0,row:0,right:0,u:0,t:0,data:null}
    const floorY=base(x,z,o)
    h=min(.229,(level(z)-floorY-.23)*.51,h)
    if(h<.014)return
    // A freshly settled piece leans relative to the bed, which is
    // already falling down the rapid. Follow the local transverse
    // section of the clast, averaging over the two ends of its short axis.
    const drop=base(x-s*b,z+c*b)-base(x+s*b,z-c*b)
    dip=clamp(dip+.5*drop/h,-.33,.33)
    o.h=h
    o.y=floorY
    o.data=[x,floorY,z,h,a*c,a*s,b,dip,tint[0]*gain,tint[1]*gain,tint[2]*gain,seed]
    const range=a+[.383,.163,.076][g]
    const edge=floor((x+range-left)*4),stop=floor((z+range-top)*4)
    for(let j=floor((z-range-top)*4);j<=stop;j++)for(let i=floor((x-range-left)*4);i<=edge;i++){
      const slot=bins[j*112+i]??=[]
      slot.push(o)
    }
    grades[g][floor(z-top)].push(o)
    map.stamp(x,z,a,b,c,s,h,g)
  }

  // Interlocked fragments below the perched boulder on the west side of
  // the confluence. The lee pocket retains some smaller fragments too.
  for(const [x,z,a,b,h,yaw,tint] of [
    [-7.422,66.902,.253,.163,.213,1.31,2],[-7.752,67.357,.242,.184,.186,.093,1],
    [-8.158,67.339,.179,.149,.14,-.54,4],[-7.527,66.444,.212,.161,.193,.57,3],
    [-7.284,67.264,.178,.109,.116,.16,0],[-7.956,66.269,.184,.117,.132,.05,7],
    [-8.448,66.941,.224,.154,.17,-1.49,5]
  ])place(0,x,z,a,b,h,yaw,.139,quartz[tint],.897,.41+.31*cos(14*x))

  // Every radius is below 39 cm. A one-metre row can touch only its
  // two neighbours. Fill the coarser rows first and give alternate rows
  // precedence within a grade. This is independent of the approach path.
  function populate(g,j){
    const key=g*reach+j
    if(j<1||j>reach-2||done[key])return
    if(j&1){populate(g,j-1);populate(g,j+1)}
    if(g)for(let d=-1;d<=1;d++)populate(g-1,j+d)
    done[key]=1
    const random=rand(580113+8191*j+193*g),trials=[276,812,1122][g]
    const clasts=reachAt[j]
    for(let i=0;i<trials;i++){
      // Fixed draws per attempt keep the same source when changing tier.
      const x=left+1+(span-2)*random(),z=top+j+random()
      const chance=random(),size=random(),flat=random(),turn=random()
      const {armor,yaw,swift,y}=samples[floor((z-top)*2)*cols+floor((x-left)*2)]
      if(y<.32||chance>(g===0?.088+.84*armor*armor:.93-.27*armor))continue
      const a=([.139,.064,.03][g]+[.208,.083,.039][g]*size**1.47)*(.89+.21*armor)
      if(y<.25+.51*a)continue
      const b=a*(.446+.489*flat),angle=yaw+(turn-.5)*(3.68-1.36*swift)
      let collision=false
      for(const o of clasts){
        if(((o.x-x)/(o.rx+.48*a))**2+((o.z-z)/(o.rz+.48*b))**2<.93){
          collision=true;break
        }
      }
      if(collision)continue
      const pigment=rand(74+104729*key+i)
      const h=a*(.39+.43*pigment())*[.685,.806,.91][g]
      const dip=.17*swift+.32*(pigment()-.5)
      const tint=quartz[floor(8*pigment())]
      const gain=(.59+.78*pigment())*(.83+.23*armor)
      place(g,x,z,a,b,h,angle,dip,tint,gain,pigment())
    }
  }
  let previous=-Infinity
  function prime(z){
    const mid=2*floor((z-top)*.5)+1
    if(mid===previous)return
    previous=mid
    for(let g=0;g<grains;g++){
      const pad=Math.ceil(horizon[g]+1.6)
      for(let j=mid-pad;j<mid+pad;j++)populate(g,j)
    }
  }
  return {grades,prime}
}

// Following the actual bed's two triangles also handles a receding bar.
// A lifted bed can bury a piece of gravel. On scour the rigid stone settles.
function lift(o,grain){
  const dy=o.t*grain.getW(o.left)+(1-o.t)*grain.getW(o.right)+
    o.u*(grain.getW(o.row+1)-grain.getW(o.row))
  return min(dy,.27*dy+.08*o.h)
}

function shell(n,rings){
  const geo=new T.InstancedBufferGeometry()
  const p=[],normals=[],indices=[]
  for(let j=0;j<rings;j++){
    const y=(rings===4?[-.36,.224,.656,.911]:rings===3?[-.32,.41,.802]:[-.32,.627])[j]
    const r=sqrt(1-y*y)
    for(let i=0;i<n;i++){
      const t=(i+.5*j)*2*Math.PI/n,c=cos(t),s=sin(t)
      const k=i+j*n,b=(i+1)%n+j*n
      p.push(r*c,y,r*s)
      normals.push(r*c,y,r*s)
      if(j)indices.push(k-n,k,b-n,b-n,k,b)
    }
  }
  const top=n*rings
  p.push(0,1,0,0,-1.04,0)
  normals.push(0,1,0,0,-1,0)
  for(let i=0;i<n;i++){
    const b=(i+1)%n
    indices.push(top-n+i,top,top-n+b,top+1,i,b)
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geo.setIndex(indices)
  return geo
}

const shared=/*glsl*/`
  uniform vec3 shingleEye;
  uniform vec3 horizon;
  uniform float cover;
  varying vec4 clast;
  varying vec3 site,stoneN;
  varying vec2 above;
`
const contact=/*glsl*/`
  uniform sampler2D horizons;
  uniform vec3 sunDir;
  uniform float surveyZ;
  vec2 atlas(vec2 q){return (q-vec2(${left}.,surveyZ))/vec2(${span}.,${strip}.);}
  float downSun(vec2 q,float h,float reach){
    vec3 L=-refract(-sunDir,vec3(0.,1.,0.),.7502);
    vec2 stepUV=atlas(q+L.xz*.103);
    float nearHill=.3*texture2D(horizons,stepUV).a-.103*L.y;
    float farHill=.3*texture2D(horizons,atlas(q+L.xz*.19)).a-.19*L.y;
    return reach*smoothstep(-.03,.046,max(nearHill,farHill)-h);
  }
`
const shape=/*glsl*/`
  float dist=length(origin.xz-shingleEye.xz);
  float appear=(1.-smoothstep(extent*.59,extent,dist))*cover;
  vec2 axis=ellipse.xy;
  float a=length(axis),b=ellipse.z,h=origin.w;
  vec2 C=axis/a,S=vec2(-C.y,C.x);
  float seed=tone.w;
  vec3 p=position;
  vec2 u=p.xz;
  // Blockier shoulders where a joint has survived rounding. Independently
  // vary frost chips, crown displacement, tilt and the oblique fracture.
  float square=4.*u.x*u.x*u.y*u.y;
  float block=smoothstep(.15,.77,seed);
  float wear=.132*u.x*(u.x*u.x-3.*u.y*u.y)*cos(seed*21.);
  float chip=.304*block*smoothstep(.49,.98,u.x-.61*u.y);
  float radius=1.+block*(.228*square+.36*p.y*p.y)+wear-chip;
  vec2 lean=vec2(.186*(seed-.5),.135*cos(seed*38.));
  vec2 plane=u*radius+lean*p.y;
  float bevel=smoothstep(.58,.93,seed)*smoothstep(.49,.95,p.y);
  float crown=p.y+u.y*ellipse.w+.22*(seed-.5)*u.x-chip-.14*bevel;
  float offset=h*(crown-1.66*(1.-appear));
  vec2 move=(C*a*plane.x+S*b*plane.y)*sqrt(max(0.,appear));
  vec3 at=vec3(origin.x,origin.y+settled,origin.z)+vec3(move.x,offset,move.y);
  vec2 N=normal.xz*(1.-block*.36*u.yx*u.yx);
  N-=normal.y*vec2(.22*(seed-.5),ellipse.w);
  vec2 slope=C*(N.x/a)+S*(N.y/b);
  vec3 objectNormal=normalize(vec3(slope.x,(normal.y-dot(N,lean))/h,slope.y));
  clast=tone;
  stoneN=objectNormal;
  float burial=max(0.,(.73*settled-.08*h)/.27);
  above=vec2(offset-burial,crown-burial/h);
  site=vec3(at.x,at.y-settled,at.z);
`
const finish=/*glsl*/`
  vec3 N=normalize(stoneN);
  vec3 facet=normalize(cross(dFdx(site),dFdy(site)));
  float seed=clast.w;
  vec3 p=site*1.65+vec3(1.93,1.17,2.18)*seed;
  vec3 w=N*N;
  w*=w;
  w/=dot(w,vec3(1.));
  vec3 grain=texture2D(granite,p.zy).rgb*w.x+
    texture2D(granite,p.xz).rgb*w.y+texture2D(granite,p.xy).rgb*w.z;
  vec2 cut=vec2(p.x+.52*p.z,p.y-.71*p.z);
  vec4 weathered=texture2D(weather,cut*.64);
  vec3 jointed=texture2D(joint,cut*.42).rgb;
  float band=fract(dot(p,vec3(.34+seed,.6,.39-seed))+.09*weathered.a+.13*grain.r);
  float seam=1.-smoothstep(.006,.027,abs(band-.5));
  float mica=smoothstep(.32,.55,grain.g+.26*jointed.g);
  float biofilm=smoothstep(.53,.92,weathered.g+.14*grain.g+.28*(.5-seed));
  float high=smoothstep(-.083,.86,above.y);
  float sun=1.-.52*downSun(site.xz,above.x,cover);
  vec3 body=clast.rgb*(.27+1.62*grain+.82*jointed)*(.62+.72*weathered.r+.22*mica);
  body=mix(body,body*vec3(.61,.74,.48),biofilm);
  body+=vec3(.27,.23,.17)*seam*smoothstep(.61,.79,seed)*(.53+mica);
  float oxide=smoothstep(.51,.69,weathered.a+.24*grain.g)*smoothstep(.3,.67,seed);
  body*=mix(vec3(1.16,1.01,1.06),vec3(1.69,.91,.48),oxide);
  body*=.22+.96*high;
  diffuseColor.rgb=body*sun;
  vec2 r=texture2D(jointN,cut*1.04).rg-.5;
  vec3 micro=vec3(r,.17*r.x-.71*r.y);
  vec3 up=normalize(mix(N,facet,.168)+micro*(.38+.22*seed));
  // Sampling the mineral in its original frame keeps the texture fixed.
  // The viewing direction follows the stone as it settles during scour.
  vec3 V=inverseTransformDirection(vViewPosition,viewMatrix);
  float edge=pow(clamp(1.-dot(up,V),0.,1.),3.);
  float rim=smoothstep(.12,.88,reflect(-V,up).y);
  totalEmissiveRadiance+=vec3(.18,.207,.212)*rim*edge*direct*high*(1.-.67*biofilm);
`

function mineral(ctx,uniforms){
  const material=new T.MeshPhongMaterial({shininess:57})
  material.name='Granite, hornblende and oxidised gravel'
  material.onBeforeCompile=shader=>{
    const maps=ctx.landscape.maps
    Object.assign(shader.uniforms,uniforms,maps)
    softenSun(shader,maps.sunlightDepth,ctx.low)
    shader.vertexShader=shared+`
      attribute vec4 origin,ellipse,tone;
      attribute float settled,extent;
    `+shader.vertexShader.replace('#include <beginnormal_vertex>',shape)
      .replace('#include <begin_vertex>','vec3 transformed=at;')
    // Use the refracted direction in the direct lighting calculation.
    // Keep the scene shadow lookup on the original solar map.
    const lights=T.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',`$&
      directLight.direction=mat3(viewMatrix)*(-refract(-sunDir,vec3(0.,1.,0.),.7502));`)
    shader.fragmentShader=shared+contact+`
      uniform sampler2D granite,joint,jointN,weather;
      uniform float direct;
    `+shader.fragmentShader.replace('#include <map_fragment>',finish)
      .replace('#include <lights_fragment_begin>',lights)
      .replace('#include <normal_fragment_maps>','normal=normalize(mat3(viewMatrix)*up);')
      .replace('#include <lights_phong_fragment>',`
        #include <lights_phong_fragment>
        material.specularColor=vec3((.014+.021*mica)*sun*high);
      `)
  }
  return material
}

// One receiver shares the bed's exact vertex buffers. The terrain shader
// is already at the WebGL2 minimum sampler limit, so a local multiply
// pass darkens the floor under the cobbles without changing that material.
function receiver(bed,uniforms){
  const geo=new T.BufferGeometry(),{position,grain}=bed.attributes
  geo.setAttribute('position',position)
  geo.setAttribute('grain',grain)
  let cols=1
  while(position.getZ(cols)===position.getZ(0))cols++
  const indices=[],rows=[]
  for(let k=0;k<position.count-cols;k+=cols){
    if(position.getZ(k+cols)<top||position.getZ(k)>top+reach)continue
    rows.push({z:position.getZ(k),start:indices.length})
    for(let i=k;i<k+cols-1;i++){
      if(max(position.getX(i+1),position.getX(i+cols+1))<=left||
         min(position.getX(i),position.getX(i+cols))>=left+span)continue
      indices.push(i,i+cols,i+1,i+1,i+cols,i+cols+1)
    }
  }
  geo.setIndex(indices)
  const mat=new T.ShaderMaterial({
    uniforms,transparent:true,premultipliedAlpha:true,blending:T.MultiplyBlending,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-.01,polygonOffsetUnits:-1,
    vertexShader:`
      attribute vec4 grain;
      varying vec3 survey;
      void main(){
        vec3 p=position;
        p.y+=grain.w;
        survey=vec3(p.x,p.z,grain.w);
        gl_Position=projectionMatrix*(modelViewMatrix*vec4(p,1.));
      }
    `,
    fragmentShader:contact+`
      uniform vec3 horizon,shingleEye;
      uniform float direct,cover;
      varying vec3 survey;
      void main(){
        float d=distance(survey.xy,shingleEye.xz);
        vec3 fade=(1.-smoothstep(.59*horizon,horizon,vec3(d)))*cover;
        vec3 burial=1.-smoothstep(vec3(.03,.02,.01),vec3(.24,.123,.065),vec3(survey.z));
        vec3 mark=texture2D(horizons,atlas(survey.xy)).rgb*fade*burial;
        float ao=max(mark.r,max(mark.g,mark.b));
        float shelter=downSun(survey.xy,max(0.,survey.z*.73),fade.x)*direct;
        gl_FragColor=vec4(vec3(exp2(-3.34*ao-1.48*shelter)),1.);
      }
    `
  })
  const mesh=new T.Mesh(geo,mat)
  mesh.name='Narrows shingle contacts'
  mesh.frustumCulled=false
  function select(eye){
    const r=uniforms.horizon.value.x+1.27
    let start=0,end=indices.length
    for(const row of rows){
      if(row.z<eye.z-r)start=row.start
      if(row.z>eye.z+r){end=row.start;break}
    }
    geo.setDrawRange(start,end-start)
  }
  return {mesh,select}
}

// One shared shell per grain size. Fill the camera's working set only on
// a turn or a step, then update only a single scalar per moving stone.
function field(rows,grade,low,material,grain,radius){
  const n=(low?[7,5]:[11,7,6])[grade],rings=(low?[3,2]:[4,3,2])[grade]
  const geo=shell(n,rings)
  const limit=(low?[512,632]:[1024,1480,1280])[grade]
  const buffer=new T.InstancedInterleavedBuffer(new Float32Array(limit*stride),stride)
  buffer.setUsage(T.DynamicDrawUsage)
  const shift=new T.InstancedBufferAttribute(new Float32Array(limit),1).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('origin',new T.InterleavedBufferAttribute(buffer,4,0))
  geo.setAttribute('ellipse',new T.InterleavedBufferAttribute(buffer,4,4))
  geo.setAttribute('tone',new T.InterleavedBufferAttribute(buffer,4,8))
  geo.setAttribute('settled',shift)
  geo.setAttribute('extent',new T.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(radius),1))
  const mesh=new T.Mesh(geo,material)
  mesh.frustumCulled=false
  mesh.receiveShadow=true
  mesh.name='Narrows shingle '+grade
  const active=[]
  function select(eye,forward,threshold){
    active.length=0
    const z=eye.z-top,r=radius+.46
    for(let j=max(0,floor(z-r));j<=min(reach-1,floor(z+r));j++){
      for(const o of rows[j]){
        const dx=o.x-eye.x,dz=o.z-eye.z,d2=dx*dx+dz*dz
        if(d2>r*r||forward.x*dx+forward.z*dz+1.12<threshold*sqrt(d2))continue
        if(active.length===limit)continue
        buffer.array.set(o.data,active.length*stride)
        active.push(o)
      }
    }
    geo.instanceCount=active.length
    mesh.visible=active.length>0
    if(mesh.visible){
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,active.length*stride)
      buffer.needsUpdate=true
    }
  }
  function move(force){
    let changed=force
    for(let i=0;i<active.length;i++){
      const dy=lift(active[i],grain)
      if(shift.array[i]===dy||(!force&&dy!==0&&abs(shift.array[i]-dy)<.0002))continue
      shift.array[i]=dy
      changed=true
    }
    if(changed&&active.length){
      shift.clearUpdateRanges()
      shift.addUpdateRange(0,active.length)
      shift.needsUpdate=true
    }
  }
  return {mesh,select,move}
}

function scatter(ctx,direct){
  const {low,camera,sim}=ctx,{bedGeo:bed}=ctx.landscape
  const grain=bed.attributes.grain,eye=camera.position
  const group=new T.Group()
  group.name='Submerged Narrows gravel'
  const horizon=low?[4.92,3.19,1]:[6.29,4.34,2.88]
  const map=contactField(low),{grades,prime}=survey(sim,bed,low,map,horizon)
  const uniforms={direct,cover:{value:1},shingleEye:{value:eye},
    sunDir:{value:ctx.sunDir},horizons:{value:map.tex},surveyZ:map.origin,horizon:{value:new T.Vector3(...horizon)}}
  const material=mineral(ctx,uniforms)
  const fields=grades.map((rows,i)=>field(rows,i,low,material,grain,horizon[i]))
  const imprint=receiver(bed,uniforms)
  group.add(imprint.mesh,...fields.map(f=>f.mesh))
  const last=new T.Vector3(Infinity,0,0),direction=new T.Vector3(),forward=new T.Vector3()
  let version=-1,lens=0
  function update(gap){
    uniforms.cover.value=1-smooth(.44,1.28,gap)
    forward.set(0,0,-1).applyQuaternion(camera.quaternion)
    const angle=Math.atan(camera.aspect*Math.tan(camera.fov*Math.PI/360))
    const changed=last.distanceToSquared(eye)>.35**2||direction.distanceToSquared(forward)>.09**2||
      abs(angle-lens)>.034
    if(changed){
      last.copy(eye)
      direction.copy(forward)
      lens=angle
      prime(eye.z)
      imprint.select(eye)
      const threshold=cos(min(Math.PI,angle+.28+1.71*abs(forward.y)))
      for(const f of fields)f.select(eye,forward,threshold)
    }
    map.select(eye.z)
    if(changed||version!==grain.version)for(const f of fields)f.move(changed)
    version=grain.version
  }
  function crest(x,z,r){
    if(x<left||x>left+span||z<top||z>top+reach)return -Infinity
    prime(z)
    let y=-Infinity
    const limit=r+.91,a=max(0,floor(z-top-limit)),b=min(reach-1,floor(z-top+limit))
    for(const grade of grades)for(let j=a;j<=b;j++)for(const o of grade[j]){
      const dx=x-o.x,dz=z-o.z
      if(abs(dx)>limit)continue
      const d=sqrt(dx*dx+dz*dz)-1.19*o.a-r
      y=max(y,o.y+lift(o,grain)+1.072*o.h-.56*max(0,d))
    }
    return y
  }
  return {group,update,crest}
}

// Keep the ordinary surface, lake and kayak views free of this local
// geometry, its contact texture, shader compilation and draw calls.
export function createShingle(ctx,group,direct){
  let bed
  function build(){
    if(bed)return bed
    bed=scatter(ctx,direct)
    group.add(bed.group)
    return bed
  }
  function update(){
    const p=ctx.camera.position
    const active=ctx.nav?.chute&&!ctx.game?.active&&!ctx.study?.active&&p.z>top&&p.z<top+reach
    const gap=active?p.y-level(p.z)-(ctx.sim.stage?.(p.z)??0):Infinity
    if(gap>=1.28){
      if(bed)bed.group.visible=false
      return
    }
    build().group.visible=true
    bed.update(gap)
  }
  return {update,crest:(x,z,r)=>build().crest(x,z,r)}
}
