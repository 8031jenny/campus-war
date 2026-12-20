export const ORBIT_COUNT = 7;
export const DIRECTION_COUNT = 12;

export const MISSIONS = Object.freeze({
  rightAngle: Object.freeze({ name: '직각', vp: 1 }),
  opposition: Object.freeze({ name: '대립', vp: 1 }),
  cluster: Object.freeze({ name: '군집', vp: 2 }),
  doubleAlignment: Object.freeze({ name: '이중 정렬', vp: 2 }),
  cross: Object.freeze({ name: '십자', vp: 2 }),
  grandAlignment: Object.freeze({ name: '대정렬', vp: 2 }),
});

// Arrays use zero-based indices internally; public launch coordinates are 1–12.
export function analyzePlayer(board, playerId) {
  const directions = Array.from({ length: DIRECTION_COUNT }, () => []);
  const ownedOrbits = board.map(orbit => orbit.map(satellite =>
    satellite?.owner === playerId && satellite.type !== 'small' ? satellite : null));

  for (const [orbit, slots] of ownedOrbits.entries()) {
    for (const [direction, satellite] of slots.entries()) {
      if (satellite) directions[direction].push({ orbit, type: satellite.type });
    }
  }

  const counts = directions.map(satellites => satellites.length);
  const rewards = {
    alignmentEnergy: 0, baseAlignmentVP: 0, generatorEnergy: 0,
    communicationEnergy: 0, observationVP: 0,
  };
  for (const satellites of directions) {
    rewards.generatorEnergy += satellites.filter(satellite => satellite.type === 'generator').length;
    if (satellites.length === 2) {
      rewards.alignmentEnergy++;
      if (satellites.some(satellite => satellite.type === 'communication')) rewards.communicationEnergy++;
    } else if (satellites.length >= 3) {
      rewards.baseAlignmentVP += satellites.length - 2;
      if (satellites.some(satellite => satellite.type === 'observation')) rewards.observationVP++;
    }
  }

  function hasSeparatedPair(offset) {
    return directions.some((satellites, direction) => satellites.some(first =>
      directions[(direction + offset) % DIRECTION_COUNT].some(second => first.orbit !== second.orbit)));
  }

  const missions = {
    rightAngle: hasSeparatedPair(3),
    opposition: hasSeparatedPair(6),
    cluster: ownedOrbits.some(slots => slots.some((satellite, direction) =>
      satellite && slots[(direction + 1) % 12] && slots[(direction + 2) % 12])),
    doubleAlignment: counts.filter(count => count >= 2).length >= 2,
    cross: counts.slice(0, 3).some((_, direction) =>
      [0, 3, 6, 9].every(offset => counts[direction + offset] > 0)),
    grandAlignment: counts.some(count => count >= 4),
  };

  return { counts, rewards, achievedMissions: Object.keys(MISSIONS).filter(id => missions[id]) };
}
