import * as T from 'three';
import {cloudBase} from './cloud-light.js';
import {rand} from './world.js';

// Observer at lake elevation. Heights and distances are in kilometres.
// Integrate concentric exponential air and aerosol layers on view rays
// once. The ozone column has a separate, much higher absorption profile.
function scatteringTable(low) {
  const width=low?96:192, layers=low?14:24;
  const radius=6360, eye=radius+1.9, ceiling=radius+86;
  const table=new Float32Array(width*layers*6);
  const column=new Float32Array(width*layers*3);
  let k=0,j=0;
  for(let i=0;i<width;i++) {
    const h=(i/(width-1))**2;
    const span=Math.sqrt(ceiling**2-eye**2+(eye*h)**2)-eye*h;
    let air=0,dust=0,ozone=0;
    for(let l=0;l<layers;l++){
      const a=span*(l/layers)**2, b=span*((l+1)/layers)**2;
      const s=.5*(a+b),z=Math.sqrt(eye*eye+s*s+2*s*eye*h)-radius;
      const r=Math.exp(-z/8),m=Math.exp(-(z-1.9)/1.35);
      const o=Math.max(0,1-Math.abs(z-25)/15)/15;
      const dr=(b-a)*r,dm=(b-a)*m,do3=(b-a)*o;
      table[k++]=air+.5*dr;table[k++]=dust+.5*dm;table[k++]=ozone+.5*do3;
      table[k++]=dr;table[k++]=dm;table[k++]=s/radius;
      column[j++]=8*r;column[j++]=1.35*m;
      column[j++]=z<25 ? 1-.5*Math.max(0,(z-10)/15)**2 : .5*Math.max(0,(40-z)/15)**2;
      air+=dr; dust+=dm; ozone+=do3;
    }
  }
  const data=new Uint16Array(width*8);
  const lookup=new T.DataTexture(data,width,2,T.RGBAFormat,T.HalfFloatType);
  lookup.minFilter=lookup.magFilter=T.LinearFilter;
  const rayleigh=[.005802,.013558,.0331], absorption=[.012,.031,.0014];
  const half=T.DataUtils.toHalfFloat;
  const direct=new T.Vector3();
  let previousY,previousWarm,previousStorm,previousHaze;
  function update(y,warm,storm,haze){
    // The two rows cache the scattering integrals before applying the
    // angular phase functions. Azimuth and clock changes require no upload.
    if(previousY===y && previousWarm===warm && previousStorm===storm && previousHaze===haze)return;
    previousY=y;previousWarm=warm;previousStorm=storm;previousHaze=haze;
    const sun=Math.max(.008,y*(1-.56*warm));
    // The clear mountain column has little dust. Vary the aerosol
    // extinction with the same visibility control as the valley air.
    const aerosol=.009+.009*haze+.027*storm+.015*warm;
    const energy=16.8*(1-.23*storm);
    for(let band=0;band<3;band++) {
      let k=0,j=0;
      const r=rayleigh[band],m=aerosol*(1.08-.08*band),o=absorption[band];
      const tau=6.31*r+1.35*m+o;
      direct.setComponent(band,Math.exp(-tau/Math.sqrt(sun*sun+.0013)));
      for(let i=0;i<width;i++) {
        let air=0,particles=0;
        for(let l=0;l<layers;l++){
          const toEye=table[k]*r+table[k+1]*m+table[k+2]*o;
          const h=sun+table[k+5]*.45;
          const toSun=(column[j]*r+column[j+1]*m+column[j+2]*o)/Math.sqrt(h*h+.0013);
          const transmission=Math.exp(-toEye-toSun);
          air+=table[k+3]*transmission;
          particles+=table[k+4]*transmission;
          k+=6;j+=3;
        }
        data[4*i+band]=half(energy*r*air);
        data[4*(width+i)+band]=half(energy*m*.92*particles);
      }
    }
    lookup.needsUpdate=true;
  }
  return {update,lookup,direct};
}

