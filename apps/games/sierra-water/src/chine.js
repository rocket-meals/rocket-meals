// Water lifted at the chines of a planing boat. One draw connects earlier
// contact points in release order. A short centre strip represents the two
// streams meeting in the depression behind the transom.
import * as T from 'three';
import {clamp,smooth} from './world.js';
import {surfaceLevel} from './river-level.js';

// A drop travels relative to the wind measured when the sheet breaks.
// Estimate the speed in the quadratic drag coefficient from the exact
// zero-gravity solution, |v0|/(1 + k |v0| t). The resulting linear ODE
// includes gravity. Its displacement factors contain log(1+a)/a and
// (a-log(1+a))/a². Use a [2/2] Padé approximation for the first, then
// cancel a analytically in the second to keep near-zero drag well behaved.
// Call with a positive initial vy. The return value reaches 1 on landing.
export function sprayArc(out,t,vx,vy,vz,k) {
  const a=t*k*Math.sqrt(vx*vx+vy*vy+vz*vz);
  const flight=1+a*(.7+a/30);
  const fall=1+a*(13/15+.15*a);
  const scale=t/(1+a*(1.2+.3*a));
  const rise=vy*flight,drop=4.905*t*fall;
  out.drift=scale*flight;
  out.height=scale*(rise-drop);
  out.speed=1/(1+a);
  out.vy=(vy-9.81*t*(1+.5*a))*out.speed;
  return drop/rise;
}

