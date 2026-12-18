import * as T from 'three';
import {rand} from './world.js';

// A folded newspaper boat, one metre from stern to bow along +Z. Y=0 is
// the flotation line. The two open pockets and the raised central pleat
// are real faces, including the paper turned back on the gunwales.
function foldedPaper(){
  const xyz=[],shade=[],uv=[];
  const peak=[0,.348,.012], keel=[0,-.044,0];
  for(const side of [-1,1]){
    const foot=[side*.091,-.034,0], beam=[side*.228,.102,0];
    const edge=[side*.222,.099,0], valley=[side*.129,.009,.005];
    for(const end of [-1,1]){
      const stem=[0,-.022,end*.273], tip=[0,.183,end*.5];
      const rail=[side*.119,.131,end*.242], lip=[side*.114,.128,end*.242];
      const toe=[0,.027,end*.315], tuck=[side*.048,.048,end*.241];
      function face(a,b,c,la,lb,lc,v=.32){
        for(const p of [a,b,c]){
          xyz.push(...p);
          // Turn the printing as the paper folds over itself.
          uv.push(.5-side*p[2],v-p[1]);
        }
        shade.push(la,lb,lc);
      }
      face(keel,foot,stem,.24,.34,.39);
      face(foot,stem,beam,.49,.57,.94);
      face(beam,stem,rail,.81,.46,1);
      face(rail,stem,tip,.93,.53,1.14);
      // Crease, return and folded-in corners. The return casts a baked
      // occlusion gradient into the valley at the base of the pleat.
      face(beam,rail,edge,1.21,1.19,1.12);
      face(rail,lip,edge,1.19,1.12,1.12);
      face(rail,tip,lip,1.2,1.2,1.12);
      face(edge,lip,valley,.86,.65,.31,.98);
      face(lip,tuck,valley,.72,.28,.32,.98);
      face(tuck,lip,tip,.44,.83,.97,.98);
      face(tuck,tip,toe,.34,.92,.46,.98);
      face(valley,tuck,toe,.25,.27,.29,.98);
      face(valley,peak,toe,.39,1.12,.54,.73);
    }
  }
  const geometry=new T.BufferGeometry();
  const colors=[];
  for(const light of shade)colors.push(light,light,light);
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

// One mipmapped texture. R is the inked page, G the race number and B
// the paper fibres. Packing the masks avoids atlas bleed at a distance.
function printPlate(){
  if(typeof document==='undefined')return null;
  const page=document.createElement('canvas');
  page.width=page.height=1024;
  const c=page.getContext('2d');
  if(!c)return null;
  c.fillStyle='#f00';
  c.fillRect(0,0,1024,1024);
  c.fillStyle='rgba(0,0,0,.53)';
  c.strokeStyle='rgba(0,0,0,.48)';
  c.font='bold 26px Georgia, serif';
  c.fillText('River mechanics',31,49);
  c.font='16px Georgia, serif';
  c.fillText('FLOW IN OPEN CHANNELS',778,48);
  c.fillRect(31,65,962,2);
  const equations=['Q = ∫  u · n  dA','Fr = U / √(gh)','∂h / ∂t + ∇ · (hu) = 0',
    'τ = ρ g h S','c² = (g/k) tanh(kh)','H = z + h + u² / 2g'];
  const headings=['Streamlines','Surface waves','Momentum'];
  const random=rand(178);
  for(let j=0;j<3;j++){
    const x=32+j*325;
    c.font='bold 20px Georgia, serif';
    c.fillText((j+1)+'   '+headings[j],x,102);
    for(const y of [124,516]){
      // Fine, broken type columns and a display equation.
      for(let line=0;line<13;line++){
        const row=y+line*12;
        const n=line===12?95+random()*133:296;
        for(let off=0;off<n;){
          const w=Math.min(12+random()*35,n-off);
          c.fillStyle='rgba(0,0,0,.29)';
          c.fillRect(x+off,row,w,5.4);
          off+=w+5;
        }
      }
      c.fillStyle='rgba(0,0,0,.63)';
      c.font='italic 21px Georgia, serif';
      c.fillText(equations[j+(y===124?0:3)],x+43,y+182);
      const base=y+285;
      c.lineWidth=1.5;
      c.beginPath();
      for(let row=-3;row<=3;row++){
        for(let k=0;k<=94;k++){
          const u=k/94;
          const offset=j===1?Math.sin(u*14+row*.42)*16:
            Math.sign(row)*24*Math.exp(-((u-.5)**2)*36)/(1+.31*Math.abs(row));
          const h=base+row*14+offset;
          if(k===0)c.moveTo(x,h);else c.lineTo(x+u*292,h);
        }
      }
      c.stroke();
      if(j!==1){
        c.beginPath();c.arc(x+146,base,17,0,Math.PI*2);c.fill();
      }
      c.font='italic 15px Georgia, serif';
      c.fillText('Fig. '+(1+j+(y===124?0:3))+'   '+headings[j],x+64,base+81);
    }
  }
  c.globalCompositeOperation='lighter';
  c.fillStyle='#0f0';
  c.font='italic 900 77px Arial, sans-serif';
  c.textAlign='center';
  c.fillText('01',512,571);
  c.fillRect(463,584,96,5);
  c.strokeStyle='rgba(0,0,255,.5)';
  c.lineWidth=1;
  c.beginPath();
  for(let i=0;i<13000;i++){
    const x=random()*1024,y=random()*1024;
    c.moveTo(x,y);c.lineTo(x+6*random(),y+random()*3-1.5);
  }
  c.stroke();
  const map=new T.CanvasTexture(page);
  map.flipY=false;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.anisotropy=4;
  return map;
}

function paperMaterial(){
  const material=new T.MeshLambertMaterial({map:printPlate(),vertexColors:true,side:T.DoubleSide});
  material.onBeforeCompile=shader=>{
    const varying='varying vec4 vFold;\n';
    shader.vertexShader=varying+shader.vertexShader.replace('#include <uv_vertex>',`
      #include <uv_vertex>
      float dz=abs(position.z);
      float rim=.102+.12*dz+.081*max(0.,dz-.242);
      // Fold distances are affine on each triangular facet. Interpolate
      // them on the sheet so a highlight follows the edge as it heels.
      vFold=vec4(gl_InstanceID==0?1.:0.,position.y,max(0.,dz-.012),abs(position.y-rim));
      #ifdef USE_MAP
        // Different folds land on different columns of the same page.
        vMapUv+=fract(vec2(.61803,.43519)*float(gl_InstanceID));
      #endif
    `);
    shader.fragmentShader=varying+shader.fragmentShader
      .replace('#include <map_fragment>','')
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        #ifdef USE_MAP
          vec3 paper=texture2D(map,vMapUv).rgb;
          diffuseColor.rgb*=mix(paper.r,1.,vFold.x)*(1.-.195*paper.b);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.88,.66),vFold.x*paper.g);
        #endif
        vec2 px=max(vec2(.0001),fwidth(vFold.zw));
        vec2 crease=min(vec2(1.),.0025/px)*(1.-smoothstep(vec2(0.),px+.0025,vFold.zw));
        diffuseColor.rgb+=dot(crease,vec2(.052,.094));
        // The first few millimetres above the nominal waterline wick
        // moisture into the stock and darken even when a wave retreats.
        diffuseColor.rgb*=.75+.25*smoothstep(.001,.019,vFold.y);
      `)
      // Backlit folds admit a little sunlight through the sheet. This
      // still uses Three's shadowed incident light beneath the trees.
      .replace('#include <lights_lambert_pars_fragment>',
        T.ShaderChunk.lights_lambert_pars_fragment.replace(
          'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
          'float cosine=dot(geometryNormal,directLight.direction); float dotNL=.045+.955*max(cosine,-.21*cosine);'));
  };
  return material;
}

export function createPaperFleet(count=1000){
  const group=new T.Group();
  const geometry=foldedPaper(),material=paperMaterial();
  const boats=new T.InstancedMesh(geometry,material,count);
  // The shadow atlas in stage.js is static between camera cuts. Receive
  // terrain shadows without printing the moving fleet onto the lake bed.
  boats.receiveShadow=true;
  boats.frustumCulled=false;
  boats.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const random=rand(491),color=new T.Color();
  for(let i=0;i<count;i++){
    const warmth=random();
    if(i===0)color.setRGB(1.5,.011,.003);
    else color.setRGB(.89+.11*warmth,.89-.04*warmth,.88-.21*warmth).multiplyScalar(.89+.11*random());
    boats.setColorAt(i,color);
  }
  boats.name='Paper regatta';
  group.add(boats);
  const pose=new T.Matrix4(),angles=new T.Euler(),scale=new T.Vector3();
  function place(i,x,y,z,yaw,pitch,roll,length){
    angles.set(pitch,yaw,roll,'YXZ');
    pose.makeRotationFromEuler(angles).scale(scale.setScalar(length)).setPosition(x,y,z);
    boats.setMatrixAt(i,pose);
  }
  function commit(){boats.instanceMatrix.needsUpdate=true}
  function dispose(){
    group.removeFromParent();
    boats.dispose();
    geometry.dispose();
    material.map?.dispose();
    material.dispose();
  }
  return {group,place,commit,dispose};
}
