// A compact elevation profile of the actual valley in refracted directions.
// Each bin stores the sine of elevation for the crown and the rock wall
// separately. Pack two directions per vec4 for WebGL 2 devices.
const bins=128,angle=bins/(2*Math.PI);
const ux=Float32Array.from({length:bins},(_,i)=>Math.sin(i/angle));
const uz=Float32Array.from({length:bins},(_,i)=>Math.cos(i/angle));

export function createSkyline(crowns=[],ledgeAt){
  const data=new Float32Array(2*bins);
  const profile={value:data};
  let px=Infinity,py,pz;
  function update(x,y,z){
    if((x-px)**2+(z-pz)**2<.0064&&Math.abs(y-py)<.06)return;
    px=x;py=y;pz=z;
    data.fill(0);
    // Project tapered crowns on the azimuth ring, keeping the highest
    // silhouette. Cap the angular width when swimming beneath a branch.
    for(let i=0;i<crowns.length;i+=4){
      const dx=crowns[i]-x,dz=crowns[i+2]-z,h=crowns[i+1]-y;
      const d=dx*dx+dz*dz;
      if(d>9801||h<1||h*h<.035*d)continue;
      const a=Math.atan2(dx,dz)*angle;
      const span=Math.min(24,.57+angle*crowns[i+3]/Math.sqrt(d+.49));
      for(let j=Math.ceil(a-span);j<=a+span;j++){
        const r=(j-a)/span,k=2*(j&(bins-1));
        const tip=h*(1.-.53*Math.abs(r));
        data[k]=Math.max(data[k],tip/Math.sqrt(tip*tip+d));
      }
    }
    // The collision survey stores the upper envelope of the triangles
    // around the lip. Cast radial lines through it only in the pool.
    if(z<0&&ledgeAt)for(let i=0;i<bins;i++){
      let slope=0;
      for(let t=.76;t<43.;t+=.42+.061*t){
        const v=z+t*uz[i];
        if(v< -50||v> -22&&uz[i]>=0)break;
        slope=Math.max(slope,(ledgeAt(x+t*ux[i],v)-y)/t);
      }
      data[2*i+1]=slope/Math.sqrt(1+slope*slope);
    }
  }
  return {update,profile};
}

export const skylineGLSL=/* glsl */`
  uniform vec4 skyline[64];
  vec2 silhouette(int i){
    vec4 pair=skyline[(i>>1)&63];
    return (i&1)==0?pair.xy:pair.zw;
  }
  // Detail above the horizon is unresolved in the compressed periphery
  // of Snell's window. Approach the occupied height in world directions
  // so the fallback stays fixed while the camera rolls or turns.
  vec3 valleyRim(vec3 ray,float face,float sunlight){
    vec2 az=ray.xz*inversesqrt(.000001+dot(ray.xz,ray.xz));
    float angle=128.+20.371833*atan(az.x,az.y+.00001);
    int index=int(angle);
    vec2 limit=mix(silhouette(index),silhouette(index+1),fract(angle));
    // Re-use the two bands of the surface atlas for fine needles and
    // larger lobes. Vertical marks cover the bare gaps in the granite.
    vec2 uv=az*vec2(.54,.69)+vec2(ray.y*.07,ray.y*.82);
    vec4 branch=textureLod(atlas,uv,.32);
    vec4 leaves=textureLod(atlas,uv*vec2(4.2,6.73),1.29);
    float edge=limit.x-ray.y+.113*(branch.b-.5)+.121*(leaves.b-.5)+.052*(leaves.r-.5);
    float crown=smoothstep(-.007,.014,edge);
    float wall=limit.y-ray.y+.042*(branch.b-.5);
    float stone=smoothstep(-.026,.014,wall);
    float mountain=1.-smoothstep(.19,.29,ray.y-.084*(branch.g-.5));
    float uplight=.42+.72*saturate(.16-dot(az,sunDir.xz));
    float fissure=smoothstep(.22,.82,branch.g+.37*(leaves.b-.5));
    float leaf=smoothstep(.24,.81,leaves.r+.59*(branch.r-.5));
    vec3 granite=mix(vec3(.017,.024,.032),vec3(.105,.111,.104),fissure);
    vec3 pine=mix(vec3(.008,.019,.015),vec3(.075,.111,.05),leaf);
    pine*=.56+1.48*branch.b;
    float distant=1.-smoothstep(.22,.62,limit.x);
    vec3 ridge=vec3(.093,.129,.165)*(.55+.93*branch.g);
    pine=mix(pine,ridge,.52*distant);
    vec3 cover=mix(mix(ridge,pine,crown),granite,stone);
    cover*=.55+.72*uplight*(1.-.85*climate.y);
    vec3 sky=mix(vec3(.254,.348,.487),vec3(.042,.099,.238),smoothstep(.15,.78,ray.y));
    // Off-screen exit rays use a compact clear-sky fit to the dusk
    // scattering table. Keep blue overhead and warm the solar side.
    float forward=pow(face,6.);
    sky+=vec3(.186,.178,.154)*forward;
    float slant=1.-saturate(ray.y);
    vec3 dusk=mix(vec3(.039,.070,.161),vec3(.218,.334,.683),slant*slant);
    sky=mix(sky,dusk+vec3(.474,.297,.192)*forward,climate.x);
    sky=mix(sky,vec3(.121,.172,.193),climate.y);
    vec3 tint=mix(vec3(1.,.942,.81),vec3(1.,.543,.251),climate.x);
    sky+=tint*sunlight*(.62*pow(face,114.)+8.6*pow(face,9200.))*(1.-.99*climate.y);
    return mix(sky,cover,max(mountain,max(crown,stone)));
  }
`;
