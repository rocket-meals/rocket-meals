// The scene keeps its JS render targets for its entire lifetime. When GL
// goes away Three builds new property maps on restore, but the old dispose
// listeners can still retain handles. A later resize would then delete
// framebuffers belonging to the previous context. Detach them while lost.
// dispose() leaves the target dimensions, attachments and CPU data intact.
import {WebGLRenderTarget} from 'three';

const groups=new WeakMap();

export function renderTarget(renderer,width,height,options){
  const target=new WebGLRenderTarget(width,height,options);
  const canvas=renderer?.domElement;
  if(!canvas?.addEventListener)return target;
  let targets=groups.get(canvas);
  if(!targets){
    targets=new Set();
    groups.set(canvas,targets);
    canvas.addEventListener('webglcontextlost',()=>{
      for(const t of targets)t.dispose();
    });
  }
  targets.add(target);
  return target;
}

// Keep screen derivatives in foliage and stone shaders on their original
// 2 × 2 pixel quads, including at odd render sizes. Drop the guard before
// exceeding the device limit on a very tall display.
export function terrainMargin(height,limit,low){
  return 2*Math.min(Math.max(0,Math.floor((limit-height)/2)),Math.round(height/(low?32:16)));
}

// Extra terrain below the picture preserves a refracted view of the bed
// even when the true crossing projects below the lower edge of the lens.
// The NDC transform y → s*y + (1-s) keeps the top edge fixed and keeps
// the same pixel centres. It must include the active temporal jitter.
export function drawTerrain(renderer,scene,camera,s){
  if(s===1)return renderer.render(scene,camera);
  const e=camera.projectionMatrix.elements,zoom=e[5],shift=e[9];
  e[5]=zoom*s;
  e[9]=shift*s+(s-1);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  try {
    renderer.render(scene,camera);
  } finally {
    e[5]=zoom;e[9]=shift;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
}

// Three r180 exposes no combined render-target colour and depth copy.
// Copy equal-size rectangles between two single-sampled attachments.
// The caller binds the destination normally, preserving Three's draw state.
// Look up both handles anew after every resize or context restoration.
export function blitTerrain(renderer,source,frame,margin=0){
  if(source.samples||frame.samples||frame.scissorTest||
     !Number.isInteger(margin)||margin<0||
     source.width!==frame.width||source.height!==frame.height+margin||
     source.texture.type!==frame.texture.type||source.texture.format!==frame.texture.format||
     !source.depthTexture||!frame.depthTexture||source.depthTexture.type!==frame.depthTexture.type||
     renderer.getRenderTarget?.()!==frame)return false;
  const read=renderer.properties?.get?.(source)?.__webglFramebuffer;
  const draw=renderer.properties?.get?.(frame)?.__webglFramebuffer;
  const gl=renderer.getContext?.();
  if(!read||!draw||read===draw||Array.isArray(read)||Array.isArray(draw)||
     !gl?.blitFramebuffer||!gl.bindFramebuffer)return false;
  const w=frame.width,h=frame.height;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER,read);
  try {
    gl.blitFramebuffer(0,margin,w,h+margin,0,0,w,h,gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT,gl.NEAREST);
  } finally {
    // setRenderTarget(frame) had bound this to both read and draw.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER,draw);
  }
  return true;
}
