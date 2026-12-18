import {Color,Frustum,Matrix4,Sphere,Vector3,Vector4} from 'three'
import {smooth} from './world.js'
import {fallImpacts} from './landings.js'

// Convolution of the primary Airy fold with the solar disc, the common
// spray bead size distribution and colour matching functions. The narrow
// peak has an inverse square root tail *inside* the bow. See tools/spray-optics.py.
export const bowFragment = /* glsl */ `
  uniform int bowCount;
  uniform vec3 bowFlux;
  uniform vec4 bowLens;
  vec3 primaryBow(float mu,float scatter) {
    if (mu<=.73 || mu>=.814) return vec3(0.);
    vec3 c=vec3(mu);
    vec3 x=(c-vec3(.743632,.747502,.752923))*vec3(296.87,290.49,408.85);
    vec3 peak=vec3(.20031,.15844,.10855)*exp2(-x*x);
    vec3 edge=smoothstep(vec3(.747279,.747098,.751918),vec3(.755964,.753747,.756777),c);
    vec3 r=max(vec3(.002188,.013973,.003493),c-vec3(.743158,.744430,.754415));
    vec3 tail=vec3(.006440,.006858,.006838)*edge*inversesqrt(r);
    // Fade into the ordinary white spray away from the caustic.
    vec3 phase=(peak+tail)*(1.-smoothstep(.776,.814,mu));
    // Keep the direct beam. Colour part of the existing neutral spray at
    // its own white point, preserving linear luminance. Its weakest
    // channel contains .98*scatter above the ambient floor.
    vec3 tint=phase*sprayLight*bowFlux.r;
    float grey=dot(tint,vec3(.2126,.7152,.0722));
    float share=min(1.,.98*scatter/max(.0001,grey));
    return phase*bowFlux+share*(tint-grey);
  }
`

// The lower spray occupies about one cell of the shared daylight field.
// Sample its centre after the sky update. Use the filtered terrain shadow
// separately on every eligible packet.
function beam({sunField,sunSlope}) {
  const p=fallImpacts[0],f=sunField.value,s=sunSlope.value
  const x=p.x-1.4*s.x,z=p.z+1.6-1.4*s.y
  const a=6.5*x/(92+Math.abs(x))+5.5,b=z/26+8.5
  const u=a%1,v=b%1,i=Math.floor(a)+12*Math.floor(b)
  return (1-v)*((1-u)*f[i]+u*f[i+1])+v*((1-u)*f[i+12]+u*f[i+13])
}

export function createSprayBow(ctx,sun) {
  const bowCount={value:0},bowLens={value:new Vector4()},bowFlux={value:new Color()}
  const box=new Sphere(new Vector3(-2,3,-30),17)
  const frustum=new Frustum(),pv=new Matrix4()
  const bow={packets:0,uniforms:{bowCount,bowLens,bowFlux},prepare}
  function prepare(camera){
    bowCount.value=0
    const {params,sunDir,sunDepth}=ctx
    if(!params.solar?.direction || !bow.packets || !sun || !sunDepth?.cloud ||
      ctx.submerged || ctx.waterline || params.view!=='natural' || params.storm || sunDir.y<=.1) return
    const dist=camera.position.distanceTo(box.center)
    const axial=camera.position.dot(sunDir)-box.center.dot(sunDir)
    if(dist>=105 || Math.abs(axial-.772*dist)>.042*dist+1.82*box.radius ||
      !frustum.setFromProjectionMatrix(pv.multiplyMatrices(
      camera.projectionMatrix,camera.matrixWorldInverse)).intersectsSphere(box)) return
    const sky=beam(sunDepth.cloud.uniforms)
    const strength=smooth(.70,1,sky)*smooth(.1,.28,sunDir.y)*(1-smooth(72,105,dist))
    if(strength<=0) return
    const p=camera.projectionMatrix.elements
    bowLens.value.set(1/p[0],1/p[5],p[8],p[9])
    bowFlux.value.copy(sun.color).multiplyScalar(strength*sun.intensity)
    bowCount.value=bow.packets
  }
  return bow
}
