// Geometry for labels in blocks with named signal pins.
export function dynamicLabelLayout(params, layout) {
  const base = layout(params);
  const W = Math.max(base.W, 20 * (Number(params.cols) || 5));
  const H = Math.max(base.H, 20 * (Number(params.rows) || 2));
  const dy = (H - base.H) / 2;
  return {W, H, ports: base.ports.map(q => ({...q, offset: {
    x: q.offset.x === base.W ? W : q.offset.x, y: q.offset.y + dy
  }}))};
}

export function fitDynamicLabel(params, text, metrics) {
  if (!String(text ?? '').trim()) return params;
  if (!metrics || !Number.isFinite(metrics.width) || !Number.isFinite(metrics.height))
    throw new RangeError('Não foi possível medir o texto.');
  // Reserve space on each side for pin names and leads.
  const width = Math.ceil((metrics.width + 112) / 20);
  const rows = Math.ceil((metrics.height + 20) / 20);
  if (width > 20 || rows > 24) throw new RangeError('O texto excede o tamanho máximo do bloco.');
  return {...params, cols: Math.max(5, Number(params.cols) || 5, width),
    rows: Math.max(2, Number(params.rows) || 2, rows)};
}
