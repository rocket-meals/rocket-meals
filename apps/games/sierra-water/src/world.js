// The longitudinal coordinate is world z (metres downstream). The bed, rendering
// meshes and hydrodynamics use this same mapped channel, including the lip.
export const ZMIN = -200, ZMAX = 260, FALL = -36, DROP = 12, LIP = -38, TOE = -34;
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(x,hi));
export function smooth(a,b,x) {
  const t = clamp((x-a)/(b-a),0,1);
  return t*t*(3-2*t);
}
export function rand(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let v = Math.imul(s ^ (s>>>15), 1|s);
    v ^= v + Math.imul(v ^ (v>>>7), 61|v);
    return ((v ^ (v>>>14))>>>0) / 4294967296;
  };
}
const rng = rand(35881);
const values = Float32Array.from({length:65536},()=>rng()*2-1);
export function noise(x,z) {
  let i=Math.floor(x), j=Math.floor(z);
  x -= i; z -= j; x=x*x*(3-2*x); z=z*z*(3-2*z);
  const a=i&255, b=(i+1)&255, c=(j&255)<<8, d=((j+1)&255)<<8;
  return (values[a+c]*(1-x)+values[b+c]*x)*(1-z) + (values[a+d]*(1-x)+values[b+d]*x)*z;
}
const {sin,cos,abs,exp} = Math;
const bell = t => exp(-t*t);
export function center(z) {
  return 5.4*sin((z+4)*.069) + 2.2*sin(z*.108+.2) + (1-smooth(-152,-40,z)+smooth(66,124,z))*17*sin(z*.042);
}
export function width(z) {
  const w=11.6+1.45*sin(z*.103-1.78)+1.21*cos(z*.17)+1.08*noise(7,z*.156)+.53*noise(42,z*.33);
  const neck=(1-smooth(-51,LIP,z))+smooth(LIP,TOE+.7,z);
  return 7.6 + (w-7.6)*neck + 3.4*bell((z+22)/11) - 1.6*rapids(z) + 67*smooth(158,231,z);
}
export function rapids(z) {
  return smooth(18,40,z)*(1-smooth(72,93,z)) + .62*smooth(-149,-122,z)*(1-smooth(-92,-65,z))+.48*bell((z-116)/8);
}
export function level(z) {
  // Fade out the channel gradient over the last 18 m of the delta.
  const q=clamp(z-148,0,18);
  return -.006*(Math.min(z,166)-q*q/36) + DROP*(1-smooth(LIP,TOE,z)) - 4.5*smooth(21,87,z) + 2.5*(1-smooth(-150,-74,z))-.74*smooth(106,125,z);
}
// A submerged ridge of glacial till crosses the old valley floor. Its two
// lobes carry sand and loose granite. The groove between them stays deeper.
// This relief belongs to the lake bed, including in the wave and flow solvers.
export function moraine(x,z) {
  if(z<207||z>256||x< -41||x>32)return 0;
  const l=x+5, bend=z-232.6+.24*l+.006*l*l;
  const roll=noise(x*.088+31,z*.113+78);
  const a=bend+.87*roll;
  const main=1-smooth(.21,1,((l+1.7)*.034)**2+(a*.075)**2+.115*roll);
  const spur=1-smooth(.20,1,((l-11.5)*.064)**2+((a-7.75)*.132)**2+.061*roll);
  const channel=.34*bell((l-5-.43*a)*.28)*smooth(-2,6,a);
  return (1-channel)*Math.max(main,.99*spur);
}
// The gravel at the mouth is laid down in two tapering bars. Give them
// asymmetric, scalloped drop-offs into the much deeper former river channel.
// Use the same relief for hydraulics, substrate painting and boat sampling.
function inlet(x,z,bank,cut,n,d) {
  const curl=noise(.121*x,.084*z)*1.62+.31*n+.14*d;
  const along=z-167;
  const axis=8.3+2.28*sin(.178*along)-.063*along+curl;
  const b=x-axis;
  const positive=b>0;
  const right=3.26+.025*along+1.6*sin(.311*along-.6);
  const left=5.71+.11*along+2.22*sin(.211*along+1.83);
  const shoulder=positive?right:left;
  const s=positive?smooth(158,166,z)*(1-smooth(182,202+.48*b,z)):
                   smooth(162,171,z)*(1-smooth(185,201-.28*b,z));
  const gravel=smooth(shoulder-1.3,shoulder+3.97,abs(b));
  const shelf=Math.max(.19,.39+smooth(3,18,-bank)*.275+.128*n+.069*d+.058*curl);
  const bars=Math.max(gravel*s,.72*(1-smooth(1,10+1.6*curl,-bank)));
  const lobe=bell((z-199+.25*x)*.104)*bell((x-19)*.12);
  const bowl=1.22*bell((b+1)*.16)*bell((z-179)*.071);
  const basin=1.54*smooth(183,221,z)*(1-smooth(238,274,z));
  const floor0=cut+basin+bowl;
  const cap=.908+.147*n+.062*d+.105*curl;
  const floor=floor0+(Math.max(.665,cap)-floor0)*moraine(x,z);
  return cut+smooth(153,162,z)*((floor-cut)+(shelf-floor)*Math.max(bars,.96*lobe));
}
export function ground(x,z) {
  const dx=x-center(z), w=width(z), edge=abs(dx)-w;
  const h=level(z), r=rapids(z), n=noise(x*.15,z*.15), d=noise(x*.51,z*.51);
  if(edge<0) {
    // The thalweg swings towards the outside of bends. A deep scour pool
    // lies below the falls, with shoals in the riffles and beside the banks.
    const u=dx/w, thalweg=.38*sin(z*.072);
    const core=.88+.94*bell((u-thalweg)*1.55)+1.38*bell((z+29)*.12)+1.5*smooth(157,239,z);
    const shelf=smooth(0,1,-edge);
    const cut=(core*(1-.49*r)+(.28+.12*r)*n+.15*d+.07*noise(x*1.2,z*1.2))*(1-.57*bell((z+39)*.36));
    const recess=3.6*smooth(LIP-.35,FALL-.5,z)*(1-smooth(FALL,TOE+1.6,z));
    const relief=z>153?inlet(x,z,edge,cut,n,d):cut;
    const bar=smooth(0,5,-edge)*(1-smooth(3,9,-edge))
       *bell((z+2.4)*.115)*smooth(-2,2,dx);
    return h - Math.max(.02,relief*(1-.53*bar))*(1-Math.exp(edge*.41)) - .09*shelf - recess;
  }
  const broad=noise(x*.035,z*.034);
  const bank=(.24+.13*broad)*edge+.45*n+.21*d+.09*noise(x*1.33,z*1.33);
  const steep=smooth(12,55,edge)*edge*(.22+.21*broad);
  return h + (.09+Math.max(.015,bank)+steep)*smooth(0,.83,edge)
      + smooth(0,15,edge)*bell((z+38)*.079)*(4.6+3.5*n);
}
export function depth(x,z) { return Math.max(0,level(z)-ground(x,z)); }

