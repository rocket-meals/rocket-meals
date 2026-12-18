// Alder Basin, a drowned company town. All lengths in metres. A building's
// datum follows the settlement floor; piers, landings, paths and tracks are
// fitted to the *rendered* triangles supplied by the reservoir.
import * as T from 'three';
import {rand,noise,clamp,smooth} from './world.js';

const {sin,cos,abs,floor,max,min,hypot,PI}=Math;
const both=[-1,1],tau=2*PI;
const WOOD=0, ROCK=1, SHAKE=2, METAL=3;
const cedar=0x84654a,rot=0x554639,oak=0x9e8161,ash=0x9f9177;
const lime=0xd4c9a7,trim=0xb6ae94,iron=0x443c31,copper=0x49756b;
const recess=0x211f19,glass=0x32444a,granite=0x8b806e,lichen=0x555838;
const sub=(p,q)=>[p[0]-q[0],p[1]-q[1],p[2]-q[2]];
const len=p=>hypot(...p);
const unit=p=>{const s=1/len(p);return [p[0]*s,p[1]*s,p[2]*s]};
const cross=(p,q)=>[p[1]*q[2]-q[1]*p[2],p[2]*q[0]-q[2]*p[0],p[0]*q[1]-q[0]*p[1]];
const offset=(p,d,t)=>[p[0]+t*d[0],p[1]+t*d[1],p[2]+t*d[2]];
const mix=(p,q,t)=>offset(p,sub(q,p),t);
const fract=x=>x-floor(x);
const picks=(rnd,a)=>a[floor(rnd()*a.length)];

// Tiling lumbergrain, split cedar shingles, lichen and chipped fieldstone.
// Bump comes from the same field as the pigment. Generate these small maps
// once, before the reveal. No canvas, image requests or shader modifications.
function patina(kind){
  const w=kind===WOOD?512:256,h=kind===WOOD?128:256;
  const rng=rand(80318+997*kind);
  const table=Float32Array.from({length:4096},()=>rng()*2-1);
  const h2=(x,y)=>table[(x*17+y*59+x*y*13)&4095];
  function field(u,v,f,g=f){
    const x=fract(u)*f,y=fract(v)*g;
    const i=floor(x),j=floor(y),k=(i+1)%f,l=(j+1)%g;
    const a=smooth(0,1,x-i),b=smooth(0,1,y-j);
    return ((1-a)*h2(i,j)+a*h2(k,j))*(1-b)+((1-a)*h2(i,l)+a*h2(k,l))*b;
  }
  const pixels=new Uint8Array(w*h*4),elevation=new Uint8Array(w*h);
  for(let y=0,j=0;y<h;y++)for(let x=0;x<w;x++,j+=4){
    const u=x/w,v=y/h,pit=rng()-.5;
    const blot=field(u,v,7),grain=field(u,v,36);
    let light=.77+.13*blot+.10*grain+.18*pit;
    let depth=.45+.13*grain+.15*blot+.13*pit;
    if(kind===WOOD){
      const a=v+.014*field(u,v,4,6)+.008*field(u,v,8,9);
      const ring=field(u,a,5,61),whisker=field(u,a,32,125);
      const crack=smooth(.49,.83,ring+.26*whisker);
      const line=sin(tau*(a*24+field(u,v,5,6)*.85));
      light+=.11*line-.45*crack+.12*whisker+.16*field(u,a,6,15);
      depth+=.05*line-.29*crack+.10*whisker;
    }
    if(kind===ROCK||kind===SHAKE){
      const slate=kind===SHAKE;
      const a=(v+(slate?.003:.012)*grain+.006*blot)*(slate?9:7);
      const row=floor(a);
      const b=(u+(slate?.002:.011)*grain)*(slate?12:5)+.47*row;
      const k=h2(floor(b),row),ax=fract(a),bx=fract(b);
      const joint=smooth(0,.06+.035*k,min(ax,bx,1-bx,slate?1:1-ax));
      const shade=slate?.39+.55*smooth(0,.24,ax)+.07*ax:.92+.07*grain;
      light=light*(.43+.57*joint)*shade+.17*k*joint;
      depth=depth*.56+.27*joint+.13*k+.23*(slate?ax:.45);
    }
    const moss=smooth(.31,.8,blot+.28*grain+.28*pit);
    pixels[j]=255*clamp(light-.22*moss,0,1);
    pixels[j+1]=255*clamp(light-.06*moss,0,1);
    pixels[j+2]=255*clamp(light-.31*moss,0,1);
    pixels[j+3]=255;
    // Use linear RGB and a separate height for bump mapping.
    elevation[j>>2]=255*clamp(depth,0,1);
  }
  function texture(bytes,format){
    const map=new T.DataTexture(bytes,w,h,format);
    map.minFilter=T.LinearMipmapLinearFilter;
    map.magFilter=T.LinearFilter;
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.anisotropy=2;
    map.generateMipmaps=map.needsUpdate=true;
    return map;
  }
  const props={map:texture(pixels,T.RGBAFormat),bumpMap:texture(elevation,T.RedFormat),
    bumpScale:[.016,.046,.058,.012][kind],vertexColors:true,side:T.DoubleSide};
  return kind===METAL?new T.MeshStandardMaterial({...props,roughness:.53,metalness:.34}):new T.MeshLambertMaterial(props);
}

