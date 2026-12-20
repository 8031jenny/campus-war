import { legalPlacements, blockedSegments, wallSegments, shortestPath } from '../maze/engine.js';
import { segmentKey } from '../maze/geometry.js';

export function chooseMazeAction(state, actor, random = Math.random) {
  const own = state.players.find(p => p.id === actor);
  const other = state.players.find(p => p.id !== actor);
  const blocked = blockedSegments(state.walls);
  if (state.phase === 'navigation') {
    const path = shortestPath(blocked, own.position, own.goal);
    return path ? { type: 'path', path } : { type: 'timeout' };
  }
  const candidates = legalPlacements(state, actor);
  if (candidates.length === 0) return { type: 'pass' };
  const ownBase = shortestPath(blocked, own.start, own.goal).length;
  const rivalBase = shortestPath(blocked, other.start, other.goal).length;
  const scored = candidates.map(action => {
    const segments = wallSegments(action.wall, action.rotation, action.x, action.y).map(segmentKey);
    const next = new Set([...blocked, ...segments]);
    const ownDistance = shortestPath(next, own.start, own.goal).length;
    const rivalDistance = shortestPath(next, other.start, other.goal).length;
    const score = 1.35 * (rivalDistance-rivalBase) - 1.15 * (ownDistance-ownBase) +
      0.15 * (rivalDistance-ownDistance) + random() * 0.8;
    return { action, score };
  }).sort((a,b) => b.score-a.score);
  // Choose among near-best placements, keeping difficulty variable and legal.
  const nearBest = scored.slice(0,10).filter(entry => entry.score >= scored[0].score-1.7);
  return nearBest[Math.floor(random()*nearBest.length)].action;
}
