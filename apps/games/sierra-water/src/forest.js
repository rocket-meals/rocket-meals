import {softenSun} from './sun.js';
import {bankStart,bankEnd} from './flood-bank.js';
import {createReeds} from './reeds.js';
import {installSpanCulling} from './cull.js';
import * as THREE from 'three'
import { center, width, ground, rocks, noise, rand, smooth, level, ZMIN, ZMAX, islets } from './world.js'
import { terrainSampler, isletHeight, ridgeFogVertex } from './landscape.js'

const { cos, sin, PI, abs, floor } = Math
const smallAtlas = new URL('./forest-small.webp', import.meta.url).href
const atlasURL = new URL('./forest.webp', import.meta.url).href
// Crown outlines of the six distant-tree textures, in height/width pairs.
// Tapering their support meshes avoids shading the empty top corners.
const outlines = [
  [[0,.55],[.13,1],[.53,.88],[1,.11]],
  [[0,.55],[.22,1],[.62,.8],[1,.15]],
  [[0,.37],[.47,.98],[.79,.77],[1,.21]],
  [[0,.94],[.41,.86],[1,.12]],
  [[0,.51],[.29,1],[.68,.82],[1,.31]],
  [[0,.19],[.257,1],[.78,1],[1,.54]],
]
// Five conifers, aspen, bark, three sprays, snowberry, green / straw /
// lupine / fern, a young willow and four broadleaf branch clusters.
const tiles = Array.from({ length: 20 }, (_, i) => {
  const x = i >= 16 ? (i-16)*512 : i < 7 ? i * 320 : i === 15 ? 1792 : (i - 7) % 4 * 512
  const y = i >= 16 ? 2048 : i < 7 ? 0 : i < 11 || i === 15 ? 1024 : 1536
  const w = i < 6 ? 320 : i === 6 ? 128 : i === 10 || i === 15 ? 256 : 512
  const h = i < 7 ? 1024 : 512
  return [(x+5)/2048, 1-(y+h-5)/2560, (w-10)/2048, (h-10)/2560]
})

function foliageShadow(_renderer,_mesh,_view,_shadow,_geometry,depth){depth.alphaTest=.5}

// Each patch shares one indexed mesh. Vertex normals describe the volume
// of a crown rather than the orientation of its individual leaf planes.
const vertexLayout=[['position',3],['normal',3],['color',3],['flutter',1],['uv',2],['billboard',1]]
class Patch {
  constructor(recordStem,recordTree){this.recordStem=recordStem;this.recordTree=recordTree}
  count = 0
  capacity = 0
  indices = []

  // No construction step reads the vertex values back. Round them
  // directly to their GPU precision as the stand grows.
  grow() {
    this.capacity=Math.max(256,2*this.capacity)
    for(const [name,size] of vertexLayout){
      const data=new Float32Array(this.capacity*size)
      if(this[name])data.set(this[name])
      this[name]=data
    }
  }

  point(x,y,z, nx,ny,nz, tile,u,v, tint,light, movement,offset=0) {
    if(this.count===this.capacity)this.grow()
    const i=this.count++,j=i*3
    this.position[j]=x;this.position[j+1]=y;this.position[j+2]=z
    this.normal[j]=nx;this.normal[j+1]=ny;this.normal[j+2]=nz
    this.color[j]=tint[0]*light;this.color[j+1]=tint[1]*light;this.color[j+2]=tint[2]*light
    this.billboard[i]=offset
    this.flutter[i]=movement
    this.uv[2*i]=tile[0]+tile[2]*u;this.uv[2*i+1]=tile[1]+tile[3]*v
  }

  quad() {
    const i = this.count-4
    this.indices.push(i,i+1,i+2,i+1,i+3,i+2)
  }

  attach(group,material) {
    const geo = new THREE.BufferGeometry()
    // Float32BufferAttribute copies just the live prefix. Do not keep
    // spare capacity in the final mesh or count it in the bounding sphere.
    for(const [name,size] of vertexLayout){
      const data=this[name]?.subarray(0,size*this.count)??[]
      geo.setAttribute(name,new THREE.Float32BufferAttribute(data,size))
    }
    geo.setIndex(this.indices)
    geo.computeBoundingSphere()
    const mesh = new THREE.Mesh(geo,material)
    mesh.castShadow = mesh.receiveShadow = true
    // Three uses half coverage to cast shadows from multisampled leaves.
    // Match that cutoff on Economy without thinning the visible needles.
    if(!material.alphaToCoverage)mesh.onBeforeShadow=foliageShadow
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    mesh.name = 'Sierra mixed conifer'
    group.add(mesh)
    return mesh
  }

  foliage(x,y,z, w,h, angle, tileIndex, tint, leanX,leanZ, strength,single=false,crop=0) {
    const tile = tiles[tileIndex]
    const dx = cos(angle), dz = sin(angle)
    const tree = tileIndex < 6
    if(tree && single && crop===0){
      this.recordTree(x+leanX,y+h,z+leanZ,w*.48)
      // The distant billboards rotate about this same leaning axis.
      this.recordStem([[x,y,z,.012*h],[x+leanX,y+h,z+leanZ,.02]])
      for(const [t,fraction] of outlines[tileIndex]){
        for(const side of [-1,1]){
          const s=side*fraction*.5
          const a=s*w
          this.point(x+dx*a+leanX*t,y+h*t,z+dz*a+leanZ*t,
            dx*s,1,dz*s,tile,.5+s*(dx<0?-1:1),t,
            tint,.44+.57*t,strength*t,a)
        }
        if(t>0)this.quad()
      }
      return
    }
    for(let top=0;top<=1;top++) {
      for(const side of [-1,1]) {
        const a = side*w*(top || tree ? 0.5 : 0.36)
        const spread = side*(tree ? 0.53 : 0.86)
        this.point(x+dx*a+leanX*top, y+h*top, z+dz*a+leanZ*top,
          dx*spread,1,dz*spread, tile,(side*(single&&dx<0?-1:1)+1)/2,top || crop,
          tint,top ? 1.09 : tree ? 0.59 : 0.24, strength*top, single ? a : 0)
      }
    }
    this.quad()
  }

  // Separate the two grass fans at the tips. Their bottom edges follow
  // the bed so even the largest tufts stay planted on the sloping banks.
  tuft(x,y,z,w,h,a,id,tint,slant,bed,trim,inlet=false){
    const ax=cos(a),az=sin(a),tile=tiles[id]
    const bank=trim!==undefined
    const spread=w*(inlet ? .244 : bank ? .16 : .27), top=w*(bank ? .292 : .5)
    const left=bed(x-ax*spread,z-az*spread),right=bed(x+ax*spread,z+az*spread)
    // Parallel edges let both triangles fade together at a grazing angle.
    // Extend emergent sedges below the mobile toe to allow for scour.
    const cap=h*(inlet ? .104 : .042)
    const rise=bank ? Math.min(cap,Math.max(-cap,(right-left)*.5)) : 0
    const burial=inlet ? .08+Math.max(0,.23+level(z)-y) : .04
    const root=bank ? Math.min(y,left+rise,right-rise)-burial : 0
    for(let j=0;j<2;j++)for(const s of [-1,1]) {
      const out=s*(j?top:spread)
      const px=x+ax*out, pz=z+az*out
      const elevation=bank ? (j?y+h*(.93-trim):root)+rise*out/spread :
        j ? y+h*(.93+s*.067) : s<0 ? left : right
      this.point(px-j*az*slant,elevation-h*.106-.013,pz+j*ax*slant,
        ax*s*.55-az*.56,.51+j*.42,az*s*.55+ax*.56,tile,
        (s+1)/2,j,tint,j ? 1.16 : bank ? .06 : .17,j*h*.095)
    }
    this.quad()
  }

  // Tapering, curved stems. Carry the reference vector from ring to ring
  // so that the grain follows the bend of the limb without seams.
  stem(path, bark, sides=3) {
    this.recordStem(path)
    const p=new THREE.Vector3(), tangent=new THREE.Vector3()
    const u=new THREE.Vector3(0,0,1), v=new THREE.Vector3()
    for(let j=0; j<path.length; j++) {
      const [x,y,z,r]=path[j]
      const last=path[Math.max(0,j-1)], next=path[Math.min(path.length-1,j+1)]
      tangent.set(next[0]-last[0],next[1]-last[1],next[2]-last[2]).normalize()
      if(abs(tangent.dot(u))>.999)u.set(1,0,0)
      v.crossVectors(tangent,u).normalize()
      u.crossVectors(v,tangent)
      const first=this.count
      for(let i=0;i<sides;i++) {
        const a=2*PI*i/sides
        p.copy(u).multiplyScalar(cos(a)).addScaledVector(v,sin(a))
        this.point(x+p.x*r,y+p.y*r,z+p.z*r,p.x,p.y,p.z,
          tiles[6],i/sides,j/(path.length-1),bark,.85+.12*p.y,0)
        if(j>0) {
          const l=first+i,m=first+(i+1)%sides
          this.indices.push(l-sides,m-sides,l,m-sides,m,l)
        }
      }
    }
  }

