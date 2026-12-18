import {createSpectrum} from './spectrum.js';
import {createPortableSpectrum} from './portable-spectrum.js';

export function makeWind(renderer,low,software) {
  if(!renderer.setRenderTarget)return {texture:null, update(){}};
  if(renderer.extensions.has('EXT_color_buffer_float')&&(!low||!software))return createSpectrum(renderer,low);
  return createPortableSpectrum(renderer);
}
