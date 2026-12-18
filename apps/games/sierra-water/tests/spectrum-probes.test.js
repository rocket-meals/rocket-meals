import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSpectrum,dispersion,periods,spatialFrequency,waveSeeds} from '../src/spectrum.js';

const renderer={capabilities:{getMaxAnisotropy:()=>1},getRenderTarget:()=>null,setRenderTarget(){},render(){}};

for(const low of [true,false])test(`Spectral contact uses all 896 travelling waves at arbitrary leads (${low?'Economy':'High'})`,()=>{
  const field=createSpectrum(renderer,low);
  const n=field.height.image.width,seeds=waveSeeds(n);
  const modes=Array.from({length:n*n},(_,i)=>4*i)
    .sort((i,j)=>seeds[j]**2+seeds[j+1]**2-seeds[i]**2-seeds[i+1]**2)
    .slice(0,896).map(i=>{
      const kx=spatialFrequency(i/4%n,n)*2*Math.PI/periods[0];
      const kz=spatialFrequency(Math.floor(i/4/n),n)*2*Math.PI/periods[0];
      return {kx,kz,rate:dispersion(Math.hypot(kx,kz)),amp:Math.hypot(seeds[i],seeds[i+1]),
        offset:Math.atan2(seeds[i+1],seeds[i])};
    });
  const half=periods[0]*.5/n;
  // Multiple spatial probes at a shared time, a different lead, then an
  // earlier time. Spray can sample the past and a restart resets the clock.
  for(const time of [0,19.75,723.51,86400,.008]){
    field.update(time);
    for(const lead of [.071,.016,-.18,.071,0]){
      for(const [x,z] of [[half,half],[-5.314,-148.43],[12.6,232.9],[0,0]]){
        let expected=0;
        for(const {kx,kz,rate,amp,offset} of modes)
          expected+=amp*Math.cos(kx*(x-half)+kz*(z-half)-rate*Math.max(0,time+lead)+offset);
        const error=Math.abs(expected-field.heightAt(x,z,lead));
        assert(error<2e-11,`height error ${error} m after ${time} s with lead ${lead}`);
      }
    }
  }
});
