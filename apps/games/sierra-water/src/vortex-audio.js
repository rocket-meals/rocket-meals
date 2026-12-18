// The 3D sound field shares its immutable water beds with this emitter.
// The illustrated version needs only one short broadband excitation.
// Four different rates, offsets and filters decorrelate the four arrivals.
function excitation(ac) {
  const count=56832,rate=16000
  const buffer=ac.createBuffer(1,count,rate),samples=buffer.getChannelData(0)
  let seed=83113,lo=0,mid=0,dc=0
  for(let i=-1024;i<count;i++){
    if(i===count-1024)seed=83113
    seed=Math.imul(seed,1664525)+1013904223>>>0
    const white=seed/2147483648-1
    lo+=.059*(white-lo);mid+=.29*(white-mid);dc+=.016*(lo-dc)
    if(i>=0)samples[i]=4.9*(lo-dc)+1.83*(mid-lo)+.87*(white-mid)
  }
  return [buffer,buffer,buffer,buffer]
}

export function createVortexAudio(ac,bus,beds,laps) {
  let voices,next=0
  const pockets=new Set()
  function start(buffer,offset,i){
    const source=ac.createBufferSource(),gain=ac.createGain(),pan=ac.createStereoPanner()
    const filter=ac.createBiquadFilter()
    filter.type=i<2?'bandpass':'lowpass'
    filter.Q.value=i===0?1.15:i===1?.59:-1.8
    source.buffer=buffer;source.loop=i<4
    gain.gain.value=0
    source.connect(filter).connect(gain).connect(pan).connect(bus)
    const voice={source,gain:gain.gain,pan:pan.pan,cutoff:filter.frequency}
    source.onended=()=>{
      pockets.delete(voice)
      source.disconnect();filter.disconnect();gain.disconnect();pan.disconnect()
    }
    source.start(ac.currentTime,offset%buffer.duration)
    return voice
  }
  function stop(){
    if(!voices)return
    const now=ac.currentTime
    for(const v of [...voices,...pockets]){
      v.gain.setTargetAtTime(0,now,.016)
      v.source.stop(now+.12)
    }
    pockets.clear();voices=null;next=0
  }
  function update(t,strength,bearing,distance,azimuth=0,clock=t){
    if(!(strength>.001)){stop();return}
    if(!voices){
      beds??=excitation(ac)
      voices=beds.map((s,i)=>start(s,t+1.76*i,i))
    }
    const now=ac.currentTime
    function set(i,amplitude,pan,rate,hz){
      const v=voices[i]
      v.gain.setTargetAtTime(amplitude,now,.057)
      v.pan.setTargetAtTime(Math.min(.97,Math.max(-.97,pan)),now,.046)
      v.source.playbackRate.setTargetAtTime(rate,now,.076)
      v.cutoff.setTargetAtTime(hz,now,.049)
    }
    // A broad resonance drops with the expanding air column. Only the
    // broken, aerated crest moves rapidly across the stereo field. Its
    // far edge is screened by the lip and loses treble on each pass.
    const span=1/Math.hypot(1,distance/24),power=strength*span
    const spin=2.45*clock+.092*clock*clock+.39*Math.sin(1.7*clock)
    const phase=azimuth+Math.PI*.5-spin
    const swell=Math.sin(phase),spray=Math.cos(phase)
    const pulse=.95+.13*Math.sin(5.72*t)+.09*Math.sin(8.1*t+1.63)
    const speed=.74+.29*strength
    // A breaking section of the rim traps a brief cluster of air below
    // the surface. Reuse the lake impact voices at a larger spatial scale.
    if(laps&&strength>.18&&t>=next&&pockets.size<3){
      const i=Math.floor(clock*6.41)%laps.length
      const v=start(laps[i],0,4)
      v.gain.value=.175*power*(.84+.26*spray)
      v.source.playbackRate.value=.52+.19*pulse+.093*spray
      v.cutoff.value=1250+1720*span
      v.pan.value=Math.max(-.89,Math.min(.89,bearing+.65*swell*span))
      pockets.add(v)
      next=t+.45+.16*Math.sin(3.61*t)+.13*Math.cos(7.19*t)
    }
    set(0,.081*power*pulse,.54*bearing,.69+.24*strength+.057*swell,
      284-138*strength+28*Math.sin(.56*phase))
    const intake=.47+.77*(.5-.5*swell)**3+.26*Math.sin(7.12*t)
    set(1,.096*power*intake,.78*bearing+.41*spray*span,
      .73*speed+.14*spray,390+380*span+170*swell)
    for(const side of [-1,1]){
      const near=.5+.5*side*spray
      set(side===1?2:3,.048*power*(.28+.72*span)*(.28+.91*near),
        .84*bearing+.92*side*span*swell,speed+side*.043*swell,
        820+span*(760+3520*near))
    }
  }
  return {update,stop}
}