// One indexed draw per substrate, in world space. Separate the sides of
// each timber so the grain can follow the member on both the face and edge.
function builder(bed){
  const rng=rand(6734),textureRng=rand(9134);
  const data=Array.from({length:4},()=>({pos:[],uv:[],tint:[],index:[]}));
  const paint=new T.Color();
  function frame(x,z,angle=0,grade=bed(x,z),height=0){
    const c=cos(angle),s=sin(angle);
    // Keep the tallest roof below the high-water line if a change to
    // reservoir bathymetry lifts the foundation of a landmark.
    const sy=height>0?clamp((-8.08-grade)/height,.68,1):1;
    function world([u,y,v]){return [x+c*u+s*v,grade+sy*y,z-s*u+c*v]}
    function floorAt(u,v){return (bed(x+c*u+s*v,z-s*u+c*v)-grade)/sy}
    function face(k,col,a,b,d,e=null,light=1,uv=null){
      const {pos,tint,index,uv:coords}=data[k],base=pos.length/3;
      const corners=e?[a,b,d,e]:[a,b,d];
      if(!uv){
        const u=textureRng(),v=textureRng(),scale=k===ROCK?2.1:k===SHAKE?2.34:3.7;
        const r=len(sub(b,a))/scale,t=len(sub(e||d,a))/(k===WOOD?.84:scale);
        uv=[u,v,u+r,v,u+r,v+t,u,v+t];
      }
      paint.setHex(col);
      const perCorner=Array.isArray(light);
      for(let i=0;i<corners.length;i++){
        const p=world(corners[i]);
        pos.push(...p);
        const grain=noise(p[0]*.53+p[1]*.78,p[2]*.38-p[1]*.41);
        const oxide=noise(p[0]*.32,p[2]*.59+p[1]*1.38);
        const patina=(perCorner?light[i]:light)*(.99+.165*grain);
        const green=smooth(.22,.7,oxide)*(.12+.19*smooth(-12,-19,p[1]));
        tint.push(paint.r*patina*(1-green),paint.g*patina*(1-.39*green),paint.b*patina*(1-1.11*green));
        coords.push(uv[2*i],uv[2*i+1]);
      }
      index.push(base,base+1,base+2);
      if(e)index.push(base+2,base+3,base);
    }
    // A rectangular beam along an arbitrary 3D axis. Use a pair of
    // transverse vectors instead of Euler transforms for fallen timbers.
    function beam(a,b,w,col,d=w,k=WOOD,light=1){
      const axis=sub(b,a);
      if(len(axis)<.0001)return;
      const u=unit(cross(axis,abs(axis[1])>.95*len(axis)?[1,0,0]:[0,1,0]));
      const v=unit(cross(u,axis));
      const ring=p=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>offset(offset(p,u,i*.5*w),v,j*.5*d));
      const A=ring(a),B=ring(b);
      for(let j=0;j<4;j++){
        const l=(j+1)%4;
        face(k,col,A[j],B[j],B[l],A[l],light*(j===0?.58:1));
      }
      face(k,col,A[0],A[1],A[2],A[3],light*.8);
      face(k,col,B[3],B[2],B[1],B[0],light*.8);
    }
    function box(cx,cy,cz,w,h,d,col,k=WOOD,l=1){
      beam([cx-w*.5,cy,cz],[cx+w*.5,cy,cz],d,col,h,k,l);
    }
    // Turned metalwork around the vertical axis. Heights and radii are
    // a measured profile in the same units as the rest of the town.
    function turn(x,z,rings,col,count=12,k=METAL){
      const circ=([h,r],i)=>[x+r*sin(i*tau/count),h,z+r*cos(i*tau/count)];
      for(let j=1;j<rings.length;j++)for(let i=0;i<count;i++){
        const a=rings[j-1],b=rings[j];
        face(k,col,circ(a,i),circ(a,i+1),circ(b,i+1),circ(b,i),j===1?.69:1);
      }
    }
    return {face,beam,box,turn,world,floorAt};
  }
  function finish(){
    const group=new T.Group();
    group.name='Alder Basin';
    data.forEach(({pos,tint,index,uv},kind)=>{
      if(!index.length)return;
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
      g.setAttribute('color',new T.Float32BufferAttribute(tint,3));
      g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      g.setIndex(index);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const mesh=new T.Mesh(g,patina(kind));
      mesh.name=['Siding and framing','Dressed granite','Cedar shakes','Castings and copper'][kind];
      mesh.castShadow=mesh.receiveShadow=true;
      group.add(mesh);
    });
    return group;
  }
  return {rng,frame,finish};
}

// Facade coordinates are horizontal, height and distance out of the wall.
const endWall=(z,d=-1)=>(u,h,r=0)=>[u,h,z+r*d];
const flank=(x,d=Math.sign(x))=>(u,h,r=0)=>[x+r*d,h,u];
function panel(A,P,u,y,w,h,r,col,k=WOOD,ao=1){
  A.face(k,col,P(u-w*.5,y,r),P(u+w*.5,y,r),P(u+w*.5,y+h,r),P(u-w*.5,y+h,r),ao);
}
function siding(A,rng,P,w,lo,hi,pigment,rise=0){
  const rows=Math.ceil((hi+rise-lo)/.206),step=(hi+rise-lo)/rows;
  // The reveals between the lapped weatherboards hold dark silt.
  if(hi>lo)panel(A,P,0,lo,w,hi-lo,-.041,recess);
  if(rise)A.face(WOOD,recess,P(-w*.5,hi,-.041),P(w*.5,hi,-.041),P(0,hi+rise,-.041));
  for(let i=0;i<rows;i++){
    const bottom=lo+i*step,top=bottom+step-.008;
    const k=rise?max(0,(bottom-hi)/rise):0;
    const a=.5*w*(1-k);
    const b=.5*w*(1-(rise?max(0,(top-hi)/rise):0));
    const base=.83+.28*rng();
    const heel=smooth(lo-.15,lo+.66,bottom);
    const cover=smooth(.05,.61,hi+rise-top);
    const f=base*(.51+.49*heel)*(.5+.5*cover);
    // Iron tannin and algae run down several courses together. Share
    // the horizontal texture coordinates over each board, but darken
    // its seams and surface independently near each vertical post.
    const count=max(1,Math.round(2*a/1.32));
    const height=(top-bottom)/.84,seed=rng(),gap=pigment!==lime&&i>2&&rng()<.13?floor(rng()*count):-1;
    function stain(t){
      const x=w*(t-.5);
      return .65+.42*smooth(-.55,.12,noise(1.1*x+1,.37*top))+.09*sin(9*x+.36*top);
    }
    for(let j=0;j<count;j++){
      const o=j/count,q=(j+1)/count-(gap===j?.44/count:0);
      const start=o*2-1,end=q*2-1,f0=stain(o)*f,f1=stain(q)*f;
      const du=seed+o*w/3.7,dv=seed+q*w/3.7;
      A.face(WOOD,pigment,P(a*start,bottom,.023),P(a*end,bottom,.023),P(b*end,top,0),P(b*start,top,0),
        [f0,f1,.79*f1,.79*f0],[du,seed,dv,seed,dv,seed+height,du,seed+height]);
    }
  }
  A.beam(P(-w*.51,lo,.01),P(w*.51,lo,.01),.136,rot,.12);
  if(hi>lo)for(const s of both)A.beam(P(s*(w*.5-.053),lo,.026),P(s*(w*.5-.053),hi+.03,.026),.145,ash,.144);
}
function sill(A,P,u,y,span,col=trim){
  A.beam(P(u-span*.5,y,.083),P(u+span*.5,y,.083),.19,col,.112);
}
function sash(A,P,u,y,w,h,style){
  panel(A,P,u,y,w,h,.04,recess);
  panel(A,P,u,y+.066,w-.11,h-.12,.043,glass,METAL,[.38,.37,.77,.58]);
  // A missing pane catches no skylight.
  if(style%2)panel(A,P,u-w*.223,y+h*.52,.41*w,.41*h,.048,0x171d1f);
  for(const s of both)A.beam(P(u+s*w*.5,y,.081),P(u+s*w*.5,y+h,.081),.071,trim,.078);
  sill(A,P,u,y,w+.23,ash);sill(A,P,u,y+h,w+.16,trim);
  A.beam(P(u,y,.065),P(u,y+h,.065),.035,ash);
  A.beam(P(u-w*.5,y+.5*h,.064),P(u+w*.5,y+.5*h,.064),.036,ash);
  if(style>1){
    const left=P(u-.63*w,y+.22,.146),right=P(u+.62*w,y+h*.72,.14);
    A.beam(left,right,.075,cedar,.147);
    if(style===3)A.beam(P(u-.52*w,y+h*.75,.134),P(u-.50*w,y-.16,.237),.09,rot,.195);
  }
}
function door(A,P,u,y,w,h,chapel=false){
  const z=chapel?.118:.062;
  panel(A,P,u,y,w,h,.035,recess);
  const n=chapel?12:7;
  for(let j=0;j<n;j++){
    const x=u+(j+.5-n/2)*w/n;
    if(!chapel&&j===2)continue;
    panel(A,P,x,y+.02,w/n-.013,h-.052,z,chapel?0x673f2d:cedar,WOOD,[.43,.4,.94,.91]);
  }
  for(const s of both){
    A.beam(P(u+s*w*.5,y,z+.034),P(u+s*w*.5,y+h,z+.034),.15,chapel?lime:ash);
    if(chapel){
      for(const dy of [.37,h-.41])A.beam(P(u+s*w*.44,y+dy,z+.029),P(u+s*w*.16,y+dy,z+.029),.051,iron,.074,METAL);
      A.beam(P(u+s*.087,y+.89,z+.065),P(u+s*.087,y+1.11,z+.065),.04,0xb19556,.055,METAL);
    }
  }
  A.beam(P(u-.55*w,y+h,z+.025),P(u+.55*w,y+h,z+.025),.18,trim,.156);
  if(!chapel)A.beam(P(u-.47*w,y+h-.23,.119),P(u+.5*w,y+.13,.119),.06,ash,.109);
}

