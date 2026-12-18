// Pre-size runtime GPU mip chains for phones. All source art lives in
// this repo. Run with Node and ImageMagick when the source maps change.
import {execFileSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
const dir='public/terrain/';
function mip(from,to,quality){
  execFileSync('convert',[from,'-filter','Lanczos','-resize','50%','-strip',
    '-define','webp:method=6','-quality',String(quality),to]);
}
for(const name of readdirSync(dir)){
  if(!/_(diff|nor_gl)\.webp$/.test(name)||/^(gravelly_sand|rock_boulder_dry)_nor/.test(name))continue;
  mip(dir+name, dir+name.replace('.webp','-small.webp'),82);
}
mip('src/forest.webp','src/forest-small.webp',85);
