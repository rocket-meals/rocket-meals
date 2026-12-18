// Original small-scale meshes. Build a single indexed surface for each
// independently animated rigid part, including trim, stitching and decals.
import * as T from 'three';
import {clamp, smooth} from './world.js';

const TAU=2*Math.PI;
const {sin,cos,abs,sqrt,pow}=Math;
const vec=(x,y,z)=>new T.Vector3(x,y,z);
const curve=(x,e)=>Math.sign(x)*pow(abs(x),e);
const RUBBER=0x181e22, BLACK=0x0e1318, WEBBING=0x2d3436, LIGHT=0xd9e4da;
const COAT=0x186e87, SLEEVE=0x195675, SEAM=0x123748, DARK=0x183040;
const RED=0xd34226, TRIM=0x92231c, GOLD=0xf4ae31;

// A shared surface with a per-vertex finish. The wet polymer and woven
// fabrics use different sheen and a faint reflected sky at grazing angles.
function finish(sunDir) {
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:1});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.sunDir={value:sunDir};
    const varyings='varying float gloss; varying vec3 localP, deckRay;\n';
    shader.vertexShader='attribute float finish; uniform vec3 sunDir;\n'+varyings+shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        gloss=abs(finish); localP=position;
        deckRay=finish<0.?inverseTransformDirection(sunDir,modelMatrix):vec3(0.);
      `);
    shader.fragmentShader=varyings+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`
        // The integer part selects a surface family, the fraction its
        // roughness. Only the cockpit resolves stitches and carbon tow.
        float kind=floor(gloss);
        float px=length(fwidth(localP));
        float close=1.-smoothstep(1.18,1.84,length(vViewPosition));
        float resolved=close*(1.-smoothstep(.0011,.0036,px));
        vec3 p=fract(floor(localP*215.)*.1031);
        p+=dot(p,p.yzx+33.33);
        float grain=fract((p.x+p.y)*p.z)-.5;
        float fine=(1.-smoothstep(.003,.016,px))*(1.-.71*close);
        float roughnessFactor=clamp(fract(gloss)+grain*.16*fine,.19,.99);
        diffuseColor.rgb*=1.+fine*grain*.17;
        float glisten=0.;
        if(close>0.&&kind>0.){
          if(kind==1.){
            // Crossed carbon bundles on a 32 mm diameter tube. An integer
            // repeat count keeps the weave continuous around the shaft.
            float a=atan(localP.x,localP.z)*32.;
            float r=2000.*localP.y;
            float tow=mix(cos(a+r),cos(a-r),.5+.5*sin(.5*a))*resolved;
            diffuseColor.rgb*=1.+.36*tow;
            roughnessFactor+=.061*tow;
            glisten=resolved*(.006+.006*tow);
          }else if(kind==2.||kind==3.){
            // A flat-felled seam runs over the forearm folds. The grid
            // represents the heavier yarns in the ripstop fabric.
            float sleeve=step(2.5,kind);
            float path=mix(abs(localP.y)-.37,localP.y,sleeve);
            float course=mix(localP.x+.029,
              localP.z-.011+.011*smoothstep(.094,.194,localP.y),sleeve);
            float thread=1.-smoothstep(.00012,.00092,abs(abs(course)-.0022));
            float stitch=thread*smoothstep(-.37,.2,cos(path*1510.));
            float tape=1.-smoothstep(.003,.005,abs(course));
            float weft=cos(path*1160.);
            float warp=cos(atan(localP.x,localP.z)*68.);
            float yarn=smoothstep(.69,.98,max(weft,warp));
            diffuseColor.rgb*=1.+resolved*(.149*yarn-.44*tape);
            diffuseColor.rgb+=vec3(.094,.133,.138)*resolved*stitch;
          }else if(kind==4.){
            // Small pinned beads on the moulded deck and blade. Their
            // attachment points rotate rigidly with the two surfaces.
            vec2 uv=vec2(localP.x,dot(deckRay,deckRay)>.01?localP.z:localP.y)*58.;
            vec3 seed=fract(floor(uv).xyx*vec3(.1031,.1137,.0973));
            seed+=dot(seed,seed.yzx+31.32);
            vec3 rnd=fract((seed.xxy+seed.yzz)*seed.zyx);
            vec2 d=fract(uv)-.5-.54*(rnd.xy-.5);
            float radius=.075+.132*rnd.z*rnd.z;
            float r2=dot(d,d)/(radius*radius);
            float size=close*(1.-smoothstep(.0016,.0078,px));
            float bead=size*smoothstep(.21,.57,rnd.z)*(1.-smoothstep(.31,1.15,r2));
            vec2 lightSpot=d/radius-vec2(.26,.24);
            glisten=bead*(.013+.198*(1.-smoothstep(.044,.36,dot(lightSpot,lightSpot))));
            diffuseColor.rgb*=1.-.34*bead;
            roughnessFactor=mix(roughnessFactor,.184,bead);
          }
        }
      `)
      // The shadow atlas is static. Test the deck's sun rays against a
      // soft ellipsoid around the paddler instead of baking a dark patch.
      .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
        if(dot(deckRay,deckRay)>.01){
          vec3 scaleInv=vec3(4.25,2.7,5.6);
          vec3 rel=(localP-vec3(0.,.49,-.116))*scaleInv;
          vec3 ray=normalize(deckRay*scaleInv);
          float d=length(rel+ray*max(0.,-dot(rel,ray)));
          float lit=mix(.09,1.,smoothstep(.8,1.17,d));
          reflectedLight.directDiffuse*=lit;
          reflectedLight.directSpecular*=lit;
        }
      `)
      .replace('#include <opaque_fragment>',`
        vec3 nV=normalize(vViewPosition);
        vec3 wr=inverseTransformDirection(reflect(-nV,normal),viewMatrix);
        float grazing=pow(1.-max(dot(normal,nV),0.),4.);
        vec3 fill=mix(vec3(.024,.073,.069),vec3(.46,.61,.79),smoothstep(.01,.53,wr.y));
        outgoingLight+=fill*(.044+grazing*.6)*pow(1.-roughnessFactor,1.35);
        outgoingLight+=diffuseColor.rgb*vec3(.045,.073,.077);
        outgoingLight+=vec3(.79,.91,1.)*glisten;
        #include <opaque_fragment>
      `);
  };
  return mat;
}

