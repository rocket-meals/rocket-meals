import {defineConfig} from 'vite';
import {readFileSync} from 'node:fs';

export default defineConfig({
  base:'./',
  build:{target:'es2022',chunkSizeWarningLimit:1800},
  plugins:[{
    name:'sierra-credits',
    generateBundle() {
      for(const path of ['LICENSE','CREDITS.md','WATER-AUDIO.md','licenses/three.txt','licenses/cc-by-4.0.txt']){
        this.emitFile({type:'asset',fileName:path,source:readFileSync(path)});
      }
    }
  }]
});
