// Símbolo unifilar (diagrama de uma linha) de um componente FastSim dentro de uma Região SEP. A identidade, os parâmetros e os terminais do
// componente não mudam: só o corpo desenhado. Os fios de ligação saem dos mesmos pinos e vão até o corpo. Formas sem texto traduzível;
// as letras (M, SM) são símbolos de engenharia, iguais em pt-BR, en e es.
const NS = 'http://www.w3.org/2000/svg';
const node = (doc, tag, attrs, text) => { const n = doc.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); if (text !== undefined) n.textContent = text; return n; };

/** Chaves de símbolo de `SEP_CATALOG` (`symbol`) com desenho unifilar. */
export const UNIFILAR_KEYS = Object.freeze(['source', 'machine', 'transformer', 'load']);

const SIDE_OF = (q, W, H) => (q.offset.x <= 0.5 ? 'l' : q.offset.x >= W - 0.5 ? 'r' : q.offset.y <= 0.5 ? 't' : 'b');
const INWARD = {l: [1, 0], r: [-1, 0], t: [0, 1], b: [0, -1]};
const BUS_GAP = 8, SIGNAL_STUB = 10, TICK = 4;
const isPower = (q) => q.domain === 'electrical' && q.kind !== 'signal-in' && q.kind !== 'signal-out';

/**
 * Geometria (pura, sem DOM) das ligações do símbolo unifilar, separando as classes de terminal:
 * - terminais elétricos: os de um mesmo lado viram UMA ligação (fios de fase juntos por um barramento curto a 8 px do pino, como num
 *   diagrama de uma linha) que vai ao corpo; com três ou mais condutores a ligação leva três traços;
 * - eixos mecânicos: haste grossa do pino ao corpo;
 * - sinais (e térmicos): só um toco tracejado para dentro, nunca ligado ao corpo.
 * Devolve `{center, r, segments: [{cls: 'bus'|'lead'|'shaft'|'signal'|'tick', from, to, pin?}]}`; `r` é o raio do corpo.
 */
export function unifilarGeometry({W, H, ports}) {
  const cx = W / 2, cy = H / 2, r = Math.max(10, Math.min(18, Math.min(W, H) * 0.3)), segments = [];
  const power = new Map();
  for (const q of ports) {
    const side = SIDE_OF(q, W, H);
    if (isPower(q) && q.domain === 'electrical' && q.kind === 'electrical') { if (!power.has(side)) power.set(side, []); power.get(side).push(q); continue; }
    if (q.domain === 'mechanical') { segments.push({cls: 'shaft', from: {...q.offset}, to: {x: cx, y: cy}, pin: q.id}); continue; }
    const [dx, dy] = INWARD[side];
    segments.push({cls: 'signal', from: {...q.offset}, to: {x: q.offset.x + dx * SIGNAL_STUB, y: q.offset.y + dy * SIGNAL_STUB}, pin: q.id});
  }
  for (const [side, group] of power) {
    const [dx, dy] = INWARD[side], horizontal = dx !== 0;
    const along = (q) => (horizontal ? q.offset.y : q.offset.x), sorted = [...group].sort((a, b) => along(a) - along(b));
    const mid = (along(sorted[0]) + along(sorted[sorted.length - 1])) / 2;
    if (sorted.length === 1) { segments.push({cls: 'lead', from: {...sorted[0].offset}, to: {x: cx, y: cy}, pin: sorted[0].id}); continue; }
    const at = (v) => (horizontal ? {x: sorted[0].offset.x + dx * BUS_GAP, y: v} : {x: v, y: sorted[0].offset.y + dy * BUS_GAP});
    for (const q of sorted) segments.push({cls: 'bus', from: {...q.offset}, to: at(along(q)), pin: q.id});
    segments.push({cls: 'bus', from: at(along(sorted[0])), to: at(along(sorted[sorted.length - 1]))});
    const from = at(mid), to = {x: cx, y: cy};
    segments.push({cls: 'lead', from, to});
    if (sorted.length >= 3) {   // três traços sobre a ligação: três condutores num só traço
      const len = Math.hypot(to.x - from.x, to.y - from.y) || 1, ux = (to.x - from.x) / len, uy = (to.y - from.y) / len, nx = -uy, ny = ux;
      for (const k of [-1, 0, 1]) { const px = from.x + ux * (len * 0.35 + k * 3), py = from.y + uy * (len * 0.35 + k * 3); segments.push({cls: 'tick', from: {x: px - nx * TICK + ux * 2, y: py - ny * TICK + uy * 2}, to: {x: px + nx * TICK - ux * 2, y: py + ny * TICK - uy * 2}}); }
    }
  }
  return {center: {x: cx, y: cy}, r, segments};
}

/** Desenha o corpo unifilar `key` em `g` (ver `unifilarGeometry`). `label` é a letra da máquina (M ou SM). */
export function appendUnifilar(g, doc, {key, W, H, ports, label = ''}) {
  const {center: {x: cx, y: cy}, r, segments} = unifilarGeometry({W, H, ports});
  g.setAttribute('data-unifilar', key);
  for (const sg of segments) g.appendChild(node(doc, 'path', {d: `M${sg.from.x} ${sg.from.y}L${sg.to.x} ${sg.to.y}`, fill: 'none', class: `fs-uni-${sg.cls}`, ...(sg.pin ? {'data-uni-pin': sg.pin} : {})}));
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
    else g.appendChild(node(doc, 'path', {d: `M${cx - r * 0.6} ${cy}C${cx - r * 0.3} ${cy - r * 0.7} ${cx - r * 0.1} ${cy - r * 0.7} ${cx} ${cy}S${cx + r * 0.3} ${cy + r * 0.7} ${cx + r * 0.6} ${cy}`, fill: 'none', class: 'fs-uni-wave'}));   // fonte: senoide
  }
  return g;
}
