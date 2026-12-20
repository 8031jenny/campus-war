import { analyzePlayer, DIRECTION_COUNT, MISSIONS, ORBIT_COUNT } from './analysis.js';

export { analyzePlayer, MISSIONS } from './analysis.js';

export const SATELLITES = Object.freeze({
  normal: Object.freeze({ cost: 4, perPlayerSupply: null }),
  generator: Object.freeze({ cost: 7, perPlayerSupply: 1 }),
  communication: Object.freeze({ cost: 5, perPlayerSupply: 2 }),
  observation: Object.freeze({ cost: 7, perPlayerSupply: 1 }),
  small: Object.freeze({ cost: 2, perPlayerSupply: 1 }),
});

const MAX_ROUNDS = 14;
const rewardKeys = ['alignmentEnergy', 'baseAlignmentVP', 'generatorEnergy',
  'communicationEnergy', 'observationVP', 'missionVP'];

function roundOrder(players, round) {
  const ids = players.map(player => player.id);
  const start = (round - 1) % ids.length;
  return [...ids.slice(start), ...ids.slice(0, start)];
}

export function createGame({ playerCount = 6, random = Math.random } = {}) {
  if (!Number.isInteger(playerCount) || playerCount < 4 || playerCount > 6) {
    throw new RangeError('playerCount must be an integer from 4 to 6');
  }
  const players = Array.from({ length: playerCount }, (_, index) => ({
    id: `P${index + 1}`, energy: 4, vp: 0,
    totals: Object.fromEntries(rewardKeys.map(key => [key, 0])),
  }));
  const missionDeck = Object.keys(MISSIONS);
  for (let index = missionDeck.length - 1; index > 0; index--) {
    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError('random must return [0, 1)');
    const other = Math.floor(value * (index + 1));
    [missionDeck[index], missionDeck[other]] = [missionDeck[other], missionDeck[index]];
  }
  return {
    playerCount, players, round: 1, phase: 'regular', turnIndex: 0,
    order: roundOrder(players, 1), waiting: [],
    board: Array.from({ length: ORBIT_COUNT }, () => Array(DIRECTION_COUNT).fill(null)),
    supply: Object.fromEntries(Object.entries(SATELLITES).map(([type, spec]) =>
      [type, spec.perPlayerSupply === null ? null : spec.perPlayerSupply * playerCount])),
    activeMissions: missionDeck.splice(0, 3), missionQueue: missionDeck,
    settlements: [], finished: false, endReason: null,
  };
}

export function currentActor(state) {
  if (state.finished) return null;
  const order = state.phase === 'regular' ? state.order : state.waiting;
  return order[state.turnIndex] ?? null;
}

export function orbitIsFull(state, orbit) {
  return state.board[orbit - 1].filter(Boolean).length >= state.playerCount;
}

export function validateAction(state, playerId, action) {
  if (state.finished) return 'GAME_FINISHED';
  if (playerId !== currentActor(state)) return 'NOT_CURRENT_ACTOR';
  const player = state.players.find(candidate => candidate.id === playerId);
  if (!action || typeof action !== 'object') return 'INVALID_ACTION';
  if (action.type === 'charge') return null;
  if (action.type === 'wait') {
    if (state.phase !== 'regular') return 'CANNOT_WAIT_AGAIN';
    return player.energy < 2 ? 'INSUFFICIENT_ENERGY' : null;
  }
  if (action.type !== 'launch') return 'INVALID_ACTION';
  const { satellite, orbit, direction } = action;
  if (!Object.hasOwn(SATELLITES, satellite)) return 'INVALID_SATELLITE';
  if (!Number.isInteger(orbit) || orbit < 1 || orbit > ORBIT_COUNT ||
      !Number.isInteger(direction) || direction < 1 || direction > DIRECTION_COUNT) return 'INVALID_SLOT';
  if (orbitIsFull(state, orbit)) return 'ORBIT_FULL';
  if (state.board[orbit - 1][direction - 1]) return 'SLOT_OCCUPIED';
  if (state.supply[satellite] === 0) return 'OUT_OF_STOCK';
  if (satellite === 'generator' && state.board.some(slots => slots.some(item =>
    item?.owner === playerId && item.type === 'generator'))) return 'GENERATOR_LIMIT';
  return player.energy < SATELLITES[satellite].cost ? 'INSUFFICIENT_ENERGY' : null;
}

