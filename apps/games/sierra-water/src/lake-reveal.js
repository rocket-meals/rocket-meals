import * as T from 'three';
import {terrainSampler} from './landscape.js';
import {createSunkenTown} from './sunken-town.js';
import {createDrownedForest} from './drowned-forest.js';
import {FULL,riverAxis} from './reservoir.js';
import {rand,smooth} from './world.js';
import {sinkHeight} from './vortex-flow.js';
import {createSpindrift} from './vortex-drift.js';

// Change the illumination at the submerged point. The water shader then
// integrates the second optical path from the hit to the surface.
function waterlog(group,drop){
  const materials=new Set();
  group.traverse(node=>{
    if(node.isMesh)for(const m of [].concat(node.material))materials.add(m);
  });
  for(const mat of materials){
    const original=mat.onBeforeCompile;
    const key=mat.customProgramCacheKey();
    mat.customProgramCacheKey=()=>key+'-reservoir';
    mat.onBeforeCompile=function(shader,renderer){
      original.call(this,shader,renderer);
      shader.uniforms.poolDrop=drop;
      shader.vertexShader='varying vec3 poolPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        vec4 peakPoint=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          peakPoint=instanceMatrix*peakPoint;
        #endif
        poolPoint=(modelMatrix*peakPoint).xyz;`);
      shader.fragmentShader='uniform float poolDrop; varying vec3 poolPoint;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        float head=${FULL.toFixed(3)}-poolDrop-poolPoint.y;
        float light=dot(poolPoint.xz,vec2(.28,.12));
        float pores=sin(11.*light)*sin(4.33*poolPoint.y+8.3*light);
        float stain=smoothstep(-1.8,.05,head+.09*pores);
        outgoingLight*=mix(vec3(1.),vec3(.48,.63,.64),stain);
        outgoingLight*=exp(-max(head,0.)*vec3(.35,.128,.116));
        outgoingLight+=vec3(.01,.042,.041)*(1.-exp(-max(0.,head)*.44));
        #include <opaque_fragment>`);
    };
  }
}

// A shoal moves into the low-water channel as its feeding ground dries.
function shoal(bed){
  const count=29;
  const geo=new T.SphereGeometry(1,10,7);
  const mesh=new T.InstancedMesh(geo,new T.MeshStandardMaterial({roughness:.33,metalness:.26}),count);
  const rng=rand(71),tracks=[],pose=new T.Object3D(),color=new T.Color();
  for(let i=0;i<count;i++){
    tracks.push({phase:rng()*6.28,z:215+rng()*29,s:.32+rng()*.49,rng:rng()});
    mesh.setColorAt(i,color.setRGB(.046,.081,.056).multiplyScalar(1.1+rng()*1.9));
  }
  mesh.frustumCulled=false;
  mesh.name='Trout sheltering in the old channel';
  function update(t,y,swirl){
    for(let i=0;i<count;i++){
      const {phase,z,s,rng:r}=tracks[i],a=phase+t*.64,b=1.54*phase+t*.59;
      // During drawdown take shelter downstream of the churning water.
      const zz=z+1.65*Math.cos(a)+.51*Math.sin(b)+Math.max(0,231-z)*smooth(0,3.5,t)*(1-smooth(17,23,t));
      const radius=1.21+smooth(-20,-9,y)*(6.3+r*10);
      const x=riverAxis(zz)+Math.sin(b)*radius;
      const floor=bed(x,zz);
      const localY=y+sinkHeight(x,zz,swirl);
      const depth=localY-floor;
      pose.position.set(x,Math.max(localY-.48-.68*r,floor+.19),zz);
      pose.rotation.y=Math.atan2(Math.cos(b)*radius*.58,-1.05*Math.sin(a)+.33*Math.cos(b))+.12*Math.sin(a*19.);
      pose.scale.set(.098*s,.13*s,depth>.51?.51*s:.00001);
      if(depth<=.51)pose.scale.setScalar(0);
      pose.updateMatrix();
      mesh.setMatrixAt(i,pose.matrix);
    }
    mesh.instanceMatrix.needsUpdate=true;
  }
  return {mesh,update};
}

export function lakeReveal(ctx){
  const bed=terrainSampler(ctx.landscape.bedGeo),basin=ctx.sim.reservoir;
  const town=createSunkenTown(bed),forest=createDrownedForest(bed),fish=shoal(bed);
  waterlog(town.group,basin.drop);
  waterlog(forest.group,basin.drop);
  ctx.landscape.group.add(town.group,forest.group,fish.mesh);
  // Rooted plants and the lake shoal in the normal scene use the original
  // shallow moraine geometry. Here their former habitat is a deep valley.
  ctx.aquatic.group.visible=false;
  const current=createSpindrift(ctx,basin,bed);
  return {town,forest,basin,objects:[town.group,forest.group,fish.mesh,current.group],
    step(t){basin.set(t)},
    sync(t){fish.update(t,basin.level,basin.swirl);current.update(t)}};

}
