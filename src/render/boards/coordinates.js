export const ORBIT_FIRST = 0.42;
export const ORBIT_STEP = 0.24;
export const MAZE_CELL = 0.38;
export const BOARD_SURFACE = 0;
export const GAMEPLAY_VIEW_SIDE = Object.freeze({ orbit: 7.3, maze: 5.5 });

export function orbitPosition(orbit, direction) {
  const radius = ORBIT_FIRST + (orbit - 1) * ORBIT_STEP;
  const angle = (direction % 12) * Math.PI / 6;
  return [radius * Math.sin(angle), 0, -radius * Math.cos(angle)];
}

export function mazeVertex(x, y) {
  return [(x - 4) * MAZE_CELL, 0, (y - 4) * MAZE_CELL];
}

export function mazeCell(x, y) { return mazeVertex(x + 0.5, y + 0.5); }

export function wallTransform(type, rotation, x, y, canonicalSegments) {
  // Clockwise screen rotation is negative Three.js Y rotation. Normalize the rotated bounds.
  const angle = rotation * Math.PI / 2;
  const vertices = canonicalSegments.flatMap(([x1,y1,x2,y2]) => [[x1,y1],[x2,y2]]);
  const rotated = vertices.map(([vx,vy]) => [Math.round(vx * Math.cos(angle) - vy * Math.sin(angle)),
    Math.round(vx * Math.sin(angle) + vy * Math.cos(angle))]);
  const minX = Math.min(...rotated.map(v=>v[0])), minY = Math.min(...rotated.map(v=>v[1]));
  return { position: mazeVertex(x - minX, y - minY), rotation: -angle };
}