// Periodic weather map. A gently warped low-frequency field sets cloud
// extent. Jittered cells create rounded turrets and two independent bands
// of detail erode them and draw out wind-combed ice crystals above.
function weatherMap(n) {
  const random=rand(320839);
  const lut=Float32Array.from({length:256*256},()=>random()-.5);
  const bits=new Uint8Array(n*n*4);
  function value(x,y,s,phase) {
    x*=s;y*=s;
    const i=Math.floor(x),j=Math.floor(y),mask=s-1;
    const a=(i&mask)+phase,b=((i+1)&mask)+phase;
    const c=(j&mask)<<8,d=((j+1)&mask)<<8;
    x-=i;y-=j;
    x=x*x*(3-2*x);y=y*y*(3-2*y);
    return (lut[a+c]*(1-x)+lut[b+c]*x)*(1-y)
          +(lut[a+d]*(1-x)+lut[b+d]*x)*y;
  }
  function cellular(x,y,s) {
    x*=s;y*=s;
    const ix=Math.floor(x),iy=Math.floor(y),mask=s-1;
    let nearest=2;
    for(let j=iy-1;j<=iy+1;j++) for(let i=ix-1;i<=ix+1;i++){
      const k=(i&mask)+((j&mask)<<8);
      const dx=i+.5+.92*lut[k]-x,dy=j+.5+.92*lut[k+128]-y;
      nearest=Math.min(nearest,dx*dx+dy*dy);
    }
    return .43-Math.sqrt(nearest);
  }
  const pack=x=>Math.max(0,Math.min(255,Math.round(255*(.5+x))));
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=4*(i+n*j),u=i/n,v=j/n;
    const x=u+.046*value(u,v,4,2)+.012*value(u,v,16,44);
    const y=v+.046*value(u,v,4,15)+.012*value(u,v,16,98);
    const broad=value(x,y,4,22),mid=value(x,y,8,58);
    const fine=value(x,y,32,64),finer=value(x,y,64,128);
    const cell=cellular(x,y,16),broken=cellular(x,y,32);
    const f=.62*value(x,y,16,21)+.44*fine+.34*finer+.19*value(x,y,128,0);
    bits[k]=pack(.44*broad+.37*mid+.31*cell+.18*broken+.12*f);
    bits[k+1]=pack(f);
    bits[k+2]=pack(.56*value(x,y,8,42)+.38*value(x,y,16,0)+.28*fine+.22*finer);
    bits[k+3]=pack(.86*broken+.37*finer+.28*f);
  }
  const map=new T.DataTexture(bits,n,n);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.magFilter=T.LinearFilter;
  map.generateMipmaps=true;
  map.needsUpdate=true;
  return map;
}

