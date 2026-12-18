// Patch keeps the activity picker below the frame. Leave ordinary wheel
// gestures alone so players can scroll to it from anywhere on the water.
export function embeddedPage(){
  return window.parent!==window&&!document.fullscreenElement&&!matchMedia('(display-mode: fullscreen)').matches;
}
export function cameraWheel(event){
  if(embeddedPage()&&!event.shiftKey&&!event.ctrlKey)return 0;
  // Some browsers translate Shift + wheel into horizontal motion.
  const delta=event.deltaY||(event.shiftKey?event.deltaX:0);
  return delta*(event.deltaMode===1?16:event.deltaMode===2?innerHeight:1);
}
