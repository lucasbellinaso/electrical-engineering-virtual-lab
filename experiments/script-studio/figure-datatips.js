// Métadados por ponto: apresentação compartilhada pelo hover e pelas anotações fixas.
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function dataTipText(trace, index) {
  return (trace?.dataTips || []).map((d) => {
    const v = d.values[index];
    if (v === undefined) return '';
    const value = typeof v === 'number' ? Number.isFinite(v) ? String(Number(v.toPrecision(6))) : Number.isNaN(v) ? 'undefined' : v > 0 ? 'Inf' : '-Inf' : v;
    return `${escape(d.label)}: ${escape(value)}${typeof v === 'number' && Number.isFinite(v) && d.unit ? ' ' + escape(d.unit) : ''}`;
  }).filter(Boolean).join('<br>');
}
