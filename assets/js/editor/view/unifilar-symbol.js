// Símbolo unifilar (diagrama de uma linha) de um componente FastSim dentro de uma Região SEP. A identidade, os parâmetros e os terminais do
// componente não mudam: só o corpo desenhado. Os fios de ligação saem dos mesmos pinos e vão até o corpo. Formas sem texto traduzível;
// as letras (M, SM) são símbolos de engenharia, iguais em pt-BR, en e es.
const NS = 'http://www.w3.org/2000/svg';
const node = (doc, tag, attrs, text) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); if (text !== undefined) n.textContent = text; return n; };

/** Chaves de símbolo de `SEP_CATALOG` (`symbol`) com desenho unifilar. */
export const UNIFILAR_KEYS = Object.freeze(['source', 'machine', 'transformer', 'load']);

/**
 * Desenha o corpo unifilar `key` em `g`, na caixa W×H do símbolo, ligando cada porto `ports[i].offset` ao centro.
 * `label` é a letra da máquina (M ou SM).
 */
export function appendUnifilar(g, doc, {key, W, H, ports, label = ''}) {
  const cx = W / 2, cy = H / 2, r = Math.max(10, Math.min(18, Math.min(W, H) * 0.3));
  g.setAttribute('data-unifilar', key);
  const leads = ports.map((q) => `M${q.offset.x} ${q.offset.y}L${cx} ${cy}`).join('');
  g.appendChild(node(doc, 'path', {d: leads, fill: 'none', class: 'fs-uni-lead'}));
  const body = {class: 'fs-uni-body'};
  if (key === 'transformer') {
    const dx = r * 0.55;
    g.appendChild(node(doc, 'circle', {cx: cx - dx, cy, r, ...body}));
    g.appendChild(node(doc, 'circle', {cx: cx + dx, cy, r, ...body}));
  } else if (key === 'load') {
    const s = r * 0.9;
    g.appendChild(node(doc, 'path', {d: `M${cx - s} ${cy - s * 0.7}H${cx + s}L${cx} ${cy + s}Z`, ...body}));
  } else {
    g.appendChild(node(doc, 'circle', {cx, cy, r, ...body}));
    if (key === 'machine') g.appendChild(node(doc, 'text', {x: cx, y: cy + 4, 'text-anchor': 'middle', 'font-size': label.length > 1 ? 10 : 13, 'font-weight': 600, class: 'fs-uni-text'}, label || 'M'));
    else g.appendChild(node(doc, 'path', {d: `M${cx - r * 0.6} ${cy}C${cx - r * 0.3} ${cy - r * 0.7} ${cx - r * 0.1} ${cy - r * 0.7} ${cx} ${cy}S${cx + r * 0.3} ${cy + r * 0.7} ${cx + r * 0.6} ${cy}`, fill: 'none', class: 'fs-uni-wave'}));   // fonte: senóide
  }
  return g;
}
