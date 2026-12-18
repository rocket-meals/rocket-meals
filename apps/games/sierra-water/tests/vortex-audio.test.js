import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createVortexAudio} from '../src/vortex-audio.js'
import {vortexStrength} from '../src/vortex-flow.js'

function testContext(){
  const players=[]
  function param(value=0){
    return {value,setTargetAtTime(x,time,decay){
      assert(Number.isFinite(x)&&time>=0&&decay>0)
      this.value=x
    }}
  }
  function node(properties){
    return {connect(target){this.output=target;return target},disconnect(){this.output=null},...properties}
  }
  return {
    players,currentTime:0,allocated:0,
    createBuffer(channels,n,rate){
      this.allocated+=n*channels
      const pcm=new Float32Array(n)
      return {duration:n/rate,getChannelData:()=>pcm}
    },
    createBufferSource(){
      const v=node({playbackRate:param(1),start(time,offset){
        assert(offset>=0&&offset<this.buffer.duration)
      },stop(time){this.stopTime=time}})
      players.push(v)
      return v
    },
    createGain(){return node({gain:param(1)})},
    createBiquadFilter(){return node({Q:param(),frequency:param(1000)})},
    createStereoPanner(){return node({pan:param()})}
  }
}

test('The whirlpool follows the listener, reuses the water beds and releases every voice on pause',()=>{
  const ac=testContext(),bus={}
  const beds=Array.from({length:4},()=>({duration:4})),laps=[{duration:.79}]
  const vortex=createVortexAudio(ac,bus,beds,laps)
  vortex.update(0,0,0,5)
  assert.equal(ac.players.length,0)
  vortex.update(3,1,.7,5)
  assert.equal(ac.players.filter(v=>v.loop).length,4)
  assert.equal(ac.allocated,0)
  const core=ac.players[0].output.output
  const near=core.gain.value
  assert.equal(core.output.output,bus)
  assert(core.output.pan.value>0)
  vortex.update(3,1,-.7,60)
  assert(core.gain.value<near*.5)
  assert(core.output.pan.value<0)
  for(let i=1;i<=60;i++){
    ac.currentTime=i/30
    vortex.update(3+ac.currentTime,1,.8,7)
  }
  assert(ac.players.length<=7,'only three simultaneous cavity closures')
  vortex.stop()
  for(const source of ac.players){
    assert.equal(source.output.output.gain.value,0)
    assert(source.stopTime>=ac.currentTime&&source.stopTime<ac.currentTime+.15)
    source.onended()
    assert.equal(source.output,null)
  }
  const count=ac.players.length
  vortex.update(6,1,0,5)
  assert(ac.players.length>count)
  vortex.update(12,vortexStrength(12),0,5)
  assert(ac.players.every(s=>s.stopTime))
})

test('The fallback generates one small excitation and stays silent through refill',()=>{
  const ac=testContext(),vortex=createVortexAudio(ac,{})
  for(let i=0;i<=720;i++){
    const t=i/30
    ac.currentTime=t
    vortex.update(t,vortexStrength(t),0,16)
  }
  assert.equal(ac.players.length,4)
  assert(ac.allocated>0&&ac.allocated<60000)
  assert(ac.players.every(s=>s.stopTime<=12.15))
  assert.equal(new Set(ac.players.map(v=>v.buffer)).size,1)
  const pcm=ac.players[0].buffer.getChannelData(0)
  assert(pcm.some(x=>Math.abs(x)>.2)&&pcm.every(Number.isFinite))
})
