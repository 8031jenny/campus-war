import { analyzePlayer, legalActions, SATELLITES, MISSIONS } from '../orbit/engine.js';

function rateBoard(board, actor, activeMissions, roundsLeft) {
  const { rewards, counts, achievedMissions } = analyzePlayer(board, actor);
  const mission = activeMissions.reduce((sum, id) => sum + (achievedMissions.includes(id) ? MISSIONS[id].vp : 0), 0);
  const energyValue = 0.65 * (rewards.alignmentEnergy + rewards.communicationEnergy);
  const vpValue = 1.8 * (rewards.baseAlignmentVP + rewards.observationVP);
  return (energyValue + vpValue) * (1 + roundsLeft * 0.10) +
    rewards.generatorEnergy * roundsLeft * 0.75 + 2.3 * mission +
    counts.reduce((sum, count) => sum + (count ? 0.35 : 0), 0);
}

export function chooseOrbitAction(state, actor, random = Math.random) {
  const choices = legalActions(state, actor);
  const player = state.players.find(item => item.id === actor);
  const left = 15 - state.round;
  const baseline = rateBoard(state.board, actor, state.activeMissions, left);
  const opponents = state.players.filter(item => item.id !== actor);
  const rivalBase = opponents.map(rival => rateBoard(state.board, rival.id, state.activeMissions, left));
  const energyWeight = player.energy < 6 ? 0.75 : 0.3;
  let best = { type: 'charge' };
  const chargeValue = 3 * energyWeight + (player.energy < 7 && left > 5 ? 0.6 : 0);
  let bestScore = chargeValue;
  for (const action of choices) {
    if (action.type !== 'launch') continue;
    const board = state.board.slice();
    const orbit = state.board[action.orbit - 1].slice();
    orbit[action.direction - 1] = { owner: actor, type: action.satellite };
    orbit.unshift(orbit.pop());
    board[action.orbit - 1] = orbit;
    const score = rateBoard(board, actor, state.activeMissions, left) - baseline;
    const disruption = opponents.reduce((sum, rival, index) =>
      sum + (rivalBase[index] - rateBoard(board, rival.id, state.activeMissions, left)), 0);
    const stability = orbit.filter(Boolean).length / state.playerCount;
    const position = action.satellite === 'small' ? 0.2 : 1.5 + 0.14 * left;
    const value = score * (0.75 + 0.25 * stability) + 0.28 * disruption + position -
      SATELLITES[action.satellite].cost * energyWeight + random() * 0.7;
    if (value > bestScore) { best = action; bestScore = value; }
  }
  // Waiting can preserve access to an affordable launch after competitors rotate rings.
  if (state.phase === 'regular' && state.turnIndex < state.order.length - 1 && player.energy >= 6 &&
      choices.some(action => action.type === 'wait') && bestScore < chargeValue + 1 && random() < 0.18) {
    return { type: 'wait' };
  }
  return best;
}
