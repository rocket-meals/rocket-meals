import {Box3,Frustum,Matrix4,Vector3} from 'three';
import {LIP,TOE,smooth} from './world.js';
import {reachStripRows} from './reach-grid.js';

// Vertex rows run across x. Indices cover complete strips downstream,
// keeping one interval per reach even when the river bends out of view.
function strips(geometry,columns,packetOrbit){
  const stride=columns+1,rows=geometry.index.count/(6*columns);
  const position=geometry.attributes.position,point=new Vector3(),blocks=[];
  for(let start=0;start<rows;start+=reachStripRows){
    const end=Math.min(rows,start+reachStripRows),box=new Box3();
    // Include both end rows and the curved waterfall vertices between banks.
    for(let i=start*stride;i<(end+1)*stride;i++)
      box.expandByPoint(point.fromBufferAttribute(position,i));
    // Extra orbital travel only applies to the fine river surface.
    const swing=box.min.z<160?packetOrbit:0;
    box.expandByScalar(.01); // projection and texture-coordinate roundoff
    box.min.x-=swing;box.min.z-=swing;
    box.max.x+=swing;box.max.z+=swing;
    const orbitScale=smooth(148,173,box.max.z);
    const curtain=(box.max.z>=LIP-1&&box.min.z<=TOE+1) ? .25 : 0;
    blocks.push({box,orbitScale,curtain,start:start*6*columns,end:end*6*columns});
  }
  return {geometry,blocks};
}

// Two cross sections of the actual terrain, including 70 cm of bed
// displacement in either direction. Across the pool the bed is below
// 1.65 m between x=-21 and 13. At the sill it is above 10.25 m across
// the whole valley. A ray above the first and below the second must
// hit the opaque terrain. Test the full displaced box, never its centre.
function behindSill({min,max},eye){
  if(max.z>LIP-8 || min.x< -120 || max.x>120)return false;
  const near=eye.z-max.z,far=eye.z-min.z;
  if(eye.y+(max.y-eye.y)*(eye.z-LIP+1)/near>=10.25)return false;
  const a=(eye.z-TOE-.8)/near,b=(eye.z-TOE-.8)/far;
  return eye.y+(min.y-eye.y)*(min.y<eye.y?a:b)>1.65
    && eye.x+(min.x-eye.x)*(min.x<eye.x?a:b)>-21
    && eye.x+(max.x-eye.x)*(max.x>eye.x?a:b)<13;
}

export function createReachCuller(camera,canvas,packetOrbit=0,lowerLimit=0){
  const reaches=[],volume=new Frustum(),test=new Box3();
  const current=new Matrix4(),prior=new Matrix4(),eye=new Vector3();
  let lastMotion,lastSurge,lastWind;
  function add(mesh,columns,coarse=mesh.geometry,coarseColumns=columns){
    const normal=strips(mesh.geometry,columns,packetOrbit);
    const moving=coarse===mesh.geometry?normal:strips(coarse,coarseColumns,packetOrbit);
    reaches.push({mesh,normal,moving});
  }
  function update(motion,surging,wind){
    // The stage calls this after updating the camera, before applying
    // temporal jitter. Expand each edge by half a drawing-buffer pixel.
    camera.updateWorldMatrix(true,false);
    current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const m=current.elements,w=canvas?.width||1,h=canvas?.height||1;
    for(let i=0;i<16;i+=4){
      m[i]*=w/(w+1);
      m[i+1]*=h/(h+1);
    }
    if(motion===lastMotion&&surging===lastSurge&&wind===lastWind&&prior.equals(current))return;
    lastMotion=motion;lastSurge=surging;lastWind=wind;
    prior.copy(current);
    volume.setFromProjectionMatrix(current);

    // Keep the pool section clear of the near plane, even at the
    // corners of a wide lens. Decline off-axis and underwater views.
    eye.setFromMatrixPosition(camera.matrixWorld);
    const e=camera.projectionMatrix.elements;
    const sill=camera.isPerspectiveCamera && camera.near<=.3 &&
      e[0]>.25 && e[5]>.25 && !e[8] && !e[9] &&
      eye.z>TOE+4 && eye.z<150 && Math.abs(eye.x)<120 && eye.y<10.25;

    // Metres. Include pulses, rollers, the falling lip, wake and history.
    // Summing absolute long-band coefficients bounds wind height by
    // 1.36 m per wind unit and the shoal-corrected orbit by 2.57 m.
    // The crossing group adds at most sqrt(2) * 0.072 m per wind unit.
    const lift=2.5+1.5*wind,orbit=2.8*wind;
    // The 75 m³/s event stays below 0.625 m, so the shader's outer-bank
    // expansion (2.95 + 5.65 * rise) stays below 6.49 m.
    const flare=surging?7:0;
    for(const reach of reaches){
      const {mesh}=reach,{geometry,blocks}=motion?reach.moving:reach.normal;
      let first=geometry.index.count,last=0;
      for(const {box,start,end,orbitScale,curtain} of blocks){
        const lateral=orbitScale*orbit;
        test.min.set(box.min.x-flare-lateral,box.min.y-lift-(box.max.z>164?lowerLimit:0),box.min.z-lateral-curtain);
        test.max.set(box.max.x+flare+lateral,box.max.y+lift+(surging?1:0),box.max.z+lateral+curtain);
        if(!volume.intersectsBox(test)||(sill&&behindSill(test,eye)))continue;
        if(!last)first=start;
        last=end;
      }
      mesh.geometry=geometry;
      // The undeformed Three.js sphere could reject visible flood margins.
      mesh.frustumCulled=false;
      mesh.visible=last>0;
      geometry.setDrawRange(last?first:0,last?last-first:0);
    }
  }
  return {add,update};
}
