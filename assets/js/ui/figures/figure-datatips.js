// Métadados por ponto: apresentação compartilhada pelo hover e pelas anotações fixas.
import { escapeHtml as escape } from '../../util.js?v=1.1.183';
export function dataTipText(trace, index) {
  return (trace?.dataTips || []).map((d) => {
    const v = d.values[index];
    if (v === undefined) return '';
    const value = typeof v === 'number' ? Number.isFinite(v) ? String(Number(v.toPrecision(6))) : Number.isNaN(v) ? 'undefined' : v > 0 ? 'Inf' : '-Inf' : v;
    return `${escape(d.label)}: ${escape(value)}${typeof v === 'number' && Number.isFinite(v) && d.unit ? ' ' + escape(d.unit) : ''}`;
  }).filter(Boolean).join('<br>');
}
