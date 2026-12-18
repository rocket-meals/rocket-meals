import {rand,smooth} from './world.js';
import {vortexClock,potential,parcelRadius,DRAW,SPIN} from './vortex-flow.js';

const {cos,sin,sqrt,log,PI}=Math;

export function drawLiteVortex(c,x,y,radius,time,power,dusk,scarlet){
  const clock=time>21.4?0:vortexClock(time);
  const dx=.02*sin(clock*2.63),dy=.012*cos(clock*1.73);
  if(power>0)drawFlow(c,x,y,radius*(.5+.5*power),clock,power,dusk,dx,dy);

  // Project the same red boat and release point as the 3D sequence.
  // Its path accelerates into the descending lip, independent of the
  // display frame rate. The refilled lake loops back to its launch.
  const start=8.62,q=potential(start)-DRAW*clock;
  if(q<=potential(.67))return;
  const r=parcelRadius(q),d=.8*r/start;
  const a=2.7-PI+SPIN/DRAW*log(start/r);
  const depth=power/(1+27*d*d);
  const px=x+radius*(d*cos(a)+dx*depth);
  const py=y+.69*radius*(d*sin(a)+(.238+dy)*depth);
  const yaw=a+Math.atan2(SPIN,-DRAW);
  const size=smooth(.67,1.46,r)*(time>21.4?smooth(21.4,23,time):1);
  const w=Math.min(46,.157*radius)*size;
  c.save();
  c.translate(px,py);
  c.scale(w,w);
  c.save();
  c.rotate(Math.atan2(.69*sin(yaw),cos(yaw)));
  c.globalAlpha=power*size*.72;
  c.lineWidth=.033;c.strokeStyle='#ecfff0';
  for(const side of [-1,1]){
    c.beginPath();c.moveTo(-.17,.13*side);
    c.quadraticCurveTo(-.53,.15*side,-.77,.2*side+.07);c.stroke();
  }
  c.restore();
  // Foreshorten the hull as it turns end-on. The fold stays upright.
  c.rotate(.5*sin(2*yaw));
  c.scale(.68+.32*cos(yaw)**2,1);
  c.globalAlpha=size;
  c.drawImage(scarlet,-.5,-.42,1,.77);
  c.restore();
}

// Closed-form flow keeps a seek, a replay and the same frame of a running
// drain identical. Equal areas pass through each annulus per second. Outside
// the air core the tangential speed, like the radial one, falls with radius.
function drawFlow(c,x,y,radius,clock,power,dusk,dx,dy){
  const rng=rand(3792),sink=.238*power;
  c.save();
  c.translate(x,y);c.scale(radius,.69*radius);
  c.lineCap='round';
  c.globalAlpha=power;
  const pool=c.createRadialGradient(dx,dy+sink,.01,0,0,1);
  pool.addColorStop(0,'#00121e');
  pool.addColorStop(.117,'#012734');
  pool.addColorStop(.19,'#094d65');
  pool.addColorStop(.37,dusk?'#3b6971':'#0f8591');
  pool.addColorStop(.52,dusk?'#447277b8':'#38a59db8');
  pool.addColorStop(1,'#237b8700');
  c.fillStyle=pool;c.fillRect(-1,-1,2,2);

  // The far wall reflects the sky. The projection slopes down toward
  // the outlet, spreading foam on the far side and compressing the lip.
  const gleam=c.createRadialGradient(.07,-.26,0,.03,-.21,.67);
  gleam.addColorStop(0,dusk?'#ffc0808a':'#a7f2cf78');
  gleam.addColorStop(1,'#b9ffe100');
  c.fillStyle=gleam;c.fillRect(-1,-1,2,2);

  let u,v;
  function position(r,phase,spread=0){
    const a=phase-1.87*log(r*r+.062);
    r*=1+spread+.025*sin(3*a+clock*1.3+r*5)+.018*sin(7*a-clock*1.6);
    const w=1/(1+27*r*r);
    u=cos(a)*r+dx*w;
    v=sin(a)*r+(sink+dy)*w;
  }
  const arms=[.36,1.58,3.61,4.98];
  const glint=dusk?'#ffd391':'#f2fff2';
  for(let i=0;i<790;i++){
    const lane=i%4,wake=i<165;
    const travel=rng()-(.112+.012*lane)*clock;
    const limit=i%5?1.34:.335;
    const r=sqrt(.005+limit*(travel-Math.floor(travel)));
    const phase=arms[lane]+.26*clock+.18*sin(clock*.67+lane)
      +(.31+r*.19)*(rng()-.5)+(i%3?0:2.4*rng());
    const fade=smooth(.068,.16,r)*(1-smooth(.7,1.15,r));
    position(r,phase);
    const a=u,b=v;
    if(i<14){
      // A few twigs and amber leaves trace the actual current.
      const length=.015+.022*rng();
      position(r+length*.32,phase);
      c.globalAlpha=power*fade;
      c.lineWidth=.012;c.strokeStyle='#031f2b93';
      c.beginPath();c.moveTo(a,b+.009);c.lineTo(u,v+.009);c.stroke();
      c.lineWidth=.008;c.strokeStyle=i%3?'#dfa94c':'#976136';
      c.beginPath();c.moveTo(a,b);c.lineTo(u,v);c.stroke();
      continue;
    }
    if(wake){
      // Unequal-width tongues of reflected light stretch around the lip.
      const length=.065+.17*rng(),spread=.021+.09*rng();
      c.globalAlpha=power*fade*(.11+.17*rng());
      c.fillStyle=i%3?'#96e6d5':'#002736';
      c.beginPath();c.moveTo(a,b);
      for(let j=1;j<20;j++){
        const f=1-Math.abs(1-j*.1);
        position(r+f*length,phase,spread*sin(PI*.1*j));
        c.lineTo(u,v);
      }
      c.closePath();c.fill();
      continue;
    }
    const length=.004+.029*rng();
    c.globalAlpha=power*fade*(.2+.64*rng());
    c.lineWidth=.002+.006*rng();
    c.strokeStyle=i%3?glint:'#87dadb';
    c.beginPath();c.moveTo(a,b);
    position(r+length*.5,phase);c.lineTo(u,v);
    position(r+length,phase);c.lineTo(u,v);
    c.stroke();
    c.fillStyle=glint;
    for(let j=0;j<5;j++){
      const size=.002+.006*rng();
      c.fillRect(u+(rng()-.5)*.073,v+(rng()-.5)*.076,size,1.4*size);
    }
  }
  c.restore();
}