// Pointed Gothic arch constructed from two arc centres. The tracery
// beneath the arch uses real recessed layers so it reads under grazing sun.
function lancet(A,P,u,y,w,h,main=false){
  const spring=y+h,t=w*.866;
  const z=main?.15:.057;
  if(main)door(A,P,u,y,w,h,true);
  else{
    panel(A,P,u,y,w,h,.039,recess);
    panel(A,P,u,y+.04,w-.075,h-.05,.044,0x344954,METAL,[.21,.33,.84,.59]);
    for(const s of both){
      A.beam(P(u+s*.5*w,y,z+.023),P(u+s*.5*w,spring,z+.023),.119,trim);
      A.beam(P(u+s*.246*w,y,z+.013),P(u+s*.246*w,spring,z+.013),.034,iron);
    }
    A.beam(P(u,y,z+.033),P(u,spring+.6*t,z+.033),.057,ash);
    for(const f of [.38,.74,1])A.beam(P(u-w*.5,y+h*f,z+.007),P(u+w*.5,y+h*f,z+.007),.037,ash);
    sill(A,P,u,y,w+.26);
  }
  for(const s of both){
    function arc(i,r,depth){
      const angle=i*PI/18;
      return P(u+s*(w*(cos(angle)-.5)+cos(angle)*r),spring+(w+r)*sin(angle),depth);
    }
    for(let i=0;i<6;i++){
      A.face(METAL,i===3?0x93593a:glass,P(u,spring,z),arc(i,0,z),arc(i+1,0,z),null,.59);
      A.face(WOOD,main?lime:trim,arc(i,0,z+.089),arc(i,.119,z+.089),arc(i+1,.119,z+.089),arc(i+1,0,z+.089));
      A.face(WOOD,ash,arc(i,.119,z+.089),arc(i,.119,.011),arc(i+1,.119,.011),arc(i+1,.119,z+.089),.78);
      A.face(WOOD,rot,arc(i,0,z),arc(i,0,z+.089),arc(i+1,0,z+.089),arc(i+1,0,z),.6);
    }
    A.beam(P(u+s*.5*w,spring,z+.044),P(u,spring+.36*t,z+.044),.045,ash);
  }
}
// A missing run of shakes exposes the ridge beam, rafters and a few
// dangling purlins. The neighbouring courses break off at staggered lengths.
function roof(A,rng,w,d,y,rise,col,broken=0){
  const span=w/2+.38,z0=-d/2-.35,z1=-z0;
  const pitch=rise/(w/2),slope=hypot(1,pitch);
  const ridge=y+rise;
  const beams=Math.ceil((z1-z0)/.72),rows=Math.ceil(span*slope/.36);
  for(const side of both){
    const point=(r,z,dh=0)=>[side*r,ridge-r*pitch+dh,z];
    const breach=broken===side;
    const breakZ=z0+d*.53;
    for(let k=0;k<=beams;k++){
      const z=z0+(z1-z0)*k/beams;
      const reach=breach&&abs(z-breakZ)<.55?.39+span*rng()*.3:span+.027*rng();
      A.beam(point(0,z,-.062),point(reach,z,-.062),.103,rot,.127);
    }
    for(let i=0;i<rows;i++){
      const a=span*i/rows,b=span*(i+1)/rows;
      const holes=breach&&i>rows*.18&&i<rows*.84;
      function course(left,right){
        if(right-left<.034)return;
        const ua=left*.48,ub=right*.48,va=-a*slope*.52,vb=-b*slope*.52;
        const fall=.042+rng()*.029;
        A.face(SHAKE,col,point(a,left,.038),point(a,right,.038),point(b,right,fall),point(b,left,fall),
          [.70,.66,1,.95],[ua,va,ub,va,ub,vb,ua,vb]);
        A.face(WOOD,rot,point(b,left,fall),point(b,right,fall),point(b,right,-.016),point(b,left,-.016),.64);
      }
      if(holes){
        const drop=.49+.79*sin(PI*i/rows);
        const loose=breakZ-drop*rng()-.32,opposite=breakZ+drop*rng()+.6;
        course(z0,loose);
        course(opposite,z1);
        if(i%2===0){
          A.face(SHAKE,col,point(a,loose-.18,.055),point(a,loose+.57,-.084),point(b+.11,loose+.42,-.093),point(b,loose-.16,.07));
          A.beam(point(a,loose+.03,-.014),point(b+.36,loose+.61,-.188),.052,cedar,.054);
        }else{
          A.face(SHAKE,col,point(a,opposite+.12,.043),point(a,opposite-.42,-.123),point(b,opposite-.33,-.176),point(b,opposite+.12,.086));
        }
        if(i%3===0)A.beam(point(b,breakZ-1.57,.004),point(b-.07,breakZ+.69,-.27),.08,ash,.068);
      }else course(z0,z1);
    }
    for(const z of [z0,z1])A.beam(point(0,z,.031),point(span,z,.02),.104,ash,.147);
    A.beam(point(span,z0,-.049),point(span,z1,-.049),.117,ash,.174);
    for(let j=0;j<7;j++)streamers(A,rng,point(span+.047,z0+rng()*(z1-z0),-.011),.14+.59*rng());
  }
  A.beam([0,ridge+.065,z0],[0,ridge+.065,z1],.195,rot,.125);
}
function chimney(A,x,z,y,h){
  A.box(x,y+h/2,z,.56,h,.64,granite,ROCK);
  A.box(x,y+h-.18,z,.71,.16,.78,0x9f8c73,ROCK);
  A.box(x,y+h-.026,z,.66,.132,.72,0x796c59,ROCK);
  A.box(x,y+h+.037,z,.41,.033,.48,recess,ROCK);
}
function stair(A,w,z,y,k=ROCK){
  const base=A.floorAt(0,z-1.47)-.05;
  const count=clamp(Math.ceil((y-base)/.174),3,8);
  for(let i=0;i<count;i++){
    const h=y-(y-base)*i/count;
    const v=z-.32*i-.16;
    const depth=max(.164,h-A.floorAt(0,v)+.42);
    A.box(0,h-.5*depth,v,w,.999*depth,.314,k===ROCK?granite:cedar,k,.67);
    A.box(0,h+.011,v,w+.056,.067,.33,k===ROCK?trim:oak,k);
  }
}
function baseCourse(A,w,d,h){
  A.box(0,(h-1.45)*.5,0,w+.19,h+1.45,d+.19,granite,ROCK,.71);
  A.box(0,h-.11,0,w+.21,.21,d+.21,trim,ROCK,.8);
}

