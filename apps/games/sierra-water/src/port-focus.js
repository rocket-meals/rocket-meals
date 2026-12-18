import * as T from 'three';
import {portRadius} from './waterline.js';
import {rapidCoordinates} from './rapid-volume.js';

// In a surface crossing the water is much closer than the focus plane.
// Use the separation at the *exit point* of each camera ray. The centre of
// a curl can smear while its upper and lower neighbours remain sharp.
export const portFocusGLSL=/* glsl */`
  ${rapidCoordinates}
  uniform bool closePort;
  uniform vec3 portEye;
  uniform vec2 portScale;
  uniform mat3 portMap;
  uniform sampler2D shallowFocus,wideFocus;
  // Tensor product of two cubic B-splines. Pair the positive lobes so
  // hardware bilinear interpolation reconstructs all sixteen neighbours
  // in four reads, only where the lens touches the interface.
  vec3 portCircle(vec2 uv){
    vec2 dim=vec2(textureSize(wideFocus,0));
    vec2 z=uv*dim-.5,k=floor(z),t=z-k,s=1.-t;
    vec2 left=s*s*s/6.,right=t*t*t/6.;
    vec2 w=left+(.666666667-t*t+.5*t*t*t);
    vec2 a=(k+.5-left/w)/dim;
    vec2 b=(k+1.5+right/(1.-w))/dim;
    vec3 tl=textureLod(wideFocus,a,0.).rgb;
    vec3 tr=textureLod(wideFocus,vec2(b.x,a.y),0.).rgb;
    vec3 bl=textureLod(wideFocus,vec2(a.x,b.y),0.).rgb;
    vec3 br=textureLod(wideFocus,b,0.).rgb;
    return mix(mix(br,bl,w.x),mix(tr,tl,w.x),w.y);
  }
  vec3 portFocus(vec3 base){
    if(!closePort)return base;
    vec3 r=normalize(portMap*vec3(v*2.-1.,1.));
    vec3 p=portEye+${portRadius}*r;
    float gap=p.y-rapidLevel(p.xz);
    // The top map estimates separation along world Y. Divide by the
    // magnitude of the local gradient to get approximate normal distance.
    vec2 uv=rapidUV(p.xz);
    vec2 stepUV=1./vec2(textureSize(rapidTop,0));
    vec2 dx=vec2(stepUV.x,0.),dz=vec2(0.,stepUV.y);
    vec2 slope=vec2(textureLod(rapidTop,uv+dx,0.).r-textureLod(rapidTop,uv-dx,0.).r,
                   textureLod(rapidTop,uv+dz,0.).r-textureLod(rapidTop,uv-dz,0.).r);
    slope=slope*(2.*rapidFrame.z)/stepUV;
    float separation=abs(gap)*inversesqrt(1.+dot(slope,slope));
    float cover=1.-smoothstep(.014,.111,separation);
    if(cover<=.001)return base;
    vec3 soft=textureLod(shallowFocus,v,0.).rgb;
    vec3 broad=portCircle(v*portScale);
    float aperture=smoothstep(.085,.957,cover);
    return mix(base,mix(soft,broad,aperture),.982*smoothstep(.0,.88,cover));
  }
`;
// Approximate optical defocus with a Gaussian. Each output pixel is centred
// between four input texels. Merge every 2 × 2 block at its light centroid,
// so a bilinear fetch represents its separable weights. Build one quadrant
// once per resize. Keep a minimum width for the two-texel sampling pitch.
export function apertureKernel(height,out=new Float32Array(48)){
  // The cubic reconstruction contributes 2/3 more variance at this
  // pitch than linear interpolation. Keep the same apparent aperture.
  const variance=Math.min(17.89,Math.max(.92**2,(.00735*height)**2-2/3));
  let at=0,sum=0;
  out.fill(0);
  for(let j=0;j<8;j+=2)for(let i=0;i<8;i+=2){
    let x=0,y=0,w=0;
    for(let b=j+.5;b<j+2;b++)for(let a=i+.5;a<i+2;a++){
      const d=Math.exp(-.5*(a*a+b*b)/variance);
      x+=a*d;y+=b*d;w+=d;
    }
    if(w>.0003){
      out[at++]=x/w;out[at++]=y/w;out[at++]=w;
      sum+=4*w;
    }
  }
  for(let i=2;i<at;i+=3)out[i]/=sum;
  return out;
}

export function createPortFocus(pass,target,draw,input,near){
  const basis=new T.Matrix3(),taps=new Float32Array(48);
  const u={closePort:{value:false},rapidFrame:{value:new T.Vector4()},rapidTop:{value:null},
    portEye:{value:new T.Vector3()},portMap:{value:basis},portScale:{value:new T.Vector2()},
    shallowFocus:{value:near.texture},wideFocus:{value:null}};
  let texture,blur,spread,height=0;
  function update(ctx){
    const rapid=ctx.water?.rapids;
    u.closePort.value=!!rapid&&ctx.waterline&&ctx.params.view==='natural';
    if(!u.closePort.value)return;
    u.rapidTop.value=rapid.u.rapidTop.value;
    u.rapidFrame.value=rapid.u.rapidFrame.value;
    const camera=ctx.camera;
    u.portEye.value=camera.position;
    basis.setFromMatrix4(camera.matrixWorld);
    const m=basis.elements,v=camera.projectionMatrix.elements;
    for(let i=0;i<3;i++){
      m[i]/=v[0];m[i+3]/=v[5];m[i+6]*=-1;
    }
    if(!texture){
      texture=target();
      // The bloom scratch is idle once the narrow and wide halos exist.
      // Average four quadrants of the footprint before downsizing.
      blur=pass(`
        uniform sampler2D beauty;
        uniform vec2 quarter;
        void main(){
          vec2 a=quarter,b=vec2(a.x,-a.y);
          vec3 c=textureLod(beauty,v+a,0.).rgb+textureLod(beauty,v-a,0.).rgb;
          c+=textureLod(beauty,v+b,0.).rgb+textureLod(beauty,v-b,0.).rgb;
          gl_FragColor=vec4(.25*c,1.);
        }`,{beauty:input,quarter:{value:new T.Vector2()}});
      blur.material.name='Water against the camera';
      spread=pass(`
        uniform sampler2D focus;
        uniform vec3 taps[16];
        void main(){
          vec2 px=1./vec2(textureSize(focus,0));
          vec2 centre=2.*gl_FragCoord.xy*px;
          vec3 sum=vec3(0.);
          for(int i=0;i<16;i++){
            vec3 q=taps[i];
            if(q.z==0.)break;
            vec2 a=px*q.xy,b=vec2(a.x,-a.y);
            vec3 c=textureLod(focus,centre+a,0.).rgb+textureLod(focus,centre-a,0.).rgb;
            c+=textureLod(focus,centre+b,0.).rgb+textureLod(focus,centre-b,0.).rgb;
            sum+=q.z*c;
          }
          gl_FragColor=vec4(sum,1.);
        }`,{focus:u.shallowFocus,taps:{value:taps}});
      spread.material.name='Port aperture';
      u.wideFocus.value=texture.texture;
    }
    if(height!==near.height){
      height=near.height;
      apertureKernel(height,taps);
    }
    blur.material.uniforms.quarter.value.set(.25/near.width,.25/near.height);
    texture.setSize(Math.ceil(near.width/2),Math.ceil(near.height/2));
    // An odd-sized scratch image still needs exact pairs of texels.
    u.portScale.value.set(.5*near.width/texture.width,.5*near.height/texture.height);
    draw(blur,near);
    draw(spread,texture);
  }
  return {u,update};
}
