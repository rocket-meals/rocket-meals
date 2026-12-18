import {center,width} from './world.js';
import {surfaceLevel} from './river-level.js';

// A spherical port centred at the eye. A ray leaves this glass either in
// air or under water. Its first visible surface face gives the side, even
// if the crest bends back across the horizon. No second scene is needed.
export const portRadius=.204;
const portSpeed=2.14;

// Signed horizontal distance to the swim corridor between the two
// shoulders of the plunge pool. The upstream limit leaves room for
// the camera port in front of the falling sheets. Test the actual bed,
// jet envelope and rock roofs separately when moving the camera.
export function poolMargin(x,z){
  return Math.min(z+29.4,-16-z,x+13.5,2.8-x);
}

// The submerged camera can move through the active part of the local
// pressure tile. Stay inside its banks and the fine surface mesh.
export function chuteMargin(x,z){
  return Math.min(z-39,81-z,width(z)-1.65-Math.abs(x-center(z)));
}

// A wet ray can reach the rock behind a fall without crossing a
// modeled surface. Near the moving toe, use the side of the glass it
// left. The clearance and direction can both be in homogeneous units.
// Beyond the splash zone trust the water mesh on steep waves.
export const portClip=/* glsl */`
  uniform vec3 portPlane;
  bool wetToe(vec3 d,float clearance,float w){
    // A small margin allows for a crest sampled between mesh vertices.
    return clearance<.39*w&&dot(portPlane.xz,d.xz)+${portRadius}*d.y
          +(portPlane.y+.018)*length(d)<0.;
  }
  bool wetRay(float tag,vec3 delta,float w,vec3 eye,float surface){
    if(tag<.65)return tag<.29;
    #ifdef CHUTE_PORT
      if(inRapids){
        vec3 port=eye+${portRadius}*normalize(delta);
        return port.y<rapidLevel(port.xz);
      }
    #endif
    float gap=delta.y-(surface-eye.y)*w;
    return gap<0.||(eye.z<0.&&wetToe(delta,gap,w));
  }
`;

const sample={};
function crest(ctx,x,z,lead){
  ctx.sim.sample(x,z,sample,true);
  return surfaceLevel(ctx.sim,z)+sample.wave+ctx.water.surfaceAt(x,z,sample,lead);
}
export function setMedium(ctx,lead=0){
  const {camera,sim,params}=ctx;
  const eye=camera.position, h=eye.y-surfaceLevel(sim,eye.z);
  // The pointer and audio need the geometric side even when a survey
  // palette disables the optical interface and its post-processing.
  const pool=poolMargin(eye.x,eye.z)>0;
  const chute=!!ctx.nav?.chute&&!ctx.game?.active&&!ctx.study?.active&&chuteMargin(eye.x,eye.z)>0;
  ctx.chute=chute;
  const wetRegion=eye.z>=159||pool||chute;
  ctx.belowSurface=wetRegion&&h<0;
  const optics=wetRegion&&params.view==='natural';
  // The immersion controls use the steady stage. The lens follows the
  // local impact waves, including the displacement under a passing crest.
  const moving=(pool||chute)&&optics&&Math.abs(h)<(chute?1.4:.9)&&ctx.water?.surfaceAt;
  const optical=moving?eye.y-crest(ctx,eye.x,eye.z,lead):h;
  const submerged=optics&&optical<0;
  // Keep both mesh faces through the entire swept height of a breaking
  // roller. Its local slope and orbital shift can carry the nearest crest
  // across the eye even when the broad pressure estimate is lower.
  const waterline=optics&&(chute?h>-.99&&h<1.34:Math.abs(optical)<(pool?.32:.405));
  if(waterline){
    const p=ctx.portPlane??=new Float32Array(3);
    if(moving){
      // Fit a plane through four points around the glass. A ray that
      // just grazes the toe crosses close to this ring, even when the
      // eye is under the raised centre of a short wave.
      const {x,z}=eye,r=portRadius;
      const a=crest(ctx,x-r,z,lead),b=crest(ctx,x+r,z,lead);
      const c=crest(ctx,x,z-r,lead),d=crest(ctx,x,z+r,lead);
      p[0]=.5*(a-b);
      p[1]=eye.y-.25*(a+b+c+d);
      p[2]=.5*(c-d);
    }else{
      p[0]=p[2]=0;
      p[1]=optical;
    }
  }
  if(submerged!==ctx.submerged||waterline!==ctx.waterline){
    ctx.submerged=submerged;
    ctx.waterline=waterline;
    ctx.invalidate();
  }
  const near=waterline?.019:.12;
  if(camera.near!==near){camera.near=near;camera.updateProjectionMatrix();}
}

