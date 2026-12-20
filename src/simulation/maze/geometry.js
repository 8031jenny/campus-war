export const SIZE = 8;

const shape = (name, count, segments) => Object.freeze({ name, count,
  segments: Object.freeze(segments.map(segment => Object.freeze(segment))) });

export const WALLS = Object.freeze({
  basic: shape('기본 벽', 3, [[0,0,1,0]]),
  straight: shape('직선 벽', 2, [[0,0,1,0],[1,0,2,0]]),
  long: shape('긴 직선 벽', 1, [[0,0,1,0],[1,0,2,0],[2,0,3,0]]),
  corner: shape('직각 벽', 2, [[0,0,1,0],[1,0,1,1]]),
  branch: shape('분기 벽', 1, [[0,0,1,0],[1,0,2,0],[1,0,1,1]]),
  enclosure: shape('포위 벽', 1, [[0,0,1,0],[0,0,0,1],[1,0,1,1]]),
  bend: shape('굴곡 벽', 1, [[0,0,1,0],[1,0,1,1],[1,1,2,1]]),
});

export function segmentKey([x1, y1, x2, y2]) {
  return x1 === x2 ? `v:${x1}:${Math.min(y1,y2)}` : `h:${Math.min(x1,x2)}:${y1}`;
}

// Coordinates are grid vertices. Rotation is clockwise in screen coordinates.
// Normalize to the top-left vertex of the resulting bounding rectangle.
export function rotatedSegments(type, rotation) {
  if (!Object.hasOwn(WALLS, type) || !Number.isInteger(rotation) || rotation < 0 || rotation > 3) return null;
  function rotate(x, y) {
    switch (rotation) {
      case 1: return [-y, x];
      case 2: return [-x, -y];
      case 3: return [y, -x];
      default: return [x, y];
    }
  }
  const segments = WALLS[type].segments.map(([x1,y1,x2,y2]) => [...rotate(x1,y1), ...rotate(x2,y2)]);
  const minX = Math.min(...segments.flatMap(s => [s[0],s[2]]));
  const minY = Math.min(...segments.flatMap(s => [s[1],s[3]]));
  return segments.map(([x1,y1,x2,y2]) => [x1-minX,y1-minY,x2-minX,y2-minY]);
}

export function wallSegments(type, rotation, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  const segments = rotatedSegments(type, rotation);
  return segments?.map(([x1,y1,x2,y2]) => [x1+x,y1+y,x2+x,y2+y]) ?? null;
}

export function isInteriorSegment([x1,y1,x2,y2]) {
  if (x1 === x2) return x1 > 0 && x1 < SIZE && Math.min(y1,y2) >= 0 && Math.max(y1,y2) <= SIZE && Math.abs(y1-y2) === 1;
  return y1 === y2 && y1 > 0 && y1 < SIZE && Math.min(x1,x2) >= 0 && Math.max(x1,x2) <= SIZE && Math.abs(x1-x2) === 1;
}

export function blockedSegments(walls) {
  return new Set(walls.flatMap(wall => wall.segments.map(segmentKey)));
}

export function isCell(cell) {
  return Array.isArray(cell) && cell.length === 2 && cell.every(value => Number.isInteger(value) && value >= 0 && value < SIZE);
}

export function sameCell(first, second) { return first[0] === second[0] && first[1] === second[1]; }

export function canMove(blocked, from, to) {
  if (!isCell(from) || !isCell(to)) return false;
  const [x,y] = from;
  const [nx,ny] = to;
  if (Math.abs(nx-x) + Math.abs(ny-y) !== 1) return false;
  const key = nx === x ? `h:${x}:${Math.max(y,ny)}` : `v:${Math.max(x,nx)}:${y}`;
  return !blocked.has(key);
}

export function shortestPath(blocked, start, goal) {
  if (!isCell(start) || !isCell(goal)) return null;
  const index = ([x,y]) => y * SIZE + x;
  const cell = index => [index % SIZE, Math.floor(index / SIZE)];
  const previous = new Int16Array(SIZE * SIZE).fill(-1);
  const beginning = index(start), end = index(goal);
  const queue = [beginning];
  previous[beginning] = beginning;
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (current === end) {
      const path = [];
      for (let cursor = end; ; cursor = previous[cursor]) {
        path.push(cell(cursor));
        if (cursor === beginning) return path.reverse();
      }
    }
    const [x,y] = cell(current);
    for (const next of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]]) {
      if (!canMove(blocked, [x,y], next)) continue;
      const nextIndex = index(next);
      if (previous[nextIndex] !== -1) continue;
      previous[nextIndex] = current;
      queue.push(nextIndex);
    }
  }
  return null;
}
