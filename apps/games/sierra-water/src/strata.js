import {thinExchange,coverDepth} from './entrainment.js';

// A finite-volume active layer after Hirano. Only the exposed mixture can
// enter the flow. The next 9 cm record recently buried material, and the
// remaining substrate is one mixed reservoir. All stocks are bulk grain
// volumes per horizontal cell area (m), including the original mixed store.
export const layerDepth=.09;

export function createStrata(mixture){
  const {store,thickness}=mixture;
  // Cumulative grain inventories at the two interfaces. For every grain
  // 0 <= active <= upper <= store. Subtraction gives the two hidden layers.
  // A layer transfer never touches store or the external grain ledger.
  const active=store.map(a=>new Float64Array(a.length));
  const upper=store.map(a=>new Float64Array(a.length));
  const fields=[...active,...upper];
  const H=layerDepth;
  function reset(){
    for(let k=0;k<thickness.length;k++){
      const total=store[0][k]+store[1][k]+store[2][k];
      const a=total>H?H/total:1,b=total>2*H?2*H/total:1;
      for(let g=0;g<3;g++){
        active[g][k]=a*store[g][k];
        upper[g][k]=b*store[g][k];
      }
    }
  }

  // Apply the *external* grain changes at the surface, then move both
  // interfaces. On burial the donor is the freshly mixed layer above.
  // On scour draw the previous layer below it first, then replenish that
  // layer from deeper stock. The deep reserve never bypasses the middle.
  function exchange(k,d0,d1,d2){
    const a0=active[0][k]+d0,a1=active[1][k]+d1,a2=active[2][k]+d2;
    const b0=upper[0][k]+d0,b1=upper[1][k]+d1,b2=upper[2][k]+d2;
    const t0=store[0][k]+=d0,t1=store[1][k]+=d1,t2=store[2][k]+=d2;
    const t=t0+t1+t2;
    if(t<=H){
      active[0][k]=upper[0][k]=t0;
      active[1][k]=upper[1][k]=t1;
      active[2][k]=upper[2][k]=t2;
      return;
    }
    const a=a0+a1+a2,b=b0+b1+b2;
    let x0=a0,x1=a1,x2=a2;
    if(a>H){
      const retain=H/a;
      x0*=retain;x1*=retain;x2*=retain;
    }else if(a<H&&b>a){
      const draw=Math.min(1,(H-a)/(b-a));
      x0+=draw*(b0-a0);x1+=draw*(b1-a1);x2+=draw*(b2-a2);
    }
    active[0][k]=x0;active[1][k]=x1;active[2][k]=x2;
    if(t<=2*H){
      upper[0][k]=t0;upper[1][k]=t1;upper[2][k]=t2;
    }else if(b>2*H){
      const retain=H/(b-H);
      upper[0][k]=x0+retain*(b0-x0);
      upper[1][k]=x1+retain*(b1-x1);
      upper[2][k]=x2+retain*(b2-x2);
    }else{
      const draw=Math.min(1,(2*H-b)/(t-b));
      upper[0][k]=b0+draw*(t0-b0);
      upper[1][k]=b1+draw*(t1-b1);
      upper[2][k]=b2+draw*(t2-b2);
    }
  }

  const transport=createGrainExchange(mixture,active,exchange);
  return {active,upper,fields,reset,exchange,transport};
}

// Both bed models share the same surface balance. In a mixed column every
// grain is exposed. Only the layered model transfers grains across interfaces.
export function createGrainExchange({store,thickness,ceiling,cover,capacity,threshold,settling,grains},
    active=store,exchange=null){
  const arrival=new Float64Array(3),entrainment=new Float64Array(3);
  const delta=new Float64Array(3),net=new Float64Array(3);
  // Hold the 8 Hz hydraulic solution fixed while surface sorting evolves.
  // Each local step sees the incoming time-averaged concentration. Route
  // the actual integrated change onward only once, after the last step.
  return function transport(k,area,seconds,q,shear,t,exposure,incoming,dilution,load,outlet,contact){
    const through=q*seconds/area;
    const full=thickness[k]+ceiling[k];
    let possible=0,feed=0;
    for(let g=0;g<3;g++){
      const weight=(contact?contact[g]:-Math.expm1(-settling[g]*area/q)*(1-cover[k]))*through;
      arrival[g]=weight*incoming[g]*dilution;
      // At or below threshold, pickup vanishes but settling continues.
      if(shear<=threshold[g])entrainment[g]=0;
      else{
        const excess=shear/threshold[g]-1;
        const mobility=excess/(excess+12);
        entrainment[g]=weight*capacity[g]*mobility*(1+.85*t)*exposure;
        possible=Math.max(possible,entrainment[g]);
      }
      feed+=arrival[g];
      net[g]=0;
    }
    // Never move more than half a layer across a buried interface
    // per substep. A mixed column has no buried interfaces.
    const count=exchange?Math.max(1,Math.ceil(Math.max(possible,feed)/(.5*layerDepth))):1;
    for(let step=0;step<count;step++){
      const h=active[0][k]+active[1][k]+active[2][k];
      const available=Math.max(0,full-(store[0][k]+store[1][k]+store[2][k]));
      // A fast turnover may still exhaust a thin surface in one step.
      // Blend in the end-of-step fractions before spending that stock.
      if(possible>.5*h*count){
        thinExchange(active,k,h,arrival,entrainment,count,possible,delta);
      }else{
        for(let g=0;g<3;g++){
          const fraction=active[g][k]/Math.max(h,coverDepth[g]);
          delta[g]=(arrival[g]-entrainment[g]*fraction)/count;
        }
      }
      const cut=-Math.min(0,delta[0])-Math.min(0,delta[1])-Math.min(0,delta[2]);
      const fill=Math.max(0,delta[0])+Math.max(0,delta[1])+Math.max(0,delta[2]);
      // Share limited room proportionally. Rejected grains pass downstream
      // and scour can create room for a different class in this same step.
      const accepted=fill>available+cut?(available+cut)/fill:1;
      for(let g=0;g<3;g++){
        if(delta[g]<0)grains[g].eroded-=delta[g]*area;
        else{
          delta[g]*=accepted;
          grains[g].deposited+=delta[g]*area;
        }
        net[g]+=delta[g];
      }
      if(exchange)exchange(k,delta[0],delta[1],delta[2]);
      else{
        store[0][k]+=delta[0];
        store[1][k]+=delta[1];
        store[2][k]+=delta[2];
      }
    }
    for(let g=0;g<3;g++){
      load[g][k]=Math.max(0,incoming[g]*dilution-net[g]/through);
      if(outlet)grains[g].exported+=load[g][k]*q*seconds;
    }
  };
}

// Interpolate volumes before normalizing, so a nearly empty neighbouring
// cell contributes only the grains it still holds. Empty records have zero
// fractions. The inspector is the only path that allocates these objects.
export function readCore(store,layers,read){
  function record(bottom,top){
    const mass=g=>Math.max(0,read(bottom[g])-(top?read(top[g]):0));
    const silt=mass(0),sand=mass(1),gravel=mass(2);
    const thickness=silt+sand+gravel;
    const h=thickness||1;
    return {thickness,silt:silt/h,sand:sand/h,gravel:gravel/h};
  }
  if(!layers)return [record(store)];
  return [record(layers.active),record(layers.upper,layers.active),record(store,layers.upper)];
}
