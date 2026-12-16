// Conservative space estimates for single-line labels of TF and SS boxes.
// Mathematical typesetting is asynchronous in the browser, so these estimates
// use source length and fraction/root count. They can overestimate space for
// TeX commands and cannot precisely predict arbitrary nested expressions.
// The renderer retains the minimum font size. Box dimensions remain on the
// existing 20 px grid and are bounded by the block's supported size.
export function labelBoxParams(type, params, label, metrics) {
  if (!['tf', 'ss'].includes(type) || !String(label ?? '').trim()) return params;
  const text = String(label).trim();
  const cols = Number(params.cols ?? (type === 'ss' ? 8 : 4));
  const rows = Number(params.rows ?? (type === 'ss' ? 3 : 2));
  // At 8 px, allow one em per character and additional room for the box border.
  // Math source can contain commands; keep the estimate conservative.
  if (!metrics || !Number.isFinite(metrics.width) || !Number.isFinite(metrics.height)) throw new RangeError('Não foi possível medir o texto do bloco.');
  const width = metrics.width + 32;
  const height = metrics.height + 20;
  if (width > 400 || height > 240) throw new RangeError('O texto excede o tamanho máximo do bloco. Encurte o texto.');
  return {...params,
    cols: Math.min(20, Math.max(Number.isInteger(cols) ? cols : 4, Math.ceil(width / 20))),
    rows: Math.min(12, Math.max(Number.isInteger(rows) ? rows : 2, Math.ceil(height / 20)))};
}
