import {poolBed,poolGround,poolRock} from './pool-bed.js';
import {rockFilm,rockFilmGLSL} from './rock-film.js';
import {rainWetness,bankMoisture,bankVertex,drawdownGLSL} from './drawdown.js';
import {fitBankMargin} from './bank-profile.js';
import {bankShape} from './bank-shape.js';
import {bankDebris} from './bank-debris.js';
import {reflectedLightGLSL} from './return-light.js';
import {softenSun} from './sun.js';
import {bedReturnGLSL} from './lake-optics.js';
import {installSpanCulling,orderTerrainGrid} from './cull.js';
import {measureSill,prepareBedTile} from './bed-grid.js';
import * as THREE from 'three';
import { ZMIN, ZMAX, LIP, FALL, TOE, DROP, center, width, ground, level, rocks, rand, smooth, noise, clamp, islets } from './world.js';

const { sin, cos, abs, max, min, pow, PI } = Math;
const TAU = PI * 2;

// Packed periodic fields for weathering, soil sorting, rock fissures and
// exposed wood fibres. Build once, then let the GPU filter the small scales.
function weatherMap() {
  const n=256, pixels=new Uint8Array(n*n*4);
  const pick=rand(6472), lattice=Float32Array.from({length:n*n},()=>pick()*2-1);
  function tile(x,y,m,seed=0) {
    const i=Math.floor(x), j=Math.floor(y);
    const a=(i&(m-1))+seed,b=((i+1)&(m-1))+seed;
    const c=(j&(m-1))*n,d=((j+1)&(m-1))*n;
    x-=i;y-=j;
    x*=x*(3-2*x);y*=y*(3-2*y);
    return (lattice[a+c]*(1-x)+lattice[b+c]*x)*(1-y)+(lattice[a+d]*(1-x)+lattice[b+d]*x)*y;
  }
  for(let i=0;i<n*n;i++){
    const x=i%n/n,y=(i/n|0)/n;
    const a=tile(x*4,y*4,4), b=tile(x*8,y*8,8,11);
    const c=tile(x*16,y*16,16,26), d=tile(x*32,y*32,32,57), e=tile(x*64,y*64,64,122);
    const f=tile(x*128,y*128,128);
    const patch=.58*a+.38*b+.22*c+.14*d+.087*e+.05*f;
    const vein=tile(x*8+c*.24,y*8+d*.23,8,38)+.14*d+.061*e;
    pixels[i*4]=clamp(128+133*patch,0,255);
    pixels[i*4+1]=clamp(128+105*(c+.52*d+.31*e+.24*f),0,255);
    pixels[i*4+2]=255*(1-smooth(.014,.117,abs(vein)))*smooth(-.47,.17,b+.32*c);
    pixels[i*4+3]=clamp(128+128*(.61*d+.48*e+.34*f),0,255);
  }
  const texture=new THREE.DataTexture(pixels,n,n);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.minFilter=THREE.LinearMipmapLinearFilter;
  texture.magFilter=THREE.LinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

// Photographic detail maps under broad procedural colour and mineral zoning.
// Normal maps are composed in world space, so a boulder has no polar UV seams.
function loadMaps(low,manager) {
  const loader = new THREE.TextureLoader(manager);
  const contactKey=low?'contact-small.webp':'contact.webp';
  const contact=loader.load(globalThis.sierraMaps?.[contactKey]??'./terrain/'+contactKey);
  contact.flipY=false;
  const maps = {weather:{value:weatherMap()},rockContact:{value:contact}};
  const names = { granite:'rock_boulder_dry', joint:'marble_cliff_05',
    moraine:'aerial_grass_rock', stone:'dry_river_pebbles', fine:'gravelly_sand' };
  for (const [id, name] of Object.entries(names)) {
    for (const type of ['diff', 'nor_gl']) {
      if (low && type==='nor_gl' && (id==='fine'||id==='granite')) continue;
      const key = `${name}_${type}${low?"-small":""}.webp`;
      const tex = loader.load(globalThis.sierraMaps?.[key] ?? `./terrain/${key}`);
      if (type === 'diff') tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = low?1:2;
      maps[id + (type === 'diff' ? '' : 'N')] = {value:tex};
    }
  }
  return maps;
}

const common = /*glsl*/`
  varying vec3 vLandPos;
  varying vec3 vSurface;
  varying vec4 vSite;
  varying vec2 vMarks; // bank stage and drying, or alpine air column and range
  #ifdef RIVERBED
    varying vec4 vGrain;
    varying vec2 vBankCut;
  #endif
`;

const mapping = /*glsl*/`
  #ifdef RIVERBED
    uniform sampler2D rockContact,poolContacts,inletContacts;
  #endif
  uniform sampler2D granite, graniteN, joint, jointN, moraine, weather;
  uniform vec4 rainState; // active rain, seconds, surface film, retained moisture
  #ifdef RIVERBED
    uniform sampler2D moraineN, stone, stoneN, fine, fineN;
    uniform int geology;
    uniform bool erodingBank;
  #endif

  vec3 tri(in sampler2D tex, vec3 p, vec3 w, float bias) {
    return texture2D(tex,p.zy,bias).rgb*w.x
         + texture2D(tex,p.xy,bias).rgb*w.z
         + texture2D(tex,p.xz,bias).rgb*w.y;
  }

  vec3 tri(in sampler2D tex, vec3 p, vec3 w) {
    return tri(tex,p,w,0.);
  }

  // A projected tangent perturbation from each of the three texture planes.
  vec3 relief(in sampler2D tex, vec3 p, vec3 w, float bias) {
    vec2 sx=texture2D(tex,p.zy,bias).rg-0.5;
    vec2 sy=texture2D(tex,p.xz,bias).rg-0.5;
    vec2 sz=texture2D(tex,p.xy,bias).rg-0.5;
    return vec3(0.,sx.yx)*w.x+vec3(sy.x,0.,sy.y)*w.y+vec3(sz,0.)*w.z;
  }

  vec3 relief(in sampler2D tex, vec3 p, vec3 w) {
    return relief(tex,p,w,0.);
  }

  float gray(vec3 c){return dot(c,vec3(.27,.54,.19));}

  ${drawdownGLSL}

  // Tone the warm limestone grain towards cool grey granite.
  vec3 granitoid(vec3 c) {
    return mix(c,vec3(gray(c)),0.7)*vec3(.77,.81,.83);
  }
`;

const groundShader = /*glsl*/`
  float shore = vSite.y;
  float lake = smoothstep(157.,169.,vLandPos.z);
  // Break the narrow waterline into fans of stranded gravel and duff.
  // Keep the finer-scale boundary tied to the pebbles as stage changes.
  float fringe = lake*(1.-smoothstep(199.,218.,vLandPos.z))*(1.-smoothstep(2.,6.,shore));
  vec2 survey = vLandPos.xz;
  // A projection in xz alone stretches the gravel on the steep inlet.
  // Use the initial bed height so migrating grains do not scroll the map.
  if(geology==0 && fringe>0. && vSite.x>vGrain.w){
    float rise=min(vSite.x-vGrain.w,.81);
    vec2 outward=vec2(clamp(.08*survey.x,-.34,.34),-.42);
    survey+=fringe*rise*outward;
  }
  float bankBand=erodingBank?smoothstep(.006,.42,vBankCut.y):0.;
  vec4 patches = texture2D(weather, survey*.029+vec2(.128,.921));
  vec4 scallops = texture2D(weather, survey*.115+.067*patches.rg);
  vec2 warp = (patches.rg-.5)*.102+(scallops.ra-.5)*.012;
  vec2 st = mat2(.74,-.67,.67,.74)*survey*.38+warp;
  vec2 smallUV = survey*.964+warp*.55;
  vec3 largeStones = texture2D(stone, st).rgb;
  vec3 smallStones = texture2D(stone,smallUV).rgb;
  float broad = smoothstep(.465,.582,.56*patches.r+.31*scallops.r+.14*patches.g+
    .34*(gray(largeStones)-gray(smallStones)));
  vec3 pebbles = mix(smallStones,largeStones,broad);
  vec3 alluvium = texture2D(fine, survey*.53+warp).rgb;
  vec2 soilUV = survey*.103+warp*.46;
  vec3 soil = texture2D(moraine,soilUV).rgb;
  vec3 p = vLandPos * .088;
  vec2 cliffUV = vec2(p.x+p.z*.53,p.y)+soil.xy*.18+warp*.51;
  vec3 face = texture2D(joint,cliffUV).rgb;

  vec2 largeBump = mat2(.74,.67,-.67,.74)*(texture2D(stoneN,st).rg-.5);
  vec2 pebbleBump = mix(texture2D(stoneN,smallUV).rg-.5,largeBump,broad);
  #ifdef LIGHT_TERRAIN
    vec2 sandBump = vec2(0.);
  #else
    vec2 sandBump = texture2D(fineN,survey*.47).rg-.5;
  #endif
  vec2 soilBump = texture2D(moraineN,soilUV).rg-.5;
  vec2 faceBump = texture2D(jointN,cliffUV).rg-.5;

  float pebbleTone = gray(pebbles);
  float edge = shore+vSite.w*.62+gray(soil)*1.3+1.33*(scallops.r-.54);
  float dry = smoothstep(.02,1.37+1.43*fringe,
    edge+fringe*(.94*(scallops.g-.48)+1.58*(pebbleTone-.12)));
  float ledge = 1.-smoothstep(.44,.8,up.y);
  float cape = smoothstep(247.,267.,vLandPos.z);
  ledge = max(ledge,cape*(1.-smoothstep(.73,.93,up.y+.22*(patches.g-.5))));
  // Above the riparian belt, streaks of exposed granite emerge through
  // thinner soil. Use the same rock and weather samples as the river banks.
  float upland = smoothstep(19.,42.,shore)*smoothstep(6.,21.,vSite.x);
  float outcrop = smoothstep(.34,.71,.48*patches.r+.39*scallops.g+.18*vSite.w);
  ledge = max(ledge,upland*(.12+.81*outcrop));
  // Sorted gravel lenses on the shallows. Some grains remain visible through
  // the finer top layer, especially on bars within a metre of the surface.
  float shoal = smoothstep(-1.1,-.08,vSite.x);
  float sorting = .71*patches.r + .46*scallops.r + .27*scallops.g - .72;
  float gravel = smoothstep(.005,.38,vGrain.g+.093*vSite.w+.64*(pebbleTone-.13)+.09*shoal+sorting);
  float fan = lake*(1.-smoothstep(.12,1.7,shore));
  gravel *= 1.-.78*fan*smoothstep(.46,.76,.82*patches.a+.32*scallops.a);
  // Let the sorted bar break through the finer cover. Bright, upward
  // facing crowns appear first, and steep flanks stay buried longer.
  // Keep survey palettes and the dry bank on the original materials.
  float armor=0.,pockets=0.;
  if(geology==0 && fan>0. && vGrain.g>.1 && vSite.x<-.046){
    float peaks=smoothstep(.042,.325,pebbleTone);
    float ridges=dot(pebbleBump,pebbleBump);
    armor=fan*(1.-smoothstep(-.33,-.046,vSite.x))*smoothstep(.1,.5,vGrain.g);
    float crown=vGrain.g+.18*sorting+.026*vSite.w+.445*peaks-.52*ridges;
    pockets=armor*(1.-peaks)*smoothstep(.005,.089,ridges);
    gravel=mix(gravel,1.,armor*smoothstep(.53,1.09,crown));
  }
  float silt = smoothstep(.21,.85,vGrain.b+.07*vSite.w);
  float moss = smoothstep(.4,.82,soil.g/(soil.r+.085));
  vec3 mud = mix(alluvium,vec3(gray(alluvium)),.31)
           * mix(vec3(1.76,1.76,1.58),vec3(.83,.91,.67),silt);
  mud*=1.-.32*pockets;
  vec3 cobble = mix(pebbles,vec3(pebbleTone),.18);
  cobble *= mix(vec3(.86,1.04,.77),vec3(1.88,1.59,1.24),smoothstep(.19,.85,patches.g+.18*scallops.a));
  cobble *= mix(.19,1.42,smoothstep(.032,.195,pebbleTone));
  cobble*=1.-.092*armor;
  vec3 bank = soil*mix(vec3(.58,.52,.42),vec3(.34,.64,.40),moss);
  // Ochre plants in the aerial map sit among warmer patches of soil.
  // Let grains from the adjacent gravel bar show through at its edge.
  if(geology==0 && dry>0. && shore>-.35 && shore<12. && vSite.x<4.3){
    float belt=smoothstep(-.35,.29,shore)*(1.-smoothstep(5.,12.,shore))
      *(1.-smoothstep(1.15,4.3,vSite.x));
    float cover=smoothstep(.003,.063,.39*soil.g-soil.b+.035*(patches.g+scallops.r-1.));
    float chips=(1.-.91*cover)*smoothstep(.18,.49,pebbleTone+.18*(scallops.a-.5));
    vec3 humic=mix(soil,vec3(gray(soil)),.39);
    humic*=mix(vec3(.58,.49,.36),vec3(.31,.62,.38),cover);
    humic*=.57+1.95*gray(alluvium)+.215*scallops.a;
    bank=mix(bank,mix(humic,cobble*.59,.59*chips),belt);
    soilBump+=belt*(.38*sandBump+.54*pebbleBump*chips);
  }
  vec3 humus = mix(vec3(.54,.65,.46),vec3(.48,1.05,.71),smoothstep(.35,.63,patches.r));
  bank = mix(bank,bank*humus,max(cape,fringe*.55));
  bank = mix(bank,cobble*.54,fringe*(.065+.27*scallops.b));
  bank *= mix(vec3(1.),vec3(.68,.83,.73),upland);
  vec3 color = mix(mix(mud,cobble,gravel),bank,dry);
  // Pale quartz sand on the exposed tops of the lake bars. Dark silt
  // stays in the hollows. Use the mobile sand fraction as it evolves.
  float quartz=fan*smoothstep(-2.35,-.92,vSite.x)*(1.-dry)
              *smoothstep(.04,.76,vGrain.r+.13*sorting);
  vec3 sand=mix(vec3(.62,.582,.453),vec3(.94,.93,.865),patches.r)
           *(.42+2.44*gray(alluvium))*(.85+.32*scallops.b);
  color=mix(color,sand,quartz*(.84-.68*gravel));
  // The lake current separates light glacial flour and sand lenses
  // from darker pebbles. Preserve the measured grain-scale relief.
  #ifndef LIGHT_TERRAIN
    float widthRipple=fwidth(dot(survey,vec2(.462,.887)))*5.64;
  #endif
  if(geology==0&&vLandPos.z>201.&&vSite.x<0.){
    float sorted=smoothstep(.30,.605,vGrain.r+.032*sorting);
    float ridge=smoothstep(201.,218.,vLandPos.z)*(1.-smoothstep(249.,259.,vLandPos.z));
    float fresh=ridge*sorted*smoothstep(-2.65,-1.51,vSite.x+.27*vSite.w);
    float seam=.45*(scallops.r-.51)+.29*(patches.g-.53)+.28*(scallops.a-.51)+.08*vSite.w;
    float lens=smoothstep(-.035,.144,.424-vGrain.b-.56*vGrain.g+seam);
    float grains=clamp(.782+.82*gray(alluvium)+.19*(scallops.b-.18),.64,1.22);
    float pale=smoothstep(.26,.74,.68*patches.r+.42*scallops.g+.22*vSite.w);
    vec3 sandColor=mix(vec3(.553,.502,.383),vec3(.696,.65,.569),pale)*grains;
    float mask=fresh*lens*(1.-.91*pockets);
    color=mix(color,sandColor,mask);
    #ifndef LIGHT_TERRAIN
      // Old wave ripples preserved among sand lenses. Modulate the
      // screen footprint to keep the fine ridges out of distant views.
      float spacing=5.64;
      vec2 along=vec2(.462,.887);
      vec2 across=vec2(along.y,-along.x);
      float crest=dot(survey,along)*spacing;
      float travel=dot(survey,across)*1.27+2.53*scallops.a;
      float theta=6.2831853*(crest+1.42*scallops.r+.72*patches.g+.115*sin(travel));
      float amplitude=mask*(1.-smoothstep(.16,.43,widthRipple))*(.46+.81*scallops.a);
      float height=sin(theta);
      sandBump+=along*(amplitude*.225*height);
      color*=1.-amplitude*(.061*height+.047*height*height);
    #endif
  }
  // Fine, damp grains gather at the foot of the inlet.
  if(geology==0 && fringe>0. && vSite.x>0. && vSite.x<1.54){
    float faceMix=fringe*smoothstep(0.,.12,vSite.x)*(1.-smoothstep(.76,1.54,vSite.x));
    float toe=1.-smoothstep(.06,.58,vSite.x);
    float chips=smoothstep(.075,.23,gray(smallStones));
    vec3 gravelFace=mix(mix(bank,cobble*.54,.42),smallStones*.61,.11+.41*chips);
    color=mix(color,gravelFace*(.88+.26*scallops.r-.41*toe),faceMix*max(ledge,.91*toe));
    ledge*=1.-.92*faceMix;
  }
  color = mix(color,granitoid(face)*mix(.62,1.04,moss),ledge);
  if(bankBand>0.&&geology==0){
    // Humus gives way to a damp face below the roots. The two textures
    // stay anchored to the original surface as fragments tumble away.
    float thin=bankBand*smoothstep(.0,.22,shore)*(1.-smoothstep(.41,.84,shore));
    float fresh=thin*smoothstep(.005,.061,vBankCut.x+.016*(scallops.g-.5));
    float uvRise=vSite.x-vGrain.w;
    // Preserve station and cross-bank scale as the shelf flattens.
    // Fade the colour, never the UV displacement. Fading coordinates
    // can reverse the gradient and fold the top row of pebbles over.
    vec2 deposit=vec2(vLandPos.z*.94+vLandPos.x*.14,
      shore*.82+uvRise*.69+.15*vLandPos.z)+warp*.095;
    vec3 laminae=texture2D(fine,deposit).rgb;
    vec3 gravelBand=texture2D(stone,deposit*.53).rgb;
    float bedLine=uvRise+.046*(scallops.g-.5)+.06*(patches.r-.5);
    float bedMask=1.-smoothstep(.014,.054,abs(bedLine-.124)+.018*(scallops.b-.51));
    float chips=smoothstep(.15,.28,gray(gravelBand)+.077*bedMask+.054*(scallops.a-.5));
    vec3 loam=mix(vec3(.19,.122,.081),vec3(.065,.041,.033),smoothstep(.11,.34,bedLine));
    loam*=(.19+5.91*gray(laminae))*(.37+.84*scallops.a+.24*patches.r);
    vec3 clay=mix(loam,gravelBand*.54,chips);
    color=mix(color,clay,thin*.76);
    color=mix(color,clay*vec3(.81,.68,.57),fresh*.77);
    ledge*=1.-.92*thin;
    soilBump+=thin*.55*sandBump;
  }
  color *= (.67+.63*patches.r+.12*vSite.w) * vSite.z;
  // Contact with fixed and mobile stones. Bake the angular horizon of
  // the projected rock mesh at three elevations of the evolving bed.
  vec2 stoneUV=(vLandPos.xz+vec2(42.,-151.))*.01;
  vec2 du=dFdx(stoneUV),dv=dFdy(stoneUV);
  float contactEdge=.5-max(abs(stoneUV.x-.5),abs(stoneUV.y-.5));
  if(geology==0&&contactEdge>0.){
    vec3 occlusion=textureGrad(rockContact,stoneUV,du,dv).rgb;
    float shift=clamp(vGrain.w/.48,-1.,1.);
    float blocked=mix(occlusion.g,shift>0.?occlusion.b:occlusion.r,abs(shift));
    color*=exp2(-2.35*blocked*smoothstep(0.,.011,contactEdge));
  }
  // Aquatic gravel and roots keep their footprints through scour.
  vec2 inletUV=(vLandPos.xz-vec2(0.,166.))/vec2(20.,48.);
  float margin=.5-max(abs(inletUV.x-.5),abs(inletUV.y-.5));
  if(geology==0&&margin>0.&&(vLandPos.x<16.75||vLandPos.z>206.)){
    vec2 scale=100./vec2(20.,48.);
    float shadow=textureGrad(inletContacts,inletUV,du*scale,dv*scale).r;
    color*=exp2(-2.43*shadow*smoothstep(0.,.016,margin));
  }
  // The unused right strip of the inlet atlas also holds the cutbank
  // shadows. Keep the UVs on xz so they follow the bed as it drops.
  if(geology==0&&abs(vLandPos.z+.7)<3.2){
    float u=vLandPos.x-.75*vLandPos.z-15.;
    float v=vLandPos.z+.48*u;
    vec2 edge=abs(vec2(u,v+.5));
    if(edge.x<.67&&edge.y<2.64){
      vec2 uv=vec2(18.5+2.*u,23.+7.*v)/vec2(20.,48.);
      mat2 slope=mat2(10.,7.,-7.5,28./3.);
      float contact=textureGrad(inletContacts,uv,slope*du,slope*dv).r;
      vec2 fade=1.-smoothstep(vec2(.55,2.28),vec2(.67,2.64),edge);
      color*=exp2(-2.14*contact*fade.x*fade.y);
    }
  }
  ${poolGround}
  // Sediment lenses and outcrops stay anchored as the waterline moves.
  float height = vSite.x-vMarks.x;
  // The equilibrium wet margin stays with the normal river. Only the
  // narrow contact edge moves instantly with a rising surge.
  float grainEdge=scallops.g-.48;
  float film=1.-smoothstep(.025,.246,vSite.x+.077*grainEdge);
  #ifdef RESERVOIR
  if(vMarks.x<0. && vSite.x<0.){
    // Retain damp sediment on the newly exposed floor while the
    // immediate film follows the moving shoreline. Mineral bands are
    // fixed to the bed. Only saturation travels with the water.
    float lamina=4.16*(vSite.x+.59*patches.r+.36*scallops.b)+2.6*vSite.w;
    float layers=.48+.29*sin(lamina)+.21*sin(lamina*2.27+5.*patches.b);
    float strand=smoothstep(-.08,.18,height)*(1.-smoothstep(0.,.52,vSite.x));
    float bank=smoothstep(.025,.37,1.-up.y);
    float grit=smoothstep(.25,.69,patches.g+.18*scallops.b+.12*vSite.w);
    vec3 sand=mix(vec3(.21,.132,.075),vec3(.38,.286,.178),grit);
    vec3 bar=mix(sand,vec3(.19,.163,.14)*(.84+.32*layers)*(.72+.61*patches.g),bank);
    color=mix(color,bar*(.5+gray(smallStones)*2.15+.18*scallops.r),.47*strand);
    film=(1.-smoothstep(.05,.53,height+.12*grainEdge))*.82+
         .18*(1.-smoothstep(.14,4.5,height+.52*vSite.w));
  }
  #endif
  if(vMarks.x>0.){
    float edgeFilm=1.-smoothstep(.006,.076,height+.034*grainEdge);
    film=max(film,edgeFilm*smoothstep(.0,.03,vMarks.x));
  }
  film*=smoothstep(-.186,-.019,height);
  color *= 1.-.45*film;
  glint = .006+.16*film;
  wetLobe = film;
  vec2 groundBump = mix(mix(sandBump*.8,pebbleBump*(2.15+.39*armor),gravel),soilBump*1.4+pebbleBump*.38*fringe,dry);
  micro = mix(vec3(groundBump.x,0.,groundBump.y),vec3(faceBump,.0)*1.8,ledge);

  float sheen=0.;
  if(exposedBank(height) && (geology==0||shore>0.)) {
    float pores=saturate(.51+.84*(scallops.g-.5)+.73*(patches.r-.5)+.39*(.19-pebbleTone));
    float fineGrains=saturate(.11+.92*(pores-.5)+.42*silt+.58*(1.-gravel)-.25*ledge);
    vec2 mark=floodMark(height,pores,fineGrains,up.y);
    // Clip the overbank mark to the maximum rendered water extent.
    float high=vMarks.x+vMarks.y;
    float reach=1.05+2.95*smoothstep(.0,.11,high)+5.65*high;
    mark*=1.-smoothstep(reach-.12,reach,shore);
    sheen=mark.x*(.3+.67*pores);
    color *= 1.-(.60*mark.y+.09*sheen)*(1.-.76*film);
    micro *= 1.-.48*sheen-.16*mark.y;
    wetLobe = max(wetLobe,max(sheen,.21*mark.y));
    glint = max(glint,.16*sheen+.026*mark.y);
  }

  if(rainState.z+rainState.w>0. && shore>.08) {
    // Pores saturate over the entire bank. A smooth reflecting film collects
    // only in shallow depressions and on the exposed faces of ledges.
    float contact = smoothstep(.08,.38,shore);
    float soilWater = smoothstep(.36,.79,.51*patches.g+.38*scallops.r+.2*silt);
    float pools = soilWater*smoothstep(.87,.987,up.y);
    // Hollows hold moisture longer than exposed, coarse gravel.
    float damp = mix(rainState.w*rainState.w,rainState.w,soilWater);
    float sheet = contact*rainState.z*(.09+.64*pools+.42*ledge)*(1.-.58*moss*dry);
    color *= 1.-contact*max(rainState.z,damp)*(.27+.24*soilWater)*(1.-film);
    micro *= 1.-.68*sheet;
    wetLobe = max(wetLobe,sheet);
    glint = max(glint,.005+.105*sheet);
    sheen=max(sheen,sheet);
  }
  #ifndef LIGHT_TERRAIN
    if(sheen>0.) {
      vec3 incident = normalize(vLandPos-cameraPosition);
      vec3 poolNormal = normalize(up+.41*micro);
      float f = 1.-saturate(-dot(incident,poolNormal));
      float skylight = smoothstep(.03,.46,reflect(incident,poolNormal).y);
      totalEmissiveRadiance += vec3(.24,.31,.35)*vSite.z*sheen*skylight*(.021+.4*f*f*f*f);
    }
  #endif

  ${bedReturnGLSL}
  // The two survey views expose the bed fields with only subtle original relief.
  bool soilCut=bankBand>.01&&(geology==1||vBankCut.x>.001);
  if(geology != 0 && (shore < .08||soilCut)) {
    vec3 palette;
    if(geology == 1) {
      palette = vec3(1.,.54,.04)*vGrain.r
              + vec3(.18,.46,.72)*vGrain.g
              + vec3(.16,.052,.021)*vGrain.b;
    } else {
      float intensity = 1.-exp(-abs(vGrain.w)*22.);
      vec3 signColor = vGrain.w>0. ? vec3(1.,.235,.016) : vec3(.01,.76,.93);
      palette = mix(vec3(.095,.137,.17),signColor,intensity);
    }
    palette *= .78+.91*gray(color);
    float mask = max(1.-smoothstep(-.03,.08,shore),soilCut?bankBand:0.);
    color = mix(color,palette*.7,mask);
    totalEmissiveRadiance += palette*.23*mask;
  }
  diffuseColor.rgb = color;
`;

const rockShader = /*glsl*/`
  vec3 w = up*up;
  w *= w;
  w /= dot(w,vec3(1.));
  vec3 p = vLandPos*.58;
  vec4 exposure = texture2D(weather,vec2(p.x-.62*p.z+.095*p.y,p.y-.48*p.z)*.192);
  p += (exposure.rrr-.5)*vec3(.04,.029,.037);
  vec3 closeGrain = tri(granite,p,w);
  vec3 facets = tri(joint,p*.26,w);
  // Crossing the two texture scales gives broad weather stains and narrow
  // quartz seams while the local projected axes keep water marks horizontal.
  vec2 washUV = vec2(p.x+.42*p.z,p.y*.32-.65*p.z);
  vec3 growth = texture2D(moraine,washUV*.51).rgb;
  float blotch = gray(closeGrain);
  float vein = gray(facets);
  float crevice = smoothstep(.1,.268,vein+.11*(blotch-.27));
  float flake = smoothstep(.35,.58,vein+blotch*.22);
  vec3 stoneColor = granitoid(closeGrain) * (.47+1.17*vein)*mix(.32,1.,crevice);
  stoneColor *= mix(vec3(.69,.78,.86),vec3(1.11,1.,.83),vSite.y);
  stoneColor += vec3(.076,.071,.061)*flake;
  float crag = 1.-step(0.,vSite.w);
  float stain = smoothstep(.11,.29,growth.r+.16*vein+.045*up.y);
  stoneColor *= mix(vec3(.50,.57,.52),vec3(1.08,1.08,1.03),stain);
  float habitat = vSite.x + .34*(blotch-.27) + .19*(growth.r-.1);
  float waterline = vSite.x-vMarks.x;
  // The dark band beneath a dry cap follows the grain and the river stage.
  float wet = 1.-smoothstep(.094,.224,habitat);
  if(vMarks.x>0.){
    float grain=clamp(.29*(habitat-vSite.x),-.025,.025);
    float contact=1.-smoothstep(.008,.086,waterline+grain);
    wet=max(wet,contact*smoothstep(.0,.03,vMarks.x));
  }
  float gloss = wet*smoothstep(-.085,.012,waterline);
  #ifndef LIGHT_TERRAIN
    vec4 runoffBump;
    vec4 flow=rockWash(vLandPos,waterline,up,vSite.y,exposure,crevice,growth.r,runoffBump);
    wet=max(wet,flow.z);
    gloss=max(gloss,flow.y);
  #endif
  float patina = growth.g*1.1-growth.r*.69+.17*blotch+.15*up.y+.064*abs(vSite.w)+.24*(exposure.g-.5);
  float lichen = smoothstep(.27,.44,patina)*smoothstep(.21,.73,habitat);
  vec3 moss = mix(vec3(.043,.052,.027),vec3(.156,.183,.084),stain);
  stoneColor = mix(stoneColor,moss*(.53+.95*blotch),.72*lichen);
  stoneColor *= (.61+.84*exposure.r) * (1.-.57*exposure.b);
  float submerged = smoothstep(.018,.178,-waterline);
  vec3 film = mix(vec3(.226,.268,.265),vec3(1.41,1.16,.87),submerged);
  #ifndef LIGHT_TERRAIN
    // A thin, incomplete coating still leaves the quartz visible.
    film=mix(film,vec3(.52,.506,.48)*(.54+1.23*blotch+.34*(1.-flow.y)),flow.z*.95);
  #endif
  stoneColor *= mix(vec3(1.),film,wet);
  stoneColor *= 1.+crag*.31;
  float drainage=0.;
  if(exposedBank(waterline)) {
    float pores=saturate(.74*(1.-crevice)+.59*exposure.a+.23*exposure.b-.08);
    vec2 mark=floodMark(waterline,pores,pores,up.y);
    drainage=mark.x*(.54+.46*crevice);
    stoneColor *= 1.-(.76*mark.y+.08*drainage)*(1.-.92*wet);
    gloss = max(gloss,.73*drainage+mark.y*(.19+.16*crevice));
  }
  diffuseColor.rgb = stoneColor*vSite.z;
  #ifdef LIGHT_TERRAIN
    micro = relief(jointN,p*.26,w)*2.26;
  #else
    micro = relief(graniteN,p,w)*1.87 + relief(jointN,p*.26,w)*2.01;
  #endif
  micro *= 1.-.59*drainage;
  #ifndef LIGHT_TERRAIN
    micro=micro*(1.-.164*flow.y)+runoffBump.xyz;
  #endif
  if(rainState.z+rainState.w>0.) {
    float contact = smoothstep(-.02,.13,waterline);
    float rain = rainState.z*contact;
    float pores = 1.-.5*crevice-.5*smoothstep(.16,.39,blotch);
    float catchment = smoothstep(-.14,.79,up.y+.38*(exposure.a-.5));
    float runoff = saturate(.25+.46*exposure.g+.21*exposure.b-.27*lichen);
    #ifndef LIGHT_TERRAIN
      // Flow is anchored to the joint. The crest of a trickle descends
      // along it, with a different phase in each narrow runnel.
      if(rainState.z>0.){
        vec2 lane = vec2(p.x-.62*p.z,p.y*.072)*.64+.017*(exposure.gr-.5);
        vec4 channels = texture2D(weather,lane);
        float streak = (1.-abs(up.y))*smoothstep(.6,.83,channels.g+.22*channels.b);
        float crest = smoothstep(.27,.94,sin(5.2*vLandPos.y+3.8*rainState.y+11.*channels.r));
        runoff = saturate(runoff+rainState.z*streak*(.19+.42*crest));
        micro.y += rain*streak*(crest-.5)*.17;
      }
    #endif
    float sheet = rain*mix(runoff*.72,.64+.34*runoff,catchment);
    float damp = mix(rainState.w*rainState.w,rainState.w,pores);
    diffuseColor.rgb *= 1.-max(rain,contact*damp)*(1.-wet)*(.27+.22*pores+.19*runoff);
    // Water fills fine pits before it smooths over the larger fractures.
    micro *= 1.-sheet*(.28+.26*pores);
    gloss = max(gloss,sheet*(.48+.52*crevice));
  }
  // A thin water film catches the sky, with a brighter rim at grazing angles.
  vec3 eye = normalize(cameraPosition-vLandPos);
  vec3 worn = normalize(up+.39*micro);
  float fresnel = .022+.48*pow(1.-clamp(dot(eye,worn),0.,1.),4.);
  float sky = smoothstep(-.21,.53,reflect(-eye,worn).y);
  vec3 glimmer=gloss*fresnel*sky*vec3(.46,.58,.67)*vSite.z;
  #ifndef LIGHT_TERRAIN
    if(flow.x>.001){
      vec3 skyIrr=vec3(.61,.74,.94);
      #if NUM_HEMI_LIGHTS > 0
        skyIrr=hemisphereLights[0].skyColor;
      #endif
      float chip=.09+.91*smoothstep(.18,.59,blotch*.62+exposure.a*.54+.28*crevice-.117);
      vec3 reflected=coatingLight(up,micro,eye,skyIrr,flow,chip,gloss,vSite.z,exposure.g);
      reflected+=skyIrr*vec3(1.02,1.,.88)*(.17+.15*chip)*min(1.,vSite.z)*runoffBump.w;
      glimmer=mix(glimmer,reflected,flow.x);
    }
  #endif
  totalEmissiveRadiance+=glimmer;
  #if NUM_HEMI_LIGHTS > 0
    // Light scattered off the upper terraces reaches the exposed dry
    // facets. Use the sky irradiance so the fill tracks weather and dusk.
    float terrace = smoothstep(-.14,.81,up.y)*(.48+.52*crevice);
    vec3 quartz = diffuseColor.rgb + vec3(.031,.028,.024)*vSite.z*crevice;
    totalEmissiveRadiance += hemisphereLights[0].skyColor * RECIPROCAL_PI *
      quartz * (.79*terrace*(1.-wet)*(1.-gloss));
  #endif
  // The toe pool is a broad secondary light source. Wet, vertical joints
  // facing the curtain catch its reflected light even in deep cliff shadow.
  vec3 curtain = vec3(-2.34,4.7,-34.3)-vLandPos;
  float zone = (1.-smoothstep(3.8,10.5,abs(curtain.z))) *
               (1.-smoothstep(11.,22.,abs(curtain.x))) *
               smoothstep(.34,1.31,vLandPos.y);
  if(zone>.001) {
    // Long runoff stains cross the joints on the steep upper walls.
    // Lower down, the constant spray leaves the granite more uniform.
    vec2 path = vec2(vLandPos.x*.146+vLandPos.z*.034,
                     vLandPos.y*.009-vLandPos.z*.004+vLandPos.x*.007);
    vec4 runoff = texture2D(weather,path+exposure.rr*.006);
    float dip = vLandPos.y-.33*vLandPos.x+.14*(vLandPos.z+32.);
    float seam = gray(texture2D(joint,vec2(.74*path.x,.12*dip)+.014*exposure.rr).rgb);
    float minerals = smoothstep(.49,.79,runoff.g+.45*seam);
    float slope = 1.-smoothstep(.31,.82,abs(up.y));
    float seep = smoothstep(.31,.73,runoff.r+.088*runoff.g);
    float falloff = 1./(1.+.012*dot(curtain,curtain));
    float wetFace = zone*seep*(.45+.55*slope)*falloff;
    vec3 stainTone = mix(vec3(.73,.64,.57),vec3(3.61,3.26,2.84),minerals);
    stainTone *= mix(vec3(1.09),vec3(.96,.57,.41),seep);
    // The seam follows the same planes used to cut the ledge mesh.
    float split = dip-mix(13.85,1.52,step(0.,vLandPos.x))+.28*(exposure.r-.5)+.077*exposure.a;
    float jointShade = 1.-.63*(1.-smoothstep(.015,.127,abs(split)));
    // The negative site channel stores weathering on the cliff faces.
    float trails = zone*slope*saturate(.15+.075*vLandPos.y)*mix(1.,-vSite.w,crag);
    diffuseColor.rgb *= mix(vec3(1.),stainTone*jointShade*(1.-.64*runoff.b),trails);
    vec3 fountain = curtain + vec3(0.,-2.35,2.4);
    float facing = saturate(dot(worn,fountain)*inversesqrt(1.+dot(fountain,fountain)));
    float bounce = (.021+.082*facing)*falloff*zone;
    float glitter = sky*fresnel*.93*wetFace;
    totalEmissiveRadiance += vec3(.71,.84,.89)*vSite.z*
      (glitter + bounce*(.12+.88*crevice)*(.3+minerals)*(1.-.65*runoff.b));
    gloss = max(gloss,wetFace);
  }
  wetLobe = saturate(gloss*1.32);
  #ifdef LIGHT_TERRAIN
    glint = .006 + .19*wetLobe;
  #else
    glint=.006+mix(.19,.058,flow.x)*wetLobe;
  #endif
`;

const summitShader = /*glsl*/`
  vec3 w = up*up;
  w *= w;
  w /= dot(w,vec3(1.));
  vec2 strataUV = vec2(vLandPos.x+.37*vLandPos.z+.076*vLandPos.y,
    vLandPos.y-.19*vLandPos.x-.13*vLandPos.z);
  // The mirrored cliff can be less than half the width of the sky
  // view. Filter fine joints before the nonlinear albedo and normal
  // operations. Nearby boulders use their normal mip selection.
  vec4 ribs = texture2D(weather,strataUV*vec2(.015,.0053),.71);
  vec4 seams = texture2D(weather,strataUV*vec2(.048,.017)+.034*ribs.gr,.71);
  // Spread the main fractures over ~115 m of cliff. A second joint
  // set crosses them obliquely and channels runoff into fissures.
  vec3 p = vLandPos*.0087 + 0.008*(ribs.rrr-.5);
  vec3 face = tri(joint,p,w,.87);
  vec2 columnUV = vec2(p.x+.52*p.z+.17*p.y,.31*p.y-.09*p.x-.04*p.z)*1.46+0.031*ribs.rg;
  vec3 runs = texture2D(joint,columnUV,.8).rgb;
  float strata = gray(face);
  float wash = .53*gray(runs)+.47*strata+.103*(ribs.r-.5);
  float rock = smoothstep(.195,.365,wash+.13*vSite.y);
  vec3 base = granitoid(face)*vec3(1.47,1.33,1.19)*mix(.29,1.76,rock);
  base *= (.73+.52*seams.r)*(1.-.46*ribs.b-.21*seams.b);
  // Recesses collect oxide staining. Freshly broken edges show paler
  // feldspar across the columnar grain, with cooler light in the joints.
  float dark = 1.-smoothstep(.14,.72,wash+.17*vSite.y+.24*(ribs.g-.5));
  float fresh = smoothstep(.37,.76,.43*seams.r+.37*ribs.g+.23*vSite.y+.75*(strata-.18));
  vec3 stain = mix(vec3(.53,.75,.97),vec3(1.29,1.06,.87),smoothstep(.17,.74,ribs.r));
  base *= stain*(1.11-.23*dark)+vec3(.74,.69,.61)*fresh;
  base += vec3(.084,.064,.046)*fresh;
  float mantle = smoothstep(.19,.68,up.y-.33*vSite.y+.81*(seams.g-.45)) *
    (1.-smoothstep(24.,91.,vLandPos.y+21.*(ribs.g-.5)));
  base = mix(base,vec3(.031,.056,.037)*(.63+.71*seams.g),.84*mantle);
  float line = smoothstep(40.,123.,vLandPos.y+vSite.w*21.);
  float snow = smoothstep(.95,1.18,up.y+.25*line+.15*vSite.y+.77*(strata-.28));
  snow *= line * vSite.x;
  if(rainState.x>0.) {
    float washout = rainState.x*(1.-snow)*(.18+.25*(1.-rock)+.18*ribs.b);
    base *= 1.-washout;
    wetLobe = washout*(1.-mantle);
    glint += .046*wetLobe;
  }
  diffuseColor.rgb = mix(base,vec3(.82,.92,1.1),snow)*vSite.z;
  totalEmissiveRadiance+=base*vec3(.036,.071,.106)*vSite.z;
  #ifndef LIGHT_TERRAIN
    micro = relief(jointN,p,w,1.)*1.94*(1.-snow);
  #endif
`;

const timberShader = /*glsl*/`
  // Broad patches of sapwood and finer bark ridges follow the same
  // grain. The second sample wraps four times around the branch.
  vec2 localUV=vec2(vSite.z,vSite.y*.119);
  vec4 husk=texture2D(weather,localUV);
  vec4 grain=texture2D(weather,localUV*vec2(4.,1.28)+.014*husk.gr,-.18);
  float bare=smoothstep(.24,.77,.37*husk.r+.34*husk.g+.29*grain.r);
  vec3 wood=mix(vec3(.093,.046,.021),vec3(.478,.373,.271),bare);
  float height=vSite.x-vMarks.x;
  float wet=1.-smoothstep(-.023,.201,height+.102*(grain.r-.5)+.03*husk.b);
  float check=1.-smoothstep(.018,.052,abs(grain.r-.36-.061*husk.g));
  float split=max(max(.84*husk.b,grain.b),check*(.28+.65*grain.a));
  wood*=(.13+.882*grain.a+.438*grain.g+.17*husk.a)*(1.-.9*split);
  if(exposedBank(height)){
    vec2 mark=floodMark(height,grain.r,.78,up.y);
    wet=max(wet,max(mark.x,.91*mark.y));
  }
  float absorb=.48+.27*up.y+.22*grain.g;
  float damp=max(wet,max(rainState.z,rainState.w)*absorb);
  diffuseColor.rgb=wood*vSite.w*(1.-.52*damp);
  wetLobe=max(wet,rainState.z*absorb)*smoothstep(-.08,.01,height);
  glint=.003+.098*wetLobe;
  micro=vec3(grain.g-.5,grain.r-.5,.1)*.41;
`;

// Distant crowns and their supporting slopes sit in the same thinning
// air as the granite behind them. Both meshes use world-space positions.
// Adjust Three's fog distance per vertex, leaving the near forest alone.
export const ridgeFogVertex = /*glsl*/`
  #include <fog_vertex>
  #if defined(USE_FOG) && defined(FOG_EXP2)
    if(max(cameraPosition.z,transformed.z)>181.){
      float basin=smoothstep(181.,218.,max(cameraPosition.z,transformed.z));
      float radius=length(mvPosition.xyz);
      vFogDepth=mix(vFogDepth,.89*radius,basin*smoothstep(78.,135.,radius));
    }
    if(vFogDepth>80. && transformed.y>12.){
      float ridge=smoothstep(80.,122.,vFogDepth)*smoothstep(12.,32.,transformed.y);
      ridge*=1.-smoothstep(23.,52.,cameraPosition.y);
      float thinAir=mix(.88,.33,smoothstep(7.,98.,transformed.y));
      vFogDepth*=mix(1.,thinAir,ridge);
    }
    // The river mouth traps cooler air. Only long sight lines crossing
    // the delta see the band between the crowns and the exposed shore.
    if(vFogDepth>76. && max(transformed.z,cameraPosition.z)>180.){
      float shore=max(transformed.z,cameraPosition.z),head=min(transformed.z,cameraPosition.z);
      float apron=smoothstep(180.,222.,shore)*(1.-smoothstep(119.,193.,head));
      float band=smoothstep(76.,151.,vFogDepth)*(1.-smoothstep(8.,58.,transformed.y));
      vFogDepth*=1.+.44*band*apron;
    }
    // Separate the exposed middle ledge from the damp hollow behind it.
    if(transformed.z>252.){
      float side=abs(transformed.x-20.);
      float basin=1.-smoothstep(23.,56.,side);
      float ledge=smoothstep(252.,261.,transformed.z)*(1.-smoothstep(272.,285.,transformed.z));
      float inlet=1.-smoothstep(14.,74.,side);
      float shelf=1.-smoothstep(5.,36.,transformed.y);
      float pocket=inlet*(.19+.30*shelf)*smoothstep(278.,319.,transformed.z);
      vFogDepth*=1.+pocket-.30*basin*ledge;
    }
  #endif`;

function stratifiedMaterial(maps, kind, low) {
  const mat = new THREE.MeshPhongMaterial({shininess:38});
  const bed = kind==='bed', peak=kind==='peak';
  const spray=kind==='boulder'&&!low;
  mat.defines={};
  if (bed) mat.defines.RIVERBED=1;
  if(maps.lakeDrop&&!peak)mat.defines.RESERVOIR=1;
  if (low) mat.defines.LIGHT_TERRAIN=1;
  mat.customProgramCacheKey = ()=>'sierra.terrain.'+kind;
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,maps);
    softenSun(shader,maps.sunlightDepth);
    shader.vertexShader = common + (peak?'':bankVertex) + `
      attribute vec4 site;
      #ifdef RESERVOIR
        uniform float lakeDrop;
      #endif
      #ifdef RIVERBED
        attribute vec4 grain;
      #endif
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vSite = site;
      #ifdef RIVERBED
        vGrain = grain;
        // Isolate the dry strip before interpolation. The wet edge
        // also moves with bed scour during a clear-water release.
        vBankCut=abs(site.y-.34)<.001 ?
          vec2(-grain.w,smoothstep(.085,.25,grain.b)) : vec2(0.);
        transformed.y += grain.w;
        vSite.x += grain.w;
      #endif
      vMarks = vec2(0.);
      ${peak?'':'if(banksWet) vMarks=bankStage(transformed.z);'}
      #ifdef RESERVOIR
        vMarks.x-=lakeDrop*smoothstep(164.,191.,transformed.z);
      #endif
      vLandPos = transformed;
      vSurface = normal;`);
    shader.fragmentShader = common + mapping + (spray?rockFilmGLSL:'') + shader.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 up = normalize(vSurface);
        vec3 micro = vec3(0.);
        float glint = .004;
        float wetLobe = 0.;
        ${bed ? groundShader : peak ? summitShader : kind==='pool' ? poolRock : kind==='wood' ? timberShader : rockShader}`)
      .replace('#include <normal_fragment_maps>', `
        vec3 faceNormal = normalize(cross(dFdx(vLandPos),dFdy(vLandPos)));
        vec3 surface = mix(up, faceNormal, ${bed ? '0.14' : peak ? '0.112' : '0.'});
        surface = normalize(surface+micro-dot(micro,surface)*surface);
        normal = normalize(mat3(viewMatrix)*surface);`)
      .replace('#include <lights_phong_fragment>', `
        #include <lights_phong_fragment>
        material.specularColor = vec3(glint);
        material.specularShininess = mix(24.,${spray?'mix(272.,173.,flow.x)':'272.'},wetLobe);`);
    if(bed||kind==='boulder'){
      // Trace the submerged segment to its mean-surface entry before
      // testing the sky ray. The same geometry serves views from below.
      shader.vertexShader='uniform vec4 bedRay;\n'+shader.vertexShader.replace('#include <shadowmap_vertex>', `
        #include <shadowmap_vertex>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          float dip=max(0.,vMarks.x-vSite.x)*smoothstep(182.,209.,transformed.z);
          vDirectionalShadowCoord[0]+=directionalShadowMatrix[0]*vec4(bedRay.xyz*(dip/bedRay.y),0.);
        #endif`);
      shader.fragmentShader='uniform float bedTurbidity;uniform vec4 bedRay;\n'+shader.fragmentShader.replace('#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `
          getDirectionalLightInfo( directionalLight, directLight );
          if(vLandPos.z>182.&&vSite.x<vMarks.x){
            float bent=smoothstep(182.,209.,vLandPos.z)*smoothstep(0.,.15,vMarks.x-vSite.x);
            directLight.direction=normalize(mix(directLight.direction,mat3(viewMatrix)*bedRay.xyz,bent));
            directLight.color*=mix(1.,bedRay.w,bent);
          }`));
    }
    if(spray&&maps.lightReach){
      shader.fragmentShader=shader.fragmentShader.replace('void main() {',reflectedLightGLSL+'\nvoid main() {')
        .replace('#include <aomap_fragment>', `
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && NUM_DIR_LIGHTS > 0
            float solarReturn=riverReturn(vLandPos,surface,waterline,true);
            reflectedLight.indirectDiffuse+=directionalLights[0].color*diffuseColor.rgb
                       *(RECIPROCAL_PI*vSunBeam*solarReturn);
          #endif
          #include <aomap_fragment>`);
    }
    if(!peak){
      // The low-sun glow reaches a thin layer of moist air above the
      // far rocks. Use the same world azimuth in the eye and mirror.
      const shore=maps.sunlightDepth?.cloud&&(bed||kind==='boulder');
      shader.vertexShader=shader.vertexShader.replace('#include <fog_vertex>',ridgeFogVertex+(shore?`
        #if defined(USE_FOG) && defined(FOG_EXP2)
          if(transformed.z>238.&&transformed.y< -3.7&&transformed.y> -8.2){
            vec2 range=transformed.xz-cameraPosition.xz;
            float range2=dot(range,range);
            float slope=dot(sunSlope,sunSlope);
            if(slope>5.&&range2>61.*61.){
              float h=transformed.y;
              float mist=smoothstep(-8.2,-6.08,h)*(1.-smoothstep(-5.89,-3.7,h));
              float facing=dot(range,sunSlope)*inversesqrt(.001+range2*slope);
              // The sunlit band contributes a bounded extra path. Use the
              // true horizontal range, independent of the ledge contrast.
              float glow=smoothstep(.914,.993,facing)*smoothstep(61.*61.,104.*104.,range2);
              vFogDepth+=79.*mist*glow*smoothstep(5.,12.,slope);
            }
          }
        #endif`:''));
    }
    if (peak) {
      // A turn in place does not shorten the column of air. Blend into
      // radial range across the lake, retaining the valley calibration.
      shader.vertexShader='uniform vec4 rainState;\n'+shader.vertexShader.replace('#include <fog_vertex>',`
        #include <fog_vertex>
        #if defined(USE_FOG) && defined(FOG_EXP2)
          float d=length(mvPosition.xyz);
          float ridge=smoothstep(276.,359.,transformed.z);
          float inlet=smoothstep(132.,212.,cameraPosition.z)*smoothstep(105.,218.,d);
          vMarks.x=max(ridge,.576*inlet);
          // Mean density of an exponential layer above the valley floor.
          // Evaluate once per vertex. The 20 m scale height follows the
          // compressed valley, with a thin background above the mist.
          float h=max(.001,(transformed.y-5.)*.05);
          float column=.167+.684*(1.-exp(-h))/h;
          float altitude=smoothstep(7.,98.,transformed.y);
          float overlook=smoothstep(23.,52.,cameraPosition.y)*smoothstep(92.,224.,vFogDepth);
          float layer=mix(mix(.88,.33,altitude),column,(1.-rainState.x)*(1.-overlook));
          float depth=mix(vFogDepth,.91*d,max(ridge,inlet)*(1.-overlook));
          vMarks.y=depth*mix(layer,1.,overlook);
        #endif`);
      // Thin, high-elevation air admits greater contrast on the ridge.
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `
        #ifdef USE_FOG
          float altitude = smoothstep(7.,98.,vLandPos.y);
          // A descending view crosses the same valley haze in front of
          // the far rock as in front of the trees overlapping its base.
          float overlook=smoothstep(23.,52.,cameraPosition.y)*smoothstep(92.,224.,vFogDepth);
          float air=(1.-rainState.x)*(1.-overlook);
          float path=fogDensity*vMarks.y;
          // The distant divide is seen through a second basin of valley air.
          float hollow = smoothstep(277.,334.,vLandPos.z)*(1.-smoothstep(8.,61.,vLandPos.y));
          float divide=smoothstep(445.,533.,vLandPos.z);
          path*=1.+(.16+.51*air)*divide+(.64-.12*air)*hollow;
          float sunward=0.;
          #if NUM_DIR_LIGHTS > 0
            sunward=saturate(-dot(geometryViewDir,directionalLights[0].direction));
          #endif
          float spread=air*vMarks.x*(.245+.545*sunward*sunward);
          // Above the hollow, the shorter column still scatters sunlight
          // over the exposed granite. Keep the distant pass cool.
          float faceAir=spread*(1.-.75*divide);
          path*=1.+.39*faceAir;
          float haze=1.-exp(-path*path);
          vec3 tone=mix(vec3(.89,.97,1.04),vec3(1.),overlook)+spread*vec3(.22,.135,.052)
            +faceAir*altitude*vec3(.76,.6,.42);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor*tone,haze);
        #endif`);
    }
  };
  return mat;
}