// Cap velocity through the glass, integrating partial steps so a slow
// frame cannot skip from clear sky to a completely submerged picture.
export function throughPort(previous,target,towards,dt,radius=portRadius){
  const a=previous*towards,b=target*towards;
  if(b<=a||a>=radius||b<=-radius||dt<=0)return target;
  const enter=Math.max(0,(-radius-a)/(b-a));
  const cap=Math.max(-radius,a)+dt*(1-enter)*portSpeed;
  return towards*Math.min(b,cap);
}

// Limit approach and departure as well as the actual crossing. Outside
// the glass, convert the remaining gap into time at constant acceleration.
// This brings the camera down to the port speed before entry and releases
// the limit gradually after exit. The floor and obstacle tests still win.
export function glideThroughPort(previous,target,orientation,dt,auto){
  const a=orientation*previous,b=orientation*target;
  if(dt<=0||b<=a)return target;
  const pace=portSpeed,accel=auto?22:a<0?150:58;
  const outside=Math.abs(a)-portRadius;
  if(outside<=0)return throughPort(previous,target,orientation,dt);
  const duration=(Math.sqrt(pace*pace+2*accel*outside)-pace)/accel;
  const left=duration+dt*Math.sign(a);
  const limit=left<=0?-portRadius-left*pace:
    Math.sign(a)*(portRadius+left*(pace+.5*accel*left));
  return throughPort(previous,orientation*Math.min(limit,b),orientation,dt);
}

// The waterline is in the alpha of the resolved colour only while the
// camera crosses the surface. A thin meniscus magnifies the surroundings
// and reflects a softer filament of sky along the high edge of the film.
export const glassLine=/* glsl */`
  uniform bool waterline;
  // Directional tent filter across the edge. The film is a few pixels
  // thick, even if the actual transition is a binary coverage mask.
  vec4 lineTap(vec2 pos,vec2 tangent){
    return .38*texture2D(beauty,pos)
        +.23*(texture2D(beauty,pos+tangent)+texture2D(beauty,pos-tangent))
        +.08*(texture2D(beauty,pos+2.*tangent)+texture2D(beauty,pos-2.*tangent));
  }
  vec3 meniscus(vec3 base){
    if(!waterline)return base;
    float span=max(4.5,.015/px.y);
    vec2 stepY=vec2(0.,span*px.y),stepX=vec2(span*px.x,0.);
    float up=texture2D(beauty,v+stepY).a;
    float dn=texture2D(beauty,v-stepY).a;
    float lt=texture2D(beauty,v-stepX).a;
    float rt=texture2D(beauty,v+stepX).a;
    vec2 n=vec2(lt-rt,dn-up);
    if(dot(n,n)<.002)return base;
    vec2 normal=normalize(n);
    vec2 bend=normal*span*px;
    vec2 tangent=vec2(normal.y,-normal.x)*max(1.48,.22*span)*px;
    // Estimate signed coverage at the centre. Sampling both sides of
    // the rim avoids a dark one-pixel staircase in a horizontal shot.
    vec4 a=lineTap(v+.20*bend,tangent),b=lineTap(v-.20*bend,tangent);
    vec4 c=lineTap(v,tangent);
    vec4 d=lineTap(v+.51*bend,tangent),e=lineTap(v-.51*bend,tangent);
    // Integrate over the circle of confusion at the glass. In particular
    // the bright reflection and its darker underside must blend across
    // several scanlines even for a perfectly horizontal water surface.
    float wet=.50*c.a+.46*(a.a+b.a)+.43*(d.a+e.a);
    for(int i=0;i<8;i++){
      vec2 tap=v+((float(i)-3.5)*.202)*bend;
      wet+=texture2D(beauty,tap).a;
    }
    wet/=10.28;
    float transition=1.-abs(2.*wet-1.);
    vec3 l=texture2D(beauty,v+(.60-1.46*wet)*bend).rgb;
    vec3 film=.26*c.rgb+.175*(a.rgb+b.rgb)+.092*(d.rgb+e.rgb)+.206*l;
    vec3 sky=texture2D(beauty,v+1.22*bend).rgb;
    float dark=smoothstep(.20,.64,wet)*(1.-smoothstep(.64,.98,wet));
    float silver=smoothstep(.025,.245,wet)*(1.-smoothstep(.245,.535,wet));
    film*=1.-.64*dark;
    film+=silver*(.105*sky+vec3(.024,.032,.029));
    return mix(base,film,smoothstep(.014,.47,transition));
  }
`;
