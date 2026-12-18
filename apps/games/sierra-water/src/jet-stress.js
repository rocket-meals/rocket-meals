// See MODEL.md for the scope of this approximation.
// A planar water jet with half-speed growth 0.112 has a developed
// Gaussian momentum width that grows by 0.3372 m per metre of travel.
export const jetGrowth=.337206;
const sq=x=>x*x;

// Twelve-point Gauss–Legendre quadrature of
// 2 integral(0,1) (1-t) exp(-pi t² / s²) dt. Map [-1,1] into [0,1]
// once. All terms are nonnegative and increase with width.
const abscissa=[
  0.1252334085114689,0.3678314989981802,0.5873179542866175,
  0.7699026741943047,0.9041172563704748,0.9815606342467192,
];
const weight=[
  0.2491470458134027,0.2334925365383546,0.2031674267230657,
  0.1600783285433464,0.1069393259953191,0.0471753363865114,
];
const decay=new Float64Array(12),factor=new Float64Array(12);
for(let i=0;i<12;i++){
  const t=.5*(1+(i<6?-1:1)*abscissa[i%6]);
  decay[i]=-Math.PI*sq(t);
  factor[i]=weight[i%6]*(1-t);
}

// The triangular factor 1-t is the probability that two points
// separated by t grid spacings fall on the same face after shifting
// the grid. s is the effective momentum width in grid spacings.
export function resolvedFraction(s){
  // Extend the thin sheet integral to infinity. The resulting
  // error stays below 3.5e-10 up to the switch.
  if(s<.45)return s*(1-s/Math.PI);
  const inv=1/sq(s);
  let sum=0;
  for(let i=0;i<12;i++)sum+=factor[i]*Math.exp(decay[i]*inv);
  return Math.min(1,sum);
}

// Continue a uniform slot of thickness b to the self-similar Gaussian
// with the two limiting slopes of the diffusing momentum profile.
export function effectiveWidth(b,distance){
  if(!(b>0))return jetGrowth*distance;
  const h=jetGrowth*distance,excess=2*Math.PI/3-1;
  return Math.sqrt(sq(h)+sq(b)*(1+excess*(1-Math.exp(-1.124*h/(excess*b)))));
}
