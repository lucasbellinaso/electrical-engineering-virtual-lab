/** Interior regions clear of symbol outlines and port labels, in SVG units. */
export const GAIN_MAX_LABEL_WIDTH = 368;
export function gainBoxSize(params = {}) {
  const cells = (value, fallback, min, max) => Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max ? Number(value) : fallback;
  return params.symbolStyle === 'square'
    ? {W: 20 * cells(params.cols, 3, 3, 20), H: 20 * cells(params.rows, 2, 2, 12)}
    : {W: 60, H: 40};
}
export function gainDisplayArea(params = {}) {
  const {W, H} = gainBoxSize(params);
  return params.symbolStyle === 'square'
    ? {x: W / 2, y: H / 2, width: W - 32, height: H - 8}
    : {x: 23, y: 20, width: 22, height: 14};
}

export function fitGainDisplay(params, text, metrics) {
  if (!String(text ?? '').trim()) return params;
  if (params.symbolStyle !== 'square') return fitFixedDisplayArea(params, text, metrics, gainDisplayArea(params));
  if (!metrics || !Number.isFinite(metrics.width) || !Number.isFinite(metrics.height))
    throw new RangeError('Não foi possível medir o texto.');
  const cols = Math.max(3, Number(params.cols) || 3, Math.ceil((metrics.width + 32) / 20));
  const rows = Math.max(2, Number(params.rows) || 2, Math.ceil((metrics.height + 8) / 20));
  if (cols > 20 || rows > 12) throw new RangeError('O texto excede o tamanho máximo do bloco. Encurte o texto.');
  return {...params, cols, rows};
}

export function subDisplayArea(spec) {
  const sideWidth = side => Math.max(12, ...spec.ports.filter(q => q.side === side)
    .map(q => 13 + Math.min(5, String(q.label ?? q.id).length) * 5));
  const left = sideWidth('l'), right = sideWidth('r');
  const top = spec.ports.some(q => q.side === 't') ? 16 : 8;
  const bottom = spec.ports.some(q => q.side === 'b') ? 16 : 8;
  return {x: (left + spec.W - right) / 2, y: (top + spec.H - bottom) / 2,
    width: Math.max(1, spec.W - left - right), height: Math.max(1, spec.H - top - bottom)};
}

/** Validate measured text against a fixed interior without changing any ports. */
export function fitFixedDisplayArea(params, text, metrics, area) {
  if (!String(text ?? '').trim()) return params;
  if (!metrics || !Number.isFinite(metrics.width) || !Number.isFinite(metrics.height))
    throw new RangeError('Não foi possível medir o texto.');
  if (metrics.width > area.width || metrics.height > area.height)
    throw new RangeError('O texto excede a área interna do bloco. Encurte o texto.');
  return params;
}

/** Allocate private visual parameter names without shadowing model parameters. */
export function subSizeKeys(params, ports = []) {
  const unique = name => { while (Object.prototype.hasOwnProperty.call(params, name) || ports.includes(name)) name += '_'; return name; };
  return {cols: unique('symbolCols'), rows: unique('symbolRows')};
}
export function sizedSubSpec(all, params = {}) {
  const spec = all.shown ? {...all, ports: all.shown(params)} : all;   // the ports this instance has (submodel.js deriveSubSpec)
  const keys = spec.sizeKeys;
  if (!keys) return spec;
  const maxW = Math.max(400, spec.W), maxH = Math.max(240, spec.H);
  const cells = (v, limit) => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= limit ? Number(v) : 0;
  const W = Math.max(spec.W, 20 * cells(params[keys.cols], Math.floor(maxW / 20)));
  const H = Math.max(spec.H, 20 * cells(params[keys.rows], Math.floor(maxH / 20)));
  return {...spec, W, H, ports: spec.ports.map(q => ({...q, offset: {
    x: q.offset.x + (q.side === 'r' ? W - spec.W : 0),
    y: q.offset.y + (q.side === 'b' ? H - spec.H : 0)
  }}))};
}
export function subDisplayMaxWidth(spec) {
  const area = subDisplayArea(spec);
  return Math.max(area.width, 400 - (spec.W - area.width));
}
export function fitSubDisplay(spec, params, text, metrics) {
  if (!String(text ?? '').trim()) return params;
  if (!metrics || !Number.isFinite(metrics.width) || !Number.isFinite(metrics.height))
    throw new RangeError('Não foi possível medir o texto.');
  const current = sizedSubSpec(spec, params), area = subDisplayArea(current);
  const cols = Math.max(Math.ceil(current.W / 20), Math.ceil((metrics.width + current.W - area.width) / 20));
  const rows = Math.max(Math.ceil(current.H / 20), Math.ceil((metrics.height + current.H - area.height) / 20));
  if (cols * 20 > Math.max(400, spec.W) || rows * 20 > Math.max(240, spec.H))
    throw new RangeError('O texto excede o tamanho máximo do bloco. Encurte o texto.');
  if (cols * 20 === current.W && rows * 20 === current.H) return params;
  return {...params, [spec.sizeKeys.cols]: cols, [spec.sizeKeys.rows]: rows};
}
