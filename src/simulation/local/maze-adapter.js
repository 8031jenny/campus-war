import { createGame, applyAction, applyPath, validateAction, visibleState, shouldReplay } from '../maze/engine.js';

export const mazeAdapter = {
  id: 'maze',
  start: (options, random, attempt) => createGame({ ...options, attempt }),
  turn: state => ({ actor: state.actor, duration: state.phase === 'design' ? 45000 : 120000 }),
  finished: state => state.phase === 'finished',
  replay: shouldReplay,
  replayDelayMs: 8000,
  publicState: visibleState,
  viewState: (state,viewer) => viewer===null&&state.phase==='navigation'?structuredClone(state):visibleState(state,viewer),
  visibleLog: (log, state, human) => log.map(item => item.actor !== human && item.action.type === 'path' && state.phase !== 'finished' ?
    { ...item, action: { type: 'path' } } : { ...item }),
  fallback: state => ({ type: state.phase === 'design' ? 'pass' : 'timeout' }),
  validate: (state, actor, action) => action?.type === 'path' ?
    (applyPath(state, actor, action.path).error ?? null) : validateAction(state, actor, action),
  apply: (state, actor, action, source) => action?.type === 'path' ?
    (source === 'ai' ? applyPath(state, actor, action.path) : { ok: false, error: 'INVALID_ACTION', state }) :
    applyAction(state, actor, action),
  continueTurn: (previous, next, actor, action) => previous.phase === 'navigation' &&
    next.phase === 'navigation' && next.actor === actor && action.type === 'move',
};