// The belfry stands on its own square of masonry ahead of the nave.
// Its oxidised hip roof and bell break the surface well before the street.
function chapel(A,rng,landmarks){
  const w=5.82,d=8.15,y=.91,eave=3.99,rise=2.05;
  const front=-d*.5,z=-4.92,half=1.16,deck=6.34,lintel=7.93;
  const foot=z-half;
  const point=(x,y,b)=>[x,y,z+b];
  baseCourse(A,w,d,y);
  for(const s of both){
    const gable=endWall(s*d*.5,s),wall=flank(s*w*.5);
    siding(A,rng,gable,w,y,eave,lime,rise);
    siding(A,rng,wall,d,y,eave,lime);
    for(let j=-1;j<=1;j++){
      lancet(A,wall,2.44*j,y+.52,.89,1.34);
    }
    for(const u of [-3.72,-1.21,1.21,3.72]){
      const x=s*(w*.5+.14);
      A.box(x,.37,u,.46,1.74,.38,granite,ROCK);
      A.box(x,1.22,u,.51,.106,.45,trim,ROCK);
      A.beam(wall(u,1.27,.156),wall(u,3.78,.071),.186,trim,.178);
    }
    if(s<0){
      for(const u of [-2.04,2.04])lancet(A,gable,u,1.37,.63,1.48);
    }else lancet(A,gable,0,1.44,1.35,1.82);
  }
  roof(A,rng,w,d,eave,rise,0x575f5c,1);
  for(const s of both){
    for(const u of [-3.52,-2.14,-1.6,-.15,.72,1.18,2.57,3.46])
      streamers(A,rng,flank(s*w*.5)(u,1.423,.148),.32+rng()*.64);
  }
  // Raised sill and massive granite corner piers under the campanile.
  A.box(0,-.143,z,2*half+.18,2.13,2*half+.18,granite,ROCK);
  A.box(0,y-.11,z,2*half+.29,.21,2*half+.29,trim,ROCK);
  const P=endWall(foot);
  for(const s of both){
    const side=(u,h,t)=>[s*(half+t),h,z+u];
    siding(A,rng,side,half*2,y,deck,lime);
    lancet(A,side,-.27,3.34,.63,1.42);
    for(const u of [-1,1]){
      const x=s*(half-.079),v=z+u*half;
      A.box(x,.58,v,.396,2.67,.351,0x948b74,ROCK);
      A.box(x,1.89,v,.448,.16,.419,0xb1a587,ROCK);
      A.beam([x,1.96,v],[x,deck,v],.208,trim,.209);
    }
  }
  siding(A,rng,P,2*half,y,deck,lime);
  siding(A,rng,endWall(z+half,1),2*half,eave,deck,ash);
  lancet(A,P,0,y,1.365,1.83,true);
  stair(A,2.51,foot-.031,y);
  // Flower tracery under the bell. Fragments of old amber glazing.
  const rosette=4.848;
  for(let i=0;i<20;i++){
    const ring=(j,r,p)=>P(r*sin(tau*j/20),rosette+r*cos(tau*j/20),p);
    A.face(METAL,i%5===3?0x957645:0x314049,P(0,rosette,.049),ring(i,.558,.049),ring(i+1,.558,.049));
    A.face(WOOD,trim,ring(i,.492,.113),ring(i,.618,.112),ring(i+1,.618,.112),ring(i+1,.492,.113));
    A.face(WOOD,ash,ring(i,.618,.112),ring(i,.618,.028),ring(i+1,.618,.028),ring(i+1,.618,.112));
    if(i%2===0)A.beam(ring(i,.08,.091),ring(i,.496,.093),.038,trim);
  }
  for(const [h,b,t,c] of [[3.68,2.53,.097,trim],[6.08,2.59,.088,ash],[6.19,2.786,.161,trim],[deck,2.96,.129,rot],[lintel-.063,2.53,.175,ash],[lintel+.063,2.77,.117,trim]]){
    A.box(0,h,z,b,t,b,c);
  }
  for(const i of both) for(const j of both){
    const x=i*.996,v=z+j*.996;
    A.beam([x,deck,v],[x,lintel,v],.197,trim);
    A.box(x,deck+.183,v,.285,.24,.28,cedar);
    A.box(x,lintel-.19,v,.29,.21,.29,ash);
    A.beam([x,lintel-.6,v],[x-i*.49,lintel-.07,v],.115,ash);
    A.beam([x,lintel-.6,v],[x,lintel-.07,v-j*.49],.115,ash);
  }
  A.beam(point(-1,7.66,0),point(1,7.66,0),.19,rot,.164);
  A.turn(0,z,[[6.77,.438],[6.71,.475],[6.72,.536],[6.787,.482],[6.808,.469],[6.84,.431],[6.95,.351],[7.16,.292],[7.36,.266],[7.42,.221],[7.45,.059],[7.59,.06]],0xc49141,22);
  A.turn(0,z,[[6.913,.388],[6.947,.38]],0x6b4e2a,22);
  A.turn(0,z,[[6.55,.05],[6.57,.092],[6.675,.075],[6.7,.041],[6.946,.042]],0x6d5437,8);
  landmarks.bell=new T.Vector3(...A.world([0,7.07,z]));
  // Folded copper roof with raised standing seams and kicked eaves.
  function edge(j,r,h){
    const angle=PI*(.25+.5*j);
    return point(Math.SQRT2*r*cos(angle),h,Math.SQRT2*r*sin(angle));
  }
  for(let j=0;j<4;j++){
    const a=edge(j,1.527,7.99),b=edge(j+1,1.527,7.99);
    const c=edge(j,1.01,8.32),d=edge(j+1,1.01,8.32),tip=point(0,10.16,0);
    A.face(METAL,copper,a,b,d,c);
    A.face(METAL,0x4e7971,c,d,tip);
    A.beam(a,b,.078,0x62887a,.104,METAL);
    A.beam(a,c,.048,0x608075,.06,METAL);
    A.beam(c,tip,.048,0x7e8b7c,.049,METAL);
    for(const f of [.32,.77])streamers(A,rng,mix(a,b,f),.219+rng()*.33);
    for(const f of [.25,.5,.75])A.beam(mix(c,d,f),tip,.023,0x324844,.03,METAL);
  }
  A.turn(0,z,[[10.09,.064],[10.18,.124],[10.3,.052]],0x927349,9);
  A.beam(point(0,10.19,0),point(.021,10.96,0),.067,iron,.067,METAL);
  A.beam(point(-.211,10.7,0),point(.241,10.696,0),.067,iron,.069,METAL);
  landmarks.spire=new T.Vector3(...A.world(point(.021,10.96,0)));
  landmarks.chapel=new T.Vector3(...A.world([0,2.95,0]));
  landmarks.steps=new T.Vector3(...A.world(P(0,y,.12)));
}

