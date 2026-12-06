import { COLORS, TOOLS, TEXT_SIZES, ANNOTATION_LIMITS } from './core.js?v=1.1.87';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (o, keys) => object(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const text = (x, max) => typeof x === 'string' && x.length <= max;
export const validPoint = p => exact(p, ['x', 'y']) && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
const point = validPoint, colors = new Set(COLORS), tools = new Set(TOOLS);
export function validItems(items) {
  return Array.isArray(items) && items.length <= ANNOTATION_LIMITS.items && items.reduce((n, item) => n + (Array.isArray(item?.points) ? item.points.length : 0), 0) <= ANNOTATION_LIMITS.totalPoints && items.every(item => {
    if (!object(item) || !colors.has(item.color) || !Array.isArray(item.points) || item.points.length > ANNOTATION_LIMITS.pointsPerItem || !item.points.every(point)) return false;
    if (item.type === 'text') return exact(item, ['type', 'color', 'points', 'text', ...(item.size !== undefined ? ['size'] : [])]) && (item.size === undefined || TEXT_SIZES.includes(item.size)) && item.points.length === 1 && text(item.text, ANNOTATION_LIMITS.textLength) && !!item.text.trim();
    if (!exact(item, ['type', 'color', 'points'])) return false;
    if (item.type === 'pen' || item.type === 'highlight') return item.points.length > 0;
    return ['line', 'arrow', 'box', 'circle'].includes(item.type) && item.points.length === 2;
  });
}
export function validAnnotationAction(a) {
  if (!object(a)) return false;
  if (a.type === 'annotations') return exact(a, ['type', 'context', 'items']) && text(a.context, 512) && validItems(a.items);
  if (a.type === 'annotation-undo') return exact(a, ['type', 'context']) && text(a.context, 512);
  if (a.type === 'pointer') return exact(a, ['type', 'context', 'point']) && text(a.context, 512) && (a.point === null || point(a.point));
  if (a.type === 'tool') return exact(a, ['type', 'tool']) && tools.has(a.tool);
  if (a.type === 'color') return exact(a, ['type', 'tool', 'color']) && tools.has(a.tool) && colors.has(a.color);
  if (a.type === 'text-size') return exact(a, ['type', 'size']) && TEXT_SIZES.includes(a.size);
  return false;
}
export function validToolPreferences(p) {
  return exact(p, ['tool', 'ink', 'marker', 'colors', 'textSize']) && tools.has(p.tool) && colors.has(p.ink) && colors.has(p.marker) && TEXT_SIZES.includes(p.textSize) && exact(p.colors, TOOLS) && Object.values(p.colors).every(c => colors.has(c));
}