export class Surface {
  constructor(){
    this.pos=[];this.col=[];this.rough=[];this.index=[];
    this.color=new T.Color();
  }
  vertex(x,y,z,paint,rough,shade=1) {
    this.pos.push(x,y,z);
    const c=this.color.setHex(paint);
    this.col.push(c.r*shade,c.g*shade,c.b*shade);
    this.rough.push(rough);
  }
  // Surface sampler returns position, colour, roughness and ambient shading.
  grid(sides,steps,point,closed=true,reverse=false) {
    const offset=this.pos.length/3,cols=closed?sides:sides+1;
    for(let j=0;j<=steps;j++)for(let i=0;i<cols;i++) {
      this.vertex(...point(i/sides,j/steps,j));
      if(i===sides||j===steps)continue;
      const a=offset+j*cols+i,b=offset+j*cols+(i+1)%cols;
      if(reverse)this.index.push(a,a+cols,b, b,a+cols,b+cols);
      else this.index.push(a,b,a+cols, b,b+cols,a+cols);
    }
  }
  // Vertical rings [height, lateral radius, depth, centre-z, shade, centre-x].
  rings(paint,profile,rough=.63,round=1,sides=24,fold) {
    this.grid(sides,profile.length-1,(u,t,j)=>{
      const [y,rx,rz,z=0,shade=1,x=0]=profile[j];
      const a=u*TAU, dr=fold?fold(a,t,j):0;
      return [x+(rx+dr)*curve(sin(a),round),y,z+(rz+dr)*curve(cos(a),round),
        paint,rough,shade*clamp(1+dr*14,.68,1.13)];
    });
  }
  oval(paint,x,y,z,rx,ry,rz,rough=.63,segments=12) {
    this.grid(segments,Math.ceil(segments*.54),(u,t)=>{
      const a=TAU*u,b=(t-.5)*Math.PI,r=cos(b);
      return [x+rx*sin(a)*r,y+ry*sin(b),z+rz*cos(a)*r,paint,rough,.68+.32*t];
    });
  }
  // Rounded webbing, panel or fastener.
  pad(paint,x,y,z,w,h,d,rough=.63,angle=0) {
    const end=Math.min(.012,h*.21);
    const first=this.pos.length;
    this.rings(paint,[
      [y-h/2,.0001,.0001,z,.55,x],[y-h/2,.43*w,.44*d,z,.8,x],
      [y-h/2+end,w/2,d/2,z,.89,x],[y+h/2-end,w/2,d/2,z,1,x],
      [y+h/2,.45*w,.44*d,z,1,x],[y+h/2,.0001,.0001,z,1,x]
    ],rough,.38,12);
    if(angle)for(let i=first;i<this.pos.length;i+=3) {
      const px=this.pos[i]-x,py=this.pos[i+1]-y;
      this.pos[i]=x+px*cos(angle)-py*sin(angle);
      this.pos[i+1]=y+py*cos(angle)+px*sin(angle);
    }
  }
  tube(paint,r,coords,rough=.55,closed=false,steps=coords.length*2) {
    const knots=coords.map(p=>vec(...p));
    const path=knots.length===2?new T.LineCurve3(...knots):new T.CatmullRomCurve3(knots,closed);
    path.arcLengthDivisions=Math.max(12,steps*3);
    const frames=path.computeFrenetFrames(steps,closed);
    const points=path.getSpacedPoints(steps);
    this.grid(6,steps,(u,t,j)=>{
      const n=frames.normals[j],b=frames.binormals[j],p=points[j],a=u*TAU;
      return [p.x+r*(n.x*cos(a)+b.x*sin(a)),p.y+r*(n.y*cos(a)+b.y*sin(a)),
        p.z+r*(n.z*cos(a)+b.z*sin(a)),paint,rough];
    });
  }
  mesh(parent,material,name,deck=false) {
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(this.pos,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(this.col,3));
    geo.setAttribute('finish',new T.Float32BufferAttribute(deck?this.rough.map(v=>-v):this.rough,1));
    geo.setIndex(this.index);
    geo.computeVertexNormals();
    const mesh=new T.Mesh(geo,material);
    mesh.name=name; mesh.receiveShadow=true; parent.add(mesh);
    return mesh;
  }
}

