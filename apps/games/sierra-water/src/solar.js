// World coordinates use -Z for north and +X for east. The two angles
// position a directional light, independently of the weather palette.
const rad=Math.PI/180;
const tenths=n=>Math.round(n*10)/10;
export function solarPosition(azimuth,elevation){
  if(!Number.isFinite(azimuth)||!Number.isFinite(elevation)||
    azimuth<0||azimuth>360||elevation<6||elevation>80)return null;
  azimuth=tenths(azimuth);
  elevation=tenths(elevation);
  const az=(azimuth%360)*rad,el=elevation*rad,r=Math.cos(el);
  return {azimuth,elevation,direction:{x:r*Math.sin(az),y:Math.sin(el),z:-r*Math.cos(az)}};
}

export function parseSolar(value){
  if(typeof value!=='string'||!/^\d{1,3}(?:\.\d+)?,\d{1,2}(?:\.\d+)?$/.test(value))return null;
  const [azimuth,elevation]=value.split(',').map(Number);
  return solarPosition(azimuth,elevation);
}

// The preset direction changes only at a cut or a weather change. A
// custom direction stays fixed in world space throughout navigation.
export function setSunDirection(out,{params,game,nav,study}){
  if(params.solar){
    const {x,y,z}=params.solar.direction;
    if(out.x===x&&out.y===y&&out.z===z)return false;
    out.x=x;out.y=y;out.z=z;
    return true;
  }
  const downstream=game.active||nav.index===3||study?.active;
  const lake=downstream&&(!game.active||game.lake);
  const cove=!game.active&&nav.index===5;
  const pool=!game.active&&nav.index===0;
  const bank=!game.active&&(nav.index===1||nav.index===4);
  const {warm,storm,noon}=params;
  const y=params.sunY??(study?.bank ? .49 : noon ? .812 : storm ? .413 :
    warm ? (lake ? .132 : bank ? .243 : .187) :
    lake ? .249 : cove ? .318 : bank ? .579 : game.active ? .48 : pool ? .456 : .367);
  const x=params.sunX??(study?.bank ? -.277 : noon ? (downstream ? -.374 : .396) :
    lake ? -.351 : cove ? .736 : bank ? -.54 : game.active ? .33 : pool ? .084 : .132);
  const sign=downstream?1:-1;
  if(out.x===x&&out.y===y&&Math.sign(out.z)===sign)return false;
  out.x=x;out.y=y;out.z=sign*Math.sqrt(1-x*x-y*y);
  return true;
}

export function sunAngles(ctx){
  if(ctx.params.solar)return ctx.params.solar;
  const d={};
  setSunDirection(d,ctx);
  return {azimuth:tenths((Math.atan2(d.x,-d.z)/rad+360)%360),elevation:tenths(Math.asin(d.y)/rad)};
}

export function bearingLabel(azimuth){
  const axis=['N','NE','E','SE','S','SW','W','NW'][Math.round(azimuth/45)%8];
  return azimuth+'° '+axis;
}