export function legalActions(state, playerId = currentActor(state)) {
  if (state.finished || playerId !== currentActor(state)) return [];
  const candidates = [{ type: 'charge' }, { type: 'wait' }];
  for (const satellite of Object.keys(SATELLITES)) {
    for (let orbit = 1; orbit <= ORBIT_COUNT; orbit++) {
      for (let direction = 1; direction <= DIRECTION_COUNT; direction++) {
        candidates.push({ type: 'launch', satellite, orbit, direction });
      }
    }
  }
  return candidates.filter(action => validateAction(state, playerId, action) === null);
}

function settleRound(state) {
  const achievedBy = Object.fromEntries(state.activeMissions.map(id => [id, []]));
  const results = state.players.map(player => {
    const analysis = analyzePlayer(state.board, player.id);
    const missions = state.activeMissions.filter(id => analysis.achievedMissions.includes(id));
    for (const id of missions) achievedBy[id].push(player.id);
    const rewards = { ...analysis.rewards, missionVP: missions.reduce((sum, id) => sum + MISSIONS[id].vp, 0) };
    const energy = rewards.alignmentEnergy + rewards.generatorEnergy + rewards.communicationEnergy;
    const vp = rewards.baseAlignmentVP + rewards.observationVP + rewards.missionVP;
    player.energy += energy;
    player.vp += vp;
    for (const key of rewardKeys) player.totals[key] += rewards[key];
    return { playerId: player.id, counts: analysis.counts, ...rewards, energy, vp, missions };
  });
  const completedMissions = state.activeMissions.filter(id => achievedBy[id].length > 0);
  state.activeMissions = state.activeMissions.filter(id => !completedMissions.includes(id));
  const newMissions = state.missionQueue.splice(0, 3 - state.activeMissions.length);
  state.activeMissions.push(...newMissions);
  const settlement = { round: state.round, players: results, achievedBy, completedMissions, newMissions };
  state.settlements.push(settlement);

  const allFull = state.board.every((_, index) => orbitIsFull(state, index + 1));
  if (allFull || state.round === MAX_ROUNDS) {
    state.finished = true;
    state.endReason = allFull ? 'BOARD_FULL' : 'ROUND_LIMIT';
    state.phase = 'finished';
  } else {
    state.round++;
    state.order = roundOrder(state.players, state.round);
    state.waiting = [];
    state.turnIndex = 0;
    state.phase = 'regular';
  }
  return settlement;
}

function advanceTurn(state) {
  state.turnIndex++;
  if (state.phase === 'regular') {
    if (state.turnIndex < state.order.length) return null;
    if (state.waiting.length > 0) {
      state.phase = 'waiting';
      state.turnIndex = 0;
      return null;
    }
  } else if (state.turnIndex < state.waiting.length) return null;
  return settleRound(state);
}

// Pure state transition: callers replace their state only when ok is true.
export function applyAction(state, playerId, action) {
  const error = validateAction(state, playerId, action);
  if (error) return { ok: false, error, state, settlement: null };

  const next = structuredClone(state);
  const player = next.players.find(candidate => candidate.id === playerId);
  if (action.type === 'charge') {
    player.energy += 3;
  } else if (action.type === 'wait') {
    player.energy -= 2;
    next.waiting.push(playerId);
  } else {
    const { satellite, orbit, direction } = action;
    player.energy -= SATELLITES[satellite].cost;
    if (next.supply[satellite] !== null) next.supply[satellite]--;
    const slots = next.board[orbit - 1];
    slots[direction - 1] = { owner: playerId, type: satellite };
    slots.unshift(slots.pop());
  }
  const settlement = advanceTurn(next);
  return { ok: true, state: next, settlement };
}

function comparePlayers(first, second) {
  return second.vp - first.vp || second.totals.baseAlignmentVP - first.totals.baseAlignmentVP ||
    second.energy - first.energy;
}

export function rankPlayers(state) {
  const sorted = [...state.players].sort(comparePlayers);
  let rank = 1;
  return sorted.map((player, index) => {
    if (index > 0 && comparePlayers(sorted[index - 1], player) !== 0) rank = index + 1;
    return { playerId: player.id, rank, vp: player.vp, baseAlignmentVP: player.totals.baseAlignmentVP, energy: player.energy };
  });
}