// A 2.76 m creek boat. The chine rolls into a shallow planing hull. The bow
// has more volume and rocker, the stern deck drops away behind the cockpit.
function creekBoat(parent,material) {
  const shell=new Surface();
  const beam=z=>.342*pow(Math.max(.00008,1-(z/1.38)**2),.72)*(1-.045*z);
  const rail=z=>.064+.033*z+.127*pow(abs(z/1.38),3.75);
  const cap=z=>.057+.071*Math.exp(-((z-.325)**2)*3.5);
  function deck(x,z) {
    const u=abs(x)/beam(z);
    const channel=.011*Math.exp(-((u-.61)**2)*124)*smooth(.45,.74,abs(z));
    return rail(z)+cap(z)*sqrt(Math.max(0,1-pow(u,2.55)))-channel;
  }
  shell.grid(52,80,(u,t)=>{
    const z=(t*2-1)*1.38,a=TAU*u;
    const x=-beam(z)*curve(sin(a),.91),up=cos(a);
    const y=up>=0?deck(x,z):rail(z)-(.109+.104*sqrt(1-(z/1.38)**2))*pow(-up,.61);
    const k=clamp((abs(z+.10)-.32)*4+.36+abs(x),.4,1);
    const stripe=up<-.17?0xab2f12:up<-.04?0x472725:up<.09?0xffa02b:0xf36218;
    return [x,y,z,stripe,4.382,.94*k*(.93+.052*cos(28*z-5*x)+.045*sin(42*x+35*z))];
  });
  // Close the blunt, reinforced ends.
  for(const end of [-1,1]){
    const z=end*1.37;
    shell.oval(0xd9400e,0,rail(z)-.019,z,.048,.089,.024,.42);
    shell.oval(0x52291e,0,rail(z)-.024,z,.049,.025,.031,.43);
  }
  // Lay the decals along the deck crown, lifting them slightly off the skin.
  function decal(z0,z1,x0,x1,w,paint) {
    shell.grid(1,8,(u,t)=>{
      const x=x0+(x1-x0)*t+(u-.5)*w,z=z0+(z1-z0)*t;
      return [x,deck(x,z)+.003,z,paint,.36];
    },false,z1>z0);
  }
  for(const side of [-1,1]) {
    for(const end of [-1,1]) {
      const start=end>0?.55:.61;
      for(const [offset,paint,w] of [[0,0xc93010,.031],[.043,0xff9b32,.016],[.063,0xfbc969,.006]]) {
        shell.grid(1,22,(u,t)=>{
          const z=end*(start+.705*t),x=side*(beam(z)*(.82-.17*t)-offset*(1-.55*t)+w*(u-.5));
          return [x,deck(x,z)+.004,z,paint,.35];
        },false,end===side);
      }
      const line=[];
      for(let i=0;i<=9;i++) {
        const z=end*(.65+i*.066),x=side*beam(z)*.87;
        line.push([x,deck(x,z)+.003,z]);
      }
      shell.tube(0xa52a0b,.006,line,.33);
      for(const j of [0,5,9]) {
        const [x,y,z]=line[j];
        shell.oval(RUBBER,x,y-.003,z,.03,.015,.029);
        shell.oval(0xb1b3aa,x,y+.011,z,.009,.003,.009,.25);
      }
      // Grab handles at bow and stern.
      const grip=[.094,.065,.036,0].map((x,i)=>{
        const z=end*(1.115+.024*i);
        return [side*x,deck(x,z)+(i===0?.01:.04),z];
      });
      shell.tube(BLACK,.0145,grip,.41);
      shell.oval(RUBBER,...grip[0],.031,.017,.038);
      shell.oval(0x999e9e,grip[0][0],grip[0][1]+.015,grip[0][2],.007,.005,.007);
    }
    // Cross-deck bungees with countersunk eyelets.
    const cord=[];
    for(let j=0;j<=12;j++) {
      const z=-.64-.38*j/12,x=side*(.162-.286*j/12);
      const lift=smooth(.218,.119,Math.hypot(x,z+.84));
      const y=deck(x,z)+.012;
      cord.push([x,y+(.177-y)*lift+(side>0?.009:0),z]);
    }
    shell.tube(RUBBER,.0054,cord,.5);
    for(const j of [0,12])shell.oval(BLACK,...cord[j],.023,.014,.032);
    // Small white and charcoal mountain insignia.
    decal(.81,.925,.094*side,.008*side,.021,LIGHT);
    decal(.814,.88,.054*side,.007*side,.018,RUBBER);
    for(let j=0;j<3;j++)decal(.456+j*.047,.511+j*.047,.208*side,.174*side,.024,j===0?LIGHT:BLACK);
  }
  // Dry storage hatch with a fluted retaining ring.
  const hatch=-.84;
  shell.rings(RUBBER,[[.092,.12,.122,hatch],[.153,.125,.124,hatch],[.164,.111,.112,hatch],
    [.158,.098,.098,hatch],[.158,.001,.001,hatch]],.59,.98,32);
  shell.oval(0x374247,0,.158,hatch,.091,.009,.091);
  // Raised coaming and tensioned neoprene skirt at the waist.
  const rim=(a,r=1)=>[.273*sin(a)*r,.213+.019*cos(a),-.082+.47*cos(a)*r];
  const edge=Array.from({length:32},(_,i)=>rim(i*TAU/32));
  shell.grid(48,4,(u,t)=>{
    const [x,y,z]=rim(u*TAU,1+.069*(1-t)**2);
    const base=deck(x,z)-.009;
    return [x,base+(y-base)*t,z,t>.7?BLACK:0xb43514,.39,.9-t*.48];
  });
  shell.tube(BLACK,.024,edge,.55,true);
  shell.tube(0x393e3b,.005,edge.map(([x,y,z])=>[1.08*x,y+.011,z+(z+.082)*.047]),.42,true);
  shell.grid(52,11,(u,t)=>{
    const a=TAU*u,[x,y,z]=rim(a,1-t);
    const wrinkle=(sin(a*28+t*1.5)+.6*sin(a*17-3*t))*sin(Math.PI*t);
    return [x+.148*sin(a)*t,y+.015+.013*t+.087*t**4+.007*wrinkle,
      z+(.113*cos(a)-.087)*t,0x272e31,.71,.71+.18*wrinkle];
  });
  shell.tube(RED,.011,[[-.041,.231,.361],[-.03,.246,.451],[.028,.246,.451],[.04,.23,.37]]);
  return shell.mesh(parent,material,'Sierra 2.76 · molded shell and rigging',true);
}