function porch(A,rng,w,d,h,eave,broken){
  const z=-d/2,span=w*.52;
  const v=z-1.52,top=min(eave-.27,h+2.29);
  const pieces=Math.round(2*span/.228),step=2*span/pieces;
  for(let i=0;i<pieces;i++){
    if(broken&&i>pieces*.68&&i<pieces*.82)continue;
    const u=-span+step*(i+.5),reach=1.66+rng()*.053;
    A.box(u,h-.032-.022*rng(),z-reach*.5,step-.012,.077,reach,picks(rng,[ash,oak,cedar,oak]));
  }
  for(const k of [-1,-.33,.33,1]){
    const x=k*(span-.188),a=[x,h,v],b=[x,top,v];
    const lost=broken&&k===1;
    A.beam([x,A.floorAt(x,v)-.45,v],a,.186,rot);
    A.beam(a,lost?[x+.25,h+.48,v-.23]:b,.117,ash);
    if(lost)continue;
    A.beam([x,top-.47,v],[x-Math.sign(k)*.402,top,v],.084,cedar);
    A.beam(b,[x,eave-.063,z-.04],.117,cedar);
  }
  A.beam([-span,h-.139,v],[span,h-.139,v],.142,rot,.173);
  A.beam([-span,top,v],[span,top,v],.15,cedar,.172);
  const a=[-span,eave,z],b=[span,eave,z],c=[span,top,v-.32],f=[-span,top,v-.32];
  const t=broken?.74:1;
  A.face(SHAKE,broken?0x87513c:0x666650,a,mix(a,b,t),mix(f,c,t),f);
  A.beam(f,mix(f,c,t),.105,ash);
  if(broken){
    const g=mix(a,b,t+.016),p=[span+.185,top-.93,v-.3];
    A.face(METAL,0x785642,g,b,p,[g[0]-.067,top-.35,v-.28]);
  }
  stair(A,1.39,v-.22,h,WOOD);
}
// The assay office and mill are built of quarried stone up to the
// eaves. Reuse the timber roof but return the corner blocks in courses.
function masonry(A,rng,P,width,y,h,pigment,rise){
  const rows=Math.ceil((h-y)/.291),step=(h-y)/rows;
  // Taper the damp staining over the lowest courses of the wall.
  panel(A,P,0,y,width,h-y,0,pigment,ROCK,[.36,.44,1.27,1.07]);
  for(const s of both){
    for(let j=0;j<rows;j++){
      const b=y+step*j+.007,w=j%2?.19:.31;
      panel(A,P,s*.5*(width-w),b,w,step-.016,.024,trim,ROCK,.53+.43*j/rows);
    }
  }
  if(rise)siding(A,rng,P,width,h,h,ash,rise);
  else A.beam(P(-width*.52,h-.08),P(width*.52,h-.08),.161,rot,.159);
}
function cabin(A,rng,w,d,h,rise,col,roofColor,damage,kind){
  const y=.672,wall=endWall(-d*.5),store=kind==='store';
  const facade=kind==='stone'?masonry:siding;
  baseCourse(A,w,d,y);
  for(const s of both){
    facade(A,rng,endWall(s*d*.5,s),w,y,h,col,rise);
    const side=flank(s*w*.5);
    facade(A,rng,side,d,y,h,col);
    for(const u of [-1,1])sash(A,side,u*d*.252,1.29,.93,1.19,floor(rng()*4));
    sash(A,wall,s*w*.292,1.31,.93,1.14,damage&&s>0?2:1);
    sash(A,endWall(d*.5,1),s*w*.228,1.31,.95,1.16,floor(2*rng()));
  }
  door(A,wall,0,y,1.03,1.89);
  roof(A,rng,w,d,h,rise,roofColor,damage);
  if(!store&&rise>1.37)sash(A,wall,0,h+.077,.67,.62,1);
  if(!store)chimney(A,-w*.26,d*.24,h-.35,rise+.983);
  if(store){
    // Three-step false front on the general store, braced back to the ridge.
    const z=-d*.5-.415;
    for(const [i,w2] of [w+.22,w-.64,w-2.23].entries()){
      const v=h+.87+i*.535;
      A.box(0,v-.535,z,w2,1.09,.164,0x835643);
      A.box(0,v,z,w2+.19,.145,.31,ash);
    }
    for(const s of both){
      A.beam([s*w*.38,h,z],[s*w*.38,h+1.443,z],.12,oak);
      A.beam([s*w*.37,h+1.38,z],[s*w*.37,h+.37,z+1.46],.123,rot);
    }
    for(let j=-1;j<=1;j++)sash(A,endWall(z-.093),j*1.44,h+.23,.886,.72,1);
  }
  porch(A,rng,w,d,y,h,damage<0);
}

