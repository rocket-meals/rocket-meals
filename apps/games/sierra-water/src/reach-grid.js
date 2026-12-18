import {LIP,TOE} from './world.js';

export const sheetSpacing=.075;
// Keep the original stations, joining the exposed rims of the falling
// sheet to the adjacent reaches. Only the central rows become optional.
// In their central 7/9 of the fall, every vertex has full curtain weight
// and its arc lies strictly inside the natural shader's hidden interval.
export function reachStations(begin,end,dz,sheetStep){
  const rows=Math.ceil((end-begin)/dz);
  const stations=Array.from({length:rows+1},(_,j)=>begin+(end-begin)*j/rows);
  if(end!==LIP&&begin!==TOE&&begin!==LIP)return stations;
  const n=Math.ceil((TOE-LIP)/sheetStep),rim=Math.ceil(n/9);
  const at=j=>LIP+(TOE-LIP)*j/n;
  if(begin===LIP)return Array.from({length:n+1-2*rim},(_,i)=>at(i+rim));
  for(let i=1;i<=rim;i++){
    if(end===LIP)stations.push(at(i));
    else stations.unshift(at(n-i));
  }
  return stations;
}

// Traverse four cells along the stream before stepping across. The next
// column shares five vertices with this one, even on the 144-cell mesh.
// Each culling strip still owns one contiguous interval of indices.
const bandRows=4;
export const reachStripRows=2*bandRows;

export function reachIndices(rows,columns){
  const stride=columns+1;
  if(!Number.isInteger(rows)||!Number.isInteger(columns)||rows<1||columns<1)
    throw new RangeError('Expected positive reach dimensions');
  // WebGL 2 reserves 0xffff as the fixed primitive restart index.
  if((rows+1)*stride>65535)
    throw new RangeError('Split long reaches before 16-bit index overflow');
  const indices=new Uint16Array(rows*columns*6);
  let k=0;
  for(let base=0;base<rows;base+=bandRows){
    const end=Math.min(rows,base+bandRows);
    for(let x=0;x<columns;x++){
      for(let z=base;z<end;z++){
        const v=z*stride+x;
        indices[k++]=v;        indices[k++]=v+stride;   indices[k++]=v+1;
        indices[k++]=v+stride; indices[k++]=v+stride+1; indices[k++]=v+1;
      }
    }
  }
  return indices;
}
