import * as THREE from 'three';

// Velocity pairs, wave pairs, current load and wave differences share
// one sampler. Unlike a 3D texture, a 2D array can hold 460 rows even
// on WebGL 2 devices whose maximum 3D texture dimension is only 256.
export const flowGLSL=/* glsl */`
  uniform highp sampler2DArray channel;
  uniform float flowTime;
  vec4 flowAt(vec2 uv){
    vec4 velocity=texture(channel,vec3(uv,0.));
    vec4 surface=texture(channel,vec3(uv,1.));
    return mix(vec4(velocity.xy,surface.xy),vec4(velocity.zw,surface.zw),flowTime);
  }
  vec4 loadAt(vec2 uv){return texture(channel,vec3(uv,2.));}
  vec2 flowSlope(vec2 uv,vec2 stepUV){
    // Centred differences commute with both spatial and temporal
    // interpolation. A clamped tap shortens the span at the outer edge.
    vec2 edge=clamp(.5+min(uv,1.-uv)/stepUV,vec2(0.),vec2(1.));
    vec4 d=texture(channel,vec3(uv,3.));
    return mix(d.xy,d.zw,flowTime)*edge;
  }
`;

// Use the same truncation as Three's toHalfFloat for finite hydraulic
// fields. Read the float bits directly from the existing staging buffer.
export function halfWriter(data,pixels){
  const bits=new Uint32Array(data.buffer);
  const base=new Uint16Array(512),shift=new Uint8Array(512);
  for(let i=0;i<512;i++){
    const exponent=(i&255)-127;
    base[i]=THREE.DataUtils.toHalfFloat((i<256?1:-1)*Math.min(65504,2**exponent));
    // Ten mantissa bits for normals, progressively fewer for subnormals.
    shift[i]=exponent>15?24:Math.min(24,Math.max(13,-exponent-1));
  }
  function half(value){
    const index=value>>>23;
    return base[index]+((value&0x7fffff)>>>shift[index]);
  }
  // Ranges always contain complete RGBA texels.
  return (start,end)=>{
    for(let i=start;i<end;i+=4){
      pixels[i]=half(bits[i]);
      pixels[i+1]=half(bits[i+1]);
      pixels[i+2]=half(bits[i+2]);
      pixels[i+3]=half(bits[i+3]);
    }
  };
}

