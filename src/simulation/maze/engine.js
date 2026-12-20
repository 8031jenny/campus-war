import { WALLS, SIZE, wallSegments, segmentKey, isInteriorSegment, blockedSegments,
  shortestPath, sameCell, isCell, canMove } from './geometry.js';
import { PLAYER_COLORS } from '../player-colors.js';
export { WALLS, SIZE, wallSegments, rotatedSegments, blockedSegments, shortestPath, canMove } from './geometry.js';

export const MAX_PLACEMENTS = 11;
export const COLORS = PLAYER_COLORS;

export function createGame({ participants = ['P1','P2'], attempt = 1 } = {}) {
  if (!Array.isArray(participants) || participants.length !== 2 || new Set(participants).size !== 2 ||
      participants.some(id => !Object.hasOwn(COLORS, id))) throw new RangeError('Two distinct participant IDs P1–P6 are required');
  if (!Number.isInteger(attempt) || attempt < 1) throw new RangeError('Invalid attempt');
  const players = participants.map((id, index) => {
    const start = [index === 0 ? 0 : 7, 7];
    return { id, color: COLORS[id], start, goal: [7-start[0],0], inventory: Object.fromEntries(
      Object.entries(WALLS).map(([type, spec]) => [type, spec.count])), used: 0, passed: 0,
      position: [...start], path: [[...start]], moves: 0, status: 'pending' };
  });
  const order = attempt % 2 === 1 ? [...participants] : [...participants].reverse();
  return { attempt, players, order, phase: 'design', actor: order[0], walls: [], result: null };
}

export function currentActor(state) { return state.actor; }

export function validatePlacement(state, playerId, action) {
  if (state.phase !== 'design') return 'WRONG_PHASE';
  if (playerId !== state.actor) return 'NOT_CURRENT_ACTOR';
  const player = state.players.find(p => p.id === playerId);
  if (player.used >= MAX_PLACEMENTS) return 'NO_OPPORTUNITIES';
  if (!action || !Object.hasOwn(WALLS, action.wall)) return 'INVALID_WALL';
  if (player.inventory[action.wall] <= 0) return 'OUT_OF_STOCK';
  const segments = wallSegments(action.wall, action.rotation, action.x, action.y);
  if (!segments) return 'INVALID_COORDINATES';
  if (!segments.every(isInteriorSegment)) return 'OUTSIDE_BOARD';
  const blocked = blockedSegments(state.walls);
  for (const segment of segments) {
    const key = segmentKey(segment);
    if (blocked.has(key)) return 'OVERLAPPING_WALL';
    blocked.add(key);
  }
  if (state.players.some(p => !shortestPath(blocked, p.start, p.goal))) return 'PATH_BLOCKED';
  return null;
}

export function legalPlacements(state, playerId = state.actor) {
  if (state.phase !== 'design' || playerId !== state.actor) return [];
  const actions = [];
  const player = state.players.find(item => item.id === playerId);
  if (player.used >= MAX_PLACEMENTS) return actions;
  for (const wall of Object.keys(WALLS)) {
    if (player.inventory[wall] === 0) continue;
    const distinct = new Set();
    for (let rotation = 0; rotation < 4; rotation++) {
      const signature = wallSegments(wall, rotation, 0, 0).map(segmentKey).sort().join('|');
      if (distinct.has(signature)) continue;
      distinct.add(signature);
      for (let y = 0; y <= SIZE; y++) for (let x = 0; x <= SIZE; x++) {
        const action = { type: 'place', wall, rotation, x, y };
        if (validatePlacement(state, playerId, action) === null) actions.push(action);
      }
    }
  }
  return actions;
}

export function validateAction(state, playerId, action) {
  if (state.phase === 'finished') return 'GAME_FINISHED';
  if (playerId !== state.actor) return 'NOT_CURRENT_ACTOR';
  if (!action || typeof action !== 'object') return 'INVALID_ACTION';
  const player = state.players.find(p => p.id === playerId);
  if (state.phase === 'design') {
    if (action.type === 'pass') return player.used < MAX_PLACEMENTS ? null : 'NO_OPPORTUNITIES';
    if (action.type === 'place') return validatePlacement(state, playerId, action);
    return 'WRONG_PHASE';
  }
  if (action.type === 'timeout') return null;
  if (action.type !== 'move') return 'WRONG_PHASE';
  if (!isCell(action.to)) return 'OUTSIDE_BOARD';
  if (sameCell(player.position, action.to)) return 'SAME_CELL';
  if (Math.abs(player.position[0]-action.to[0]) + Math.abs(player.position[1]-action.to[1]) !== 1) return 'NOT_ADJACENT';
  return canMove(blockedSegments(state.walls), player.position, action.to) ? null : 'WALL_COLLISION';
}

