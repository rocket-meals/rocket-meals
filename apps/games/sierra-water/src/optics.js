import {level} from './world.js';
import {causticGLSL} from './caustics.js';
import {clearWaterGLSL} from './lake-optics.js';
// The bed pass supplies reflected light from the sediments. Attenuate both
// its trip from the sky to the bed and its shorter return trip to the surface.
export const opticsGLSL = /* glsl */`
  uniform vec4 sunWater;
  ${clearWaterGLSL}
  vec3 scatter(vec3 load,float sun,float bedSun,float path,float drop,vec3 bottom,float agitation,float lift,vec3 N,vec3 V){
    float sediment=smoothstep(.105,.55,load.b);
    float h=clamp(load.g+lift*.48,.0,7.);

    // The river carries more coloured material than the clear mountain
    // lake. Dissolved colour and suspended sediment attenuate separately.
    float lake=smoothstep(170.,201.,vWorld.z);
    // Incident solar flux loses the reflected part. On emergence at the
    // surface the bed radiance scales by (n_air/n_water)^2. The outgoing
    // Fresnel factor is already in the final environment blend.
    // On the lake, use the vertical distance to the refracted hit, even
    // where an immersed boulder interrupts the full column. The sky is
    // diffuse. Integrating the transmitted flux from a uniform dome
    // gives T = .93359 and a mean path of 1.193 times the vertical drop.
    // The bed's incoming ray decides the direct/diffuse split.
    // Keep the eye-side surface illumination for the scatter source.
    float clear=saturate(bedSun)*sunWater.w;
    float inlet=smoothstep(149.,175.,vWorld.z)*smoothstep(.015,.35,min(h,path));
    float downPath=mix(h*1.27,drop*mix(1.193,sunWater.x,clear),inlet);
    downPath=min(downPath,path*1.95);
    float L=path+downPath;
    float factor=mix(1.,.56278*mix(.934,1.-sunWater.y,clear),inlet);
    // The sheltered bars still show their warm substrate. Farther out,
    // longer paths through clear lake water favour the blue-green bands.
    // Limit by the actual return path where a rock interrupts the column.
    float clearBasin=.83*lake*smoothstep(1.18,4.14,min(h,path))*(1.-sediment)
                    *smoothstep(.38,1.13,climate.z);
    vec3 extinction=mix(vec3(.91,.65,.747),vec3(.723,.377,.344),lake)
                   +vec3(.68,1.28,1.62)*sediment-vec3(.032,.05,.084)*clearBasin;
    // In the deep scour pocket, settling removes fine material between
    // pulses. Approach the submerged camera's clear-water attenuation.
    // Keep the transported silt and shallows at the channel values.
    float pocket=smoothstep(-35.,-32.,vWorld.z)*(1.-smoothstep(-21.,-13.,vWorld.z));
    float flush=pocket*smoothstep(.45,1.55,min(h,path))*(1.-sediment);
    extinction-=vec3(.364,.311,.378)*flush;

    // Clear-water estimate. Absorption acts along both segments. A
    // narrow beam loses more light than the diffuse downwelling flux.
    float settled=smoothstep(187.,208.,vWorld.z)*(1.-sediment);
    vec3 tau=lakeOpticalDepth(path,downPath,drop);
    vec3 transmission=exp(-mix(extinction*L,tau,settled)/climate.z);
    // Only the path from the bed to the surface veils the view.
    vec3 veil=1.-transmission;
    if(settled>0.)veil=mix(veil,1.-exp(-lakeExtinction*path/climate.z),settled);
    vec3 green=vec3(.0015,.0098,.0068)
             +vec3(.009,.026,.017)*exp(-.88*h);
    vec3 source=mix(green,vec3(.116,.075,.03),sediment);
    source*=mix(vec3(.145,.231,.297),vec3(1.,1.06,.99),sun)*(.91+.18*agitation);
    // Diffuse skylight entering the open basin still scatters toward a
    // downward-looking eye in terrain shadow. Keep this weak at grazing
    // angles and on the shallow gravel bars where the bed supplies light.
    float openWater=smoothstep(149.,178.,vWorld.z)*smoothstep(.43,1.96,h)*(1.-sediment);
    openWater+=.74*flush;
    float escape=smoothstep(.105,.78,dot(V,N));
    float sunward=clamp(.66+1.74*dot(N.xz,sunDir.xz),.22,1.21);
    vec3 basin=vec3(.0023,.0167,.0144)+vec3(.003,.012,.008)*sun*sunward;
    float focus=1.+escape*clamp(1.56*dot(N.xz,sunDir.xz),-.36,.60);
    // Skylight scattered back from the water column is visible even in
    // mountain shadow. Wave facets modulate the return near the horizon.
    float aperture=.15+.85*smoothstep(.065,.52,dot(V,N));
    vec3 skyReturn=vec3(.008,.026,.058)+vec3(.003,.008,.018)*sun*sunward;
    basin=basin*(.28+.82*escape)+skyReturn*clearBasin*aperture
        *(1.-.59*climate.x)*(1.-.64*climate.y);
    source+=basin*openWater*(.83+.31*agitation)*focus*(1.-.34*climate.x);
    return source*veil+bottom*vec3(1.02,1.015,.951)*transmission*factor;
  }

  // Keep a second slope for the orientation of a group of glittering
  // facets. Both depend on the same evolving spectrum.
  uniform vec4 rainArea;
  vec2 surfaceWind(vec2 p,vec2 distortion,float foamZone,out vec2 longSlope){
    vec2 impact=vec2(0.);
    if(climate.y>.001){
      vec2 uv=(p-rainArea.xy)*rainArea.z;
      float fade=1.-smoothstep(.36,.5,max(abs(uv.x),abs(uv.y)));
      vec4 ring=texture2D(rainMap,.5+uv)*fade;
      impact=(ring.rg-ring.ba)*(.37*climate.y)*(1.-.81*foamZone);
    }
    float reach=smoothstep(135.,174.,p.y);
    float exposure=mix(1.,vProfile.y,reach);
    #ifdef SPECTRAL
      // Limit the short tail of the long band over the lake. Use the
      // projected footprint when it covers more than the filter width.
      float nearWater=reach*(1.-smoothstep(20.,68.,vClip.w));
      float lod=max(1.055*nearWater,1.3*reach*smoothstep(24.,80.,vClip.w));
      vec2 dp=p*(float(textureSize(windMap,0).x)/26.4);
      vec2 dx=dFdx(dp),dy=dFdy(dp);
      lod=max(lod,.5*log2(max(1.,max(dot(dx,dx),dot(dy,dy)))));
      #ifdef SHOAL
        // Differentiate the coordinate transform for the wave normals.
        vec2 macro=textureLod(windMap,(p+vShoal.x*windBearing)/26.4,lod).rg-.5;
        macro=(macro+dot(macro,windBearing)*vShoal.yz)*vShoal.w;
      #else
        vec2 macro=textureLod(windMap,p/26.4,lod).rg-.5;
      #endif
      vec2 q=p+.16*macro+.23*distortion;
      #ifdef SIMPLE_SHADOW
        // At the short band's scale the other two channels contain
        // metre-scale slopes. Reuse them on the coarse lake surface.
        vec4 shortBand=texture2D(windMap,q/5.82)-.5;
        vec2 micro=shortBand.ba;
      #else
        vec2 micro=texture2D(windMap,q/5.82).ba-.5;
      #endif
      mat2 rotation=mat2(.891,.454,-.454,.891);
      // The capillary band resolves to a few cm beneath the observer.
      // Let the mip chain retire it as the footprint on the lake grows.
      vec2 fine=texture2D(windMap,rotation*(q+.061*micro)/mix(1.719,.962,reach)).ba-.5;
      // Short transverse ripples break long horizontal glints into
      // brief flashes while passing underneath the long swell.
      mat2 chop=mat2(.2079,.9781,-.9781,.2079);
      vec2 bent=q+.124*micro+.016*fine;
      // Lengthen the crossing waves as the channel opens. Integrate the
      // smoothstep to change wavelength without stretching the phase
      // by the distance from the world origin. Keep the waves anchored
      // when the eye, field of view or resolution changes.
      float ramp=clamp((p.y-135.)/39.,0.,1.);
      float along=19.5*ramp*ramp*ramp*(2.-ramp)+max(0.,p.y-174.);
      vec2 phase=vec2(bent.x*reach,along+(bent.y-p.y)*reach);
      vec2 channel=bent/2.67+(vec2(1.7,.86)/26.4-1./2.67)*phase;
      // A second integrated ramp turns the oblique crests as the
      // valley opens. Integrating along z avoids a phase jump or a
      // spurious frequency spike at the mouth of the lake.
      float s=clamp((p.y-160.)/14.,0.,1.);
      float basin=s*s*(3.-2.*s);
      float path=7.*s*s*s*(2.-s)+max(0.,p.y-174.)+(bent.y-p.y)*basin;
      channel+=(vec2(.60*phase.x*basin,0.)+vec2(1.32,.38)*path)/26.4;
      vec4 crossing=texture2D(windMap,chop*channel,2.05*reach)-.5;
      vec2 groupTilt=micro;
      micro+=(.612+.19*reach)*transpose(chop)*crossing.ba;
      // Small surface ripples grow in streaks of wind sweeping down the
      // lake. The large waves continue to travel through sheltered water.
      vec2 air=p-gustClock*vec2(.698,2.61);
      vec4 patchWind=texture2D(atlas,(air+.65*macro)*vec2(.019,.015));
      float gust=.43+.57*smoothstep(.32,.724,patchWind.b+.41*(patchWind.g-.5));
      // Bias the capillary energy toward the windward part of the
      // shoulder. In the lee of a crest the longer wave reflects cleanly.
      float height=vWorld.y-(${level(170).toFixed(4)})-vProfile.z;
      float facing=(1.-2.*headSea)*dot(macro,vec2(.46,.89));
      float cap=smoothstep(-.036,.044,height+.114*facing);
      float shortEnergy=(.33+.67*exposure)*(gust+reach*.324)
                        *mix(1.,.10+.94*cap*cap,.79*nearWater);
      float amount=(.72+.38*reach)*(1.-.61*foamZone)*windForce;
      macro*=(.385+.148*reach)*(1.+.37*nearWater);
      // The crossing waves turn the reflected sky in azimuth. Filter
      // the longitudinal tilt more strongly at low viewing angles so
      // the many small slopes in a group can still resolve independently.
      macro*=mix(vec2(1.),vec2(.95,1.05),nearWater);
      // The two other channels hold the long-wave slopes.
      // Share them between the reflection, refracted bed and sun path
      // so a single passing wave can turn a group of small glints.
      vec2 secondary=transpose(chop)*crossing.rg;
      vec2 response=vec2(.5246,.3416);
      // The sheared phase turns the normal too. Retain about half
      // of this extra longitudinal slope at grazing incidence.
      secondary.y+=.5544*basin*secondary.x;
      response=mix(response,vec2(.6505,.3109),basin);
      #ifdef SIMPLE_SHADOW
        // A grazing pixel spans many crests. Mask the short-normal
        // contribution there so streaks of sky do not become solid bars.
        float resolved=smoothstep(.075,.185,normalize(cameraPosition-vWorld).y);
        response*=1.-.90*basin*(1.-resolved);
      #endif
      macro+=nearWater*(secondary*response*vec2(.855,1.254)-.449*macro);
      #ifdef SIMPLE_SHADOW
        macro+=nearWater*basin*.80*resolved*shortBand.rg;
      #endif
      longSlope=(macro+groupTilt*.14*(.55+.45*exposure))*amount*(1.-.079*reach-.042*nearWater);
      // Most facets stay smooth. Cross seas occasionally align and form
      // steep little ridges that flash outside the main path of sunlight.
      vec2 ripples=(.468*micro+transpose(rotation)*fine*(.262+.194*reach))*(1.-.145*reach);
      float ridges=smoothstep(.0114,.0324,dot(ripples,ripples))*reach;
      ripples+=ridges*ripples*vec2(.13,.31);
      return impact+(macro+shortEnergy*ripples)*amount;
    #else
      vec2 q=p+.14*distortion;
      vec2 d=texture2D(windMap,q/7.2,-.34*reach).rg-.5;
      longSlope=.46*d*(1.-.54*foamZone)*windForce;
      vec2 s=texture2D(windMap,(q+.082*d)/2.1).ba-.5;
      vec2 fine=texture2D(windMap,mat2(.71,.702,-.702,.71)*q*.73+.08*s).ba-.5;
      mat2 turn=mat2(.391,.92,-.92,.391);
      // At low incidence the fine capillary band no longer resolves.
      // Replace it gradually with a crossing sample of the metre-scale
      // band. Both use the same wave clock and one texture lookup.
      float distant=reach*smoothstep(14.,56.,vClip.w);
      vec4 crossBand=texture2D(windMap,turn*(q+.087*fine)/3.96);
      vec2 shortWave=mix(crossBand.ba,crossBand.rg,distant)-.5;
      return impact+((.46*d+(.28*s+.19*fine+.239*transpose(turn)*shortWave)*(.33+.67*exposure))
                   *vec2(1.22,.99))*(1.-.54*foamZone)*windForce;
    #endif
  }

  float filmFresnel(vec3 V,vec3 N,float path){
    // Average the squared amplitudes of the perpendicular and parallel
    // polarizations. v is the cosine of the incident angle in air.
    float v=saturate(dot(V,N));
    float t=sqrt(.43722+.56278*v*v);
    float rs=(v-1.333*t)/(v+1.333*t);
    float rp=(t-1.333*v)/(t+1.333*v);
    float f=.5*(rs*rs+rp*rp);
    if(climate.w>.5){
      // Project the camera's vertical analyser into the transverse plane.
      // Its alignment with the s basis varies across a wide lens and
      // from facet to facet. Preserve 6% of the unfiltered signal.
      vec3 up=vec3(viewMatrix[0].y,viewMatrix[1].y,viewMatrix[2].y);
      vec3 analyser=up-V*dot(V,up);
      vec3 perpendicular=cross(V,N);
      float a=dot(analyser,perpendicular);
      float s2=saturate(a*a/max(1.e-6,dot(analyser,analyser)*dot(perpendicular,perpendicular)));
      f=mix(f,mix(rp*rp,rs*rs,s2),.94);
    }
    return f*(.43+.57*smoothstep(.0,.13,path));
  }

  // Reflect the finite solar disk in a rough interface. Include the
  // subpixel normal variance so highlights narrow continuously toward us.
  vec3 directSun(vec3 V,vec3 N,vec2 longSlope,float vis,float rough,float arcFresnel){
    float nv=saturate(dot(N,V));
    float nl=saturate(dot(N,sunDir));
    vec3 R=2.*nv*N-V;
    float ldotr=saturate(dot(R,sunDir));
    vec3 toRay=R-sunDir*ldotr;
    float s=.00465;
    vec3 closest=normalize(sunDir+toRay*min(1.,s*inversesqrt(max(.000001,dot(toRay,toRay)))));
    vec3 H=normalize(V+closest);
    float nh=saturate(dot(N,H));
    float hv=saturate(dot(H,V));
    float fresnel=.0204+.9796*pow(1.-hv,5.);
    vec3 sx=dFdx(N);
    vec3 sy=dFdy(N);
    float lake=smoothstep(148.,173.,vWorld.z);
    float variance=mix(.088,.039,lake)*(dot(sx,sx)+dot(sy,sy));
    float a=.009+.014*rough+.028*smoothstep(8.,50.,vClip.w);
    float aa=a*a+min(.0034,variance);
    // Area-preserving anisotropic GGX. Align the longer unresolved slope
    // distribution with the short-band wind (0.26 rad from +z). Leave the
    // river's impact-driven foam isotropic. The width ratio is empirical.
    float ratio=1.+.208*lake*min(1.,windForce)*(1.-rough);
    vec3 tangent=vec3(.25708,0.,.96639);
    tangent-=dot(tangent,N)*N;
    float along=dot(tangent,H);
    float residual=max(0.,1.-nh*nh);
    float along2=min(residual,along*along/max(.001,dot(tangent,tangent)));
    float dn=along2/ratio+(residual-along2)*ratio+nh*nh*aa;
    float D=aa/(3.14159265*dn*dn);
    float mask = smoothstep(.001,.09,nl)*smoothstep(.0,.047,nv);
    float reflection=min(25.,D*fresnel*mix(.238,.183,lake)/max(.19,nv));
    // Much of the reflected light at dusk comes from the arc of sky
    // immediately around the sun, broad across the horizon and narrow in
    // elevation. Keep this separate from the bright unscattered disk.
    float spread=1.-smoothstep(.226,.415,sunDir.y);
    #ifdef SPECTRAL
      float basin=smoothstep(160.,174.,vWorld.z);
    #endif
    // Uniform branch. High sun over the chute needs none of the low
    // sky terms. Keep the facet derivatives outside of this branch.
    float close=smoothstep(.143,.34,V.y);
    float haze=0.,cluster=1.,fringe=0.,altitude=R.y;
    if(spread>0.){
      vec3 source=R;
      float bank=0.,core=1.,halo=0.;
      if(lake>.0){
        // A long face redirects the solar arc and the many little
        // specular points riding it. Compute once per fragment using
        // the filtered slope. No second reflection render is involved.
        vec3 face=normalize(mix(vPlane+vec3(longSlope.x,0.,longSlope.y),N,.092));
        vec3 groupRay=reflect(-V,face);
        source=mix(R,groupRay,.74*lake);
        altitude=mix(R.y,groupRay.y,.77*lake);
        float tilt=groupRay.y-sunDir.y;
        float across=dot(groupRay.xz,sunDir.zx*vec2(1.,-1.));
        float wing=smoothstep(.028,.232,abs(across));
        float side=2.2606893*exp(-201.24*tilt*tilt-15.*across*across)*wing*smoothstep(.08,.28,source.y);
        core=exp(-108.*(1.-saturate(dot(groupRay,sunDir))));
        cluster=.14+1.23*core+19.*side*wing;
        fringe=2.8*side*spread;
        bank=smoothstep(.112,.29,V.y)*lake*spread;
        float offset=source.y-sunDir.y;
        halo=.072*core*smoothstep(.0,.19,groupRay.y)+.33*side*exp(-71.*offset*offset);
      }
      float phi=saturate(dot(normalize(source.xz+.00001),normalize(sunDir.xz+.00001)));
      // The angular falloff of four sky components can share a single
      // logarithm. Keep the broad haze even behind a tree in silhouette.
      float horizon=lake*(1.-smoothstep(.125,.291,V.y));
      float elev=source.y-.61*sunDir.y;
      float widthFactor=1.-.216*horizon;
      #ifdef SPECTRAL
        widthFactor+=.64*basin;
      #endif
      vec4 horizontal=vec4(15.,29.+92.*close,68.*widthFactor,76.*widthFactor+119.*close);
      vec4 vertical=vec4(48.,723.+2090.*close,12.,215.+660.*close);
      vec4 haloLight=exp2(log2(max(.000001,phi))*horizontal-(1.442695*elev*elev)*vertical);
      // Broaden the arc over the range of slopes around each face.
      // The 1:2:1 weights give an RMS spread of .081 when the wind
      // and morning sky are at full strength.
      float roughArc=lake*sunWater.z*min(1.,windForce);
      float incidence=mix(V.y,altitude,.18*roughArc);
      float shift=.11455*roughArc;
      vec3 elevations=vec3(incidence-shift,incidence,incidence+shift);
      vec3 arc=1.-smoothstep(.084,.223+.019*lake,elevations);
      float distanceFade=mix(arc.y,.5*(arc.x+arc.z),.5)*(1.+1.24*lake);
      haze=dot(haloLight,vec4(.255,3.92,3.51*distanceFade,3.47*(1.+.14*horizon)))
           *(arcFresnel*2.15+.024)*spread;
      haze=haze*(1.-bank*.903*(1.-core))+bank*halo;
    }
    // A tree can block the solar disk without hiding the surrounding sky.
    float penumbra=mix(.49+.51*vis,1.,.316*lake)*smoothstep(-.084,.122,altitude);
    penumbra*=1.-lake*(.45+.215*close);
    #ifdef SPECTRAL
      // A low reflected ray sees more of the forest and less bright
      // sky. Mask the diffuse arc separately from the solar disc.
      penumbra*=1.-.79*basin*(1.-smoothstep(.045,.21,altitude));
    #endif
    float clear=vis*vis*mix(1.,.58,spread);
    float shoulder=(.51+.122*lake)*pow(nh,320.)*(.124+.68*fresnel);
    // A second population of short facets reflects the solar disc in
    // isolated flashes. Their orientation follows the wave clock in
    // world space. The position of the reflection follows the half-vector.
    float flashes=0.;
    float activity=lake*min(1.,windForce)*(1.-smoothstep(.06,.41,rough));
    float blend=activity*spread;
    // The water vertices carry the lake range through camera turns.
    float sunRange=vClip.w;
    #ifdef USE_FOG
      sunRange=vFogDepth;
    #endif
    vec2 pixelX=dFdx(vWorld.xz),pixelY=dFdy(vWorld.xz);
    if(activity>.0001 && V.y>.065 && V.y<.676) {
      // Mild elongation along the channel keeps the sun in small,
      // broken groups on the flats. The columns scale the two world
      // axes by 1.217 and .997 before the fixed rotation.
      const mat2 turn=mat2(.73441,-.67871,.67871,.73441);
      const mat2 coord=mat2(.8936473,-.8258702,.6769428,.7324977);
      #ifdef SPECTRAL
        const float size=2.51;
      #else
        const float size=1.76;
      #endif
      vec4 facets=textureGrad(windMap,coord*vWorld.xz/size,
                             coord*pixelX/size,coord*pixelY/size)-.5;
      vec2 rip=transpose(turn)*facets.ba;
      // The coarse band at the same footprint estimates which side
      // of a ripple train faces the wind. The sheltered side receives
      // fewer flashes, with a neutral gain halfway through a wind turn.
      float windSide=1.-2.*headSea;
      float flank=windSide*dot(facets.rg,vec2(.46,.89));
      float glitter=mix(1.,2.66*smoothstep(-.104,.184,flank),
                        .71*spread*abs(windSide));
      vec2 slope=rip*(2.82*min(windForce,1.13));
      vec3 facet=normalize(N+vec3(slope.x,0.,slope.y));
      float alignment=saturate(dot(facet,H));
      // Integrate a broader lobe as one pixel covers more of the small
      // waves. Preserve its projected power while reducing aliasing.
      float area=abs(pixelX.x*pixelY.y-pixelX.y*pixelY.x);
      const float facetVariance=.001125;
      float aa2=facetVariance*1.63+min(.006,area*.72);
      float spot=aa2/(aa2+max(0.,1.-alignment*alignment));
      float exposed=(.14+.86*vis)*smoothstep(.01,.124,dot(facet,sunDir))
                                     *smoothstep(.05,.17,dot(facet,V));
      float edge=1.53*(.081+.919*smoothstep(.001,.119,residual));
      float weight=smoothstep(.065,.233,V.y)*(1.-smoothstep(.395,.676,V.y));
      // Near the eye a short ripple can face the sun even on a dark
      // supporting wave. Recover the ordinary facet weight at low sun,
      // leaving bright groups and the steep-angle fade untouched.
      cluster=max(cluster,spread*smoothstep(.307,.51,V.y));
      float energy=facetVariance*.75*min(15.1,105.*fresnel);
      // At low sun the reflection can come from short ripples tilted
      // across the shoulder of a swell, outside the long face's glint.
      // Widen the same lobe only for oblique half-vectors. Let the
      // resolved facets take over within arm's reach of a low camera.
      float flankLight=spread*smoothstep(.037,.169,dot(H.xz,H.xz))
                      *smoothstep(.074,.257,V.y)*smoothstep(.70,2.12,sunRange);
      float glint=(.686*fringe+3.17*flankLight)*exp(-(181.-99.*flankLight)*(1.-alignment));
      flashes=glitter*weight*activity*exposed*(cluster*edge*energy/aa2*spot*spot+glint);
    }
    // Share direct sunlight between the two populations. The smooth
    // mirror, scattered skylight and foam never get a glitter texture.
    reflection*=1.-(.942+.04*close)*blend;
    haze*=(1.-.71*close*blend)*(1.+lake*.085*(1.-close));
    float dist=1.-.79*smoothstep(47.,135.,sunRange);
    vec3 warmth=mix(vec3(1.,.956,.908),vec3(1.,.489,.173),climate.x);
    float disk=flashes*(1.-.312*lake*spread*close)+(reflection+shoulder)*mask*clear;
    haze*=1.+.257*(1.-close)*lake*spread;
    if(climate.w>.5){
      // Direct glints reflect at H, including when the pixel normal
      // misses the disc. Use the analyser relative to the unfiltered
      // radiance already in the lobe. The sky arc has its own Fresnel.
      // h = n cos(i) cos(t), z = sin²(i), n = 1.333. The fraction
      // (Rs - Rp)/(Rs + Rp) equals 2 h z / (h² + z²). The lens
      // keeps 6% of the unfiltered light, so 1.88 = 2 * .94.
      vec3 up=vec3(viewMatrix[0].y,viewMatrix[1].y,viewMatrix[2].y);
      float upView=dot(V,up),upCross=dot(up,cross(V,H));
      float h=hv*sqrt(.776889+hv*hv),z=1.-hv*hv;
      float projected=clamp(upCross*upCross/max(1.e-6,1.-upView*upView),0.,z);
      disk*=1.+1.88*h*(2.*projected-z)/(h*h+z*z);
    }
    return warmth*(disk*vSunBeam+haze*penumbra)*dist*(1.-.987*climate.y);
  }

  // Correct the range of a planar reflection with the previous mirror depth.
  // A shoreline a few cm from the reflection point should barely shift,
  // while distant trees and sky see the full angular deviation of the wave.
  vec3 riverMirror(vec3 V,vec3 N,float rapid,vec3 nearWater){
    vec2 base=vMirror.xy/max(.0001,vMirror.w);
    vec3 incident=reflect(-V,N);
    vec3 upward=incident;
    // Round the horizon clamp over the last degree. Both the ray and
    // its slope then stay continuous as the wave turns away from us.
    float knee=max(0.,.016-abs(incident.y-.007));
    upward.y=max(incident.y,.007)+15.625*knee*knee;
    // The planar hit only constrains rays near the mirror plane. Reject
    // the clamped border and turbulent faces that point into a different
    // reach. In a rapid we can skip the depth fetch and the inverse matrix.
    float border=max(abs(base.x-.5),abs(base.y-.5));
    float trust=(1.-smoothstep(.07,.48,vHydro.a))*(1.-smoothstep(.41,.495,border));
    float distanceToHit=28.;
    if(trust>0.){
      float depth=textureLod(reflectDepth,base,0.).r;
      vec4 hit=mirrorInverse*vec4(base,depth,1.);
      // hit.w is reciprocal mirror view depth. A cobble between the
      // reflected eye and this facet cannot be the reflected object.
      float ahead=smoothstep(-.06,.68,1./max(.001,hit.w)-vMirror.w);
      float reach=clamp(length(hit.xyz/max(.0001,hit.w)-vWorld),.05,220.);
      reach=mix(reach,169.,step(.99997,depth));
      float folded=smoothstep(.05,.26,vHydro.a)*(1.-smoothstep(-.035,.12,incident.y));
      distanceToHit=mix(28.,reach,trust*ahead*(1.-folded));
    }
    vec4 rayStep=mirrorMatrix*vec4(upward,0.);
    vec4 probe=vMirror+rayStep*distanceToHit;
    vec2 uv=probe.xy/max(.01,probe.w);
    float rim=max(abs(uv.x-.5),abs(uv.y-.5));
    vec3 sky=mix(vec3(.125,.21,.234),vec3(.37,.526,.705),smoothstep(.06,.4,upward.y));
    // Sum the projected pixel variances along both screen axes. The
    // mirror spans about .4 texel per pixel on flat water. Keep its
    // old .74 mip floor there and widen smoothly through steep folds.
    vec2 sm=uv*vec2(textureSize(reflection,0));
    vec2 dx=dFdx(sm),dy=dFdy(sm);
    float spread=dot(dx,dx)+dot(dy,dy);
    float lod=min(4.,.5*log2(2.65+mix(.32,.178,smoothstep(154.,174.,vWorld.z))*spread));
    vec3 sampleRGB=textureLod(reflection,uv,lod).rgb;
    // The sky's sun is added separately as a filtered specular highlight.
    sky=mix(sky,vec3(.651,.324,.216),climate.x);
    sky=mix(sky,vec3(.196,.236,.255),climate.y);
    float basin=smoothstep(143.,174.,vWorld.z);
    vec3 environment=mix(min(vec3(.84),sampleRGB*(.89+.107*basin)),sky,smoothstep(.449,.503,rim));
    // A ray turned back into the trough sees the underside of the next
    // facet. Attenuate that second reflection instead of stretching the
    // bright horizon into the shadow of the wave.
    float escape=smoothstep(-.067,.072,incident.y);
    if(rapid>0.){
      // Use the Narrows grade for the rapid and the base grade elsewhere.
      // Approximate the dim return from a nearby face with local water.
      float run=saturate((vWorld.z-21.)/66.);
      float grade=.006+.40909*run*(1.-run);
      float hidden=rapid*(1.-smoothstep(-.137,.143,incident.y+grade*incident.z));
      environment=mix(environment,.14*environment+.54*nearWater,hidden);
    }
    float incidence=dot(incident,sunDir);
    float facing=smoothstep(.14,.51,incidence)*(1.-smoothstep(.82,.96,incidence));
    // Broad, low-angle sky light covers many small facets. Orient its
    // response with the moving mesh, leaving the finer normal to break
    // up sharp silhouettes. The direct solar disc has its own path.
    float dawn=sunWater.z*smoothstep(.025,.65,windForce);
    float elevation=mix(V.y,dot(V,vPlane),.386);
    float halo=smoothstep(.16,.243,elevation)*(1.-smoothstep(.249,.319,elevation));
    float overhead=smoothstep(.221,.329,elevation);
    float gain=1.+dawn*facing*(1.557*halo-.58*overhead);
    environment*=mix(1.,gain*(.34+.66*escape)*(1.-.325*smoothstep(.12,.391,V.y)),basin);
    #ifndef SIMPLE_SHADOW
    // The near side of the hull turns in the reflected image before
    // its centre does. Project the first intersection with the hull
    // ellipsoid. Beyond its tangent keep the closest point so the
    // alpha mask can still resolve a paddle, rail or seated figure.
    if(vWorld.z>154. && dot(vHull,vHull)<144. && incident.y>.003){
      vec2 dir=vec2(dot(incident.xz,vec2(hullPose.w,-hullPose.z)),dot(incident.xz,hullPose.zw));
      vec3 scale=motor?vec3(1.16,.48,1.36):vec3(2.,.72,1.78);
      vec3 q=vec3(vHull,motor?-.38:-.26)*scale, ray=vec3(dir,upward.y)*scale;
      float inv=1./dot(ray,ray);
      float t=-dot(q,ray)*inv;
      vec3 closest=q+ray*t;
      float miss2=dot(closest,closest);
      // Reject zero coverage before projecting and reading the vessel.
      if(miss2<2.31*2.31 && t>-.56){
        float entry=t-sqrt(max(0.,1.-miss2)*inv);
        vec4 pos=vMirror+rayStep*max(0.,entry);
        vec2 st=pos.xy/max(.01,pos.w);
        vec4 vessel=textureLod(vesselReflection,st,0.);
        float coverage=(1.-smoothstep(1.05,2.31,sqrt(miss2)))*smoothstep(-.56,.34,t);
        float edge=max(abs(st.x-.5),abs(st.y-.5));
        coverage*=smoothstep(.003,.022,incident.y)*(1.-smoothstep(.484,.5,edge));
        environment=environment*(1.-coverage*vessel.a)+vessel.rgb*coverage;
      }
    }
    #endif
    return environment;
  }

  // Approximate the concentration of neighbouring refracted light rays on a
  // horizontal patch of bed. Caustics follow the animated surface gradients.
  #define BED_PIXEL
  float bedPixel(float h){
    float rows=float(textureSize(sceneDepth,0).y)*terrainScale;
    return smoothstep(160.,169.,vWorld.z)*2.*(vClip.w+h)/(rows*projectionMatrix[1][1]);
  }
  #ifdef SHOAL
    #define SOLAR_SHOAL
    vec4 solarShoal(vec2 source){
      // The local chart packs the primary delay and both derivatives.
      // Project that delay from the exit wave towards the light source.
      vec4 chart=vShoal;
      chart.x+=dot(chart.yz,source-vWorld.xz);
      return chart;
    }
  #endif
  ${causticGLSL}
  float causticsOnBed(vec2 xz,float h,float light,out vec3 solar){
    #ifdef SPECTRAL
      // Light enters at a different wave than the one over the eye ray.
      // Use the same lake level as the submerged lens for its solar path.
      // Keep the local depth close to the swash line and in the channel.
      float crest=vWorld.y-(${level(166).toFixed(4)})-vProfile.z;
      float entry=h-crest*smoothstep(160.,169.,vWorld.z)*smoothstep(.06,.21,h);
      solar.z=max(0.,entry);
      return bedFocus(windMap,xz,1./5.82,solar.z,windForce,sunDir,.81*light,solar.xy);
    #else
      solar=vec3(xz,h);
      vec2 q=xz/2.1;
      vec2 g=texture2D(windMap,q).ba-.5;
      return 1.+(.34*g.x-.16*g.y)*windForce*light;
    #endif
  }
`;