export const rocks=[];
const pick=rand(105922);
function boulder(u,z,rx,ry,rz,top,angle=pick()*Math.PI) {
  const x=center(z)+width(z)*u;
  const y=(abs(u)>.98?ground(x,z):level(z))+top-ry;
  rocks.push({x,y,z,rx,ry,rz,rot:angle});
}
for (const side of [-1,1]) {
  // Stacked shoulders of the granite sill.
  for(let i=0;i<18;i++) {
    const z=LIP-5+pick()*13;
    const u=side*(1.03+pick()*.58);
    const size=1.7+pick()*3.9;
    boulder(u,z,size*.86,size*1.32,size*1.05,size*(.56+pick()*.77));
  }
  // Shoreline outcrops, with a scatter of stones around their bases.
  for(let i=0;i<81;i++) {
    const z=ZMIN+pick()*(ZMAX-ZMIN);
    if(z>-43 && z<-31)continue;
    const u=side*(.82+pick()*.58);
    const size=.4+2.7*pick()**1.6;
    boulder(u,z,size,size*(.54+pick()*.52),size*.89,size*(.38+pick()*.61));
    for(let j=0;j<5;j++) {
      const s=size*(.09+pick()*.36);
      boulder(u+side*(pick()-.5)*.34,z+(pick()-.5)*size*3,s*1.2,s*.86,s,s*(.19+pick()*.68));
    }
  }
}
for (let i=0;i<176;i++) {
  const z=-174+pick()*329;
  if((z>-47&&z<26) || pick()>.21+.88*rapids(z)) continue;
  const s=(.28+pick()**2*1.4)*(.8+.25*rapids(z));
  const u=(pick()*2-1)*.9;
  boulder(u,z,s,s*.9,s*1.22,s*(pick()*.88-.12));
  if(pick()>.42)boulder(u+pick()*.19,z+s*1.16,s*.54,s*.55,s*.59,s*.28);
}
// Composed clusters to break the curtain and frame the pool.
[
  [-.55,-38.4,1.42,1.22,1.7,.82],[.36,-39,1.05,1.2,1.3,.29],
  [.68,-32.7,2.85,2.7,1.85,2.45],[-.16,-31.3,1.52,1.45,1.15,.50],
  [-.78,-20.8,2.44,1.92,2.7,1.16],[-.59,-19.9,1.21,.87,1.22,.66],
  [.74,-13.7,1.62,1.63,2.11,1.51],[.59,-12.6,.85,1.22,1.22,.46],
  [-.20,-8.1,.76,.81,1.34,.32],[-.06,-7.4,.42,.63,.57,.13],
  [-.54,-2.7,1.51,1.19,1.54,.86],[-.39,-1.76,.68,.74,.7,.39],
  [.77,2.4,1.48,1.26,1.81,1.02],[.61,3.12,.78,.95,.99,.38],
  [.21,7.45,.94,1.45,1.2,.44],[.37,7.92,.49,.72,.53,.21],
  [-.7,11,2.2,1.76,1.62,1.29],[-.5,11.9,.82,.93,1.32,.51],
  [.54,15.8,1.2,1.5,1.63,.79],[-.16,21,1.06,1.2,1.6,.44]
].forEach(b=>boulder(...b));

// Distant granite outcrops beyond the navigable part of the lake.
// Each record is x, z, cross-shore radius, along-shore radius and pine height.
export const islets=[[24,267,11.3,6.3,14],[12,264,3.8,2.4,4],[-39,266,15.6,6.8,17],[51,270,8,5.6,10]];
