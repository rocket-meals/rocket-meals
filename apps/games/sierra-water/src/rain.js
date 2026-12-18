import {lakeSwellGLSL} from './lake-swell.js';
import {renderTarget} from './targets.js';
import {flowGLSL} from './flow-map.js';
import {gravityGLSL} from './breeze.js';
import {shoalGLSL} from './shoal.js';
import * as T from 'three';
import {ZMIN,ZMAX,center,level,width,rand} from './world.js';

// A cell supplies streaks, splash tips and capillary-gravity packets.
// The moving detail window resolves each packet over several texels.
const cell=5.12;
export function rainBand(low){
  const side=low?256:512,span=low?4.48:5.12;
  const k=low?104:149;
  const capillary=.0000728*k*k; // surface tension / water density, 20 C
  const omega=Math.sqrt(k*(9.81+capillary));
  const group=(9.81+3*capillary)/(2*omega);
  return {side,span,k,omega,group};
}

const phaseGLSL=`
  uniform float tick,strength;
  uniform vec4 rainArea;
  const float cell=${cell};
  vec2 source(vec4 event,vec2 patchID,float layer,out float age,out float size,out float lead,out float fade){
    float interval=1.84+1.3*event.w;
    float phase=event.z+tick/interval+fract(dot(patchID,vec2(.288,.691)));
    age=fract(phase)*interval;
    size=fract(102.32*event.z+28.17*event.w);
    // Target the arriving drop. Its tip and rings stay on the previous
    // impact. Higher views select a layer near the eye in the same column.
    float start=max(1.-.125/interval,.41+max(0.,rainArea.w)/(interval*(5.51+2.57*size)));
    float window=fract(phase)+start;
    float n=layer*floor(window);
    fade=smoothstep(0.,.104,interval*min(fract(window),1.-fract(window)));
    lead=interval*n-age;
    vec2 shift=patchID.x*vec2(.637,.167)+patchID.y*vec2(.299,.532);
    shift+=(floor(phase)+n)*vec2(.618,.414);
    return (patchID+fract(event.xy+shift))*cell;
  }
  vec2 advection(vec2 v){
    return v*inversesqrt(max(1.,.25*dot(v,v)));
  }
`;

// Cull whole columns before the expensive height and shoaling lookups.
// Layer height spans at most 25.4 m. A 16.1 m visibility radius
// needs at most nine columns along each horizontal axis.
function rainColumns(ctx,count,limit){
  const attr=new T.InstancedBufferAttribute(new Float32Array(2*81),2,false,count);
  attr.setUsage(T.DynamicDrawUsage);
  const projection=new T.Matrix4(),bounds=new T.Box3(),frustum=new T.Frustum();
  function update(height){
    const {camera}=ctx,{position}=camera;
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection);
    // 8.08 m/s * 3.14 s bounds the height of each vertical layer.
    // The gust bends at most .46 m. Additional padding covers the
    // splash, swept card, subpixel jitter and free surface motion.
    const a=Math.max(0,height-15),b=Math.max(25.4,height+10.5);
    const left=.17*a-.9,right=.17*b+.9,near=.056*a-.47,far=.056*b+.47;
    const minX=Math.floor((position.x-limit+left)/cell);
    const maxX=Math.floor((position.x+limit+right)/cell);
    const minZ=Math.floor((position.z-limit+near)/cell);
    const maxZ=Math.floor((position.z+limit+far)/cell);
    let n=0,changed=false;
    for(let j=minZ;j<=maxZ;j++){
      const lo=level((j+1)*cell)+a-4,hi=level(j*cell)+b+4;
      for(let i=minX;i<=maxX;i++){
        bounds.min.set(i*cell-right,lo,j*cell-far);
        bounds.max.set((i+1)*cell-left,hi,(j+1)*cell-near);
        if(!frustum.intersectsBox(bounds)||bounds.distanceToPoint(position)>limit+.35)continue;
        if(attr.getX(n)!==i||attr.getY(n)!==j){attr.setXY(n,i,j);changed=true;}
        n++;
      }
    }
    if(changed)attr.needsUpdate=true;
    return n*count;
  }
  return {attr,update};
}

