import {reposeSlope} from './slump.js';

// The outermost hydraulic cell is sampled at the edge of the channel.
// Read any lowering of the dry shoulder before limiting a new scarp between
// these vertices without moving the dry bank or changing the row integral.
// The two adjustable vertices belong to the rendered bed only.
export function fitBankMargin(p,g,edge,inward,cols=0){
  const e=g.getW(edge);
  if(e>=0)return;
  const bank=edge-inward,inner=edge+inward,next=inner+inward;
  const outerRun=Math.abs(p.getX(bank)-p.getX(edge));
  const rise=p.getY(bank)-p.getY(edge);
  // Project the short outer interval onto the horizontal normal of
  // the bank. This matters where the channel fans out into the lake.
  const skew=cols?(p.getX(edge+cols)-p.getX(edge-cols))
    /(p.getZ(edge+cols)-p.getZ(edge-cols)):0;
  const normalRun=outerRun/Math.sqrt(1+skew*skew);
  const excess=rise+g.getW(bank)-e-Math.max(Math.abs(rise),normalRun*reposeSlope);
  if(excess<=1e-6)return;

  const a=g.getW(inner),b=g.getW(next);
  const run=Math.abs(p.getX(edge)-p.getX(inner));
  const lastRun=Math.abs(p.getX(inner)-p.getX(next));
  // A vertex's piecewise-linear basis spans half each adjacent interval.
  // Raise the edge by delta and lower the inner point by ratio * delta.
  const ratio=(outerRun+run)/(run+lastRun);
  const first=p.getY(edge)-p.getY(inner),last=p.getY(next)-p.getY(inner);
  const firstDrop=first+e-a,lastDrop=last+b-a;
  // Keep the adjusted elevations and displacements within their existing
  // range. Both inward faces must also have room for the extra gradient.
  const delta=Math.min(excess,-e,(a-Math.min(e,b))/ratio,
    -Math.min(firstDrop,lastDrop)/ratio,
    (Math.max(Math.abs(first),run*reposeSlope)-firstDrop)/(1+ratio),
    (Math.max(Math.abs(last),lastRun*reposeSlope)-lastDrop)/ratio);
  if(delta<=1e-6)return;
  g.setW(edge,e+delta);
  g.setW(inner,a-ratio*delta);
}
