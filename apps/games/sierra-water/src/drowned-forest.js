// The remains of an old clinker-built lake boat and the forest that grew
// before the valley flooded. All dimensions are in metres. The geometry
// is static and shares one wood-grain map with the surrounding driftwood.
import * as T from 'three';
import {level,rand,clamp,smooth,noise} from './world.js';

const {PI,sin,cos,abs,min,max,hypot}=Math, TAU=2*PI;
const V=(x,y,z)=>new T.Vector3(x,y,z);
const up=V(0,1,0),across=V(1,0,0),forward=V(0,0,1);
const tone=(hex,k=1)=>new T.Color(hex).multiplyScalar(k);
const highWater=level(205),ceiling=highWater-1.15;

// Directional, tileable grain with wandering earlywood lines and a
// wider pattern of dark, waterlogged streaks. UVs follow the timber.
function grain(){
  const w=512,h=192,r=rand(5470);
  const pixels=new Uint8Array(4*w*h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=TAU*i/w,y=TAU*j/h;
    // Embed the tile on a torus to avoid seams across the broader
    // lichen stains. Fine irregular cracks follow the lumber grain.
    const a=cos(x)*(3.4+.85*cos(y)),b=3.4*sin(x)+1.4*sin(y);
    const mottle=noise(a,b)+.62*noise(3*a,3*b)+.42*noise(9*a,11*b)+.22*noise(17*a,26*b);
    const v=y+.029*sin(x*2+sin(5*y))+.009*sin(6*x+sin(11*y))+.018*mottle;
    const band=sin(17*v+1.4*sin(7*v)-.45*cos(2*x+3*v));
    const streak=sin(43*v+2.5*sin(8*v)+.7*sin(3*x));
    const grain=.81+.116*band+.121*streak+.26*(r()-.5)+.16*cos(5*v+sin(x));
    const line=1-.63*smooth(.83,1,streak)*smooth(-1,.7,sin(21*y+.8*cos(x)));
    const algae=.72*smooth(.07,.71,mottle);
    const q=255*clamp((grain+.17*mottle)*line,0,1),s=4*(i+j*w);
    pixels[s]=Math.round((1-.6*algae)*q);
    pixels[s+1]=Math.round((1-.39*algae)*q);
    pixels[s+2]=Math.round((1-.52*algae)*q);
    pixels[s+3]=255;
  }
  const map=new T.DataTexture(pixels,w,h,T.RGBAFormat);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// A sweep keeps its normals continuous along the length of the spar,
// but sharp across the corners of individual planks and split branches.
class Batch {
  p=[];uv=[];rgb=[];ix=[];
  constructor(seed,hull=false){this.r=rand(seed);this.hull=hull}
  vertex(p,c,k,u,v){
    if(this.hull){
      const {x,y,z}=p;
      const knot=noise(x*3.14+z*9.8,6.2*y+z*3.1);
      // Sagged frames, broken pitch seams and a submerged tide mark.
      // Sample by position so adjacent edges always move together.
      const sag=.017*noise(x*1.8+z*2.1,y*3)+.006*knot;
      this.p.push(x+.48*sag,y+sag,z+.68*sag);
      const wet=1-smooth(.43,1.38,y+.12*knot);
      k*=.99+.22*knot-.25*wet;
      this.rgb.push(c.r*k*(1-.19*wet),c.g*k,c.b*k*(1-.083*wet));
    }else{
      this.p.push(p.x,p.y,p.z);
      this.rgb.push(c.r*k,c.g*k,c.b*k);
    }
    this.uv.push(u,v);
  }
  cap(points,c,flip){
    const index=this.p.length/3;
    for(const p of points)this.vertex(p,c,1,p.x+p.y,p.z+p.y);
    for(let i=2;i<points.length;i++)
      this.ix.push(index,index+(flip?i:i-1),index+(flip?i-1:i));
  }
  sweep(sections,colours,weights=null,ends=true){
    const u=this.r(),v=this.r(),n=sections[0].length;
    let length=u;
    for(let j=0;j<sections.length;j++){
      const pts=sections[j],k=weights?.[j]??1;
      if(j)length+=pts[0].distanceTo(sections[j-1][0])*.47;
      let around=v;
      for(let i=0;i<n;i++){
        const a=pts[i],b=pts[(i+1)%n],c=colours[i],idx=this.p.length/3;
        this.vertex(a,c,k,length,around);
        around+=a.distanceTo(b)*1.25;
        this.vertex(b,c,k,length,around);
        if(j){
          const prev=idx-2*n;
          this.ix.push(prev,prev+1,idx,idx,prev+1,idx+1);
        }
      }
    }
    if(ends){
      const colour=ends.isColor?ends:colours[0];
      this.cap(sections[0],colour,true);
      this.cap(sections.at(-1),colour,false);
    }
  }
  along(path,axis,profile){
    const sections=[];
    for(let i=0;i<path.length;i++){
      const t=path[min(i+1,path.length-1)].clone().sub(path[max(0,i-1)]).normalize();
      let a=axis.clone().projectOnPlane(t);
      if(a.lengthSq()<.0001)a=(abs(t.y)<.85?up:forward).clone().projectOnPlane(t);
      a.normalize();
      const b=t.clone().cross(a);
      sections.push(profile(path[i],a,b,i));
    }
    return sections;
  }
  rail(path,width,height,c,axis=up){
    const sections=this.along(path,axis,(p,a,b)=>{
      a.multiplyScalar(.5*width);
      b.multiplyScalar(.5*height);
      return [p.clone().sub(a).sub(b),p.clone().add(a).sub(b),
              p.clone().add(a).add(b),p.clone().sub(a).add(b)];
    });
    this.sweep(sections,[c,c.clone().multiplyScalar(.88),c,c.clone().multiplyScalar(.71)]);
  }
  spar(path,radii,c,n=6,weights=null,ends=true,rough=0){
    const start=path[1].clone().sub(path[0]).normalize();
    const axis=abs(start.y)<.7?up:forward;
    const angles=[],colours=[];
    for(let i=0;i<n;i++){
      const a=TAU*(i+rough*.27*(this.r()-.5))/n;
      angles.push([cos(a),sin(a)]);
      colours.push(c.clone().multiplyScalar(1+rough*.54*(this.r()-.5)));
    }
    const sections=this.along(path,axis,(p,a,b,j)=>angles.map(([x,y])=>{
      const radius=(radii[j]??radii)*(1+rough*.18*(this.r()-.5));
      return p.clone().addScaledVector(a,radius*x).addScaledVector(b,radius*y);
    }));
    this.sweep(sections,colours,weights,ends);
  }
  mesh(parent,material,name){
    if(!this.ix.length)return;
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.rgb,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setIndex(this.ix);
    g.computeVertexNormals();g.computeBoundingSphere();
    const mesh=new T.Mesh(g,material);
    mesh.name=name;
    mesh.castShadow=mesh.receiveShadow=true;
    mesh.matrixAutoUpdate=false;
    parent.add(mesh);
    return mesh;
  }
}

const oak=0x94745a, pitch=0x453d35, faded=0xb29c79, copper=0x537a73;
const iron=0x403a34, hemp=0xb49a74;

// The sheer line rises towards the bow. The shallower bottom curves
// into nearly vertical topsides, then tapers to a raked stem.
function section(s,f,side,skin=0){
  const q=2*s-1;
  const width=.043+1.41*Math.pow(max(0,1-abs((s-.44)/.56)**2.4),.8);
  const keel=.095*q*q+.24*(1-s)**7+.37*s**8;
  const sheer=1.45+.22*q*q+.54*s**6;
  const a=1.48*f;
  const y=keel+(sheer-keel)*(.15*f+.85*(1-cos(a))/.90933);
  const z=width*(.044+.956*sin(a));
  return V(8.36*s-4.2+(.46*s**5-.16*(1-s)**6)*f,y-skin*cos(a),side*(z+skin*sin(a)));
}
function stations(a,b,count,at){
  const points=[];
  for(let i=0;i<=count;i++)points.push(at(a+(b-a)*i/count,i));
  return points;
}

function hull(batch){
  const r=batch.r;
  // A broken strake ends along several different fibres. The three
  // intermediate splinters keep the edges ragged even in silhouette.
  function strake(s0,s1,side,j,paint){
    const c=tone(paint,.72+.45*r());
    const split0=s0!==0,split1=s1!==1;
    const pieces=split0||split1?3:1;
    const f0=j/10,f1=(j+1)/10;
    const count=max(2,Math.ceil(23*(s1-s0)));
    const split=broken=>Array.from({length:pieces+1},()=>broken ? .008+.053*r() : 0);
    const first=split(split0),last=split(split1);
    for(let p=0;p<pieces;p++){
      const lo=f0+(f1-f0)*p/pieces;
      const hi=f0+(f1-f0)*(p+1)/pieces+.0003;
      const offset=f=>.062-.034*(f-f0)/(f1-f0);
      const sections=stations(0,1,count,t=>{
        const sa=s0+first[p]+t*(s1-s0-last[p]-first[p]);
        const sb=s0+first[p+1]+t*(s1-s0-last[p+1]-first[p+1]);
        return [section(sa,lo,side,offset(lo)),section(sb,hi,side,offset(hi)),
          section(sb,hi,side,offset(hi)-.057),section(sa,lo,side,offset(lo)-.057)];
      });
      const dark=c.clone().multiplyScalar(.52);
      if(pieces>1){
        // Do not draw coincident side faces between strips.
        const colours=[c,dark,c.clone().multiplyScalar(.74),dark];
        for(let i=0;i<4;i++){
          if((i===1&&p!==pieces-1)||(i===3&&p!==0))continue;
          const idx=batch.p.length/3;
          for(let b=0;b<=count;b++){
            const a=sections[b],v0=f0*1.9+j*.39+p*.058, u=b/count*(s1-s0)*4+s0;
            batch.vertex(a[i],colours[i],1,u,v0);
            batch.vertex(a[(i+1)%4],colours[i],1,u,v0+.058);
            if(b){
              const k=idx+2*b;
              batch.ix.push(k-2,k-1,k,k,k-1,k+1);
            }
          }
        }
        batch.cap(sections[0],tone(faded,.67),true);
        batch.cap(sections.at(-1),tone(faded,.67),false);
      }else batch.sweep(sections,[c,dark,c.clone().multiplyScalar(.74),dark]);
    }
  }
  for(const side of [-1,1]){
    // Lost topsides leave the skeleton visible from both shores.
    for(let j=0;j<10;j++){
      const paint=j===8?copper:j===9?faded:j<=3?0x5a4d3a:j===7?0x73523d:oak;
      if(side===-1&&j>2){
        strake(0,.31-(j-3)*.027+r()*.06,side,j,paint);
        strake(.53+(j-3)*.039+r()*.043,1,side,j,paint);
      }else if(side===1&&j>6){
        strake(0,.21+r()*.08,side,j,paint);
        strake(.35+r()*.11,1,side,j,paint);
      }else strake(0,1,side,j,paint);
    }
    for(const [a,b] of (side===-1?[[0,.176],[.799,1]]:[[0,.235],[.418,1]])){
      const path=stations(a,b,Math.ceil(23*(b-a)),s=>section(s,1.007,side,.005));
      batch.rail(path,.10,.175,tone(0xc2a985));
      batch.rail(stations(a,b,path.length-1,s=>section(s,.902,side,.063)),.047,.044,tone(0x513c2c));
    }
    // Steam-bent floor timbers meet at a keelson. Unique breaks and
    // stain patterns preserve a clean, readable rhythm as the boat drains.
    for(let i=0;i<18;i++){
      const s=.022+.056*i,lower=side<0&&s>.17&&s<.8;
      const height=lower?(i%4===0 ? .44+r()*.26 : .79+r()*.28):.995;
      const twist=lower?(r()-.51)*.37:0;
      const path=stations(.045,height,8,f=>section(s,f,side,-.064).add(V(.58*twist*f*f,-abs(twist)*f**3,twist*f**3)));
      batch.rail(path,.128,.107,tone(0xa68b6a,.82+.24*r()),across);
      if(lower&&height>.72){
        const p=path.at(-1);
        batch.spar([p,p.clone().add(V(.036,.11+r()*.15,-.025))],[.047,.005],tone(0xc6ac80),4);
      }
      if(!lower){
        const p=section(s,.962,side,.057);
        batch.spar([p,p.clone().add(V(0,0,.02*side))],.026,tone(iron),7);
      }
    }
  }
  const keel=stations(0,1,22,s=>section(s,0,1).setZ(0));
  batch.rail(keel,.245,.21,tone(pitch));
  batch.rail(keel.map(p=>p.clone().add(V(0,.19,0))),.175,.26,tone(0x694d3b));
  const stem=stations(0,1.08,10,f=>section(1,f,1).setZ(0));
  batch.rail(stem,.17,.21,tone(0x77553f),forward);
  batch.rail(stem.map(p=>p.clone().add(V(.086,0,0))),.14,.045,tone(iron),forward);

  for(let i=0;i<9;i++){
    const q=(i+.5)/9;
    const a=section(0,q,-1),b=section(0,q,1);
    if(i===7)b.z*=.58;
    batch.rail([a,b],.052+.205*q,.115,tone(i===7?copper:oak,.74+.35*r()));
  }
  // Remaining thwarts, the floorboards and a small section of foredeck.
  for(const s of [.135,.592,.808]){
    const a=section(s,.85,-1,-.088),b=section(s,.85,1,-.088);
    if(s===.592)a.add(V(-.16,-.32,.78));
    for(const offset of [-.085,.085]){
      const o=V(offset,0,0);
      batch.rail([a.clone().add(o),b.clone().add(o)],.081,.164,tone(0xa48765,.8+.24*r()));
    }
  }
  for(let i=0;i<7;i++){
    const z=(i-3)*.176;
    const end=2.25+r()*.72;
    const c=tone(0x80664c,.6+.5*r());
    if(i===1||i===2||i===4){
      batch.rail([V(-3.92,.42,z),V(-2+r()*.89,.29+.36*r(),z)],.078,.163,c);
      batch.rail([V(-.39+.51*r(),.48,z),V(end,.46,z)],.078,.168,c);
    }else batch.rail([V(-3.92,.42,z),V(end,.45,z)],.092,.167,c);
  }
  for(let i=0;i<8;i++){
    const s=.813+i*.023;
    batch.rail([section(s,1,-1),section(s,1,1)],.069,.19,tone(faded,.73+.32*r()));
  }
  // The angular silhouette of a collapsed gunwale amongst the ribs.
  batch.rail([V(-2.82,.61,-.9),V(-.69,.83,.89)],.116,.17,tone(0x8c7657));
  batch.rail([V(-3.14,.92,.18),V(-1.17,.57,-.82)],.069,.221,tone(0x705445));
  batch.rail([V(.26,.58,-.39),V(2.35,1.31,-.89)],.061,.197,tone(copper,.75));
}

function rig(batch){
  const r=batch.r;
  const mast=t=>V(.72-.174*t,.34+t,.026*t);
  const worn=tone(faded,.83),metal=tone(iron),rope=tone(hemp,.87);
  batch.spar([mast(0),mast(3.96)],[.16,.113],tone(oak),10,null,true,.4);
  for(let i=0;i<7;i++){
    const a=i*TAU/7;
    const p=mast(3.90).add(V(.073*cos(a),0,.073*sin(a)));
    const q=mast(4.05+.48*r()).add(V(.089*cos(a),0,.089*sin(a)));
    batch.spar([p,q],[.051,.005],tone(faded,.6+.35*r()),4);
  }
  for(const h of [.31,.89,1.08,3.56]){
    const a=.171-.012*h;
    batch.spar([mast(h),mast(h+.099)],a,metal,10);
  }
  // A cracked gaff, two braces and the frayed tail of the halyard.
  batch.spar([V(-3.42,1.25,-.56),mast(3.157)],[.069,.09],tone(0x816144),7);
  batch.rail([V(-.87,3.33,0),V(1.15,3.86,.17)],.082,.094,worn);
  const cable=(a,b,dip,size,col=rope)=>{
    const path=stations(0,1,12,t=>a.clone().lerp(b,t).addScaledVector(up,-4*dip*t*(1-t)));
    batch.spar(path,size,col,5,null,false);
  };
  cable(mast(3.71),V(4.57,2.28,.04),.29,.022);
  cable(mast(3.61),section(.107,1,1),.53,.016);
  cable(mast(3.4),section(.53,1,1),.18,.019);
  cable(mast(3.55),V(-3.42,1.25,-.56),.21,.013);
  batch.spar(stations(0,1,28,t=>mast(3.48+.22*t).add(V(.14*cos(25*t),0,.14*sin(25*t)))),.027,rope,5);
  batch.spar([V(-.82,3.34,.03),V(-.71,2.52,.07),V(-.6,1.91,.04),V(-.52,1.5,.04)],
    [.021,.019,.015,.007],rope,5);

  // Waterlogged remnants of the old net are caught on the dipping spar.
  const net=tone(0x847c59);
  const scraps=[4,4,5,6,5,6,8,9,6,4,3,2,2,2];
  const knot=(i,j)=>{
    const u=.12+.033*i,t=j/9;
    return V(-3.42,1.25,-.56).lerp(mast(3.157),u)
      .add(V(.023*sin(i+2*j)+.39*t,-.143*j,-.047-.21*t+.039*cos(i)));
  };
  for(let i=0;i<scraps.length;i++){
    const n=scraps[i];
    const netting=Array.from({length:n+1},(_,j)=>knot(i,j));
    batch.spar(netting,i===0 ? .016 : .009,net,3,null,false);
    if(i===0)continue;
    for(let j=1;j<=min(n,scraps[i-1]);j++)
      batch.spar([knot(i-1,j),knot(i,j)],.009,net,3,null,false);
  }

  // A sun-faded cork ring and hand-line still hang on the port frame.
  const buoy=a=>V(3.29+.339*sin(a),1.43+.339*cos(a),-.912+.13*sin(a)-.021*cos(a));
  for(let i=0;i<8;i++){
    const s=i*PI/4;
    batch.spar(stations(s,s+PI/4,5,buoy),.082,tone(i%2?0xd78657:0xdfc69c),7,null,false);
  }
  cable(buoy(PI/4),section(.90,1,-1),.06,.017);
  cable(buoy(-PI/4),section(.82,1,-1),.06,.017);
  const coil=stations(0,1,65,t=>V(3.03+.24*cos(26*t),1.795+.061*cos(26*t)+.093*t,.26+.32*sin(26*t)));
  batch.spar(coil,.022,rope,5);
  for(const side of [-1,1]){
    const p=section(.115,.993,side);
    batch.spar([p,p.clone().add(V(0,.19,0))],.049,metal,7);
    batch.spar([p.clone().add(V(-.095,.166,0)),p.clone().add(V(.095,.166,0))],.034,metal,7);
  }
  // Heel of the broken rudder, including its surviving bronze gudgeon.
  for(let i=0;i<3;i++){
    const p=V(-4.33-i*.133,.19+.17*i,0);
    batch.rail([p,p.clone().add(V(-.15,1.47-.16*i,0))],.135,.079,tone(0x694e3d),across);
  }
  batch.rail([V(-4.79,1.18,-.04),V(-4.28,1.23,-.04)],.097,.138,tone(0x586962));
}

// Local X runs from the transom to the prow, Z from port to starboard.
// Ground using several actual hull sections, not just the boat's centre.
function placeWreck(group,material,bed){
  const batch=new Batch(4651,true);
  hull(batch);rig(batch);
  const wreck=new T.Group();
  wreck.name='Wreck of the lake ferry';
  const shape=batch.mesh(wreck,material,'Clinker, ribs and broken rigging');
  const x=-10,z=205,heading=.495;
  const dx=3.8*cos(heading),dz=3.8*sin(heading);
  const pitchAngle=clamp(Math.atan2(bed(x+dx,z+dz)-bed(x-dx,z-dz),7.6),-.22,.22);
  wreck.rotation.set(-.31,-heading,pitchAngle,'YZX');
  const contact=[];
  for(let i=0;i<16;i++){
    let limit=-Infinity;
    for(const side of [-1,1])for(const h of [0,.14,.31,.46,.66]){
      const q=section(.07+.055*i,h,side,.063).applyQuaternion(wreck.quaternion);
      limit=max(limit,bed(x+q.x,z+q.z)-q.y);
    }
    contact.push(limit);
  }
  contact.sort((a,b)=>a-b);
  const pos=shape.geometry.attributes.position;
  let high=-Infinity;
  const p=new T.Vector3();
  for(let i=0;i<pos.count;i++)
    high=max(high,p.fromBufferAttribute(pos,i).applyQuaternion(wreck.quaternion).y);
  wreck.position.set(x,min(ceiling-high,contact[8]-.108),z);
  wreck.updateMatrixWorld();
  group.add(wreck);
  return wreck;
}

function cargo(batch,bed){
  const r=batch.r;
  // Oak barrel on its side. The staves have separate sun-bleached faces.
  const x=-6.45,z=202.63;
  const end=V(.89,-.03,-.43).normalize();
  const dir=V(-end.z,0,end.x);
  const barrel=V(x,bed(x,z)+.286,z);
  const center=s=>barrel.clone().addScaledVector(end,s);
  const point=(s,a,off=0)=>{
    const rad=.333-.35*s*s+off;
    return center(s).addScaledVector(up,rad*cos(a)).addScaledVector(dir,rad*sin(a));
  };
  for(let i=0;i<16;i++){
    const a=i*TAU/16,b=(i+.97)*TAU/16;
    const c=tone(oak,.73+.39*r());
    batch.sweep(stations(-.43,.43,5,s=>[point(s,a),point(s,b),point(s,b,-.035),point(s,a,-.035)]),
      [c,tone(pitch),tone(pitch),tone(pitch)]);
  }
  for(const s of [-.35,-.17,.17,.35])
    batch.spar([center(s-.021),center(s+.021)],.346-.35*s*s,tone(iron),16,null,false);
  batch.spar([center(-.425),center(.425)],.249,tone(0x785839),16);

  // Drift lines along the contour catch planks from the missing side.
  const surface=(x,z,y=.01)=>V(x,bed(x,z)+y,z);
  for(let i=0;i<14;i++){
    const x=-15.6+r()*9.1,z=200.7+r()*1.55;
    const a=-.62+1.1*r(),length=.36+r()**2*1.9;
    batch.rail(stations(0,1,4,s=>surface(x+length*s*cos(a),z+length*s*sin(a))),
      .055,.064+.133*r(),tone(i===2?copper:i===7?faded:oak,.68+.34*r()));
  }
  const stick=t=>surface(-12.3+2.7*t,202.27+.50*t,.036);
  batch.spar(stations(0,.69,4,stick),[.043,.039,.039,.036,.04],tone(faded),6);
  batch.rail(stations(.68,1,3,stick),.048,.195,tone(0x986849));
}

// The cobbled path ends at a collapsed ferry landing. The foremost pile
// has pulled away, leaving the two ends of the broken painter in the mud.
function landing(batch,bed,wreck){
  const r=batch.r;
  const site=(x,z,h=0)=>V(x,bed(x,z)+h,z);
  const at=(i,side,h=0)=>{
    const z=209.29-.315*i-.106*side;
    const x=-.77+.042*i+1.08*side;
    return site(x,z,.061+.014*i+h);
  };
  for(const side of [-1,1]){
    const log=stations(0,11,6,i=>at(i,.74*side,-.093));
    batch.rail(log,.168,.19,tone(pitch,.74));
  }
  for(let i=0;i<12;i++){
    if(i===8||i===10)continue;
    const a=at(i,-1),b=at(i,1);
    if(i===4||i===9){
      a.z+=.186;
      b.x-=1.1;
      b.y-=.116;
    }
    if(i===11){
      a.z-=.16;
      a.y-=.154;
    }
    batch.rail([a,b],.082,.24+.073*r(),tone(0x94846b,.58+.46*r()));
  }
  const ironBand=tone(iron,.97),line=tone(hemp,.78);
  let post;
  for(const side of [-1,1])for(const i of [6,11]){
    const p=at(i,1.05*side,-.49);
    const axis=V(i===11 ? .135*side : .042,1,i===6 ? .083 : -.106);
    const h=i===6&&side===-1?1.53 : i===11&&side===1?1.24:.84;
    const point=t=>p.clone().addScaledVector(axis,t);
    batch.spar([p,point(h)],[.175,.14],tone(oak),10,[.38,1.16],tone(faded),.66);
    batch.spar([point(h-.166),point(h-.103)],.157,ironBand,10,null,false);
    if(i===6&&side===-1)post=point(.91);
  }
  const turn=t=>post.clone().add(V(-.179*cos(t*TAU*3),.215*t,.179*sin(t*TAU*3)));
  batch.spar(stations(0,1,42,turn),.038,line,5);
  const drape=(start,dx,dz,curve)=>{
    const path=stations(0,1,22,t=>{
      const s=sin(PI*t),u=t*t*(1.86-.86*t);
      const x=start.x+dx*u+.082*sin(18*t)*s;
      const z=start.z+dz*u+curve*s+.131*sin(9*t)*s;
      const p=site(x,z,.032);
      p.y+=(start.y-bed(start.x,start.z)-.032)*(1-smooth(-.07,.55,t));
      return p;
    });
    path[0]=start;
    batch.spar(path,.035,line,5);
    const end=path.at(-1);
    for(let i=0;i<4;i++){
      const x=end.x+Math.sign(dx)*(.08+.18*r()),z=end.z+.16*r()-.08;
      batch.spar([end,site(x,z,.019)],[.019,.004],line,4);
    }
  };
  drape(turn(1),-1.13,-.36,.13);
  drape(wreck.localToWorld(V(4.57,2.27,0)),1.12,.35,-.19);
}

function byTheRoots(batch,bed,x,z,h){
  const r=batch.r;
  const y=bed(x,z),rho=.116+.022*h+.089*r();
  const a=TAU*r(),tip=min(h,ceiling-y-.65);
  const lean=tip*(.025+.24*r()**3);
  const twist=2.73*r();
  const axis=t=>V(x+t*lean*cos(a)+.117*sin(5*t)*sin(twist),y+tip*t,
                  z+t*lean*sin(a)+.133*sin(4.4*t)*cos(twist));
  const old=r(),bark=tone(old>.65?0x8e8272:old>.16?0x60554a:0x463e36,.72+.41*r());
  const heart=tone(0xba9c73,.63+.32*r());
  const split=.26+.28*r();
  const bottom=axis(0).addScaledVector(up,-.31);
  const trunk=[bottom,...[0,.075,.2,.49,.71,.94,1].map(axis)];
  batch.spar(trunk,[1.58,1.46,1.09,.99,.83,.7,split+.04,split].map(k=>k*rho),
    bark,tip>4?7:6,[.26,.39,.61,.81,.91,1,1.11,1.22],heart,.87);

  // Torn fibres break up the outline of the split leaders.
  for(let j=0;j<3;j++){
    const angle=a+j*2.09,d=split*rho*.58;
    const base=axis(1).add(V(d*cos(angle),-.095,d*sin(angle)));
    const peak=base.clone().add(V(.6*d*cos(angle),.19+.38*r(),.6*d*sin(angle)));
    batch.spar([base,peak],[d,.002],j===0?heart:bark,4,null,false,.5);
  }
  const roots=4+Math.floor(3*r());
  for(let j=0;j<roots;j++){
    const dir=a+TAU*(j+.51*r())/roots,run=rho*(2.3+2.9*r());
    const at=(t,dy,drift=0)=>{
      const q=x+t*run*cos(dir+drift),u=z+t*run*sin(dir+drift);
      const floor=bed(q,u);
      return V(q,min(ceiling-.37,floor+dy),u);
    };
    const path=[axis(0).addScaledVector(up,rho*1.76),at(.32,.19,.07),at(.68,.068,-.16),at(1,-.14,.08)];
    batch.spar(path,[.73*rho,.48*rho,.27*rho,.06*rho],bark,5,[.72,.67,.49,.32],false,.65);
  }
  if(tip<1.85)return;
  const count=Math.floor((3+tip*(.72+r()*.96))*(old>.16?1:.47));
  let angle=a;
  for(let i=0;i<count;i++){
    const t=.19+.79*(i+.52*r())/count;
    const base=axis(t),q=angle+=2.39+r()*.46;
    const run=min(2.94,(.46+.93*tip**.55)*(.26+.78*r())*(1.08-.25*t));
    const lift=(-.56+.94*r()+.176*t)*run;
    const reach=(u,turn,dy)=>{
      const p=base.clone().add(V(run*u*cos(q+turn),u*lift+dy,run*u*sin(q+turn)));
      p.y=min(ceiling-.15,p.y);
      return p;
    };
    const path=[base,reach(.3,0,.127),reach(.74,.133*sin(7*q),.087),reach(1,.23*cos(q),.168+r()*.29)];
    const thick=rho*(.21+.23*r())*(1.1-.46*t);
    batch.spar(path,[thick,.68*thick,.39*thick,.15*thick],bark,4,[.69,1,.98,1.19],false,.38);
    if(run<.84)continue;
    for(let j=1;j<=2;j++){
      const side=j===1?-1:1,stem=path[j];
      const q1=q+side*(.38+.42*r()),len=run*(.24+.38*r());
      const end=stem.clone().add(V(len*cos(q1),len*(r()-.16),len*sin(q1)));
      end.y=min(ceiling-.12,end.y);
      const elbow=stem.clone().lerp(end,.49).add(V(.096*sin(q1),-.073,.082*cos(q1)));
      batch.spar([stem,elbow,end],[thick*.41,thick*.23,.007],bark,3,null,false);
    }
  }
}

function windfall(batch,bed,x,z,dx,dz){
  const bark=tone(0x72614c);
  const trunk=stations(0,1,7,t=>{
    const q=x+t*dx+.161*sin(4*t),u=z+t*dz+.08*sin(7*t);
    return V(q,bed(q,u)+.156-.18*t,u);
  });
  if(trunk.some(p=>highWater-p.y<3.5))return;
  batch.spar(trunk,[.275,.22,.19,.16,.13,.128,.104,.092],bark,7,null,tone(faded),.55);
  for(let i=1;i<7;i++){
    const q=2.4*i,s=trunk[i],r=.25+.65*batch.r();
    batch.spar([s,s.clone().add(V(r*cos(q),r*.46,r*sin(q)))],[.076,.023],bark,5);
  }
}

// The trees form isolated drowned copses instead of tracing a contour.
// A wide opening keeps the original valley road and village in view.
export function createDrownedForest(bed){
  const group=new T.Group();
  group.name='Old shoreline';
  const material=new T.MeshLambertMaterial({map:grain(),side:T.DoubleSide,vertexColors:true});
  const wreck=placeWreck(group,material,bed);
  const drift=new Batch(74766);
  if(bed(-6.45,202.63)<ceiling-1) cargo(drift,bed);
  if(bed(-.71,209.45)<ceiling-1.9)landing(drift,bed,wreck);
  drift.mesh(group,material,'Lost cargo and drift lines');
  let trees=0;
  for(const side of [-1,1]){
    const batch=new Batch(531+side),r=batch.r;
    const centres=side<0?[[-36,212],[-42,221],[-31,238],[-42,248]]:
      [[33,211],[23,226],[35,236],[30,248]];
    const sites=[];
    for(const [x0,z0] of centres){
      const n=5+Math.floor(6*r()),limit=sites.length+n;
      for(let i=0;i<4*n;i++){
        const x=x0+12*(r()-r()),z=z0+13*(r()-r());
        if(z<205||z>253||(side<0?(x< -44||x> -29):(x<20||x>40)))continue;
        const depth=highWater-bed(x,z);
        if(depth<3.5||sites.some(s=>hypot(s.x-x,s.z-z)<2.17))continue;
        const h=.71+min(depth-2.5,9.65)*r()**1.6;
        sites.push({x,z});
        byTheRoots(batch,bed,x,z,h);
        trees++;
        if(sites.length>=limit)break;
      }
    }
    for(const [x,z,dx,dz] of side<0 ? [[-33,212,-5,3],[-41,234,6,-1],[-40,249,1,-6]]:
      [[38,208,-5,5],[32,230,4,-2],[32,249,-6,1]])windfall(batch,bed,x,z,dx,dz);
    batch.mesh(group,material,side<0?'West snag stand':'East snag stand');
  }
  return {group,wreck,trees};
}
