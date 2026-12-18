// Optional offline art bake. Run node tools/forest-atlas.cjs at project root
// with @napi-rs/canvas 0.1.100 available to Node. No external images needed.
const { createCanvas } = require('@napi-rs/canvas')
const { writeFileSync } = require('node:fs')
const page = createCanvas(2048, 2560)
const g = page.getContext('2d')
let seed = 44121
const rng = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296
const r = (a, b) => a + (b - a) * rng()
const {cos, sin, PI, max, min, abs, pow} = Math
function frame(x, y, w, h, draw) {
  g.save()
  g.translate(x, y)
  g.beginPath()
  g.rect(4, 4, w - 8, h - 8)
  g.clip()
  draw()
  g.restore()
}
function color(rgb, t = 1) {
  const c = rgb.map(v => min(255, max(0, Math.round(v * t))))
  return 'rgb(' + c.join(',') + ')'
}
function stroke(x, y, ex, ey, w, c) {
  g.strokeStyle = c
  g.lineWidth = w
  g.beginPath()
  g.moveTo(x,y)
  g.lineTo(ex,ey)
  g.stroke()
}
function blade(x, y, mx, my, ex, ey, w, c) {
  const a = Math.atan2(ey - y, ex - x)
  const dx = -sin(a) * w, dy = cos(a) * w
  g.beginPath()
  g.moveTo(x - dx * 0.15, y - dy * 0.15)
  g.quadraticCurveTo(mx - dx, my - dy, ex, ey)
  g.quadraticCurveTo(mx + dx, my + dy, x + dx * 0.15, y + dy * 0.15)
  g.fillStyle = c
  g.fill()
}
// A pair of ranks of fine needles. The central lance carries silhouette
// coverage through small mip levels.
function spray(x, y, a, l, tint, t, detail) {
  const endX = x + cos(a) * l, endY = y + sin(a) * l
  const midX = (x + endX) / 2, midY = (y + endY) / 2
  blade(x, y, midX, midY, endX, endY, l * 0.29, color(tint, t * 0.78))
  const n = detail ? 24 : 8
  for(let i = 0; i < n; i++) {
    const f = i / n
    const b = a + (i % 2 ? 1 : -1) * r(0.35, 1.3)
    const m = l * r(0.21, 0.39) * (1 - f * 0.38)
    const sx = x + (endX - x) * f, sy = y + (endY - y) * f
    stroke(sx,sy,sx + cos(b) * m,sy + sin(b) * m, l * (detail ? 0.035 : 0.086),
      color(tint, t * r(0.72, 1.29) * (0.9 + f * 0.32)))
  }
}
const pine = [87, 110, 60], fir = [68, 101, 71], sun = [125, 146, 72]
function tree(type) {
  const base = [0.12, 0.24, 0.48, 0.05, 0.32][type]
  const fullness = [1, 0.98, 0.74, 1.15, 0.87][type]
  const live = [fir, pine, pine, fir, pine, pine][type]
  const bend = r(-8, 8)
  const axis = f => 160 + bend * f + 1.6 * sin(f * 10)
  for(let i = 0; i < 100; i++) {
    const f = i / 100
    const w = 14 * pow(1 - f, 0.72) + 2
    const x = axis(f) - w / 2
    g.fillStyle = color([81,65,52], r(0.76,1.1))
    g.fillRect(x, 1016 - 1000 * f - 10, w, 11)
    g.fillStyle = color([121,98,76], r(0.85,1.15))
    g.fillRect(x, 1016 - 1000 * f - 10, w * 0.28, 11)
  }
  for(let i = 0; i < 25; i++) {
    const f = r(0.035, base + 0.14)
    const x = axis(f), y = 1016 - 1000 * f, len = r(-85,85)
    const end = y + r(-25,40)
    stroke(x,y,x+len,end,2.8,color([79,61,49]))
    for(let j = 0; j < 4; j++) {
      const k = r(0.4,1)
      stroke(x+len*k,y+(end-y)*k,x+len*(k+0.16),y+(end-y)*k+r(-20,20),1.4,color([79,61,49]))
    }
  }
  const limbs = []
  const count = 27 * fullness
  for(let j = 0; j < count; j++) {
    const ring = min(0.985, (j + rng() * 0.7) / count)
    const size = 124 * pow(1 - ring, type === 2 || type === 4 ? 0.40 : 0.78)
      *(.89+.138*cos(ring*17+type)+.067*sin(ring*39))
    for(let i = 0; i < 6; i++) {
      const a = (j * 1.77 + i * 2 * PI / 6 + r(-0.3,0.3))
      limbs.push({f: base + (0.977 - base) * ring + r(-0.009,0.009),
        l: size * r(0.58,1.11), a, ring})
    }
  }
  limbs.sort((a,b) => sin(a.a) - sin(b.a))
  for(const {f,l,a,ring} of limbs) {
    const x=axis(f), y=1016-1000*f
    const dx = l * cos(a), dy = l * (r(-0.08,0.36) - 0.49 * ring + sin(a) * 0.24)
    const light = (1 + sin(a) * 0.18 - cos(a) * 0.26) * (0.81 + ring * 0.28) * r(0.73,1.07)
    let lx=x,ly=y
    for(let j = 1; j <= 14; j++) {
      const t = j / 14
      const turn = (j%2?-1:1) * r(0.35,1.15)
      const b = a + turn
      const d = r(0.19,0.39) * (1 - t * 0.8) * l
      const tx = x + dx * t, ty = y + dy * t + l * t * (1 - t) * 0.36
      const ex = tx + d * cos(b), ey = ty + d * (sin(b) * 0.26 - ring * 0.3 + r(-0.5,0.7))
      stroke(lx,ly,tx,ty,3.4-1.7*t,color([67,63,43]))
      lx=tx
      ly=ty
      stroke(tx,ty,ex,ey,2.5,color(live, light * 0.8))
      for(let k = 0; k < 2; k++) {
        const u = (k + 1) / 2
        const s = r(11,22) * (1 - ring * 0.37)
        const m = Math.atan2(r(-1,0.76) - 0.64 * ring, cos(b) + r(-0.95,0.95))
        const tip = light * (0.58 + 0.42 * t + 0.28 * u) * r(0.79,1.19)
        spray(tx + (ex-tx) * u,ty + (ey-ty) * u, m, s, tip > 1.17 ? sun : live, tip, false)
      }
    }
  }
  spray(axis(1), 40, -1.57, 29, sun, 1.1, true)
}
// Radius-aligned limbs for the full-geometry trees.
function bough(kind) {
  const tint = kind===0 ? fir : pine
  const slope = [0.01,-0.13,0.095][kind]
  let lastX = 5, lastY = 256
  const stems = [19,22,17][kind]
  for(let i=1;i<=stems;i++){
    const f=i/stems
    const x=8+446*f, y=256+431*(slope*f+.15*f*(1-f))+r(-4,4)
    stroke(lastX,lastY,x,y,1.4+6*(1-f),color([89,72,57]))
    lastX=x
    lastY=y
    if(i<3)continue
    const a=slope+(i%2?1:-1)*r(.64,1.56)
    const L=(1-.93*f)*r(104,213)+r(8,27)
    const n=4+Math.floor(L/14)
    let sx=x,sy=y
    const light=(i%2 ? .83:1.04)*r(.75,1.21)
    for(let j=1;j<=n;j++){
      const t=j/n
      const tx=x+cos(a)*L*t+r(-3,3), ty=y+sin(a)*L*t+L*t*(1-t)*.41
      stroke(sx,sy,tx,ty,3.1-2*t,color([87,75,51],light))
      const angle = a+(j%2 ? 1 : -1)*r(.59,1.35) - t*.49
      const d=r(21,58)*(1-t*.39)
      const px=tx+cos(angle)*d,py=ty+sin(angle)*d
      const val=light*(.82+f*.21+t*.32)*r(.76,1.15)
      stroke(tx,ty,px,py,2,color(tint,val))
      for(let k=1;k<=4;k++){
        const u=k/4
        const size=r(14,31)*(1-.17*f)
        const b=angle+(k%2?1:-1)*r(.21,1.17)
        spray(tx+(px-tx)*u,ty+(py-ty)*u,b,size,
          val>1.29 ? sun : tint,val*r(.89,1.12)*(.78+.34*u),true)
      }
      spray(tx,ty,angle,21,tint,val,true)
      sx=tx;sy=ty
    }
  }
}
function bark(){
  g.fillStyle=color([86,65,48])
  g.fillRect(0,0,128,1024)
  for(let i=0;i<3300;i++) {
    const x=r(0,128),y=r(-60,1070),w=r(0.6,6),h=r(4,89)
    const tone=color([104,86,70],r(0.54,1.34))
    blade(x,y,x+r(-6,6),y+h*0.45,x+r(-6,6),y+h,w,tone)
  }
  for(let i=0;i<94;i++) {
    let x=r(3,125),y=r(0,985)
    const w=r(0.5,2.7)
    for(let j=0;j<6;j++) {
      const ex=x+r(-4,4),ey=y+r(5,23)
      stroke(x,y,ex,ey,w,color([49,36,32],r(0.82,1.22)))
      x=ex;y=ey
    }
  }
  for(let i=0;i<14000;i++) {
    const x=r(5,123),y=r(0,1024)
    stroke(x,y,x+r(-2,2),y+r(1,10),r(0.6,2.4),color([110,101,83],r(0.39,1.56)))
  }
}
// Drooping leaflets on the willow and rounded clusters on the aspens.
function leaves(x,y,scale,t,willow=false,count=60) {
  const tint=willow ? [103,130,83] : [121,142,76]
  for(let j=0;j<count;j++) {
    const angle=r(0,2*PI), length=r(0,26)*scale
    const sx=x+cos(angle)*length, sy=y+sin(angle)*length*r(.47,1.24)
    const a=willow ? r(.14,PI-.16) : r(0,2*PI)
    const span=scale*(willow ? r(13,24) : r(5,14))
    const dx=cos(a)*span, dy=sin(a)*span
    const lit=t*r(.67,1.32)*(1-.013*(sy-y)/scale)
    if(j%7===0)stroke(x,y,sx,sy,1.4*scale,color([93,106,62],t))
    blade(sx,sy,sx+.53*dx,sy+.35*dy, sx+dx,sy+dy,scale*(willow ? 3.3 : 6.4),
      color(lit>1.36 ? [147,155,93] : tint,lit))
  }
}
function aspen(){
  const central=f=>160+8*sin(9*f)-16*f
  for(let j=0;j<80;j++){
    const t=j/80,x=central(t),y=1022-910*t
    stroke(x,y,central(t+.013),y-13,8-6*t,color([155,151,134],r(.69,1.09)))
    stroke(x-3,y,x-3+4*(1-t),y-2,1.2,color([68,62,53]))
  }
  for(let i=0;i<37;i++){
    const f=.13+i*.021
    const x=central(f),y=1022-f*910
    const dx=r(45,120)*(i%2 ? -1 : 1)*(1-.49*f)
    const dy=-r(89,197)
    let sx=x,sy=y
    for(let j=1;j<=8;j++) {
      const t=j/8
      const ex=x+dx*(t+.57*t*(1-t))+r(-3,3),ey=y+dy*t
      stroke(sx,sy,ex,ey,3.8-2.9*t,color([92,82,66],r(.66,1.1)))
      if(j>2 && ey>50) {
        const tx=ex+r(-26,27),ty=ey-r(6,27)
        stroke(ex,ey,tx,ty,1.4,color([87,77,56]))
        if(tx>26 && tx<294)leaves(tx,ty,r(.52,.99),(.58+.48*f)*r(.76,1.12))
      }
      sx=ex
      sy=ey
    }
  }
}
function shrub(willow) {
  g.scale(.5,1)
  for(let i=0;i<22;i++){
    const a=r(-1.21,1.21)
    const x=256+sin(a)*r(84,219)
    const y=440-cos(a)*r(205,willow ? 369 : 389)
    const t=r(.69,1.05)*(1.37-y/690-x/1600)
    const bow=r(-54,46)
    let sx=256,sy=512
    for(let j=1;j<=9;j++) {
      const f=j/9
      const ex=256+(x-256)*f+bow*f*(1-f)
      const ey=512+(y-512)*f-178*f*(1-f)
      stroke(sx,sy,ex,ey,6-4*f,color([99,87,65],r(.63,1)))
      if(j>3) {
        const tx=ex+r(-53,48),ty=ey-r(0,33)
        stroke(ex,ey,tx,ty,2.1,color([88,87,55]))
        if(tx>38 && tx<470 && ty>44)leaves(tx,ty,r(.81,1.28),t*r(.74,1.08),willow,willow ? 32:24)
      }
      sx=ex
      sy=ey
    }
  }
}
// Bake small sprays with a shaded core. Leaves group around secondary
// twigs, with translucency and colour correlated within a single shoot.
function leaf(x,y,a,l,w,k,c){
  const dx=l*cos(a), dy=l*sin(a)
  const bend=r(-.43,.43)*w
  const mx=x+.45*dx-bend*sin(a), my=y+.45*dy+bend*cos(a)
  blade(x,y,mx,my,x+dx,y+dy,w,color(c,k))
  if(l>9) {
    const side=r(.15,.57)*w
    blade(x,y,mx+sin(a)*side,my-cos(a)*side,x+dx,y+dy,w*.43,
      color(c,k*r(.80,1.23)))
  }
}
function cottonwood(aspen){
  const tone=aspen ? [132,154,68] : [90,133,72]
  const twigs=[]
  for(let i=0;i<18;i++) {
    const a=-PI/2 + r(-1,1)*(i>5 ? 1.94:1.1)
    const l=r(.58,1)*(aspen?181:194)
    const x=256+cos(a)*l, y=289+sin(a)*l+(i<6 ? -37:0)
    const bend=r(-56,42), fork=r(.12,.35)
    let sx=256,sy=502
    for(let j=1;j<=7;j++){
      const t=j/7
      const tx=256+(x-256)*max(0,(t-fork)/(1-fork)) + bend*t*(1-t)*1.3+r(-5,5)
      const ty=500+(y-500)*t-87*t*(1-t)+r(-6,6)
      stroke(sx,sy,tx,ty,(1.2+2.2*(1-t)),color([108,90,67],r(.63,1.13)))
      if(j>=3){
        const out=(j%2 ? -1:1)*r(17,63)
        const ex=tx+out, ey=ty-r(9,47)
        if(ex>50&&ex<462&&ey>49) {
          stroke(tx,ty,ex,ey,1.84,color([100,88,58],r(.64,1.02)))
          twigs.push([ex,ey,r(.62,1)*(j/15+.61)])
        }
      }
      sx=tx;sy=ty
    }
  }
  twigs.sort((a,b)=>a[2]-b[2])
  for(const [x,y,k] of twigs){
    for(let j=0;j<7;j++){
      const angle=r(-PI,PI), d=r(8,43)
      const dx=d*cos(angle),dy=d*sin(angle)
      const bright=k*r(.79,1.15)*(1.44-.0012*y-.0003*x)
      stroke(x,y,x+dx,y+dy,1.2,color([104,113,74],bright))
      for(let i=0;i<9;i++){
        const u=(i+1)/9
        const a=angle+(i%2?1:-1)*r(.57,1.94)
        const l=aspen?r(7,15):r(8,21)
        const val=bright*r(.64,1.34)*(.91+u*.27)
        leaf(x+dx*u,y+dy*u,a,l,r(.31,aspen? .79:.61)*l,val,val>1.33?[152,168,83]:tone)
      }
    }
  }
}
// Willow leaders end in slender, gravity-curved filaments. Each pendant
// has its own break length so the lower silhouette stays ragged.
function willow(weeping){
  const tone=weeping ? [105,142,76] : [101,136,75]
  for(let i=0;i<40;i++){
    const u=r(-1,1), x=256+u*194, y=r(27,103)+u*u*63
    const l=r(172,361)*(1.1-.31*u*u)
    const depth=r(.63,1.12)
    const bend=r(-49,43), lean=r(-27,27)+u*12
    const base=weeping ? 119 : 503, fork=r(.15,.32)
    const count=weeping ? 9 : 13
    let sx=256,sy=base
    for(let j=1;j<=count;j++){
      const t=j/count
      const ex=256+(x-256)*max(0,(t-fork)/(1-fork))+sin(t*PI)*bend+r(-3,3)
      const ey=base+(y-base)*t-125*t*(1-t)
      stroke(sx,sy,ex,ey,3.8-2.8*t,color([99,86,52],depth))
      sx=ex;sy=ey
      if(j<count-3)continue
      const height=min(484-ey,(weeping ? l : l*.78)*r(.32,1))
      const m=r(-38,38), sag=r(10,35)
      const n=Math.ceil(height/4)
      let px=ex,py=ey
      const lit=depth*r(.67,1.13)*(1.23-.0011*ey)
      for(let k=1;k<=n;k++){
        const t=k/n
        const tx=ex+lean*t+sin(t*PI)*m+(j%2 ? -1:1)*sag*(1-(1-t)**7)+r(-1.6,1.6)
        const ty=ey+height*t
        stroke(px,py,tx,ty,1.38-.8*t,color([117,115,63],lit))
        const a=PI/2+(k%2?-1:1)*r(.14,1.3)*(1.3-.63*t)
        const length=r(9,25)*(1-.23*t)
        const value=lit*r(.71,1.29)*(1.13-.24*t)
        leaf(tx,ty,a,length,length*r(.12,.32),value,value>1.21?[136,157,76]:tone)
        px=tx;py=ty
      }
    }
  }
}
function grass(type) {
  for(let i=0;i<240;i++){
    const x=r(105,405),y=r(454,509)
    const mx=x+r(-40,40)
    const ex=x+r(-125,125)
    const ey=y-r(95,440)*(1-abs(x-256)/382)*(type===2?0.55:1)
    const my=ey-abs(x-ex)*r(0.06,0.85)
    const t=r(0.61,1.18) * (1.34-ey/575)
    const tint = (rng() < 0.17) ? [154,139,87] : [111,134,74]
    blade(x,y,mx,my,ex,ey,r(2,9),color(tint,t))
    if(type===1 && rng()<0.11){
      const endX=ex-(mx-ex)*0.43, endY=ey-90
      stroke(x,y,endX,endY,2.2,color([169,142,69],t))
      blade(endX,endY,endX+(mx-ex)*0.09,endY+28,ex,ey,8,color([211,177,108],t))
    }
  }
  if(type===2) for(let i=0;i<9;i++){
    const x=r(70,441),y=r(20,302)
    const dx=r(-28,28),size=r(80,172)
    const tint = i===2 ? [231,228,231] : [136,110,217]
    stroke(256,496,x+dx,y+size,5,color([97,133,68]))
    stroke(x+dx,y+size,x,y,4,color([112,128,68]))
    for(let j=0;j<40;j++){
      const t=j/40, l=(j%2 ? -1:1)*r(10,27)*pow(t,0.49)
      const sx=x+dx*t, sy=y+t*size
      blade(sx,sy,sx+l*0.6,sy,sx+l,sy-r(6,18),10,color(tint,r(0.77,1.18)*(1.28-0.44*t)))
    }
  }
}
function fern(){
  g.translate(24,39)
  g.scale(.84,.91)
  for(let i=0;i<17;i++) {
    const ang=r(-1.39,1.39),l=r(140,420)
    const t0 = r(0.65,1.16)
    let x=256,y=512
    for(let j=1;j<42;j++){
      const t=j/42, a=t*ang*2-PI/2
      const ex=x+l*cos(a)/42,ey=y+l*sin(a)/42
      stroke(x,y,ex,ey,3,color([108,157,55],t0))
      const b=a+(j%2?1:-1)*1.01
      const m=pow(sin(t*PI),0.9)*54*r(0.74,1.24)
      blade(x,y,x+cos(a)*0.58*m,y+sin(a)*0.58*m,x+cos(b)*m,y+sin(b)*m,9,
        color([101,147,55],t0*r(0.72,1.25)*(0.5+t)))
      x=ex;y=ey
    }
  }
}
for(let i=0;i<5;i++)frame(i*320,0,320,1024,()=>tree(i))
frame(1600,0,320,1024,aspen)
frame(1920,0,128,1024,bark)
for(let i=0;i<3;i++)frame(i*512,1024,512,512,()=>bough(i))
frame(1536,1024,256,512,()=>shrub(false))
frame(1792,1024,256,512,()=>shrub(true))
for(let i=0;i<3;i++)frame(i*512,1536,512,512,()=>grass(i))
frame(1536,1536,512,512,fern)
frame(0,2048,512,512,()=>cottonwood(true))
frame(512,2048,512,512,()=>cottonwood(false))
frame(1024,2048,512,512,()=>willow(true))
frame(1536,2048,512,512,()=>willow(false))
writeFileSync('src/forest.webp', page.toBuffer('image/webp', 94))
if(process.argv.includes('--preview')){
  const preview=createCanvas(1280,1600)
  const out=preview.getContext('2d')
  out.fillStyle='#c3d4de'
  out.fillRect(0,0,1280,1600)
  out.drawImage(page,0,0,1280,1600)
  writeFileSync('forest-atlas.png',preview.toBuffer('image/png'))
}