// Hips stay planted in the skirt as the rib cage turns. The seams follow
// the garment panels rather than the shoulder joint itself.
function torso(parent,material) {
  const coat=new Surface();
  const cuff=(a,t)=>.004*cos(16*a+.5*sin(23*t))*sin(Math.PI*t)+.003*cos(34*t+5*a);
  coat.rings(COAT,[
    [.016,.108,.12,0,.42],[.058,.148,.115,0,.54],[.088,.164,.118,0,.82],
    [.104,.152,.11,0,.65],[.112,.161,.116],[.121,.157,.111],
    [.148,.167,.104],[.202,.15,.111],[.301,.165,.125],
    [.37,.19,.125],[.407,.213,.119],[.449,.221,.1],[.468,.209,.085],
    [.483,.162,.072],[.501,.106,.064],[.513,.065,.052]
  ],.72,.86,32,cuff);
  // Sculpt the foam front and rear panels separately, leaving room under
  // the armpits for a complete stroke. Cut-outs are bound in darker cloth.
  const profiles=[
    [.142,.129,.107],[.157,.164,.132],[.182,.171,.141],[.248,.179,.154],
    [.321,.166,.162],[.378,.139,.158],[.414,.133,.151],[.447,.12,.134],
    [.464,.105,.096],[.468,.065,.078]
  ];
  coat.rings(RUBBER,profiles.map(([y,a,b])=>[y,a+.009,b+.006,0,.78]),.72,.72);
  for(const dir of [-1,1]) {
    coat.grid(28,profiles.length-1,(u,t,j)=>{
      const [y,rx,rz]=profiles[j],a=(u-.5)*2.31;
      const b=pow(cos(a),.74),shade=.91+.11*b-.22*abs(2*t-1)**6;
      const groove=.007*cos(a*8-1.2*t)*sin(Math.PI*t);
      return [curve(sin(a),.81)*(rx+.013),y,dir*(rz+.015+groove)*b,
        t<.14||t>.84?TRIM:RED,.67,shade];
    },false,dir<0);
    for(const s of [-1,1]) {
      const seam=profiles.slice(1,9).map(([y,rx,rz])=>[s*(rx+.011)*.872,y,dir*(rz+.012)*.64]);
      coat.tube(0x741f1d,.0055,seam,.65);
    }
  }
  // Wide rescue belt and padded shoulder straps.
  for(const [y,w] of [[.171,.041],[.235,.027]]) {
    const a=y>.2?.198:.192,b=y>.2?.182:.169;
    coat.rings(WEBBING,[[y-w*.53,a-.016,b-.011],[y-w*.43,a,b],[y+w*.4,a+.002,b+.003],
      [y+w*.53,a-.008,b-.004]],.65,.74);
    coat.pad(BLACK,0,y,b+.002,.095,w+.014,.022);
    coat.pad(0xb8bdad,0,y,b+.015,.061,.008,.009);
    for(const s of [-1,1])coat.pad(BLACK,s*(a+.002),y,0,.012,w+.011,.042);
  }
  for(const s of [-1,1]) {
    coat.grid(5,10,(u,t)=>{
      const a=Math.PI*t;
      return [s*(.102+.025*sin(a))+(u-.5)*.048,.363+.142*sin(a),
        (.159+(1-abs(u-.5))*.013)*cos(a),WEBBING,.68];
    },false,false);
    coat.tube(BLACK,.011,[[s*.082,.369,-.162],[s*.103,.458,-.128],[s*.108,.499,-.02],
      [s*.11,.488,.082],[s*.102,.406,.156],[s*.082,.35,.174]]);
    // Reflector tabs and adjustment ladders.
    coat.pad(BLACK,.093*s,.379,-.152,.054,.061,.021,.67,s*.1);
    coat.pad(0xe2e9d7,.093*s,.381,-.165,.039,.032,.006,.32,s*.1);
    coat.pad(WEBBING,.105*s,.407,.149,.048,.066,.022,.66);
    for(let j=-1;j<=1;j++)coat.pad(BLACK,.105*s,.41+.021*j,.162,.055,.007,.009,.44);
  }
  // Stitched rescue pocket with a segmented strip of reflective tape.
  coat.pad(TRIM,0,.316,-.163,.164,.15,.047,.8);
  coat.pad(0xc94129,0,.318,-.18,.155,.136,.026,.7);
  coat.pad(WEBBING,0,.364,-.196,.145,.014,.012,.56);
  coat.pad(GOLD,-.056,.354,-.206,.013,.029,.009,.46,-.26);
  coat.tube(WEBBING,.009,[[-.046,.432,-.146],[-.032,.466,-.139],[0,.475,-.138],
    [.032,.466,-.139],[.046,.432,-.146]]);
  for(const s of [-1,1]){
    coat.pad(LIGHT,s*.021,.321,-.197,.058,.011,.005,.4,s*.57);
    coat.pad(LIGHT,s*.016,.302,-.198,.043,.007,.005,.4,s*.57);
    coat.pad(0x9a2a1b,s*.063,.31,-.195,.006,.079,.005);
    coat.pad(0xba361b,s*.069,.321,.163,.119,.129,.05,.71,s*.035);
    coat.pad(WEBBING,s*.069,.356,.188,.108,.008,.005,.56);
  }
  coat.tube(BLACK,.007,[[0,.203,.178],[0,.303,.192],[0,.43,.16]],.58);
  coat.pad(GOLD,.028,.381,.179,.019,.064,.018,.43,-.2);
  // Latex gasket, standing collar and neck.
  coat.rings(DARK,[[.45,.098,.091],[.49,.091,.083],[.499,.102,.093],
    [.504,.094,.085],[.511,.097,.092],[.519,.085,.08]],.6);
  coat.rings(0x986042,[[.488,.066,.066],[.56,.062,.068],[.634,.078,.078]],.58);
  return coat.mesh(parent,material,'Dry top and rescue vest');
}

