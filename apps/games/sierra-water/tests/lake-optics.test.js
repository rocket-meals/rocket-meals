import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Vector3,Vector4,ShaderChunk} from 'three';
import {airWaterSun} from '../src/sun.js';
import {absorption,beamLoss,diffuseLoss,refractedSun,returnFit} from '../src/lake-optics.js';

const near=(a,b,t=1.e-12)=>assert.ok(Math.abs(a-b)<t,`${a} differs from ${b}`);

test('The immersed light bends toward vertical without changing horizontal incidence',()=>{
  const ray=new Vector4(),flux=new Vector4(),sun=new Vector3();
  for(let i=0;i<=180;i++){
    const v=i/180,r=Math.sqrt(1-v*v);
    sun.set(Math.cos(i)*r,v,Math.sin(i)*r);
    assert.equal(refractedSun(ray,sun),ray);
    airWaterSun(flux,v);
    near(Math.hypot(ray.x,ray.y,ray.z),1);
    near(ray.x*1.333,sun.x);
    near(ray.z*1.333,sun.z);
    near(ray.y*flux.x,1);
    near(ray.y*ray.w,v);
    assert.ok(ray.y>=v&&ray.w>=0&&ray.w<=1);
  }
  // The material patches only Three's directional light. Fail clearly if
  // a dependency upgrade makes that substitution stop matching.
  const key='getDirectionalLightInfo( directionalLight, directLight );';
  assert.equal(ShaderChunk.lights_fragment_begin.split(key).length,2);
});

test('The daylight fit resolves the faster loss of red in clear Tahoe water',()=>{
  // Two metres of travel, absorption alone. Independent spectral values
  // are rounded to the nearest percent in SUBMERGED-SAND.md.
  for(const [k,v] of absorption.entries())near(Math.exp(-2*v),[.56,.89,.92][k],.012);
  for(const v of absorption){
    const signal=(up,down)=>Math.exp(-(v+beamLoss)*up-(v+diffuseLoss)*down);
    near(signal(0,0),1);
    assert.ok(signal(0,2)>signal(1,1)&&signal(1,1)>signal(2,0));
    near(signal(1,1),signal(1,0)*signal(0,1));
  }
  // The estimated vertical loss of blue across both passes is near
  // Swift et al.'s empirical contrast scale for the pooled Secchi depth.
  near(2*absorption[2]+beamLoss+diffuseLoss,8.7/24.3,.025);
});

test('The submerged diffuse return agrees with hemispherical Fresnel integration',()=>{
  // A diffuse panel emits Lambertian radiance. Its fractional upward flux
  // in a ring is 2μ dμ. Include total reflection outside Snell's window.
  const n=1.333,N=16384,weights=new Float64Array(N);
  for(let i=0;i<N;i++){
    const u=(i+.5)/N,t=Math.sqrt(Math.max(0,1-n*n*(1-u*u)));
    const rs=(n*u-t)/(n*u+t),rp=(u-n*t)/(u+n*t);
    weights[i]=u*(rs*rs+rp*rp)/N;
  }
  const [r,a,b,c]=returnFit;
  let last=1;
  for(let j=0;j<=200;j++){
    const tau=3*(j/200)**2;
    const returned=r/(1+tau*(a+tau*(b+c*tau)));
    let exact=0;
    for(let i=0;i<N;i++)exact+=weights[i]*Math.exp(-2*tau*N/(i+.5));
    near(returned,exact,.0024);
    assert.ok(returned>0&&returned<last);
    last=returned;
    // A pale surface must still lose energy on every round trip.
    assert.ok(1/(1-.81*returned)<1.63);
  }
});
