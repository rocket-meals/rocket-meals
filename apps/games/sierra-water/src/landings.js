import {level,LIP} from './world.js';

// Shared with the droplet emitters. The upper right tongue is intercepted
// by a granite ledge. Two shorter fans leave the front and side of the ledge.
// The western shoulder splits off a lower chute. Its landing stays at
// index 1 for the wave solver. Both ledges eject spray above the pool.
export const westShelf={x:-9.61,y:3.03,z:-31.73,rx:.61,rz:.39,strength:.31};
export const fallImpacts = [
  {x:-4.08,y:level(-32.68)+.05,z:-32.68,rx:4.22,rz:1.08,strength:1},
  {x:-7.91,y:level(-29.52)+.05,z:-29.52,rx:.81,rz:.52,strength:.36},
  {x:2.65,y:6.60,z:-34.36,rx:1.67,rz:.73,strength:.56},
  {x:.56,y:level(-31.38)+.05,z:-31.38,rx:1.23,rz:.82,strength:.38},
  {x:4.28,y:level(-29.88)+.05,z:-29.88,rx:1.02,rz:.66,strength:.33},
  westShelf
];

// Geometry, gas measurements and the pool calculation share the exact
// release points. Two chutes leave the eastern ledge (3 and 4), one leaves
// the west (5). The visible lip sits above the ballistic centre of each
// section. Width and thickness here are ellipse radii in metres.
function sheet(x,z,lip,width,thickness,vy,cols,rows) {
  return {x,z,y:lip-.94*thickness,width,thickness,vy,cols,rows};
}

export function fallSections(shelf=westShelf) {
  const head=level(LIP);
  return [
    sheet(-2.48,LIP,head,3.85,.78,.31,68,44),
    sheet(-8.14,LIP,head-.12,1.68,.42,.04,28,32),
    sheet( 2.65,LIP,head,2.03,.57,.27,40,30),
    sheet( 1.94,-35.07,6.99,1.03,.33,1.36,32,31),
    sheet( 3.36,-35.13,6.92,1.08,.32,1.89,34,31),
    sheet(shelf.x,shelf.z,shelf.y+.19,.58,.23,.76,24,18)
  ];
}