export function headBase(straps=false) {
  const face=new Surface();
  // The head turns independently. Local +z points out of the visor.
  face.rings(0xb27654,[
    [-.095,.013,.021,.07,.27],[-.089,.036,.047,.058,.35],[-.076,.058,.069,.04,.46],
    [-.064,.068,.076,.033,.57],[-.052,.071,.084,.026,.69],[-.04,.074,.085,.025,.75],
    [-.032,.077,.086,.022,.89],[-.017,.083,.094,.015,.97],[.003,.083,.094,.014],
    [.046,.084,.096,.01],[.085,.081,.087],[.112,.055,.079],[.122,.01,.025]
  ],.57,.87,24);
  face.rings(0xb67955,[[-.039,.004,.005,.111,.62],[-.034,.014,.011,.114,.73],
    [-.027,.013,.014,.117],[-.016,.01,.011,.115],[.008,.009,.009,.107]],.53);
  face.tube(0x723a2d,.002,[[-.023,-.053,.104],[-.011,-.054,.11],[0,-.053,.111],
    [.011,-.054,.11],[.023,-.052,.104]],.57);
  for(const side of [-1,1]){
    face.oval(0x9f6147,side*.083,-.013,.005,.014,.031,.021);
    face.oval(0x744332,side*.092,-.014,.004,.008,.019,.013);
    face.oval(0x98533a,side*.011,-.032,.112,.007,.006,.008,.6);
    if(straps) {
      face.tube(BLACK,.008,[[.091*side,.022,.051],[.085*side,-.032,.042],[.064*side,-.081,.034],
        [.017*side,-.096,.033],[0,-.097,.033]]);
      face.tube(RUBBER,.007,[[side*.088,.004,-.053],[side*.09,-.042,.002],[side*.08,-.047,.036]]);
    }
    // Curved polarised lenses wrap back to the hinge at the temple.
    face.grid(16,8,(u,v)=>{
      const x=.008+.081*u-.004*Math.sin(Math.PI*v);
      const y=.013+.007*u+(v-.5)*(.055-.013*u)*(.84+.16*sin(Math.PI*u));
      const z=.124-.045*(u**2.2)-.006*(2*v-1)**2;
      const frame=u<.09||u>.9||v<.2||v>.88;
      return [side*x,y,z,frame?BLACK:v<.55?0x204a51:0x3a7590,frame?.37:.2,1];
    },false,side<0);
    face.tube(BLACK,.007,[[side*.078,.026,.091],[side*.091,.02,.065],[side*.085,.014,-.01]]);
  }
  face.pad(RUBBER,0,.021,.119,.021,.009,.011);
  return face;
}

