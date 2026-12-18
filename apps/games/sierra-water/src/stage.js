import {renderTarget,blitTerrain,drawTerrain,terrainMargin} from './targets.js';
import {mirrorOnly} from './deck.js';
import {createCloudLight} from './cloud-light.js';
import {airWaterSun,createSunDepth} from './sun.js';
import {setSunDirection} from './solar.js';
import {refractedSun} from './lake-optics.js';
import {returnWind} from './return-light.js';
import * as T from 'three';
import {createLens} from './lens.js';
import {cameraSamples} from './aerial.js';
import {clamp} from './world.js';
import {surfaceLevel} from './river-level.js';

import {atmosphere} from './sky.js';

export function reflectedCamera(camera, mirror, matrix, below, height, split) {
  const up=new T.Vector3(0,1,0);
  mirror.position.copy(camera.position);
  mirror.position.y=2*height-mirror.position.y;
  mirror.up.copy(camera.up).applyQuaternion(camera.quaternion).reflect(up);
  mirror.lookAt(camera.getWorldDirection(new T.Vector3()).reflect(up).add(mirror.position));
  mirror.updateMatrixWorld();
  mirror.projectionMatrix.copy(camera.projectionMatrix);
  // Keep offscreen shore in the mirror when a small wave tilts the ray.
  mirror.projectionMatrix.elements[0]*=.805;
  mirror.projectionMatrix.elements[5]*=.72;
  matrix.set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1)
        .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
  // At the meniscus both sides of the interface are in frame. Preserve
  // the sky and the lake bed together until the lens is clear.
  if(split){
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    return;
  }
  // Oblique near plane, following Lengyel's projection construction.
  const margin=.12;
  const plane=new T.Plane(below?up.negate():up,(below?height:-height)+margin).applyMatrix4(mirror.matrixWorldInverse);
  const clip=new T.Vector4(...plane.normal.toArray(),plane.constant);
  const e=mirror.projectionMatrix.elements;
  const q=new T.Vector4(Math.sign(clip.x)/e[0],Math.sign(clip.y)/e[5],-1,(1+e[10])/e[14]);
  const scale=2/clip.dot(q);
  clip.multiplyScalar(scale);
  e[2]=clip.x; e[6]=clip.y; e[10]=clip.z+1; e[14]=clip.w;
  mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
  // The new near plane keeps scale * (y - height + margin) >= 0
  // in air. A steep upward look can reverse the retained half-space.
  if(!below&&scale>0&&Number.isFinite(scale))return height-margin;
}