const fragmentShader=/* glsl */`
  varying vec3 rd;
  uniform vec3 lightDir,solar;
  uniform float clock,warm,storm,haze;
  uniform sampler2D weather,scattering;

  // Henyey-Greenstein phase density per steradian.
  float phase(float mu,float g) {
    float t=1.+g*g-2.*g*mu;
    return .07957747*(1.-g*g)*inversesqrt(t*t*t);
  }

  void main() {
    vec3 d=normalize(rd);
    float h=max(0.,d.y);
    float mu=clamp(dot(d,lightDir),-1.,1.);
    float face=max(0.,mu);
    float height=sqrt(h);
    vec3 air=texture2D(scattering,vec2(height,.25)).rgb;
    vec3 aerosol=texture2D(scattering,vec2(height,.75)).rgb;
    float rayleigh=.059683*(1.+mu*mu);
    float mie=phase(mu,.855-.107*storm);
    float highSun=smoothstep(.62,.80,lightDir.y);
    float visibility=clamp(haze,0.,2.);
    // Ozone and air above the aerosol layer stay blue even in slant
    // sunlight. A small diffuse return fills the opposite hemisphere.
    vec3 diffuse=air*rayleigh*mix(vec3(.80,.94,1.06),vec3(.78,.975,1.16),warm);
    // At low sun, use the air column's transmitted colour for the
    // forward glow. Light outside that arc still comes from blue sky.
    float broad=pow(face,4.);
    float arc=pow(face,19.);
    vec3 chroma=solar/max(.035,solar.r);
    vec3 tint=mix(vec3(1.),mix(vec3(1.),chroma,.78),warm);
    vec3 afterglow=mix(vec3(.452,.563,.783),vec3(1.13,.515,.24),broad);
    vec3 horizon=mix(vec3(.66,.79,.91),afterglow,warm);
    horizon=mix(horizon,vec3(.355,.435,.495),storm);
    // Above the mountain haze the molecular component is less diluted.
    float crown=smoothstep(.08,.60,h)*(1.-.54*warm);
    vec3 sky=diffuse*mix(vec3(1.),vec3(.70,.81,1.03),crown)+mie*aerosol;
    vec3 bounce=mix(vec3(.024,.044,.088),mix(vec3(.042,.066,.159),vec3(.118,.068,.047),broad),warm*(1.-h*h));
    sky+=bounce*(.63+.92*(1.-h))*(.80+.20*visibility);
    sky+=tint*(.022*broad+(.107+.082*warm)*arc);
    // A denser, cold veil under the rain mass closes the bright solar
    // opening even on clear patches of the lower cloud layer.
    vec3 overcast=mix(horizon,vec3(.125,.163,.223),smoothstep(.04,.75,h));
    sky=mix(sky,overcast*(1.+.53*pow(face,5.)),.96*storm);
    sky=mix(horizon,sky,smoothstep(-.036,.145+.025*visibility,h));

    float range=1.97/(h+sqrt(h*h+.0032));
    vec2 horizontal=d.xz*range;
    vec2 wind=vec2(.00054,.00008)*clock;
    ${cloudBase}
    // Shear the thin high veil across the slower lower layer.
    vec4 eddies=texture2D(weather,base*3.51-wind*.67);
    vec2 cirrus=horizontal*vec2(.095,.268)+wind*1.87+.026*(eddies.xy-.5);
    cirrus.y+=.45*cirrus.x;
    vec4 ice=texture2D(weather,cirrus);
    float veil=smoothstep(.515,.82,ice.b+.14*(ice.a-.5));
    sky+=veil*(.058+.088*face)*mix(vec3(.96,1.,1.08),vec3(1.38,.76,.52),warm)
         *smoothstep(.08,.42,h)*(1.-.85*storm);

    // Convective tops grow in stronger heating. Keep the deck thin
    // close to the horizon so the marching steps remain unresolved.
    float trans=1.,lit=0.;
    float thickness=(.017+.013*highSun+.015*storm)*(.51+.49*smoothstep(.08,.34,h));
    vec2 ray=horizontal*thickness;
    vec2 toSun=lightDir.xz*thickness/max(.31,lightDir.y+.09);
    base+=.013*(eddies.ga-.5);
    float threshold=.589-.194*storm-.016*warm-.023*highSun-.080*(eddies.b-.5)-.056*(eddies.a-.5);
    float extinction=(1.49+1.26*storm)/(float(LAYERS)*(.24+.53*h));
    // Integrate a footprint at least one third of a ray step across.
    // A long grazing ray can cover several texels between two strata.
    vec2 ax=dFdx(base),ay=dFdy(base);
    float footprint=max(max(dot(ax,ax),dot(ay,ay)),.11*dot(ray,ray)/float(LAYERS*LAYERS));
    float size=float(textureSize(weather,0).x);
    float lod=.5*log2(max(1.,footprint*size*size));
    for(int i=0;i<LAYERS;i++) {
      float level=(float(i)+.5)/float(LAYERS);
      vec2 p=base+ray*level;
      vec4 w=textureLod(weather,p,lod);
      float extent=w.r+.077*(w.g-.5)+(.041+.048*level)*(w.a-.5)-threshold;
      float eroded=extent-.045*level-.143*level*level;
      float depth=smoothstep(-.021,.065,eroded);
      float weight=trans*(1.-exp(-depth*extinction));
      // Estimate the optical thickness sunward within the same two
      // texture reads per layer as the view march.
      vec4 block=textureLod(weather,p+toSun*(.64-.51*level),lod);
      float shadow=smoothstep(-.025,.15,block.r+.044*(block.a-.5)-threshold-.188*level);
      shadow=max(shadow,.66*smoothstep(.04,.22,eroded));
      float direct=.09+.91/(1.+9.1*shadow*shadow*(1.-.72*level));
      lit+=weight*direct*(.67+.54*level+.45*(w.a-.5));
      trans-=weight;
    }
    float coverage=1.-trans;
    vec3 ambient=mix(vec3(.186,.246,.344),vec3(.105,.141,.249),warm);
    ambient*=1.-.66*storm;
    vec3 sunbeam=solar+mix(vec3(.26,.245,.27),.586*chroma+vec3(.035,.042,.048),warm);
    vec3 cloud=coverage*ambient+sunbeam*lit*(1.29+.60*phase(mu,.68))*(1.-.68*storm);
    // Forward scattering brightens thin, backlit edges most strongly.
    cloud+=tint*(.54+.90*trans)*coverage*arc*(1.-.80*storm);
    float aerial=smoothstep(.057,.244+.026*visibility,h);
    sky=mix(sky,sky*trans+cloud,aerial);
    float glow=(1.-.72*coverage)*(1.-.968*storm);
    float disk=smoothstep(.999967,.999993,mu);
    // Forward sky behind a low inversion. A slant ray crosses more of
    // the illuminated mist before it reaches the clear blue sky above.
    float morning=(1.-smoothstep(.27,.45,lightDir.y))*(1.-.82*warm)*(1.-storm);
    float dry=morning*(1.-smoothstep(.82,.972,face))*min(1.,visibility);
    float optical=visibility*.34/max(.042,h);
    float airlight=morning*smoothstep(.145,.60,face)*(1.-exp(-optical));
    float hazeBase=1.-smoothstep(.185,.399,h);
    sky=mix(sky,vec3(1.09,1.2,1.24),airlight*hazeBase*.86);
    sky*=1.-dry*(1.-hazeBase)*.43;
    sky+=solar*glow*(.91*pow(face,151.)+23.*disk*(1.-storm));
    gl_FragColor=vec4(mix(horizon,sky,smoothstep(-.015,.035,d.y)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function atmosphere(sunDir,low=false) {
  const table=scatteringTable(low);
  const uniforms={
    lightDir:{value:sunDir},clock:{value:0},warm:{value:0},storm:{value:0},haze:{value:1},
    weather:{value:weatherMap(low?256:512)},scattering:{value:table.lookup},
    solar:{value:table.direct}
  };
  const material=new T.ShaderMaterial({
    name:'Sierra atmosphere',uniforms,side:T.BackSide,depthWrite:false,
    defines:{LAYERS:low?4:7},
    vertexShader:/* glsl */`
      varying vec3 rd;
      void main() {
        rd=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position.z=gl_Position.w*.999999;
      }
    `,
    fragmentShader
  });
  const sky=new T.Mesh(new T.SphereGeometry(1100,24,16),material);
  sky.frustumCulled=false;
  sky.renderOrder=90;
  sky.onBeforeRender=()=>table.update(uniforms.lightDir.value.y,uniforms.warm.value,uniforms.storm.value,uniforms.haze.value);
  return sky;
}
