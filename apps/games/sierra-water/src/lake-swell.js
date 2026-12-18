// Four incommensurate gravity waves across the main fetch. Wave numbers
// are radians/metre, amplitudes in metres, phases in radians. The opposite
// direction has a fresh phase so a reversal cannot run time backwards.
import {dispersion} from './spectrum.js';
import {smooth} from './world.js';

export const lakeModes=[
  [ .96,-.36,.01904,.35,3.4],
  [1.15,-.09,.0168,2.48,1.3],
  [ .81, .31,.0224,3.11,4.7],
  [1.27, .55,.01344,5.80,.9]
].map(([x,z,a,f,r])=>({x,z,a,f,r,omega:dispersion(Math.hypot(x,z))}));
const tau=2*Math.PI;
const vector=k=>'vec4('+lakeModes.map(v=>v[k].toFixed(6)).join(',')+')';

// Keep time bounded on the GPU. Each incident direction sees a different
// depth history. Blend the transported heights and slopes during the turn.
// Interpolating the accumulated delays instead would slide the crests.
function phases(time,back,phase,weight){
  const norm=1/Math.hypot(1-back,back);
  weight[0]=(1-back)*norm;
  weight[1]=back*norm;
  for(let i=0;i<4;i++)phase[i]=(time*lakeModes[i].omega)%tau;
}
const zero=new Float64Array(8);
export function lakeSwell(){
  const phase=new Float32Array(4),weight=new Float32Array(2);
  const uniforms={lakePhase:{value:phase},lakeWeight:{value:weight}};
  // The hull samples a future waterline. Spray can sample the past.
  const p=new Float64Array(4),w=new Float64Array(2);
  let previous=NaN,direction=NaN;
  function heightAt(x,z,station,time,back,shift=zero){
    if(station<=160)return 0;
    if(time!==previous||back!==direction){
      previous=time;direction=back;
      phases(Math.max(0,time),back,p,w);
    }
    let h=0;
    for(let i=0;i<4;i++){
      const wave=lakeModes[i],a=wave.x*x+wave.z*z;
      if(w[0])h+=w[0]*wave.a*Math.cos(a+wave.f-p[i]+shift[i]);
      if(w[1])h+=w[1]*wave.a*Math.cos(a+wave.r+p[i]+shift[i+4]);
    }
    return h*smooth(160,174,station);
  }
  return {uniforms,heightAt,update:(time,back)=>phases(time,back,phase,weight)};
}

