import {createPlantFlow} from './plant-flow.js'
import {createShingle} from './shingle.js'
import * as T from 'three'
import {ground, level, rand, rocks, smooth} from './world.js'

const {sin, cos, PI} = Math
const turn = 2*PI

// The lake shelf is coarsely tessellated. Reconstruct the triangle that
// actually appears under the roots, including its moving layer of gravel.
export function bedSampler(bed) {
  if (!bed?.attributes?.grain) return (x,z)=>ground(x,z)
  const p=bed.attributes.position, g=bed.attributes.grain
  let cols=1
  while (cols<p.count && p.getZ(cols)===p.getZ(0)) cols++
  const end=p.count/cols-1
  function height(i) { return p.getY(i)+g.getW(i) }
  return (x,z)=>{
    let lo=0,hi=end
    while (hi-lo>1) {
      const k=(hi+lo)>>1
      if (z<p.getZ(k*cols)) hi=k
      else lo=k
    }
    const a=lo*cols
    const v=(z-p.getZ(a))/(p.getZ(a+cols)-p.getZ(a))
    lo=a;hi=a+cols-1
    while (hi-lo>1) {
      const k=(hi+lo)>>1
      if (x<p.getX(k)*(1-v)+p.getX(k+cols)*v) hi=k
      else lo=k
    }
    const diagonal=p.getX(lo+cols)*v+p.getX(hi)*(1-v)
    const y=height(lo+cols)*v+height(hi)*(1-v)
    const i=x<diagonal?lo:lo+cols
    return y+(x-diagonal)*(height(i+1)-height(i))/(p.getX(i+1)-p.getX(i))
  }
}