// Timber headframe and ore cars on a narrow-gauge spur. The winding
// wheel sits in the plane of the inclined cable, not across the gable.
function engine(A,landmarks){
  const wood=0x795038,rust=0x684633;
  const leg=(i,j,h)=>[i*(2.03-.16*h),h,j*(1.81-.15*h)];
  for(const i of both){
    for(const j of both){
      const [x,,z]=leg(i,j,0);
      A.box(x,-.22,z,.63,1.25,.62,granite,ROCK);
      A.beam(leg(i,j,.26),leg(i,j,6.97),.224,wood);
    }
    for(const [lo,hi] of [[.37,2.53],[2.53,4.72],[4.72,6.68]]){
      for(const s of both){
        A.beam(leg(i,s,lo),leg(i,-s,hi),.132,cedar);
        if(s>0||lo>1)A.beam(leg(s,i,lo),leg(-s,i,hi),.134,oak);
      }
      A.beam(leg(i,-1,hi),leg(i,1,hi),.193,wood);
      A.beam(leg(-1,i,hi),leg(1,i,hi),.17,wood);
    }
  }
  for(const s of both){
    A.beam(leg(s,-1,6.7),[s*1.81,.14,3.38],.245,rot);
    A.box(s*1.81,-.25,3.38,.52,1.31,.61,granite,ROCK);
  }
  for(let j=0;j<11;j++)A.box(0,6.996,j*.23-1.16,3.23,.139,.212,j%3?ash:cedar);
  function wheel(i,r,z){
    const a=i*tau/20;
    return [r*cos(a),8.01+r*sin(a),z];
  }
  for(const s of both){
    const z=s*.184;
    for(let j=0;j<20;j++){
      A.beam(wheel(j,.964,z),wheel(j+1,.964,z),.129,iron,.106,METAL);
      if(j%2===0)A.beam(wheel(j,.07,z),wheel(j,.92,z),.064,rust,.066,METAL);
    }
    A.beam([-1.216,7.05,z*2],[-.12,8.05,z*2],.147,wood);
    A.beam([1.216,7.05,z*2],[.12,8.05,z*2],.147,wood);
    A.beam([0,8.01,0],[0,8.01,z*3],.284,iron,.284,METAL);
  }
  A.beam(wheel(2,.88,0),[4.82,.12,0],.047,iron,.047,METAL);
  A.beam(wheel(10,.88,0),[-.88,.89,0],.038,iron,.04,METAL);
  A.box(4.81,-.108,0,1.12,1.024,.71,granite,ROCK);
  A.box(0,2.13,0,2.86,1.62,2.38,wood,WOOD,.66);
  for(const s of both){
    A.beam([s*1.4,2.27,-1.19],[s*.95,.988,-3.58],.18,rust,.56,METAL);
    A.beam([s*.93,-.22,-3.41],[s*.93,1.08,-3.41],.129,rot);
  }
  A.face(METAL,iron,[-1.37,2.05,-1.19],[1.37,2.05,-1.19],[.95,.71,-3.58],[-.95,.71,-3.58]);
  landmarks.hoist=new T.Vector3(...A.world([0,8.01,0]));
}

function oreLine(A,rng){
  const rail=(u,offset,h)=>{
    const x=-10.55-1.56*smooth(0,9,u)-5.76*smooth(10,20,u)+offset,z=221.41+u;
    return [x,A.floorAt(x,z)+h,z];
  };
  for(let j=0;j<35;j++){
    const u=j*.58;
    if(j>5&&j<10||rng()<.07)continue;
    A.beam(rail(u,-.795,.042),rail(u,.797,.047),.146,rot,.134);
  }
  for(const s of both)for(let j=0;j<10;j++){
    if(j===2&&s<0)continue;
    A.beam(rail(j*2,s*.477,.142),rail((j+1)*2,s*.477,.142),.051,iron,.082,METAL);
  }
  for(const u of [10.4,13]){
    const p=(x,v,h)=>rail(u+v,x,h+.179);
    for(const s of both){
      A.face(METAL,iron,p(.457*s,-.645,.26),p(.457*s,.645,.26),p(.639*s,.844,1.2),p(.639*s,-.844,1.2));
      A.face(METAL,0x694530,p(-.455,.645*s,.26),p(.455,.645*s,.26),p(.636,.844*s,1.2),p(-.636,.844*s,1.2));
      A.beam(p(-.645,.844*s,1.2),p(.645,.844*s,1.2),.075,iron);
      A.beam(p(.639*s,-.844,1.2),p(.639*s,.844,1.2),.075,iron);
      for(const t of both)A.beam(p(s*.337,t*.428,.177),p(s*.541,t*.428,.177),.385,iron,.35,METAL);
    }
    A.face(ROCK,recess,p(-.449,-.642,.26),p(.449,-.642,.26),p(.449,.642,.26),p(-.449,.642,.26));
  }
}
function well(A){
  const n=15;
  const p=(i,h,r)=>[sin(i*tau/n)*r,h,cos(i*tau/n)*r];
  for(let i=0;i<n;i++){
    A.face(ROCK,granite,p(i,-.51,.95),p(i+1,-.51,.95),p(i+1,.76,.95),p(i,.76,.95),[.23,.27,.93,.94]);
    A.face(ROCK,ash,p(i,.78,1),p(i+.98,.78,1),p(i+.98,.78,.655),p(i,.78,.655));
    A.face(ROCK,0x66594c,p(i,0,.65),p(i+1,0,.65),p(i+1,.79,.65),p(i,.79,.65));
    A.face(ROCK,recess,p(i,.243,.658),p(i+1,.243,.658),[0,.25,0]);
  }
  for(const s of both)A.beam([s*.81,.68,0],[s*.81,2.07,0],.124,cedar);
  A.beam([-1.14,1.8,0],[1.14,1.8,0],.148,rot,.146);
  A.beam([-1.11,1.8,0],[-1.11,1.51,-.13],.043,iron,.066,METAL);
  A.beam([-1.11,1.51,-.13],[-1.37,1.51,-.13],.071,cedar);
  for(let i=0;i<6;i++){
    const v=.07*i-.22;
    A.beam([v,1.8,0],[v+.046,1.8,0],.22,ash,.219);
  }
  A.beam([0,1.8,-.091],[.013,.22,-.087],.028,oak);
}

