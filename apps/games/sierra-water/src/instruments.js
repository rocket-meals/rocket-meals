// A flush pair of marine gauges and a hooded knot meter. All dial coordinates
// are measured from the driver's side, with zero straight up and + clockwise.
import * as T from 'three';
import {clamp} from './world.js';

const {cos,sin,PI}=Math,rad=PI/180;
const dials=[
  [-.274,.424,.344,.065,34],
  [.056,.339,.314,.054,38],
  [.191,.339,.314,.054,38]
];
const silver=0xdee3df,chrome=4.32;
function point([x,y,z,r,tilt],u,v,h){
  const c=cos(tilt*rad),s=sin(tilt*rad);
  return [x-r*u,y+r*(v*c+h*s),z+r*(v*s-h*c)];
}

// Add all barrels, rolled brass lips and rubber seals to the main hull draw.
export function fitBezels(shell){
  for(const [i,d] of dials.entries()){
    const band=(paint,finish,rows)=>shell.grid(i?32:44,rows.length-1,(u,t,j)=>{
      const [r,h,shade=1]=rows[j];
      return [...point(d,sin(u*2*PI)*r,cos(u*2*PI)*r,h),paint,finish,shade];
    });
    band(i?0x342721:0x563632,.52,[[.93,-.025,.51],[1.01,-.024,.83],[1.12,-.14],
      [1.145,-.32],[1.10,-.71,.85],[.82,-1.45,.6],[.01,-1.95,.52]]);
    band(silver,chrome,[[.82,.008,.29],[.85,.079,.64],[.9,.111],[.98,.091],[1.03,.02,.76],[1.02,-.074,.6]]);
    band(0xc0985c,chrome,[[.806,-.018,.28],[.818,.025],[.857,.042],[.873,.032,.6]]);
  }
  for(const x of [-.442,-.104]){
    shell.oval(silver,x,.284,.344,.025,.025,.014,chrome);
    shell.oval(0x242523,x,.284,.331,.018,.018,.01,.43);
    shell.tube(silver,.006,[[x,.284,.323],[x,.271,.301]],chrome);
    shell.oval(0x433024,x,.271,.298,.009,.009,.012,.34);
  }
}

// Tiny engraved single-line numerals and legends. Raster them once, with
// mipmaps to keep the scale stable as the camera pulls back to chase view.
const glyphs={
  0:'103041453616050110',1:'012026',2:'0110304133050646',3:'0040233345351605',
  5:'4000033344351605',H:'0006 4046 0343',E:'40000646 0333',L:'000646',
  M:'0600234046',K:'0006 4004 1246',N:'06004640',O:'103041453616050110',
  T:'0040 2026',S:'411000023344451605'
};
function printFaces(){
  const n=384,b=n/2,r=83,ink=new Uint8Array(n*n*4).fill(255);
  const cream=[249,232,182],copper=[222,166,92],hot=[248,87,46],green=[86,196,153];
  // Fill one enamel background, then reuse it in all four atlas cells.
  for(let j=-90;j<=90;j++){
    const row=4*n*(b/2+j);
    for(let i=-90;i<=90;i++){
      const d=Math.sqrt(i*i+j*j)/r,p=row+4*(b/2+i);
      const glint=1+.32*j/r+.24*Math.max(0,1-d)+.66*Math.max(0,1-Math.abs(j-.23*i-53)/28);
      const k=glint*(d>.95?.54:d>.93?1.89:1);
      ink[p]=k*14;ink[p+1]=k*27;ink[p+2]=k*35;
    }
    ink.copyWithin(row+4*b,row,row+4*b);
  }
  ink.copyWithin(4*n*b,0,4*n*b);
  let x0=0,y0=0;
  function stroke(x,y,X,Y,w,color){
    const a=X-x,h=Y-y,q=1/(a*a+h*h||1),m=w*.5+1;
    for(let v=Math.floor(Math.min(y,Y)-m);v<=Math.max(y,Y)+m;v++)
      for(let u=Math.floor(Math.min(x,X)-m);u<=Math.max(x,X)+m;u++){
        const t=clamp(((u-x)*a+(v-y)*h)*q,0,1);
        const dx=u-x-a*t,dy=v-y-h*t;
        const f=clamp(m-.5-Math.sqrt(dx*dx+dy*dy),0,1);
        const p=4*(x0+u+n*(y0+v));
        for(let k=0;k<3;k++)ink[p+k]+=f*(color[k]-ink[p+k]);
      }
  }
  function label(text,x,y,h,color=cream){
    const s=h/6;
    x-=(text.length*6-2)*s*.5;
    for(const letter of text){
      for(const path of glyphs[letter].split(' ')){
        for(let j=2;j<path.length;j+=2)
          stroke(x+path[j-2]*s,y+(3-path[j-1])*s,x+path[j]*s,y+(3-path[j+1])*s,1.06*s,color);
      }
      x+=6*s;
    }
  }
  function index(a,inner,outer,w,color){
    stroke(sin(a)*inner,cos(a)*inner,sin(a)*outer,cos(a)*outer,w,color);
  }
  for(let g=0;g<4;g++){
    x0=(g%2+.5)*b;y0=((g>>1)+.5)*b;
    if(g===0){
      for(let i=0;i<=25;i++){
        const a=(-125+10*i)*rad;
        index(a,i%5?68:60,76,i%5?2.1:4.2,i>21?hot:cream);
        if(i%5===0)label(String(i),sin(a)*44,cos(a)*44,15);
      }
      label('KNOTS',0,-45,12,copper);
      index(PI,61,70,2.3,copper);
    }else if(g<3){
      for(let i=-6;i<=6;i++){
        const a=i*15*rad;
        index(a,i%3?64:55,75,i%3?2.6:5,i===0?cream:i<0?hot:green);
      }
      label('0',0,39,17);
      for(const side of [-1,1])label(g===1?'30':'10',side*39,0,14);
      label(g===1?'HELM':'HEEL',0,-37,14,copper);
    }else{
      for(let i=0;i<60;i++)index(i*PI/30,i%5?70:54,77,i%5?1.9:6,cream);
    }
  }
  const map=new T.DataTexture(ink,n,n);
  map.colorSpace=T.SRGBColorSpace;
  map.generateMipmaps=true;
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
  // The hands and pivots sample one white texel with zero UV gradients.
  // Keep trilinear filtering here. Anisotropy can yield NaNs on those faces.
  map.needsUpdate=true;
  return map;
}

