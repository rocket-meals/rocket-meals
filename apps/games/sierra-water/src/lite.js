// An oblique, illustrated view for browsers without hardware WebGL.
// The three static plates are painted on a resize or a change of view.
// The moving shoreline, boats, glints and ripples share one map in between.
import {createLakeAudio} from './lake-audio.js';
import {createVortexAudio} from './vortex-audio.js';
import {vortexStrength} from './vortex-flow.js';
import {drawLiteVortex} from './lite-vortex.js';
import {rand,noise,center,width,smooth,clamp} from './world.js';
import {MAX_DROP,drawSpan,cycleLength,levelTime} from './reservoir.js';

const {sin,cos,abs,PI,sqrt,exp}=Math, tau=2*PI;
// Keep all the plates on the CPU. Even one GPU-backed drawImage source
// can move thousands of little foam marks onto a software GL driver.
function pixels(node,alpha=true){
  return node.getContext('2d',{alpha,willReadFrequently:true});
}
function polygon(c,ink,...p){
  c.beginPath();c.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  c.closePath();c.fillStyle=ink;c.fill();
}
function stroke(c,color,w,x,y,u,v){
  c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
}
function spot(c,color,x,y,r,h=r){
  c.fillStyle=color;c.beginPath();c.ellipse(x,y,r,h,0,0,tau);c.fill();
}
function fade(c,x,y,u,v,...stops){
  const g=c.createLinearGradient(x,y,u,v);
  stops.forEach((s,i)=>g.addColorStop(i/(stops.length-1),s));return g;
}

function granite(c,x,y,r,random,dusk){
  c.save();c.translate(x,y);c.scale(r,r*(.52+.32*random()));c.rotate(.77-random()*1.54);
  spot(c,'#12293768',.15,.36,1.21,1.03);
  polygon(c,dusk?'#574657':'#455561',-1,.11,-.64,-.52,.65,-.52,1,.04,.78,.71,-.14,1,-.82,.77);
  polygon(c,dusk?'#9b736a':'#84918a',-1,.11,-.74,-.69,.27,-1,.82,-.6,1,.04,.26,.55,-.79,.58);
  polygon(c,dusk?'#e8aa79':'#d1c6a8',-1,.11,-.76,-.68,.27,-1,.71,-.69,-.17,-.3,-.76,.23);
  polygon(c,'#f8ebcc65',-.76,.23,-.17,-.3,.71,-.69,.39,.01);
  if(r>6)stroke(c,'#13313c6b',.026,-.15,-.31,.39,.02);
  c.restore();
}

function pine(c,x,y,h,random,dusk){
  c.save();c.translate(x,y);
  const green=random(),lean=random()*.08-.04;
  c.scale(h,h);c.rotate(lean);
  polygon(c,'#10242477',-.08,-.01,.78,.16,1.01,.27,.53,.27,.12,.18,-.14,.05);
  spot(c,'#0c222881',0,0,.22,.076);
  stroke(c,'#392f29',.04,0,.02,0,-.37);
  const deep=dusk?'#241f39':green>.45?'#0d3435':'#12393a',
    mid=dusk?'#493040':green>.5?'#23594b':'#2d5a4e',
    lit=dusk?'#9c5742':green>.42?'#538452':'#668753';
  for(let i=0;i<6;i++){
    const v=-i*.134-.10,r=(.28-i*.039)*(.87+.2*random());
    polygon(c,deep,0,v-.24,-r*1.04,v+.018,-r*.51,v,.06*r,v+.049,.43*r,v+.009,r,v+.016);
    polygon(c,mid,0,v-.26,-r,v,-r*.37,v-.026,0,v+.015,.72*r,v-.029);
    polygon(c,i>3?(dusk?'#df9660':'#aac272'):lit,0,v-.26,-r,v,-.52*r,v-.041,-.35*r,v-.018);
  }
  c.restore();
}

