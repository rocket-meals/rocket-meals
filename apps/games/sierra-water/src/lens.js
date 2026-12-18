import {renderTarget} from './targets.js';
import {createDive} from './dive.js';
import {createPortFocus,portFocusGLSL} from './port-focus.js';
import {glassLine} from './waterline.js';
import * as T from 'three';
import {createBeads,dropletsGLSL} from './glass.js';
import {createAerial} from './aerial.js';

// Composite after the translucent spray and before tone mapping. Extract
// the shoulder in linear light so dark foliage stays deep around sun glints.
// The quarter and eighth-resolution lobes cost less than blurring the frame.
export function createLens(renderer, low) {
  const camera=new T.Camera();
  const format=renderer.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType;
  function target(depthBuffer=false){
    return renderTarget(renderer,2,2,{type:format,depthBuffer});
  }
  // The four bloom passes carry nonnegative radiance, never coverage or
  // depth. EXT_color_buffer_float exposes filterable R11F_G11F_B10F for
  // them. Keep the scene, atmospheric scattering and history at RGBA.
  const bloom=()=>format===T.HalfFloatType?renderTarget(renderer,2,2,{
    type:T.UnsignedInt101111Type,format:T.RGBFormat,depthBuffer:false
  }):target();
  // The vertical blur can overwrite the threshold image once the
  // horizontal pass has read it. Keep the halo for the wide blur and film.
  const frame=target(true),halo=bloom(),a=bloom(),wide=bloom();
  const plane=new T.PlaneGeometry(2,2);
  function pass(fragment, uniforms) {
    const material=new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms,
      vertexShader:'varying vec2 v; void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:'varying vec2 v;\n'+fragment});
    const mesh=new T.Mesh(plane,material);mesh.frustumCulled=false;
    return mesh;
  }
  const px=new T.Vector2();
  const advanced=format===T.HalfFloatType&&!low;
  frame.depthTexture=new T.DepthTexture(2,2,T.UnsignedIntType);
  const atmosphere=advanced?createAerial(frame,px,pass,target,draw):null;
  const dive=createDive(frame,pass,target,draw,low,renderer,atmosphere?.spare);
  const resolved={value:frame.texture};
  const source=pass(`uniform vec2 px;uniform sampler2D inputTex;
    vec3 shoulder(vec2 p){
      vec3 rgb=texture2D(inputTex,p).rgb;
      float l=dot(rgb,vec3(.225,.68,.095));
      return min(vec3(3.),rgb*smoothstep(.48,1.65,l));
    }
    void main(){
      gl_FragColor=vec4(.25*(shoulder(v+px)+shoulder(v-px)+
                            shoulder(v+px*vec2(-1,1))+shoulder(v+px*vec2(1,-1))),1.);
    }`,{px:{value:px},inputTex:resolved});
  const dir=new T.Vector2(),inputTex={value:halo.texture};
  const blur=pass(`uniform vec2 delta;uniform sampler2D inputTex;
    void main(){
      vec3 rgb=texture2D(inputTex,v).rgb*.227027;
      rgb+=.316216*(texture2D(inputTex,v+delta*1.384615).rgb+texture2D(inputTex,v-delta*1.384615).rgb);
      rgb+=.07027*(texture2D(inputTex,v+delta*3.230769).rgb+texture2D(inputTex,v-delta*3.230769).rgb);
      gl_FragColor=vec4(rgb,1.);
    }`,{delta:{value:dir},inputTex});
  const beads=createBeads(renderer,low,draw);
  const port=createPortFocus(pass,bloom,draw,resolved,a);
  const amount={value:1};
  const warm={value:0};
  const waterline={value:false};
  const immersed={value:false};
  const finish=pass(`uniform sampler2D beauty, halo, veil;
    uniform vec2 px;
    uniform float amount,warm;
    uniform bool immersed;
    ${dropletsGLSL}
    ${glassLine}
    ${portFocusGLSL}
    void main(){
      vec4 scene=texture2D(beauty,v);
      vec3 film=scene.rgb;
      if(amount==0.){
        gl_FragColor=vec4(film,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        return;
      }
      #ifdef HANDHELD
        // Very short edge reconstruction for the non-temporal path.
        vec2 xy=px*.58;
        vec3 neighbours=texture2D(beauty,v+xy).rgb+texture2D(beauty,v-xy).rgb
                     +texture2D(beauty,v+vec2(-xy.x,xy.y)).rgb+texture2D(beauty,v+vec2(xy.x,-xy.y)).rgb;
        film=mix(film,neighbours*.25,.327*amount);
      #else
        // Refraction changes at every wave, so the underwater view does
        // not reuse last frame's geometry samples. Reconstruct the fine
        // edges of grass and fish but leave low-contrast detail alone.
        if(immersed){
          vec2 xy=px*.642;
          vec3 mean=.25*(texture2D(beauty,v+xy).rgb+texture2D(beauty,v-xy).rgb+
            texture2D(beauty,v+vec2(-xy.x,xy.y)).rgb+texture2D(beauty,v+vec2(xy.x,-xy.y)).rgb);
          float diff=abs(mean.g-film.g)/(.023+mean.g+film.g);
          film=mix(film,mean,.62*smoothstep(.045,.24,diff));
        }
      #endif
      vec3 glow=.118*texture2D(halo,v).rgb+.079*texture2D(veil,v).rgb;
      film=portFocus(meniscus(film))+amount*glow;
      // Only the air side of a split view can hold discrete drops.
      if(!waterline||scene.a<.5)film=refractBeads(film);
      float l=dot(film,vec3(.2126,.7152,.0722));
      float shade=1.-smoothstep(.032,.71,l);
      film=mix(film,vec3(l),amount*(.103+.061*shade));
      vec3 balance=mix(vec3(1.032,.994,.975),vec3(.833,.965,1.015),shade);
      // Low sun warms exposed facets. Shadows retain the balance of
      // diffuse skylight, including in the water and on the granite.
      film*=mix(vec3(1.),balance*mix(vec3(1.),vec3(1.13,.992,.872),warm*(1.-shade)),amount);
      vec2 q=v-.5;
      film*=1.-amount*.478*dot(q,q);
      gl_FragColor=vec4(film,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // Anchor blacks slightly above zero, keep bright spray luminous.
      vec3 printColor=gl_FragColor.rgb;
      vec3 toe=vec3(.019,.025,.026)*(1.-smoothstep(.014,.18,printColor.g));
      gl_FragColor.rgb+=amount*(toe-.019*printColor);
    }`,{...port.u,...beads.uniforms,amount,warm,waterline,immersed,px:{value:px},beauty:resolved,halo:{value:halo.texture},veil:{value:wide.texture}});
  if(!advanced)finish.material.defines.HANDHELD=1;
  function resize(w,h) {
    atmosphere?.resize(w,h);
    beads.resize(w,h);
    frame.setSize(w,h); px.set(1/w,1/h);
    const k=low?5:4;
    for(const t of [halo,a])t.setSize(Math.ceil(w/k),Math.ceil(h/k));
    wide.setSize(Math.ceil(w/12),Math.ceil(h/12));
  }
  function draw(mesh,t) { renderer.setRenderTarget(t);renderer.render(mesh,camera); }
  function process(ctx,sun,pv,t,cut) {
    const natural=ctx.params.view==='natural';
    amount.value=natural?1:0;
    warm.value=ctx.params.warm??0;
    waterline.value=!!ctx.waterline;
    immersed.value=!!ctx.submerged&&!ctx.waterline;
    const air=natural&&(!ctx.submerged||ctx.waterline);
    if(!air)atmosphere?.clear();
    const light=air&&atmosphere?atmosphere.process(ctx,sun,pv,t,cut||ctx.waterline):frame.texture;
    resolved.value=ctx.submerged||ctx.waterline?dive.process(ctx,pv,t,light):light;
    if(natural){
      draw(source,halo);
      inputTex.value=halo.texture;dir.set(1.36/halo.width,0);draw(blur,a);
      inputTex.value=a.texture;dir.set(0,1.36/halo.height);draw(blur,halo);
      inputTex.value=halo.texture;dir.set(2.68/halo.width,2.4/halo.height);draw(blur,wide);
    }
    beads.update(ctx,t);
    port.update(ctx);
    draw(finish,null);
  }
  return {frame,resize,process};
}