  // The broadleaf textures follow convex branch surfaces. A shoot can
  // point up to the sky or hang down from the end of a willow bough.
  spray(x,y,z, w,h, a, reach, roll, id,tint,light, detailed=false) {
    const tile=tiles[id], ax=cos(a),az=sin(a)
    const down=id===18, steps=detailed?2:1, flip=ax<0?-1:1
    const flex=down? .091:.036
    for(let j=0;j<=steps;j++) {
      const t=j/steps
      const d=down ? 1-t : t
      const arch=4*t*(1-t)
      for(let i=-1;i<=1;i++) {
        const s=.5*w*i
        const spread=s*(down? .96-.25*d:.76+.25*d)
        const bow=h*(d*reach+arch*.094) - i*i*w*(.15+.108*d)
        const py=y+(down?t-.77:t)*h+roll*s-i*i*.084*h
        const ny=down ? .17+.96*t : .31+.81*t
        const radial=1.03-.61*t
        const ao=down ? .69+.43*t : .39+.85*t
        this.point(x+ax*bow-az*spread,py,z+az*bow+ax*spread,
          ax*radial-az*i*.69,ny,az*radial+ax*i*.69,
          tile,(flip*i+1)*.5,t,tint,light*ao,flex*d)
      }
      if(j>0) {
        const n=this.count
        for(let k=n-3;k<n-1;k++)this.indices.push(k-3,k-2,k,k-2,k+1,k)
      }
    }
  }

  // Black cottonwoods, aspen and alder on damp terraces. Lobes of a
  // crown grow up its trunk in an irregular spiral, not coplanar pairs.
  broadleaf(x,y,z,h,w,tint,rng,side,low,alder,thin=false){
    const phase=2*PI*rng(), sw=sin(phase)
    const bark=alder?[1.06,1.28,1.29]:[1.79,2.41,2.98]
    const bendX=h*(-side*.061+.086*sw), bendZ=h*(rng()-.5)*.23
    const r=h*(.009+.008*rng())
    const px=t=>x+t*bendX+.037*h*sin(t*5)*cos(phase)
    const pz=t=>z+t*bendZ+.037*h*sin(t*5)*sw
    const start=.13+.23*rng()
    const path=[-.046,.031,start,.52,.82].map(t=>[px(t),y+t*h,pz(t),r*(1.08-t)*(t<0?1.8:1)])
    this.stem(path,bark,low?4:6)
    this.recordTree(px(.8),y+h,pz(.8),.54*w)
    const count=14
    for(let j=0;j<count;j++) {
      const t=(j+rng()*.86)/count
      const f=start+(.76-start)*t
      const a=phase+j*2.4+(rng()-.5)*1.43
      const d=w*(.16+.14*rng())*(1-.82*t*t)
      const sy=y+f*h
      const k=sy<path[3][1]?2:3
      const u=(sy-path[k][1])/(path[k+1][1]-path[k][1])
      const sx=path[k][0]*(1-u)+path[k+1][0]*u
      const sz=path[k][2]*(1-u)+path[k+1][2]*u
      const ex=sx+cos(a)*d, ez=sz+sin(a)*d
      const ey=sy+h*(.058+.097*rng())*(1-.65*t)
      const height=(.22+.18*rng())*h*(1-.23*t)
      const span=w*(.54+.31*rng())*(1-.36*t*t)
      const reach=.15+.37*rng(),roll=(rng()-.5)*.55,light=(.75+.31*t)*(.78+.41*rng())
      // Generate the same canopy on both tiers. Skip small branches
      // after sampling so the next tree keeps its location and lean.
      if(low&&(thin?j%4!==0:j%3===1))continue
      if(!thin)this.stem([[sx,sy,sz,r*.44],[ex,ey,ez,r*.093]],bark)
      this.spray(ex,ey,ez,span,height,a,reach,roll,alder?17:16,tint,light,!low)
    }
  }

  willow(x,y,z,h,tint,rng,side,low,water,rootGround,leanScale=1) {
    const bark=[.87,.98,1.21]
    const radius=h*(.031+.012*rng())
    const lean=h*(.18+.11*rng())*leanScale
    const x1=x-side*lean*.21, y1=y+.19*h, z1=z+h*(rng()-.5)*.16
    const x2=x-side*lean*.57, y2=y+.39*h, z2=z1+h*(rng()-.5)*.22
    this.stem([[x,y-.07*h,z,1.54*radius],[x,y+.057*h,z,radius],
      [x1,y1,z1,.81*radius],[x2,y2,z2,.54*radius]],bark,low?6:8)
    const phase=rng()*2*PI
    if(rootGround)for(let i=0;i<5;i++){
      const a=phase+i*1.257
      const reach=radius*(3+4*rng())
      const tx=x+reach*cos(a), tz=z+reach*sin(a)
      const mx=(x+tx)*.5+radius*rng(), mz=(z+tz)*.5
      this.stem([[x,y+.09*h,z,.64*radius],[mx,rootGround(mx,mz),mz,.46*radius],
        [tx,rootGround(tx,tz)-.11,tz,.09*radius]],bark,4)
    }
    this.recordTree(x2,y+.93*h,z2,.42*h)
    const n=low ? 9:11
    for(let i=0;i<n;i++){
      const a=phase+i*2.4+(rng()-.5)*.88
      const along=cos(a), across=sin(a)
      const upper=i>n*.43
      const sx=upper ? x2:x1, sy=upper ? y2:y1, sz=upper ? z2:z1
      const reach=h*(upper? .16+.24*rng():.22+.31*rng())
      const tx=sx+along*reach-side*lean*.68
      const ty=sy+h*(upper? .17+.32*rng():.18+.19*rng())
      const tz=sz+across*reach
      const mx=sx+.42*(tx-sx)+across*.054*h
      const my=sy+.68*(ty-sy)
      const mz=sz+.42*(tz-sz)-along*.054*h
      const ex=tx+.32*(mx-tx), ey=ty+.13*(my-ty), ez=tz+.35*(mz-tz)
      this.stem([[sx,sy,sz,.37*radius],[mx,my,mz,.24*radius],
        [ex,ey,ez,.15*radius],[tx,ty,tz,.055*radius]],bark,low?3:4)
      const light=(upper? .94:.8)*(.79+.35*rng())
      this.spray(mx,my,mz,h*(.44+.22*rng()),h*(.26+.15*rng()),
        a+.68,.55,(rng()-.5)*.51,19,tint,light,true)
      // Shorter curtains on the shore side. Low, waterside leaders can
      // trail right down to the water before turning back up at the tip.
      for(let j=0;j<3;j++) {
        // Exposed branches fork to either side. The two long shoots
        // frame a shorter one at the crown of the arch.
        const fork=upper ? -side*(j===0?1.29:j===1?-1.43:.19)
                         : (j===0?.48:j===1?1.54:-1.01)
        const heading=a+fork+(rng()-.5)*.6
        const height=upper ? h*(.21+.36*rng()) :
          Math.min(h*.76,(ty-water)*(.52+.96*rng()))
        const ratio=j===2? .72:.0
        const w=h*(.21+.22*rng()), tilt=.087+.24*rng()
        const roll=.49*(rng()-.5), k=.86+.36*rng()
        if(!low || j<2 || i%2===0) {
          // The short, sheltered shoot at the fork leaves a gap between
          // the two long trailing sprays, exposing the branch behind it.
          const short=j===2
          this.spray(tx+(ex-tx)*ratio,ty+(ey-ty)*ratio,tz+(ez-tz)*ratio,
            short?w*.63:w,short?height*(.62+roll*.46):height,
            heading,tilt,roll,18,tint,light*k,true)
        }
      }
    }
  }