function lamp(A){
  A.box(0,-.077,0,.386,.562,.396,granite,ROCK);
  A.turn(0,0,[[.16,.134],[.39,.121],[.43,.084],[2.343,.035],[2.39,.128],[2.472,.144]],iron,7);
  A.turn(0,0,[[2.459,.137],[2.906,.217]],0x6d795f,4);
  A.turn(0,0,[[2.901,.276],[2.937,.276],[3.1,.068],[3.18,.013]],copper,6);
  for(const i of both){
    A.beam([.139*i,2.446,0],[.211*i,2.919,0],.022,iron,.024,METAL);
    A.beam([0,2.446,.139*i],[0,2.919,.211*i],.022,iron,.024,METAL);
  }
}

// A little saturated wrack catches on the ironwork and on broken
// projections. Each strip spirals away from a support under its own weight.
function streamers(A,rng,p,size,up=false){
  const n=up?7:5;
  const [x,h,z]=p;
  for(let j=0;j<n;j++){
    const angle=tau*(j+rng())/n,r=(.12+.32*rng())*size;
    const a=cos(angle),b=sin(angle),v=(up?1:-1)*(.32+.67*rng())*size,w=.047*size;
    const c=picks(rng,[0x827837,0x4f5028,lichen,0x6c5831,0x6e7547]);
    const start=[x+r*.2*a,h,z+r*.2*b];
    const mid=[x+r*.48*a,h+.61*v,z+r*.48*b];
    const tip=[x+.15*size+r*a,h+v,z+r*b];
    const cross=[-b,0,a],turn=[cos(angle+.65),0,sin(angle+.65)];
    const l=offset(mid,turn,w*.73),right=offset(mid,turn,-w*.73);
    A.face(ROCK,c,offset(start,cross,w),offset(start,cross,-w),right,l,[.36,.36,.85,.72]);
    A.face(ROCK,c,l,right,tip,null,[.81,.75,1.2]);
  }
}
function fragment(A,rng,x,z,r){
  const y=A.floorAt(x,z)-.038,height=r*(.26+rng()*.51);
  const c=picks(rng,[0x68604d,0x797568,ash,granite,0x575344]);
  const verts=[];
  const top=[x+r*.19,y+height,z-.04*r];
  for(let j=0;j<5;j++){
    const a=(j+.43*rng())*tau/5;
    verts.push([x+r*cos(a),y-.036*rng(),z+.91*r*sin(a)]);
  }
  for(let j=0;j<5;j++){
    A.face(ROCK,c,verts[j],verts[(j+1)%5],top,null,[.45,.52,1.15]);
  }
}
function wash(A,rng,x,z,size){
  const n=8+floor(size*5);
  for(let j=0;j<n;j++){
    const angle=j*2.4;
    const r=size*j/n,dx=x+cos(angle)*r,dz=z+sin(angle)*.77*r;
    fragment(A,rng,dx,dz,(size-r)*(.18+.36*rng())+.085);
    if(j%2===1)streamers(A,rng,[dx,A.floorAt(dx,dz)-.026,dz],size*(.37+.41*rng()),true);
  }
}
function residue(A,rng){
  for(const [x,z,r] of [
    [-8.17,223.01,1.12],[-6.73,224.21,.94],[-2.21,222.9,.68],[-4.65,222.15,.62],
    [-.81,225.89,1.5],[-1.03,231.47,1.52],[-4.46,233.7,1.24],[-7.55,232.39,1.2],
    [-9.69,218.42,.94],[-6.33,220.73,.86],[-5.22,214.29,.81],[-3.16,211.64,.72],
    [3.67,216.87,.85],[5.51,221.96,.96],[6.72,225.44,.86],[8.38,229.39,.93],
    [10.26,224.76,1.11],[14.41,227.14,1.19],[12.53,237.18,1.59],[7.27,236.87,1.11],
    [1.32,234.38,1.08],[1.02,239.84,1.61],[6.86,240.81,.91],[-1.42,241.61,.83],
    [-12.03,219.04,1.51],[-14.41,224.57,.88],[-17.05,222.84,.98],[-18.1,214.32,1.57],
    [-11.09,232.28,1.05],[-13.72,236.47,1.15],[-17.11,239.46,1.13],[-18.57,231.83,.96],
    [-17.47,244.53,1.93],[-23.44,241.01,1.44],[-25.6,222.38,1.82],[-8.92,244.76,1.53]
  ])wash(A,rng,x,z,r);
  // Loose planks left from rail fences and the decayed boardwalk.
  for(const [x,z,angle] of [[-8.26,224.22,.29],[-7.94,231,.64],[1.76,232.35,.29],[4.88,220.76,.56],
    [-2.04,220.55,.73],[-11.73,212.29,1.86],[-12.42,218.4,1.57],[8.92,227.39,1.2],
    [5.28,236.32,-.62],[-13.39,238.97,.25],[-14.89,242.48,.86],[-23.24,223.27,.65]]){
    for(let k=0;k<3;k++){
      const startX=x+rng()*.7,startZ=z+.48*rng();
      const reach=.66+1.51*rng(),heading=angle+.41*rng();
      const endX=startX+reach*sin(heading),endZ=startZ+reach*cos(heading);
      A.beam([startX,A.floorAt(startX,startZ)+.041,startZ],[endX,A.floorAt(endX,endZ)+.047+k*.052,endZ],.154,k%2===0?rot:oak,.105);
    }
  }
}

