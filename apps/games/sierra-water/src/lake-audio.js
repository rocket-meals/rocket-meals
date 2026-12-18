import {makePaddleBank} from './paddle-sound.js';
import {clamp,rand} from './world.js';

// Eight independently playable catches and lifts followed by a 14 s
// stereo lake loop. The CC0 sources are listed in the distribution.
const bankURL=new URL('./lake-sounds.mp3',import.meta.url).href;
const entries=[0,1,2,3,4,5,6,7],lifts=[0,2,3,4,5,7];
function cycle(values,random){
  let bag=[],last;
  return ()=>{
    if(!bag.length){
      bag=values.slice();
      for(let i=bag.length-1;i>0;i--){
        const j=Math.floor(random()*(i+1));
        [bag[i],bag[j]]=[bag[j],bag[i]];
      }
      if(bag.at(-1)===last)bag.push(bag.shift());
    }
    return last=bag.pop();
  };
}
export function createLakeAudio(ac,bus){
  const random=rand(235780),entry=cycle(entries,random),lift=cycle(lifts,random);
  const synth=makePaddleBank(ac,random);
  const next=cycle([0,1,2,3,4,5],random);
  let bank,ambience,level=0,active,power=1;
  function ambienceLevel(v){
    level=v;
    ambience?.gain.setTargetAtTime(v,ac.currentTime,.23);
  }
  const ready=(async()=>{
    try{
      const response=await fetch(bankURL);
      if(!response.ok)return false;
      const bytes=await response.arrayBuffer();
      const decoded=await ac.decodeAudioData(bytes);
      if(decoded.duration<24||ac.state==='closed')return false;
      bank=decoded;
      const source=ac.createBufferSource();
      source.buffer=bank;source.loop=true;
      source.loopStart=10;source.loopEnd=24;
      ambience=ac.createGain();ambience.gain.value=0;
      source.connect(ambience).connect(bus);
      source.start(ac.currentTime,source.loopStart+random()*10);
      ambienceLevel(level);
      return true;
    }catch{
      // Local files, interrupted mobile transfers and browsers without
      // MP3 decoding keep using the physically timed synthesis below.
      return false;
    }
  })();
  function play(buffer,amount,position,rate,offset=0,span=buffer.duration,delay=0){
    const source=ac.createBufferSource(),gain=ac.createGain(),pan=ac.createStereoPanner();
    source.buffer=buffer;
    source.playbackRate.value=rate;
    gain.gain.value=amount;
    pan.pan.value=clamp(position,-.9,.9);
    source.connect(gain).connect(pan).connect(bus);
    source.onended=()=>{source.disconnect();gain.disconnect();pan.disconnect()};
    source.start(ac.currentTime+delay,offset,span);
    return {gain:gain.gain,pan:pan.pan};
  }
  function catchBlade(pan,close,speed,contact=0){
    const v=clamp(speed/5,0,1.5),i=next();
    const rate=(.91+.097*v)*(.963+.071*random());
    power=close*(.66+.32*v+.12*contact)*(.92+.135*random());
    if(bank){
      // A small, dull cavity closing underneath the field recording.
      // Leave headroom for the bright edge of the blade itself.
      active=play(bank,.211*power,pan,rate,entry()*1.2+.028,.548);
      play(synth.catch[i],.025*power,pan,.9*rate);
      play(synth.pull[i],.017*power,pan,rate,0,undefined,.041);
    }else{
      play(synth.catch[i],.133*power,pan,rate);
      active=play(synth.pull[i],.085*power,pan,rate,0,undefined,.04);
    }
  }
  function pull(pan){
    active?.pan.setTargetAtTime(clamp(pan,-.9,.9),ac.currentTime,.036);
  }
  function release(pan,quiet=false){
    active?.gain.setTargetAtTime(0,ac.currentTime,.042);
    active=null;
    if(quiet)return;
    const rate=.934+.136*random();
    if(bank)play(bank,.087*power,pan,rate,lift()*1.2+.624,.456);
    play(synth.release[next()],(bank?.033:.086)*power,pan,rate,0,undefined,.021+random()*.043);
  }
  function stone(pan,strength,delay=0){
    if(!bank)return false;
    const rate=clamp(1.06/(.75+Math.sqrt(strength)*.21),.78,1.39);
    play(bank,.137*strength,pan,rate,entry()*1.2+.03,.522,delay);
    play(synth.release[next()],.048*strength,pan,.98,0,undefined,delay+.189);
    return true;
  }
  return {ready,get recorded(){return !!bank},catchBlade,pull,release,stone,ambienceLevel};
}
