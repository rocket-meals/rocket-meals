import {poolVolumeGLSL} from './pool-volume.js';
import {fallImpacts} from './landings.js';

// Use the same wet landings as the solver. A surface impact fan is
// wider than the submerged air column, especially between neighboring jets.
const columns=fallImpacts.filter(hit=>hit.y<2).map(({x,z,rx,rz,strength})=>
  `airColumn(p-vec2(${x.toFixed(3)},${z.toFixed(3)}),vec2(${rx.toFixed(3)},${rz.toFixed(3)}),${strength.toFixed(3)})`
).join('+\n             ');

// The raised surface and bubbles on its lower face are drawn by the
// water mesh. Below that, integrate only the segment up to the first
// opaque hit. The wake continues to use its moving height texture.
export const aeratedDiveGLSL=/* glsl */`
  uniform bool volumeReady;
  uniform float flowTime;
  ${poolVolumeGLSL}
  vec4 airColumn(vec2 d,vec2 radius,float strength){
    float reach=max(d.y,0.);
    vec2 uv=d/(radius*vec2(.86,.55)+vec2(.42,.43));
    float core=1.-smoothstep(.065,1.28,dot(uv,uv));
    float across=d.x/(radius.x+.57+.23*reach);
    float spread=1.-smoothstep(.03,1.,.76*across*across+.0118*reach*reach);
    float tail=spread*smoothstep(-1.25,.27,d.y);
    return (.47+.53*strength)*vec4(vec2(1.96*across,.83+.41*reach)*tail,core,tail);
  }
  vec4 analyticJet(vec2 p,float dip){
    vec4 fan=${columns};
    fan.xy/=max(1.,fan.w);
    fan.zw=min(fan.zw,vec2(1.));
    // Nominal gas fraction under the central jet is about .13, .09,
    // .05 and .02 at successive layers. Preserve a thin dispersed tail.
    float entrained=.144*fan.z*exp(-dip*(.23+.35*dip));
    return vec4(fan.x,-2.6*fan.z+.15,fan.y,entrained+.00095*fan.w*exp(-dip*.45));
  }
  uniform highp sampler3D plumeNoise;
  // Sample overlapping backtraces in the local 3D current. The short
  // integration window limits distortion where the descending jet turns.
  vec4 filaments(vec3 p,vec3 velocity,float air,float cover,float t){
    const mat3 turn=mat3(.8,.48,.36,-.6,.64,.48,0.,-.6,.8);
    vec3 q=turn*p*(1./4.8);
    const vec3 stagger=vec3(.048,-.085,.033);
    const vec3 shift=vec3(.237,.429,.773);
    float limit=sqrt(1.+.052*dot(velocity,velocity));
    // Use the phase rate along a moving trajectory. Adjacent eddies can
    // renew at different times without speeding up the downward jet.
    vec3 push=turn*velocity/(4.8*(1.28*limit+dot(stagger,velocity)));
    vec2 age=clock*1.28+dot(p,stagger)+vec2(.0,.5);
    vec2 phase=fract(age);
    // Reseed a trace only at zero weight, hiding each reset.
    vec3 u=q-push*(phase.x-.5)+fract(floor(age.x)*shift);
    vec3 v=q-push*(phase.y-.5)+fract(floor(age.y)*shift);
    vec4 a=textureLod(plumeNoise,u,0.);
    vec4 b=textureLod(plumeNoise,v+vec3(.371,.615,.238),0.);
    float w=smoothstep(.0,.5,abs(phase.x-.5));
    // Maintain variance during the crossfade. Resolve smaller eddies
    // only in the inner, aerated part of the cloud.
    float norm=inversesqrt(1.-2.*w*(1.-w));
    vec4 c=(mix(a,b,w)-.5)*norm;
    // Recenter the pocket section channel (tile mean .4247).
    c.b+=.0753*norm;
    // Rank the red channel after paired trilinear sampling. A cubic
    // fit to the log odds also retains sparse packets in dilute cells.
    float x=c.r;
    float rank=1./(1.+exp2(((43.85*x-1.33)*x+16.155)*x-.06292));
    float edge=(cover-rank)/max(.0001,cover*(1.-cover));
    c.a=smoothstep(-1.,1.,edge);
    if(air<.0014||(volumeReady&&edge<=-1.))return c;
    // Let the coarse eddies move the small pockets without folding
    // their bright rims. The last lane stores signed vertical relief.
    vec3 warp=vec3(-.17,.51,.37)+c.gbr*.014;
    // Different packets entrain a different size distribution. Renew
    // each octave's scale only at its zero-weight reseed.
    vec2 scale=vec2(5.4,9.5)+4.5*fract(floor(age)*vec2(.618,.754)+vec2(.21,.72));
    vec4 f=textureLod(plumeNoise,(u+warp)*scale.x,0.);
    vec4 g=textureLod(plumeNoise,(v+warp)*scale.y+.32,0.);
    vec4 fine=(mix(f,g,w)-.5)*norm;
    fine.b+=.0753*norm;
    float inner=smoothstep(.0014,.003,air);
    float rough=clamp(1.83*fine.r,-.58,.58);
    c.a=mix(c.a,smoothstep(-.42,.42,edge+rough),inner);
    c.g+=.36*inner*fine.g;
    // Shift part of the light variation from large billows to the
    // bright top and shaded underside of each advected pocket.
    float visibility=1.-.44*smoothstep(3.5,8.4,t);
    c.b+=inner*(visibility*(.31*fine.b+1.76*fine.a)-.74*c.b);
    return c;
  }
  vec4 bubblesAlongRay(vec3 origin,vec3 dir,float depth,float entry,float direct){
    // Fixed shells prevent a distant rock from shifting every sample
    // in the foreground cloud. Clip only the final segment at that rock.
    const float travel=12.;
    float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
    vec3 radiance=vec3(0.);
    float through=1.;
    #ifdef ECONOMY
      const int count=7;
    #else
      const int count=13;
    #endif
    #ifndef ECONOMY
      // One refracted angle for the mean water surface.
      float slant=1./(-refract(-sunDir,vec3(.0,1.,.0),.7502).y);
    #endif
    float ds=travel/float(count);
    for(int k=0;k<count;k++){
      float s=float(k)/float(count);
      float start=travel*s*(.65+.35*s);
      if(start>=depth)break;
      float span=min(depth-start,ds*(.65+.7*(s+.5/float(count))));
      float t=start+span*(.5+offset*.012);
      vec3 pos=origin+dir*t;
      float dip=max(.0,entry-dir.y*t);
      vec2 cell=poolUV(pos.xz);
      float weight=poolWeight(cell);
      if(weight<.001 || dip>3.7)continue;
      vec4 jet;
      #ifndef ECONOMY
      if(volumeReady){
        jet=poolJet(cell,dip,flowTime);
      }else
      #endif
      {
        jet=analyticJet(pos.xz+vec2(.03,-.09)*dip-vec2(0.,.1),dip);
      }
      if(jet.a<.00003)continue;
      float down=smoothstep(.15,2.18,-jet.y);
      float core=smoothstep(.005,volumeReady ? .125 : .075,jet.a);
      // The coarse tracer measures an average over the cell. Partition it
      // into intermittently aerated packets and their clear gaps, letting
      // the descending jet fill more of the cell than a dispersed return.
      float pocket=max(jet.a,min(23.*jet.a,mix(.55,.138,down)));
      // The analytical fallback has a thin dispersed tail. Economy
      // uses seven ray segments. Resolve less concentration contrast
      // and retain a fractional cover even between the visible packets.
      if(!volumeReady)pocket=max(jet.a,min(1.68*jet.a,.118));
      float cover=jet.a/pocket;
      vec4 clump=filaments(pos,jet.xyz+vec3(.0,.17-.09*core,.0),jet.a,cover,t);
      if(!volumeReady)clump.a=mix(cover,clump.a,.49);
      if(clump.a<.001)continue;
      float rate=pocket*(29.+85./(1.+340.*pocket));
      // Immediately at the port individual bubbles carry the highlights.
      float trapped=clump.a*(1.-exp(-rate*weight*span))*smoothstep(.17,1.27,t);
      // Faster downwelling air carries a bright surface connection.
      // Below it the return flow reflects cooler, diffuse light.
      float fast=smoothstep(.45,5.1,-jet.y);
      float shape=clamp(1.+2.61*clump.b-1.82*clump.g,.12,2.87);
      float toward=.71+.53*down+.13*direct;
      vec3 flux;
      #ifndef ECONOMY
      if(volumeReady){
        // Approximate the column above this packet with the same
        // gas-to-water ratio at half the hydrostatic head. The
        // coefficient is rho*g/(2*p_atm), in inverse metres.
        float h=.04841*dip;
        float above=jet.a*(1.+2.*h)/(1.+h*(1.+jet.a));
        float directSun=exp(-dip*slant*(.26+6.4*above));
        // Diffuse fill survives in the shadow of the denser bubbles.
        float surround=exp(-dip*(1.38-.57*down));
        float view=.81+.33*smoothstep(-.18,.58,dir.y);
        vec3 ambient=mix(vec3(.53,.76,.79),vec3(.85,.925,.921),down);
        vec3 field=ambient*surround*.72+vec3(.995,.974,.915)*directSun*(.48+.16*direct);
        float source=(.072+.33*core+.21*down+.26*fast)*toward;
        flux=vec3(.005,.027,.022)+field*source*shape*view;
      }else
      #endif
      {
        float diffuse=exp(-dip*(1.53-.63*down))*(.068+.33*core+.21*down+.26*fast);
        vec3 tint=mix(vec3(.63,.83,.84),vec3(.989,.988,.901),down);
        flux=vec3(.006,.039,.031)+tint*diffuse*shape*toward;
      }
      vec3 trans=exp(-vec3(.154,.113,.117)*t);
      radiance+=through*trapped*mix(vec3(.008,.061,.056),flux,trans);
      through*=1.-trapped;
      if(through<.015)break;
    }
    return vec4(radiance*(.21+.79*light),through);
  }
`;