function quads(key,attribute,count,settings){
  const geometry=new T.InstancedBufferGeometry();
  const quad=new T.PlaneGeometry(2,2);
  geometry.index=quad.index;
  geometry.setAttribute('position',quad.attributes.position);
  geometry.setAttribute(key,attribute);
  geometry.instanceCount=count;
  const mesh=new T.Mesh(geometry,new T.ShaderMaterial(settings));
  mesh.frustumCulled=false;
  return mesh;
}

export function createRain(ctx,fields){
  const {low,renderer}=ctx;
  const area=fields.rainArea={value:new T.Vector4()};
  if(!renderer.setRenderTarget)return {map:{value:null},update(){}};
  const {side,span,k,omega,group}=rainBand(low);
  const normals=renderTarget(renderer,side,side,{
    depthBuffer:false,minFilter:T.LinearMipmapLinearFilter,generateMipmaps:true});
  const events=Float32Array.from({length:4*(low?320:658)},rand(87321));
  // The bank profile locates impacts between the tiled layers of the
  // atmosphere. Displacements include the coarse wave and gravity band.
  const n=2048,section=new Uint16Array(n*4);
  for(let i=0;i<n;i++){
    const z=ZMIN+(ZMAX-ZMIN)*(i+.5)/n;
    const values=[center(z),width(z),level(z),0];
    for(let j=0;j<4;j++)section[4*i+j]=T.DataUtils.toHalfFloat(values[j]);
  }
  const channel=new T.DataTexture(section,1,n,T.RGBAFormat,T.HalfFloatType);
  channel.magFilter=channel.minFilter=T.LinearFilter;
  channel.needsUpdate=true;
  const uniforms={
    cadence:{value:1/60},rainArea:area,tick:{value:0},strength:{value:0},strip:{value:channel},channel:fields.channel,flowTime:fields.flowTime,
    lakePhase:fields.lakePhase,lakeWeight:fields.lakeWeight,
    wave:fields.windHeight,wind:fields.windForce,pxWidth:{value:1},
    atlas:fields.atlas,headSea:fields.headSea,shoalMap:fields.shoalMap,
    riverStage:fields.riverStage,rising:fields.rising
  };
  // Three cells across cover the detail window and the upstream paths
  // of all live packets. 2.56 + 2 m/s * 1.02 s + .36 m < cell.
  const count=events.length/4;
  const imprint=quads('event',new T.InstancedBufferAttribute(events,4,false,9),9*count,{
    uniforms,transparent:true,depthWrite:false,depthTest:false,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,blendEquation:T.AddEquation,
    vertexShader:phaseGLSL+`
      attribute vec4 event;
      uniform highp sampler2DArray channel;
      uniform sampler2D strip;
      uniform float flowTime,cadence;
      varying vec2 offset;
      varying vec3 rate;
      varying vec4 crest;
      void main(){
        float t,s,lead,fade;
        int i=gl_InstanceID%9;
        vec2 tile=floor(rainArea.xy/cell)+vec2(i%3,i/3)-1.;
        vec2 xz=source(event,tile,0.,t,s,lead,fade);
        vec2 rel=xz-rainArea.xy;
        float radius=.112+.24*t;
        float limit=.5/rainArea.z+radius;
        gl_Position=vec4(2.,2.,2.,1.);
        if(t>1.02||max(abs(rel.x),abs(rel.y))>limit+2.*t)return;
        float sy=(xz.y-(${ZMIN.toFixed(1)}))/${(ZMAX-ZMIN).toFixed(1)};
        vec2 section=texture2D(strip,vec2(.5,sy)).xy;
        float across=(xz.x-section.x)/section.y;
        if(abs(across)>1.)return;
        vec4 v=texture(channel,vec3(.5+.5*across,sy,0.));
        vec2 drift=advection(mix(v.xy,v.zw,flowTime));
        rel+=t*drift;
        rate=vec3(drift*${k.toFixed(1)},${omega.toFixed(5)})*(cadence/3.141593);
        offset=position.xy*radius;
        gl_Position=vec4(2.*(rel+offset)*rainArea.z,0.,1.);
        // Distinguish the phase speed from the slower group velocity.
        float energy=(.23+1.03*s*s)*exp(-${low?'.86':'1.05'}*t)*(1.-smoothstep(.72,1.02,t));
        crest=vec4(.011+${group.toFixed(6)}*t,1./(.036+.033*t),
                   2.35619-${omega.toFixed(5)}*t,energy);
      }`,
    fragmentShader:`
      varying vec2 offset;
      varying vec3 rate;
      varying vec4 crest;
      void main(){
        float r=length(offset);
        float x=(r-crest.x)*crest.y;
        float phase=${k.toFixed(1)}*r+crest.z;
        float packet=cos(phase)*exp(-x*x)*inversesqrt(1.+11.*r);
        vec2 dir=offset/max(.009,r);
        // A current can carry even a long-lived ring through several
        // cycles per pixel. Retire just the undersampled directions.
        float frequency=abs(rate.z+dot(rate.xy,dir));
        float pass=1.-smoothstep(.67,1.17,frequency);
        vec2 slope=dir*(crest.w*packet*pass);
        gl_FragColor=max(vec4(slope,-slope),0.);
      }`
  });
  // Use the same event records in both passes. Every visible cell
  // replays the small seed texture once, offset in space and time.
  const seeds=new T.DataTexture(events,count,1,T.RGBAFormat,T.FloatType);
  seeds.needsUpdate=true;
  uniforms.seeds={value:seeds};
  const limit=low?8.6:16.1;
  const columns=rainColumns(ctx,count,limit);
  const rain=quads('patchID',columns.attr,0,{
    uniforms,transparent:true,depthWrite:false,
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,blendEquationAlpha:T.AddEquation,
    defines:{SPECTRAL:!!fields.windHeight.value,SHOAL:!!fields.shoalMap.value},
    vertexShader:phaseGLSL+`
      ${flowGLSL}
      attribute vec2 patchID;
      uniform sampler2D seeds,strip,wave,riverStage,atlas;
      uniform bool rising;
      uniform float wind,pxWidth,headSea;
      ${gravityGLSL}
      #ifdef SHOAL
        ${shoalGLSL}
        ${lakeSwellGLSL}
      #endif
      varying vec3 vRain;
      varying vec2 edge;
      void main(){
        float t,s,remaining,stream;
        vec4 event=texelFetch(seeds,ivec2(gl_InstanceID%${count},0),0);
        vec2 xz=source(event,patchID,1.,t,s,remaining,stream);
        bool hit=remaining<=0.;
        float speed=5.51+2.57*s;
        float drop=max(0.,speed*remaining);
        float gust=.057*sin(.43*tick+.12*xz.y),ease=1./(1.+drop*.125);
        vec2 air=xz-drop*vec2(.17+gust*ease,.056);
        vec2 delta=air-cameraPosition.xz;
        gl_Position=vec4(2.,2.,2.,1.);
        if(!hit&&dot(delta,delta)>${(limit*limit).toFixed(2)})return;
        float sy=(xz.y-(${ZMIN.toFixed(1)}))/${(ZMAX-ZMIN).toFixed(1)};
        vec3 section=texture2D(strip,vec2(.5,sy)).xyz;
        float coord=(xz.x-section.x)/section.y;
        vec4 current=flowAt(vec2(.5+.5*coord,sy));
        float bank=section.y-abs(xz.x-section.x);
        float river=1.-smoothstep(.87,1.02,abs(coord));
        float fade=mix(river,.63+.37*smoothstep(0.,1.38,bank),smoothstep(160.,184.,xz.y));
        float water=section.z+current.z*fade;
        if(rising)water+=texture2D(riverStage,vec2(.5,sy)).r;
        // Match the wave under the impact. Only the last two metres of
        // a falling streak and its rebound need fine surface samples.
        if(hit&&(abs(coord)>=1.||current.w>=.64))return;
        if(remaining<.26&&abs(coord)<1.){
          float swell=texture2D(atlas,xz*vec2(.023,.042)-tick*vec2(.016,.034)).b;
          float ripple=texture2D(atlas,xz*vec2(.053,.067)+tick*vec2(.013,-.087)).b;
          #ifdef SPECTRAL
            vec2 point=xz;
            float crossing=0.,gain=1.;
            #ifdef SHOAL
              vec4 local=localShoal(xz);
              point+=windBearing*local.x;
              gain=local.w;
              crossing=lakeHeight(xz);
            #endif
            float waveHeight=(.88*texture2D(wave,point/26.4).r+crossing)*gain;
          #else
            vec3 waveS,waveC;
            gravityWaves(xz,tick,headSea,waveS,waveC);
            float waveHeight=dot(waveS,vec3(.014,.011,.009))*(.68+.57*swell);
          #endif
          float amount=1.-smoothstep(.09,.26,remaining);
          water+=fade*amount*((.038+.21*current.w)*(swell+ripple-1.)
                            +waveHeight*wind*(1.-.72*current.w));
        }
        vec3 p=vec3(air.x,water+drop,air.y);
        vec3 trajectory=speed*vec3(.17+gust*ease*ease,-1.,.056);
        float alpha=(.031+.121*s*s)*strength*stream;
        if(hit){
          // A brief, asymmetric tip decelerates and falls into the film.
          float vy=(.38+s*.42)-9.81*t;
          trajectory=vec3(.113,vy,.058);
          p.y+=t*(vy+4.905*t);
          p.xz+=t*(advection(current.xy)+trajectory.xz);
          alpha*=3.35*(1.-smoothstep(.018,.125,t));
        }
        float distance=length(p-cameraPosition);
        alpha*=smoothstep(.6,2.2,distance)*(1.-smoothstep(6.76,${limit},distance));
        vec4 q=viewMatrix*vec4(p,1.);
        if(q.z>-.42||alpha<.001)return;
        vec3 axis=mat3(viewMatrix)*trajectory;
        vec2 normal=normalize(vec2(axis.y,-axis.x)+.00001);
        vec2 size=vec2(max(-pxWidth*q.z,.0026),hit?.012:.007+.006*s);
        q.xy+=normal*size.x*position.x;
        q.xyz+=size.y*axis*position.y;
        gl_Position=projectionMatrix*q;
        edge=position.xy;
        vRain=vec3(alpha,s,hit?1.:0.);
      }`,
    fragmentShader:`
      varying vec3 vRain;
      varying vec2 edge;
      void main(){
        float a=vRain.x*(1.-abs(edge.x))*(1.-smoothstep(.18,1.,abs(edge.y)));
        gl_FragColor=vec4(vec3(.676,.813,.891)*(.72+.68*vRain.y+vRain.z*.46),a);
      }`
  });
  rain.name='Mountain rain';
  rain.visible=false;
  rain.renderOrder=22;
  const camera=new T.Camera(),direction=new T.Vector3();
  const clear=new T.Color();
  function update(dt,t){
    const storm=ctx.params.storm??0,live=rain.visible;
    rain.visible=storm>0&&ctx.params.view==='natural';
    if(!rain.visible)return;
    // Smooth frame-pacing noise. A paused redraw retains the last filter.
    const cadence=uniforms.cadence;
    if(dt>0){
      const step=Math.min(dt,.05);
      cadence.value=live?cadence.value+(step-cadence.value)*10*step:step;
    }
    // Snap to the world texel grid. Rotation reveals existing packets
    // instead of resampling an image attached to the camera.
    const {x,y,z}=ctx.camera.position;
    ctx.camera.getWorldDirection(direction);
    const pitch=span/side;
    area.value.set(Math.round((x+.36*span*direction.x)/pitch)*pitch,
                   Math.round((z+.36*span*direction.z)/pitch)*pitch,
                   1/span,y-level(z));
    rain.geometry.instanceCount=columns.update(area.value.w);
    uniforms.strength.value=storm;
    uniforms.tick.value=t;
    uniforms.pxWidth.value=.00118*810/Math.max(240,renderer.domElement.height);
    const old=renderer.getRenderTarget();
    renderer.getClearColor(clear);
    const alpha=renderer.getClearAlpha();
    renderer.setRenderTarget(normals);renderer.setClearColor(0,0);
    renderer.clear();renderer.render(imprint,camera);
    renderer.setRenderTarget(old);renderer.setClearColor(clear,alpha);
  }
  return {rain,map:{value:normals.texture},update};
}
