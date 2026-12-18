// A finite soil strip behind a scoured, unarmoured margin. Its triangular
// terrain displacement runs from the waterline to the fixed .74 m shelf.
import {ZMIN, center, width, ground, level, noise, rocks, smooth} from './world.js';
export const shelf=.37; // area per metre of vertical drop per metre downstream
const {min,max,abs,hypot}=Math;

// Keep the model off the falls, floodplain and delta, and clear of
// fixed willow and wood anchors in the scene. Indices 0,1 are -x,+x.
const willows=[[-132,-94,-64,-24,-2,34,53,87,113,139],[-108,-53,-16,6,25,61,73,98,126,145]];
const wood=[[-98.6,-1.9,47.8,111],[-13,59.96]];

function obstructed(x,z,side,dx) {
  const b=+(side>0);
  return willows[b].some(u=>abs(z-u)<3) ||
    wood[b].some(u=>z>=u-1.8&&z<=u+4.8) ||
    rocks.some(r=>{
      const u=side*(r.x-x),v=abs(z-r.z);
      return hypot(max(0,-1.5*dx-u,u-.74),max(0,v-.55))<=max(r.rx,r.rz)+.12;
    });
}

export function createCutbank({grid,bottom,dx,dz,cover,thickness,ceiling,store,grains,
    initial,bedSpeedSquared,bedTurbulence,crossBias,rooted=true}) {
  const {nx,nz}=grid;
  const row=()=>new Float64Array(nz*2);
  const height=row(),toe=row(),root=row(),critical=row();
  const drop=row(),notch=row(),retreat=row(),shield=row(),failures=row();
  const fields=[drop,notch,retreat,shield,failures];
  // Keep clear through the second cell centre, then check every
  // receiver for rock cover. Require at least two adjacent strips.
  const candidates=new Map();
  for(let j=0;j<nz;j++){
    const z=ZMIN+(j+.5)*dz;
    if(z< -180||z>=150||(z> -50&&z< -13)||(z>=26&&z<=86))continue;
    for(const side of [-1,1]){
      const index=2*j+(side>0),k=j*nx+(side>0?nx-1:0);
      if(bottom[k]<.095||thickness[k]<.06||cover[k]||cover[k-side]||cover[k-2*side])continue;
      const edge=t=>center(t)+side*width(t);
      const x=edge(z),u=x+.34*side,stage=level(z),h=ground(u,z)-stage;
      if(h<.12||ground(x+.74*side,z)-stage<.30||obstructed(x,z,side,dx[j]))continue;
      const normal=1/hypot(1,(edge(z+dz)-edge(z-dz))/(2*dz));
      const f0=initial[0][k],f2=initial[2][k];
      candidates.set(index,{index,j,k,side,x,z,normal,h,mix:[f0,1-f0-f2,f2]});
    }
  }
  const sites=[];
  for(const site of candidates.values()){
    const {index:i,x,z,h,side,normal}=site;
    if(!candidates.has(i-2)&&!candidates.has(i+2))continue;
    // Leave a margin for swash relief at the rendered shoulder.
    height[i]=min(.205,h-.04);
    toe[i]=.27*height[i];
    const u=x+.34*side;
    root[i]=rooted?smooth(-.40,.65,noise(.38*u,.38*z))*(.62+.38*smooth(-.37,.04,noise(.71*u,.71*z))):0;
    // Rectangular cap, 35% crack. Solve the shear and beam criteria
    // at FS=1 (Patsinghasanee et al., 2016, eqs. 5–6). The pressure
    // terms are in kPa, the assumed unit weight in kN/m³. Root cover
    // strengthens the cap. It does not change sediment or flow forcing.
    const hc=height[i]-toe[i],hd=.65*hc;
    const C=1.6+4*root[i],tc=10,tt=2+4*root[i],weight=17*hc;
    critical[i]=min(C*hd/weight,hd*Math.sqrt(tc*tt/(tc+tt)/weight))/normal;
    site.age=Infinity;
    sites.push(site);
  }
  function reset(){
    for(const site of sites)site.age=Infinity;
    for(const field of fields)field.fill(0);
    for(const grain of grains)grain.banked=0;
  }
  function inventory(){
    const result=[0,0,0];
    for(const {index:i,mix} of sites){
      const volume=shelf*(height[i]-drop[i])*dz;
      for(let g=0;g<3;g++)result[g]+=volume*mix[g];
    }
    return result;
  }
  // Capacity after the bed solver's suspension, rolling and slump passes.
  function room(k,area){
    if(grid.depth[k]<=0)return 0;
    return max(0,thickness[k]+ceiling[k]-store[0][k]-store[1][k]-store[2][k])*area;
  }
  function deposit(k,volume,area,mix,stage,layers,refresh){
    if(volume<=0)return;
    const a=volume*mix[0],c=volume*mix[2],b=volume-a-c;
    if(layers)layers.exchange(k,a/area,b/area,c/area);
    else{store[0][k]+=a/area;store[1][k]+=b/area;store[2][k]+=c/area;}
    grains[0].banked+=a;
    grains[1].banked+=b;
    grains[2].banked+=c;
    refresh(k,stage);
  }
  function advance(seconds,stages,layers,refresh){
    if(seconds<=0)return;
    for(const {index:i,j,k,side,normal,mix} of sites){
      const area=dx[j]*dz,k1=k-side,k2=k-2*side;
      // Use the same skin stress as suspended transport. Bed scour opens
      // a toe, then excess stress drives erosion normal to the bank.
      const tau=2.3*bedSpeedSquared[k]*crossBias[k]*(1+.7*bedTurbulence[k]);
      const erosion=grid.depth[k]>0?5e-9*max(0,tau-1)*seconds:0;
      // Shield is a decaying index of debris already in the wet bed.
      // Debris wear never credits the sediment ledger a second time.
      if(shield[i]>0){
        let local=0;
        for(let g=0;g<3;g++)local+=store[g][k]+store[g][k1]+store[g][k2];
        shield[i]=min(shield[i],local*area)*Math.exp(-1.2*erosion/.10);
      }
      const roof=height[i]-toe[i];
      const exposure=min(1,max(0,-grid.erosion[k]/toe[i]));
      const shelter=1/(1+shield[i]/(.035*roof*dz));
      const cut=min(shelf-retreat[i],critical[i]);
      const growth=min(cut-notch[i],erosion*exposure*shelter/normal);
      if(growth<=0&&notch[i]<critical[i])continue;
      const r0=room(k,area),r1=room(k1,area),r2=room(k2,area),free=r0+r1+r2;
      if(free<=0)continue;

      // Toe chips may stop at a full receiver. A failed roof must fit in
      // full before its weight, movement and shielding are committed.
      const old=notch[i];
      notch[i]=min(cut,old+min(growth,free/(toe[i]*dz)));
      const chips=(notch[i]-old)*toe[i]*dz,block=roof*notch[i]*dz;
      let volume=chips;
      if(notch[i]>=critical[i]&&chips+block<=free){
        volume+=block;
        shield[i]+=block;
        retreat[i]+=notch[i];
        notch[i]=0;
        failures[i]++;
      }
      if(volume<=0)continue;
      drop[i]=(height[i]*retreat[i]+toe[i]*notch[i])/shelf;
      // A compact apron tapers into the current. Reserve all space before
      // writing so a full first cell sends excess to both deeper cells.
      const a=min(r0,max(.55*volume,volume-r1-r2));
      const b=min(r1,max(.72*(volume-a),volume-a-r2));
      deposit(k,a,area,mix,stages[j],layers,refresh);
      deposit(k1,b,area,mix,stages[j],layers,refresh);
      deposit(k2,volume-a-b,area,mix,stages[j],layers,refresh);
    }
  }
  return {rooted,fields,drop,notch,retreat,shield,failures,height,toe,root,critical,sites,reset,inventory,advance};
}