  pine(x,y,z,h, tint, rng, low,rootGround,lean=0,thin=false) {
    const open = rng() > 0.52
    // Old exposed pines have a thicker butt, a leader recovering towards
    // vertical and a broad crown with most live growth to leeward.
    const exposed = abs(lean)>.3
    const girth = h*(0.008+rng()*0.0065)*(exposed?1.54:1)
    const radius = h*(0.126+rng()*0.086)*(exposed?1.79:lean?1.21:1)
    const dx = ((rng()-0.5)*.102+lean)*h
    const dz = (rng()-0.5)*h*0.102
    const start = open ? 0.27+rng()*0.26 : 0.04+rng()*0.15
    const phase = rng()*PI*2
    const bark = [1.07,.99,.93]
    const sides = thin ? 3 : low ? 5 : 8
    const bowX=(rng()-.5)*girth*4, bowZ=(rng()-.5)*girth*4
    const sweep=exposed?.29*dx:0
    const axisX=f=>x+dx*f+(bowX+sweep)*sin(PI*f)
    const axisZ=f=>z+dz*f+bowZ*sin(PI*f)
    const spine=[]
    const ring = (f,r,v,c) => {
      if(f!==.42 || v)spine.push([axisX(f),y+h*f,axisZ(f),r*(f<.03?1.19:1.032)])
      const base = this.count
      for(let i=0;i<=sides;i++){
        const a = i*2*PI/sides + phase
        const lobe = r*(1+(f<0.03 ? 0.19*cos(3*a) : 0.032*cos(3*a)))
        this.point(axisX(f)+cos(a)*lobe, y+h*f, axisZ(f)+sin(a)*lobe,
          cos(a),0.11,sin(a), tiles[6],i/sides,v, bark,c,f*f*0.054)
        if (v > 0 && i > 0) {
          const p = base+i
          this.indices.push(p-1,p-sides-2,p, p,p-sides-2,p-sides-1)
        }
      }
    }
    ring(-0.038,girth*2.14,0,0.15)
    if(!thin)ring(0.042,girth,0.2,0.89)
    ring(0.42,girth*0.68,1,0.83)
    ring(0.42,girth*0.68,0,0.83)
    if(!thin)ring(0.716,girth*0.36,.61,0.68)
    ring(0.999,girth*0.017,1,0.89)
    this.recordStem(spine)
    this.recordTree(axisX(1),y+h,axisZ(1),radius)

    // Follow the actual bank slope, exposing the root flare of shore trees.
    if(rootGround && h>12) {
      for(let i=0;i<4;i++) {
        const a=phase+1.57*i
        const ax=cos(a),az=sin(a)
        const length=girth*(6+1.2*sin(phase+i))
        for(let j=0;j<3;j++) {
          const t=j*.5
          const bend=j===1 ? girth*.69*sin(3*a) : 0
          const rx=x+ax*t*length-az*bend,rz=z+az*t*length+ax*bend
          const ry=rootGround(rx,rz)
          const size=girth*(1-t*.98)
          const base=this.count
          for(let k=-1;k<=1;k++) {
            this.point(rx-az*size*k*.89,ry-.08+(k===0?size*(j===0?2.84:.96):0),rz+ax*size*k*.89,
              -az*k,.81,ax*k,tiles[6],.5+k*.24,t,bark,k===0? .82:.26,0)
          }
          if(j>0)for(let k=base;k<base+2;k++)this.indices.push(k-3,k-2,k,k-2,k+1,k)
        }
      }
    }

    // Preserve the thin leader even when the last bud is smaller than a pixel.
    const crown=thin?.15:lean? .57 : .74
    this.foliage(axisX(crown),y+h*crown,axisZ(crown),h*(thin?.419:lean? .405 : .324),
      h*(1.006-crown),phase,3,tint,axisX(1)-axisX(crown),axisZ(1)-axisZ(crown),.049,true,crown)

    // Broken lower limbs and sun-starved branch stubs below the live crown.
    for(let i=0;i<start*23;i++){
      const f=.045+rng()*(start+.04)
      const a=phase+i*2.4+rng()
      const ax=cos(a),az=sin(a)
      const length=girth*(1.6+rng()*5.8)
      const lift=length*(rng()-.54)*.77
      const r=girth*(.11+.14*rng())
      if(thin||low&&i%3===2)continue
      const base=this.count
      const oy=y+h*f
      const ox=axisX(f), oz=axisZ(f)
      this.recordStem([[ox+ax*girth*.53,oy,oz+az*girth*.53,r],
        [ox+ax*length,oy+lift,oz+az*length,.004]])
      for(let j=0;j<3;j++){
        const u=2*j*PI/3
        this.point(ox+ax*girth*.53-az*sin(u)*r,oy+cos(u)*r,oz+az*girth*.53+ax*sin(u)*r,
          -az*sin(u),cos(u),ax*sin(u),tiles[6],j*.5,0,bark,.54,0)
      }
      this.point(ox+ax*length,oy+lift,oz+az*length,ax,.35,az,tiles[6],.5,.3,bark,.96,.004)
      this.indices.push(base,base+1,base+3,base+1,base+2,base+3,base+2,base,base+3)
    }

    // Each limb is one continuous twisting ribbon. Its centreline droops
    // under the needle weight, curving up toward the light at the bud.
    const count = floor(77*(1.08-start*.96)*(lean?1.23:1))
    const fullness = open ? .49 : .79
    const tilt=(rng()-.55)*.36
    for(let i=0;i<count;i++) {
      const t = (i+rng()*.95)/count
      const f = start+(0.994-start)*t
      const angle = phase+i*2.39996+rng()*1.2
      const ax=cos(angle), az=sin(angle)
      const band = 1+.15*sin(phase+t*23)+.12*sin(phase+angle+t*6)
      const exposure=exposed ? .91+lean*ax : lean ? .71+.29*smooth(.03,.38,t) : 1
      const length = radius*band*(.72+.53*rng())*(1-t)**fullness*exposure+.19
      const pitch = (rng()-.5)*.49 + .36*t - .093 + tilt*(1-t)
      const tile = tiles[t>.76 ? 8 : rng()<.37 ? 9 : rng()<.44 ? 8:7]
      const light = (.64+.53*t)*(.78+rng()*.44)
      const roll = (rng()-.5)*2.21
      const twist = (rng()-.5)*1.52
      const bend = (rng()-.5)*.45, sag=.07+.14*rng()
      // The distant crown card covers the shortened trunk. The nearby
      // stand retains three quarters of the full twisting ribbons.
      if(thin||low&&i%4===1)continue
      for(let j=0;j<=2;j++) {
        const u=j*.5, arch=j===1 ? 1:0
        const d=length*u-girth*(1-f)*.32
        const spread=length*(j===0? .22:j===1? .39:.32)
        const a=roll+twist*u
        for(const side of [-1,1]) {
          const wing=side*spread
          const tx = sin(a)*wing+arch*bend*length
          const ty = cos(a)*wing-arch*sag*length
          const offset = side*.49*sin(a)
          this.point(axisX(f)+ax*d-az*tx, y+h*f+pitch*d+ty,
            axisZ(f)+az*d+ax*tx,
            ax*.61-az*offset,.79+side*.35*cos(a),az*.61+ax*offset,
            tile,u,(side+1)/2,tint,light*(.41+.94*u),f*f*.042+u*.037)
        }
        if(j>0)this.quad()
      }
      // A secondary shoot forks out of the elbow of longer boughs.
      // This also keeps a fine silhouette when the parent turns edge-on.
      if(length>1.64 && i%3===0) {
        const a=angle+(i%2 ? -.74 : .69)
        const tx=axisX(f)+length*(ax*.5-az*bend)
        const tz=axisZ(f)+length*(az*.5+ax*bend)
        const ty=y+h*f+length*(pitch*.5-sag)
        const dx=cos(a), dz=sin(a)
        for(let j=0;j<2;j++)for(const side of [-1,1]) {
          const d=j*length*.47
          const fan=length*(.14+.065*j)*side
          this.point(tx+dx*d-dz*fan*cos(roll),ty+d*(.21+.34*t)+fan*sin(roll),
            tz+dz*d+dx*fan*cos(roll),dx*.72,.7+side*.25,dz*.72,
            tiles[8],j,(side+1)*.5,tint,light*(.62+.46*j),.02+.036*j)
        }
        this.quad()
      }
    }
  }
}