function house(c,x,y,s,tower){
  c.save();c.translate(x,y);c.scale(s,s);
  polygon(c,'#36262380',-15,6,33,19,57,7,12,-7);
  polygon(c,'#805838',-20,-3,4,1,4,17,-20,10);
  polygon(c,'#493e35',4,1,24,-4,24,10,4,17);
  polygon(c,'#e2c994',4,4,15,-10,24,-5);
  c.fillStyle='#352e27';
  for(let j=0;j<3;j++)c.fillRect(-17+7*j,j*2,4,6);
  polygon(c,'#473332',10,15,10,5,16,3,16,13);
  polygon(c,'#5d3730',-21,-2,3,6,14,-9,-9,-16);
  polygon(c,'#9f5039',-23,-5,3,3,14,-10,-10,-18);
  polygon(c,'#713c30',-10,-18,14,-10,27,-3,4,-10);
  stroke(c,'#e9ae75',1.65,-10,-17,14,-10);
  for(let j=0;j<6;j++)stroke(c,'#57273094',.82,-20+j*4,-5+j*1.23,-10+j*4,-17+j*1.33);
  if(tower){
    polygon(c,'#c7976b',-5,-6,4,-4,4,-35,-5,-37);
    polygon(c,'#745138',4,-4,11,-7,11,-37,4,-35);
    polygon(c,'#554039',-8,-36,13,-36,3,-59);
    polygon(c,'#ca8857',-8,-36,3,-34,3,-59);
    c.fillStyle='#2b292b';c.fillRect(-3,-32,4,7);c.fillRect(6,-32,3,6);
    stroke(c,'#483937',1,3,-57,3,-66);stroke(c,'#483937',1,-1,-63,7,-63);
  }
  c.restore();
}

// Bow points to the right. Draw at the artificial waterline, in pixels.
function craft(c,x,y,yaw,kayak,t,strokePower){
  c.save();c.translate(x,y);c.rotate(yaw);
  spot(c,'#06282fb3',3,6,kayak?37:46,kayak?8:18);
  if(kayak){
    polygon(c,'#5d2421',-40,0,-8,-8,10,-7,42,0,11,9,-15,8);
    polygon(c,'#e05323',-40,0,-7,-8,8,-7,42,0,10,6,-9,6);
    polygon(c,'#ffae43',-39,0,-7,-8,9,-7,41,0,3,-2);
    stroke(c,'#ffdf73',1,-36,-1,35,-1);
    spot(c,'#122e3b',0,0,13,6);
    for(const d of [-1,1]){
      stroke(c,'#353c3a',1.2,18*d,-4,24*d,3);
      stroke(c,'#353c3a',1.2,18*d,4,24*d,-3);
    }
    c.translate(3,0);c.rotate((.32+strokePower*.39)*sin(5.1*t));
    stroke(c,'#f5dac6',2,0,-26,0,26);
    for(const d of [-1,1]){
      spot(c,'#f3bc48',0,24*d,2.6,7);
      stroke(c,'#182e44',4,0,12*d,-4,d*4);
    }
    spot(c,'#fb8a33',-4,0,6,7);
    spot(c,'#182536',-5,-1,5);
    spot(c,'#42637c',-5,-2,3.7);
  }else{
    polygon(c,'#2e2928',-42,-15,8,-18,33,-11,48,0,33,12,8,19,-42,16);
    polygon(c,'#fbdb98',-42,-16,7,-19,33,-12,48,0,33,10,8,16,-42,15);
    polygon(c,'#99442b',-40,-14,7,-17,32,-10,45,0,31,8,8,14,-40,13);
    for(let j=-4;j<=4;j++)stroke(c,'#eea25c99',1,-40,j*3,42-4*abs(j),j*3);
    c.fillStyle='#42211d';c.fillRect(-29,-12,38,23);
    for(const u of [-25,-8]){
      c.fillStyle='#b9976e';c.fillRect(u,-11,7,21);
      c.fillStyle='#fff0bb';c.fillRect(u,-11,4,20);
      stroke(c,'#8c6241',1,u,0,u+6,0);
    }
    spot(c,'#233137',-1,-5,4.5);
    spot(c,'#58351a',0,-6,3);
    polygon(c,'#396379',6,-14,13,-11,13,9,6,12);
    stroke(c,'#d3ffff',2,12,-11,12,9);stroke(c,'#e6f8f1',1,6,-1,13,-1);
    stroke(c,'#efcd7f',1.5,17,0,43,0);
    stroke(c,'#e9c381',2,-44,-11,-44,11);
  }
  c.restore();
}

function paper(red){
  const s=document.createElement('canvas');s.width=64;s.height=42;
  const c=pixels(s);c.translate(32,22);
  spot(c,'#08283998',1,9,23,6);
  polygon(c,red?'#b22d24':'#96866c',-30,-7,30,-7,0,7);
  polygon(c,red?'#fe5138':'#fff9dc',-18,3,1,-19,14,3);
  polygon(c,red?'#ba1828':'#bdb199',1,-19,14,3,0,3);
  polygon(c,red?'#ff3c22':'#fff7de',-30,-7,0,0,30,-7,16,10,-15,10);
  polygon(c,red?'#b90c17':'#bcae96',-30,-7,0,0,-15,10);
  if(red)stroke(c,'#fff6dd',2,-3,-6,4,-6);
  return s;
}

