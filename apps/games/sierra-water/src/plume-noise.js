// Periodic three-dimensional value noise. Keep the fourth lane for rim lighting.
// The 4.8 m tile resolves structure from 80 cm down to 10 cm. Prepare
// the octaves once so each moving lookup needs only a trilinear fetch.
import * as T from 'three';
export function createPlumeNoise(){return build(false);}
export function createPocketNoise(){return build(true);}

function build(pockets){
  const n=48;
  // Double the resolution one axis at a time. The odd nodes are
  // midpoints between periodic neighbors in the previous lattice.
  function doubleAxis(field,cells,stride){
    const out=new Float32Array(field.length*2);
    for(let k=0;k<field.length;k+=stride){
      const next=k+stride-(((k/stride+1)%cells===0)?cells*stride:0);
      for(let i=0;i<stride;i++){
        out[2*k+i]=field[k+i];
        out[2*k+stride+i]=.5*(field[k+i]+field[next+i]);
      }
    }
    return out;
  }
  let data=new Float32Array(6*6*6*4),seed=4099273;
  function addOctave(field,scale){
    for(let i=0;i<field.length;i++){
      seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
      field[i]+=scale*((seed>>>0)/4294967296-.5);
    }
  }
  for(let cells=6;cells<=n;cells*=2){
    addOctave(data,.75*Math.pow(6/cells,.56));
    if(cells===n)break;
    data=doubleAxis(data,cells,4);
    data=doubleAxis(data,cells,8*cells);
    data=doubleAxis(data,cells,16*cells*cells);
  }
  function toBytes(field){
    const out=new Uint8Array(field.length);
    for(let i=0;i<out.length;i++)out[i]=Math.max(0,Math.min(255,128+field[i]*222));
    return out;
  }
  // Bake the sky-facing rim and darker underside of small air pockets
  // into the fourth channel. Lighting from above gives a signed pair.
  // Rotate world up into the same lattice frame as filaments().
  function shadeRims(field,bytes){
    let i=3;
    for(let z=0;z<n;z++){
      const below=(z===0?n-1:-1)*n*n*4;
      const above=(z===n-1?1-n:1)*n*n*4;
      for(let y=0;y<n;y++){
        const back=(y===0?n-1:-1)*n*4;
        const front=(y===n-1?1-n:1)*n*4;
        for(let x=0;x<n;x++,i+=4){
          const left=x===0?(n-1)*4:-4;
          const right=x===n-1?(1-n)*4:4;
          const up=-.60*(field[i+left]-field[i+right])+.64*(field[i+back]-field[i+front])
                    +.48*(field[i+below]-field[i+above]);
          bytes[i]=Math.max(0,Math.min(255,128+up*420));
        }
      }
    }
  }
  const bytes=toBytes(data);
  if(pockets)shadePockets(bytes,n);
  else shadeRims(data,bytes);
  const texture=new T.Data3DTexture(bytes,n,n,n);
  texture.name=pockets?'Plunge pockets and highlights':'Submerged turbulent eddies';
  texture.wrapS=texture.wrapT=texture.wrapR=T.RepeatWrapping;
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

// Reuse the 48³ lookup for dense air without changing the texture
// used by shallow rollers. Red and green are unchanged. Blue stores
// the thickness of an oblate pocket section. Alpha records its signed
// height in the tilted pocket, with world up in the filaments basis.
function shadePockets(data,n){
  let state=172339;
  function random(){
    state^=state<<13;state^=state>>>17;state^=state<<5;
    return (state>>>0)/4294967296;
  }
  for(let i=2;i<data.length;i+=4){data[i]=0;data[i+1]=128;}
  for(let j=0;j<4100;j++){
    const x=random()*n,y=random()*n,z=random()*n;
    const radius=1.25+2.03*random()**1.49,stretch=1.17+1.06*random();
    const inv=1/radius,k=stretch*stretch-1;
    const tilt=.68*(random()-.5),sway=.42*(random()-.5);
    for(let a=Math.ceil(z-radius);a<=z+radius;a++){
      const dz=(a-z)*inv,row=((a+n)%n)*n*n;
      for(let b=Math.ceil(y-radius);b<=y+radius;b++){
        const dy=(b-y)*inv,start=row+((b+n)%n)*n;
        for(let c=Math.ceil(x-radius);c<=x+radius;c++){
          const dx=(c-x)*inv;
          const up=(-.60+.8*tilt)*dx+(.64+.48*tilt-.60*sway)*dy+(.48+.36*tilt+.80*sway)*dz;
          const h=1.-(dx*dx+dy*dy+dz*dz+k*up*up);
          if(h<=0)continue;
          const i=4*(start+(c+n)%n)+2;
          const width=Math.round(255*Math.sqrt(h));
          if(width<=data[i])continue;
          // In overlaps keep the deeper section. Let the rim soften
          // continuously where the slice narrows to zero.
          data[i]=width;
          data[i+1]=Math.min(255,Math.max(0,Math.round(128+127*up*stretch*Math.min(1,h*4.))));
        }
      }
    }
  }
}