function canopyMaterial(renderer, elapsed, low, sunDepth, blades=false,manager) {
  const map = blades?null:new THREE.TextureLoader(manager).load(low?smallAtlas:atlasURL, () => {
    // Only the first loaded frame needs to refresh static needle shadows.
    renderer.shadowMap.needsUpdate = true
  })
  if(map){
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy=low?1:2
  }
  const material = new THREE.MeshLambertMaterial({
    map, side: THREE.DoubleSide, vertexColors: true, alphaTest: blades ? 0 : low ? .29 : .22,
    alphaToCoverage: !low&&!blades,
  })
  material.onBeforeCompile = shader => {
    shader.uniforms.uGustTime = elapsed
    softenSun(shader,sunDepth,low)
    shader.vertexShader = 'attribute float flutter, billboard; uniform float uGustTime;\n' +
      shader.vertexShader.replace('#include <fog_vertex>',ridgeFogVertex)
      .replace('#include <begin_vertex>', `
      #include <begin_vertex>
      // Rotate low-detail single-plane trees around their own trunks so
      // they retain a full silhouette as the camera crosses the valley.
      if (billboard != 0.) {
        vec2 axis = position.xz - normalize(normal.xz) * abs(billboard);
        vec2 toward = normalize(cameraPosition.xz - axis);
        transformed.xz = axis + billboard * vec2(toward.y, -toward.x);
      }
      float breeze = sin(position.z * 0.23 + position.x * 0.21 - uGustTime * 1.48);
      float ripple = sin(position.y * 1.41 + position.x * 2.17 - uGustTime * 3.83);
      float gust = .68 + .29 * sin(.06*position.z + .14*position.x - .64*uGustTime);
      transformed.xz += flutter * vec2(breeze + ripple * .35, ripple * .44) * gust;
    `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', `
        #include <normal_fragment_begin>
        normal *= faceDirection;
      `)
    if(blades)return
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        // Let tiny crowns merge to a filtered silhouette while retaining
        // the individual lobes of trees close to the camera.
        bool shrub = (vMapUv.x > .75 && vMapUv.y > .4 && vMapUv.y < .6) || vMapUv.y < .2;
        bool herb = vMapUv.y > .2 && vMapUv.y < .4;
        bool needles = vMapUv.y > .4 && vMapUv.y < .6 && vMapUv.x < .75;
        bool crown = vMapUv.y>.6 && vMapUv.x<.9375;
        float distanceFade=smoothstep(33.,120.,length(vViewPosition));
        float bias=mix(shrub || herb ? -.42 : -.26,crown ? .19 : .1,distanceFade);
        diffuseColor *= texture2D(map, vMapUv, bias);
        bool foliage = vMapUv.x < .9375 || vMapUv.y < .6;
        vec3 panel = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float facing = abs(dot(panel, normalize(vViewPosition)));
        if (foliage) {
          // Mip averages include transparent black between the leaves.
          // Restore some radiance at partially covered silhouette pixels.
          diffuseColor.rgb *= inversesqrt(max(.34,diffuseColor.a+distanceFade*.18));
          if(crown) diffuseColor.a *= 1.+.11*distanceFade;
          if(herb) diffuseColor.a *= 1.18;
          diffuseColor.a *= needles ? smoothstep(.035,.23,facing) : smoothstep(.1,.39,facing);
        }
      `)
      .replace('#include <opaque_fragment>', `
        // Forward scattering through thin leaves and the fine outer needles.
        // directLight.color includes the directional shadow visibility.
        #if NUM_DIR_LIGHTS > 0
          if(foliage) {
            float back = max(0.,dot(-geometryViewDir,directLight.direction));
            float glint = pow(back, 5.)*(.32+.68*(1.-abs(dot(geometryNormal,geometryViewDir))));
            // Only exposed outer sprays transmit full backlight. At a
            // distance the shaded interior accounts for most of a crown.
            if(crown) {
              glint *= .79-.54*distanceFade;
              outgoingLight -= reflectedLight.directDiffuse*(.09+.28*distanceFade);
            }
            outgoingLight += reflectedLight.indirectDiffuse*(shrub? .32:.19);
            outgoingLight += diffuseColor.rgb * directLight.color * vec3(.365,.35,.261)*glint;
            // The cuticle reflects broad spectrum sky light, particularly
            // at the sunward edge of a bough. Ease the yellow cast there.
            float luma=dot(outgoingLight,vec3(.21,.72,.07));
            outgoingLight=mix(outgoingLight,vec3(luma),.038+.098*smoothstep(.115,.44,luma));
          }
        #endif
        #include <opaque_fragment>
      `)
  }
  return material
}

// Bind only bank cells that have actually subsided. A broad fan can bridge
// the cut even with both roots buried. Over a triangle the vertical change
// is linear, so its maximum along that root is at one of the clipped ends.
function cutRoots(details,bed,surfaceAt){
  const {position:p,grain}=bed.attributes
  let cols=1,version=-1
  while(cols<p.count&&p.getZ(cols)===p.getZ(0))cols++
  const bound=new Set(),strips=[]
  function weight(hit,k){
    return (k===hit.left?hit.t:k===hit.right?1-hit.t:0)+
      (k===hit.row+1?hit.u:k===hit.row?-hit.u:0)
  }
  function trace(strip,i,k){
    if(strip.roots?.has(i))return
    const g=strip.mesh.geometry,{position:pos,billboard}=g.attributes
    const y=[0,1,2,3].map(j=>pos.getY(i+j)),feet=[]
    const x=pos.getX(i),z=pos.getZ(i),dx=pos.getX(i+1)-x,dz=pos.getZ(i+1)-z
    const col=k%cols
    function point(t){
      const a={}
      const ground=surfaceAt(x+t*dx,z+t*dz,a)
      a.gap=y[0]*(1-t)+y[1]*t-ground+.003 // Keep 3 mm of cover.
      a.k=a.right-a.right%cols+col
      a.lower=weight(a,a.k)
      a.upper=weight(a,a.k+cols)
      feet.push(a)
    }
    function cross(a,b){
      const xx=p.getX(a)-x,zz=p.getZ(a)-z
      const u=p.getX(b)-p.getX(a),v=p.getZ(b)-p.getZ(a),det=dx*v-dz*u
      if(!det)return
      const t=(xx*v-zz*u)/det,s=(xx*dz-zz*dx)/det
      if(t>0&&t<1&&s>=0&&s<=1)point(t)
    }
    // Distant cards rotate about a central stem. Fixed fans may
    // cross several triangles, including the mobile underwater toe.
    if(billboard.getX(i))point(.5)
    else{
      point(0);point(1)
      const xmin=Math.min(x,x+dx),xmax=Math.max(x,x+dx)
      while(p.getZ(k)>Math.min(z,z+dz))k-=cols
      for(;p.getZ(k)<=Math.max(z,z+dz);k+=cols){
        let a=k
        while(p.getX(a)>xmin||p.getX(a+cols)>xmin)a--
        for(;p.getX(a)<=xmax||p.getX(a+cols)<=xmax;a++){
          cross(a,a+1);cross(a,a+cols);cross(a+1,a+cols)
        }
      }
    }
    if(!strip.roots){
      strip.roots=new Map()
      strip.radius=g.boundingSphere.radius
      strips.push(strip)
    }
    strip.roots.set(i,{i,y,feet,drop:0})
  }
  function bind(k){
    const end=k+cols,lo=p.getZ(k),hi=p.getZ(end)
    const xmin=Math.min(p.getX(k-1),p.getX(end-1)),xmax=Math.max(p.getX(k+1),p.getX(end+1))
    // Half a 42 m strip plus the reach of the widest fan.
    for(const strip of details){
      if(strip.z<lo-23||strip.z>hi+23)continue
      const g=strip.mesh.geometry,pos=g.attributes.position,last=g.userData.bankGrass??pos.count
      for(let i=0;i<last;i+=4){
        const z=pos.getZ(i),w=pos.getZ(i+1)
        if(z<lo&&w<lo||z>hi&&w>hi)continue
        const a=pos.getX(i),b=pos.getX(i+1)
        if(a<xmin&&b<xmin||a>xmax&&b>xmax)continue
        trace(strip,i,k)
      }
    }
  }
  return function settle(vertices){
    const next=vertices?grain.version:-1
    if(next===version)return
    version=next
    // An indexed vertex touches the two cells bracketing its row.
    // Neighbouring vertices share a cell, even across successive cuts.
    if(vertices)for(const k of vertices){
      if(grain.getW(k)>=0||bound.has(k))continue
      if(!bound.has(k-cols))bind(k-cols)
      if(!bound.has(k+cols))bind(k)
      bound.add(k)
    }
    for(const strip of strips){
      const g=strip.mesh.geometry,pos=g.attributes.position
      let first=pos.count,end=0,maxDrop=0
      for(const fan of strip.roots.values()){
        // Only settle fans supported by eroding soil. Preserve their
        // burial even where an end overhangs a freshly scoured toe.
        let bank=0,needed=0
        if(vertices)for(const a of fan.feet){
          bank=Math.max(bank,-grain.getW(a.k)*a.lower-grain.getW(a.k+cols)*a.upper)
          const shift=a.t*grain.getW(a.left)+(1-a.t)*grain.getW(a.right)+
            a.u*(grain.getW(a.row+1)-grain.getW(a.row))
          needed=Math.max(needed,a.gap-shift)
        }
        const drop=bank>1e-8?Math.max(bank,needed):0
        maxDrop=Math.max(maxDrop,drop)
        if(fan.drop===drop)continue
        fan.drop=drop
        for(let j=0;j<4;j++)pos.setY(fan.i+j,fan.y[j]-drop)
        first=Math.min(first,fan.i)
        end=Math.max(end,fan.i+4)
      }
      if(first>=end)continue
      g.boundingSphere.radius=strip.radius+maxDrop
      g.userData.rootDrop=maxDrop
      // Retain a pending range when neither eye saw the last change.
      const pending=pos.updateRanges[0]
      if(pending){
        const top=Math.max(3*end,pending.start+pending.count)
        pending.start=Math.min(3*first,pending.start)
        pending.count=top-pending.start
      }else pos.addUpdateRange(3*first,3*(end-first))
      pos.needsUpdate=true
    }
  }
}

