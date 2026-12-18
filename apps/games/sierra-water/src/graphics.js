// Three r180's compileAsync polls mutable material properties on a timer.
// A lost context replaces those properties, and disposing during startup
// clears them. Own the poll so no timer can use a discarded GL program.
export function queuePrograms({renderer,refraction,scene,camera},objects) {
  const gl=renderer.getContext();
  const cache=renderer.properties;
  const old=renderer.getRenderTarget();
  const programs=new Set();
  try {
    renderer.setRenderTarget(refraction);
    for(const object of objects){
      for(const material of renderer.compile(object,camera,scene)){
        // Same binding compileAsync uses in the pinned Three version.
        programs.add(cache.get(material).currentProgram);
      }
    }
  } finally {
    renderer.setRenderTarget(old);
  }
  return function poll(){
    if(gl.isContextLost()||renderer.properties!==cache)return 'lost';
    for(const program of programs){
      if(!program?.program)return 'failed';
      if(!program.isReady())continue;
      if(!gl.getProgramParameter(program.program,gl.LINK_STATUS)){
        return gl.isContextLost()?'lost':'failed';
      }
      programs.delete(program);
    }
    return programs.size?'pending':'ready';
  };
}

// Keep drawing the lightweight 3D pass until the full program has linked.
// The simulation, input and render targets stay live through the handoff.
export function surfaceUpgrade(ctx){
  const {water}=ctx;
  let poll,settled=false;
  return {
    reset(){
      poll=null;
      settled=false;
      water.useDetail(false);
    },
    update(){
      if(settled||ctx.renderer.getContext().isContextLost())return false;
      let state;
      try{
        poll??=queuePrograms(ctx,[water.detailMesh]);
        state=poll();
      }catch{
        // Even if a driver rejects the optional pass during submission,
        // keep the already linked surface and running simulation.
        state='failed';
      }
      if(state==='pending')return false;
      poll=null;
      if(state==='lost')return false;
      settled=true;
      if(state!=='ready')return false;
      water.useDetail(true);
      ctx.invalidate(true);
      return true;
    }
  };
}
