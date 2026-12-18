// Representative diameters in metres. Concentrations and stored thickness
// include pore space, as in the near-bed volume conversion in bedload.js.
export const grainSizes=[.000041,.00046,.015]; // silt, sand, gravel
export const solidFraction=.65;

// A sphere's projected area divided by its volume is 3 / (2 d).
// A very thin layer cannot expose a class over more than this footprint.
// Its effective area fraction is stock / max(total, coverDepth).
export const coverDepth=grainSizes.map(d=>d/(1.5*solidFraction));
const [silt,sand,gravel]=coverDepth;

// Split entrainment between old and new surface composition. Use the
// existing explicit step up to half the stock, then treat the excess
// implicitly, so a nearly bare cell need not subcycle down to zero depth.
// A and B are the whole tick's deposit and pure-grain entrainment in m.
export function thinExchange(active,k,h,A,B,count,peak,delta){
  const old=.5*h/peak,late=1/count-old;
  const a=active[0][k],b=active[1][k],c=active[2][k];
  const x=a*(1-old*B[0]/Math.max(h,silt))+A[0]/count;
  const y=b*(1-old*B[1]/Math.max(h,sand))+A[1]/count;
  const z=c*(1-old*B[2]/Math.max(h,gravel))+A[2]/count;
  const u=late*B[0],v=late*B[1],w=late*B[2];
  // For each provisional stock x, the final stock at total thickness m is
  // p = x L / (L + u), L = max(m, coverDepth). Solve (p+q+r)/m = 1.
  // This ratio is decreasing and convex. Start Newton at a lower bound,
  // the sum at m=0 or stock minus the largest possible loss.
  let m=Math.max(x*silt/(u+silt)+y*sand/(v+sand)+z*gravel/(w+gravel),
    x-u,y-v,z-w,x+y+z-late*peak);
  let p=0,q=0,r=0;
  for(let i=0;i<16;i++){
    const L0=Math.max(m,silt),L1=Math.max(m,sand),L2=Math.max(m,gravel);
    const inv0=1/(L0+u),inv1=1/(L1+v),inv2=1/(L2+w);
    p=x*L0*inv0;q=y*L1*inv1;r=z*L2*inv2;
    const error=p+q+r-m;
    if(error<=1e-12*m)break;
    // Negative derivative of the ratio times m².
    const slope=(m>=silt?p*L0*inv0:p)+(m>=sand?q*L1*inv1:q)+(m>=gravel?r*L2*inv2:r);
    m+=m*error/slope;
  }
  // Roundoff cannot deposit more than actually arrived.
  delta[0]=Math.min(A[0]/count,p-a);
  delta[1]=Math.min(A[1]/count,q-b);
  delta[2]=Math.min(A[2]/count,r-c);
}
