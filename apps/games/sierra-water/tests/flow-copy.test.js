import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flowMap} from '../src/flow-map.js';
import {createHydro} from '../src/hydro.js';
import {center} from '../src/world.js';

for(const full of [true,false]){
  test('Pressure bands match whole '+(full?'32':'16')+'-bit arrays across skipped uploads and context loss',()=>{
    const sim=createHydro(),{nx,nz}=sim.grid;
    const width=4*nx,count=width*nz;
    let copies=0,bound=null,active=false;
    const handle={},gl={
      TEXTURE_2D_ARRAY:1,TEXTURE0:2,RGBA:3,FLOAT:4,HALF_FLOAT:5,
      UNPACK_FLIP_Y_WEBGL:6,UNPACK_PREMULTIPLY_ALPHA_WEBGL:7,UNPACK_ALIGNMENT:8,
      pixelStorei(k,v){assert.equal(v,k===8?1:false);},
      texSubImage3D(target,mip,x,y,z,w,h,d,format,type,data,offset){
        assert.equal(channel.version,drawn);
        assert.equal(channel.layerUpdates.size,0);
        assert.equal(bound,handle);
        assert.equal(data,channel.image.data);
        assert.deepEqual([target,mip,x,w,d,format,type],[1,0,0,nx,1,3,full?4:5]);
        assert(y>=0&&h>0&&h<nz&&y+h<=nz);
        assert.equal(z,copies%2?3:1);
        const lo=z*count+y*width,hi=lo+h*width;
        assert.equal(offset,lo);
        copies++;
        gpu.set(data.subarray(lo,hi),lo);
      }
    };
    const canvas=new EventTarget();
    const renderer={domElement:canvas,extensions:{has:()=>full},getContext:()=>gl,
      properties:{get:()=>({__webglTexture:handle,__version:drawn})},
      state:{
        activeTexture(slot){assert.equal(slot,2);active=true;},
        bindTexture(target,name,slot){
          assert(active&&!bound);
          assert.deepEqual([target,slot],[1,2]);bound=name;
        },
        unbindTexture(){assert(bound);bound=null;active=false;}
      }
    };
    const map=flowMap(sim,renderer),{channel}=map;
    const gpu=channel.image.data.slice().fill(0);
    let drawn=-1;
    function draw(kind){
      const before=copies;
      map.upload();
      if(drawn!==channel.version){
        assert.equal(copies,before);
        if(channel.layerUpdates.size){
          assert.equal(kind,'layers');
          assert.deepEqual([...channel.layerUpdates],[1,3]);
          for(const z of channel.layerUpdates)gpu.set(channel.image.data.subarray(z*count,(z+1)*count),z*count);
        }else{
          assert.equal(kind,'full');
          gpu.set(channel.image.data);
        }
        channel.clearLayerUpdates();
        channel.onUpdate();
        drawn=channel.version;
      }else{
        assert.equal(copies,before+(kind==='copy'?2:0));
      }
      assert(!active&&!bound);
      const actual=flowMap(sim,{extensions:renderer.extensions}).channel.image.data;
      assert.deepEqual(gpu,actual);
    }
    function splash(z){assert(sim.disturb(center(z),z,.12,1.2));}
    splash(48);
    draw('full'); // initial update cannot use a subvolume
    draw('idle');
    splash(49);
    draw('copy');
    sim.update(.03125);
    draw('copy');
    const restore=sim.checkpoint();
    sim.update(.1);
    map.upload(); // renderer skips a hydraulic commit
    splash(48);
    draw('full');
    splash(48);
    draw('copy');
    // A band spanning every row falls back to whole layers.
    splash(-198);splash(258);
    draw('layers');
    restore();
    draw('full');
    // A pending fallback upload must reach the GPU before using a copy.
    const properties=renderer.properties;
    delete renderer.properties;
    splash(51);map.upload();
    renderer.properties=properties;
    splash(54);draw('layers');
    splash(57);draw('copy');
    map.invalidate();gpu.fill(0);drawn=-1;
    splash(58);draw('full');
    splash(60);draw('copy');
    let releases=0;
    channel.addEventListener('dispose',()=>releases++);
    channel.dispose();
    canvas.dispatchEvent(new Event('webglcontextlost'));
    assert.equal(releases,1); // retired channels no longer listen
    drawn=-1;gpu.fill(0);draw('full');
    canvas.dispatchEvent(new Event('webglcontextlost'));
    assert.equal(releases,2);
    drawn=-1;gpu.fill(0);draw('full');
    sim.reset();
    draw('full');
  });
}