export function createStage(canvas,renderer,conserve=false) {
  const query=new URLSearchParams(location.search);
  // Only the depth-free final lens pass draws to the default framebuffer.
  renderer??=new T.WebGLRenderer({canvas,powerPreference:conserve?'default':'high-performance',antialias:false,alpha:false,depth:false});
  const gl=renderer.getContext(), debug=gl.getExtension('WEBGL_debug_renderer_info');
  const transientDepth=[gl.DEPTH_ATTACHMENT];
  const software=debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  const compact=matchMedia('(max-width: 650px), (pointer: coarse) and (max-height: 650px)').matches;
  // iPads and high-DPR phones can report many CPU cores but share the
  // GPU's memory with the page hosting this demo and its video player.
  const constrained=compact||navigator.maxTouchPoints>1||navigator.hardwareConcurrency<=4||
    (navigator.deviceMemory||8)<=4||renderer.capabilities.maxTextureSize<8192||
    !renderer.extensions.has('EXT_color_buffer_float');
  const low=conserve || (window.patch?.quality==="low"||window.patch?.quality==="medium") || query.has('low') || (!query.has('high') && (software || constrained));
  const lens=createLens(renderer,low);
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(54,1,.12,1400);
  const mirror=camera.clone();
  mirror.layers.enable(mirrorOnly);
  const drawMirror=()=>renderer.render(scene,mirror);
  renderer.autoClear=false;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.03;
  renderer.setClearColor(0xc4daea,1);
  scene.fog=new T.FogExp2(0xabbfda,.00388);
  const sunDir=new T.Vector3(.035,.41,-.94).normalize();
  const sunWater={value:new T.Vector4()};
  const sun=new T.DirectionalLight(0xffefcd,4.4);
  sun.castShadow=true;
  Object.assign(sun.shadow.camera,{near:8,far:310,left:-76,right:76,top:76,bottom:-76});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(software||low?1024:query.has("high")?4096:2048);
  const sunDepth=createSunDepth(sun,renderer.capabilities.maxTextureSize,renderer);
  sun.shadow.bias=-.00016;
  sun.shadow.normalBias=.095;
  sun.shadow.intensity=.88;
  const sky=atmosphere(sunDir,low);
  sunDepth.cloud=createCloudLight(sky.material.uniforms.weather.value);
  const ambient=new T.HemisphereLight(0xc2d6ed,0xb8a689,1.21);
  scene.add(sun,sun.target,ambient,sky);
  const type=renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType;
  const reflection=renderTarget(renderer,768,512,{type,minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true,depthTexture:new T.DepthTexture(768,512,T.UnsignedIntType)});
  // Composite a separate transparent vessel mirror. A single planar
  // pass lets the bow occlude distant scenery even for water beyond it.
  const vessel=renderTarget(renderer,2,2,{type});
  reflection.vessel=vessel.texture;
  reflection.matrix=new T.Matrix4();
  reflection.fromTexture=new T.Matrix4();
  const refraction=renderTarget(renderer,1280,720,{type,depthTexture:new T.DepthTexture(1280,720,T.UnsignedIntType),samples:low||!query.has("high")?0:2});

  const terrainScale=refraction.terrainScale={value:1};
  // The terrain pass doubles as the underwater background. Restore its depth
  // before drawing animated meshes so foam and spray can pass behind rocks.
  const copy=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{terrainScale,colorMap:{value:refraction.texture},depthMap:{value:refraction.depthTexture}},
    depthFunc:T.AlwaysDepth,
    vertexShader:`
      varying vec2 vUv;
      void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      uniform sampler2D colorMap,depthMap;
      uniform float terrainScale;
      varying vec2 vUv;
      void main() {
        vec2 source=vec2(vUv.x,1.+(vUv.y-1.)*terrainScale);
        gl_FragDepth=texture2D(depthMap,source).r;
        gl_FragColor=vec4(texture2D(colorMap,source).rgb,.84);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  copy.frustumCulled=false;
  let dirty=true,shadowZ=Infinity,prevView='',lastRefresh=-100;
  let lastFilm=0,lastDamp=0;
  let underway=false,moving=false, motionUntil=0, lastMirror=-1, lastRevision=-1, frame=0;
  let scale=1,qualityScale=1,est=16.7,sinceResize=0,pressure=0;
  const adaptive=!query.has('fixed') && !query.has('manual');
  // Distinguish a new view (one expensive frame) from sustained motion.
  // Switch resolution in steps with a long cooldown to avoid reallocating
  // render targets in response to occasional slow frames.
  function measure(ms) {
    if(!adaptive || document.hidden || ms>220 || ms<=0 || software)return;
    // A single slow frame at a camera cut should not cost a quality step.
    est+=.065*(Math.min(ms,50)-est);
    pressure=clamp(pressure+(est>17.23 ? 1 : -2),0,40);
    if(++sinceResize<36)return;
    const prev=scale;
    if(pressure>=20)scale=Math.max(.58,scale-.105);
    if(est<16.78 && pressure===0 && sinceResize>420)scale=Math.min(1,scale+.0525);
    if(scale!==prev)resize();
  }
  const prevPV=new T.Matrix4(), pv=new T.Matrix4(), renderedPV=new T.Matrix4();
  let jittered=false;
  function resize() {
    const w=Math.max(2,canvas.clientWidth), h=Math.max(2,canvas.clientHeight);
    const full=adaptive&&!query.has('high')?2073600:3200000;
    const pixels=query.has('fixed')?3200000:software?195000:low?680000:full;
    const hostLimit=window.patch?.quality==="low" ? .75 : window.patch?.quality==="medium" ? 1 : 2;
    const ratio=qualityScale*scale*Math.min(hostLimit,devicePixelRatio,Math.sqrt(pixels/Math.max(1,w*h)));
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    renderer.setSize(Math.round(w*ratio),Math.round(h*ratio),false);
    // At lower adaptive resolutions, reuse the existing resize to remove
    // the extra terrain samples and shrink the mirror. The grid is unchanged.
    const samples=low||!query.has("high")||qualityScale*scale<.94||underway?0:2;
    if(refraction.samples!==samples){
      refraction.dispose();
      refraction.samples=samples;
    }
    // Refraction looks down through the surface. Preserve native resolution
    // and extend the bottom of the terrain view by a whole number of rows.
    const extra=terrainMargin(canvas.height,renderer.capabilities.maxTextureSize,low);
    refraction.setSize(canvas.width,canvas.height+extra);
    terrainScale.value=extra?canvas.height/refraction.height:1;
    lens.resize(canvas.width,canvas.height);
    const mirrorScale=low || qualityScale*scale<.88 ? .38 : .55;
    reflection.setSize(Math.ceil(canvas.width*mirrorScale),Math.ceil(canvas.height*mirrorScale));
    if(!low)vessel.setSize(Math.ceil(canvas.width*.329),Math.ceil(canvas.height*.329));
    sinceResize=pressure=0;
    dirty=true;
  }
  resize();
  function reduceResolution(){
    qualityScale=.75;
    resize();
  }
  window.addEventListener('resize',resize);
  function detach(){
    window.removeEventListener('resize',resize);
    window.patch?.removeEventListener?.('qualitychange',resize);
  }
  window.patch?.addEventListener?.('qualitychange',resize);
  function invalidate(shadows=false){dirty=true;if(shadows)shadowZ=Infinity;}
  function draw(ctx,t) {
    const {landscape,water,forest,effects,game,params,gpuProfile}=ctx;
    camera.updateMatrixWorld();
    pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const moved=!prevPV.equals(pv);
    const now=performance.now();
    if(moved && !dirty)motionUntil=now+190;
    // Do not enlarge and reallocate targets in the middle of a dive.
    // The underwater and split views still need full interface shading.
    const fast=low && (game.active || now<motionUntil || (moved&&!dirty) || ctx.waterline);
    // In pursuit the temporal pass accumulates subpixel terrain samples.
    // Reserve MSAA for a stationary camera and devices without history.
    const pursuing=ctx.advanced&&game.active;
    if(fast!==moving||pursuing!==underway) {moving=fast;underway=pursuing;resize();}
    water.setMoving(moving&&!ctx.submerged&&!ctx.waterline);
    // A dry view can skip the scenery mirror. The launch also reads that
    // texture, so keep the usual schedule in games and through a dive.
    const reflect=params.view==='natural'&&(game.active||ctx.submerged||ctx.waterline||water.mirrorVisible);
    if(!reflect)lastMirror=-1;
    // A turn, surge or mesh switch can expose the first strip even on
    // a cached frame. Refresh both passes without cutting lens history.
    const resume=reflect&&lastMirror<0;
    if(!resume&&params.paused && !moved && !dirty && !jittered && ctx.sim.revision===lastRevision)return;
    lastRevision=ctx.sim.revision;
    frame++;
    const {warm=0,storm=0,noon=0,haze=1}=params;
    if(setSunDirection(sunDir,ctx))shadowZ=Infinity;
    sun.color.setHex(warm?0xffb372:storm?0xc1cfe2:noon?0xfff0d5:0xffefcd);
    sun.intensity=storm?.84:warm?3.84:noon?3.68:4.27;
    ambient.color.setHex(warm?0xafc8f5:storm?0xb1c4d6:0xc2d6ed);
    ambient.groundColor.setHex(warm?0x998586:storm?0x6e807f:0xb8a689);
    ambient.intensity=storm?1.48:warm?.92:1.19;
    scene.fog.color.setHex(warm?0xac99a7:storm?0x728795:noon?0xb0c8df:0xabbfda);
    scene.fog.density=(storm?.0090:warm?.00486:noon?.00336:.00388)*(.25+.75*haze);
    sky.material.uniforms.warm.value=warm;
    sky.material.uniforms.storm.value=storm;
    sky.material.uniforms.haze.value=haze;
    if(landscape.maps?.lightWind)returnWind(landscape.maps.lightWind.value,params.wind??1,sunDir.y);
    airWaterSun(sunWater.value,sunDir.y,warm,storm,haze);
    if(landscape.maps?.bedRay){
      landscape.maps.bedTurbidity.value=1/(params.clarity??1);
      refractedSun(landscape.maps.bedRay.value,sunDir);
    }
    if(Math.abs(camera.position.z-shadowZ)>40) {
      shadowZ=clamp(Math.round(camera.position.z/45)*45-10,-160,265);
      sun.target.position.set(0,2,shadowZ);
      sun.position.copy(sunDir).multiplyScalar(160).add(sun.target.position);
      renderer.shadowMap.needsUpdate=true;
      dirty=true;
    }
    // Economy refreshes its stationary terrain cache less often.
    const cloudTime=low?.14*t:t;
    sunDepth.cloud.update(cloudTime,sunDir,warm,params.view==='natural'?storm:1);
    const cut=dirty || prevView!==params.view;
    // Offset only moving views. A settled view can reuse its MSAA terrain
    // and mirror for several frames, at the exact neutral camera position.
    const jitter=!ctx.submerged&&!ctx.waterline&&ctx.advanced&&moved&&!cut&&!params.paused&&params.view==='natural';
    const projection=camera.projectionMatrix;
    const neutralX=projection.elements[8],neutralY=projection.elements[9];
    if(jitter){
      const [dx,dy]=cameraSamples[frame%cameraSamples.length];
      projection.elements[8]=neutralX+dx/canvas.width;
      projection.elements[9]=neutralY+dy/canvas.height;
      camera.projectionMatrixInverse.copy(projection).invert();
    }
    if(jittered&&!jitter)dirty=true;
    jittered=jitter;
    renderedPV.multiplyMatrices(projection,camera.matrixWorldInverse);
    // Even when the bank camera stops, trout and grass still move under
    // the surface. Refresh only when the habitat can be seen up close.
    const nearby=low && ctx.aquatic.nearLake && params.view==='natural';
    // Economy's stationary mirror normally stays cached. Update it only
    // for visible steps in the wet surface response, including final dry.
    const rain=landscape.maps.rainState.value;
    const drying=low&&params.view==='natural'&&(
      Math.max(Math.abs(rain.z-lastFilm),Math.abs(rain.w-lastDamp))>.048||
      (rain.z+rain.w===0&&lastFilm+lastDamp>0));
    const refresh = (ctx.submerged||ctx.waterline) ? 0 : low&&(ctx.sim.surging||drying&&!nearby) ? .132
      : nearby ? (software?.24:.083) : params.view==='natural' ? (low?2.6:.063) : (low?.52:.075);
    // A stationary pursuit camera can reuse the scenery, including when
    // the first RAF timestamp predates startup. Always isolate the craft
    // pass from water that samples the very vessel target being written.
    water.group.visible=effects.group.visible=game.group.visible=false;
    if(resume || dirty || moved || prevView!==params.view || t-lastRefresh>=refresh) {
      sky.material.uniforms.clock.value=cloudTime;
      // Shadow refreshes, when requested, happen inside this terrain draw.
      const terrain=gpuProfile?.begin('terrainRefraction');
      renderer.setRenderTarget(refraction);
      renderer.clear();
      drawTerrain(renderer,scene,camera,terrainScale.value);
      terrain?.end();
      // Projective coordinates continue to use the last mirror camera until
      // the next refresh. This makes an amortized update stable during a run.
      const wetLens=ctx.submerged||ctx.waterline;
      // Total internal reflection includes the fish and moving plants.
      // Reuse it briefly on Economy, never for the entire stationary dive.
      const mirrorPeriod=low&&wetLens&&!moved?(software?6:4):
        moving?(software?6:2):scale<.93||underway?2:1;
      if(reflect && (resume || dirty || prevView!==params.view ||
          ((moved||!low||ctx.sim.surging||drying||wetLens)&&frame-lastMirror>=mirrorPeriod))) {
        const clipY=reflectedCamera(camera,mirror,reflection.matrix,ctx.submerged,surfaceLevel(ctx.sim,camera.position.z),ctx.waterline);
        // The oblique plane changes z but not xy. Reconstruct hit
        // distances from the complete projection used by the depth pass.
        reflection.fromTexture.set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1)
          .multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse).invert();
        const reflectionPass=gpuProfile?.begin('mirror');
        renderer.setRenderTarget(reflection);
        renderer.clear();
        ctx.aquatic.withMirror(clipY,drawMirror);
        reflectionPass?.end();
        lastMirror=frame;
      }
      // In a dry view the terrain alone carries the rain response.
      if(lastMirror===frame||!reflect){lastFilm=rain.z;lastDamp=rain.w;}
      prevPV.copy(pv);
      prevView=params.view;
      lastRefresh=t;
      dirty=false;
    }
    landscape.group.visible=forest.group.visible=sky.visible=false;
    if(!low&&game.active&&game.lake&&(!ctx.submerged||ctx.waterline)&&params.view==='natural'){
      game.group.visible=true;
      const vesselPass=gpuProfile?.begin('vesselMirror');
      renderer.setClearColor(0,0);
      renderer.setRenderTarget(vessel);
      renderer.clear();
      renderer.render(scene,mirror);
      renderer.setClearColor(0xc4daea,1);
      vesselPass?.end();
    }
    const geometry=gpuProfile?.begin('finalGeometry');
    renderer.setRenderTarget(lens.frame);
    // The atmospheric history and dive classify surfaces by alpha. For
    // all other views no one needs the terrain tag or depth after geometry.
    const transient=!ctx.submerged&&!ctx.waterline&&(!ctx.advanced||params.view!=='natural');
    if(!transient||!blitTerrain(renderer,refraction,lens.frame,refraction.height-canvas.height)){
      renderer.clear();
      renderer.render(copy,camera);
    }
    water.group.visible=effects.group.visible=true;
    game.group.visible=game.active;
    renderer.render(scene,camera);
    if(transient)gl.invalidateFramebuffer?.(gl.FRAMEBUFFER,transientDepth);
    geometry?.end();
    const post=gpuProfile?.begin('post');
    lens.process(ctx,sun,renderedPV,t,cut);
    post?.end();
    if(jitter){
      projection.elements[8]=neutralX;projection.elements[9]=neutralY;
      camera.projectionMatrixInverse.copy(projection).invert();
    }
    landscape.group.visible=forest.group.visible=sky.visible=true;
  }
  return {renderer,detach,camera,scene,sunDepth,low,advanced:!low&&type===T.HalfFloatType,software,sunDir,sunWater,reflection,refraction,draw,invalidate,resize,reduceResolution,measure};
}
