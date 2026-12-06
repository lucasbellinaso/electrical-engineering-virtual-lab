// Shared, DOM-independent diagram geometry. Coordinates are in diagram units.
export function rotatePoint(point, degrees, origin = { x: 0, y: 0 }) {
  if (![point.x, point.y, degrees, origin.x, origin.y].every(Number.isFinite)) {
    throw new TypeError('Finite coordinates and angle required');
  }
  const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const x = point.x - origin.x, y = point.y - origin.y;
  return { x: origin.x + c*x - s*y, y: origin.y + s*x + c*y };
}

export function isOrthogonal(segment) {
  const {x1,y1,x2,y2} = segment;
  return [x1,y1,x2,y2].every(Number.isFinite) && (x1 === x2 || y1 === y2);
}

// True only when the open interior of a nondegenerate rectangle is crossed.
export function crossesRect(segment, rect) {
  if (!isOrthogonal(segment)) throw new TypeError('Orthogonal segment required');
  const {x,y,width,height} = rect;
  if (![x,y,width,height].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new TypeError('Positive finite rectangle required');
  }
  const {x1,y1,x2,y2} = segment;
  if (x1 === x2) return x1 > x && x1 < x+width &&
    Math.max(Math.min(y1,y2),y) < Math.min(Math.max(y1,y2),y+height);
  return y1 > y && y1 < y+height &&
    Math.max(Math.min(x1,x2),x) < Math.min(Math.max(x1,x2),x+width);
}