function geometry(vertices, indices, data) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geo.setAttribute('site',new THREE.Float32BufferAttribute(data,4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// Each tile stores just its index buffer. Sharing the vertex attributes keeps
// a single upload for the whole mobile bed and continuous normals on seams.
function drawTiles(group, source, tiles, material, name, shadow=false, caster=null, layout=null) {
  const p=source.attributes.position;
  const point=new THREE.Vector3();
  for(const indices of tiles) {
    const geom=new THREE.BufferGeometry();
    for(const [key,attribute] of Object.entries(source.attributes))geom.setAttribute(key,attribute);
    geom.setIndex(indices);
    const box=new THREE.Box3();
    for(const i of indices) box.expandByPoint(point.fromBufferAttribute(p,i));
    if(layout)prepareBedTile(geom,box,layout.widths.get(indices),layout.sill);
    box.expandByScalar(.7); // maximum erosion or deposition plus tolerance
    geom.boundingBox=box;
    geom.boundingSphere=box.getBoundingSphere(new THREE.Sphere());
    const mesh=new THREE.Mesh(geom,material);
    mesh.name=name;
    mesh.receiveShadow=shadow;
    mesh.castShadow=indices===caster;
    group.add(mesh);
  }
}

// The fold of the granite continues across the lake bed. Only its highest
// parts emerge above the water. Keep this shared with the woodland scatter.
export function isletHeight(x,z) {
  let h=-5;
  for(const [cx,cz,rx,rz] of islets) {
    const u=(x-cx)/rx,v=(z-cz)/rz;
    if(abs(u)>2.1||abs(v)>2.1)continue;
    const mantle=noise(x*.121+10,z*.13);
    const joint=noise(x*.37,z*.324);
    const grain=noise(x*1.73,z*1.61);
    const rake=cx<0 ? -.35 : cx>40 ? -.22:.36;
    const r=Math.hypot(u+.11*v,v+rake*u)+.094*joint;
    let profile;
    if(rx<5) {
      profile=.85-1.27*r;
    }else if(cx<0){
      // A low broken terrace with a shallow saddle towards the spit.
      profile=min(1.31-.82*u+.72*v,4.1*(1.16-r))-.71*smooth(.04,.33,u);
    }else if(cx>40){
      profile=min(2.84+1.05*u+1.68*v,5.32*(1.28-r));
    }else{
      // The taller ledge dips below the surface at its eastern tip.
      profile=min(3.52+3.24*u+.58*v+.48*joint,7.34*(1.21-r));
    }
    h=max(h,profile+.62*mantle+.25*joint+.063*grain);
  }
  return h;
}

// Beyond the hydrological domain the valley rises into two curved beaches.
// Shared with the distant-tree scatter to keep the roots on the terrain.
export function terrainHeight(x,z,edge=abs(x-center(z))-width(z)) {
  let y=ground(x,z);
  if(edge>23) {
    // Spread the step at the falls over the hillside, keeping the full
    // drop on the channel and its granite shoulders.
    const mass=noise(.017*x+8,.031*z-3);
    const step=DROP*(smooth(LIP,TOE,z)-smooth(FALL-18,FALL+19,z+7*mass));
    y+=smooth(23,49,edge)*step;
    // Outer cross-sections can span 46 m. Use longer ribs across those
    // strips and cut narrow drainage grooves down their flanks.
    const drain=z-.24*x+5.6*noise(.013*x,.041*z);
    const rib=noise(.012*x+.19,.084*drain);
    const riblet=noise(.017*x+.57,.221*drain+.22*rib);
    const slot=1-smooth(.018,.38,abs(rib));
    // A low apron skirts the glacial wall where the valley meets the lake.
    const apron=smooth(32,90,x)*smooth(78,135,z)*(1-smooth(171,226,z));
    const mantle=level(z)+step+edge*(.338+.126*mass-.16*apron)
      +4.9*rib+2.36*riblet-2.58*slot;
    y+=smooth(32,69,edge)*(.54+.35*smooth(44,92,edge))*(mantle-y);
    const gully=abs(z+.47*x-201+4*mass);
    y-=6.8*apron*smooth(28,49,edge)*(1-smooth(3,17,gully));
  }
  y-=smooth(74,205,edge)*max(0,y-21);
  y-=smooth(210,290,z)*smooth(36,95,edge)*max(0,y-13);
  if(z>ZMAX || z<ZMIN) {
    const xz=noise(x*.031,z*.048);
    const delta=smooth(ZMAX,ZMAX+30,z);
    const margin=z>ZMAX ? z-ZMAX+abs(x)*.20+delta*(14*xz+5*sin(x*.077)) :
      ZMIN-z+abs(x)*.25+7*xz;
    const rise=smooth(z>ZMAX ? 17:13,z>ZMAX ? 65:47,margin);
    const hummock=delta*(4.8+7.5*noise(.013*x+6,.027*z)+.078*abs(x)+1.7*xz);
    y+=rise*max(0,level(z)+7+hummock+4.2*xz+noise(x*.27,z*.13)-y);
    y-=.41*delta*smooth(14,54,-x)*max(0,y-level(z));
    // Beyond the islets the old channel winds through a shallower arm.
    // The far gravel fan closes before the lake mesh ends at z = 328.
    if(z>274) {
      const d=abs(x-20-.18*(z-300)+4*xz);
      const cove=smooth(274,293,z)*(1.-smooth(18,52,d));
      const fan=level(z)-2.65+smooth(292,325,z+3*xz+.26*d)*(5.45+1.75*xz);
      y-=cove*max(0,y-fan);
    }
  }
  return y;
}

// Interpolate on the actual triangular bed. On the far slopes a single
// terrain cell spans several metres, enough to expose a tree's roots.
export function terrainSampler(geo) {
  // The optional root anchor belongs to the triangle sampler alone.
  if(!geo) return (x,z)=>terrainHeight(x,z)
  const p=geo.attributes.position
  let cols=1
  while(cols<p.count && p.getZ(cols)===p.getZ(0))cols++
  const last=p.count/cols-1
  return function surface(x,z,anchor) {
    if(z<p.getZ(0) || z>p.getZ(last*cols)) return terrainHeight(x,z)
    let a=0,b=last
    while(b-a>1) {
      const mid=(a+b)>>1
      if(p.getZ(mid*cols)<z)a=mid
      else b=mid
    }
    const k=a*cols
    const t=(z-p.getZ(k))/(p.getZ(k+cols)-p.getZ(k))
    a=k
    b=k+cols-1
    while(b-a>1) {
      const mid=(a+b)>>1
      if((1-t)*p.getX(mid)+t*p.getX(mid+cols)<x)a=mid
      else b=mid
    }
    // Diagonal runs from upper left to lower right in each cell.
    const sx=t*p.getX(a+cols)+(1-t)*p.getX(b)
    const sy=t*p.getY(a+cols)+(1-t)*p.getY(b)
    const i=x<sx ? a : a+cols
    // For a mobile clast, keep the same triangle and interpolation
    // weights. Only the vertical displacement changes on a bed refresh.
    if(anchor){
      anchor.left=a+cols
      anchor.right=b
      anchor.row=i
      anchor.t=t
      anchor.u=(x-sx)/(p.getX(i+1)-p.getX(i))
    }
    return sy+(x-sx)*(p.getY(i+1)-p.getY(i))/(p.getX(i+1)-p.getX(i))
  }
}

// The same measured cross-sections as the numerical channel. Pack more samples
// into the lip, the undercut shelf and the shallows than the outer forest.
const bedTile=(z,zone)=>3*Math.floor(z/52)+zone;
// Keep extra resolution at the banks where water depth falls rapidly.
function bedFraction(v,bias,weight){
  return v+(bias-.84*weight*(1-smooth(.385,.86,v)))*v*(1-v);
}
function makeBed(sim, low) {
  const positions=[], site=[], indices=[], wet=[];
  const tiles=new Map();
  const {nx,nz,sand,gravel,silt,erosion}=sim.grid;
  const bankOffsets=[.34,.74,1.25,1.9,2.7,3.7,4.9,6.4,8,10,12.5,15.5,19,23,28,34,42,53,65,80,98,124,158,204];
  const half=low?16:22;
  const outer=Math.floor(.75*half),inner=outer-3;
  const side=half+bankOffsets.length;
  const cols=side*2+1;
  let row = 0;
  for(let z=ZMIN-98;z<=ZMAX+107;) {
    const x0=center(z), radius=width(z), h=level(z);
    const nearby=rocks.filter(r=>abs(r.z-z)<r.rz*1.85);
    const ridge=smooth(207,220,z)*(1-smooth(246,258,z));
    const align=smooth(206,222,z)*(1-smooth(244,260,z));
    const bias=.59*smooth(14,55,radius);
    const limit=radius*bedFraction(outer/half,bias,ridge);
    for(let i=-side;i<=side;i++) {
      // At the outlet the cross section expands to 150 m. Redistribute
      // samples towards the two shorelines to resolve shallow fans there.
      const v=abs(i)/half;
      const u=bedFraction(v,bias,ridge);
      const distance=abs(i)<=half ? radius*u : radius+bankOffsets[abs(i)-half-1];
      let x=x0+Math.sign(i)*distance;
      // The thalweg and the spine of the moraine run at different
      // angles. Follow the till across the shallow part of the lake,
      // packing columns into the steeper shoulders. Keep the shoreline.
      const shelf=align>0&&abs(i)<outer;
      if(shelf){
        const crest=-6+.25*(232-z);
        const k=abs(i),s=Math.sign(i),w=k/inner;
        const fixed=crest+s*27;
        const target=k<=inner ? crest+s*27*w*(1+(low?.38:0)*(1-w))
          : fixed+(x0+s*limit-fixed)*(k-inner)/(outer-inner);
        x+=align*(target-x);
      }
      const edge=(shelf?abs(x-x0):distance)-radius;
      const swash=(1.-smooth(.08,.9,abs(edge)))*(.049*noise(x*2.41,z*1.6)+.029*noise(x*.67,z*.72));
      const base=terrainHeight(x,z,edge)+swash;
      const y=sim.reservoir?sim.reservoir.bed(x,z,base):base;
      const k=positions.length/3;
      // Precompute the four cell weights once. Vertex positions in (u,z)
      // never change, and morphing only needs the four sediment channels.
      if(abs(i)<=half && z>=ZMIN && z<=ZMAX) {
        const axis=shelf?(x-x0)/radius:Math.sign(i)*u;
        const a=clamp((.5+.5*axis)*nx-.5,0,nx-1.000001);
        const b=clamp((z-ZMIN)*nz/(ZMAX-ZMIN)-.5,0,nz-1.000001);
        const s=a-(a|0), v=b-(b|0);
        wet.push(k,(b|0)*nx+(a|0),(1-s)*(1-v),s*(1-v),(1-s)*v,s*v);
      }
      positions.push(x,y,z);
      let ao=1;
      for(const r of nearby) {
        if(abs(x-r.x)>r.rx*1.85 || r.y+r.ry<y) continue;
        const d=((x-r.x)/r.rx)**2+((z-r.z)/r.rz)**2;
        ao = min(ao,.093+.907*smooth(.36,2.25,d));
      }
      const margin=z<ZMIN || z>ZMAX ? max(edge,3*(y-h)):edge;
      site.push(y-h,margin,ao,noise(x*.11,z*.11)+noise(x*.47,z*.47)*.26);
      if(i>-side && row>0) {
        const zone=i<=-half-10?-1:i>half+10?1:0;
        const key=bedTile(z,zone);
        if(!tiles.has(key))tiles.set(key,[]);
        tiles.get(key).push(k-cols-1,k-1,k-cols,k-cols,k-1,k);
        indices.push(k-cols-1,k-1,k-cols,k-cols,k-1,k);
      }
    }
    row++;
    const step = z<ZMIN || z>ZMAX ? 4.2 :
      z>LIP-1 && z<TOE+1.2 ? .12 :
      z>-52 && z<88 ? .75 : z>160 && z<216 ? .91 : z>-125 && z<175 ? 1.12 :
      z>=216&&z<252 ? .9 : 1.8;
    // Share rows at the glacial ridge so trees take root on the same
    // strip of shore when changing quality.
    z+=step;
  }
  const geo=geometry(positions,indices,site);
  const grain=new THREE.BufferAttribute(new Float32Array(positions.length/3*4),4);
  grain.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('grain',grain);
  for(let i=0;i<grain.count;i++)grain.setXYZW(i,.37,.56,.07,0);
  // Retain the source index order for terrain queries and normals.
  const layout={widths:new Map(),sill:measureSill(geo.attributes.position,cols,LIP,TOE)};
  for(const [key,indices] of tiles)layout.widths.set(indices,key%3===0?2*(half+10):bankOffsets.length-10);
  const cells=new Float32Array(wet);
  let moveBank;
  function interpolate(f,i) {
    const k=cells[i+1];
    return f[k]*cells[i+2]+f[k+1]*cells[i+3]+f[k+nx]*cells[i+4]+f[k+nx+1]*cells[i+5];
  }
  function refresh() {
    for(let i=0;i<cells.length;i+=6) {
      grain.setXYZW(cells[i],interpolate(sand,i),interpolate(gravel,i),
        interpolate(silt,i),interpolate(erosion,i));
    }
    const p=geo.attributes.position;
    if(sim.cutbank&&!moveBank){
      moveBank=bankShape(p,cols,half,sim.cutbank.sites);
      geo.userData.bankVertices=moveBank.vertices;
    }
    if(moveBank){
      moveBank.move(grain,sim.cutbank);
      if(!sim.cutbank)moveBank=geo.userData.bankVertices=null;
    }
    for(let mid=side+cols;mid<p.count-cols;mid+=cols){
      fitBankMargin(p,grain,mid-half,1,cols);
      fitBankMargin(p,grain,mid+half,-1,cols);
    }
    grain.needsUpdate = true;
  }
  refresh();
  return {geo,tiles,layout,refresh};
}

function makeIslets(group,material,bedAt) {
  const patches=[];
  const vertices=[],indices=[],site=[],grain=[];
  for(const [cx,cz,rx,rz] of islets) {
    const n=Math.ceil(rx*2.48), m=Math.ceil(rz*3.7);
    patches.push({i0:vertices.length/3,x0:cx-rx*1.675,z0:cz-rz*1.675,n,m,dx:n/(3.35*rx),dz:m/(3.35*rz)});
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++) {
      const x=cx+rx*3.35*(i/n-.5), z=cz+rz*3.35*(j/m-.5);
      const outer=1.-smooth(1.37,1.63,Math.max(abs((x-cx)/rx),abs((z-cz)/rz)));
      const crest=isletHeight(x,z);
      let h=(crest+3)*outer-3;
      if(bedAt){
        // Blend the flanks into the real triangulated bed. A fixed deep
        // skirt exposes the rectangular grid when the waterline falls.
        const u=(x-cx)/rx,v=(z-cz)/rz;
        const toe=Math.hypot(u,v)+.11*noise(.2*x,.31*z);
        const slope=smooth(.91,1.56,toe);
        const floor=bedAt(x,z)-level(z)-.37;
        h=crest+(floor-crest)*slope;
      }
      const k=vertices.length/3;
      vertices.push(x,level(z)+h,z);
      site.push(h,h*2,.85,noise(x*.3,z*.3));
      grain.push(.31,.61,.08,0);
      if(i>0&&j>0)indices.push(k-n-2,k-1,k-n-1,k-n-1,k-1,k);
    }
  }
  const geo=geometry(vertices,indices,site);
  geo.setAttribute('grain',new THREE.Float32BufferAttribute(grain,4));
  const mesh=new THREE.Mesh(geo,material);
  mesh.receiveShadow=true;
  mesh.name='Glacial islets';
  group.add(mesh);

  // The shelves overlap. Seat the roots on the uppermost drawn
  // triangle, including at the saddle between adjoining outcrops.
  const pos=geo.attributes.position;
  return function islandAt(x,z){
    let y=-Infinity;
    for(const {i0,x0,z0,n,m,dx,dz} of patches){
      const u=(x-x0)*dx,v=(z-z0)*dz;
      if(u<0||u>n||v<0||v>m)continue;
      const j=min(Math.floor(v),m-1),i=min(Math.floor(u),n-1);
      const row=i0+j*(n+1)+i;
      const a=u-i,b=v-j;
      const left=pos.getY(row+n+1),right=pos.getY(row+1);
      const corner=a+b>1?row+n+1:row;
      y=max(y,b*left+(1-b)*right+(a+b-1)*(pos.getY(corner+1)-pos.getY(corner)));
    }
    return y;
  };
}

// Reuse the welded topology. Each boulder gets its own fracture planes,
// roundness, and surface displacement. No per-stone transform or draw call.
function ico(detail) {
  const base = new THREE.IcosahedronGeometry(1,detail);
  const pos = base.getAttribute('position').array;
  const points=[],indices=[],ids=new Map();
  for(let i=0; i<pos.length; i+=3){
    const key = [0,1,2].map(d=>Math.round(pos[i+d]*1e5)).join(',');
    if(!ids.has(key)){
      ids.set(key,points.length);
      points.push([pos[i],pos[i+1],pos[i+2]]);
    }
    indices.push(ids.get(key));
  }
  base.dispose();
  return {points, indices};
}

// Bake neighbouring boulder contacts once, using oriented ellipsoids for
// the projected volume of each obstruction. The same occlusion darkens wet
// reflections and diffuse light in seams between the rocks.
function contactShading(batches, obstacles) {
  const bins=new Map();
  for(const o of obstacles) {
    const r=max(o.rx,o.rz)*1.25+.5;
    const a=1/(o.rx*o.rx), b=1/(o.rz*o.rz);
    const obstacle={
      ...o, xx:a*o.ca*o.ca+b*o.sa*o.sa, zz:b*o.ca*o.ca+a*o.sa*o.sa,
      xz:2*(b-a)*o.sa*o.ca, yy:1/(o.ry*o.ry)
    };
    for(let j=Math.floor((o.z-r)/6); j<=Math.floor((o.z+r)/6);j++) {
      for(let i=Math.floor((o.x-r)/6); i<=Math.floor((o.x+r)/6);i++) {
        const key=256*j+i;
        if(!bins.has(key))bins.set(key,[]);
        bins.get(key).push(obstacle);
      }
    }
  }
  for(const {vertices,data} of batches.values()) {
    for(let k=0;k<vertices.length;k+=3) {
      const x=vertices[k], y=vertices[k+1], z=vertices[k+2];
      const nearby=bins.get(256*Math.floor(z/6)+Math.floor(x/6));
      if(!nearby) continue;
      let ao=1;
      for(const o of nearby) {
        if(o.vertices===vertices && k>=o.start && k<o.end)continue;
        const dx=x-o.x, dy=y-o.y, dz=z-o.z;
        const d=dx*dx*o.xx+dz*dz*o.zz+dy*dy*o.yy+dx*dz*o.xz;
        if(d<1.77)ao=min(ao,.34+.66*smooth(.77,1.77,d));
      }
      // The uncut ellipsoids overlap above the sloping eastern sheets.
      // Restore some open sky at their exposed rims, keeping the joint dark.
      if(y>12.5&&ao<1){
        const face=data[4*(k/3)+3];
        if(face>-1&&face<0)ao+=.8*(1-ao)*smooth(12.5,16.5,y);
      }
      data[4*(k/3)+2]*=ao;
    }
  }
}

function bevel(a,b,r) {
  const overlap=max(0,r-abs(a-b));
  return min(a,b)-overlap*overlap/(4*r);
}

// A loose stone translates as a single rigid piece. Retain the initial
// heights so a reset and repeated scour cycles do not accumulate drift.
function bindGravel(geo,anchors,grain){
  const {position,site}=geo.attributes;
  const first=anchors[0].start,end=anchors.at(-1).end;
  geo.userData.mobileBed={first,end,anchors};
  geo.boundingSphere.radius+=.7;
  position.setUsage(THREE.DynamicDrawUsage);
  site.setUsage(THREE.DynamicDrawUsage);
  // Skip large runs of static granite in the middle of the falls and
  // lake batches. Each remaining span uses one contiguous upload.
  const spans=[];
  for(const a of anchors){
    const previous=spans.at(-1);
    const sparse=a.burial||previous?.stones.at(-1).burial;
    if(!previous||a.start-previous.end>(sparse?480:1800))spans.push({first:a.start,stones:[]});
    const span=spans.at(-1);
    span.stones.push(a);
    span.end=a.end;
  }
  for(const span of spans){
    span.initial=new Float32Array(2*(span.end-span.first));
    for(let i=span.first;i<span.end;i++){
      span.initial[2*(i-span.first)]=position.getY(i);
      span.initial[2*(i-span.first)+1]=site.getX(i);
    }
  }
  return function refresh(exact){
    for(const span of spans)move(span,exact);
  };
  function move({first,end,initial,stones},exact){
    let from=end,to=first;
    for(const a of stones){
      const delta=a.t*grain.getW(a.left)+(1-a.t)*grain.getW(a.right)+
        a.u*(grain.getW(a.row+1)-grain.getW(a.row))+a.burial;
      const shift=abs(delta)<1e-6?0:min(delta,a.lift);
      if(shift===a.shift || (!exact&&shift!==0&&abs(shift-a.shift)<.0005))continue;
      a.shift=shift;
      from=min(from,a.start);
      to=max(to,a.end);
      for(let i=a.start;i<a.end;i++){
        position.setY(i,initial[2*(i-first)]+shift);
        site.setX(i,initial[2*(i-first)+1]+shift);
      }
    }
    if(from>=to)return;
    // A culled batch may already have an unconsumed upload. Keep a
    // single interval per span until Three actually draws that batch.
    for(const attribute of [position,site]){
      const stride=attribute.itemSize;
      const pending=attribute.updateRanges.find(r=>r.start>=first*stride&&r.start<end*stride);
      if(pending){
        const hi=max(pending.start+pending.count,to*stride);
        pending.start=min(pending.start,from*stride);
        pending.count=hi-pending.start;
      }else attribute.addUpdateRange(from*stride,(to-from)*stride);
      attribute.needsUpdate=true;
    }
  }
}

// Several stacked ledges beside the falls are split after the simulation
// creates the hydraulic obstacles. Bake a small conservative roof from the
// final triangles. Only solid rock contributes, never spray or falling water.
function fallsRoof(batches){
  const stride=305,rows=113; // quarter-metre nodes, x −40..36, z −50..−22
  const top=new Float32Array(stride*rows);
  for(const [key,{vertices:v,indices:t}] of batches){
    if(typeof key==='number'&&key!==-1)continue; // z −55..0 plus talus
    for(let i=0;i<t.length;i+=3){
      const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
      const z0=min(v[a+2],v[b+2],v[c+2]),z1=max(v[a+2],v[b+2],v[c+2]);
      if(z0> -21.5||z1< -50.5)continue;
      const y=max(v[a+1],v[b+1],v[c+1]);
      if(y<=0)continue;
      // Cover every cell touched by the triangle's projected bounds.
      // Expand by the lens radius, including the four interpolation nodes.
      const x0=max(0,Math.floor((min(v[a],v[b],v[c])+39.70)*4));
      const x1=min(stride-1,Math.ceil((max(v[a],v[b],v[c])+40.30)*4));
      const lo=max(0,Math.floor((z0+49.70)*4));
      const hi=min(rows-1,Math.ceil((z1+50.30)*4));
      for(let j=lo*stride;j<=hi*stride;j+=stride)
        for(let k=j+x0;k<=j+x1;k++)if(top[k]<y)top[k]=y;
    }
  }
  return function ledgeAt(x,z){
    const u=(x+40)*4,v=(z+50)*4;
    if(u<0||u>=stride-1||v<0||v>=rows-1)return 0;
    const i=(v|0)*stride+(u|0),s=u%1,t=v%1;
    return (1-t)*(top[i]*(1-s)+top[i+1]*s)
      +t*(top[i+stride]*(1-s)+top[i+stride+1]*s);
  };
}

function makeBoulders(group, material, low, surfaceAt, grain, sortGranite, contacts,deep=false) {
  const random=rand(3381);
  const shapes=[0,1,2,3,4,5].map(ico);
  const obstacles=[],apron=[];
  const batches=new Map();
  function add({x,y,z,rx,ry,rz,rot,spur=false,shelf=0,scree=false,chip=false,till=false,crown,loose=false,spall=false}, embankment=false) {
    const key=scree ? (x<0?'west':'east') : Math.floor(z/55);
    if(!batches.has(key))batches.set(key,{vertices:[],indices:[],data:[],anchors:[]});
    const {vertices,indices,data,anchors}=batches.get(key);
    const start=vertices.length/3;
    const large=rx>1 && z>-45 && z<26;
    const detail=spall ? 1 : scree ? Number(rx>1.71) :
      shelf?2:rx<.35?0:embankment||rx<.96?1:rx<2.2&&!large?2:rx<3.4?3:4;
    const remote= !large || z<-30;
    const close = !embankment && z>-6 && z<25 && rx>.35 &&
      abs(x-center(z))<width(z)+2;
    const simplify = low && remote && (!embankment || rx<.62);
    let resolution=close ? (rx>1 ? low?4:5 : low?2:3) : simplify ? max(0,detail-1):detail;
    // The shallow inlet is visible from below at stone level. Subdivide
    // only exposed stones along the dive path, especially the first bar.
    const bank=z>159&&z<187&&x>4&&x<17 ? width(z)-abs(x-center(z)) : 0;
    const inlet=bank>.45;
    if(inlet){
      const bar=z<167&&bank>2.5;
      const target=bar&&rx>.45 ? (low?2:4) : bar&&rx>.21 ? (low?1:3) :
        rx>.4 ? (low?1:2) : Number(rx>(low?.165:.112)||bar&&rx>.093);
      resolution=max(resolution,target);
    }
    // A diver approaches the other inlet banks at eye level too.
    // Restrict the extra facets to fixed outcrops near the swim corridor.
    if(!embankment&&!chip&&!scree&&!loose&&!till&&rx>.36&&z>165&&z<248&&
       abs(x-center(z))<min(36,width(z)+.45)){
      const extra=rx>.95?3:2;
      resolution=max(resolution,low?extra-1:extra);
    }
    // Round the exposed shoulders of loose stones in the swim corridor.
    if((loose||till)&&z>161&&z<248&&abs(x-center(z))<min(35,width(z)+.45)&&rx>.15){
      resolution=max(resolution,low?1:rx>.24?2:1);
    }
    // At eye height even a metre-wide rock fills much of the image.
    // Retain the fractures along the exposed rim in the slalom corridor.
    if(!low&&!embankment&&z>27&&z<145&&rx>.42&&y+ry>level(z)+.12&&abs(x-center(z))<width(z)*.93)
      resolution=max(resolution,rx>.69?3:2);
    // An exposed, small cap can sit well above the gravel in a scour
    // hole. A single vertical extrusion makes an artificial post here.
    // Resolve the joint below the cap separately on these eight outcrops.
    const flute=!embankment&&!chip&&!loose&&!scree&&!till&&z>=37&&z<=82&&
        abs(x-center(z))<width(z)-1.2&&y-ry-ground(x,z)>.16;
    if(flute)resolution=max(resolution,low?2:4);
    // At the cut, round the exposed shoulders of loose river stones.
    const cutStone=loose&&z> -3&&z<1.4&&abs(x-center(z)-width(z))<.84;
    if(cutStone&&!chip)resolution=max(resolution,rx>.14?2:1);
    const form=shapes[resolution];
    const wet = z>LIP-3 && z<TOE+2 && abs(x-center(FALL))<11;
    const ledge = z<-30 && z>-45 && rx>1.6 && abs(x-center(LIP))>8.7;
    const wall=ledge && !embankment && (x< -15 || x>8.5);
    const shoulder=wall&&x>0&&y>10&&ry>6.5;
    let rounded=shelf ? (scree?3.04:3.79) : till ? 2.82 : embankment ? 2.34 : (ledge?3.94:2.24)+random()*(ledge?1.18:1.45);
    const tiltX=.82*(random()-.5), tiltZ=.76*(random()-.5);
    const sa=sin(rot),ca=cos(rot);
    const phase=random()*TAU;
    const fragment=.53+.45*random();
    const value=(.55+.62*random())*(shelf?1.33:till?1.91:ledge?.74:1.);
    const tint=random(),moss=random();
    // A windrow of small stones at the lake margin. Seat their caps on
    // the rendered terrace. The buried foot can be exposed by scour.
    const shingle=z>=165&&z<212&&rx<.46&&abs(abs(x-center(z))-width(z))<5;
    if(shingle)y=min(y,surfaceAt(x,z)-.23*ry);
    const pebble=inlet&&embankment&&rx<.4;
    const seat=pebble||cutStone?surfaceAt(x,z):0;
    if(cutStone){
      rounded=2.11+.49*tint;
      rx*=.54;
      rz*=.37+.19*fragment;
      ry=.32*ry+.052*rx;
      y=seat-(chip?.33:.59)*ry;
      if(!chip&&rx>.059)apron.push({x,z,rx,rz});
      // The visible rim lies just downhill from the buried centre.
      contacts.push([x-.28*rx,z+.21*rz,.76*rx+.016,1.16*rz+.015,chip?.30:.5]);
    }
    // Use the worn inlet profile on the exposed slalom caps. A sharp
    // joint otherwise makes a diamond at eye level beside the paddler.
    const worn=inlet||(flute&&y+ry>level(z)+.12);
    if(worn)rounded=1.97+.29*tint;
    if(pebble)y=seat-.34*ry;
    if(deep&&z>181&&z<257&&!till&&!scree&&y+ry<level(z)+.03)
      y=min(y,surfaceAt(x,z)-.18*ry);
    for(const [a,b,c] of form.points) {
      let d=1/pow(pow(abs(a),rounded)+pow(abs(b),rounded)+pow(abs(c),rounded),1/rounded);
      const block=noise(3.7*(a+b)+phase,5.4*c);
      const weathering=.086*sin(4.1*a-2.3*b+phase)*cos(5.8*c-phase)+.087*block;
      d*=1+(worn?.47:1)*weathering;
      // Joint planes and exfoliation: split the tops in two directions.
      // Keeping the cuts in object space gives each erratic a different rake.
      const cut=a*.72+b*.58+c*.39;
      d=spur?d:worn?bevel(d,(.89+.14*tint)/max(.1,cut),.12):min(d,(.78+.19*tint)/max(.1,cut));
      const sx=(a+.68*b*tiltX)*d;
      const sz=(c+.66*b*tiltZ)*d;
      const lateral=sx*ca+sz*sa;
      const sy=shelf ? bevel(bevel(b*d,.76+shelf*lateral+.17*sz,.076),.96+.62*sz-.11*sx,.052) :
        worn ? bevel(b*d,.79+.14*tint+.37*tiltX*sx+.45*tiltZ*sz,.23) :
        spur ? bevel(b*d,.771+.04*lateral+.018*sz,.07) :
        ledge ? bevel(bevel(b*d,fragment+.43*lateral-.32*sz,.095),1.12-.56*sx+.26*sz,.065) :
          bevel(bevel(b*d,fragment+tiltX*sx+tiltZ*c+.076*block,.137),1.09+.67*sz-.31*sx,.11);
      let wx=x+sx*rx*ca+sz*rz*sa+(ledge?-.34*sy*ry:0);
      let wz=z+sz*rz*ca-sx*rx*sa+(ledge?-.22*sy*ry:0);
      // Seat any detached erratic in the bed. Preserve its waterline footprint.
      if(inlet&&!embankment){
        // Round the lower shoulder beneath the wet line. Keep the
        // location and hydraulic dimensions of the emergent rock.
        const taper=.13*smooth(.07,.87,-sy);
        wx+=(x-wx)*taper;
        wz+=(z-wz)*taper;
      }
      const base=scree||till||shingle||inlet||cutStone||(deep&&wz>181&&wz<301)?surfaceAt(wx,wz):ground(wx,wz);
      const foundation=sy<0 && !chip && !cutStone ? max(0,y-ry-base+.43) : 0;
      // Rockfall partly embeds in the slope. Keep a fractured upper edge
      // but let the downhill face follow the actual inclination of the bed.
      let wy=scree ? bevel(y,base+.13*ry,.24*ry)+sy*ry :
        y+sy*ry-foundation*(inlet?smooth(.26,.94,-sy):smooth(0,.72,-sy));
      // Let loose cobbles follow part of the local slope. Leave enough
      // buried stone to stay anchored as the surrounding sand erodes.
      if(pebble)wy=min(wy+.52*(base-seat),level(wz)-.14,base+.15);
      if(cutStone)wy+=.56*(base-seat);
      let shade=1,spallFace=0;
      if(flute){
        // Open the foot of a block towards the bed. Fracture the
        // downstream shoulder, leaving the hydraulic throat at the top.
        const dip=level(wz)-wy;
        const foot=smooth(.11,.69,dip)*smooth(.01,.37,-sy);
        const facet=cos(4.7*sx+1.5*sz+phase)*sin(3.13*sy+2.61*sz+phase);
        const spread=foot*clamp(.56+.24*facet+.17*block,.19,.81);
        const ax=(wx-x)*ca-(wz-z)*sa, az=(wz-z)*ca+(wx-x)*sa;
        const along=ax*(1+spread)+.064*foot*(.78*facet+.37*tint);
        const cross=az*(1+.79*spread)-.038*foot*(.61*facet+.6*block);
        // Stay inside the oriented swim barrier, including the room
        // around its lens. No camera or boat collision geometry changes.
        const scale=1/max(1,Math.hypot(along/(1.2*rx+.137),cross/(1.2*rz+.137)));
        wx=x+scale*(along*ca+cross*sa);
        wz=z+scale*(cross*ca-along*sa);
        wy+=foot*(.051*facet+.042*block);
        // Carry the lighter granite of the joint up to a worn crown.
        shade=1+(worn?1:smooth(.07,.4,dip))*(.76+.31*facet);
      }
      if(wall) {
        // Two joint families cut across neighbouring blocks. Keep their
        // feet and the ledges that support the individual jets unchanged.
        const outer=x>0 ? smooth(4.7,6.4,wx) : smooth(11,14,-wx);
        const exposed=outer*smooth(-38.4,-33.7,wz)*smooth(1.35,3.35,wy);
        const rift=wx+.24*wy+.13*(wz+31)-(x>0?8.27:-15.6);
        const seam=wy-.33*wx+.14*(wz+32)-(x>0?1.52:13.85);
        const crack=1.-smooth(.08,1.13,abs(rift+.23*block));
        const lip=1.-smooth(.04,.93,abs(seam+.26*block));
        const recess=exposed*(.94*crack+.49*lip+.16*block);
        const rake=(.23*tiltZ*sz+.32*tiltX*lateral)*ry*smooth(.12,.63,sy);
        wx+=Math.sign(x)*recess*.26;
        wz-=recess;
        wy+=exposed*rake-recess*.57;
        shade=1.+exposed*(.24*smooth(-.32,.66,sy)-.55*crack-.24*lip);
      }
      if(shoulder){
        // Three overlapping eastern sheets. The front edge is worn down,
        // the middle breaks back at a joint and the rear dips into the trees.
        const strike=wx+.16*(wz+36);
        const cut=x<9 ? .15+.92*smooth(3.74,2.1,strike)+.93*smooth(4.28,6.6,strike)+.22*block :
          x<12 ? .02+1.05*smooth(5.84,3.72,strike)+.61*max(0,strike-6.15) :
                 .11+1.1*smooth(7.9,6.6,strike)+1.37*smooth(9.05,11.73,strike)+.29*block;
        const rim=smooth(-42.5,-39.9,wz)*smooth(x>12?14:11.6,x>12?11:8.6,wx);
        // Leave every triangle at or below the peak jet envelope in place.
        wy-=clamp(.65*(wy-15.85),0,1)*rim*clamp(cut,0,1.16);
        // A fresh break exposes grey granite across the older iron stains.
        const split=wy-.34*wx+.18*(wz+34)-10.84+.2*block;
        const seam=1-smooth(.06,1.25,abs(split));
        spallFace=smooth(6.35,11.6,wy)*(.63+.12*block-.19*seam);
        shade*=1+spallFace*(.44-1.26*seam);
      }
      if(crown){
        // Four exposed blocks broke along different joints. Keep the
        // fractures above the plunge pool and clear of the western chute.
        const [height,dip,rake,step=0]=crown;
        const fracture=height+dip*(wx-x)+rake*(wz-z)+.21*block
          -step*smooth(.62,1.17,wx-x);
        const exposed=smooth(3.4,4.75,wy)*(x<0?smooth(-11.91,-12.23,wx):1);
        wy+=exposed*(bevel(wy,fracture,.32)-wy);
      }
      if(till) {
        // Follow the local triangular surface. The cap also clears the
        // wave troughs and the camera's analytical bed clearance.
        wy=min(base+(sy-.19)*ry,level(wz)-.54,ground(wx,wz)+.132);
      }
      const water=wet ? max(level(z)+.33, level(wz)+.22):level(wz);
      vertices.push(wx,wy,wz);
      const rise=till ? (wy-base)*.67/ry : wy-base;
      const occlusion=(.51+.49*smooth(-.59,.29,sy))*(.49+.51*smooth(-.02,pebble?.52*ry:cutStone?.82*ry:shingle?.83*ry:.38,rise));
      // Pale adjacent sand fills the tiny crevices with reflected light.
      if(shingle)shade=1.12+.12*tint;
      if(pebble)shade=1.21+.13*tint;
      if(cutStone)shade=1.19+.36*tint;
      data.push(wy-water,ledge?tint*.65:cutStone?.67+.33*tint:tint,value*occlusion*shade,ledge?spallFace-1:moss);
    }
    for(const i of form.indices)indices.push(start+i);
    // Only transported rubble and the flakes on the moraine are free.
    // The end triangles interpolate between the last wet row and the
    // static valley beyond it. Include stones straddling those two rows.
    const nearChannel=z>=ZMIN-2&&z<=ZMAX+2;
    if(cutStone||(loose||till)&&nearChannel&&abs(x-center(z))<width(z)+.34){
      // Heavier till settles with scour, then gets buried by deposition.
      // Its original crest is also the safe limit below the propeller.
      const a={x,z,start,end:vertices.length/3,shift:0,lift:till?0:.48,burial:0};
      surfaceAt(x,z,a);
      anchors.push(a);
    }else if(!loose&&!scree&&!chip&&nearChannel&&abs(x-center(z))<width(z)+rx){
      // Hydraulic outcrops remain fixed. Extend just the buried foundation
      // if local scour would cut through its final 4 cm of cover.
      let deepest=0;
      for(let i=start*3;i<vertices.length&&deepest<.7;i+=3){
        deepest=max(deepest,surfaceAt(vertices[i],vertices[i+2])-vertices[i+1]);
      }
      if(deepest>.055&&deepest<.7)for(let i=start;i<vertices.length/3;i++){
        const x=vertices[3*i],z=vertices[3*i+2];
        const depth=surfaceAt(x,z)-vertices[3*i+1];
        if(depth<deepest*.8)continue;
        const a={x,z,start:i,end:i+1,shift:0,lift:0,burial:depth-.04};
        surfaceAt(x,z,a);
        anchors.push(a);
      }
    }
    if(rx>.33)obstacles.push({vertices,start:start*3,end:vertices.length,x,y,z,rx,ry,rz,ca,sa});
  }
  for(const r of rocks)add(r);

  // Laterally jointed blocks under the unsupported curtains of the falls.
  for(const [dx,y,z,rx,ry,rz] of [
    [-8.6,5.5,-37.9,2.3,6.2,2.9],[-9.3,3.2,-35.7,2.5,4.7,2.7],
    [-7.6,3.8,-37.3,1.5,4.6,2.5],[8.6,5.4,-37.8,2.5,6.3,2.3],
    [9.8,3.5,-35.7,2.6,4.1,2.7],[7.7,2.3,-35.7,1.9,3.6,1.8],
    [2.9,5.4,-37.6,1.5,5.8,2.1],[4.97,3.4,-35.42,2.42,4.12,1.72],
    [7.22,1.45,-33.8,1.35,2.6,1.7],
    [-3.9,3.4,-37.3,1.7,5.4,2.6],
  ])add({x:center(LIP)+dx,y,z,rx,ry,rz,rot:.1+random()*.27,spur:dx===4.97});

  // Slabs spalled from the hanging valley. Offset the joints so the top of
  // the sill breaks into stepped, irregular ledges instead of a single wall.
  for(const [x,y,z,rx,ry,rz,rot,crown] of [
    [-23,14.1,-36.8,6.2,7.6,4.9,-.38],[-23,8.1,-33.9,5.4,5.7,3.6,.23],
    [-19,11.9,-34.7,3.9,6.5,3.2,.48],[-17,8.4,-34.1,3.5,3.7,3.5,.12,[9.32,-.22,.16,.46]],
    [-14,2.9,-32.3,4.3,4.2,3.2,.23,[5.32,-.17,-.05,.38]],[-27,13,-35.2,4.3,6.4,3.4,.3],
    [-28,10,-32.6,4.2,3.5,3.7,.45],[-30.4,17,-37.2,4.6,8,3.6,.31],
    [-12.2,7.5,-35,1.7,3.9,2.6,.22,[8.67,.26,-.19]],[13.2,8,-33.8,3.3,3.8,2.9,.28],
    [9.7,9.4,-34.2,2.1,3.7,3.1,-.24,[10.92,.42,.06]],[10.1,5.5,-32.5,2.3,2.4,3,-.14]
  ]) add({x,y,z,rx,ry,rz,rot,crown});

  // The original granite and the stepped wall at the falls hide
  // much of the bed and forest. Stop before the loose gravel.
  const sillKey=Math.floor(FALL/55),sillEnd=batches.get(sillKey).indices.length;
  // Gravel lenses, cobbles and rubble at the feet of larger erratics.
  for(let i=0;i<(low?142:252);i++) {
    const z0=random()<.56?-34+random()*112:ZMIN+random()*(ZMAX-ZMIN);
    const side=random()<.5?-1:1;
    const shore=random()<.54;
    const edge0=shore?random()*random()*5.6-.2 : -.71-random()*2.6;
    for(let j=0;j<6;j++) {
      const z=z0+(random()-.5)*4;
      const x=center(z)+side*(width(z)+edge0+(random()-.5)*2);
      const r=.062+(shore?.22:.31)*random()**2;
      const y=min(ground(x,z)-.024,shore?Infinity:level(z)-r*1.17);
      add({x,y,z,rx:1.11*r,ry:(.55+.48*random())*r,rz:r,rot:random()*PI,loose:true},true);
    }
  }
  // Weathered shelves with a consistent dip along the same island. Leave
  // channels of open water between the ledges and the smaller low reef.
  for(const [x,z,height,rx,ry,rz,rot,shelf] of [
    [27.4,261.2,1.22,4.81,3.22,3.16,.23,.47],
    [31.9,262.2,.69,4.63,2.35,3.35,.46,.43],
    [33.7,259.4,-.09,4.97,1.42,1.72,.56,.39],
    [23.,262.1,.39,4.6,2.18,2.7,.16,.55],
    [17.7,264.5,.65,4.54,2.86,1.82,.05,.49],
    [13.,263.6,.02,3.67,1.73,1.43,.26,.39],
    [8.8,263.5,-.24,2.9,.87,1.18,-.3,.48],
    [-25.3,264.7,.38,4.54,2.65,2.46,-.48,-.21],
    [-29.4,264.1,1.17,3.61,4.25,3.56,-.31,-.33],
    [-30.6,260.9,.23,3.71,2.04,1.5,-.29,-.37],
    [-36.3,261.6,.32,5.64,2.71,2.86,-.26,-.4],
    [-43.3,258.3,-.31,7.64,1.42,2.43,-.29,-.31],
    [48.7,264.9,.38,6.31,2.28,3.91,.7,.31],
    [54.,261.4,-.07,5.48,2.11,2.42,.67,.21],
    [57.8,258.7,.38,4.63,2.92,2.62,.48,.32],
    [29.3,258.5,.6,2.48,2.36,1.8,.41,.63],
    [24.8,258.8,.45,2.97,2.14,1.34,.52,.47],
    [21.4,262.6,.82,3.38,3.05,2.54,.32,.68],
    [-29.2,260.8,.52,2.51,3.15,1.71,-.23,-.36],
    [-4.3,300.4,.7,6.8,3.45,4.9,.22,.11],
    [6.6,291.4,-.2,6.1,2.61,4.4,.49,.61],
    [-23.1,292.1,.03,6.37,2.74,4.24,.48,-.29],
  ]) add({x,z,y:level(z)+height,rx,ry,rz,rot,shelf},true);

  for(const [x,z,rx,rz] of islets) {
    for(let i=0;i<Math.ceil(rx*1.77);i++) {
      const angle=random()*TAU;
      const d=.96+.55*random();
      const w=.27+(rx<5?.62:1.47)*random()**1.74;
      const sx=x+sin(angle)*rx*d,sz=z+cos(angle)*rz*d;
      add({x:sx,y:level(sz)+max(-.48,isletHeight(sx,sz))-.31*w,z:sz,
        rx:1.19*w,ry:.91*w,rz:w,rot:random()*PI},true);
    }
  }
  // Stranded granite erratics rise through the wood and pine needles.
  for(const [side,z0,r] of [[-1,174.6,.7],[-1,178.2,1.1],[1,167.2,.59],[1,237.5,2.65]]) {
    for(let i=0;i<11;i++) {
      const w=i<2 ? r*(1.-.34*i) : .08+.39*r*random();
      const z=z0+(random()-.5)*(i<2?1.5:5.63)*r;
      const x=center(z)+side*(width(z)+w*(i<2?.62:1.4*random())-.12);
      add({x,y:ground(x,z)-.05*w,z,rx:w,ry:w*(.48+.62*random()),rz:w*.72,rot:random()*PI},true);
    }
  }
  // More variation around the sunlit shelf at the outlet.
  for(let i=0;i<49;i++){
    const z0=165+random()**1.43*53, side=i%3===0?-1:1;
    const offset=.3+random()**2*min(16,width(z0)*.7);
    for(let j=0;j<5;j++) {
      const z=z0+(random()-.5)*2.7;
      const x=center(z)+side*(width(z)-offset+(random()-.5)*1.32);
      const w=.059+random()**2*.27;
      const y=ground(x,z)-w*.19;
      if(level(z)-y>1.46)continue;
      add({x,y:min(y,level(z)-w*.8-.155),z,rx:w,ry:w*.64,rz:1.26*w,rot:random()*PI,loose:true},true);
    }
  }
  // Loose, fractured rubble accumulates at the bases of the jointed walls.
  const toes=[
    [[-18.4,-28.8,.94],[-17.5,-27.68,.51],[-16.7,-27.67,.27],[-14.1,-27.98,.86],[-13.5,-28.5,.23]],
    [[6.63,-27.9,.78],[6.12,-27.5,.28],[7.1,-27.1,.56],[7.74,-26.7,.27],[7.95,-26.3,.26]],
  ];
  for(const side of [-1,1])for(let i=0;i<57;i++) {
    let z=-32.1+random()*6.4;
    let x=center(z)+side*width(z)*(.77+.48*random());
    let size=.19+1.17*random()**2;
    const toe=toes[side>0?1:0][i];
    if(toe)[x,z,size]=toe;
    const y=max(ground(x,z),level(z)-(toe ? .21*size : .68));
    add({x,y,z,rx:1.21*size,ry:size*.76,rz:.79*size,rot:random()*2.4},true);
  }
  // Small gravel lobes interrupt the straight wet/dry boundary of the bars.
  for(const [side,start,end] of [[-1,170,183],[1,163,175],[1,-7,6],[-1,-9,0]]) {
    for(let i=0;i<12;i++) {
      const z0=start+random()*(end-start);
      const margin=(random()-.48)*.84;
      for(let j=0;j<4;j++) {
        const z=z0+(random()-.5)*1.45;
        const x=center(z)+side*(width(z)+margin+(random()-.5)*.6);
        const r=.059+.176*random()**2;
        add({x,y:ground(x,z)-.018,z,rx:r,ry:.67*r,rz:1.28*r,rot:random()*PI,loose:true},true);
      }
    }
  }
  // Exfoliated slabs lie across the grade, with a fan of smaller fragments
  // below them. Place them on the actual coarse terrain triangles. Group
  // each valley wall separately so its bounds don't inflate river batches.
  const scatter=rand(74812);
  for(const [cx,cz,size,drift] of [
    [-76,8,4.4,.27],[-72,-15,4.4,-.38],[-79,-26,3.9,.41],
    [-58,-34,4.2,.47],[38,-38,4.7,-.34],[57,-9,4.8,.88],
    [62,3,3.6,-.33],[68,9,4.7,.65],[54,14,3.2,-.85],
    [51,-25,2.5,-.62],[45,-3,2.6,-.61],[-68,22,3.4,-.52],
  ]){
    for(let i=0;i<(low?11:17);i++){
      const distance=i<2?i*.32:scatter()**.65*3.5;
      const x=cx-Math.sign(cx)*distance*size;
      const z=cz+size*((scatter()-.5)*(1.12+distance)+distance*drift);
      if(abs(x-center(z))-width(z)<19)continue;
      const r=size*(i<2 ? 1-.36*i : (.057+.31*scatter()**2)*(1-.11*distance));
      const y=surfaceAt(x,z)-.19*r;
      if(y<level(z)+4)continue;
      add({x,y,z,rx:r,ry:r*(.57+.52*scatter()),rz:r*(.81+.84*scatter()),
        rot:drift+.73*(scatter()-.5),shelf:i<3?Math.sign(cx)*.32:0,scree:true},true);
    }
  }
  // Four low spalls step down from the exposed western islet. Anchor the
  // smaller fragments to vertices of each new slab, well above the deep
  // lake bed. Keep these in the existing lake batch and off the boat route.
  for(const [x,z,h,rx,ry,rz,rot,shelf] of [
    [-22.8,263.1,-.14,1.52,.61,1.09,-.52,-.31],
    [-26.7,260.92,.19,2.15,1.01,1.13,-.76,-.43],
    [-32.3,258.9,-.05,1.61,.74,1.28,-.21,-.28],
    [-39.2,257.2,-.13,2.44,.66,1.31,-.4,-.49],
  ]) {
    const {vertices}=batches.get(Math.floor(z/55));
    const start=vertices.length;
    add({x,z,y:level(z)+h,rx,ry,rz,rot,shelf},true);
    const end=vertices.length;
    let count=low?2:5;
    for(let k=start;k<end && count;k+=3) {
      const px=vertices[k],py=vertices[k+1],pz=vertices[k+2];
      if(pz>z-.21 || py<level(pz)-.035 || py>level(pz)+.43)continue;
      const r=.088+.18*scatter();
      add({x:px,y:py,z:pz,rx:1.22*r,ry:r*.69,rz:r,rot:rot+scatter()*.88,chip:true},true);
      count--;
    }
  }
  // Angular fragments of the old crest project through the finer sand.
  // Seat them on the actual triangles. Keep them below the propeller,
  // diving camera and the troughs of the surface waves.
  const till=rand(34161);
  for(const [cx,cz,r,axis] of [[-18,235.2,1.04,.73],[-11.8,229.9,.62,-.12],
      [-6.6,237.3,.83,.44],[-2.2,233.8,.53,1.24],[4.6,226.9,.7,-.27],
      [10,228.2,.59,.31],[7.8,235.5,.91,1.02]]){
    for(let i=0;i<10;i++){
      // Paired flakes are split along the same joint. The smaller chips
      // fan out downslope, with increasingly irregular orientations.
      const flake=i===1 && r>.68;
      const along=!i ? 0 : flake ? .18 : r*(.58+2.63*till()**.84);
      const across=!i ? 0 : flake ? .77*r : (till()-.5)*(1.28*r+.58*along);
      const x=cx+along*cos(axis)+across*sin(axis),z=cz-along*sin(axis)+across*cos(axis);
      const w=!i ? r : flake ? .49*r : r*(.092+.225*till()**2);
      const h=min(.205,.49*w),length=w*(flake ? .43 : .4+.43*till());
      const rot=axis+(i&&!flake?(till()-.5)*1.82:0);
      if(!low||i<5)add({x,y:surfaceAt(x,z),z,rx:w,ry:h,rz:length,rot,till:true,chip:true},true);
    }
  }
  // A fractured bank on the outside of the first bend. Keep all centres
  // on dry land, away from the fallen limb just upstream.
  for(const [z,d,rx,ry,rz,rot,dip] of [
    [62.93,.69,.77,.59,1.01,.44,-.26],
    [63.83,.36,.45,.32,.56,.59,-.2],
    [62.16,.37,.46,.39,.55,-.12,.32],
    [62.46,.12,.23,.21,.26,.31,.27],
    [63.52,.16,.18,.19,.32,.40,-.20],
    [58.02,.66,.68,.42,.91,.22,.21],
    [58.69,.42,.44,.32,.57,.36,-.20],
    [57.61,.55,.39,.31,.61,-.18,.23],
  ]) {
    const x=center(z)+width(z)+d;
    add({x,y:surfaceAt(x,z)-.12*ry,z,rx,ry,rz,rot,shelf:dip},true);
  }
  // A few smaller fragments weather out of the same lens. Append them
  // after the main scatter to leave the other reaches unchanged.
  for(const {x,z,rx,rz} of apron){
    for(let j=0;j<5;j++){
      const angle=1.47*j+random(),r=.024+.063*random()**2;
      const u=x+cos(angle)*(rx+r)*1.28,v=z+sin(angle)*(rz+r)*1.28;
      if(abs(u-center(v)-width(v))>.72||v< -2.99||v>1.39)continue;
      add({x:u,z:v,rx:r,ry:r*.87,rz:r*.81,rot:angle,loose:true,chip:true},true);
    }
  }
  // A few small slabs exfoliated from the end of the main outcrop.
  // Continue its dipping joints down to the partially submerged toe.
  for(const [x,z,y,rx,ry,rz,rot,shelf] of [
    [14.73,269.86,1.29,2.16,1.07,1.44,.37,.43],
    [12.7,268.31,.61,1.15,.66,.89,.04,.41],
    [11.91,267.06,.17,1.53,.66,.5,.42,.56],
    [13.74,262.19,.02,1.14,.66,.87,.48,.45],
    [14.78,262.41,.29,.72,.55,.51,.23,.28],
    [16.11,262.15,-.06,.94,.42,.56,.23,.56],
    [19.24,261.48,-.11,1.65,.75,.92,.27,.27],
  ])add({x,z,y:level(z)+y,rx,ry,rz,rot,shelf,spall:true},true);
  contactShading(batches,obstacles);
  const mobile=[];
  let sillDepth;
  for(const [key,{vertices,indices,data,anchors}] of batches){
    const upland=typeof key==='string';
    const rocksMesh=new THREE.Mesh(geometry(vertices,indices,data),material);
    if(anchors.length)mobile.push(bindGravel(rocksMesh.geometry,anchors,grain));
    // Keep the complete sill batch in construction order. Its depth-only
    // child shares the index buffer and draws only the ledges at its start.
    if(!upland&&key!==sillKey)rocksMesh.geometry.userData.rockBar=sortGranite;
    rocksMesh.name=upland?'Granite talus':'Granite erratics and cobble bars';
    rocksMesh.castShadow=!upland;
    rocksMesh.receiveShadow=true;
    group.add(rocksMesh);
    if(key===sillKey){
      // One depth-only draw in front of the shaded geometry. Share
      // both buffers and the moving foundation with the visible wall.
      // Separate draw ranges leave picking and shadow casts untouched.
      const source=rocksMesh.geometry,cover=new THREE.BufferGeometry();
      cover.setAttribute('position',source.attributes.position);
      cover.setIndex(source.index);
      cover.setDrawRange(0,sillEnd);
      cover.boundingSphere=source.boundingSphere;
      cover.userData.mobileBed=source.userData.mobileBed;
      sillDepth=new THREE.Mesh(cover,new THREE.MeshBasicMaterial({colorWrite:false,fog:false}));
      sillDepth.name='Sill depth';
      sillDepth.renderOrder=-2;
      sillDepth.raycast=()=>{};
      rocksMesh.add(sillDepth);
      installSpanCulling(rocksMesh);
    }
  }
  return {sillDepth,ledgeAt:fallsRoof(batches),refreshGravel(exact){for(const refresh of mobile)refresh(exact);}};
}

// Stranded pine trunks have a root fan upstream, snapped branch stubs and a
// wet tip in the shallows. Sweep tapered rings through the centreline; store
// distance and azimuth for the bark texture so the fibres follow each branch.
function makeDriftwood(group,material,bed,low) {
  const vertices=[],indices=[],data=[];
  const point=(x,y,z)=>new THREE.Vector3(x,y,z);
  const random=rand(54331);

  // Parallel transport keeps the lobed cross section stable around bends.
  // Grain coordinates follow arc length and the local radius at the base.
  function timber(path,r0,r1,sides=5,trunk=false,inlet=false) {
    const start=vertices.length/3, phase=random()*TAU;
    const axis=path[1].clone().sub(path[0]).normalize();
    const side=point(0,1,0).cross(axis).normalize(),up=point(0,0,0);
    const last=path.length-1,scale=.74/(r0+.018);
    const tone=.85+.33*random();
    let distance=0;
    for(let j=0;j<=last;j++) {
      const p=path[j],t=j/last;
      if(j)distance+=p.distanceTo(path[j-1]);
      axis.subVectors(path[j+1]||p,path[j-1]||p).normalize();
      side.addScaledVector(axis,-side.dot(axis)).normalize();
      up.crossVectors(axis,side).normalize();
      // Butt swell, branch sockets and a splintered fracture at the tip.
      const base=r1+(r0-r1)*(1-t)*(1-(trunk ? .33 : .64)*t);
      const neck=trunk ? (j===0 ? 1.19 : j===1 ? .98 : .96+.148*sin(phase+18*t)) :
        j===1 ? 1.29 : j===2 ? 1.08 : 1;
      const twist=.027*sin(phase+5*t)+.016*cos(phase+16*t);
      const collar=trunk ? 1 : j===0 ? .5 : j===1 ? .78 : 1;
      for(let i=0;i<=sides;i++) {
        const f=i/sides,a=TAU*f;
        const grain=3*a+phase+1.27*t;
        // Flare the inlet trunk into the two forks and bend the grain with it.
        const shoulder=inlet && (j===3||j===5) ?
          max(0,cos(a-(j===3 ? 2.49 : 1.97))) : 0;
        const knot=shoulder*shoulder;
        const r=base*neck*(1+.23*knot)*(1+.17*sin(grain)+.085*cos(5*a+phase-3*t)+.08*sin(23*t-a));
        const q=p.clone().addScaledVector(side,r*sin(a)).addScaledVector(up,-r*.91*cos(a));
        const split=sin(4*a+phase)*.74+cos(a+phase)*.36;
        if(j===0||j===last)q.addScaledVector(axis,r*split*(trunk ? 1.16 : j===0 ? .39 : .85));
        const k=vertices.length/3;
        vertices.push(q.x,q.y,q.z);
        data.push(q.y-level(q.z),phase+distance*scale+.12*sin(grain)-.27*knot,
          f+twist+.065*phase+.027*knot,tone*collar*(1-.38*cos(a)+.20*sin(grain)));
        if(i&&j)indices.push(k-sides-2,k-sides-1,k-1,k-1,k-sides-1,k);
      }
    }
    const end=start+last*(sides+1);
    for(let i=1;i<sides-1;i++)indices.push(start,start+i+1,start+i);
    // Let the grain end on a ragged, freshly exposed face. Duplicate
    // only wider tips so the end normal stays separate from the bark.
    let rim=end;
    if(r1>.018&&!low){
      rim=vertices.length/3;
      for(let i=0;i<sides;i++){
        const j=end+i,a=TAU*i/sides;
        vertices.push(vertices[3*j],vertices[3*j+1],vertices[3*j+2]);
        data.push(data[4*j],phase+.64*cos(a),phase*.1+.083*sin(a),
          tone*(1.41+.29*cos(3*a+phase)));
      }
    }
    for(let i=1;i<sides-1;i++)indices.push(rim,rim+i,rim+i+1);
  }

  function seat(z,side,d,r,tip=false) {
    const x=center(z)+side*(width(z)+d);
    // One end wedges in gravel. The broken end continues into the water.
    return point(x,max(level(z)-(tip ? .79 : .27)*r,bed(x,z)+(tip ? .3 : .56)*r),z);
  }

  // Channel side, root station, reach, radius, bank setback and arch.
  for(const [side,z,reach,r,setback=0,arch=0] of [
    [-1,-98.6,3.65,.13],[1,-13,2.8,.08],[-1,-1.9,3.38,.14,.18,.048],
    [-1,47.8,3.1,.11],[1,59.96,2.84,.099],[-1,111,2.56,.074],
    [-1,172.63,3.53,.112],[1,175.4,2.42,.142],[-1,188,2.78,.116]
  ]) {
    const inlet=z===172.63;
    const root=seat(z,side,.28+setback+.35*random(),r);
    const end=seat(z+reach,side,-.7-.38*random(),r,true);
    const axis=end.clone().sub(root).normalize(),across=point(axis.z,0,-axis.x).normalize();
    const path=[],phase=TAU*random();
    for(let i=0;i<=10;i++) {
      const t=i*.1;
      const bend=sin(t*PI);
      const p=root.clone().lerp(end,t).addScaledVector(across,
        bend*r*(1.5*sin(phase)+.46*sin(9*t+phase))+.16*r*sin(19*t+phase));
      p.y=max(bed(p.x,p.z)+r*(.51-.26*t),
        p.y+r*(.31*bend+.27*sin(8*t+phase)+.09*sin(19*t-phase)));
      // A slightly arched bole bridges the loose stones below the falls.
      p.y+=arch*bend;
      path.push(p);
    }
    // Thread between the inlet stones. Each pair is the transverse
    // position and height above mean lake level, in metres.
    if(inlet){
      for(const [i,[x,h]] of [[-6.941,.178],[-6.766,.198],[-6.581,.204],
        [-6.347,.214],[-6.25,.177],[-6.21,.112],[-6.142,.066],
        [-6.055,.047],[-5.917,.029],[-5.788,-.052],[-5.728,-.129]].entries()){
        const p=path[i];
        p.set(x,level(p.z)+h,p.z);
      }
    }
    timber(path,1.27*r,.59*r,low ? 7 : 9,true,inlet);

    // Coarse roots leave a wide, broken fan where the trunk is embedded.
    const foot=path[0];
    for(let i=0;i<5;i++){
      const angle=i*2.4+phase;
      const outward=across.clone().multiplyScalar(cos(angle));
      outward.y=.78*sin(angle);
      const a=foot.clone().addScaledVector(axis,-r*.91).addScaledVector(outward,r*1.4);
      const b=a.clone().addScaledVector(axis,-r*(.6+1.9*random())).addScaledVector(outward,r*(.9+2*random()));
      const c=b.clone().addScaledVector(axis,-r*(.8+2.5*random())).addScaledVector(outward,r*(.35+random()));
      c.y-=r*(.57+1.41*random());
      const buried=b.y+.38*r<bed(b.x,b.z);
      timber(buried ? [foot,a,b] : [foot,a,b,c],r*(.38+.33*random()),r*(.065+.11*random()),4);
    }
    // Two surviving shoulders on the inlet tree. A split limb arcs
    // down through the moving waterline.
    if(inlet){
      const limb=(j,points)=>[path[j],...points.map(([x,y,z])=>path[j].clone().add(point(x,y,z)))];
      const crotch=limb(3,[[.062,.083,.057],[.124,.17,.153],[.209,.218,.251],
        [.257,.227,.333],[.292,.212,.423],[.338,.236,.497]]);
      timber(crotch,.073,.024,6);
      timber([crotch[2],crotch[2].clone().add(point(.022,.061,.012)),
        crotch[2].clone().add(point(.049,.114,.007))],.031,.009,4);
      const hook=limb(5,[[.118,.034,.069],[.209,.037,.141],[.284,.009,.203],
        [.372,-.035,.289],[.46,-.117,.349],[.504,-.193,.397]]);
      timber(hook,.063,.014,5);
      timber([hook[2],hook[2].clone().add(point(.079,.037,.035)),
        hook[2].clone().add(point(.123,.051,.118))],.024,.005,4);
      timber(limb(7,[[-.013,.068,.064],[-.018,.112,.091],[-.013,.127,.127]]),.044,.019,5);
      continue;
    }

    // A broken fork and two knots interrupt each of the smaller stems.
    for(let i=0;i<3;i++){
      const j=2+3*i,base=path[j],a=phase+2.41*i;
      const length=r*(i===0 ? 5.2+2.7*random() : 1.65+2.6*random());
      const outward=across.clone().multiplyScalar((i===0 ? -side : 1)*(.54+.44*abs(cos(a))));
      outward.y=i===0 ? .47 : .83*sin(a);
      if(i===2)outward.multiplyScalar(-1);
      const fork=[base];
      const steps=i ? 2 : 5;
      for(let k=1;k<=steps;k++) {
        const u=k/steps;
        const p=base.clone().addScaledVector(axis,length*u*(.29+.51*u+.112*sin(8*u+a)))
          .addScaledVector(outward,length*u*(1-.28*u+.094*cos(9*u+a)));
        p.y+=length*((i ? .075 : .106)*sin(PI*u)-(i ? .065 : .25)*u*u)+r*.23*sin(6*u+a);
        fork.push(p);
      }
      timber(fork,r*(i===0 ? .54 : .4),r*(i===0 ? .09 : .14),low||i ? 4 : 5);
      if(!i){
        const joint=fork[2],twig=joint.clone().addScaledVector(axis,.23*length);
        twig.y+=length*.115;
        const tip=twig.clone().addScaledVector(outward,.14*length).addScaledVector(axis,.24*length);
        timber([joint,twig,tip],r*.22,r*.061,4);
      }
    }
  }
  const wood=new THREE.Mesh(geometry(vertices,indices,data),material);
  wood.castShadow=wood.receiveShadow=true;
  wood.name='Driftwood and broken roots';
  group.add(wood);
}

// A glaciated wall has a broad scree apron and near-vertical upper ribs.
// Sculpt each massif from irregular rings. Warping the radii coherently in
// height preserves long buttresses. Cuts and ledges interrupt the top.
function makeMassifs(group, material, low) {
  const vertices=[],indices=[],data=[],tiles=[];

  // A glacier plucks slabs along existing joints. Give each wall a
  // common strike, so the same ledge cuts across several buttresses.
  function headwall(x,z) {
    const p=x+.16*(z+257);
    const cleft=1-smooth(0,3.8,abs(p+14));
    return 130.4-.17*(p+16)+.081*(z+259)-3.8*cleft
      -14.3*(1-smooth(-40,-34,p))-4.4*smooth(9,17,p)-12.4*smooth(17,21,p)
      -4.5*smooth(41,45,p)+6.8*smooth(47,56,p);
  }
  function westRim(x,z) {
    const p=x-.2*(z-391);
    return 77.3+.101*(p+92)-.079*(z-390)
      -10.4*smooth(-89,-83,p)-11.7*smooth(-70,-65,p)
      +.21*(p+100)*(1-smooth(-119,-96,p))
      -2.6*(1-smooth(0,3.1,abs(p+95)));
  }
  function eastRim(x,z) {
    const p=x+.16*(z-390);
    return 70+.184*(p-48)-.083*(z-398)
      -13.3*(1-smooth(24,29,p))-5.4*smooth(60,66,p)
      -6.2*(1-smooth(0,3.1,abs(p-46)));
  }
  function valleyShoulder(x,z,h){
    const p=abs(x)-.31*(z-141);
    return h-5+.12*(p-135)+.046*(z-125)-12*(1-smooth(108,114,p))
      -5*(1-smooth(0,6,abs(p-146)))-7.2*(1-smooth(.7,6.2,abs(p-114)));
  }
  function easternSpur(x,z,h){
    const p=x-.17*(z-308);
    return h-3+.18*(p-158)+.085*(z-276)-9*smooth(162,174,p)
      -7.1*(1-smooth(0,8,abs(p-135)));
  }

  // Small wind-pruned pines root on benches of the upper granite.
  // Use the existing mantle and fog, tucked into the same tile indices.
  function ledgePines(first,seed){
    const random=rand(seed);
    const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),normal=a.clone();
    function load(point,i){return point.fromArray(vertices,3*indices[i]);}
    const stop=indices.length;
    for(let i=first;i<stop;i+=3){
      load(a,i);load(b,i+1);load(c,i+2);
      const x=(a.x+b.x+c.x)/3,y=(a.y+b.y+c.y)/3,z=(a.z+b.z+c.z)/3;
      if(y<52||abs(x)>119||z>427||z< -286||noise(x*.053,z*.065)<.19)continue;
      normal.crossVectors(b.sub(a),c.sub(a));
      if(normal.y<.67*normal.length())continue;
      const count=normal.y*(low?.010:.036)-random();
      for(let j=0;j<count;j++){
        const u=random(),v=random();
        const point=a.clone().addScaledVector(b,u+v<1?u:1-u).addScaledVector(c,u+v<1?v:1-v);
        const h=1.4+random()*2.35,r=.17+.19*h;
        const tip=vertices.length/3,rotate=random()*TAU;
        vertices.push(point.x+.12*h,point.y+h,point.z+.13);
        data.push(0,-1.93,.93,0);
        for(let k=0;k<3;k++){
          const angle=rotate+k*TAU/3;
          vertices.push(point.x+r*cos(angle),point.y-.56,point.z+r*sin(angle));
          data.push(0,-1.86,.49,0);
          indices.push(tip,tip+1+(k+1)%3,tip+1+k);
        }
      }
    }
  }

  function massif(x,z,rx,rz,h,angle,cap,segments,rows,snow,cut,fin=0,crown=null) {
    const start=vertices.length/3;
    const firstIndex=indices.length;
    const sa=sin(angle),ca=cos(angle);
    const n=low?Math.ceil(segments*.75):segments;
    const m=low?Math.ceil(rows*.75):rows;
    for(let j=0;j<=m;j++) {
      const t=1-pow(1-j/m,1.33);
      const shoulder=pow(max(.000001,1-pow(t,cap)),1/cap);
      const crag=1-.31*smooth(0,.45,t)-.11*t;
      const r=shoulder*crag;
      for(let i=0;i<n;i++) {
        const a=i/n*TAU;
        const u=cos(a),v=sin(a);
        const col=.55*noise(u*5.1+x+t*.4,v*5+z+t*.34)+.27*noise(u*13+z+t,v*16+x+t);
        const block=noise(u*8.3+x+2*t,v*8.2+z+6*t);
        const ripple=noise(u*21+x+4*t,v*22+z+17*t);
        const grooves=pow(1.-abs(noise(u*8.35+z+t*.78,v*7.7+x+t*.28)),4);
        const erosion=1-smooth(.56,1,t);
        const finWidth=abs(fin);
        const w=r*(1+(.247*col+.092*block+.035*ripple-.096*grooves)*(.25+.75*erosion+.54*finWidth));
        let dx=rx*(u*w+t*(.15+.26*fin));
        // A joint truncates the sunward spire. Expose one sheer wall and
        // leave an inclined, frost-shattered roof where the slab broke away.
        if(fin>0)dx=bevel(dx,rx*(.90-.43*t+.042*col),.78);
        const face=cut*(1-.44*t)+col*.117+.019*block-.039*grooves+.20*(1.-smooth(0,.37,t));
        const dz=rz*(bevel(v*w,face,.071)-t*.05);
        const rake=u*w*(.16*sa+.11+.31*fin)+(v*w)*.056;
        const flake=finWidth*w*(.09*col-.062*grooves)*t;
        let wy=-14+(h+14)*(t+((block*.025+ripple*.011)*erosion+rake+flake)*smooth(0,.28,t));
        if(fin>0) {
          const cleft=1.-smooth(.3,1.48,abs(dx-rx*.32-.19*dz));
          const crest=h-4.8+.21*dx-.28*dz+1.4*noise(dx*.21,dz*.19)-4.2*cleft;
          wy=bevel(wy,crest,.56);
        }
        const wx=x+dx*ca+dz*sa;
        const wz=z-dx*sa+dz*ca;
        // Partial detachments open fissures below the hanging shoulders.
        const strike=wx*.045+wz*.012-wy*.005;
        const shelf=noise(strike,wz*.051+wy*.013);
        const split=1-smooth(.014,.22,abs(shelf));
        const relief=smooth(.19,.58,t)*(1-smooth(.84,1,t));
        const band=1-smooth(.03,.22,abs(noise(wx*.024+wy*.003,wy*.053+wz*.021)));
        const gorge=split*(.28+.72*relief);
        if(crown){
          const roof=crown(wx,wz,h)+1.79*noise(.093*wx,.081*wz)+1.29*noise(.207*wx,.224*wz);
          wy=bevel(wy+.62*min(0,roof-h)*smooth(.18,1,t),roof,.96);
        }
        wy+=relief*(1.86*shelf-1.07*band)+smooth(.74,.985,t)*(.63*noise(wx*.61,wz*.61)-1.24*split);
        const step=relief*(1.37*band+1.35*shelf-3.43*gorge);
        vertices.push(wx+step*(u*ca+v*sa),wy,wz+step*(v*ca-u*sa));
        const talus=.64+.36*smooth(.08,.77,t);
        data.push(snow,col+block*.47+.17*shelf,
          talus*(1.+.48*col-.54*grooves)*(1.-.61*gorge-.18*band*relief),block);
        if(j>0){
          const k=start+j*n+i, next=start+j*n+(i+1)%n;
          indices.push(k-n,k,next-n,next-n,k,next);
        }
      }
    }
    for(let i=1;i<n-1;i++)indices.push(start+m*n,start+m*n+i+1,start+m*n+i);
    // Only the temporally filtered view resolves these distant tips in a pan.
    if(!low&&(crown===headwall||crown===eastRim||crown===westRim))ledgePines(firstIndex,x*7+z*31);
    if(fin) {
      const tile=tiles.at(-1);
      for(let i=firstIndex;i<indices.length;i++)tile.push(indices[i]);
    }else{
      const tile=indices.slice(firstIndex);
      orderTerrainGrid(tile,n,n*m);
      tiles.push(tile);
    }
  }

  // Back wall behind the waterfall and the two nearer, darker portals.
  massif(-13,-282,138,159,141,-.43,4.6,121,42,.04,.205,0,headwall);
  massif(-154,-194,115,115,92,.64,3.62,74,28,.03,.32);
  massif(-124,-367,157,128,151,.31,1.79,80,36,.94,.49);
  massif(-103,-311,98,118,122,.29,2.23,58,32,.74,.63);
  massif(148,-151,112,116,79,-.7,3.1,72,27,0,.37);
  massif(-114,-51,66,83,66,.61,3.8,53,18,0,.55);
  massif(106,-29,62,99,47,-.75,3.4,48,20,0,.58);
  massif(136,119,76,106,64,-1.14,3.4,66,13,.04,.36,0,valleyShoulder);
  massif(-130,126,98,102,74,1.26,4.5,48,18,.02,.32,0,valleyShoulder);
  massif(-171,246,61,119,62,2.,3.3,42,18,.11,.48);
  massif(193,278,105,156,92,-2.,3.28,48,20,.13,.32,0,easternSpur);
  // The cirque opens towards the sun. Jointed fins step down from the high
  // western wall, with the low hook of the scree apron facing the water.
  // Keep contiguous spurs in the same draw as their parent wall.
  massif(-152,416,151,97,63,3.74,2.49,49,19,.07,.24);
  massif(-102,376,62,84,53,3.84,1.82,34,14,.07,.27,.87);
  massif(-79,396,39,52,89,3.49,3.94,55,18,.16,.36,.83,westRim);
  massif(-70,373,21,44,64,3.31,2.5,32,14,.08,.37,.83,westRim);
  massif(103,429,103,125,73,2.86,2.69,62,22,.08,.229);
  massif(65,396,52,86,74,2.39,3.9,42,15,.05,.27,-1.03,eastRim);
  massif(36,414,24,62,78,2.94,4.6,45,18,.04,.34,-1.18,eastRim);
  massif(25,393,12,32,56,2.72,2.5,27,13,.03,.28,-.87,eastRim);
  drawTiles(group,geometry(vertices,indices,data),tiles,material,'Glacial trough and granite walls');
}

