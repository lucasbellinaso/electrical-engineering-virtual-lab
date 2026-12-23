// Persistent canvas graphics use local coordinates within an ordinary editor object.
import {SEP_REGION_TYPE} from './regions.js?v=1.1.183';
export const DRAWING_KINDS = Object.freeze(['pen', 'highlight', 'line', 'arrow', 'box', 'circle', 'image']);
export const MAX_DRAWING_POINTS = 1_000;
export const DRAWING_TYPE = 'drawing';
export const DRAWING_NOTE_TYPE = 'note';
export const isDrawingType = (type) => type === DRAWING_TYPE || type === DRAWING_NOTE_TYPE || type === SEP_REGION_TYPE;   // gráficos persistentes do Canvas: fora da netlist e dos motores

export const DRAWING_FONT_FAMILIES = Object.freeze(['system-ui', 'Arial', 'Times New Roman', 'Georgia', 'Courier New', 'Verdana']);
export const ARROW_END_STYLES = Object.freeze(['none', 'open', 'closed', 'dot']);
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_DATA_URL_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64;
export const MAX_IMAGE_DIMENSION = 16384;
/** Local raster only. Never accept SVG, remote resources, HTML or URL-encoded payloads. */
export function isRasterDataURL(value) {
  if (typeof value !== 'string' || value.length > MAX_IMAGE_DATA_URL_LENGTH) return false;
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;
  const bytes = match[2].length / 4 * 3 - (match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0);
  return bytes > 0 && bytes <= MAX_IMAGE_BYTES;
}

const MAX_COORD = 10_000_000;
export function readDrawingPoints(value) {
  if (typeof value !== 'string' || value.length > 64 * MAX_DRAWING_POINTS) return null;
  try {
    const points = JSON.parse(value);
    if (!Array.isArray(points) || points.length < 1 || points.length > MAX_DRAWING_POINTS ||
        !points.every((p) => p && Object.keys(p).length === 2 && Number.isFinite(p.x) && Number.isFinite(p.y) &&
          Math.abs(p.x) <= MAX_COORD && Math.abs(p.y) <= MAX_COORD)) return null;
    return points;
  } catch { return null; }
}

const color = (s) => /^#[0-9a-f]{6}$/i.test(s);
const groupId = {type: 'string', default: '', hidden: true, since: true, validate: (s) => /^[A-Za-z0-9_-]{0,128}$/.test(s)};
const CANVAS_DRAWING_PARAMS = {
  groupId,
  kind: {type: 'enum', options: DRAWING_KINDS, default: 'line', hidden: true},
  points: {type: 'string', default: '[{"x":0,"y":0},{"x":40,"y":20}]', hidden: true, validate: (s) => readDrawingPoints(s) !== null},
  src: {type: 'string', default: '', hidden: true, since: true, validate: (s) => s === '' || isRasterDataURL(s)},
  x: {type: 'number', min: -MAX_COORD, max: MAX_COORD, default: 0, since: true, hidden: true},
  y: {type: 'number', min: -MAX_COORD, max: MAX_COORD, default: 0, since: true, hidden: true},
  width: {type: 'number', min: 1, max: MAX_IMAGE_DIMENSION, default: 160, since: true},
  height: {type: 'number', min: 1, max: MAX_IMAGE_DIMENSION, default: 120, since: true},
  color: {type: 'string', default: '#2563eb', validate: (s) => s === 'currentColor' || color(s)},   // currentColor: the ink of the theme (the symbol view; docs/FAST-SIM.md)
  fill: {type: 'string', default: 'none', validate: (s) => s === 'none' || color(s)},
  opacity: {type: 'number', min: 0, max: 1, default: 1},
  strokeWidth: {type: 'number', min: 1, max: 32, default: 3},
  strokeStyle: {type: 'enum', options: ['solid', 'dashed', 'dotted', 'none'], default: 'solid'},
  arrowStart: {type: 'enum', options: ARROW_END_STYLES, default: 'none', since: true},
  arrowEnd: {type: 'enum', options: ARROW_END_STYLES, default: 'open', since: true},
  cornerRadius: {type: 'number', min: 0, max: 256, default: 8, since: true},
  behind: {type: 'boolean', default: false},
};

export const canvasDrawingDescriptor = Object.freeze({
  prefix: 'DRW', label: 'Drawing', drawing: true, hiddenByDefault: true, status: 'annotation',
  ports: [], params: CANVAS_DRAWING_PARAMS,
});

export const canvasNoteDescriptor = Object.freeze({
  prefix: 'TXT', label: 'Text', annotation: true, hiddenByDefault: true, status: 'annotation',
  ports: [], params: {groupId, behind: {type:'boolean', default:false, hidden:true, since:true}, text: {type: 'string', default: 'Text'}, size: {type: 'number', min: 8, max: 96, default: 16},
    color: {type: 'string', default: 'currentColor', since: true, validate: (s) => s === 'currentColor' || color(s)},
    fontFamily: {type: 'enum', options: DRAWING_FONT_FAMILIES, default: 'system-ui', since: true},
    width: {type: 'number', min: 0, max: MAX_IMAGE_DIMENSION, default: 0, since: true},
    bold: {type: 'boolean', default: false, since: true},
    italic: {type: 'boolean', default: false, since: true},
    underline: {type: 'boolean', default: false, since: true},
    align: {type: 'enum', options: ['left', 'center', 'right', 'justify'], default: 'left', since: true}},
});