const vertex=/* glsl */`
  uniform vec4 contact[ROWS]; // x, water elevation, z, time since release
  uniform vec4 drive[ROWS];   // sin/cos yaw, relative speed, lateral load
  uniform vec4 water[ROWS];   // current, impact, throttle
  uniform vec4 starboardLine[SIDE_ROWS],portLine[SIDE_ROWS]; // aft, middle, forward offsets and entry impulse
  uniform vec4 trim[SIDE_ROWS];    // height over water and YXZ projection onto the vertical
  uniform sampler2D atlas;
  uniform float clock;
  varying vec4 materialUV;
  varying vec4 jet;
  varying vec3 world;
  varying vec2 parcel;
  void main(){
    int i=int(position.y);
    vec4 p=contact[i],load=drive[i],flow=water[i];
    float side=position.z;
    vec2 forward=load.xy,across=vec2(load.y,-load.x);
    float age=p.w,t=clock-age;
    float u=position.x,v=2.*u-1.,speed=load.z;
    float outside=-side*load.w;
    float way=smoothstep(1.04,4.76,speed);
    bool prop=side==0.;
    vec2 id=vec2(1.37*u+.316*side,-3.62*t+.431*side);
    vec3 grain=texture2D(atlas,.33*id).rgb-.5;
    float pulse=sin(13.76*t+12.9*u+2.59*side)+.53*sin(31.4*t-7.7*u+side*2.);
    float along,lateral,lift,ahead,spread,alpha;
    float survival=0.,carry=0.;
    if(!prop){
      // Keep station spacing fixed. A passing crest moves the wet margin
      // along the chine without stretching water already in flight.
      vec4 line=side<0.?starboardLine[i]:portLine[i],hull=trim[i];
      along=mix(-1.57,1.38,u);
      float d=clamp(along+.2,-1.,1.);
      float offset=line.y+max(0.,-d)*(line.x-line.y)+max(0.,d)*(line.z-line.y);
      p.y+=offset;
      // Intersect the two lower planks in launch.js with the local water
      // plane. The cubic half-beam is within 1 mm of the curved bow here.
      float beam=.76-along*along*(along<0.?.02284:.1134+.023*along);
      float stem=smoothstep(.64,2.06,along);
      float down=.093-.079*stem;
      float head=offset-hull.x+hull.y*along;
      float heel=side*beam*hull.z;
      float chine=head+down*hull.w-.86*heel;
      float inner=head+(.17-.154*stem)*hull.w-.63*heel;
      // A turning hull sweeps sideways into the water. Use two rows so
      // the live row and the most recent fixed release may coincide.
      // Follow the local station, including the swing of the stern.
      vec4 old=contact[i+2];
      vec2 travel=p.xz-old.xz+(forward-drive[i+2].xy)*along;
      float slip=dot(travel/max(.008,old.w-age)-flow.xy,across);
      float entry=clamp(side*slip,0.,2.75);
      // The inner plank can emerge while the lower V still feeds a
      // sheet up the raised side. Project the cross-flow onto that
      // plank and limit its climb to the available velocity head.
      float keel=head+(.276-.26*stem)*hull.w;
      float slope=max(.0,(keel-inner)/(.63*beam));
      float projected=entry/(1.+slope*slope);
      float supply=way*smoothstep(.035,.156,side*hull.z)*smoothstep(.044,.172,keel);
      float climb=supply*entry*projected/19.62;
      float wet=smoothstep(-.017,.103,inner+climb);
      carry=side*supply*entry;
      float dip=clamp(-chine/max(.016,inner-chine),0.,1.);
      float gap=.23*beam*dip;
      float rim=.057*beam*clamp(chine/max(.014,(down-.018)*hull.w+.057*heel),0.,1.);
      lateral=side*(.86*beam-gap+rim+.021)+down*hull.z;

      // Entry pressure depends on local closing speed. The inboard
      // plank can still throw a fan when the outside chine rises clear.
      float impact=mix(flow.z,line.w,smoothstep(.06,.81,u))*(.69+.43*u);
      float pressure=.946+.38*grain.r+.16*pulse+.33*impact;
      float intercept=1.-.295*v*v+.072*v;
      float power=way*(.65+.35*smoothstep(2.7,10.2,speed));
      float loadUp=.63*smoothstep(-.057,.096,chine)+.37*impact;
      // Vary the thickness and velocity together at release. The thicker
      // streams hold together longer as the intervening film tears.
      float fin=sin(31.64*u+2.39*side+9.43*t+.87*pulse);
      survival=smoothstep(-.76,.78,.62*fin+.47*pulse+1.51*grain.g+.94*grain.b);
      lift=(1.08+.086*speed)*pressure*intercept*(1.+.10*outside);
      lift*=(.927+.13*wet+.127*loadUp)*(.84+.359*survival);
      spread=side*power*(1.49+.197*speed)*(1.+.31*outside)*(.91+.16*u+.26*grain.b+.12*pulse);
      spread=(spread+side*2.8*gap)*(1.02+.19*loadUp+.338*survival);
      // Water sliding along the exposed plank exits in its tangent
      // direction. Project a shallow trajectory onto the plank without
      // adding kinetic energy. Keep steeper ejection angles unchanged.
      float ramp=max(0.,(inner-chine)/(.23*beam));
      float follow=supply*smoothstep(.018,.089,gap)*smoothstep(.19,1.21,entry);
      float redirect=follow*max(0.,ramp*abs(spread)-lift)/(1.+ramp*ramp);
      lift+=redirect;
      spread-=side*ramp*redirect;
      ahead=(.127+.106*u)*speed+.15*pulse;
      alpha=power*wet*(.504+.022*speed)*(1.+.21*outside+.36*impact);
      alpha*=(1.2+.32*loadUp)*(.685+.62*survival);
    }else{
      // The short-lived white cap at the stern subsides at planing speed.
      // The mixed air underneath continues to travel on the wake grid.
      float throttle=flow.w;
      float vent=.50+.32*sin(7.9*t)+.18*sin(13.1*t+v*.43);
      float hump=1.-.74*smoothstep(6.,10.,speed);
      along=-1.99+.061*v*v+.041*pulse+.078*grain.r;
      lateral=.315*v-.075*load.w+.087*grain.g+.046*sin(t*11.7);
      lift=(.48+.69*vent+.36*throttle+.42*grain.b+.144*pulse)*(1.-.54*v*v)*(.73+.27*hump);
      spread=.91*v+.73*grain.g-.37*load.w+.15*pulse;
      ahead=.27*speed-.27*throttle+.72*grain.r;
      alpha=(.071+.286*hump)*(.45+.63*vent)*smoothstep(.10,.46,throttle);
    }
    float height=age*(lift-4.905*age);
    float life=4.905*age/max(.001,lift);
    // Faster fans thin sooner, particularly outside a turn. Restrict
    // the continuous part to the first short reach of the trajectory.
    // The detached drops continue under gravity and air resistance.
    if(!prop)life=max(life,age*max(4.1,(1.58+.232*speed+.76*abs(spread))*(1.-.35*survival)));
    // Advect the released sheet with the lateral hull motion. That
    // translation does not stretch it or shorten its breakup time.
    vec2 xz=p.xz+forward*(along+ahead*age)+across*(lateral+(spread+carry)*age)+flow.xy*age;
    float y=p.y+height-(prop?.034:.013)-.014*v*v;
    world=vec3(xz.x,y,xz.y);
    // Keep the large lobes on the release clock. Give small holes
    // a scale in metres, partway between the release point and the
    // flying water. Include rise so a near-vertical fan has texture.
    vec2 release=p.xz+forward*along+across*lateral;
    parcel=mix(release,xz,.62)+.54*height*across*side;
    materialUV=vec4(id,v,life);
    jet=vec4(alpha,(lift-age*9.81),height,side);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;
const fragment=/* glsl */`
  uniform sampler2D density,atlas;
  uniform vec3 sunDir;
  uniform vec2 climate;
  varying vec4 materialUV;
  varying vec4 jet;
  varying vec3 world;
  varying vec2 parcel;
  void main(){
    vec2 uv=materialUV.xy;
    float t=materialUV.w,edge=abs(materialUV.z);
    float back=.5-.5*dot(normalize(cameraPosition-world),sunDir);
    float sheet=abs(jet.w);
    vec2 crest=mix(.67*uv,.73*parcel+.077*uv,sheet);
    vec4 bubbles=texture2D(atlas,crest,-.54*sheet);
    float mist=texture2D(density,uv*vec2(.66+.52*sheet,.338-.072*sheet)+.08*bubbles.rg,-.62*sheet).r;
    vec2 fine=mix(uv*vec2(3.36,1.28),parcel*3.36+.084*bubbles.rg,sheet);
    float beads=texture2D(density,fine,-.49*sheet).r;
    float body=1.-smoothstep(.55,.99,edge);
    float billow=.48*bubbles.g+.24*bubbles.r+.18*mist+.10*beads;
    float foam=smoothstep(.16,.75,billow);
    float broken=smoothstep(.05,.56,1.36*billow+.12*beads-.24-.21*t+.16*body);
    // Keep the low ridge attached to the wetted plank. The prop
    // still breaks the surface farther aft at its original height.
    float coverage=(1.-smoothstep(.41+.096*sheet,.96+.017*sheet,edge))
                   *smoothstep(.006-.003*sheet,.047-.028*sheet,jet.z);
    coverage*=1.-smoothstep(.39,.94,t);
    coverage*=1.-smoothstep(.95,2.57,gl_FragCoord.w);
    float opacity=clamp(jet.x*coverage*broken*(.19+.614*foam),.0,.86);
    // The base is blue from dissolved light. Crest windows and torn
    // edges return warmer backlight, including when viewed edge-on.
    vec3 base=mix(vec3(.074,.16,.183),vec3(.56,.67,.7),foam);
    float exposure=.36+.17*jet.y+.51*back*back;
    vec3 color=base*(exposure+.5*beads+.25*mist)+.37*foam*back;
    // Evaluate derivatives before branching. The UV area represents
    // a span of chine times a release interval. The ratio to the 3D
    // sheet area is independent of the camera's foreshortening.
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    vec3 area=cross(dFdx(world),dFdy(world));
    float source=abs(dx.x*dy.y-dx.y*dy.x);
    if(jet.w==0.){
      float froth=.44*mist+.41*bubbles.b+.40*beads+.14*(1.-bubbles.a);
      // Intermittent surface breaks separated by patches of clear water.
      opacity*=smoothstep(.587,.856,froth+.062*body-.195*t);
      color*=.43+.49*(1.-back);
    }else{
      // Thin the stretched parts and bound the denser folds.
      float layer=smoothstep(.083,.48,source*inversesqrt(max(1.e-16,dot(area,area))));
      float thin=smoothstep(.068,.72,t+.144*edge);
      float pores=.38*bubbles.r+.21*mist+.41*beads+.201*(1.-bubbles.a);
      float fragments=smoothstep(.29,.67,pores+.08*body-.33*thin);
      float torn=smoothstep(.31,.66,.43*bubbles.g+.44*mist+.34*beads-.17*thin+.084*(.5-bubbles.a));
      float breaking=smoothstep(.235,.722,t+.143*edge+.339*(.51-mist)+.19*(.5-beads));
      opacity*=mix(.17+.99*torn,1.,.33*body*(1.-thin));
      // Roll off gradually so overlapping fragments keep internal detail.
      float tau=opacity*fragments*(1.-breaking)*(.48+.95*layer);
      opacity=tau/(1.+.38*tau);
      color*=(.78+.27*foam)*(.5+1.024*beads);
    }
    color*=mix(vec3(1.),vec3(1.18,.84,.68),climate.x)*(1.-.4*climate.y);
    gl_FragColor=vec4(color,opacity);
  }
