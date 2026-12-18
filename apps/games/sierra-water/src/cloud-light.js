import {MathUtils,Vector2} from 'three';

// The lower cloud layer has a fixed world height. Terrain uses the
// same ray slope, weather origin and drift as the visible sky.
const height=525,originX=.9635,originZ=.137;
const scale=.148/height;
export const cloudBase=/* glsl */`
  vec2 base=horizontal*.148+wind+vec2(${originX},${originZ})+
    (cameraPosition.xz-cameraPosition.y*horizontal)*${scale};
`;

// A 12 by 24 field on the horizontal plane. Project every vertex along
// the sun ray, including those on the oblique mirror and underwater.
export const cloudVertex=/* glsl */`
  uniform vec4 sunField[72];
  uniform vec2 sunSlope;
  varying float vSunBeam;
  float sunNode(int i) { return sunField[i>>2][i&3]; }
  float cloudLight(vec3 p) {
    vec2 q=p.xz-p.y*sunSlope;
    vec2 uv=clamp(vec2(6.5*q.x/(92.+abs(q.x))+5.5,q.y/26.+8.5),vec2(0.),vec2(10.9999,22.9999));
    ivec2 k=ivec2(uv);
    int i=k.x+12*k.y;
    vec2 f=fract(uv);
    return mix(mix(sunNode(i),sunNode(i+1),f.x),mix(sunNode(i+12),sunNode(i+13),f.x),f.y);
  }
`;

export function createCloudLight(weather) {
  const {data,width:n}=weather.image,mask=n-1;
  const smooth=MathUtils.smoothstep,texel=new Float64Array(4);
  const rows=new Float64Array(23);
  function sample(u,v){
    const x=u*n-.5,z=v*n-.5,i=Math.floor(x),j=Math.floor(z);
    const a=(i&mask)*4,b=((i+1)&mask)*4,c=(j&mask)*n*4,d=((j+1)&mask)*n*4;
    const f=x-i,g=z-j;
    for(let k=0;k<4;k++)texel[k]=((data[c+a+k]*(1-f)+data[c+b+k]*f)*(1-g)+
      (data[d+a+k]*(1-f)+data[d+b+k]*f)*g)/255;
    return texel;
  }
  const slope=new Vector2(),out=new Float32Array(288).fill(1);
  let prev=out.slice(),next=out.slice(),slot=-Infinity;
  let lastX,lastY,lastZ,lastWarm,lastStorm;
  // Four strata along the solar ray approximate the sky's optical depth.
  // Keep the outer ring at unit irradiance beyond the occupied valley.
  function project(field,t,sun,warm,storm){
    const h=sun.y,high=smooth(h,.62,.8);
    const dx=.00054*t,dz=.00008*t;
    const thickness=(.017+.013*high+.015*storm)*(.51+.49*smooth(h,.08,.34));
    const extinction=(1.49+1.26*storm)/(4*(.24+.53*h));
    const threshold=.589-.194*storm-.016*warm-.023*high;
    let total=0;
    for(let j=1;j<23;j++)for(let i=1;i<11;i++){
      let u=originX+.148*slope.x+dx+(i-5.5)*92/(6.5-Math.abs(i-5.5))*scale;
      let v=originZ+.148*slope.y+dz+26*(j-8.5)*scale;
      const e=sample(u*3.51-.67*dx,v*3.51-.67*dz);
      const edge=threshold-.080*(e[2]-.5)-.056*(e[3]-.5);
      u+=.013*(e[1]-.5);v+=.013*(e[3]-.5);
      let column=0;
      for(let k=0;k<4;k++){
        const f=(k+.5)*.25;
        const w=sample(u+slope.x*thickness*f,v+slope.y*thickness*f);
        const extent=w[0]+.077*(w[1]-.5)+(.041+.048*f)*(w[3]-.5)-edge;
        column+=smooth(extent-.045*f-.143*f*f,-.021,.065);
      }
      const cover=1-Math.exp(-extinction*column);
      total+=cover;
      rows[j]=total;
      field[j*12+i]=cover;
    }
    // Preserve broad illumination. Direct light varies around the existing
    // exposure and gives way to the overcast lighting in rain.
    const strength=.86*(1-.48*warm)*(1-storm);
    for(let j=1;j<23;j++){
      const a=Math.max(0,j-4),b=Math.min(22,j+3);
      const average=(rows[b]-rows[a])/(10*(b-a));
      const mean=Math.min(.60,.80*average+.20*total/220);
      for(let i=1;i<11;i++){
        const k=j*12+i;
        field[k]=MathUtils.clamp(1+strength*(mean-field[k]),.44,1.20);
      }
    }
  }
  function update(t,sun,warm=0,storm=0){
    const n=Math.floor(t/3);
    if(lastX!==sun.x||lastY!==sun.y||lastZ!==sun.z||lastWarm!==warm||lastStorm!==storm){
      lastX=sun.x;lastY=sun.y;lastZ=sun.z;lastWarm=warm;lastStorm=storm;
      const h=sun.y;
      slope.set(sun.x,sun.z).multiplyScalar(1.97/(h+Math.sqrt(h*h+.0032)));
      slot=-Infinity;
    }
    if(n!==slot){
      if(n===slot+1){const temp=next;next=prev;prev=temp;}
      else project(prev,3*n,sun,warm,storm);
      project(next,3*(n+1),sun,warm,storm);
      slot=n;
    }
    const f=t/3-n;
    for(let i=0;i<out.length;i++)out[i]=prev[i]+(next[i]-prev[i])*f;
  }
  return {update,uniforms:{sunField:{value:out},sunSlope:{value:slope}}};
}