function beginNavigation(state) {
  state.phase = 'navigation';
  state.actor = state.order[0];
  state.players.find(p => p.id === state.actor).status = 'moving';
}

function advanceDesign(state) {
  const other = state.players.find(p => p.id !== state.actor);
  const current = state.players.find(p => p.id === state.actor);
  if (other.used < MAX_PLACEMENTS) state.actor = other.id;
  else if (current.used < MAX_PLACEMENTS) state.actor = current.id;
  else beginNavigation(state);
}

function finishNavigation(state) {
  const [first, second] = state.players;
  const arrived = state.players.filter(p => p.status === 'arrived');
  let winner = null;
  if (arrived.length === 1) winner = arrived[0].id;
  if (arrived.length === 2 && first.moves !== second.moves) winner = first.moves < second.moves ? first.id : second.id;
  state.result = { winner, draw: winner === null, players: state.players.map(p => ({
    id: p.id, color: p.color, arrived: p.status === 'arrived', moves: p.moves, path: p.path.map(cell => [...cell]),
  })) };
  state.phase = 'finished';
  state.actor = null;
}

function advanceNavigation(state) {
  const next = state.players.find(p => p.status === 'pending');
  if (next) { state.actor = next.id; next.status = 'moving'; }
  else finishNavigation(state);
}

export function applyAction(state, playerId, action) {
  const error = validateAction(state, playerId, action);
  if (error) return { ok: false, error, state };
  const next = structuredClone(state);
  const player = next.players.find(p => p.id === playerId);
  if (next.phase === 'design') {
    player.used++;
    if (action.type === 'place') {
      player.inventory[action.wall]--;
      next.walls.push({ id: `wall-${next.walls.length+1}`, owner: playerId, type: action.wall,
        rotation: action.rotation, x: action.x, y: action.y,
        segments: wallSegments(action.wall, action.rotation, action.x, action.y) });
    } else player.passed++;
    advanceDesign(next);
  } else if (action.type === 'timeout') {
    player.status = 'timeout';
    advanceNavigation(next);
  } else {
    player.position = [...action.to];
    player.path.push([...action.to]);
    player.moves++;
    if (sameCell(player.position, player.goal)) {
      player.status = 'arrived';
      advanceNavigation(next);
    }
  }
  return { ok: true, state: next };
}

// Use the same single-step validation for every planned AI move, atomically.
export function applyPath(state, playerId, path) {
  if (state.phase !== 'navigation' || state.actor !== playerId || !Array.isArray(path) || path.length < 2 ||
      !isCell(path[0]) || !sameCell(path[0], state.players.find(p => p.id === playerId).position)) {
    return { ok: false, error: 'INVALID_PATH', state };
  }
  let next = state;
  for (const to of path.slice(1)) {
    const result = applyAction(next, playerId, { type: 'move', to });
    if (!result.ok) return { ok: false, error: result.error, state };
    next = result.state;
  }
  if (next.players.find(p => p.id === playerId).status !== 'arrived') return { ok: false, error: 'INCOMPLETE_PATH', state };
  return { ok: true, state: next };
}

export function shouldReplay(state) { return state.phase === 'finished' && state.result.draw; }

export function createReplay(state) {
  if (!shouldReplay(state)) throw new Error('Only a draw can be replayed');
  return createGame({ participants: state.players.map(p => p.id), attempt: state.attempt + 1 });
}

// The presentation layer receives only its participant's navigation data until both finish.
export function visibleState(state, viewer) {
  if (state.phase === 'finished') return structuredClone(state);
  return { ...structuredClone(state), players: state.players.map(p => {
    const { position, path, moves, status, ...publicPlayer } = p;
    return p.id === viewer && state.phase === 'navigation' ? { ...publicPlayer, position: [...position], path: path.map(cell => [...cell]), moves, status } : structuredClone(publicPlayer);
  }) };
}
