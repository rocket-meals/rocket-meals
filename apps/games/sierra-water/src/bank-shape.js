// Finite-volume rows are one metre long. Terrain triangles have unequal
// spacings and a fixed diagonal. Project the lost soil volume onto the
// first dry vertex strip, preserving its integral in plan view.
import {shelf} from './cutbank.js';

export function bankShape(p,cols,half,sites){
  // Each triangle displaces one third of its horizontal area when a
  // single corner moves by one metre. Include all six neighbours.
  function area(i){
    const x=p.getX(i),z=p.getZ(i);
    function tri(a,b){
      return Math.abs((p.getX(a)-x)*(p.getZ(b)-z)-(p.getX(b)-x)*(p.getZ(a)-z));
    }
    return (tri(i-1,i-cols)+tri(i-cols,i-cols+1)+tri(i-cols+1,i+1)
      +tri(i+1,i+cols)+tri(i+cols,i+cols-1)+tri(i+cols-1,i-1))/6;
  }
  const vertices=new Map();
  function add(i,index,weight,mix){
    if(weight<=0)return;
    let target=vertices.get(i);
    if(!target){
      target={i,area:area(i),terms:[],silt:0,gravel:0,length:0};
      vertices.set(i,target);
    }
    target.silt+=weight*mix[0];
    target.gravel+=weight*mix[2];
    target.length+=weight;
    target.terms.push({index,w:weight*shelf/target.area});
  }
  const middle=(cols-1)/2;
  // Integrate each linear basis exactly over its overlap with a row.
  // The distribution is nonnegative and the two weights sum to length.
  for(const {side,z,index,mix} of sites){
    const l=z-.5,r=z+.5;
    let a=1,b=p.count/cols-2;
    while(b-a>1){
      const mid=(a+b)>>1;
      if(p.getZ(mid*cols)<l)a=mid;
      else b=mid;
    }
    for(let i=a*cols+middle+side*(half+1);i<p.count-cols&&p.getZ(i)<r;i+=cols){
      const x=p.getZ(i),y=p.getZ(i+cols);
      const begin=Math.max(l,x),end=Math.min(r,y);
      if(end<=begin)continue;
      const v=(.5*(begin+end)-x)/(y-x);
      add(i,index,(end-begin)*(1-v),mix);
      add(i+cols,index,(end-begin)*v,mix);
    }
  }
  const bindings=[...vertices.values()];
  function move(g,bank){
    for(const {i,terms,silt,gravel,length} of bindings){
      let drop=0;
      if(bank)for(const {index,w} of terms)drop+=w*bank.drop[index];
      // Matching sediment fractions keep the soil face continuous
      // between slices. Direct and reflected draws share this buffer.
      if(bank)g.setXYZW(i,1-(silt+gravel)/length,gravel/length,silt/length,drop?-drop:0);
      else g.setXYZW(i,.37,.56,.07,0);
    }
  }
  return {move,vertices:[...vertices.keys()]};
}