export function createLite(canvas){
  const c=pixels(canvas,false);
  const steer=new Set(),waves=[],wake=[],nudges=[],sheet=paper(false),scarlet=paper(true);
  const settings={light:'morning',wind:50,clarity:100,flow:60,polar:false};
  let scene='cove',story=null,W=0,H=0,k=1,t=0,dusk=false,river=false;
  let boat,speed=0,rank=1,finished=false,map,bed,water,land,dock,shore,islet,lightX=0;
  const fleet=[],rng=rand(167);
  for(let i=0;i<1000;i++){
    const lane=i?(.5+i%37)/37:.53;
    fleet.push({lane,lead:i ? .22-.016*Math.floor(i/37)+.006*rng() : .20,
      rate:i ? .023+.004*rng()+.008*sin(PI*lane)**2 : .0353,phase:tau*rng()});
  }
  const xAt=(y,side,d=0)=>{
    const f=clamp(y/H*180,0,179.999),j=Math.floor(f),b=map[j],a=map[j+1];
    return b[side]+d*b[side+2]+(f-j)*(a[side]-b[side]+d*(a[side+2]-b[side+2]));
  };
  function waterShape(d){
    const p=new Path2D();
    // Keep the clipping bounds outside the image. Some software rasterizers
    // otherwise leave a one-pixel seam at the left edge of a narrow stream.
    p.moveTo(-60,-90);p.lineTo(map[0][0]+d*map[0][2],-60);
    for(let i=0;i<=180;i++)p.lineTo(map[i][0]+d*map[i][2],H*i/180);
    p.lineTo(map[180][0]+d*map[180][2],H+60);
    p.lineTo(map[180][1]+d*map[180][3],H+60);
    for(let i=180;i>=0;i--)p.lineTo(map[i][1]+d*map[i][3],H*i/180);
    p.lineTo(map[0][1]+d*map[0][3],-60);p.lineTo(W+60,-90);
    p.closePath();return p;
  }
  function plate(){
    const node=document.createElement('canvas');
    node.width=canvas.width;node.height=canvas.height;
    const a=pixels(node);a.scale(k,k);
    return a;
  }
  function paintWater(){
    // A sampled bathymetric tint with shallow sandbars, teal shelves and
    // a dark meandering channel. Computed once, never per animation tick.
    const a=document.createElement('canvas');
    const w=a.width=Math.ceil(W*.67),h=a.height=Math.ceil(H*.67);
    const q=pixels(a,false),img=q.createImageData(w,h),p=img.data;
    const clear=settings.clarity/100, noon=settings.light==='noon';
    const basin=dusk?[28,44,66]:noon?[6,78,101]:[8,62,77];
    const shelf=dusk?[88,115,123]:[33,148,149];
    const sand=dusk?[218,170,116]:[166,212,167];
    const tint=dusk?[171,75,39]:[47,61,49];
    for(let j=0;j<h;j++){
      const y=j*H/h,l=xAt(y,0),r=xAt(y,1),span=r-l;
      for(let i=0;i<w;i++){
        const x=i*W/w,n=noise(x*.014,y*.015),fine=noise(x*.084,y*.081);
        const u=(x-l)/span,s=Math.min(u,1-u);
        const depth=s+.039*n+.009*fine;
        const floor=(1-smooth(.013,.095*clear,depth))*.96;
        const teal=(1-smooth(.04,.31*clear,depth))*(1-floor);
        const shadow=noise(x*.005+.99,y*.006)*13+n*7+fine*3.4;
        const sun=(settings.polar ? .2:1)*exp(-(((x-lightX-22*n)/(.12*W))**2))*(1-.84*y/H);
        const m=(i+j*w)*4;
        for(let b=0;b<3;b++)p[m+b]=basin[b]*(1-floor-teal)+shelf[b]*teal+sand[b]*floor+
          shadow+sun*tint[b];
        p[m+3]=255;
      }
    }
    q.putImageData(img,0,0);water=a;
  }
  function settlement(c,random){
    c.fillStyle=fade(c,0,0,W,H,'#917657','#c8ad82','#735a49');c.fillRect(0,0,W,H);
    for(let j=0;j<6600;j++){
      const x=random()*W,y=random()*H;
      spot(c,j%2?'#443e312b':'#fff2ba34',x,y,random()*4,.7+random()*1.3);
    }
    const sx=W*.336,sy=H*.565,scale=Math.min(1,W/845,H/460);
    c.save();c.translate(sx,sy);c.scale(scale,scale);
    const road=y=>21*sin(1.3-y/66)-7;
    c.beginPath();c.moveTo(road(-230),-H/scale);
    for(let y=-230;y<=230;y+=5)c.lineTo(road(y),y);
    c.lineTo(road(230),H/scale);
    c.strokeStyle='#775541a1';c.lineWidth=18;c.stroke();
    c.strokeStyle='#e3c08a';c.lineWidth=10;c.stroke();
    for(let j=0;j<6;j++){
      const y=-169+j*61,x=road(y);
      house(c,x-45,y,.85+random()*.3,false);
      if(j!==2)house(c,x+39,y+8,.92,j===3);
    }
    c.restore();
    for(let j=0;j<65;j++){
      const y=random()*H,x=(.56+random()*.26)*W;
      const h=11+random()*30;
      stroke(c,'#674a3194',3,x,y,x+h*.61,y+h*.32);
      stroke(c,'#533d29',3,x,y,x-3,y-h);
      for(let i=0;i<4;i++)stroke(c,'#483423',1.2,x-2,y-h*(.29+.14*i),x+(i%2?-1:1)*7,y-h*(.45+.14*i));
    }
    craft(c,.714*W,.68*H,-.35,false,0,0);
  }
  function landscape(){
    dusk=settings.light==='dusk';river=scene==='inlet'||scene==='race';
    lightX=W*(river ? .53:.626);
    // Sample the Sierra reach from the last bend to the inlet, or the
    // spreading lake. The extra indentations give the coves their depth.
    map=[];
    for(let i=0;i<=180;i++){
      const u=i/180,z=river?130+47*u:182+87*u;
      const m=river ? .495+center(z)/65+.069*sin(10*u):.50+center(z)/234;
      const r=river ? .198+(width(z)-11)/112:.17+width(z)/348+.029*sin(12*u);
      const notch=scene==='cove'||scene==='cruise' ? .11*exp(-(((u-.55)/.115)**2)):0;
      const left=W*clamp(m-r+.024*noise(16,u*11)+.011*noise(6,u*47)+notch,.025,.69);
      const right=W*clamp(m+r+.029*noise(4,u*9)+.009*noise(7,u*50),left/W+.24,.975);
      const stream=W*(.537+.044*sin(u*13)+.018*sin(u*23));
      const delta=W*(.019+.011*noise(34,u*15));
      map.push([left,right,stream-delta-left,stream+delta-right]);
    }
    shore=waterShape(0);paintWater();
    const random=rand(662);
    if(scene==='drain'){
      const a=plate();settlement(a,random);bed=a.canvas;
    }else bed=null;
    const a=plate();land=a.canvas;
    const forest=fade(a,0,0,.36*W,H,...(dusk?['#8d6151','#59423e','#332d35']:['#78895b','#50663e','#2e4d38']));
    a.fillStyle=forest;a.fillRect(0,0,W,H);
    for(let j=0;j<4900;j++){
      const x=random()*W,y=random()*H,r=random();
      if(x>xAt(y,0)&&x<xAt(y,1))continue;
      if(r>.982)granite(a,x,y,random()*29+12,random,dusk);
      else spot(a,j%2?'#191d1559':'#ffe58243',x,y,random()*3,.5+random()*2);
    }
    a.lineJoin='round';
    for(const [line,shade] of [[42,'#7e795c'],[30,'#ad9870'],[16,'#ddc69b'],[6,'#f8edbe']]){
      a.lineWidth=line;a.strokeStyle=shade;a.stroke(shore);
    }
    a.globalCompositeOperation='destination-out';a.fillStyle='#000';a.fill(shore);a.globalCompositeOperation='source-over';
    for(let j=0;j<1750;j++){
      const side=j%2,y=H*random(),x=xAt(y,side)+(side?1:-1)*(random()*27-7);
      if(random()<.12)granite(a,x,y,.8+random()**3*10,random,dusk);
      else spot(a,j%3?'#635d4266':'#f4eac872',x,y,random()*2.3,.5+random());
    }
    for(let j=0;j<37;j++){
      const y=H*random(),side=j%2,x=xAt(y,side);
      granite(a,x+(side?1:-1)*(14+random()*14),y,11+random()*20,random,dusk);
    }
    const trees=[];
    for(let j=0;j<1650;j++){
      const x=random()*W,y=random()*(H+80),side=x>xAt(y,1);
      if((side?x-xAt(y,1):xAt(y,0)-x)>16+random()*20)
        trees.push({x,y,h:(14+random()**1.4*42)*(.79+.55*y/H)});
    }
    trees.sort((a,b)=>a.y-b.y);
    for(const tree of trees)pine(a,tree.x,tree.y,tree.h,random,dusk);
    islet=null;
    if(!river&&!bed){
      const y=H*.277,r=Math.min(44,W*.054,H*.1),x=xAt(y,1)-2.34*r;
      islet={x,y,r};
      a.save();a.translate(x,y);a.scale(r,r*.62);
      const shelf=a.createRadialGradient(0,0,.5,0,0,2.1);
      shelf.addColorStop(0,dusk?'#edab66ca':'#adecafec');
      shelf.addColorStop(1,dusk?'#cf966900':'#85edd900');
      spot(a,shelf,0,0,2.1);
      spot(a,'#ffe9bc88',0,0,.96,.88);a.restore();
      for(let j=0;j<39;j++){
        const d=(j<12 ? .74:1.35)*sqrt(random()),theta=j*2.4;
        granite(a,x+cos(theta)*r*d,y+sin(theta)*r*.45*d,r*(j<12 ? .46:.21)*(.47+.65*random()),random,dusk);
      }
      pine(a,x+.38*r,y-.19*r,r*1.23,random,dusk);
      pine(a,x-.09*r,y-.05*r,r*1.85,random,dusk);
      pine(a,x-.48*r,y+.12*r,r*.93,random,dusk);
    }
    dock={x:xAt(.55*H,0)+Math.min(W*.135,117),y:.55*H};
    if(scene==='cove'||scene==='cruise'){
      const {x,y}=dock;
      a.fillStyle='#14292b7a';a.fillRect(x-142,y-7,152,27);
      a.fillStyle='#493226';a.fillRect(x-146,y-13,146,26);
      for(let j=0;j<18;j++){
        a.fillStyle=j%2?'#b78757':'#a16c44';a.fillRect(x-8-j*8,y-13,7,25);
      }
      for(const d of [-1,1])for(let j=0;j<4;j++){
        spot(a,'#352514',x-6-j*37,y+d*12,3.7);
        spot(a,'#eac68b',x-6-j*37,y+d*12-3,2.9);
      }
    }
    const haze=fade(a,0,0,0,.58*H,dusk?'#f3956939':'#b7e6de5e','#c8f4fa00');
    a.fillStyle=haze;a.fillRect(0,0,W,.58*H);
  }
  function depth(){
    const t=story?.time||0;
    const [open,empty,fill,close]=drawSpan;
    return scene==='drain'?smooth(open,empty,t)*(1-smooth(fill,close,t)):0;
  }
  function storyState(){
    return {duration:scene==='race'?25:cycleLength,time:0,paused:false,
      pause(v){this.paused=v;if(v)vortexAudio?.stop()},
      seek(s){
        this.time=clamp(s,0,this.duration);
        while(nudges.length&&nudges[nudges.length-1].time>this.time)nudges.pop();
        if(scene==='race')race(false);
      },
      get finished(){return scene==='race'?finished:this.time>=this.duration},
      nudge(side){
        if(scene!=='race'||this.paused||finished||!side)return false;
        const when=Math.max(0,this.time-1.48);
        if(nudges.length&&this.time-nudges[nudges.length-1].time<.29)return false;
        if(!when)nudges.length=0;
        const dir=Math.sign(side);
        // Steering into the bend's quicker outer current gives more
        // forward motion than a push into slower water on the inside.
        const gain=dir*sin(.63*when+.8)*.005+.0033;
        nudges.push({when,dir,gain,time:this.time});
        return true;
      },
      reset(){this.time=0;this.paused=false;waves.length=nudges.length=0;if(scene==='race')race(false)},
      get fullness(){return 1-depth()},
      setLevel(fraction){
        this.pause(true);
        this.seek(fraction>=1?0:levelTime(fraction,t=>smooth(drawSpan[0],drawSpan[1],t)));
      },
      get status(){
        if(scene==='drain')return depth()?(depth()*MAX_DROP).toFixed(1)+' m down':'Full lake';
        const suffix=rank%100>10&&rank%100<14?'th':({1:'st',2:'nd',3:'rd'})[rank%10]||'th';
        return (finished?'Finished ':'Red 01 · ')+rank+suffix+' / 1,000';
      }
    };
  }
  function start(){
    vortexAudio?.stop();
    waves.length=wake.length=nudges.length=0;speed=0;steer.clear();rank=1;
    story=scene==='race'||scene==='drain'?storyState():null;
    const moored=scene==='cove',y=moored?dock.y+35:H*.61;
    const x=moored?dock.x-30:(xAt(y,1)+xAt(y,0))*.5;
    boat={x,y,yaw:moored?0:-1.1};
    if(scene==='cruise')speed=48;
    if(scene==='race')race(false);
  }
  function resize(){
    const oldW=W,oldH=H;
    const w=Math.max(2,canvas.clientWidth),h=Math.max(2,canvas.clientHeight);
    const d=Math.min(2,devicePixelRatio||1,sqrt(1700000/(w*h)));
    canvas.width=Math.max(2,Math.round(w*d));canvas.height=Math.max(2,Math.round(h*d));
    k=sqrt(canvas.width*canvas.height/550000);
    W=canvas.width/k;H=canvas.height/k;
    c.setTransform(k,0,0,k,0,0);landscape();
    if(boat&&scene!=='cove'){
      boat.x*=W/oldW;boat.y*=H/oldH;wake.length=waves.length=0;
    }else start();
  }
  function set(v){
    const old=scene;
    if(v.scene)scene=v.scene;
    const paint=old!==scene||['light','clarity','polar'].some(key=>v[key]!==undefined&&v[key]!==settings[key]);
    for(const key in settings)if(v[key]!==undefined)settings[key]=v[key];
    if(paint)landscape();
    if(old!==scene)start();
  }
  function cast(){
    if(scene==='cove'){scene='cruise';speed=7}
  }
  function ripple(u,v){
    const x=W*u,y=H*v,d=depth();
    if(x<xAt(y,0,d)||x>xAt(y,1,d))return false;
    if(islet&&Math.hypot(x-islet.x,1.7*(y-islet.y))<islet.r)return false;
    if(enabled)voice.stone(u*1.6-.8,.64);
    if(waves.length===16)waves.shift();
    waves.push({x,y,age:0});return true;
  }
  function drive(dt){
    if(scene==='cove')return;
    const kayak=scene==='kayak';
    const turn=+steer.has('right')-steer.has('left');
    const push=+steer.has('up')-steer.has('down');
    boat.yaw+=turn*(kayak?2.23:1.8)*dt;
    const limit=kayak?73:174;
    speed=clamp(speed+push*limit*dt,-limit*.54,limit)*exp(-(push ? .12:.59)*dt);
    const vx=cos(boat.yaw)*speed,vy=sin(boat.yaw)*speed;
    const margin=20+21*abs(cos(boat.yaw));
    boat.y=clamp(boat.y+dt*vy,38,H-38);
    boat.x=clamp(boat.x+dt*vx,xAt(boat.y,0)+margin,xAt(boat.y,1)-margin);
    if(islet){
      const w=islet.r+margin,h=islet.r*.59+19+21*abs(sin(boat.yaw));
      const dx=(boat.x-islet.x)/w,dy=(boat.y-islet.y)/h,len=Math.hypot(dx,dy);
      if(len<1&&len>0){
        boat.x=islet.x+w*dx/len;boat.y=islet.y+h*dy/len;
      }
    }
    if(abs(speed)>4&&(!wake.length||t-wake[wake.length-1].t>.04)){
      wake.push({x:boat.x-28*cos(boat.yaw),y:boat.y-28*sin(boat.yaw),a:boat.yaw,t});
    }
    while(wake.length&&t-wake[0].t>2.1)wake.shift();
  }
  function trails(){
    const kayak=scene==='kayak';
    for(const p of wake){
      const age=t-p.t,w=(kayak?6:13)+(kayak?12:22)*age;
      c.globalAlpha=(1-age/2.11)*.5;
      for(const d of [-1,1]){
        const x=p.x-sin(p.a)*w*d,y=p.y+cos(p.a)*w*d;
        stroke(c,'#b4eddf',2.2,x,y,x-cos(p.a)*11,y-sin(p.a)*11);
        spot(c,'#d7fffc',x+2,y+2,1.4);
      }
      spot(c,'#c7f3eb',p.x+sin(p.t*173)*4,p.y+sin(p.t*85)*6,kayak?1.2:3);
    }
    c.globalAlpha=1;
  }
  function shimmer(clock){
    const wind=settings.wind/100,filter=settings.polar ? .25:1;
    const bright=dusk?'#ffdc9d':'#fff8d8';
    const drift=clock*settings.flow*.33;
    for(let j=0;j<550;j++){
      const y=(j*434.731+(river?drift:clock*2.2))%H;
      const l=xAt(y,0),r=xAt(y,1),lane=(j*.61803)%1,x=l+(r-l)*lane;
      const a=sin(clock*(.9+wind)+87.66*j)*.5+.5;
      const glow=exp(-(((x-lightX)/(.12*W))**2));
      c.globalAlpha=(.075+.25*glow)*(.65+.4*wind)*filter*a;
      const len=4+(j%11)*1.96;
      if(river&&j%3===0){
        const y2=y+len,l2=xAt(y2,0);
        stroke(c,'#a8f3da',1.28,x,y,l2+lane*(xAt(y2,1)-l2),y2);
      }else stroke(c,bright,1,x,y,x+len,y+.7);
    }
    for(let j=0;j<153;j++){
      const y=j*.00631*H+6*sin(34.8*j+clock*.8);
      const x=lightX+W*.096*sin(17*j)*sin(2.1*j)+6*cos(1.3*clock+j);
      const f=Math.max(0,sin(j*77+clock*(2+wind)))**4;
      c.globalAlpha=f*filter*(1-.73*y/H);
      stroke(c,bright,1.7,x,y,x+2+j%11,y);
      if(j%7===0&&f>.5)stroke(c,bright,1,x+3,y-3,x+3,y+3);
    }
    c.globalAlpha=1;
    for(const w of waves){
      for(let i=0;i<4;i++){
        const r=w.age*(57+wind*7)-i*10;
        if(r<0)continue;
        c.globalAlpha=.69*(1-w.age/2.2);
        c.lineWidth=1.8-i*.28;c.strokeStyle='#d0faf3';
        c.beginPath();c.ellipse(w.x,w.y,r,r*.72,0,0,tau);c.stroke();
      }
    }
    c.globalAlpha=1;
  }
  function race(draw){
    const tt=Math.max(0,story.time-1.48),goal=.82;
    const red=fleet[0];
    function advance(time){
      let y=red.lead+time*red.rate;
      for(const a of nudges)if(time>a.when)y+=a.gain*(1-exp(-1.7*(time-a.when)));
      return y;
    }
    const progress=advance(tt);
    let stop=tt,offset=0;rank=1;
    for(const a of nudges){
      const age=tt-a.when;
      if(age>0)offset+=a.dir*.135*(1-exp(-6*age))*exp(-.62*age);
    }
    finished=progress>=goal;
    if(finished){
      let lo=0;
      for(let j=0;j<15;j++){
        const m=.5*(lo+stop);
        if(advance(m)>goal)stop=m;else lo=m;
      }
    }
    if(draw){
      const y=H*goal,a=xAt(y,0)+5,b=xAt(y,1)-5;
      stroke(c,'#193039ae',2,a,y,b,y);
      for(let j=0;j<29;j++)spot(c,j%2?'#fa603d':'#fceec0',a+(b-a)*j/28,y,2.95);
      for(const x of [a,b]){
        stroke(c,'#653926',4,x,y+4,x,y-25);
        polygon(c,'#e7462a',x,y-25,x+15,y-21,x,y-15);
      }
    }
    const size=clamp(W*.012,9,14);
    for(let i=fleet.length-1;i>=0;i--){
      const b=fleet[i];
      if(i&&b.lead+stop*b.rate>Math.min(goal,progress))rank++;
      if(!draw)continue;
      const y=(i?b.lead+b.rate*tt:Math.min(.921,progress))*H;
      if(y<0||y>H)continue;
      const l=xAt(y,0),r=xAt(y,1),lane=clamp(.09+b.lane*.82+.015*sin(tt*.8+b.phase)+(i?0:offset),.08,.92);
      const x=l+(r-l)*lane;
      const w=i?size*(.8+.18*cos(i)):size*2.6;
      if(i===0){
        stroke(c,'#fff6c4ac',2,x-6,y-8,x-10,y-25);
        stroke(c,'#fff6c4ac',2,x+6,y-8,x+10,y-25);
      }
      c.drawImage(i?sheet:scarlet,x-w*.5,y-w*.42,w,.77*w);
    }
  }
  // The fallback uses the same recordings. Pair the stroke with the
  // rendered blade angle, including a side change across a slow frame.
  let ac,master,voice,vortexAudio,enabled=false,previousSide=0,suspend;
  const audio={setEnabled(value){
    if(value&&!ac){
      const Audio=window.AudioContext||window.webkitAudioContext;
      if(!Audio)return false;
      ac=new Audio();master=ac.createGain();master.gain.value=0;
      master.connect(ac.destination);
      voice=createLakeAudio(ac,master);
      vortexAudio=createVortexAudio(ac,master);
    }
    if(!ac)return false;
    enabled=!!value;clearTimeout(suspend);previousSide=0;
    if(enabled)ac.resume().catch(()=>{});
    else {
      vortexAudio.stop();
      suspend=setTimeout(()=>{if(!enabled)ac.suspend().catch(()=>{})},370);
    }
    master.gain.setTargetAtTime(enabled?.76:0,ac.currentTime,.055);
    return enabled;
  },get ready(){return voice?.ready}};
  function shoreline(){
    const v=clamp(abs(speed)/73,0,1.1);
    voice.ambienceLevel((.108+v*.053)*(1-.77*depth()));
    if(scene==='drain'&&!story.paused)vortexAudio.update(story.time,vortexStrength(story.time),0,16);
    else vortexAudio.stop();
    const angle=sin(t*5.1);
    const side=scene==='kayak'&&abs(angle)>.47?Math.sign(angle):0;
    if(side===previousSide)return;
    if(previousSide)voice.release(previousSide*.39,scene!=='kayak');
    if(side)voice.catchBlade(side*.39,.95,4*v,.43);
    previousSide=side;
  }
  function frame(dt){
    const step=clamp(dt||0,0,.12);
    t+=step;
    if(enabled)shoreline();
    if(story&&!story.paused){
      story.time=Math.min(story.duration,story.time+step);
      if(story.time===story.duration)story.paused=true;
    }
    for(let i=waves.length-1;i>=0;i--){
      waves[i].age+=step;
      if(waves[i].age>2.19)waves.splice(i,1);
    }
    const d=depth(),path=d?waterShape(d):shore;
    // Paint all the glints and foam together, without paying for the
    // long bank clipping path at every single stroke.
    c.save();
    c.drawImage(water,0,0,W,H);
    if(d){
      c.strokeStyle='#699c7f6b';c.lineWidth=39;c.stroke(path);
      c.strokeStyle='#86ba9666';c.lineWidth=19;c.stroke(path);
      c.strokeStyle='#bfe0b19e';c.lineWidth=6;c.stroke(path);
    }
    shimmer(story?story.time:t);
    if(scene==='drain'){
      const strength=vortexStrength(story.time);
      if(strength>0||story.time<1||story.time>21.4){
        // Anchor the eye in the old channel. Let the moving shoreline
        // mask the outer arms and contract the mouth with the wet span.
        const y=.48*H,x=(xAt(y,0,1)+xAt(y,1,1))*.5;
        const span=xAt(y,1,d)-xAt(y,0,d);
        const radius=Math.min(.47*H,span*(.54+.42*d));
        drawLiteVortex(c,x,y,radius,story.time,strength,dusk,scarlet);
      }
    }
    if(scene==='race')race(true);
    if(scene==='cruise'||scene==='kayak'){drive(step);trails()}
    c.restore();
    if(d){
      // One inverse mask covers the dry part of the lake with its bed.
      const dry=new Path2D(path);
      dry.rect(-1,-1,W+2,H+2);
      c.save();c.clip(dry,'evenodd');c.drawImage(bed,0,0,W,H);c.restore();
      c.lineWidth=14;c.strokeStyle='#33221e39';c.stroke(path);
      c.lineWidth=1.4;c.strokeStyle='#dcedd0ba';c.stroke(path);
    }
    c.drawImage(land,0,0,W,H);
    if(['cove','cruise','kayak'].includes(scene)){
      craft(c,boat.x,boat.y+1.6*sin(t*1.54),boat.yaw+.018*cos(1.69*t),scene==='kayak',t,abs(speed)/73);
    }
  }
  resize();
  return {audio,frame,resize,set,recenter:start,cast,steer,ripple,get scene(){return scene},get story(){return story}};
}