// Broken paths of flat fieldstones fade under alluvium between buildings.
// Sample the floor under each stone independently so they follow the dip.
function lane(A,rng,x0,z0,x1,z1,width,deck=false){
  const span=hypot(x1-x0,z1-z0),dx=(x1-x0)/span,dz=(z1-z0)/span;
  const xyz=(f,w,h)=>{
    const x=x0+f*dx-w*dz,z=z0+f*dz+w*dx;
    return [x,A.floorAt(x,z)+h,z];
  };
  const rows=Math.ceil(span/(deck?.236:.455)),pitch=span/rows;
  if(deck){
    for(let i=0;i<rows;i++){
      if(rng()<.082)continue;
      const a=i*pitch,b=(i+.89)*pitch;
      const l=-width*(.49+.064*rng()),r=width*(.49+.068*rng());
      const y=.162+rng()*.035;
      A.face(WOOD,picks(rng,[ash,cedar,oak,rot]),xyz(a,l,y),xyz(a,r,y),xyz(b,r,y),xyz(b,l,y));
      A.face(WOOD,rot,xyz(a,l,.073),xyz(a,r,.073),xyz(a,r,y),xyz(a,l,y));
    }
    for(const s of both)for(let j=0;j<span;j+=1.47){
      const k=min(span,j+1.47);
      A.beam(xyz(j,s*width*.394,.086),xyz(k,s*width*.394,.086),.14,rot,.171);
    }
    return;
  }
  for(let j=0;j<rows;j++){
    const f=j*pitch;
    for(let u=-width*.5-.154*rng();u<width*.43;){
      const l=u+.027,r=u+.49+.31*rng();
      u=r;
      const h=.019+.088*rng();
      if(rng()<.12+.17*abs(u)/width)continue;
      const a=xyz(f,l,h),b=xyz(f+.031*rng(),r,h),c=xyz(f+pitch-.027,r-.051,h),d=xyz(f+pitch-.031,l+.046,h);
      A.face(ROCK,picks(rng,[granite,ash,0x756b54]),a,b,c,d,.58+.34*rng());
      A.face(ROCK,rot,a,b,offset(b,[0,-1,0],.15),offset(a,[0,-1,0],.15),.46);
    }
  }
}

function railFence(A,rng,x0,z0,x1,z1){
  const n=Math.ceil(hypot(x1-x0,z1-z0)/1.94);
  let old;
  for(let i=0;i<=n;i++){
    const x=x0+(x1-x0)*i/n,z=z0+(z1-z0)*i/n;
    const v=A.floorAt(x,z);
    const a=[x,v-.37,z];
    const broken=rng()<.19;
    const size=broken?.45:1.04+.09*rng();
    const b=[x+.192*rng()-.084,v+size,z+.18*rng()-.09];
    A.beam(a,b,.112,cedar,.11);
    if(old){
      for(const y of [.54,.875]){
        if(rng()<.17||(broken&&y>.6))continue;
        A.beam(mix(old[0],old[1],y),mix(a,b,y),.076,ash,.112);
      }
    }
    if(rng()<.4)streamers(A,rng,mix(a,b,.875),.64);
    old=[a,b];
  }
}

function square(A,rng,frame,landmarks){
  const at=(x,z,angle=0)=>frame(x,z,angle,A.floorAt(x,z));
  // Mine road, level crossing, plaza and the two boardwalks.
  lane(A,rng,-3.4,221.51,-.71,209.45,2.023);
  lane(A,rng,-16.84,217.76,6.46,216.43,1.755);
  lane(A,rng,-4.66,220.45,-12.72,222.52,1.547);
  lane(A,rng,-14.55,221.52,-14.52,232.41,1.543,true);
  lane(A,rng,-14.52,232.41,-15.73,236.06,1.27,true);
  lane(A,rng,6.48,216.63,5.72,231.29,1.43,true);
  lane(A,rng,5.72,231.29,5.55,239.27,1.22,true);
  lane(A,rng,-3.54,239.72,6.29,239.45,1.41);
  for(const args of [
    [-8.3,222.7,-8.65,233.52],[-8.65,233.52,-3.3,234.71],
    [-7.93,222.69,-5.44,222.47],[-1.34,222.41,.95,222.39],
    [1.14,222.55,1.61,233.71],[1.61,233.71,-2.17,234.71],
    [3.77,225.48,4.12,231.48],[-16.94,213.13,-7.44,213.71],
    [7.89,226.13,14.78,226.63],[-11.78,241.7,-12.43,246.8]
  ])railFence(A,rng,...args);
  const fountain=at(-8.72,218.91,.378);
  well(fountain);
  landmarks.well=new T.Vector3(...fountain.world([0,1,0]));
  for(const [x,z] of [[-6.4,221.32],[-13.91,218.09],[4.363,218.48],[4.54,233.45],[-12.37,238.32]]){
    lamp(at(x,z,rng()*.53));
  }
  engine(at(-20.51,244.16,-.926),landmarks);
  oreLine(A,rng);
  residue(A,rand(9127));
}

export function createSunkenTown(bed){
  const {frame,rng,finish}=builder(bed);
  const landmarks={};
  chapel(frame(-4,229,-.098,bed(-4,229)+.17,10.96),rng,landmarks);
  const huts=[
    // x, z, orientation, width, depth, wall height, roof rise, siding, roof, damaged slope, type
    [-21.6,216.6,-.73,5.34,6.16,3.11,1.34,0x9c7760,0x646359,-1],
    [-20.9,228,-1.38,6.04,6.45,3.62,1.38,0x995d45,0x544c42,0,'store'],
    [-22.1,236.83,-1.27,4.53,4.89,3.1,1.72,0xb5a689,0x646059,1,'stone'],
    [-5.41,244.58,-.12,6.55,6.21,3.38,1.73,0x8e7359,0x753f31,-1],
    [9.15,244.12,.42,5.85,5.89,3.08,1.23,0xa27752,0x514c3f,1],
    [11.79,232.9,1.39,5.92,6.45,3.13,1.72,0x9e9381,0x635950,0,'stone'],
    [11.83,220.87,.74,5.41,5.85,3.19,1.83,0x8e5547,0x695b48,-1]
  ];
  for(const [x,z,angle,...dimensions] of huts){
    const A=frame(x,z,angle,bed(x,z)+.065,6.3);
    cabin(A,rng,...dimensions);
    if(dimensions.at(-1)==='store')landmarks.store=new T.Vector3(...A.world([0,3,-3.41]));
  }
  square(frame(0,0,0,0),rng,frame,landmarks);
  return {group:finish(),landmarks};
}
