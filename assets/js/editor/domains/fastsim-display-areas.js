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