// Buoyancy sees a plane inside a rendered triangle. Evaluate the four
// crossing waves at its corners, including their local depth gain. Keep
// the primary spectrum on the original, single probe per contact.
export function crossingContact(lake,shoal){
  const tiles=[],pair=[0,1],shift=new Float64Array(8);
  // Meet continuously at a change of row spacing, even across tiles.
  const joins=new Map();
  function join(z){
    if(!joins.has(z))joins.set(z,{});
    return joins.get(z);
  }
  function add(geometry,columns){
    const p=geometry.attributes.position.array,stride=3*(columns+1);
    const rows=p.length/stride-1,lo=p[2],hi=p[p.length-1],step=(hi-lo)/rows;
    const start=join(lo),end=join(hi);
    start.after=end.before=step;
    tiles.push({p,stride,columns,rows,lo,hi,step,start,end});
  }
  // At a vertex use the mean of its two incident cell widths. Treating
  // each cell as uniform would make the probe jump at a shoreline column.
  function spacing(p,row,i,stride,u){
    const gap=p[i+3]-p[i];
    const prev=i>row?p[i]-p[i-3]:gap;
    const next=i+6<row+stride?p[i+6]-p[i+3]:gap;
    return .5*(gap+(1-u)*prev+u*next);
  }
  function wave(x,z,time,back){
    if(z<=160)return 0;
    shoal.sample(x,z,pair,back,shift);
    return pair[1]*lake.heightAt(x,z,z,time,back,shift);
  }
  function heightAt(x,z,time,back,blend=0,cell){
    if(cell)cell[0]=cell[1]=0;
    if(z<=160)return 0;
    // In the moving patch the fine triangles resolve the incident
    // waves. Ease back to the static tessellation at the patch edge.
    if(blend>=1)return wave(x,z,time,back);
    const fine=blend>0?blend*wave(x,z,time,back):0;
    for(const {p,stride,columns,rows,lo,hi,step,start,end} of tiles){
      if(z<lo||z>hi)continue;
      // Lake rows are uniformly spaced, with rounding to Float32 in the mesh.
      let j=Math.min(rows-1,Math.floor((z-lo)*rows/(hi-lo)))*stride;
      if(z<p[j+2])j-=stride;
      else if(z>p[j+stride+2])j+=stride;
      const t=(z-p[j+2])/(p[j+stride+2]-p[j+2]);
      let a=j,c=j+3*columns;
      let left=(1-t)*p[a]+t*p[a+stride];
      if(x<left||x>(1-t)*p[c]+t*p[c+stride])continue;
      // The lateral spacing varies near shore. Search the actual columns.
      while(c-a>3){
        const m=a+3*Math.floor((c-a)/6);
        const u=(1-t)*p[m]+t*p[m+stride];
        if(x<u)c=m;
        else {a=m;left=u;}
      }
      // The two triangles in reachIndices share the edge b–c.
      const b=a+stride,d=c+stride,diagonal=(1-t)*p[c]+t*p[b];
      if(cell){
        const u=(x-left)/((1-t)*(p[c]-p[a])+t*(p[d]-p[b]));
        const x0=spacing(p,j,a,stride,u),x1=spacing(p,j+stride,b,stride,u);
        let dz=step;
        if(!j&&start.before)dz+=.5*(1-t)*(start.before-step);
        if(j===(rows-1)*stride&&end.after)dz+=.5*t*(end.after-step);
        cell[0]=(1-blend)*((1-t)*x0+t*x1);
        cell[1]=(1-blend)*dz;
      }
      const hb=wave(p[b],p[b+2],time,back),hc=wave(p[c],p[c+2],time,back);
      if(x<=diagonal){
        const w=(x-left)/(p[c]-p[a]);
        return fine+(1-blend)*(t*hb+w*hc+(1-t-w)*wave(p[a],p[a+2],time,back));
      }
      const w=(x-diagonal)/(p[d]-p[b]);
      return fine+(1-blend)*((t-w)*hb+(1-t)*hc+w*wave(p[d],p[d+2],time,back));
    }
    return wave(x,z,time,back);
  }
  return {add,heightAt};
}

export const lakeSwellGLSL=/* glsl */`
  #ifdef SHOAL
    uniform vec4 lakePhase;
    uniform vec2 lakeWeight;
    const vec4 lakeKX=${vector('x')},lakeKZ=${vector('z')},lakeAmplitude=${vector('a')};
    const vec4 lakeF=${vector('f')},lakeR=${vector('r')};
    float lakeHeight(vec2 p){
      if(p.y<=160.)return 0.;
      vec2 uv=shoalUV(p);
      vec4 a=lakeKX*p.x+lakeKZ*p.y;
      float h=0.;
      if(lakeWeight.x>0.)h+=lakeWeight.x*dot(lakeAmplitude,
        cos(a+lakeF-lakePhase+texture2D(shoalMap,uv+vec2(0.,.25))));
      if(lakeWeight.y>0.)h+=lakeWeight.y*dot(lakeAmplitude,
        cos(a+lakeR+lakePhase+texture2D(shoalMap,uv+vec2(0.,.625))));
      return smoothstep(160.,174.,p.y)*h;
    }
    // Derivatives of the signed angular delays correct the optical slopes.
    vec3 incidentLake(vec2 uv,vec4 a){
      a+=texture2D(shoalMap,uv);
      vec4 dh=-lakeAmplitude*sin(a);
      return vec3(dot(dh,lakeKX+texture2D(shoalMap,uv+vec2(0.,.125))),
                  dot(dh,lakeKZ+texture2D(shoalMap,uv+vec2(0.,.25))),
                  dot(lakeAmplitude,cos(a)));
    }
    vec3 lakePacket(vec2 p){
      vec2 uv=shoalUV(p);
      vec4 a=lakeKX*p.x+lakeKZ*p.y;
      vec3 packet=vec3(0.);
      if(lakeWeight.x>0.)packet+=lakeWeight.x*incidentLake(uv+vec2(0.,.25),a+lakeF-lakePhase);
      if(lakeWeight.y>0.)packet+=lakeWeight.y*incidentLake(uv+vec2(0.,.625),a+lakeR+lakePhase);
      float t=clamp((p.y-160.)/14.,0.,1.);
      // Product rule for the entrance taper.
      return packet*(t*t*(3.-2.*t))+vec3(0.,packet.z*(6./14.)*t*(1.-t),0.);
    }
  #endif
`;