function makeSkyline(group,material,low) {
  const vertices=[],indices=[],data=[];
  // More samples along the exposed ridgeline, fewer on the hidden talus.
  const cols=low?444:684, rows=low?12:15;
  const sectors=Array.from({length:12},()=>[]);
  for(let j=0;j<=rows;j++) {
    const t=j/rows;
    for(let i=0;i<cols;i++) {
      const a=TAU*i/cols;
      const u=sin(a),v=-cos(a);
      // Two ridgelines. Sharp ridges inherit a common drainage direction
      // through the upper slopes. Shorter wavelengths break up the snowline.
      const x=u*8+.25*t,z=v*8+t*.38;
      const ridge=.67*noise(x*.55,z*.55)+.28*noise(x*1.38,z*1.38)+.12*noise(x*3.23,z*3.23);
      const buttress=noise(x*1.83+t,z*1.83-t*1.12);
      const valley=noise(x*5+2*t,z*5-2*t);
      const scale=.86+.27*v*v;
      const slope=1-smooth(.49,1,t);
      // A low pass opens behind the nearer granite fins. Keep the higher
      // shoulder offset from their crowns so they read as separate ridges.
      const basin=smooth(.52,.95,v);
      const moraine=basin*(12*noise(x*2.8,z*1.83)+3.35*noise(x*6.8,z*3.5)
        -11-27*Math.exp(-((u+.115)**2)*49)-7*Math.exp(-((u+.25)**2)*55)
        +32*Math.exp(-((u+.452)**2)*68));
      // Let the same fissures cut the crest and darken the recessed faces below.
      const slot=1-smooth(.03,.31,abs(noise(x*2.44-t*.31,z*2.66-t*.61)));
      const eroded=smooth(.24,.89,t);
      const spur=eroded*(4.26*noise(x*4.7,z*4.3)-7.92*slot+3.7*buttress);
      const crest=2.47*noise(x*11.7,z*13.2)*smooth(.78,.98,t);
      const h=83+45*ridge+(14*buttress+7*valley)*slope+2.21*noise(x*7,z*7)+moraine+spur+crest;
      const y=-18+scale*t*(62+h)*(.79+.21*v*v)*(1.-.28*smooth(.54,1.,v));
      // Spread the talus over the lower slope and steepen the upper
      // wall. The extra run vanishes at both the foot and the crest.
      const radius=1.+t*(.88+ridge*.068+.58*(1.-t))
        +(.085*buttress+.043*valley)*slope;
      vertices.push(251*radius*u,y,291*radius*v+24);
      data.push(1,ridge+valley*.32,(.8+.18*ridge)*(1.-.39*eroded*slot),buttress+valley*.67);
      if(j>0) {
        const p=j*cols+i,q=j*cols+(i+1)%cols;
        indices.push(p-cols,q-cols,p,q-cols,q,p);
        sectors[Math.floor(12*i/cols)].push(p-cols,q-cols,p,q-cols,q,p);
      }
    }
  }
  for(const sector of sectors)orderTerrainGrid(sector,cols/sectors.length);
  drawTiles(group,geometry(vertices,indices,data),sectors,material,'Sierra crest and snowfields');
}

