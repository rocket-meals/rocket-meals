// The two directional spectra continue to oscillate while a wave train
// dies away and its counterpart grows. Never reverse world time or move a
// gust by a multiple of the age of the running game.
const exchange=6;
const bound=x=>Math.min(1,Math.max(0,x));
const ease=x=>x*x*(3-2*x);
// Integral of 1 - 2 ease(x), the signed drift of the wind patches.
const distance=x=>x*(1-x*x*(2-x));

export function breeze(params){
  const target=()=>params.fromLake===false?0:1;
  let to=target(),phase=to,travel=0;
  const headSea={value:to},gustClock={value:travel};
  // On launch a half-second of spray is already airborne. Keep the
  // turns needed to locate its takeoff, including a mid-turn reversal.
  let elapsed=0;
  const turns=[{start:0,phase,to}];
  function predict(lead,next){
    if(next!==to&&params.paused)return next;
    if(lead<0){
      const time=elapsed+lead;
      let i=turns.length-1;
      while(i&&time<turns[i].start)i--;
      const h=turns[i];
      return bound(h.phase+(2*h.to-1)*Math.max(0,time-h.start)/exchange);
    }
    const p=phase+Math.sign(next-phase)*lead/exchange;
    return bound(p);
  }
  function at(lead=0){
    if(lead===0&&target()===to)return headSea.value;
    return ease(predict(lead,target()));
  }
  function update(dt){
    const next=target(),p=predict(dt,next);
    if(next!==to){
      if(params.paused)turns.length=0;
      else if(turns.at(-1).start===elapsed)turns.pop();
      turns.push({start:elapsed,phase:params.paused?next:phase,to:next});
      while(turns.length>1&&turns[1].start<=elapsed-1)turns.shift();
    }
    if(dt>0){
      elapsed+=dt;
      const dir=Math.sign(p-phase);
      const moved=exchange*Math.abs(p-phase);
      travel+=dir*exchange*(distance(p)-distance(phase))+(dt-moved)*(1-2*next);
    }
    phase=p;to=next;
    gustClock.value=travel;
    headSea.value=ease(p);
    return headSea.value;
  }
  return {headSea,gustClock,at,update};
}

// Portable mesh waves. Independent phases approaching from the far side
// keep a reset or a stationary pool from turning into a standing node.
function gravity(x,z,t,reverse){
  return .014*Math.sin(.88*x+1.87*z-4.49*t+(reverse?2.36:0))
        +.011*Math.sin(-1.5*x+1.23*z-4.37*t+(reverse?5.19:0))
        +.009*Math.sin(.21*x+3.11*z-5.53*t+(reverse?1.13:0));
}
export function gravityHeight(x,z,t,b){
  if(b===0)return gravity(x,z,t,false);
  if(b===1)return gravity(x,z,-t,true);
  return ((1-b)*gravity(x,z,t,false)+b*gravity(x,z,-t,true))/Math.hypot(1-b,b);
}

export const gravityGLSL=/* glsl */`
  #ifndef SPECTRAL
    void gravityWaves(vec2 p,float t,float b,out vec3 s,out vec3 c){
      vec3 k=vec3(dot(p,vec2(.88,1.87)),dot(p,vec2(-1.5,1.23)),dot(p,vec2(.21,3.11)));
      vec3 wt=t*vec3(4.49,4.37,5.53);
      vec2 w=normalize(vec2(1.-b,b));
      s=c=vec3(0.);
      if(b<1.){
        s=w.x*sin(k-wt);
        c=w.x*cos(k-wt);
      }
      if(b>0.){
        vec3 j=k+wt+vec3(2.36,5.19,1.13);
        s+=w.y*sin(j);
        c+=w.y*cos(j);
      }
    }
  #endif
`;
