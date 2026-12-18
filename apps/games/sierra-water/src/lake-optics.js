// Measured spectral absorption reduced to linear RGB along 1–6 m paths.
// The angular scattering split is an estimate. See MODEL.md.
export const absorption=Object.freeze([.298,.058,.044]);
export const beamLoss=.22, diffuseLoss=.03;
export const returnFit=Object.freeze([.47459,5.8254,2.6168,29.6214]);

// A collimated ray changes direction at the lake surface. Before Fresnel
// loss it still illuminates the same horizontal area. Keep the cosine
// ratio in w so sloping rocks can use their own normals for shading.
export function refractedSun(out,light){
  const n=1.333;
  const y=Math.sqrt(1-(1-light.y*light.y)/(n*n));
  return out.set(light.x/n,y,light.z/n,light.y/y);
}

const [r,a,b,c]=returnFit;
const rgb=values=>'vec3('+values.map(x=>x.toFixed(3)).join(',')+')';
export const bedReturnGLSL=/* glsl */`
  // Fraction of diffuse upwelling flux returned through the column
  // by the water-air interface, summed over successive reflections.
  if(geology==0&&vLandPos.z>187.&&height<-.04){
    float lakeWeight=smoothstep(187.,208.,vLandPos.z)*smoothstep(.04,.28,-height);
    vec3 tau=(-height*bedTurbidity)*${rgb(absorption.map(x=>x+diffuseLoss))};
    vec3 poly=1.+tau*(${a}+tau*(${b}+${c}*tau));
    color*=poly/(poly-${r}*lakeWeight*min(color,vec3(.81)));
  }
`;

// Loss on the trip from the sky depends on the underwater ray length
// and downward irradiance. Only the trip to the viewer adds a veil.
export const clearWaterGLSL=/* glsl */`
  const vec3 lakeAbsorption=${rgb(absorption)};
  const vec3 lakeExtinction=lakeAbsorption+${beamLoss};
  vec3 lakeOpticalDepth(float path,float incoming,float drop){
    return lakeAbsorption*(path+incoming)+${beamLoss}*path+${diffuseLoss}*drop;
  }
`;