export function createLandscape(ctx,sortGranite=true) {
  const {scene,sim,params,low,sunDepth,camera}=ctx;
  const group=new THREE.Group();
  group.name='Sierra bathymetry and geology';
  const maps=loadMaps(low,ctx.assets);
  if(sunDepth)maps.sunlightDepth=sunDepth;
  maps.bedTurbidity={value:1};
  maps.bedRay={value:new THREE.Vector4(0.,1.,0.,1.)};
  maps.geology={value:0};
  maps.erodingBank={value:!!sim.cutbank};
  maps.inletContacts={value:null,bank:[]};
  maps.rainState={value:new THREE.Vector4(0,0,0,0)};
  const shower=rainWetness(maps.rainState.value);
  const moisture=bankMoisture(sim,maps);
  const coating=low?null:rockFilm(sim,maps);
  const bed=makeBed(sim,low);
  if(sim.reservoir){
    maps.lakeDrop=sim.reservoir.drop;
    sim.reservoir.attach(bed.geo);
  }
  const bedMaterial=stratifiedMaterial(maps,'bed',low);
  // Only the central drop exposes an entire cliff from the back. Its
  // silhouette must close the gap between the two rock walls in the
  // cached sun depth, or direct light shines straight through the sill.
  drawTiles(group,bed.geo,bed.tiles.values(),bedMaterial,
    'Mobile channel bed and riparian terraces',true,bed.tiles.get(bedTile(LIP,0)),bed.layout);
  const islandAt=makeIslets(group,bedMaterial,sim.reservoir&&terrainSampler(bed.geo));
  bed.tiles.clear();bed.layout.widths.clear();
  const pool=poolBed(sim,low,terrainSampler(bed.geo));
  maps.poolContacts={value:pool.texture};
  const shingle=geometry(pool.vertices,pool.indices,pool.data);
  const poolMesh=new THREE.Mesh(shingle,stratifiedMaterial(maps,'pool',low));
  poolMesh.name='Plunge pool shingle';
  poolMesh.receiveShadow=true;
  group.add(poolMesh);
  const refreshPool=bindGravel(shingle,pool.anchors,bed.geo.attributes.grain);
  const poolFloor=pool.floor;
  const {refreshGravel,ledgeAt,sillDepth}=makeBoulders(group,stratifiedMaterial(maps,'boulder',low),low,
    terrainSampler(bed.geo),bed.geo.attributes.grain,sortGranite,maps.inletContacts.bank,!!sim.reservoir);
  makeDriftwood(group,stratifiedMaterial(maps,'wood',low),terrainSampler(bed.geo),low);
  const alpine=stratifiedMaterial(maps,'peak',low);
  makeMassifs(group,alpine,low);
  makeSkyline(group,alpine,low);
  installSpanCulling(group);
  refreshGravel(true);
  refreshPool(true);
  scene.add(group);

  let lastDays=sim.stats.days,lastBed=sim.bedRevision,refreshIn=0,requested=false;
  let debris,moving=false;
  return {group,maps,bedGeo:bed.geo,ledgeAt,poolFloor,islandAt,
    get bankSpray(){return debris?.spray;},
    resetSurge(){moisture.reset();coating?.reset();shower.reset();},
    refreshBed(){requested=true;},
    update(dt,time=maps.rainState.value.y+dt) {
      shower.update(dt,time,params.storm,ctx.study?.active||ctx.tour?.active);
      moisture.update(dt,maps.rainState.value.x);
      coating?.update(time);
      const mode=params.view==='sediment'?1:params.view==='erosion'?2:0;
      const changed=lastBed!==sim.bedRevision||lastDays!==sim.stats.days;
      const force=requested || maps.geology.value!==mode || sim.stats.days<lastDays ||
        (changed&&sim.stats.days===0);
      // Far from the plunge, the extra triangles cost more than
      // the few covered pixels. The shaded wall remains visible.
      sillDepth.visible=!camera||camera.position.distanceToSquared(sillDepth.geometry.boundingSphere.center)<64*64;
      const sphere=shingle.boundingSphere;
      poolMesh.visible=!mode&&(!camera||camera.position.distanceToSquared(sphere.center)<(sphere.radius+(low?18:27))**2);
      maps.geology.value=mode;
      maps.erodingBank.value=!!sim.cutbank;
      refreshIn-=dt;
      if(force || (refreshIn<=0 && changed)) {
        bed.refresh();
        refreshGravel(force);
        refreshPool(force);
        requested=false;
        lastBed=sim.bedRevision;
        lastDays=sim.stats.days;
        refreshIn=low && !sim.cutbank ? .21 : .105;
        if(sim.cutbank&&ctx.study?.active)ctx.invalidate?.();
      }
      if(sim.cutbank&&!debris)debris=bankDebris(ctx,group,bed.geo,maps);
      if(debris){
        const active=debris.update(dt);
        // Include the first clean frame in the stationary terrain cache.
        if(moving!==active||(active&&dt>0))ctx.invalidate?.();
        moving=active;
      }
    }
  };
}
