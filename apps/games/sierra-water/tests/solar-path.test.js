import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vector4} from 'three';
import {airWaterSun} from '../src/sun.js';

test('Direct solar flux obeys Snell and unpolarized Fresnel at the air–lake boundary',()=>{
  const sun=new Vector4(),n=1.333;
  let previous=1;
  for(let i=0;i<=500;i++){
    const cos=i/500;
    airWaterSun(sun,cos);
    const a=Math.acos(cos),b=Math.acos(1/sun.x);
    assert.ok(Math.abs(Math.sin(a)-n*Math.sin(b))<1e-12);
    // An independent expression in terms of the two ray angles.
    const intensity=i===500?((1-n)/(1+n))**2:
      .5*((Math.sin(a-b)/Math.sin(a+b))**2+(Math.tan(a-b)/Math.tan(a+b))**2);
    assert.ok(Math.abs(intensity-sun.y)<1e-10);
    assert.ok(sun.y<=previous&&sun.y>=0);
    previous=sun.y;
  }
  assert.ok(Math.abs(airWaterSun(sun,.249).y-.22462)<.00001);
  assert.ok(Math.abs(airWaterSun(sun,.812).y-.02275)<.00001);
});

test('A uniform diffuse sky gives the lake transmission and mean path used by scatter',()=>{
  const sun=new Vector4();
  let trans=0,length=0;
  for(let i=0;i<1024;i++){
    const cos=(i+.5)/1024;
    airWaterSun(sun,cos);
    const flux=2*cos*(1-sun.y)/1024;
    trans+=flux;
    length+=flux*sun.x;
  }
  assert.ok(Math.abs(trans-.934)<.0005);
  assert.ok(Math.abs(length/trans-1.193)<.0005);
});

test('The morning veil retires in clear air, rain and high sun',()=>{
  const sun=new Vector4();
  assert.equal(airWaterSun(sun,.249).z,1);
  assert.equal(airWaterSun(sun,.249,0,0,0).z,0);
  assert.equal(airWaterSun(sun,.249,0,1).z,0);
  assert.equal(airWaterSun(sun,.812).z,0);
});
