import {clamp} from './world.js';
import {lakeReveal} from './lake-reveal.js';
import {paperRace,releaseTime} from './regatta.js';
import {cycleLength,levelTime} from './reservoir.js';
import {revealTrack,revealCuts,raceTrack} from './film-track.js';
import {solarPosition} from './solar.js';

const sideLight=solarPosition(52,38);
const rank=n=>n+((n%100>=11&&n%100<=13)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th'));

// Shared by the standalone films and Patch. Reuse models and GPU buffers
// on replay. Inactive worlds take no simulation or draw time.
export function createStory(ctx,feature){
  const {params,camera}=ctx;
  const isRace=feature==='race',duration=isRace?25:cycleLength;
  const cuts=isRace?[3.8,7.75,11.8,16.5,18.7,21.75]:revealCuts;
  const scene=isRace?paperRace(ctx):lakeReveal(ctx);
  let t=0,lastCut=-1,lastPuff=-1,opening=0;
  const show={...scene,active:false,duration,feature,cuts,wide:false,distance:1,orbit:0,
    poseOverride:null,paused:false,dirty:true,
    get time(){return t},
    get finished(){
      if(!isRace)return t>=duration;
      const b=scene.race.boats[0];
      return !!b.rank||b.capsized||t>=duration;
    },
    get fullness(){return isRace?null:1-scene.basin.drop.value/scene.basin.limit},
    setLevel(fraction){
      if(isRace||!Number.isFinite(fraction))return;
      this.pause(true);this.wide=true;
      this.seek(fraction>=1?0:levelTime(fraction,s=>scene.basin.sample(s)/scene.basin.limit));
    },
    get status(){
      if(isRace){
        const {race}=scene,b=race.boats[0];
        return (b.rank?'Finished ':'Red 01 · ')+rank(race.heroRank)+' / 1,000';
      }
      const d=scene.basin.drop.value;
      return (d<.005?'Full lake':d.toFixed(1)+' m down')+' · '+(scene.basin.displaced/1000).toFixed(1)+'M L out';
    },
    // A gust on the selected side nudges the red fold. The current
    // and hull contacts take over again immediately after the impulse.
    nudge(side){
      if(!isRace||this.paused||this.finished||!side||t-lastPuff<.29)return false;
      // Accept a starting tap while the release rope is still up. Only
      // the last direction counts, so a slow first frame cannot stack pushes.
      if(t<releaseTime){opening=Math.sign(side);return true}
      const b=scene.race.boats[0];
      lastPuff=t;
      const sign=side*(camera.matrixWorld.elements[0]>=0?1:-1);
      b.vx+=sign*2.3;b.spin+=sign*.76;
      return true;
    },
    enable(value){
      this.active=value;
      for(const o of scene.objects)o.visible=value;
      if(!value){
        scene.basin?.set(0);
        if(!isRace)ctx.audio?.pauseVortex?.();
        params.solar=null;
        delete params.sunX;delete params.sunY;
        ctx.aquatic.group.visible=true;
        return;
      }
      ctx.feature=this;
      ctx.nav.go(isRace?4:3);
      ctx.aquatic.group.visible=isRace;
      this.wide=false;
      this.reset();
      this.pause(ctx.reducedMotion);
    },
    seek(value){
      const s=clamp(value,0,duration);
      if(s<t)lastPuff=-1;
      t=s;
      this.dirty=true;
      ctx.invalidate();
    },
    pause(setting){this.paused=!!setting;if(setting&&!isRace)ctx.audio?.pauseVortex?.()},
    reset(){
      lastCut=lastPuff=-1;opening=0;
      this.orbit=0;this.distance=1;
      this.seek(0);this.pause(false);
      scene.step(0,true);
    },
    advance(dt){
      t=Math.min(duration,t+dt);
      if(Math.abs(t-duration)<1e-8)t=duration;
      const cut=cuts.reduce((n,c)=>n+(t+1e-8>=c),0);
      if(cut!==lastCut){
        lastCut=cut;
        ctx.invalidate(true);
      }
      // The two surface shots are in morning backlight. Direct sun
      // reaches the valley floor in the middle of the time lapse.
      const lit=!isRace&&(this.wide||cut>0&&cut<revealCuts.length);
      params.solar=lit?sideLight:null;
      params.sunX=isRace?.418:-.31;params.sunY=isRace?.532:.347;
      if(opening&&t>=releaseTime){this.nudge(opening);opening=0}
      scene.step(t);
      const pose=this.poseOverride??(isRace?raceTrack(t,scene.race.boats[0],this.wide):revealTrack(t,scene.basin.level,this.wide,camera.aspect));
      let [x,y,z,u,v,w,fov]=pose;
      const dx=(x-u)*this.distance,dz=(z-w)*this.distance;
      x=u+dx*Math.cos(this.orbit)-dz*Math.sin(this.orbit);
      z=w+dz*Math.cos(this.orbit)+dx*Math.sin(this.orbit);
      if(!isRace&&this.orbit)y=Math.max(y,scene.basin.level+1.3);
      camera.position.set(x,y,z);camera.lookAt(u,v,w);
      camera.fov=clamp(fov*Math.max(1,Math.pow(1.28/camera.aspect,.51)),23,94);
      camera.updateProjectionMatrix();
      if(t>=duration)this.paused=true;
      this.dirty=false;
    }
  };
  return show;
}