function helmet(parent,material) {
  const face=headBase(true);
  // Low-profile moulded shell and reinforced brow over a black EPS liner.
  face.rings(BLACK,[[.001,.088,.108,-.013],[.023,.099,.116,-.012],
    [.057,.097,.103,-.009],[.112,.06,.067,-.003],[.139,.023,.025]],.56);
  function hardShell(a,t,offset=0) {
    const b=t*Math.PI*.5, visor=pow(Math.max(0,cos(a)),4)*pow(1-t,12);
    const ridge=.005*cos(6*a)*sin(2*b);
    const r=pow(Math.max(0,1-sin(b)**2.64),1/2.32);
    const y=.016+.126*sin(b)+.026*pow(1-t,1.5)*cos(a)-.008*visor;
    return [sin(a)*r*(.108+offset+ridge),y+offset*sin(b),
      cos(a)*r*(.128+offset+ridge)-.007+.047*visor];
  }
  face.grid(48,16,(u,t,j)=>{
    const a=u*TAU;
    return [...hardShell(a,t),j===0?0xc27e1a:GOLD,.34,.94+.06*sin(5*a)*sin(4*t)];
  });
  const lip=Array.from({length:36},(_,i)=>hardShell(TAU*i/36,0));
  face.tube(BLACK,.0046,lip,.43,true);
  for(const s of [-1,1]){
    // Intake and exhaust slots, rivets and reflective bars.
    for(const angle of [.69,1.54,2.27,2.79]){
      const t=angle>2?.32:.41;
      face.grid(12,2,(u,v)=>{
        const k=t+.084*curve(sin(TAU*u),.64)*(1-v*v);
        const a=s*(angle-.67*(k-t))+.095*curve(cos(TAU*u),.64)*(1-v*v);
        return [...hardShell(a,k,.003),v?BLACK:0x945917,.59];
      });
    }
    face.oval(WEBBING,s*.107,.026,.01,.008,.009,.009,.32);
    face.tube(0xfbecc4,.005,[hardShell(2.4*s,.121,.003),hardShell(2.71*s,.121,.003),
      hardShell(3*s,.121,.003)],.4);
  }
  face.pad(RUBBER,0,-.011,-.13,.087,.028,.022,.54);
  face.oval(0x353a3f,0,-.011,-.144,.018,.018,.01,.49);
  return face.mesh(parent,material,'Short-brim river helmet, chin harness and eyewear');
}

function sleeve(parent,material,upper) {
  const cloth=new Surface(), L=upper?.307:.336;
  // The cloth bunches at the wrist and elbow. Each length is fixed by the
  // inverse kinematics below, so the folds never expand under extension.
  const shape=upper
    ? [[-.079,.009],[-.064,.047],[-.043,.067],[.007,.081],[.055,.084],[.08,.079],
       [.09,.084],[.109,.073],[.123,.081],[.134,.077],[.138,.078],[.145,.077],
       [.148,.076],[.153,.074],[.159,.075],[.178,.076],[.201,.066],[.218,.069],
       [.248,.065],[.26,.068],[.28,.061],[.302,.063],[.327,.056],[.343,.043],[.353,.018]]
    : [[-.042,.016],[-.031,.044],[0,.064],[.041,.067],[.067,.063],[.084,.068],
       [.102,.059],[.129,.061],[.161,.055],[.17,.06],[.186,.054],[.197,.06],
       [.208,.055],[.22,.059],[.23,.05],[.238,.053],[.244,.043],[.249,.037]];
  cloth.grid(18,shape.length-1,(u,t,j)=>{
    const [y,r]=shape[j],a=TAU*u;
    const rib=.0023*cos(7*a-6*t)+.0021*cos(39*t+2*sin(a*3));
    const fold=.007*sin(3*a-8*t)*sin(t*Math.PI)+.004*cos(2*a+14*t);
    const panel=upper?y>.235||cos(a)<-.64:y<.067||cos(a)<-.21;
    let paint=panel?SEAM:upper?COAT:SLEEVE;
    if(upper&&y>=.138&&y<=.153)paint=y<=.145?0x9ab8b3:DARK;
    return [sin(a)*(r+rib),y+fold,cos(a)*(r*.95+rib),paint,upper?.75:3.75,.94+rib*22+.062*cos(44*t)];
  });
  if(upper) {
    cloth.tube(SEAM,.003,[[.065,.012,-.047],[.065,.087,-.047],[.06,.182,-.044],[.05,.246,-.044]]);
  } else {
    cloth.rings(BLACK,[[.229,.046,.044],[.245,.047,.049],[.256,.042,.041],
      [.276,.038,.038],[.304,.039,.04],[.329,.032,.029]],.48);
    cloth.rings(0x9e3f24,[[.252,.045,.044],[.259,.044,.043]],.47);
    cloth.pad(WEBBING,0,.249,.045,.034,.024,.011);
  }
  return {mesh:cloth.mesh(parent,material,upper?'Ripstop shoulder':'Forearm and dry cuff'),length:L};
}

