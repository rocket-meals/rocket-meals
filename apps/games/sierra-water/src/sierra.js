// A complete Three.js stage. For just the physics import createHydro from
// hydro.js. The engine below has no dependency on Patch or its controls.
import * as T from 'three';
import {queuePrograms,surfaceUpgrade} from './graphics.js';
import BedWorker from './bed.worker.js?worker';
import {createReservoir} from './reservoir.js';
import {createStory} from './story.js';
import {createStage} from './stage.js';
import {createHydro} from './hydro.js';
import {createNavigation} from './views.js';
import {createLandscape} from './landscape.js';
import {createForest} from './forest.js';
import {createAquatic} from './aquatic.js';
import {createWater,prepareSurface} from './water.js';
import {createGame} from './kayak.js';
import {createEffects} from './effects.js';
import {createAudio} from './audio.js';
import {coveStart} from './cove-track.js';
import {setMedium} from './waterline.js';
import {surfaceLevel,marginDepth} from './river-level.js';
import {occludesWater} from './pick-bed.js';
import {ZMIN,ZMAX} from './world.js';

const nextTask=()=>new Promise(resolve=>setTimeout(resolve,0));
// Do not queue multiple full-world passes while the first shaders are
// compiling. Give the browser time to present each warm-up frame and let
// the host process its controls. Never block in a synchronous GPU wait.
async function finishWarmFrame(gl,signal){
  const fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);
  if(!fence)return !gl.isContextLost();
  // The browser may replace the context while a warm-up draw is in
  // flight. A sync object is only valid on the context that issued it.
  let lost=false;
  const cancel=()=>{lost=true};
  gl.canvas.addEventListener('webglcontextlost',cancel);
  gl.flush();
  try{
    while(!signal?.aborted&&!lost&&!gl.isContextLost()&&gl.clientWaitSync(fence,0,0)===gl.TIMEOUT_EXPIRED){
      await new Promise(resolve=>setTimeout(resolve,16));
    }
    return !lost&&!gl.isContextLost();
  }finally{
    gl.canvas.removeEventListener('webglcontextlost',cancel);
    if(!lost&&!gl.isContextLost())gl.deleteSync(fence);
  }
}
export const scenes=['cove','inlet','lake','kayak','cruise','drain','race'];
export const lights=['morning','noon','dusk'];

