import { parentPort } from 'node:worker_threads';
import { chooseOrbitAction } from '../src/simulation/local/orbit-ai.js';
import { chooseMazeAction } from '../src/simulation/local/maze-ai.js';
import { seededRandom } from '../src/simulation/local/seed.js';

parentPort.once('message',({game,state,actor,seed})=>{
  try {
    const choose=game==='orbit'?chooseOrbitAction:chooseMazeAction;
    parentPort.postMessage({action:choose(state,actor,seededRandom(seed))});
  } catch(error) {parentPort.postMessage({error:error.message});}
});