const half=1.045, grip=.37;
function paddleMesh(boat,material) {
  const paddle=new Surface();
  paddle.rings(WEBBING,[[-.652,.009,.009],[-.535,.014,.014],[-.513,.016,.016],
    [.513,.016,.016],[.535,.014,.014],[.652,.009,.009]],1.34,1,16);
  for(const side of [-1,1]) {
    // A spooned blade with a raised spine, asymmetric shoulders, edge
    // reinforcement, and a subtle feather between the two power faces.
    const shape=[[.528,.009],[.569,.019],[.633,.05],[.707,.075],[.815,.086],[.91,.094],
      [.986,.093],[1.016,.088],[1.034,.068],[half,.045],[half+.003,.001]];
    paddle.grid(22,shape.length-1,(u,t,j)=>{
      const [d,w]=shape[j],a=u*TAU;
      const x=sin(a)*w+.021*sin(Math.PI*t);
      const z=cos(a)*(.0055+.009*(1-t)+.006*Math.exp(-1400*x*x))+.012*t*t-.014*(x/.1)**2;
      const theta=side*.205;
      return [x*cos(theta)+z*sin(theta),side*d,z*cos(theta)-x*sin(theta),
        j>=9||j<2?0x15242a:j===8||j===3?0xfbaa31:0xe27421,4.27,1-.23*t];
    },true,side<0);
    for(const dir of [-1,1]) {
      const spine=[];
      const theta=side*.205;
      for(let i=1;i<=6;i++) {
        const t=i/10,x=.021*sin(Math.PI*t);
        const z=dir*(.0055+.009*(1-t)+.006*Math.exp(-1400*x*x))+.012*t*t-.014*(x/.1)**2;
        spine.push([x*cos(theta)+z*sin(theta),side*shape[i][0],z*cos(theta)-x*sin(theta)]);
      }
      paddle.tube(0xb94e11,.004,spine,.32);
    }
    for(const y of [.48,.509])paddle.rings(LIGHT,[[y*side-.004,.017,.017],[y*side+.004,.017,.017]],.46,1,12);
    const y=side*grip;
    // Neoprene palm, curled fingers and thumb wrapped around the shaft.
    paddle.oval(DARK,-.012,y,-.018,.043,.057,.036,.54);
    for(let i=0;i<4;i++) {
      const k=y+(i-1.5)*.021;
      paddle.tube(BLACK,.011,[[.017,k,-.03],[.028,k,-.002],[.015,k,.021],[-.01,k,.023],[-.023,k,.006]],.5);
    }
    paddle.tube(WEBBING,.015,[[-.022,y-.041*side,-.026],[-.034,y-.032*side,.012],
      [-.01,y-.02*side,.032],[.013,y+.004*side,.025],[.023,y+.01*side,.007]],.42,false,8);
    // A flexible panel wraps the back of the glove. Four raised pads
    // follow the individual knuckles, softening into a sewn wrist band.
    paddle.grid(6,12,(u,t,j)=>{
      const v=(t-.5)*.088;
      const angle=-.37+2.46*u+.12*t;
      const ridge=j%3!==0 ? smooth(.32,.67,u):0;
      const edge=u===0||u===1||j===0||j===12;
      const lift=edge?-.003:.0012+.0036*ridge;
      const radius=sqrt(1-(v/.057)**2);
      const paint=edge?RUBBER:u<.5?0x356477:ridge?0x384448:0x1b2a2e;
      return [-.012-(.043+lift)*radius*sin(angle),y+side*v,
        -.018-(.036+lift)*radius*cos(angle),paint,2.57];
    },false,side<0);
  }
  return paddle.mesh(boat,material,'Feathered carbon paddle and gloves');
}

// Solve the elbow from the intersection of the shoulder and wrist spheres.
// The bend plane points outward and slightly aft, leaving space for the vest.
function arm(boat,material,side) {
  const upper=sleeve(boat,material,true), fore=sleeve(boat,material,false);
  const shoulder=vec(),elbow=vec(),axis=vec(),bend=vec(),n=vec();
  const basis=new T.Matrix4(),sideways=vec(),along=vec();
  function align(part,from,to) {
    along.subVectors(to,from).normalize();
    sideways.crossVectors(along,n).normalize();
    basis.makeBasis(sideways,along,n);
    part.mesh.position.copy(from);
    part.mesh.quaternion.setFromRotationMatrix(basis);
  }
  return (body,hand)=>{
    shoulder.set(side*.199,.43,.003).applyQuaternion(body.quaternion).add(body.position);
    axis.subVectors(hand,shoulder);
    const reach=axis.length();
    axis.multiplyScalar(1/reach);
    // Let the shoulder blade slide forward under the jacket at full reach
    // so even a cross-slope catch maintains some bend at the elbow.
    const slide=.035*smooth(.545,.663,reach);
    shoulder.addScaledVector(axis,slide);
    const d=reach-slide;
    const offset=(upper.length**2-fore.length**2+d*d)/(2*d);
    bend.set(side*.92,-.94+.08*axis.y,-.58);
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    elbow.copy(shoulder).addScaledVector(axis,offset)
      .addScaledVector(bend,sqrt(Math.max(0,upper.length**2-offset**2)));
    n.crossVectors(axis,bend).normalize().multiplyScalar(side);
    align(upper,shoulder,elbow);
    align(fore,elbow,hand);
  };
}

