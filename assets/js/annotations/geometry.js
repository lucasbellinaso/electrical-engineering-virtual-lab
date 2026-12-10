/** Shared drawing geometry in the caller's coordinate system. */
export function annotationBounds(a, b) {
  return {x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y)};
}

/** Lock a vector to the nearest 45-degree direction, retaining its length. */
export function snapAnnotationAngle(origin, point) {
  const dx = point.x - origin.x, dy = point.y - origin.y;
  const distance = Math.hypot(dx, dy);
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const clean = (value) => Math.abs(value) < 1e-10 ? 0 : value;
  return {x: origin.x + clean(distance * Math.cos(angle)), y: origin.y + clean(distance * Math.sin(angle))};
}

export function annotationCircle(a, b) {
  const {x, y, width, height} = annotationBounds(a, b);
  const r = Math.min(width, height) / 2;
  return {cx: x + r, cy: y + r, r};
}

export function annotationArrowHead(from, tip, size) {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  return [-0.5, 0.5].map((offset) => ({
    x: tip.x - size * Math.cos(angle + offset),
    y: tip.y - size * Math.sin(angle + offset),
  }));
}