// Fish coordinates are in body lengths, nose pointing along +x.
// Loft the oval sections through the gill plate to the caudal peduncle.
function trout(low) {
  const p=[], feature=[], indices=[]
  function point(u,y,z,part) {
    feature.push(part)
    p.push(.45-u,y,z)
    return feature.length-1
  }
  const sections=[
    [0,-.009,.009,.008],[.027,-.004,.024,.027],[.079,0,.045,.042],
    [.145,.005,.064,.055],[.21,.006,.075,.060],[.335,.005,.083,.062],
    [.454,.006,.082,.056],[.562,.005,.074,.048],[.68,.005,.055,.033],
    [.774,.003,.034,.017],[.841,.002,.027,.010],[.88,.001,.024,.005]
  ]
  const n=low?8:12
  for (const [u,y,h,w] of sections) {
    const start=feature.length
    for (let i=0;i<n;i++) {
      const a=turn*i/n
      point(u,y+h*cos(a),w*sin(a)*(1+.09*cos(a)),0)
      if (!start) continue
      const j=start+i,k=start+(i+1)%n
      indices.push(j-n,j,k-n,k-n,j,k)
    }
  }
  for (let j=1;j<n-1;j++) indices.push(0,j,j+1)
  function fan(part,...points) {
    const start=feature.length
    for (const [u,y,z=0] of points) {
      const i=point(u,y,z,part)
      if (i>start+1) indices.push(start,i-1,i)
    }
  }
  // The tail is slightly forked. The two lobes flex independently
  // through the propagating body wave in the vertex shader.
  fan(1,[.82,.002],[.84,.029],[.986,.091],[1,.076],[.976,.025],
    [.966,0],[.977,-.025],[.998,-.073],[.982,-.086],[.84,-.025])
  fan(2,[.412,.077],[.482,.147],[.514,.14],[.558,.084],[.589,.069],[.55,.065])
  fan(2,[.716,.046],[.742,.066],[.761,.066],[.781,.058],[.769,.029])
  fan(2,[.645,-.045],[.742,-.087],[.76,-.076],[.73,-.031])
  for (const side of [-1,1]) {
    fan(3,[.195,-.019,.047*side],[.24,-.043,.09*side],[.33,-.061,.132*side],
      [.328,-.044,.11*side],[.258,-.02,.056*side])
    fan(3,[.462,-.05,.02*side],[.563,-.108,.047*side],[.579,-.079,.049*side],[.535,-.05,.02*side])
    // Gold iris, dark pupil, and a little convex corneal highlight.
    for (const [part,r,w] of [[4,.016,.0435],[5,.0109,.0455],[6,.0038,.0468]]) {
      const cx=.084-(part===6?.003:0), cy=.015+(part===6?.005:0)
      const c=point(cx,cy,w*side,part)
      for (let j=0;j<10;j++) {
        const x=r*cos(turn*j/10), y=r*sin(turn*j/10)
        point(cx+x,cy+y,(w+.258*x-.28*y-.0007)*side,part)
        indices.push(c,c+1+j,c+1+(j+1)%10)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('part',new T.Float32BufferAttribute(feature,1))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

const fishVertex=/* glsl */`
  #include <fog_pars_vertex>
  uniform float clock;
  attribute float part;
  varying vec3 body, N, ray;
  varying vec3 morph;
  void main() {
    vec3 q=position;
    body=q;
    // The lateral line and countershading turn with the fish. Reflections
    // use the deformed normal in world space instead.
    morph=vec3(part,instanceColor.b,normal.y);
    float u=.45-q.x;
    float t=clock*instanceColor.g+instanceColor.r;
    float beat=t-6.12*u+.41*sin(.51*t);
    // Alternate propulsive strokes with glides. Most of the excursion
    // happens behind the dorsal fin, leaving the head fairly steady.
    float stroke=.079+.032*sin(.139*t+4.*morph.y);
    float amp=.006+stroke*u*u*u;
    q.z+=amp*sin(beat);
    // Rotate the skin normals with the local tangent of the spine.
    float bend=6.12*amp*cos(beat)-3.*stroke*u*u*sin(beat);
    vec3 n=normal;
    n.xz=mat2(1.,bend,-bend,1.)*n.xz;
    if (part==3.) q.y+=.011*sin(t*.57+1.9)*abs(q.z)*8.;
    vec4 world=modelMatrix*instanceMatrix*vec4(q,1.);
    N=normalize(mat3(modelMatrix*instanceMatrix)*n);
    ray=cameraPosition-world.xyz;
    vec4 mvPosition=viewMatrix*world;
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`
const fishFragment=/* glsl */`
  #include <fog_pars_fragment>
  uniform vec3 sunDir;
  uniform float direct;
  varying vec3 body, N, ray;
  varying vec3 morph;
  vec2 seed(vec2 p){
    vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
    h+=dot(h,h.yzx+33.33);
    return fract((h.xx+h.yz)*h.zy);
  }
  void main() {
    float u=.45-body.x, y=body.y, kind=morph.x;
    vec3 n=normalize(gl_FrontFacing?N:-N);
    vec3 view=normalize(ray);
    vec3 sun=vec3(.75*sunDir.x,sqrt(.4375+.5625*sunDir.y*sunDir.y),.75*sunDir.z);
    float top=.5+.5*n.y;
    float light=.28+.57*top+.32*max(0.,dot(n,sun));
    vec3 color;
    if(kind<.5){
      float lat=morph.z, broad=1.-abs(lat);
      float gill=.174+.02*cos(36.*y);
      float stripe=1.-smoothstep(.004,.029,abs(y-.008+.004*sin(8.*u)));
      float ochre=smoothstep(.16,.73,morph.y);
      vec3 silver=mix(vec3(.215,.296,.26),vec3(.128,.184,.138),ochre);
      vec3 back=mix(vec3(.017,.046,.042),vec3(.061,.075,.027),ochre);
      color=mix(vec3(.402,.443,.38),silver,smoothstep(-.84,-.12,lat));
      color=mix(color,back,smoothstep(-.06,.71,lat));
      vec3 blush=mix(vec3(.344,.078,.067),vec3(.26,.105,.062),ochre);
      color=mix(color,blush,stripe*broad*.72*smoothstep(.069,.201,u));
      color=mix(color,vec3(.272,.078,.057),.58*(1.-smoothstep(.0,.043,abs(u-gill+.028)))*broad);
      color*=.63+.37*smoothstep(.001,.006,abs(gill-u));
      color*=.29+.71*max(smoothstep(.001,.004,abs(y+.009+.037*u)),smoothstep(.041,.058,u));
      // Stagger the dark spots across the back. Filter at the projected
      // scale of a spot so small fish do not sparkle as they turn.
      vec2 cells=vec2(u-.33*y,y+.36*abs(body.z)+.31*u)*43.;
      vec2 footprint=fwidth(cells);
      float blur=min(.4,.31*max(footprint.x,footprint.y));
      vec2 s=seed(floor(cells)+morph.y*41.);
      float spot=length(fract(cells)-.237-.526*s)+.07*(s.x-.5);
      float ink=(1.-smoothstep(.12-blur,.228+blur,spot))*step(.39,s.y);
      color*=1.-mix(.9*ink,.062,smoothstep(.10,.4,blur))*smoothstep(-.38,.22,lat);
      float bar=.5+.5*sin((66.+11.*morph.y)*u+4.*morph.y);
      color*=1.-.29*bar*bar*broad*smoothstep(.18,.28,u)*(1.-smoothstep(.026,.06,abs(y)));
      // Sky reflected in the scales flashes on a banked flank, while
      // a smaller highlight follows the refracted solar direction.
      float glimmer=pow(max(0.,dot(n,normalize(view+vec3(.28,.94,.08)))),16.);
      float spec=pow(max(0.,dot(n,normalize(view+sun))),53.);
      // A small gill plate flashes as the head turns. Cloud cover
      // softens the direct highlight more than the reflected sky.
      float plate=1.-smoothstep(.019,.105,abs(u-.124));
      color+=vec3(.104,.158,.19)*glimmer*broad+direct*(.22+.48*plate)*spec;
    }else if(kind<3.5){
      float lines=sin(34.*atan(y,max(.01,u-.82))+110.*u);
      color=mix(vec3(.093,.103,.058),vec3(.194,.139,.067),step(1.5,kind));
      color*=.91+.14*lines;
      if(kind<1.5)color*=1.-.53*step(.86,seed(floor(body.xy*67.)).x);
    }else{
      color=kind<4.5?vec3(.55,.302,.089):kind<5.5?vec3(.003,.008,.009):vec3(1.23);
    }
    gl_FragColor=vec4(color*light,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`

// Slow circuits over the drop-offs. Each fish follows the same current
// seam with its own phase, lateral spacing, depth and tailbeat.
const schools=[
  // x, z, patrol radii, swimming depth, fish, initial heading phase
  [9.42,187.85,2.04,.9,.95,7,.21],[5.25,207.76,2.26,1.12,1.46,8,2.83],
  [7.42,177.5,2.15,.99,1.25,5,1.4],[4.55,195.2,2.68,1.43,1.19,6,.91],
  [12.35,201.8,1.92,.86,1.35,4,2.41],[-2.2,214.1,3.14,1.21,1.91,6,-.42],
  [10.4,225,3.61,1.47,2.13,5,1.3],[-5.7,238.2,2.94,1.91,2.07,6,0],
  [-5.1,-23.12,2.56,1.16,1.27,5,2.97],[-5.21,-14.81,2.24,1.61,.85,4,.17],
  [10.3,174.25,1.54,.66,.85,5,2.86],[10.39,181.34,1.6,.71,.77,4,.51],
  [3.95,211.91,2.39,.98,1.67,5,3.91]
]

function stock(group, geometry, shader, site, low, sample, rng, eye) {
  const [x0,z0,rx,rz,depth,n,start]=site
  const count=low?Math.ceil(n*.7):n
  const fish=new T.InstancedMesh(geometry,shader,count)
  const body=new T.Object3D()
  const route=[]
  const radius=rx+2
  fish.boundingSphere=new T.Sphere(new T.Vector3(x0,level(z0)-depth,z0),radius)
  fish.instanceMatrix.setUsage(T.DynamicDrawUsage)
  fish.name='Rainbow trout'
  group.add(fish)
  for (let i=0;i<count;i++) {
    const size=i===0?.426:.192+.171*rng()
    // Stagger the turning radii as well as the phase. The inside fish
    // can then turn back towards the group without crossing another head.
    const lane=((i*3+1)%n)/(n-1)-.5
    const phase=.112*rng()+.335*i, angle=turn*rng()
    route.push({size,phase,turn:angle,cross:lane*.62,rate:.638+.043*angle,skew:.098*cos(angle),
      layer:((i%3)-1)*.208+.092*(rng()-.5),ox:0,oz:0,dive:0,yaw:0,pitch:0,
      targetX:0,targetZ:0,currentX:0,currentZ:0})
    fish.setColorAt(i,new T.Color(turn*rng(),12.9+7*rng(),rng()))
    route[i].beat=fish.instanceColor.getY(i)
  }
  fish.instanceColor.setUsage(T.DynamicDrawUsage)
  const shoal={mesh:fish,move,ceiling:Infinity}
  const probe={}
  let last=-1,nextSample=0
  function move(time,dt,boat,sim) {
    const reset=last<0||time<last||time-last>.3,steering=1-Math.exp(-dt*10)
    const sampleFlow=reset||time>=nextSample
    const follow=reset?1:1-Math.exp(-dt*6)
    if(sampleFlow)nextSample=time+.115
    last=time
    let animate=false,reach=0,highest=-Infinity
    for(let i=0;i<count;i++){
      const s=route[i]
      // A shared lap time keeps the shoal together. Independent changes
      // of pace and small cross-current excursions stagger the turns.
      const pace=s.rate*time+s.turn, drift=pace+.181*time
      const surge=sin(pace)
      const a=start+time*(.371/rx)-s.phase+.054*surge
      const b=a+.167*sin(2*a+.83)+s.skew
      const patrolX=x0+rx*sin(a)*(1.+s.cross*.49)
      const patrolZ=z0+rz*cos(b)*(1.+s.cross)+.121*sin(drift)
      if(reset)s.ox=s.oz=s.dive=0
      let x=patrolX+s.ox,z=patrolZ+s.oz
      let vx=0,vz=0,flight=0
      if(boat){
        // Fan across the projected track. Speed sets the warning
        // distance and the length of the wash behind the stern.
        const u=x-boat.x,v=z-boat.z
        const along=u*boat.s+v*boat.c,across=u*boat.c-v*boat.s
        const side=across<0?-1:1
        const alarm=smooth(boat.front,boat.half+.35,along)*
          smooth(-boat.back,-boat.half,along)
        flight=alarm*smooth(boat.span+1.24*s.cross,boat.clear,Math.abs(across))
        const burst=flight*boat.burst*(.91+.4*s.size)
        const angle=.08+.18*cos(s.turn)+1.01*s.cross
        vx=burst*(side*boat.c+angle*boat.s)
        vz=burst*(-side*boat.s+angle*boat.c)
      }
      // Part around a passing diver and settle back into the patrol after
      // the disturbance. Displacement persists while the boat passes.
      const u=x-eye.x,v=z-eye.z,d=Math.hypot(u,v)
      const clear=smooth(1.6,.32,d)*smooth(1.54,.52,Math.abs(eye.y-(level(z)-depth-s.dive)))
      if(clear&&d>.001){
        vx+=1.51*clear*u/d
        vz+=1.51*clear*v/d
      }
      const recover=1-Math.exp(-dt*(.56-.48*flight))
      x+=vx*dt-s.ox*recover
      z+=vz*dt-s.oz*recover
      s.dive+=((boat?.sink||0)*flight-s.dive)*(1-Math.exp(-dt*(.81+2.27*flight)))

      // Clearance for tight turns or a sudden camera change. Inflate the
      // hull to include the screw, rudder and the full length of a trout.
      if(boat){
        const u=x-boat.x,v=z-boat.z
        const aft=Math.max(0,Math.abs(u*boat.s+v*boat.c)-boat.half)
        const side=u*boat.c-v*boat.s
        if(side*side+aft*aft<boat.clear*boat.clear){
          const gap=Math.sign(side||1)*Math.sqrt(boat.clear*boat.clear-aft*aft)-side
          x+=gap*boat.c
          z-=gap*boat.s
        }
      }
      // Retain some vertical separation even when a shoal crosses a
      // gravel bar and the bed lifts several fish at the same time.
      const clearance=.40+.33*s.layer
      let y=Math.min(level(z)-.23,Math.max(sample(x,z)+clearance,
        level(z)-depth+s.layer+.084*surge-s.dive))
      const ex=x-eye.x,ez=z-eye.z,range=Math.hypot(ex,ez)
      if(range<.61&&Math.abs(y-eye.y)<.65){
        const u=boat?x-boat.x:0,v=boat?z-boat.z:0
        if(boat&&Math.abs(u*boat.s+v*boat.c)<boat.half+boat.clear+.61&&
          Math.abs(u*boat.c-v*boat.s)<boat.clear+.61){
          // A retracted chase camera may sit next to the propeller.
          // Clear the lens along the outward side of the hull.
          const side=Math.sign(u*boat.c-v*boat.s||1)
          const b=side*(ex*boat.c-ez*boat.s)
          const shift=side*(Math.sqrt(.61*.61-range*range+b*b)-b)
          x+=shift*boat.c
          z-=shift*boat.s
        }else{
          x=eye.x+.61*(range>.001?ex/range:1)
          z=eye.z+.61*(range>.001?ez/range:0)
        }
        y=Math.min(level(z)-.23,Math.max(y,sample(x,z)+clearance))
      }
      // Trout station-hold in sheltered seams. The depth-averaged field
      // supplies the direction. Limit the sustained load to represent
      // unresolved shelter, particularly for smaller fish in fast water.
      if(sampleFlow){
        const q=sim?.sample?.(x,z,probe)
        const u=q?.vx??0,v=q?.vz??0,speed=Math.hypot(u,v)
        const limit=.55+.62*s.size
        const w=smooth(.13,.47,speed)*limit/Math.sqrt(limit*limit+speed*speed)
        s.targetX=u*w
        s.targetZ=v*w
      }
      s.currentX+=(s.targetX-s.currentX)*follow
      s.currentZ+=(s.targetZ-s.currentZ)*follow
      // Keep the patrol and avoidance in world space. Heading and effort
      // follow the velocity of the fish relative to the water.
      if(reset){
        const rate=.371/rx+.054*s.rate*cos(pace)
        const dx=rx*cos(a)*(1.+s.cross*.49)*rate
        const dz=-rz*sin(b)*(1+.334*cos(2*a+.83))*(1.+s.cross)*rate+.121*(s.rate+.181)*cos(drift)
        s.yaw=Math.atan2(s.currentZ-dz,dx-s.currentX)
        s.pitch=.141*cos(pace)
      }else if(dt>0){
        const dx=x-s.x-s.currentX*dt,dz=z-s.z-s.currentZ*dt
        const yaw=Math.atan2(-dz,dx)-s.yaw
        const speed=Math.hypot(dx,dz)/dt
        const pitch=Math.atan2(y-s.y,Math.max(.09,speed)*dt)
        if(dx*dx+dz*dz>1e-10)s.yaw+=T.MathUtils.clamp(Math.atan2(sin(yaw),cos(yaw))*steering,-9*dt,9*dt)
        const incline=.28+.36*flight
        s.pitch+=(T.MathUtils.clamp(pitch,-incline,incline)-s.pitch)*steering
        // Change frequency at the sampling cadence. Match the old phase
        // at this instant and let the shader integrate between uploads.
        const wave=fish.instanceColor
        if(sampleFlow){
          const load=smooth(.085,.48,Math.hypot(s.currentX,s.currentZ))
          const effort=load*T.MathUtils.clamp((speed/s.size-.75)*5.25,0,12.5)
          const beat=Math.fround(s.beat+effort),prior=wave.getY(i)
          if(Math.abs(beat-prior)>.16||(beat===s.beat&&beat!==prior)){
            wave.setXY(i,wave.getX(i)+(prior-beat)*time,beat)
            animate=true
          }
        }
        if(flight>.02){
          wave.setX(i,wave.getX(i)+dt*Math.max(0,13*flight-wave.getY(i)+s.beat))
          animate=true
        }
      }
      s.x=x;s.y=y;s.z=z
      s.ox=x-patrolX;s.oz=z-patrolZ
      highest=Math.max(highest,y)
      reach=Math.max(reach,(x-x0)**2+(z-z0)**2+(y-fish.boundingSphere.center.y)**2)
      body.position.set(x,y,z)
      body.rotation.set(.121*sin(b+.43*s.turn),s.yaw,s.pitch,'YXZ')
      body.scale.setScalar(s.size)
      body.updateMatrix()
      fish.setMatrixAt(i,body.matrix)
    }
    // The same 29 cm bound covers a fully bent tail at any pitch.
    const extent=.29
    fish.boundingSphere.radius=Math.max(radius,Math.sqrt(reach)+extent)
    shoal.ceiling=highest+extent
    if(animate)fish.instanceColor.needsUpdate=true
    fish.instanceMatrix.needsUpdate=true
  }
  return shoal
}

// Sago pondweed, submerged ribbon leaves and sparse glacial gravel. Patches
// are separate so a view through the shallows never draws the whole inlet.
const meadows=[
  // centre, horizontal and longitudinal extent, clusters, typical length
  [12.88,187.4,1.74,2.37,12,.44],[7.82,187.7,1.66,2.16,12,.67],
  [10.68,191.1,2.7,1.21,10,.43],[4.59,192,3.3,2.8,10,.79],
  [14.1,179.1,2.36,4,8,.31],[5.16,174.89,1.51,3.27,9,.54],
  [3.26,207.9,2.17,2.5,15,1.13],[8.83,207.67,1.55,2.47,13,1.02],
  [5.4,213.6,3.8,2.12,12,1.4],[13,199,3.2,3.48,9,.77],
  [-2.6,200,4.2,4.85,9,.82],[19.2,211.4,6,4.5,11,.79],
  [-5.1,217.7,6.2,3,9,.97],[10.8,227,5.14,4.2,12,1.21],
  [-12.4,233.2,7.2,5.1,11,.75],[1.3,244,9.2,3.8,11,.82],
  [-10.53,-25.5,2.5,1.95,9,.59],[-.35,-22.3,2.2,2.73,11,.56],
  [-7.31,-17.92,1.53,2.54,9,.72],[-1.82,-13.49,1.74,2.36,7,.41],
  [10.2,170.8,2.55,2.11,9,.48],[13.18,173.23,1.2,2.93,9,.39],
  [8.1,174.41,1.35,2.51,6,.78],[11.17,177.55,1.34,2.8,9,.55],
  [13.19,182.48,1.58,2.65,10,.36],[9.88,182.24,1.52,2.13,9,.66],
  [10.63,186.28,1.01,1.29,7,.35],[5.26,208.88,1.21,1.66,6,.77]
]

// Loose lenses of gravel follow the sunny shoulder at the lake inlet.
// Larger clasts break the current. Ribbons root just behind each clast
// while fines collect in the open gaps. Distances and radii in metres.
const inletLenses=[
  // x, z, clast radius, leaf length, azimuth
  [10.05,183.32,.26,.57,-.4],[12.48,183.71,.31,.66,.4],
  [9.55,184.47,.34,.54,.16],[10.78,185.2,.23,.43,.42],
  [10.31,186.68,.21,.67,-2.88],[10.08,187.94,.29,.61,-.87],
  [9.45,186.49,.32,.59,-.55],[7.43,187.45,.32,.86,-1.08],
  [9.29,188.32,.32,.58,-.32],[10.48,188.88,.41,.59,.07],
  [7.32,189.61,.27,.84,-.43],[9.48,190.11,.29,.57,.31],
  [10.11,191.44,.36,.71,-1.27],[7.23,192.29,.32,.83,.3],
  [9.67,193.62,.31,.83,.29],[10.68,194.47,.24,.53,.61],
  [10.25,196.87,.37,.79,-.45],[12.72,197.31,.31,.74,.6],
  [12.12,199.43,.32,.92,-.27],[10.44,202.73,.22,.77,.46],
  [6.95,207.74,.37,1.15,.31],[3.74,210.11,.42,1.07,.68],
  [6.03,211.63,.31,1.38,.22],[8.72,213.78,.38,1.22,-.73]
]

const plantClearance=.162
const plantVertex=/* glsl */`
  #include <fog_pars_vertex>
  attribute vec3 pigment;
  attribute vec3 blade;
  attribute vec4 bend;
  attribute float shift;
  uniform highp sampler2D canopy;
  uniform vec3 observer;
  varying vec3 albedo;
  varying vec3 mineral, surfaceN, toEye;
  varying vec2 leaf;
  void main(){
    vec3 q=position;
    q.y+=shift;
    surfaceN=normal;
    if(blade.x>0.){
      int code=int(bend.w);
      float t=float(code&31)/31.;
      vec4 load=texelFetch(canopy,ivec2(code>>5,0),0);
      // The lower stem leads the tip. Use the mode's own velocity to
      // phase this bend along a leaf without playing an idle animation.
      vec2 lean=load.xy+.091*(1.-t)*load.zw;
      lean*=inversesqrt(max(1.,dot(lean,lean)/.64));
      vec2 s=t*lean;
      float c=sqrt(1.-dot(s,s));
      // Rotate the local tangent. Its first moment is stored on the
      // resting stem, with the second moment estimated at 2t/3.
      vec3 m=bend.xyz/10240.;
      float drop=dot(lean,m.xz);
      float k=(.666667*t)/(1.+c);
      q.xz+=lean*(m.y-k*drop);
      q.y-=drop+k*dot(lean,lean)*m.y;
      float incidence=dot(normal.xz,s);
      surfaceN.xz+=s*(normal.y-incidence/(1.+c));
      surfaceN.y=c*normal.y-incidence;
      // Part flexible shoots around a swimmer. Use the actual observer
      // in every pass so the reflection keeps the same bend.
      vec3 away=q-observer;
      float d2=dot(away,away);
      if(d2<.36){
        float brush=1.-d2/.36;
        q+=away*(.315*brush*brush*min(1.,55.*blade.x)*inversesqrt(.004+d2));
      }
    }
    float ceiling=q.z>160. ? ${level(190).toFixed(4)} : -.006*q.z;
    q.y=min(ceiling-${plantClearance},q.y);
    albedo=pigment;
    leaf=blade.zy;
    mineral=position;
    toEye=cameraPosition-q;
    vec4 mvPosition=modelViewMatrix*vec4(q,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`

const plantFragment=/* glsl */`
  #include <fog_pars_fragment>
  varying vec3 albedo;
  varying vec3 mineral, surfaceN, toEye;
  varying vec2 leaf;
  uniform sampler2D granite,joint,weather;
  uniform vec3 sunDir;
  uniform float direct;
  void main(){
    float edge=abs(leaf.x);
    vec3 color=albedo;
    vec3 n=normalize(gl_FrontFacing?surfaceN:-surfaceN);
    vec3 V=normalize(toEye);
    vec3 L=-refract(-sunDir,vec3(0.,1.,0.),.7502);
    float incidence=dot(n,L);
    vec2 st=vec2(mineral.x+.66*mineral.y,mineral.z-.873*mineral.y);
    vec4 flecks=texture2D(weather,st*1.12);
    if(edge<1.5){
      float rib=1.-smoothstep(.04,.17,edge);
      float grain=.033*sin(18.*leaf.x+.13*leaf.y);
      color*=.67+.25*edge+.21*rib+grain;
      color*=.63+.69*flecks.r+.15*flecks.a;
      // A thin margin transmits more yellow light than the midrib.
      float back=max(0.,-incidence)*smoothstep(.1,.92,-dot(V,L));
      float margin=smoothstep(.65,1.,edge);
      color*=.56+direct*(.56*max(0.,incidence)+
             vec3(1.19,.89,.44)*back*(.47+.73*margin-.16*rib));
      if(leaf.y<0.){
        // A polished folded edge catches thin streaks at a grazing angle.
        vec3 N=normalize(n+leaf.x*.29*vec3(-n.z,0.,n.x));
        float gleam=pow(max(0.,dot(N,normalize(L+V))),25.);
        float wax=pow(max(0.,1.-abs(dot(n,V))),3.);
        color*=vec3(1.16,.95,.82)*(.91+.25*flecks.g);
        color+=direct*vec3(.92,1.,.65)*(.32*gleam+.107*wax*(.21+margin));
      }
    }else{
      // Blend three projections, favouring the strongest normal component
      // so the grain keeps its scale on a steep newly exposed shoulder.
      vec3 cut=mineral*1.91+leaf.y*vec3(1.38,.43,2.16);
      vec3 w=n*n;
      w*=w;
      w/=dot(w,vec3(1.));
      vec3 face=w.x*texture2D(joint,cut.zy).rgb+
        w.y*texture2D(granite,cut.xz).rgb+
        w.z*texture2D(granite,cut.xy).rgb;
      float mica=smoothstep(.14,.44,face.g+.08*flecks.g);
      float moss=smoothstep(.41,.68,flecks.r+.21*face.r);
      color*=mix(vec3(1.04,.99,.96),vec3(.62,.73,.52),moss);
      color*=(.37+1.36*face)*(.77+.39*mica);
      n=normalize(n+(.081+.10*leaf.y)*(flecks.gbr-.5));
      incidence=dot(n,L);
      color*=.42+.21*n.y+.86*direct*max(0.,incidence);
      // Soft reflection of the bright water overhead and a smaller
      // glint from the refracted sun on the polished shoulder.
      float sky=smoothstep(.33,.88,reflect(-V,n).y);
      float rim=1.-clamp(dot(n,V),0.,1.);
      float spec=pow(max(0.,dot(n,normalize(L+V))),44.);
      color+=vec3(.99,1.,.89)*direct*(.067*sky*rim*rim+
             (.052+.105*mica)*(1.-.62*moss)*spec*smoothstep(0.,.46,incidence));
      if(leaf.y>0.){
        // Sunken biotite and pale quartz, with a dark biofilm near the foot.
        float plane=dot(mineral,vec3(.53,1.12,.31-leaf.y))+
          .105*flecks.g+.075*face.r;
        float vein=1.-smoothstep(.007,.038,abs(fract(plane*1.19)-.5));
        float worn=smoothstep(.27,.82,n.y*.57+.5*flecks.g);
        color*=.75+.39*worn;
        color+=albedo*(.46+.75*mica)*vein*worn;
        // The bright cone through the surface is strongest on a
        // sloping crown. Darker faces stay diffuse below this band.
        float polish=sky*sky*rim+1.15*spec;
        color+=vec3(.98,1.,.95)*direct*(.26+.76*mica)*worn*
          polish*(1.-.71*moss)*(.27+1.18*leaf.y);
      }
    }
    gl_FragColor=vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`

// Shorter growth in scoured gaps along either side of the inlet bar.
function shelter(x,z,limit=false){
  if(z<166||z>204)return limit?Infinity:1
  const inlet=11.69+.087*sin((z-186)*.12),shelf=Math.min(15.7,14.18+.144*(z-180))
  const riffle=11.29-.033*(z-179)
  const inner=Math.min(Math.abs(x-inlet),Math.abs(x-shelf),Math.abs(x-riffle))
  const shoulder=8.45+.021*(z-187)+.051*Math.max(0,z-193)**2
  const outer=z>183&&z<199?Math.abs(x-shoulder):2
  // The shallowest throat has bare sand between the gravel lenses.
  const bar=Math.hypot(x-9.76,z-185.05)
  // Exposed ribbons are shorter near a channel. Limit long arches
  // from reaching across an otherwise open run above the sand.
  if(limit)return .71*Math.max(0,Math.min(inner,outer,bar)-.16)
  return Math.min(smooth(.24,.81,inner),smooth(.25,.94,outer),smooth(.75,1.27,bar))
}

// The inlet bed and its fixed horizontal anchors move together in y.
// Bake a single-channel footprint for the contact darkening at their feet.
function inletContact(low,uniform){
  if(!uniform)return
  const scale=low?8:16,w=20*scale,h=48*scale
  const bytes=new Uint8Array(w*h)
  const texture=new T.DataTexture(bytes,w,h,T.RedFormat)
  texture.generateMipmaps=true
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.needsUpdate=true
  uniform.value=texture
  function stamp(x,z,a,b,strength,c=1,s=0){
    const X=x*scale-.5,Z=(z-166)*scale-.5
    const radius=Math.max(a,b)*scale
    const lo=Math.max(0,Math.ceil(X-radius)),hi=Math.min(w-1,Math.floor(X+radius))
    const stop=Math.min(h-1,Math.floor(Z+radius))
    const u=1/(scale*a),v=1/(scale*b)
    for(let j=Math.max(0,Math.ceil(Z-radius));j<=stop;j++){
      for(let i=lo;i<=hi;i++){
        const dx=i-X,dz=j-Z
        const r=((dx*c+dz*s)*u)**2+((dz*c-dx*s)*v)**2
        if(r>=1)continue
        const k=j*w+i
        bytes[k]=Math.max(bytes[k],Math.round(255*strength*(1-smooth(.14,1,r))))
      }
    }
  }
  // The lake scatter leaves x > 16.5, z < 207 empty in this atlas.
  // Align the cutbank with that long strip. These orthogonal axes
  // have lengths 1.25 and .80 in plan, before packing at 2x and 7x.
  for(const [x,z,a,b,strength] of uniform.bank??[]){
    const u=x-.75*z-15,v=z+.48*u
    if(Math.abs(u)>.59||Math.abs(v+.5)>2.46)continue
    stamp(18.5+2*u,189+7*v,Math.min(2.5*a,.31),5.6*b,strength)
  }
  return stamp
}

function meadow(group, material, site, low, bed, sample, rng, deposits, imprint, flow) {
  const [cx,cz,rx,rz,count,length]=site
  const stones=rocks.filter(b=>Math.abs(cz-b.z)<rz+b.rz+2 && Math.abs(cx-b.x)<rx+b.rx+2)
  const p=[],blade=[],rgb=[],indices=[],anchors=[],shoots=[],bend=[]
  // Integrate t dr once along the resting centreline, including folds.
  // Width pairs and whorled leaves share their attachment's transform.
  // XYZ are 1/10240 m units. The last short carries ten bits of
  // root index and five of travel along the flexible part.
  let px,py,pz,t,mx,my,mz
  function stem(x,y,z,u){
    if(u){
      const w=.5*(t+u)
      mx+=w*(x-px);my+=w*(y-py);mz+=w*(z-pz)
    }else mx=my=mz=0
    px=x;py=y;pz=z;t=u
  }
  function point(x,y,z,color,light,flex=0,seed=0,across=2) {
    p.push(x,y,z)
    blade.push(flex,seed,across)
    if(flex)bend.push(Math.round(10240*mx),Math.round(10240*my),Math.round(10240*mz),
      32*shoots.at(-1).id+Math.round(31*t))
    else bend.push(0,0,0,0)
    rgb.push(color[0]*light,color[1]*light,color[2]*light)
  }
  function link(){
    const k=p.length/3-4
    indices.push(k,k+1,k+2,k+1,k+3,k+2)
  }
  function pebble(x,y,z,r) {
    const lake=z>160,large=r>.192,small=lake&&r<.108
    const n=low||small?6:large?11:9
    const start=p.length/3,angle=rng()*turn
    const tint=rng(),v=lake?.07+.29*rng():.058+.186*rng()
    const color=lake?[v*(.78+.59*tint),v*(1.01-.08*tint),v*(1.17-.57*tint)]:
      [v*(.78+.21*tint)*(1+.19*smooth(.64,1,tint)),v*(.98-.09*tint),v*(.92-.21*tint)]
    const height=Math.min(.138/r,lake?.37+.32*rng():.43+.41*rng())
    const lean=.37*(rng()-.5)
    const aspect=lake?.47+.61*rng():.72+.47*rng()
    const rings=low||small?2:large?4:3
    const frost=lake?.01+.99*tint:0
    const blocky=lake?.38+.62*smooth(.11,.85,.5+.5*cos(angle*2)):0
    const bevel=blocky*(.68+.32*sin(3*angle))
    const sink=lake?Math.min(.025,.074*r):0
    // Stagger oval rings by half a sector. Use the extra shoulder
    // rings only on large slabs where the silhouette is visible.
    const c=cos(angle),s=sin(angle)
    if(lake)imprint?.(x,z,1.47*r+.028,1.47*r*aspect+.028,Math.min(.79,.25+3.16*r),c,s)
    for (let j=0;j<rings;j++) for(let i=0;i<n;i++){
      const a=turn*(i+.5*j)/n
      const grain=.966+.068*rng()
      const k=p.length/3,l=start+(j-1)*n+(i+1)%n
      const up=j===0?-.28:(rings===2?.57:j===1?.32:rings===3?.77:j===2?.68:.91)+.068*(rng()-.5)
      const ca=cos(a),sa=sin(a)
      // Rounded slabs and chipped, flattened cobbles share a closed mesh.
      const corner=1+blocky*((ca**4+sa**4)**(-.25)-1)
      const chip=bevel*smooth(.62,.98,cos(a-angle-.7))
      const wear=1+.061*sin(3*a+angle)+blocky*.077*cos(2*a-angle)-.265*chip
      const span=r*Math.pow(1-up*up,.5-.16*blocky)*grain*wear*corner
      const u=span*ca+lean*up*r,v=span*sa*aspect+.12*s*up*r
      const crown=up-.197*bevel*ca-.084*chip
      point(x+c*u-s*v,y-sink+height*crown*r,z+s*u+c*v,color,
        j===0?(lake?.19:.27):.57+.48*up+.12*rng(),0,frost)
      if(j)indices.push(k-n,k,l,l,k,l+n)
    }
    const top=p.length/3
    point(x+r*(c*lean-.12*s*s),y-sink+r*height,z+r*s*(lean+.12*c),color,1.09,0,frost)
    // Scour can expose the downhill rim. Close it at the anchor, which
    // stays buried even when the slope changes across the pebble.
    const bottom=top+1
    point(x,y-.81*r,z,color,.025,0,frost)
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      indices.push(top-n+i,top,top-n+j, bottom,start+i,start+j)
    }
  }
  // Freshwater ribbons rise vertically, then arch over the lake bed.
  // Keep the height of each shoot while varying how far its tip returns.
  function ribbon(x,y,z,H,color,a,bend,w,tip,light) {
    const arc=.24+3.55*bend+.69*smooth(.33,.62,bend)
    const radius=H*(1-.52*bend)/sin(Math.min(arc,PI/2))
    const dx=cos(a+.76*tip),dz=sin(a+.76*tip)
    // Spend the old five/four-span budget on the longer, tighter curls.
    // A tight, low curl has little room left to bend toward the bed.
    const compliance=Math.min(1,.79/H,.89*(PI-arc))
    const rows=H<.19?2:Math.max(3,Math.round(arc*(low?1.31:1.97))+(H>.37?2:1))
    for(let j=0;j<=rows;j++){
      const t=j/rows,u=t*t,up=sin(arc*t),out=cos(arc*t)
      const span=radius*(1-out)*(1.+.073*sin(2.*a))
      const x0=x+dx*span,y0=y+radius*up,z0=z+dz*span+.15*H*u
      stem(x0,y0,z0,t*compliance)
      // Roll the width around the curving stem, starting at the original
      // angle of the root. The two sides stay together through the turn.
      const roll=tip*(.76-1.93*t)+.21*sin(4.2*t+a),side=cos(roll),tilt=sin(roll)
      const r=w*(.64+.28*sin(t*PI))*(1-.91*smooth(.71,1,t))
      const wx=r*(dx*out*tilt-dz*side),wy=-r*up*tilt,wz=r*(dz*out*tilt+dx*side)
      for(const s of [-1,1]){
        point(x0+s*wx,y0+s*wy,z0+s*wz,color,
          (.138+1.16*t)*light*(1+s*.103),u*H,-t,s)
      }
      if(j)link()
    }
  }
  function blades(x,y,z,h,color,phase) {
    const leaves=low?5:7, rows=low?4:5, reach=shelter(x,z,true)
    if(z>160)imprint?.(x,z,.075+.16*h,.085+.23*h,.48)
    for(let i=0;i<leaves;i++) {
      const a=i*2.4+phase,bend=(z>160?.157:.117)+(z>160?.462:.51)*rng()
      const H=Math.min(reach,h*(1.15-.63*bend)*(.64+.71*rng()))
      const w=Math.min(z>160?.025:.024,.004+.027*H)*(.67+.76*rng())
      const tip=rng()*1.64-.82,light=.7+.64*rng()
      if(z>160){
        ribbon(x,y,z,H,color,a,bend,w,tip,light)
        continue
      }
      const seed=phase+i
      for(let j=0;j<=rows;j++){
        const t=j/rows,u=t*t
        const curl=a+tip*t
        const span=H*(.06*smooth(0,.18,t)+bend*u)
        const x0=x+cos(curl)*span+.08*H*t*sin(5.*t+seed)
        const y0=y+H*(t-bend*.52*u*t)
        const z0=z+sin(curl)*span+.52*H*u
        stem(x0,y0,z0,t*Math.min(1,.79/H))
        const r=w*(.64+.41*sin(t*PI))*(1.-smooth(.69,1,t)*.995)
        for(const s of [-1,1]){
          point(x0-s*r*sin(curl),y0,z0+s*r*cos(curl),color,
            (.138+1.16*t)*light*(1+s*.103),u*H,seed,s)
        }
        if(j)link()
      }
    }
  }
  // Elongated pointed leaves in offset whorls, on a thin bowed stem.
  function pondweed(x,y,z,h,color,phase) {
    const rows=low?5:8
    if(z>160)imprint?.(x,z,.063+.083*h,.084+.11*h,.31)
    const ax=.34*cos(phase),az=.29+.34*sin(phase)
    let ox=x,oy=y,oz=z
    stem(x,y,z,0)
    for(let j=0;j<=rows;j++){
      const t=j/rows,u=t*t
      const xx=x+h*(ax*u+.073*t*sin(5*t+phase))
      const yy=y+h*t, zz=z+h*(az*u+.068*t*cos(6*t+phase))
      const light=.17+1.1*t
      if(j) {
        const d=(j-1)/rows
        for(const s of [-1,1])point(ox+s*.006,oy,oz,color,.7*light,d*d*h,phase,s)
        stem(xx,yy,zz,t*Math.min(1,.79/h))
        for(const s of [-1,1])point(xx+s*.006,yy,zz,color,.75*light,u*h,phase,s)
        link()
        for(let k=0;k<3;k++) {
          const a=phase+2.094*k+2.4*j
          const b=h*(.09+.139*rng())*(1-.47*u)
          const dx=b*cos(a), dz=b*sin(a),rise=b*(.49+.65*t)
          const base=p.length/3
          point(xx,yy,zz,color,.46*light,u*h,phase,0)
          for(const s of [-1,1]){
            point(xx+dx*.56-s*.163*dz,yy+.23*rise,zz+dz*.56+s*.163*dx,color,
              light*(1+.21*s),u*h,phase,s)
          }
          point(xx+dx,yy+rise,zz+dz,color,1.28*light,u*h,phase,0)
          indices.push(base,base+1,base+2,base+1,base+3,base+2)
        }
      }
      ox=xx;oy=yy;oz=zz
    }
  }
  for(let i=0;i<count;i++) {
    const a=rng()*turn,r=i?Math.sqrt(rng()):0
    const x=cx+rx*r*cos(a),z=cz+rz*r*sin(a)
    const base=length*(.63+.72*rng())*(1-.31*r)
    const green=rng(),color=z>160?[.053+.142*green,.11+.163*green,.034+.049*rng()]:
      [.058+.093*green,.136+.129*green,.019+.041*rng()]
    const spread=.22+.47*length
    const gauge=flow.gauge(x,z)
    const plants=low?2:3
    const branching=rng()<.36
    for(let j=0;j<plants+(low?3:5);j++){
      const a=j*2.4,dist=spread*(j<plants?.61:1.43)*rng()
      const X=x+dist*cos(a),Z=z+dist*sin(a)
      const y=sample(X,Z),depth=level(Z)-y
      if(depth<.35 || Math.hypot(X-11,Z-184)<1.05)continue
      if(stones.some(b=>Math.abs(Z-b.z)<b.rz&&Math.abs(X-b.x)<b.rx&&b.y+b.ry>y))continue
      const clearance=shelter(X,Z)
      const root={x:X,z:Z,y,first:p.length/3}
      if(j<plants) {
        const h=Math.min((depth-.17)*.58,base*(.38+.71*rng())*(Z>160?1.18:1))*clearance
        if(Z>160&&h<.088)continue
        shoots.push(flow.attach(root,h,gauge))
        if(branching && j<2)pondweed(X,y-.036,Z,h,color,a+1.4)
        else blades(X,y-.042,Z,h,color,a)
      } else {
        const size=Math.min(.21*depth,.032+(Z>160?.161:.147)*rng()**2)*(.15+.85*clearance)
        if(Z>160&&size<.025)continue
        pebble(X,y-.009,Z,size)
      }
      root.end=p.length/3
      anchors.push(root)
    }
  }
  // Both tiers keep the same major stones and gaps. Smaller gravel
  // and more shoots fill in between them on High.
  function scatter(x,z,r,leaf,a) {
    const depth=level(z)-sample(x,z)
    if(depth<.58)return
    // Sorting is independent of tessellation and the surrounding meadow.
    const gauge=flow.gauge(x,z)
    const jitter=rand(Math.round(3981*x+713*z))
    const tone=jitter(),color=[.051+.128*tone,.115+.17*tone,.021+.037*jitter()]
    for(let i=0;i<(low?6:11);i++){
      const plant=i===1||i===4||i===7||i===9
      const theta=a+2.43*i+.36*(jitter()-.5)
      const dist=i===0?0:r*((plant?1.16:1.04)+.77*jitter())
      const scale=jitter()
      const X=x+dist*cos(theta),Z=z+dist*sin(theta)
      const y=sample(X,Z),d=level(Z)-y
      if(d<.42||stones.some(b=>Math.abs(Z-b.z)<b.rz&&Math.abs(X-b.x)<b.rx&&b.y+b.ry>y))continue
      const root={x:X,z:Z,y,first:p.length/3}
      if(plant){
        const h=Math.min(leaf*(.7+.57*scale),(d-.21)*.6)*shelter(X,Z)
        if(h<.115)continue
        shoots.push(flow.attach(root,i===9?h*.67:h,gauge))
        if(i===9)pondweed(X,y-.036,Z,h*.67,color,theta)
        else blades(X,y-.042,Z,h,color,theta)
      }else{
        const size=i===0?r:r*(.14+.42*scale**1.35)
        pebble(X,y-.008,Z,Math.min(size,.23*d))
      }
      root.end=p.length/3
      anchors.push(root)
    }
  }
  for(const deposit of deposits)scatter(...deposit)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('pigment',new T.Float32BufferAttribute(rgb,3))
  // Half precision on flex and pigment phase offsets most of the new
  // static bend attribute. Keep the world positions at full precision.
  geo.setAttribute('blade',new T.Float16BufferAttribute(Uint16Array.from(blade,T.DataUtils.toHalfFloat),3))
  geo.setAttribute('bend',new T.Int16BufferAttribute(bend,4))
  // Half precision keeps sub-millimetre resolution for the mobile bed
  // and halves erosion uploads. World positions remain full precision.
  const shift=new T.Float16BufferAttribute(p.length/3,1).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('shift',shift)
  geo.setIndex(indices)
  // Shared vertices interpolate smooth highlights across each cobble
  // and ribbon. The resting normals need no per-frame uploads.
  geo.computeVertexNormals()
  const n=Int8Array.from(geo.attributes.normal.array,v=>Math.round(v*127))
  geo.setAttribute('normal',new T.BufferAttribute(n,3,true))
  geo.computeBoundingSphere()
  geo.boundingSphere.radius+=.95
  const mesh=new T.Mesh(geo,material)
  mesh.name='Submerged pondweed and glacial pebbles'
  group.add(mesh)
  const grain=bed?.attributes?.grain
  let version=grain?.version
  function revise(){
    if(version===grain?.version)return
    version=grain.version
    let changed=false
    for(const a of anchors){
      const offset=sample(a.x,a.z)-a.y
      if(Math.abs(offset-shift.getX(a.first))<.003)continue
      shift.array.fill(T.DataUtils.toHalfFloat(offset),a.first,a.end)
      changed=true
    }
    if(changed)shift.needsUpdate=true
  }
  function move(){
    revise()
    for(const s of shoots)flow.update(s,shift.getX(s.first))
  }
  // The vertex shader clamps the final height after both bed motion
  // and swimmer contact. The padded sphere encloses the swaying tips.
  const minZ=geo.boundingSphere.center.z-geo.boundingSphere.radius
  const ceiling=(minZ>160?level(190):-.006*minZ)-plantClearance
  return {mesh,move,ceiling}
}

export function createAquatic(ctx) {
  const {landscape,low,camera,params,sunDir}=ctx
  const bed=landscape?.bedGeo
  const sample=bedSampler(bed), group=new T.Group()
  group.name='Mirror Lake and plunge pool habitat'
  const clock={value:0},direct={value:1}
  const fishMaterial=new T.ShaderMaterial({
    name:'Trout skin',side:T.DoubleSide, vertexShader:fishVertex,fragmentShader:fishFragment,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),clock,sunDir:{value:sunDir},direct},fog:true
  })
  const flow=createPlantFlow(ctx)
  const plantMaterial=new T.ShaderMaterial({
    name:'Aquatic meadow',side:T.DoubleSide,vertexShader:plantVertex,fragmentShader:plantFragment,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),canopy:{value:flow.texture},sunDir:{value:sunDir},direct,
      observer:{value:camera.position},
      granite:landscape?.maps?.granite??{value:null},
      joint:landscape?.maps?.joint??{value:null},
      weather:landscape?.maps?.weather??{value:null}},fog:true
  })
  const geometry=trout(low)
  const shoals=schools.map((site,i)=>stock(group,geometry,fishMaterial,site,low,sample,rand(438+i),camera.position))
  // Fold the gravel into existing batches so it adds no patch draws.
  const deposits=meadows.map(()=>[])
  for(const lens of inletLenses){
    let nearest=Infinity,owner
    meadows.forEach(([x,z],i)=>{
      const d=(lens[0]-x)**2+(lens[1]-z)**2
      if(d<nearest){nearest=d;owner=i}
    })
    deposits[owner].push(lens)
  }
  const imprint=inletContact(low,landscape?.maps?.inletContacts)
  const plants=meadows.map((site,i)=>meadow(group,plantMaterial,site,low,bed,sample,rand(993+i),deposits[i],imprint,flow))
  const habitat=[...shoals,...plants]
  // A wide meadow or school can touch the mirror frustum even when
  // every vertex is below its near plane. Keep the normal terrain pass
  // and the uncut or underwater mirror independent of this test.
  const hidden=[]
  function withMirror(clipY,draw){
    if(clipY===undefined||!group.visible)return draw()
    for(const patch of habitat){
      if(patch.mesh.visible&&patch.ceiling<clipY-.01){
        patch.mesh.visible=false
        hidden.push(patch.mesh)
      }
    }
    try{return draw()}
    finally{
      for(const mesh of hidden)mesh.visible=true
      hidden.length=0
    }
  }
  const shingle=createShingle(ctx,group,direct)
  const craft={}
  function update(dt,time) {
    clock.value=time
    direct.value=1-.73*(params.storm??0)-.18*(params.warm??0)
    group.visible=params.view==='natural'
    if(!group.visible)return
    shingle.update()
    const game=ctx.game
    if(game?.active){
      const {boat,speed,launch}=game
      craft.x=boat.position.x
      craft.z=boat.position.z
      craft.s=sin(boat.rotation.y)
      craft.c=cos(boat.rotation.y)
      craft.half=.5*game.length
      craft.clear=.5*game.beam+.34
      craft.front=craft.half+1.62+speed*(launch?1.08:.79)
      craft.back=craft.half+1.17+speed*(launch?.95:.39)
      craft.span=craft.clear+(launch?1.36:.92)
      craft.burst=(launch?2.14:1.24)+.097*speed
      craft.sink=launch?.84:.43
    }
    flow.begin(dt,time,game?.active?craft:null)
    for(const {mesh,move} of habitat){
      const bounds=mesh.boundingSphere||mesh.geometry.boundingSphere
      mesh.visible=bounds.center.distanceToSquared(camera.position)<((low?18:26)+bounds.radius)**2
      if(mesh.visible)move(time,dt,game?.active?craft:null,ctx.sim)
    }
  }
  update(0,0)
  return {group,update,withMirror,chuteFloor:shingle.crest,get nearLake(){
    const p=camera.position
    return group.visible&&p.z>157&&p.y<level(p.z)+5.8&&shoals.some(s=>s.mesh.visible)
  }}
}
