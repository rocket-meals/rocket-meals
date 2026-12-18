import {createHydro} from './hydro.js';

const solver=createHydro();
self.onmessage=({data})=>{
  solver.runForecast(data);
  self.postMessage(data,[data.buffer]);
};
