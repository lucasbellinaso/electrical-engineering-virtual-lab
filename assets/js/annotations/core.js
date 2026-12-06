// Coordinates are normalized to the host viewport, not anchored to code or data.
// Keep the same overlay session when underlying code, data or scroll changes.
export const TOOLS = Object.freeze(['pointer', 'pen', 'highlight', 'line', 'arrow', 'box', 'circle', 'text', 'eraser']);
export const COLORS = Object.freeze(['#facc15', '#22c55e', '#38bdf8', '#f472b6', '#ef4444', '#000000', '#ffffff']);
export const TEXT_SIZES = Object.freeze([24, 32, 44]);
export const defaultToolColor = tool => tool === 'highlight' ? COLORS[0] : COLORS[4];
export function toolPreferences(value = {}) {
  const tool = TOOLS.includes(value.tool) ? value.tool : 'pointer';
  const colors = Object.fromEntries(TOOLS.map(name => [name, COLORS.includes(value.colors?.[name]) ? value.colors[name] : defaultToolColor(name)]));
  return { tool, colors, ink: colors[tool], marker: colors.highlight, textSize: TEXT_SIZES.includes(value.textSize) ? value.textSize : 24 };
}
export const ANNOTATION_VIEWBOX = Object.freeze({ width: 1600, height: 900 });
export const ANNOTATION_LIMITS = Object.freeze({ items: 5000, pointsPerItem: 10000, totalPoints: 100000, textLength: 2000, historySteps: 20, historyPoints: 500000 });
// Bound transmitted documents and the memory used by local undo snapshots.
const { items: MAX_ITEMS, pointsPerItem: MAX_POINTS, totalPoints: MAX_TOTAL_POINTS, historySteps: MAX_HISTORY } = ANNOTATION_LIMITS;
const DRAWING = new Set(TOOLS.filter(tool => tool !== 'pointer' && tool !== 'eraser'));
const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
export function normalizeDocument(items) {
  if (!Array.isArray(items)) return [];
  let total = 0;
  return items.slice(0, MAX_ITEMS).flatMap(item => {
    if (!item || !DRAWING.has(item.type) || !COLORS.includes(item.color) || !Array.isArray(item.points) || !item.points.length || item.points.length > MAX_POINTS || total + item.points.length > MAX_TOTAL_POINTS || !item.points.every(point)) return [];
    if (item.type !== 'pen' && item.type !== 'highlight' && item.points.length !== (item.type === 'text' ? 1 : 2)) return [];
    if (item.type === 'text' && (typeof item.text !== 'string' || !item.text.trim() || item.text.length > ANNOTATION_LIMITS.textLength || item.size !== undefined && !TEXT_SIZES.includes(item.size))) return [];
    total += item.points.length;
    return [{type: item.type, color: item.color, points: item.points.map(({x, y}) => ({x, y})), ...(item.type === 'text' ? {text: item.text, ...(item.size !== undefined ? {size:item.size} : {})} : {})}];
  });
}
export function createAnnotationState(initial = []) {
  let document = normalizeDocument(initial);
  let history = [];
  const copy = () => normalizeDocument(document);
  const save = () => { history.push(copy()); if (history.length > MAX_HISTORY) history.shift(); };
  return {
    get: copy,
    replace(items) { document = normalizeDocument(items); history = []; },
    add(item) { const valid = normalizeDocument([item]); if (!valid.length || document.length >= MAX_ITEMS || document.reduce((n, entry) => n + entry.points.length, 0) + valid[0].points.length > MAX_TOTAL_POINTS) return false; save(); document.push(valid[0]); return true; },
    remove(index) { if (!Number.isInteger(index) || index < 0 || index >= document.length) return false; save(); document.splice(index, 1); return true; },
    clear() { if (!document.length) return false; save(); document = []; return true; },
    undo() { if (!history.length) return false; document = history.pop(); return true; }
  };
}