`;

// Sample on a fixed clock, keeping time zero at the most recent contact.
// Older rows hold world positions, so the sheet follows a curve in a turn.
export function createChine(ctx,group,density) {
  const hz=ctx.low?30:60,rows=ctx.low?16:30,columns=ctx.low?10:23;
  // Side fragments fade by .94/4.1 s. Retain the rows straddling
  // that cutoff even at a fractional release time.
  const sideRows=Math.ceil(hz*.94/4.1)+2;
  const pos=[],index=[];
  for(const side of [-1,1,0]){
    const n=side?columns:Math.ceil(columns*.57),limit=side?sideRows:rows;
    for(let i=0;i<limit;i++)for(let k=0;k<=n;k++){
      const j=pos.length/3;
      pos.push(k/n,i,side);
      if(i+1<limit&&k<n)index.push(j,j+1,j+n+2,j,j+n+2,j+n+1);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setIndex(index);
  const contact=new Float32Array(rows*4),drive=new Float32Array(rows*4),water=new Float32Array(rows*4);
  const root=new Float32Array(rows*2);
  const starboardLine=new Float32Array(sideRows*4),portLine=new Float32Array(sideRows*4),trim=new Float32Array(sideRows*4);
  const history=[contact,drive,water,starboardLine,portLine,trim];
  const uniforms={
    starboardLine:{value:starboardLine},portLine:{value:portLine},trim:{value:trim},
    root:{value:root},contact:{value:contact},drive:{value:drive},water:{value:water},
    atlas:{value:ctx.water?.atlas},density,clock:{value:0},climate:{value:new T.Vector2()},
    sunDir:{value:ctx.sunDir}
  };
  const material=new T.ShaderMaterial({
    defines:{ROWS:rows,SIDE_ROWS:sideRows},vertexShader:vertex,fragmentShader:fragment,uniforms,
    side:T.DoubleSide,transparent:true,forceSinglePass:true,depthWrite:false,
    blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneMinusSrcAlphaFactor,
    blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,blendEquationAlpha:T.AddEquation
  });
  const mesh=new T.Mesh(geometry,material);
  mesh.frustumCulled=false;mesh.renderOrder=12;mesh.name='Planing spray';
  mesh.visible=false;group.add(mesh);
  const current={},probe={},now=new Float64Array(26),prior=new Float64Array(26);
  let latest=-1,previous=-1,previousHullY=0;
  function write(i,t,f,back=0){
    for(let j=0;j<4;j++){
      const k=i*4+j;
      contact[k]=prior[j]+f*(now[j]-prior[j]);
      drive[k]=prior[j+4]+f*(now[j+4]-prior[j+4]);
      water[k]=prior[j+8]+f*(now[j+8]-prior[j+8]);
      if(i<sideRows){
        starboardLine[k]=prior[j+14]+f*(now[j+14]-prior[j+14]);
        portLine[k]=prior[j+18]+f*(now[j+18]-prior[j+18]);
        trim[k]=prior[j+22]+f*(now[j+22]-prior[j+22]);
      }
    }
    root[i*2]=prior[12]+f*(now[12]-prior[12]);
    root[i*2+1]=prior[13]+f*(now[13]-prior[13]);
    const j=i*4;
    contact[j]-=drive[j]*back;
    contact[j+2]-=drive[j+1]*back;
    contact[j+3]=t;
  }
  // Sample the ambient surface near the lower shoulder of the V in
  // launch.js. Store offsets from the centre height at release time.
  // With +z towards the bow, the port rail is at positive local x.
  function surface(side,along,beam){
    const {sim,water}=ctx;
    const x=now[0]+now[4]*along+now[5]*side*beam;
    const z=now[2]+now[5]*along-now[4]*side*beam;
    sim.sample(x,z,probe,true);
    return surfaceLevel(sim,z)+(probe.wave??0)+(water?.surfaceAt?.(x,z,probe)??0)-now[1];
  }
  function contactLine(side,k,fresh,dt){
    now[k]=surface(side,-1.2,.625);
    now[k+1]=surface(side,-.2,.653);
    now[k+2]=surface(side,.8,.58);
    // Use the change in depth at the forward shoulder. If the water
    // and hull rise together their motion cancels.
    const dz=now[k+2]-prior[k+2]-(now[22]-prior[22])+.8*(now[23]-prior[23])
      -.58*side*(now[24]-prior[24])+.09*(now[25]-prior[25]);
    const impulse=fresh?0:smooth(.12,1.08,dz/dt);
    const response=fresh?1:1-Math.exp(-dt*(impulse>prior[k+3]?26:12));
    now[k+3]=prior[k+3]+(impulse-prior[k+3])*response;
  }
  function update(){
    const {game,sim,params}=ctx;
    mesh.visible=false;
    if(!game?.active||!game.launch){previous=latest=-1;return;}
    const {rotation,position}=game.boat,t=game.elapsed,dt=t-previous;
    const s=Math.sin(rotation.y),c=Math.cos(rotation.y);
    const fresh=previous<0||dt<0||dt>.24||Math.hypot(position.x-prior[0],position.z-prior[2])>3;
    if(dt>1e-9||fresh){
      sim.sample(position.x,position.z,current,true);
      now[0]=position.x;now[2]=position.z;
      now[1]=surfaceLevel(sim,position.z)+(current.wave??0)+(ctx.water?.surfaceAt?.(position.x,position.z,current)??0);
      now[3]=t;now[4]=s;now[5]=c;
      now[6]=Math.max(0,game.speed-s*current.vx-c*current.vz);
      const turn=fresh?0:(s*prior[5]-c*prior[4])/dt;
      now[7]=clamp(.161*turn*game.speed-1.21*rotation.z,-1,1);
      now[8]=current.vx;now[9]=current.vz;
      // Relative vertical speed cancels the mean stage, whether the lake
      // is rising or the entire boat is simply riding up the same wave.
      const closing=fresh?0:((now[1]-prior[1])-(position.y-previousHullY))/dt;
      const pressure=smooth(.09,.91,closing);
      const response=fresh?0:1-Math.exp(-dt*(pressure>prior[10]?31:10));
      now[10]=fresh?0:prior[10]+(pressure-prior[10])*response;
      now[11]=game.throttle;
      // Keep the independent two-station retreat for the ballistic
      // droplets. The continuous sheet samples the local waterline below.
      const heel=Math.abs(rotation.z);
      const gain=Math.sign(rotation.z)*smooth(.045,.14,heel)*smooth(2.,6.,now[6]);
      now[12]=now[13]=0;
      if(gain){
        // A short wave under the keel may miss the outside plank.
        // Follow the hull's planing lift through that wave.
        const lift=(game.planingLift??0)+.64*heel-.093;
        const slope=1/(.45+heel),rim=.055-.09*heel;
        now[12]=gain*clamp(rim+slope*(lift+1.15*rotation.x),0,.125);
        now[13]=gain*clamp(rim+slope*(lift-.25*rotation.x),0,.18);
      }
      // Pack the vertical projection once, outside the vertex loop.
      now[22]=position.y-now[1];now[23]=Math.sin(rotation.x);
      const cp=Math.cos(rotation.x);
      now[24]=cp*Math.sin(rotation.z);now[25]=cp*Math.cos(rotation.z);
      contactLine(-1,14,fresh,dt);
      contactLine(1,18,fresh,dt);
      previousHullY=position.y;
      const last=Math.floor(t*hz+1e-7);
      if(fresh){
        prior.set(now);latest=last;
        for(let i=1;i<rows;i++){
          const age=t-(last+1-i)/hz;
          write(i,age,1,age*game.speed);
        }
      }else{
        const add=last-latest;
        if(add>0){
          for(const buf of history)buf.copyWithin(4+add*4,4);
          root.copyWithin(2+add*2,2);
          for(let i=1;i<=add;i++){
            const when=(last+1-i)/hz;
            write(i,t-when,clamp((when-previous)/dt,0,1));
          }
        }
        latest=last;
      }
      write(0,0,1);
      for(let i=1;i<rows;i++)contact[i*4+3]=Math.max(0,t-(last+1-i)/hz);
      previous=t;prior.set(now);
    }
    uniforms.clock.value=t;
    uniforms.climate.value.set(params.warm||0,params.storm||0);
    mesh.visible=game.speed>.55&&params.view==='natural'&&(!ctx.submerged||ctx.waterline)&&!!ctx.water?.atlas;
  }
  function retreat(side,along){
    return Math.max(0,side*(root[0]+(root[1]-root[0])*clamp(.82+.71*along,0,1)));
  }
  return {update,mesh,retreat,get impact(){return water[2]},get speed(){return drive[2]}};
}