export async function createSierra(canvas,{progress=()=>{},worker=true,canDraw=()=>true,signal,progressive=false,conserve=false}={}){
  function check(){if(signal?.aborted)throw new DOMException('Stopped','AbortError')}
  const report=async (n,label)=>{check();progress(n,label);await nextTask();check()};
  await report(.05,'Setting up WebGL');
  const ctx=createStage(canvas,undefined,conserve);
  const {camera,renderer}=ctx;
  ctx.progressive=progressive||conserve;
  const parallel=renderer.extensions.has('KHR_parallel_shader_compile');
  let upgrade=null,shaderFailure=false;
  function resetPrograms(){
    shaderFailure=false;
    upgrade?.reset();
  }
  canvas.addEventListener('webglcontextlost',resetPrograms);
  function dispose(){
    canvas.removeEventListener('webglcontextlost',resetPrograms);
    ctx.nav?.detach?.();
    ctx.sim?.background(null);
    ctx.detach();
    ctx.audio?.setEnabled(false);
    // Forced loss can synchronously wait for the driver's entire shader
    // queue. Let the browser retire an abandoned, still-compiling canvas.
    const release=!renderer.getContext().isContextLost()&&renderer.info.programs.every(p=>!p.program||p.isReady());
    renderer.dispose();
    if(release)renderer.forceContextLoss();
  }
  signal?.addEventListener('abort',dispose,{once:true});
  renderer.debug.onShaderError=gl=>{if(!gl.isContextLost())shaderFailure=true};
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  ctx.reducedMotion=motion.matches;
  const params=ctx.params={flow:1,speed:1,sediment:1,fromLake:true,wind:.5,weather:'morning',
    view:'natural',erosion:true,paused:false,blur:motion.matches?0:.49,drops:!motion.matches,
    warm:0,noon:0,storm:0,haze:1,clarity:1,polar:false};
  // Start one loading batch before yielding between construction stages.
  // Otherwise the first group of maps can finish before the next is queued.
  const assets=ctx.assets=new T.LoadingManager();
  const missing=[];
  const loaded=new Promise(resolve=>{assets.onLoad=resolve});
  assets.onError=path=>missing.push(path);
  assets.itemStart('scene');
  await report(.12,'Mapping the channel');
  const sim=ctx.sim=createHydro({narrows:'table'});
  sim.reservoir=createReservoir();
  if(worker && typeof Worker!=='undefined'){
    try{sim.background(new BedWorker())}
    catch{console.warn('Continuing with the main-thread solver.')}
  }
  const nav=ctx.nav=createNavigation(ctx,canvas);
  nav.go(3);
  const surface=prepareSurface(ctx);
  if(canDraw()&&!renderer.getContext().isContextLost()){
    // Overlap the longest shader with terrain generation and texture
    // downloads. warmMaterials checks the cached link on the actual tiles.
    queuePrograms(ctx,[new T.Mesh(undefined,surface.starter)]);
    renderer.getContext().flush();
  }
  await report(.22,'Growing the valley');
  ctx.landscape=createLandscape(ctx);
  await report(.28,'Planting the pines');
  ctx.forest=createForest(ctx);
  ctx.aquatic=createAquatic(ctx);
  ctx.landscape.group.add(ctx.aquatic.group);
  await report(.36,'Preparing the water');
  ctx.water=createWater(ctx,surface);
  const game=ctx.game=createGame(ctx,nav);
  ctx.effects=createEffects(ctx);
  ctx.audio=createAudio(ctx);
  assets.itemEnd('scene');
  await loaded;check();
  if(missing.length)throw Error('Could not load '+missing.join(', '));
  let time=0,scene='cove',story=null;
  const stories=new Map();
  function place(name){
    if(!scenes.includes(name))throw new RangeError('Unknown view '+name);
    story?.enable(false);
    story=null;
    scene=name;
    nav.clearInput();
    game.setDeck(false);
    game.active=false;
    params.erosion=name!=='drain'&&name!=='race';
    if(!params.erosion){
      // Share the terrain, materials and one GL context between the
      // free camera, navigation and both interactive time lapses.
      sim.update(0,params);
      if(!stories.has(name))stories.set(name,createStory(ctx,name));
      story=stories.get(name);
      story.enable(true);
    }else{
      nav.go(name==='inlet'?6:3);
    }
    if(name==='cove'||name==='cruise'){
      game.fitChase(true);
      game.startLaunch(name==='cove'?{...coveStart,fixed:true}:undefined);
    }else if(name==='kayak'){
      game.fitChase(false);
      game.startLake();
    }
    ctx.water.clearStones();
    ctx.water.clearFoam?.();
    ctx.invalidate(true);
  }
  function cast(){
    if(scene!=='cove')return;
    // Release the existing hull in place, preserving orbit and zoom.
    game.moored=false;
    scene='cruise';
    ctx.invalidate();
  }
  function set(values){
    const {light,wind,clarity,flow,polar}=values;
    if(light!==undefined){
      if(!lights.includes(light))throw new RangeError('Unknown light '+light);
      Object.assign(params,{weather:light,warm:Number(light==='dusk'),noon:Number(light==='noon')});
    }
    if(Number.isFinite(wind))params.wind=T.MathUtils.clamp(wind,0,150)/100;
    if(Number.isFinite(clarity))params.clarity=T.MathUtils.clamp(clarity,40,160)/100;
    if(Number.isFinite(flow))params.flow=T.MathUtils.clamp(flow,24,120)/60;
    if(typeof polar==='boolean')params.polar=polar;
    if(values.scene!==undefined)place(values.scene);
    else{
      if(story)story.dirty=true;
      ctx.invalidate(light!==undefined);
    }
  }
  function frame(seconds){
    if(!Number.isFinite(seconds))throw new TypeError('A finite timestep in seconds is required');
    check();
    upgrade?.update();
    const dt=story?.paused?0:Math.min(.08,Math.max(0,seconds));
    if(dt>0)ctx.measure(dt*1000);
    if(!story)nav.update(dt);
    time+=dt;
    sim.update(dt,params);
    story?.advance(dt);
    ctx.landscape.update(dt,time);
    game.update(dt);
    ctx.forest.update(dt,time);
    if(!story?.basin)ctx.aquatic.update(dt,time);
    setMedium(ctx,dt);
    ctx.water.update(dt,time);
    ctx.effects.update(dt,time);
    if(story)story.sync(story.time);
    ctx.audio.update(dt,time);
    ctx.draw(ctx,time);
    if(shaderFailure)throw Object.assign(Error('The water shaders could not compile.'),{kind:'shader'});
  }
  function ripple(u,v){
    // Raymarch the same surface profile used for buoyancy. Reject hits
    // hidden by a nearer piece of shore, including the gravel bars.
    const ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2(2*u-1,1-2*v),camera);
    const p=new T.Vector3();
    for(let d=.25;d<280;d+=.5){
      ray.ray.at(d,p);
      if(p.y>surfaceLevel(sim,p.z,p.x))continue;
      let a=Math.max(0,d-.5),b=d;
      for(let j=0;j<8;j++){
        const m=(a+b)/2;
        ray.ray.at(m,p);
        if(p.y>surfaceLevel(sim,p.z,p.x))a=m;else b=m;
      }
      if(p.z<ZMIN||p.z>ZMAX||marginDepth(sim,p.x,p.z)!==null||occludesWater(ctx,ray,b-.1))return false;
      sim.disturb(p.x,p.z);
      ctx.water.splash(p.x,p.z);
      ctx.water.stir(p.x,p.z);
      ctx.invalidate();
      return true;
    }
    return false;
  }
  // Compile against the terrain target, which uses the same linear
  // working space as the water pass. A default-framebuffer warm-up
  // would compile a second, unused set of output transforms.
  place('cove');
  // A GPU handoff can happen during texture decoding or any progress
  // callback. Never allocate render targets on a lost context. Three
  // replaces its GL property maps when the context comes back.
  async function waitForGraphics(){
    while(renderer.getContext().isContextLost()||!canDraw()){
      check();await new Promise(resolve=>setTimeout(resolve,100));
    }
  }
  async function warmMaterials(){
    for(;;){
      await waitForGraphics();
      check();
      // Submit the expensive surface first and overlap it with the other
      // materials. Release the render target before yielding to the page.
      const poll=queuePrograms(ctx,[ctx.water.group,ctx.landscape.group,ctx.forest.group,game.group,ctx.effects.group]);
      await report(.67,'Compiling reflections');
      let state;
      while((state=poll())==='pending'){
        await new Promise(resolve=>setTimeout(resolve,16));
        check();
      }
      if(state==='lost')continue;
      if(state==='failed')throw Object.assign(Error('The water shaders could not compile.'),{kind:'shader'});
      break;
    }
  }
  await report(.45,'Shading the valley');
  // Compile the activities alongside the cove so a first click doesn't
  // have to wait behind the full water shader on the driver's queue.
  // The lighter retry keeps its smaller, on-demand working set.
  if(progressive&&!conserve&&!ctx.software){
    for(const name of ['drain','race']){
      const activity=createStory(ctx,name);
      activity.enable(false);
      stories.set(name,activity);
      await report(name==='drain'?.53:.59,name==='drain'?'Filling the lake':'Folding the boats');
    }
  }
  await warmMaterials();
  // One visible frame. Drawing the whole valley for four viewpoints
  // before accepting any input used to rebuild the targets repeatedly.
  await report(.81,'Lighting Willow Cove');
  for(;;){
    await waitForGraphics();
    check();
    place('cove');
    frame(.016);
    await report(.91,'Finishing the reflections');
    if(await finishWarmFrame(renderer.getContext(),signal))break;
    await waitForGraphics();
    ctx.water.invalidate();
    ctx.resize();
  }
  check();
  // Without a non-blocking completion query, stay on the lighter pass.
  if(progressive&&!conserve&&parallel)upgrade=surfaceUpgrade(ctx);
  return {ctx,frame,set,cast,ripple,dispose,warmMaterials,steer:nav.steer,
    refreshDetail:()=>upgrade?.update(),
    reduceDetail(){
      // Retain the current context, activity and input. A second renderer
      // could block behind the first renderer's unfinished shader.
      upgrade?.reset();
      upgrade=null;
      ctx.reduceResolution();
      ctx.invalidate(true);
    },
    get scene(){return scene},get story(){return story},recenter(){place(scene)},
    get elapsed(){return time},
    resize(){ctx.resize();if(game.active)game.fitChase(game.launch);if(story)story.dirty=true;ctx.invalidate(true)}};
}