export function createForest({scene,camera,renderer,landscape,low,sunDepth,sim,assets},spatial=true) {
  const group = new THREE.Group()
  group.name = 'Riparian forest'
  scene.add(group)
  const elapsed = { value:0 }
  const material = canopyMaterial(renderer,elapsed,low,sunDepth,false,assets)
  const surfaceAt=terrainSampler(landscape?.bedGeo)
  const patches = new Map(), understory = new Map()
  // On the steep outside cut, long grass cards intersect the bank in a
  // straight edge. Sweep individual leaves out of small contour-aligned
  // tussocks. Each rigid stem follows the same triangle as its root.
  const fringe=new Patch(),feet=[]
  function sedge(x,z,h,heads){
    const r=rand(floor(72103*x+39731*z))
    const dx=surfaceAt(x+.04,z)-surfaceAt(x-.04,z)
    const dz=surfaceAt(x,z+.04)-surfaceAt(x,z-.04)
    const a=Math.atan2(dx,-dz),tx=cos(a),tz=sin(a)
    // Growth, lodging and old straw vary between adjacent clumps.
    const vary=rand(floor(249*x-33*z)),age=vary(),groundLean=.16+.2*vary()
    const size=Math.min(.51,(.16+.37*h)*(.73+.39*age))
    const fullness=.53+.62*vary(),rake=.83*(vary()-.5),straw=.08+.24*vary()
    const count=floor((low?48:73)*fullness)
    landscape?.maps?.inletContacts?.bank?.push([x,z,.026+.19*size,.023+.36*size,.39+.16*fullness])
    for(let i=0;i<count;i++){
      // Two outer leaves arch down the bank. A broken blade keeps
      // a little width at its dry end, unlike a pointed green leaf.
      const arch=i<2
      const radius=Math.sqrt(r()),angle=arch?(i?.35:PI-.27):2*PI*r()
      const across=sin(angle)*radius*size*.119,along=cos(angle)*radius*size*.27
      const u=x+tx*along-tz*across,v=z+tz*along+tx*across
      const foot={shift:0}
      const root=surfaceAt(u,v,foot)-.024
      feet.push(foot)
      const heading=angle+a+(arch?.19:.68)*(r()-.5)
      const ux=cos(heading),uz=sin(heading)
      const ripe=heads&&i%17===3,dry=!ripe&&r()<straw+.11*radius
      const broken=!ripe&&!arch&&(i%11===4||dry&&radius>.74)
      const length=size*(.77+.47*r()-.34*radius*radius)*(ripe?1.17:broken?.78:1)
      const curl=ripe?.14:.74*radius*radius+.37*r()+(dry?.33:.01)
      const span=arch?size*(.76+.25*r()):length*(ripe?.36:.13+.85*radius+.24*r())
      const half=ripe?.0028:.0036+.0045*r(),twist=(r()-.5)*2
      const shade=.72+.57*r()
      const tint=dry?[.29,.215,.091]:[.115+.093*r(),.191+.126*r(),.049+.061*r()]
      for(let k=0;k<5;k++){
        const t=k===4?1:k===3?.83:k*.29,reach=span*t*(.32+.68*t)
        const lean=length*t*(1.32-.39*radius)
        const px=u+reach*ux+lean*(tx*rake-tz*groundLean)
        const pz=v+reach*uz+lean*(tz*rake+tx*groundLean)
        const bent=arch?t*(.87-1.13*t):t*(1.18-curl*t*t)-(broken&&k===4?.16:0)
        const y=root+length*bent
        const turn=heading+twist*t,width=ripe&&k===3?.006:half*(1-(broken?.77:.94)*t*t)
        const light=shade*(.23+1.26*t)
        const hue=ripe&&k>2?[.42,.316,.146]:broken&&k>2?[.264,.131,.038]:tint
        for(const s of [-1,1])fringe.point(px-s*width*sin(turn),y,pz+s*width*cos(turn),
          .43*ux-.26*s*uz-.17,.55+.74*t,.43*uz+.26*s*ux,tiles[11],.5,.5,
          hue,light,length*.081*t*t)
        if(k)fringe.quad()
      }
    }
  }
  function tuftPair(batch,x,y,z,w,h,angle,tile,tint,margin){
    // Plant this steep bank along contours. Keep the same deterministic
    // sites in the high-flow study and in free navigation.
    if(z> -4.5 && z<2.5 && x>center(z) && margin<1.85){
      if(z> -2.6 && z<1 && margin<.92){
        sedge(x,z,h,tile===12)
        return
      }
      const a=Math.atan2(surfaceAt(x+.04,z)-surfaceAt(x-.04,z),
        surfaceAt(x,z-.04)-surfaceAt(x,z+.04))
      batch.tuft(x,y,z,w*.58,h*.73,a,tile,tint,.15*h,surfaceAt,.03)
      batch.tuft(x,y,z,w*.46,h*.48,a+.86,tile===12?11:tile,tint,.19*h,surfaceAt,.03)
      return
    }
    // At the flaring inlet, trace the taller fan along the bank.
    if(z>157 && z<210 && margin<1.65){
      const side=x<center(z) ? -1 : 1
      const slope=center(z+.5)-center(z-.5)+side*(width(z+.5)-width(z-.5))
      if(abs(slope)>.68){
        // Project the lowest clumps down to the toe along the local
        // shore normal (1,-slope). Keep flowers on higher ground.
        if(margin<.71 && tile!==13){
          const toe=-.07+.08*sin(angle)
          const dx=side*(toe-margin)*(1-smooth(.28,.71,margin))/(1+slope*slope)
          const tx=x+dx,tz=z-slope*dx,ty=surfaceAt(tx,tz)
          if(!blocked(tx,ty,tz,0)){x=tx;y=ty;z=tz}
        }
        const yaw=Math.atan2(1,slope)+(side<0 ? PI : 0)+.48*sin(angle)
        const turn=sin(angle*2)<0 ? -1 : 1
        batch.tuft(x,y,z,w*.8,h,yaw,tile,tint,h*(.31+.14*cos(angle)),surfaceAt,.018,true)
        batch.tuft(x,y,z,w*.54,h*.81,yaw+turn*(1.19+.28*cos(angle)),
          tile===12||tile===13 ? 11 : tile,tint,h*(.14+.085*cos(angle)),surfaceAt,.09,true)
        return
      }
    }
    batch.tuft(x,y,z,w,h,angle,tile,tint,.32*h,surfaceAt)
    batch.tuft(x,y,z,w*1.32,h*.81,angle+2.23,tile===13?11:tile,tint,.46*h,surfaceAt)
  }
  // Index the same tapered stem segments used to build the bark. No
  // mesh raycasts on a moving camera, and leaves stay permeable.
  // Crown centres for directions outside the underwater camera image.
  // No branch planes or per-frame animation data are needed there.
  const crowns=[]
  function recordTree(x,y,z,r){
    if(z>74||z<51&&z>-110&&abs(x)<80)crowns.push(x,y,z,r)
  }
  const trunks=new Map()
  function recordStem(path) {
    for(let i=1;i<path.length;i++){
      const [x,y,z,r]=path[i-1], [tx,ty,tz,tr]=path[i]
      if(Math.max(z,tz)<-114 || Math.min(z,tz)>248 || abs(x-center(z))>42)continue
      const u=tx-x,v=ty-y,w=tz-z, inv=1/(u*u+v*v+w*w)
      const segment={x,y,z,r,u,v,w,dr:tr-r,inv}
      const pad=Math.max(r,tr)+.45
      for(let a=floor((Math.min(x,tx)-pad)/4);a<=floor((Math.max(x,tx)+pad)/4);a++)
        for(let b=floor((Math.min(z,tz)-pad)/4);b<=floor((Math.max(z,tz)+pad)/4);b++){
          const key=b*128+a
          if(!trunks.has(key))trunks.set(key,[])
          trunks.get(key).push(segment)
        }
    }
  }
  function trunkAt(x,y,z) {
    const nearby=trunks.get(floor(z/4)*128+floor(x/4))
    if(!nearby)return false
    for(const a of nearby){
      const dx=x-a.x,dy=y-a.y,dz=z-a.z
      const t=Math.max(0,Math.min(1,(dx*a.u+dy*a.v+dz*a.w)*a.inv))
      if((dx-t*a.u)**2+(dy-t*a.v)**2+(dz-t*a.w)**2 < (a.r+t*a.dr+.42)**2)return true
    }
    return false
  }
  function patch(x,z) {
    const key = floor(z/71)*100 + floor(x/100)
    if(!patches.has(key)) patches.set(key,new Patch(recordStem,recordTree))
    return patches.get(key)
  }

  // Index the talus once to keep tree bases off exposed boulders.
  const bins = new Map()
  for(const r of rocks) {
    const m = Math.max(r.rx,r.rz)+0.35
    for(let k=floor((r.z-m)/6);k<=floor((r.z+m)/6);k++) {
      if(!bins.has(k)) bins.set(k,[])
      bins.get(k).push(r)
    }
  }
  function blocked(x,y,z,pad) {
    return bins.get(floor(z/6))?.some(r =>
      y < r.y + r.ry*0.86 && abs(x-r.x)<r.rx+pad && abs(z-r.z)<r.rz+pad &&
        ((x-r.x)/(r.rx+pad))**2 + ((z-r.z)/(r.rz+pad))**2 < 1.02)
  }

  const pick = rand(1437), shape = rand(5327), thinning=rand(9546)
  for(const side of [-1,1]) {
    for(let row=ZMIN-92;row<ZMAX+70;row+=4.15) {
      for(let col=0;col<150;col+=col<42 ? 4.45 : 7.5) {
        const z=row+pick()*3.92
        const distance=col+1.32+pick()*3.58
        const x=center(z)+side*(width(z)+distance)
        const vigor=noise(x*0.076,z*0.076)
        if(pick()>(col>40 ? 0.57 : 0.72)+0.39*vigor) continue
        const surface=ground(x,z)
        if(blocked(x,surface,z,0.29) || abs(ground(x,z+1)-surface)>1.5 || abs(ground(x+1,z)-surface)>1.4) continue
        const y=surfaceAt(x,z)
        const h=(8.5+pick()*16.5+4.2*vigor)*(pick()<0.12 ? 0.51 : 1)
        const shade = (.82+.45*pick())*(col<22 ? 1.05 : .94)
        const warm=smooth(-.34,.46,noise(x*.061,z*.081))
        const tint = [shade*(.75+warm*.47+pick()*.24),shade*(.92+pick()*.19),shade*(.73+pick()*.32-.16*warm)]
        const batch=patch(x,z)
        if(distance<16 && row>-137 && row<214) {
          batch.pine(x,y-0.12,z,h,tint,shape,low,distance<4.4 ? surfaceAt : null,0,low&&distance>=11)
        } else {
          const angle=shape()*PI
          const w=h*(0.29+shape()*0.19)
          let tile=floor(shape()*5)
          const leanX=(shape()-0.5)*h*0.066, leanZ=(shape()-0.5)*h*0.066
          let reach=1
          if(distance>24 || z>213){
            const stand=noise(.031*x+38,.039*z)
            const clearing=smooth(.24,.72,stand)
            if(thinning()<.73*clearing+(distance>73 ? .21:0))continue
            reach=(1.-.54*clearing)*(.97-.24*stand)
            if(noise(.031*x,.034*z)>.24){
              tile=thinning()<.5 ? 0:3
              tint[0]*=.78
              tint[1]*=.88
              tint[2]*=1.32
            }
          }
          batch.foliage(x,y-h*.052,z,w*reach,h*reach,angle,tile,tint,leanX,leanZ,.061,true)
        }
      }
    }
  }
  // On the far banks, successive stands of ponderosa, fir, cottonwood
  // and aspen wrap around the two rocky headlands. Leave the low centre
  // of the inlet open so a second layer of trees is visible behind it.
  const fir=0,pine=1,cottonwood=2,aspen=3
  const hues=[[.58,.82,1.06],[.92,.97,.76],[.52,.79,.78],[1.03,1.02,.65]]
  // Give the headwaters their own stream so changes at the outlet
  // never rearrange the stand above the waterfall.
  const lakeTrees=rand(11276),headwaterTrees=rand(2043385462)
  // centre, radii, mature height, population, dominant species
  for(const [cx,cz,rx,rz,maximum,count,dominant] of [
    [-67,294,27,17,24,47,fir],[-76,278,22,9,12,24,cottonwood],
    [-42,310,14,14,32,21,pine],[-34,287,17,12,13,28,cottonwood],
    [-22,303,13,14,9,15,aspen],[-18,336,26,13,19,25,fir],
    [1,325,12,14,7,10,cottonwood],[22,343,21,13,13,19,fir],
    [16,331,17,13,17,21,pine],[40,314,15,8,9,20,cottonwood],
    [50,326,20,17,25,31,fir],[62,299,26,11,17,30,aspen],
    [78,315,18,15,24,27,pine],[84,285,13,14,12,17,cottonwood],
    [1,-264,31,21,19,48,pine],[-9,-243,21,11,13,24,cottonwood],
  ]) {
    const woods=cz>0?lakeTrees:headwaterTrees
    const shade=.78+.26*woods()
    for(let i=0;i<count;i++) {
      const a=woods()*PI*2, r=Math.sqrt(woods())
      const x=cx+r*rx*cos(a), z=cz+r*rz*sin(a)
      const y=surfaceAt(x,z)
      if(y<level(z)+0.28) continue
      const kind=woods()<.81?dominant:floor(woods()*4)
      const gain=shade*(.74+woods()*.44)
      const tint=hues[kind].map(c=>c*gain)
      const tile=kind===fir ? (woods()<.61?0:3) : kind===pine ? [1,2,4][floor(3*woods())]:5
      // On the gravel fan only pioneer trees take hold. Keep mature
      // timber on the flanks, with a ragged outline towards the valley.
      const gully=abs(x-19-.19*(z-300)+6.4*noise(x*.063,z*.087))
      const opening=smooth(274,292,z)*(1.-smooth(12,45,gully))
      // Cottonwoods beneath mature conifers stay under the top canopy.
      const reach=z>270 && kind===cottonwood && dominant<=pine ? .61:1
      const h=maximum*reach*(.59+.62*woods())*(1.07-.38*r*r)*(1.-.69*opening)
      const w=h*([.35,.51,.88,.52][kind])*(.83+.42*woods())
      tint[0]*=1.+.46*opening
      tint[1]*=1.+.33*opening
      patch(x,z).foliage(x,y-h*.044,z,w,h,woods()*PI,
        tile,tint,(woods()-.5)*h*.15,(woods()-.5)*h*.09,.048,true)
    }
  }
  // Low cover follows the water's edge up the far inlet. Seed thickets
  // around a common parent with occasional gaps for the gravel beaches.
  const thicket=rand(36352)
  for(let x=-87;x<=87;x+=2.6+3*thicket()){
    let z=268
    while(z<317 && surfaceAt(x,z)<level(z)+.47)z+=1.1
    const h0=2.1+2.4*thicket()
    const tint=thicket()<.38?[.48,.66,.72]:[.69,.72,.55]
    for(let i=0;i<14;i++){
      const xx=x+(thicket()-.5)*12, zz=z+thicket()**1.56*16-2
      const y=surfaceAt(xx,zz)
      if(y<level(zz)+.19 || noise(xx*.113,zz*.09)<-.26)continue
      const h=h0*(.38+.87*thicket()),a=thicket()*2*PI
      patch(xx,zz).foliage(xx,y-.14*h,zz,h*(1.46+.51*thicket()),h,a,
        i%5===0?16:17,tint,cos(a)*h*.27,sin(a)*h*.27,.037,true)
    }
  }
  // Clonal stands on damp terraces. Members of each stand share a crown
  // colour but grow at different rates and bend toward the open water.
  const grove=rand(71831)
  for(const side of [-1,1]) {
    const stands=side<0?[-12,32,65,116,177,-101,152,192]:[-22,-3,54,-89,99,113,153,186]
    for(let j=0;j<41;j++) {
      const z0=stands[j] ?? ZMIN+18+grove()*(ZMAX-ZMIN-31)
      const distance=1.6+grove()*(j<stands.length?4:17)
      const gold=grove()**2
      const alder=grove()<.58
      const size=5.6+grove()*9.3
      const count=floor(4+grove()*6)
      for(let k=0;k<count;k++) {
        const z=z0+(grove()-.5)*13
        const d=Math.max(.97,distance+(grove()-.5)*7)
        const x=center(z)+side*(width(z)+d)
        const y=surfaceAt(x,z)
        if(blocked(x,y,z,.25) || abs(ground(x,z+.65)-y)>.7)continue
        const h=size*(.47+grove()*.64), w=h*((alder? .62:.39)+grove()*.25)
        const tint=[.73+gold*.53,.89+grove()*.21,.79+grove()*.27]
        const batch=patch(x,z)
        if(d<7.6 && z>-134 && z<217) {
          batch.broadleaf(x,y-.079,z,h,w,tint,shape,side,low,alder,low&&d>=5.3)
        } else {
          const leanX=h*((grove()-.5)*.28-side*.087), leanZ=h*(grove()-.5)*.25
          batch.foliage(x,y-h*.048,z,w,h,grove()*PI,5,
            tint,leanX,leanZ,.086,true)
        }
      }
    }
  }
  // Willow and young broadleaf clumps give way to low sedges at the water.
  const r=rand(3025)
  const bank=rand(923)
  for(const side of [-1,1]) {
    // Larger willows bend out over the quieter shallows. Stagger the
    // leading shoots so their sprays drape toward the surface.
    const willows=side<0 ? [-132,-94,-64,-24,-2,34,53,87,113,139,153,178,203]
      : [-108,-53,-16,6,25,61,73,98,126,145,181,207]
    for(const z0 of willows) {
      let height=3.5+bank()*3.37
      if(z0===178)height=4.86
      if(z0===-16)height=3.69
      if(z0===-2)height=6.19
      for(let k=0;k<9;k++) {
        const z=z0+(bank()-.5)*k*.68
        const distance=.74+bank()*.79
        const x=center(z)+side*(width(z)+distance)
        const y=surfaceAt(x,z)
        if(blocked(x,y,z,.17) || y-level(z)<.07 || abs(ground(x,z+.55)-y)>.71)continue
        const tint=[.72+bank()*.42,.94+bank()*.13,.79+bank()*.31]
        const form=rand(1167+z0*701)
        if(z0===61){
          // The low willow outside the bend leans back toward the gravel shelf.
          patch(x,z).willow(x,y,z,height*.71,[.72,.85,.73],form,side,low,level(z),surfaceAt,-.28)
        }else if([-24,-16,25,53,87,139,181].includes(z0)){
          // Fast water favours compact regrowth on the exposed shore.
          for(let j=0;j<6;j++) {
            const a=j*2.4, h=height*(.23+.32*form())
            patch(x,z).spray(x,y-.21,z,h*1.36,h,a,.44,.33*form(),17,
              [.68,.81,.85],.69+form()*.31,!low)
          }
        }else if([-108,34,98,145,203].includes(z0)){
          patch(x,z).broadleaf(x,y-.14,z,height*1.17,height,
            [.97,.94,.74],form,side,low,z0!==34)
        }else{
          patch(x,z).willow(x,y,z,height,tint,form,side,low,level(z),surfaceAt)
        }
        break
      }
    }
    for(let i=0;i<1400;i++) {
      const z=ZMIN+r()*(ZMAX-ZMIN)
      const distance=0.61+22*r()**1.66
      const x=center(z)+side*(width(z)+distance)
      const y=surfaceAt(x,z)
      if(blocked(x,y,z,0) || abs(ground(x,z+0.42)-y)>0.69) continue
      const lush=.77+.4*noise(x*.21,z*.25)
      const h=(.63+(distance>1.9 ? 3.3 : 1.15)*r()**2)*lush
      const gold=smooth(0.02,0.6,noise(x*.12,z*.15))
      const hue=r(), tint=[0.66+0.33*hue+gold*.72,0.81+gold*0.11,0.76+0.37*r()]
      const angle=r()*2*PI, w=h*(1.09+r()*0.79)
      const batch=patch(x,z)
      if(distance<6.4 && z>-143 && z<212 && h>.76) {
        for(let k=0;k<3;k++) {
          const a=angle+k*2.24
          batch.spray(x,y-.12*h,z,w*.81,h*(k===0?1:.64+.24*r()),a,
            .28+r()*.46,.56*(r()-.5),distance<3.5?19:k===2?16:17,tint,1.)
        }
      } else {
        batch.foliage(x,y-.11*h,z,w,h,angle,
          distance<3.5 || r()<.55 ? 15 : 10,tint,cos(angle)*h*.3,sin(angle)*h*.29,0.045,true)
      }
    }
    for(let i=0;i<(low ? 6800 : 11200);i++) {
      const z=ZMIN+r()*(ZMAX-ZMIN)
      const distance=0.21+10*r()**1.72
      const x=center(z)+side*(width(z)+distance), y=surfaceAt(x,z)
      if(y-level(z)<0.042 || blocked(x,y,z,0) || abs(ground(x,z+0.25)-y)>0.44) continue
      const lush = noise(x*0.38,z*0.38)
      if(lush< -0.54) continue
      const sedge=distance<1.6 && lush>.21 && noise(.71*x,.71*z)>-.17
      const tile = lush>.48 && r()<.21 ? 13 : distance>1.7 && r()<.28 ? 14 :
        sedge || r()<.17 ? 12 : 11
      const tint=[.91-.21*lush,.98,.79]
      const h=(.2+.57*r()+.21*lush)*(sedge?1.39:1)
      const angle=r()*2*PI, w=h*(1.44+r()*.73)
      const band=floor(z/42)
      if(!understory.has(band)) understory.set(band,new Patch(recordStem,recordTree))
      const batch=understory.get(band)
      if(distance>4.3 || z< -130 || z>214){
        batch.foliage(x,y-h*.12,z,w,h,angle,tile,tint,0,0,.06*h,true)
      }else if(z>=bankStart+.5&&z<=bankEnd-.5&&y-level(z)<.625){
        // Keep the low plants in a contiguous suffix of their existing
        // patch. Their draw count, source texture and gusts stay unchanged.
        batch.grass??=[]
        batch.grass.push({x,y,z,w,h,angle,tile,tint})
      }else tuftPair(batch,x,y,z,w,h,angle,tile,tint,distance)
    }
  }
  const islandRand=rand(4289)
  const islandBase=landscape?.islandAt??((x,z)=>level(z)+isletHeight(x,z))
  // Wind-swept pines root in cracks on the exposed shoulders. The small
  // rock at x=12 has no topsoil and remains bare.
  for(const [x,z,h,lean,tint=[.78,.91,.87]] of [
    [29,266.8,15.3,-.335,[.48,.66,.68]],
    [24,266,8.35,-.39,[.68,.83,.74]],
    [32.65,267,10.8,.147,[.85,.83,.63]],
    [-47,266,8.8,-.29],[49,268,9.75,-.2],[53,271,16.9,.13],
    [50,272,12.1,-.22],[56,269,9.9,.21],
  ]) {
    if(isletHeight(x,z)<.5)continue
    patch(x,z).pine(x,islandBase(x,z)-.25,z,h,tint,islandRand,low,islandBase,lean)
  }
  // An understorey of young firs fills in the lee of the exposed leaders.
  for(const [x,z,h,w,lean,tile] of [[28.6,268.4,9.4,3.9,-.87,3],[25.3,267.4,4.2,2.1,-.71,0],
    [30.8,265,5.9,2.47,-.2,4],[33.6,268,5.41,2.85,.54,1],[23.9,268,3.74,1.81,-.54,0]]) {
    if(isletHeight(x,z)>.5)patch(x,z).foliage(x,islandBase(x,z)-.42,z,w,h,.29*tile+.14,
      tile,tile<2?[.66,.74,.55]:[.47,.61,.65],lean,.14,.04,true)
  }
  for(const [x,z,rx,rz] of islets) {
    if(x===12)continue
    const lush=x===51
    for(let i=0;i<(lush?29:22);i++){
      const a=PI*islandRand()*2,d=.94*Math.sqrt(islandRand())
      const xx=x+rx*d*cos(a),zz=z+rz*d*sin(a)
      if((x===24 && xx<25) || (x<0 && xx> -39) || isletHeight(xx,zz)<.5)continue
      const h=(.54+1.85*islandRand())*(lush?1.62:1),y=islandBase(xx,zz)-.16
      if(lush && i%5===1){
        patch(xx,zz).broadleaf(xx,y,zz,5+h,5,[.73,.86,.78],islandRand,1,low,true)
      }else{
        for(let j=0;j<3;j++){
          const angle=a+j*2.14
          patch(xx,zz).spray(xx,y,zz,h*1.48,h,angle,.53,.36*(islandRand()-.5),
            j===1?16:17,[.81,.89,.84],.68+.34*islandRand())
        }
      }
    }
  }

  // Low shrubs hug cracks behind the exposed rim. The smallest
  // outcrop has no soil and takes the full force of the wind.
  const heath=rand(841163)
  for(const [x,z,h] of [[18.8,265.8,.83],[15.5,267.2,.72],[14.5,266.55,.44],[13.08,267.61,.72],[16.26,269.88,1.16],
      [18.46,268.38,1.47],[21.71,268.24,1.44],[15.5,269.48,.98],
      [21.2,263.86,1.03],[24.96,262.75,1.25],[29.25,262.5,.49],[34,264.6,.74],
      [-37.46,264.2,1.37],[-33.5,265.1,1.24],[-30.36,266.4,.6],[-26,266,.53]]){
    const warm=heath(),phase=2*PI*heath()
    for(let k=0;k<6;k++){
      const a=phase+k*2.4,d=k*.49*h
      const px=x+cos(a)*d,pz=z+sin(a)*d,py=islandBase(px,pz)
      const size=h*(1.28-.126*k)*(.81+.34*heath())
      const tint=[.81+.53*warm,1.07+.14*heath(),.92+.38*heath()]
      if(py<level(pz)+.26||low&&k>2)continue
      const batch=patch(px,pz)
      for(let i=0;i<(low?2:3);i++){
        const az=a+2.19*i
        batch.spray(px,py-.18*size,pz,1.79*size,size,az,.64,.37*sin(az),
          i===1?16:17,tint,1.07+.21*cos(az))
      }
    }
  }
  // Dry grass is sparse on these shelves. Lean into the gaps in the
  // stone but keep the whole foot buried in the sloping soil.
  for(const cx of [20,-37]){
    for(let k=0;k<113;k++){
      const x=cx+16*(heath()-.5),z=263.4+5.6*heath()
      const y=islandBase(x,z)
      if(y<level(z)+.19)continue
      const a=2*PI*heath(),h=.26+.39*heath(),gold=heath()
      if(low&&k>=48||x>14.6&&x<20.8&&z<265.8)continue
      patch(x,z).tuft(x,y,z,2.25*h,h,a,gold<.75?12:11,
        [1.01+.44*gold,1.08,.87],.26*h,islandBase,.016)
    }
  }

  // Weathered trunk above the outermost fissure. The old leader
  // leans away from the crown of the larger pine.
  {
    const x=17.74,z=266.26,y=islandBase(x,z)
    const b=patch(x,z),bark=[2.46,3.02,3.45]
    const trunk=[[0,-.31,0,.195],[-.07,.69,.1,.133],[-.59,1.63,.28,.1],
        [-.68,1.95,.24,.088],[-1.31,2.56,.13,.066],[-1.77,3.46,.19,.04],
        [-1.71,3.97,.2,.018],[-1.85,4.12,.23,.002]]
    const world=([u,v,w,r])=>[x+u,y+v,z+w,r]
    b.stem(trunk.map(world),bark,low?4:6)
    for(const [id,u,v,w] of [[1,-1.35,.96,-.91],[2,-.12,2.49,.11],
        [3,-2.1,2.0,.8],[4,-2.02,2.83,-.44],[5,-2.31,3.89,.41]]){
      const [s,t,d,r]=trunk[id]
      const joint=[.34*s+.66*u,.51*t+.49*v-.11,.52*d+.48*w,.24*r]
      b.stem([[s,t,d,r*.48],joint,[u,v,w,.003]].map(world),bark)
      if(!low)b.stem([joint,[u+.11,v+.31,w+.28,.001]].map(world),bark)
    }
  }
  for(const batch of patches.values()) batch.attach(group,material)
  const details=[]
  for(const [band,batch] of understory) {
    const first=batch.count
    if(batch.grass){
      batch.grass.sort((a,b)=>a.z-b.z)
      // Stagger the tall seed heads over a shorter green fan. Both
      // lean inland except for the flowers at the outer edge.
      for(const {x,y,z,w,h,angle,tile,tint} of batch.grass){
        const dir=x<center(z)?1:-1, flower=tile===13
        const yaw=flower ? 1.5+.29*cos(angle) : .73+.45*sin(angle)
        const lean=flower ? -.075 : .18+.11*sin(angle)
        batch.tuft(x,y,z,w*(flower?1.38:1),h,yaw,tile,tint,
          lean*dir*h,surfaceAt,tile===12 ? .083 : 0)
        batch.tuft(x,y,z,w*.93,h*.81,2.31+.31*cos(angle),
          tile===12||flower?11:tile,tint,.14*dir*h,surfaceAt,.14)
      }
    }
    const mesh=batch.attach(group,material)
    const bend=batch.grass?createReeds(mesh.geometry,first,batch.grass):null
    mesh.name='Sedges, ferns and lupines'
    mesh.geometry.userData.herbs=true
    mesh.castShadow=!low
    details.push({mesh,z:42*(band+.5),bend})
  }
  let followCut
  if(fringe.count){
    const mesh=fringe.attach(group,canopyMaterial(renderer,elapsed,low,sunDepth,true))
    mesh.name='Cutbank sedges'
    mesh.castShadow=!low
    // Include the largest local cut and gust in the culling bound.
    mesh.geometry.boundingSphere.radius+=.38
    const p=mesh.geometry.attributes.position,g=landscape?.bedGeo?.attributes.grain
    const y=Float32Array.from({length:p.count},(_,i)=>p.getY(i))
    p.setUsage(THREE.DynamicDrawUsage)
    let version=-1
    followCut=active=>{
      mesh.visible=camera.position.distanceToSquared(mesh.geometry.boundingSphere.center)<(low?58:94)**2
      const next=active?g.version:-1
      if(next===version)return
      version=next
      let changed=false
      for(let i=0;i<feet.length;i++){
        const a=feet[i]
        const drop=active?a.t*g.getW(a.left)+(1-a.t)*g.getW(a.right)+a.u*(g.getW(a.row+1)-g.getW(a.row)):0
        if(a.shift===drop)continue
        a.shift=drop
        changed=true
        for(let k=10*i;k<10*i+10;k++)p.setY(k,y[k]+drop)
      }
      if(changed)p.needsUpdate=true
    }
  }
  patches.clear()
  understory.clear()
  installSpanCulling(group,spatial)
  let settle
  return {group,trunkAt,crowns:new Float32Array(crowns),update(_dt,time){
    elapsed.value=time
    const vertices=sim?.cutbank&&landscape?.bedGeo?.userData.bankVertices
    if(vertices)settle??=cutRoots(details,landscape.bedGeo,surfaceAt)
    settle?.(vertices)
    followCut?.(vertices)
    // Draw the nearest patches first. The cutouts reject hidden rock
    // and bed samples before their terrain shaders need to run.
    // The camera and its planar mirror share this ground position.
    const {x,z}=camera.position
    for(const mesh of group.children) {
      const c=mesh.geometry.boundingSphere.center
      const d2=(c.x-x)**2+(c.z-z)**2
      mesh.renderOrder=-1/(1+d2)
    }
    // Tiny grass sprays become subpixel in the distant valley. Cull these
    // bands separately to preserve the full silhouettes of the trees.
    for(const strip of details){
      strip.mesh.visible=abs(camera.position.z-strip.z)<(low ? 103 : 176)
      if(strip.mesh.visible||!sim?.surging)strip.bend?.(sim)
    }
  }}
}
