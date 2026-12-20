import { createGame, currentActor, applyAction, validateAction } from '../orbit/engine.js';

export const orbitAdapter = {
  id: 'orbit',
  start: (options, random) => createGame({ ...options, random }),
  turn: state => ({ actor: currentActor(state), duration: 30000 }),
  finished: state => state.finished,
  publicState: state => {
    const { missionQueue, ...publicState } = state;
    return publicState;
  },
  fallback: () => ({ type: 'charge' }),
  validate: validateAction,
  apply: applyAction,
  animation: (previous, result, action) => action.type === 'launch' ? {
    notice: `${action.orbit}번 궤도 발사 및 30° 회전`, orbit: action.orbit,
    before: previous.board[action.orbit - 1], direction: action.direction,
  } : null,
};
