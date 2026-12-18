// 60 Hz drive in the interactive launch chase view. The only camera
// instruction is the same pointer motion a player sends by dragging.
// The opening 162 frames keep the sun reflection in the wake.
export const chaseFrames=540;
export function chaseControl(i,next=i+1){
  const t=(i+next)/120;
  const keys=[];
  if(t>=.5)keys.push('up');
  if(t>=4.1&&t<5.4)keys.push('right');
  if(t>=5.4&&t<6.7)keys.push('left');
  function move(start,end){
    const position=f=>{
      const u=Math.max(0,Math.min(1,(f/60-start)/(end-start)));
      return u*u*u*(10+u*(6*u-15));
    };
    return position(next)-position(i);
  }
  // Lift out of the skim while the transom swings across the wake.
  // Overlap the return drag with the turn to keep the far bank
  // travelling in one direction as the gravel shelf comes into view.
  return {keys,dx:14*move(2.77,3.63)-269*move(3.43,6.13)+251*move(5.57,9.00),
    dy:-58*move(2.77,3.87)+66*move(3.80,5.35)+73*move(5.89,8.48)};
}
export function chaseInput({nav,game},{keys,dx,dy}){
  nav.steer.clear();
  for(const k of keys)nav.steer.add(k);
  if(dx||dy)game.orbit(dx,dy);
}

function tick(seconds){
  const f=seconds*60, nearest=Math.round(f);
  return Math.abs(f-nearest)<1e-8?nearest:f;
}

// Hold each recorded key for its portion of a tick. Evaluate the drag at
// both ends so even a 120 Hz display and the last partial tick stay smooth.
// The caller updates the river, wake, audio and renderer once per frame.
export function advanceDrive(ctx,dt,frames,control){
  const {game,nav}=ctx;
  if(!game.active||!game.launch||game.deck||game.submersed||nav.steer.size||nav.axis()||nav.accelerate()){
    game.update(dt);
    return false;
  }
  let at=tick(game.elapsed);
  const stop=tick(game.elapsed+dt);
  while(at<stop&&at<frames){
    const end=Math.min(stop,Math.floor(at)+1);
    chaseInput(ctx,control(at,end));
    game.update((end-at)/60);
    nav.steer.clear();
    at=end;
  }
  // Hand the unused part of a long frame to the ordinary helm.
  if(at<stop)game.update((stop-at)/60);
  return at<frames;
}

export function advanceSunrun(ctx,dt){
  return advanceDrive(ctx,dt,chaseFrames,chaseControl);
}