export function flowMap(sim, renderer) {
  const { nx, nz } = sim.grid;
  const linearFloat = renderer.extensions.has('OES_texture_float_linear');
  const count=nx*nz*4,data=new Float32Array(count*4);
  const pixels=linearFloat?data:new Uint16Array(data.length);
  const toHalf=linearFloat?null:halfWriter(data,pixels);
  const channel=new THREE.DataArrayTexture(pixels,nx,nz,4);
  channel.type=linearFloat?THREE.FloatType:THREE.HalfFloatType;
  channel.magFilter=channel.minFilter=THREE.LinearFilter;
  const velocity=data.subarray(0,count),surface=data.subarray(count,2*count);
  const load=data.subarray(2*count,3*count),d=data.subarray(3*count);
  const previous=sim.flowHistory?.();
  const flowTime={value:1};
  // Drawing may be skipped after staging a full update. Until Three
  // confirms that upload, an intervening impact must keep all four layers.
  let revision=-1,packed=-1,resident=-1;
  let firstImpact=nz,lastImpact=-1;
  let acknowledged=-1;
  // Three builds new property maps on restoration. Release the old
  // handle and its disposal listener while the context is still lost.
  const canvas=renderer.domElement;
  const release=()=>channel.dispose();
  channel.onUpdate=()=>{
    if(acknowledged<0)canvas?.addEventListener?.('webglcontextlost',release);
    resident=packed;
    acknowledged=channel.version;
  };
  // Three r180 exposes layer updates but no partial-row array uploads.
  // Use its binding cache and existing handle only after a complete draw.
  // A different backend or unacknowledged update takes the layer path.
  function uploadBand(first,end){
    if(end<=first||end-first>=nz||acknowledged!==channel.version)return false;
    const state=renderer.state,entry=renderer.properties?.get?.(channel);
    if(!entry?.__webglTexture||entry.__version!==acknowledged||
       !state?.activeTexture||!state.bindTexture||!state.unbindTexture)return false;
    const gl=renderer.getContext?.();
    if(!gl?.texSubImage3D)return false;
    const target=gl.TEXTURE_2D_ARRAY,type=linearFloat?gl.FLOAT:gl.HALF_FLOAT;
    state.activeTexture(gl.TEXTURE0);
    state.bindTexture(target,entry.__webglTexture,gl.TEXTURE0);
    try{
      // Match Three's unpack state for a raw, unflipped array. The
      // source offset counts typed elements, including in half precision.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT,channel.unpackAlignment);
      for(let layer=1;layer<=3;layer+=2){
        const offset=(layer*nz+first)*nx*4;
        gl.texSubImage3D(target,0,0,first,layer,nx,end-first,1,gl.RGBA,type,pixels,offset);
      }
    }finally{state.unbindTexture();}
    return true;
  }
  function invalidate(){
    revision=packed=resident=acknowledged=-1;
    channel.clearLayerUpdates();
  }
  channel.addEventListener('dispose',()=>{
    canvas?.removeEventListener?.('webglcontextlost',release);
    invalidate();
  });
  function upload(animate=true) {
    flowTime.value=previous&&animate?previous.fraction:1;
    if (sim.revision === revision) return;
    revision = sim.revision;
    const flow=sim.flowRevision??revision;
    const {wave,turbulence}=sim.grid;
    // Only pressure waves move between hydraulic solves. Repack the
    // union of their old and new support, including rows that dried or
    // fell below the wave threshold. The bounds belong to this staging
    // buffer, so skipped draws and a second reader need no special case.
    const first=previous?.firstImpact??0, last=previous?.lastImpact??nz-1;
    const stride=4*nx, changed=flow!==packed;
    const begin=changed?0:Math.min(first,firstImpact)*stride;
    const end=changed?count:(Math.max(last,lastImpact)+1)*stride;
    firstImpact=first;
    lastImpact=last;
    if(changed){
      const {vx,vz,foam,depth,turbidity}=sim.grid;
      const {vx:px,vz:pz}=previous??sim.grid;
      for(let row=0,i=0,j=0;row<nz;row++){
        const rise=sim.surging?sim.flood.rise[row]:0;
        for(const end=i+nx;i<end;i++,j+=4){
          velocity[j]=px[i];
          velocity[j+1]=pz[i];
          velocity[j+2]=vx[i];
          velocity[j+3]=vz[i];
          load[j]=foam[i];
          load[j+1]=depth[i];
          load[j+2]=turbidity[i];
          load[j+3]=rise;
        }
      }
      toHalf?.(0,count);
      toHalf?.(2*count,3*count);
      packed=flow;
    }
    const prior=previous?.baseWave??wave;
    const impact=previous?.impact,rough=previous?.turbulence??turbulence;
    for(let i=begin/4,j=begin;j<end;i++,j+=4){
      surface[j]=prior[i]+(impact?impact[i]:0);
      surface[j+1]=rough[i];
      surface[j+2]=wave[i];
      surface[j+3]=turbulence[i];
    }
    // Both wave samples include the current impulse. Reuse the stencil
    // between hydraulic ticks, even while interpolation advances.
    // Include one neighbour beyond each end of the centred stencil.
    const start=Math.max(0,begin-stride),limit=Math.min(count,end+stride);
    for(let row=start;row<limit;row+=stride){
      const up=Math.max(0,row-stride),down=Math.min(count-stride,row+stride);
      for(let x=0;x<stride;x+=4){
        const j=row+x;
        const left=row+Math.max(0,x-4),right=row+Math.min(stride-4,x+4);
        d[j]=surface[left]-surface[right];
        d[j+1]=surface[up+x]-surface[down+x];
        d[j+2]=surface[left+2]-surface[right+2];
        d[j+3]=surface[up+x+2]-surface[down+x+2];
      }
    }
    toHalf?.(count+begin,count+end);
    toHalf?.(3*count+start,3*count+limit);
    if(resident===flow){
      if(uploadBand(start/stride,limit/stride))return;
      channel.addLayerUpdate(1);
      channel.addLayerUpdate(3);
    }else channel.clearLayerUpdates();
    channel.needsUpdate=true;
  }
  upload();
  return {channel,flowTime,upload,invalidate};
}