// A single draw holds four enamel faces, hand pivots and moving indicators.
// The watch follows its existing case on the skipper's port wrist.
export function fitInstruments(boat){
  const forearm=boat.children.filter(m=>m.name==='Forearm').at(-1);
  const vertices=[],uv=[],color=[],indices=[],hands=[],tint=new T.Color();
  const wrist=[0,.233,-.0445,.0187,0];
  let watchStart=0;
  for(const [i,d] of [...dials,wrist].entries()){
    if(i===3)watchStart=vertices.length;
    const add=(u,v,h,paint)=>{
      const k=vertices.length/3;
      vertices.push(...point(d,u,v,h));
      tint.setHex(paint??0xffffff);
      color.push(tint.r,tint.g,tint.b);
      if(paint)uv.push(.005,.005);
      else uv.push(((i%2+.5)*192+u*100+.5)/384,(((i>>1)+.5)*192+v*100+.5)/384);
      return k;
    };
    function disc(radius,h,paint,count){
      const k=add(0,0,h,paint);
      for(let j=0;j<count;j++){
        const a=2*PI*j/count;
        add(radius*cos(a),radius*sin(a),h,paint);
        indices.push(k,k+1+j,k+1+(j+1)%count);
      }
    }
    function pointer(length,width,h,paint,tail=0){
      const k=vertices.length/3;
      hands.push({start:k*3,d,s:sin(d[4]*rad),c:cos(d[4]*rad)});
      add(-width,-tail,h,paint);add(width,-tail,h,paint);
      add(width*.42,length,h,paint);add(-width*.42,length,h,paint);
      indices.push(k,k+1,k+2,k,k+2,k+3);
    }
    disc(.84,0,null,36);
    if(i===3){
      pointer(.43,.058,.014,0xffe9b9);
      pointer(.61,.049,.027,0xffe9b9);
      pointer(.73,.035,.04,0xff6528,.17);
    }else pointer(.71,.053,.025,0xff5428,.185);
    disc(.101,.052,0xd0a96b,12);
    disc(.061,.062,0x343537,10);
    if(i===3){
      // Turn the watch lip down onto the existing wrist case.
      const profile=[[.817,.004,0x927245],[.874,.02,0xceb791],[.973,-.044,0x9da6a8],[1.01,-.30,0x273037]];
      const start=vertices.length/3;
      for(let k=0;k<32;k++){
        const a=k*PI/16;
        for(const [r,h,paint]of profile)add(r*cos(a),r*sin(a),h,paint);
        for(let n=0;n<3;n++){
          const j=start+4*k+n,l=start+4*((k+1)%32)+n;
          indices.push(j,j+1,l,l,j+1,l+1);
        }
      }
    }
  }
  const geo=new T.BufferGeometry(),pos=new T.Float32BufferAttribute(vertices,3);
  pos.setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',pos);
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new T.Float32BufferAttribute(color,3));
  geo.setIndex(indices);
  geo.boundingSphere=new T.Sphere(new T.Vector3(-.05,.42,.24),.79);
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({map:printFaces(),vertexColors:true}));
  mesh.name='Alpine instruments';
  boat.add(mesh);
  const tmp=new T.Vector3();
  function rotate(i,a){
    const {d,start,s:A,c:B}=hands[i],s=sin(a),c=cos(a);
    for(let k=start;k<start+12;k+=3){
      const x=(vertices[k]-d[0]),y=vertices[k+1]-d[1],z=vertices[k+2]-d[2];
      const v=y*B+z*A,h=y*A-z*B;
      const top=x*s+v*c;
      pos.array[k]=d[0]+x*c-v*s;
      pos.array[k+1]=d[1]+top*B+h*A;
      pos.array[k+2]=d[2]+top*A-h*B;
    }
  }
  return (speed,helm,time)=>{
    rotate(0,(-125+10*clamp(speed*3600/1852,0,25))*rad);
    rotate(1,clamp(.79*helm*3,-PI/2,PI/2));
    rotate(2,clamp(9*boat.rotation.z,-PI/2,PI/2));
    // The boat clock starts at ten past ten and follows simulation time.
    rotate(3,-55*rad+time*PI/21600);
    rotate(4,60*rad+time*PI/1800);
    rotate(5,time*PI/30);
    for(let j=watchStart;j<vertices.length;j+=3){
      const from=j>=hands[3].start&&j<hands[5].start+12?pos.array:vertices;
      tmp.fromArray(from,j).applyQuaternion(forearm.quaternion).add(forearm.position).toArray(pos.array,j);
    }
    pos.needsUpdate=true;
  };
}
