// Relax newly oversteepened transverse faces after hydraulic exchange.
// Equal-area neighbours in one mapped row share a common water datum.
// HEC-RAS 2D Sediment Technical Reference, Avalanching equations 2–5.
// Internal bed transfers do not enter the water's erosion/deposition ledger.
export const reposeSlope=Math.tan(33*Math.PI/180);
const passes=6;
const tolerance=1e-6;

export function createSlump({grid,bottom,dx,dz,falls,cover,thickness,ceiling,store,grains}){
  const {nx,nz,erosion,depth}=grid;
  const limit=new Float32Array(nx*nz);
  for(let j=0;j<nz;j++){
    const rise=dx[j]*reposeSlope;
    for(let i=1;i<nx;i++){
      const k=j*nx+i;
      const fixed=falls[j]>0||cover[k-1]>0||cover[k]>0;
      // Protect inherited relief, stone footprints and the plunge sill.
      limit[k]=fixed?Infinity:Math.max(rise,Math.abs(bottom[k]-bottom[k-1]));
    }
  }
  // Accumulate signed changes before touching any stock. The two
  // neighbours then see the same source mixture and cannot bias a bar
  // towards the side swept first. Reuse one row for all sections.
  const silt=new Float64Array(nx),sand=new Float64Array(nx),gravel=new Float64Array(nx);
  return function slump(stages,layers,refresh){
    const top=layers?.active??store;
    for(let j=0;j<nz;j++){
      const row=j*nx,area=dx[j]*dz;
      let lo=1,hi=nx-1;
      for(let pass=0;pass<passes;pass++){
        let first=nx,last=0;
        for(let i=lo;i<=hi;i++){
          const k=row+i;
          const drop=(bottom[k]-bottom[k-1])+(erosion[k-1]-erosion[k]);
          const excess=Math.abs(drop)-limit[k];
          if(excess<=tolerance)continue;
          const from=drop>0?k-1:k,to=drop>0?k:k-1;
          if(depth[from]<=0||depth[to]<=0)continue;
          const stock=top[0][from]+top[1][from]+top[2][from];
          const room=thickness[to]+ceiling[to]-store[0][to]-store[1][to]-store[2][to];
          // An isolated pair needs half the excess height. Relax by 1/2
          // and reserve half the stock and space for the other face. On
          // a layered bed one sweep can remove at most the active layer.
          const move=Math.min(.25*excess,.5*stock,.5*room);
          if(move<=tolerance*.25)continue;
          const ratio=move/stock;
          const a=top[0][from]*ratio,b=top[1][from]*ratio,c=top[2][from]*ratio;
          const donor=from-row,receiver=to-row;
          silt[donor]-=a;silt[receiver]+=a;
          sand[donor]-=b;sand[receiver]+=b;
          gravel[donor]-=c;gravel[receiver]+=c;
          grains[0].slumped+=a*area;
          grains[1].slumped+=b*area;
          grains[2].slumped+=c*area;
          if(!last)first=i;
          last=i;
        }
        if(!last)break;
        for(let i=first-1;i<=last;i++){
          const a=silt[i],b=sand[i],c=gravel[i];
          if(a===0&&b===0&&c===0)continue;
          silt[i]=sand[i]=gravel[i]=0;
          const k=row+i;
          if(layers)layers.exchange(k,a,b,c);
          else {store[0][k]+=a;store[1][k]+=b;store[2][k]+=c;}
          refresh(k,stages[j]);
        }
        // Only neighbours of a moving face can become unstable.
        lo=Math.max(1,first-1);
        hi=Math.min(nx-1,last+1);
      }
    }
  };
}