// Animation references: Garnier et al., IJERPH 20, 2430 (2023), Table 1
// on vertical tip travel and torso lean, Brown et al., JHK 10.5114/jhk/169939
// on a stable lower trunk. The lake cadence is slower than a racing stroke.
export function buildBoat(sunDir=vec(.33,.48,.81)) {
  const material=finish(sunDir),boat=new T.Group();
  boat.name='Sierra creek kayak';
  creekBoat(boat,material);
  const body=torso(boat,material);
  body.position.set(0,.162,-.177);
  const head=helmet(boat,material);
  const paddle=paddleMesh(boat,material);
  const left=arm(boat,material,1),right=arm(boat,material,-1);
  const ax=vec(),ay=vec(),az=vec(),hand=vec(),basis=new T.Matrix4();
  const forward=vec(0,0,1),center=vec();
  const blade={x:0,y:0,z:0,side:1,wet:0,center,tip:vec()};
  let brace=0,lift=0;
  function animate(phase,steer,water,lead=0,stones,depth=1) {
    const s=sin(phase),c=cos(phase);
    const drive=s*s;
    // Torso reaches ahead on the catch, unwinds on the power stroke, and
    // rolls the opposite shoulder forward while the blade comes out.
    body.rotation.set(.209+.035*cos(2*phase-.36)-.38*boat.rotation.x,
      .377*cos(phase-.16),.086*s+.058*steer-.56*boat.rotation.z,'YXZ');
    head.position.set(0,.596,.035).applyQuaternion(body.quaternion).add(body.position);
    head.rotation.set(.051+.019*c-.72*boat.rotation.x,
      .064*cos(phase-.39)-.22*steer,.021*s-.81*boat.rotation.z,'YXZ');

    // Shaft midpoint, elevation and fore-aft sweep determine *both* hands.
    // Each tip enters ahead of the knees and exits beside the hip.
    // On the return, lead with the high hand outside the visor. Keeping
    // the shaft in front of the face matters most during a steep bank.
    ax.copy(paddle.position);
    const reach=2*s*c;
    paddle.position.set(-s*(.167-.25*c*c-.051*reach),.554-.062*drive,.283+.034*c*c+.054*reach);
    // Concentrate fore-aft sweep around the power peak. At cruising
    // cadence the blade tip travels aft near the speed of the hull.
    const dy=.813*s*(1+.17*c*c),dz=-c*(.539-.143*drive+.394*drive**4);
    ay.set(sqrt(1-dy*dy-dz*dz),dy,dz);
    // Check the approaching blade against the same granite bounds as
    // the race. Unload the stroke into an offside brace before impact.
    if(stones){
      let leftRisk=0,rightRisk=0;
      for(let j=0;j<stones.length;j++){
        const r=stones[j],dz=abs(r.z-boat.position.z-.53)-r.length;
        if(dz>1.3)continue;
        const dx=r.x-boat.position.x;
        if(abs(dx)>r.width+1.8)continue;
        const xGap=Math.max(0,abs(dx)-r.width+.39-.13*r.height);
        const zGap=Math.max(0,dz+.95-.15*r.height);
        const gap=sqrt(xGap*xGap+zGap*zGap);
        const threat=smooth(1.78,.9,gap)*smooth(-.73,.01,r.y+r.height-boat.position.y);
        if(dx>0)leftRisk=Math.max(leftRisk,threat);
        else rightRisk=Math.max(rightRisk,threat);
      }
      const target=Math.max(leftRisk,rightRisk);
      const rate=target>lift?32:11;
      const weight=lead?1-Math.exp(-rate*lead):1;
      lift+=weight*(target-lift);
      brace+=weight*(leftRisk-rightRisk-brace);
      // Leave the clear side free to make the power stroke. In thin
      // water flatten the blade path to skim the gravel instead.
      const free=1-.86*smooth(.05,.75,brace*dy);
      const w=lift*free,t=brace*free;
      paddle.position.x+=-.163*t-w*paddle.position.x;
      paddle.position.y+=(.54+.018*c*c-paddle.position.y)*w;
      paddle.position.z+=(.245+.008*reach-paddle.position.z)*w;
      ay.y+=.68*t+.09*(brace-t)-w*dy;
      ay.z+=-.184*t-w*dz;
      const shoal=smooth(.68,.27,depth);
      paddle.position.y+=.052*shoal;
      ay.y*=1-.46*shoal;
      ay.x=sqrt(1-ay.y*ay.y-ay.z*ay.z);
      if(lead){
        // A hard turn can change the exposed side in one update. Limit
        // shaft travel and let the hands follow the same recovery arc.
        hand.set(0,1,0).applyQuaternion(paddle.quaternion);
        const distance=ay.distanceTo(hand),limit=9*lead;
        if(distance>limit){
          const fraction=1-limit/distance;
          paddle.position.lerp(ax,fraction);
          ay.lerp(hand,fraction).normalize();
        }
      }
    }else brace=lift=0;
    ax.crossVectors(ay,forward).normalize();
    az.crossVectors(ax,ay);
    paddle.quaternion.setFromRotationMatrix(basis.makeBasis(ax,ay,az));
    left(body,hand.copy(paddle.position).addScaledVector(ay,grip));
    right(body,hand.copy(paddle.position).addScaledVector(ay,-grip));

    // Publish the actual intersection of the working blade with the
    // simulated water surface. Spray and pressure share this contact.
    const tip=blade.tip;
    blade.side=ay.y>0?-1:1;
    tip.copy(paddle.position).addScaledVector(ay,half*blade.side)
      .applyQuaternion(boat.quaternion).add(boat.position);
    center.copy(paddle.position).applyQuaternion(boat.quaternion).add(boat.position);
    let y=water(tip.x,tip.z,lead);
    for(let k=0;k<2;k++) {
      const f=clamp((y-tip.y)/Math.max(.01,center.y-tip.y),0,.46);
      blade.x=tip.x+(center.x-tip.x)*f;
      blade.z=tip.z+(center.z-tip.z)*f;
      y=water(blade.x,blade.z,lead);
    }
    blade.y=y;
    blade.wet=smooth(.002,.24,y-tip.y);
  }
  return {boat,animate,blade,head};
}
