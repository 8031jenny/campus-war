import { chooseOrbitAction } from './orbit-ai.js';
import { chooseMazeAction } from './maze-ai.js';
import { seededRandom } from './seed.js';

self.onmessage = event => {
  try {
    const { game, state, actor, seed } = event.data;
    const chooser = game === 'orbit' ? chooseOrbitAction : game === 'maze' ? chooseMazeAction : null;
    if (!chooser) throw new Error('Unknown game');
    self.postMessage({ action: chooser(state, actor, seededRandom(seed)) });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
