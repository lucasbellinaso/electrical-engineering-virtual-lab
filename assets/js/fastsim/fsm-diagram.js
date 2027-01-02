import {parseFsm} from './blocks.js';

/**
 * Diagrama de estados do sequenciador (`fsm`, C7): desenho das MESMAS tabelas do bloco (estados em caixas, transições em setas com prioridade, condição e tempo). Só leitura:
 * a edição continua nas tabelas de texto. Função pura, sem DOM e sem simulação: `fsmGraph` lê e valida as tabelas (com `parseFsm`) e calcula a geometria; `fsmDiagramSvg` a escreve.
 * Os estados ficam num círculo (o inicial é o do topo, marcado por uma seta de entrada); setas de sentidos opostos e transições repetidas entre os mesmos estados se separam por curvatura.
 */
const NAME_PX = 8, OUT_PX = 5.8, LINE_CHARS = 22;   // rough widths of the 13 px bold name and of the 10 px output text
/** Linhas do texto sob o nome: o índice do estado (sempre) e as saídas de Moore, quebradas em linhas de até LINE_CHARS caracteres. */
export function nodeLines(i, outputs) {
  const vals = (outputs ?? []).map((v) => String(+Number(v).toPrecision(6)));
  const lines = [], head = `${i}:`;
  let cur = head;
  for (const v of vals) {
    const add = (cur === head ? ' ' : ', ') + v;
    if (cur.length + add.length > LINE_CHARS && cur !== head) { lines.push(cur + ','); cur = v; } else cur += add;
  }
  lines.push(cur);
  return lines;
}
const nodeSize = (name, lines) => {
  const w = Math.max(name.length * NAME_PX, ...lines.map((l) => l.length * OUT_PX)), h = 16 + 12 * lines.length;   // the text block
  return {rx: Math.max(34, Math.ceil(w / 2 * 1.3 + 8)), ry: Math.max(22, Math.ceil(h / 2 * 1.3 + 4))};
};
/** Texto da condição de uma transição: `c1 & !c2`, `1` (sempre) e, se houver, `after T`. */
export function guardText(tr) {
  const g = tr.lits.map((l) => (l.neg ? '!' : '') + 'c' + l.pin).join(' & ');
  const a = tr.after > 0 ? `after ${tr.after}` : '';
  return [g || (a ? '' : '1'), a].filter(Boolean).join(' ');
}
export function fsmGraph(p, id = 'fsm') {
  const f = parseFsm(p ?? {}, id), n = f.names.length;
  const lines = f.names.map((nm, i) => nodeLines(i, f.outs[i])), sizes = f.names.map((nm, i) => nodeSize(nm, lines[i]));
  const rxs = sizes.map((s) => s.rx), R = n === 1 ? 0 : Math.max(110, 36 * n + Math.max(...rxs) * 1.2);
  const cx = R + Math.max(...rxs) + 60, cy = R + Math.max(...rxs) + 60;
  const nodes = f.names.map((name, i) => {
    const a = n === 1 ? -Math.PI / 2 : -Math.PI / 2 + (2 * Math.PI * i) / n;
    return {i, name, rx: rxs[i], ry: sizes[i].ry, lines: lines[i], x: cx + R * Math.cos(a), y: cy + R * Math.sin(a), angle: a, initial: i === f.init, outputs: f.outs[i], selfLoop: false};
  });
  const edges = [], seen = new Map();
  f.trans.forEach((list, from) => list.forEach((tr, k) => {
    const key = `${from}>${tr.to}`, rank = seen.get(key) ?? 0;
    seen.set(key, rank + 1);
    edges.push({from, to: tr.to, priority: k + 1, label: `${k + 1}. ${guardText(tr)}`, rank, self: from === tr.to});
  }));
  for (const e of edges) if (e.self) nodes[e.from].selfLoop = true;
  for (const nd of nodes) nd.entry = nd.selfLoop ? nd.angle + Math.PI / 2 : nd.angle;   // the entry arrow does not share the side of the self-loop
  for (const e of edges) Object.assign(e, edgeGeometry(e, nodes, cx, cy));
  // tight bounds: the boxes, the entry arrow and the labels (about 5 px per character), plus a margin
  const xs = [], ys = [];
  for (const nd of nodes) { xs.push(nd.x - nd.rx, nd.x + nd.rx); ys.push(nd.y - nd.ry, nd.y + nd.ry); if (nd.initial) { const ox = Math.cos(nd.entry), oy = Math.sin(nd.entry), d = 1 / Math.sqrt((ox / nd.rx) ** 2 + (oy / nd.ry) ** 2); xs.push(nd.x + ox * (d + 32)); ys.push(nd.y + oy * (d + 32)); } }
  for (const e of edges) { const half = 2.7 * e.label.length + 4; xs.push(e.labelX - half, e.labelX + half); ys.push(e.labelY - 10, e.labelY + 6); }
  const x0 = Math.floor(Math.min(...xs) - 14), y0 = Math.floor(Math.min(...ys) - 14);
  return {nodes, edges, x0, y0, width: Math.ceil(Math.max(...xs) + 14 - x0), height: Math.ceil(Math.max(...ys) + 14 - y0), names: f.names, nout: f.nout};
}
// point on the boundary of the ellipse of `node`, in the direction of (tx, ty)
const boundary = (node, tx, ty) => {
  const dx = tx - node.x, dy = ty - node.y, k = 1 / Math.sqrt((dx / node.rx) ** 2 + (dy / node.ry) ** 2 || 1);
  return {x: node.x + dx * k, y: node.y + dy * k};
};
function edgeGeometry(e, nodes, cx, cy) {
  const A = nodes[e.from], B = nodes[e.to];
  if (e.self) {
    const a = A.angle, ox = Math.cos(a), oy = Math.sin(a), tx = -oy, ty = ox, up = 34 + 14 * e.rank, spread = 18 + 4 * e.rank;
    const p0 = {x: A.x + ox * A.ry * 0.8 + tx * spread * 0.4, y: A.y + oy * A.ry * 0.8 + ty * spread * 0.4}, p1 = {x: A.x + ox * A.ry * 0.8 - tx * spread * 0.4, y: A.y + oy * A.ry * 0.8 - ty * spread * 0.4};
    const c0 = {x: p0.x + ox * up + tx * spread, y: p0.y + oy * up + ty * spread}, c1 = {x: p1.x + ox * up - tx * spread, y: p1.y + oy * up - ty * spread};
    const s = boundary(A, p0.x, p0.y), t = boundary(A, p1.x, p1.y);
    return {path: `M${f1(s.x)} ${f1(s.y)}C${f1(c0.x)} ${f1(c0.y)} ${f1(c1.x)} ${f1(c1.y)} ${f1(t.x)} ${f1(t.y)}`, labelX: A.x + ox * (A.ry + up + 10), labelY: A.y + oy * (A.ry + up + 10), arrow: {x: t.x, y: t.y}};
  }
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  const bend = 26 + 22 * e.rank, cxp = mx + nx * bend, cyp = my + ny * bend;
  const s = boundary(A, cxp, cyp), t = boundary(B, cxp, cyp);
  return {path: `M${f1(s.x)} ${f1(s.y)}Q${f1(cxp)} ${f1(cyp)} ${f1(t.x)} ${f1(t.y)}`, labelX: 0.25 * s.x + 0.5 * cxp + 0.25 * t.x, labelY: 0.25 * s.y + 0.5 * cyp + 0.25 * t.y, arrow: {x: t.x, y: t.y}};
}
const f1 = (v) => Math.round(v * 10) / 10;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Marcação SVG (sem <svg> externo) do grafo: caixas dos estados, setas com rótulo `prioridade. condição` e, sob o nome, o índice e as saídas de Moore do estado. */
export function fsmDiagramSvg(g, uid = 'fsm') {
  const mk = `${uid}-arrow`;
  const out = [`<defs><marker id="${mk}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>`];
  for (const e of g.edges) {
    out.push(`<path d="${e.path}" fill="none" stroke="currentColor" stroke-width="1.4" marker-end="url(#${mk})" data-from="${esc(g.names[e.from])}" data-to="${esc(g.names[e.to])}"/>`);
    out.push(`<text x="${f1(e.labelX)}" y="${f1(e.labelY)}" text-anchor="middle" font-size="11" fill="currentColor" stroke="var(--eev-bg, #fff)" stroke-width="3" paint-order="stroke">${esc(e.label)}</text>`);
  }
  for (const n of g.nodes) {
    const total = n.lines.length, top = n.y - (total * 12) / 2 + 2;   // name line, then the index / outputs lines
    out.push(`<g data-state="${esc(n.name)}"><ellipse cx="${f1(n.x)}" cy="${f1(n.y)}" rx="${n.rx}" ry="${n.ry}" fill="var(--eev-bg, #fff)" stroke="currentColor" stroke-width="${n.initial ? 2.6 : 1.4}"/>`
      + `<text x="${f1(n.x)}" y="${f1(top)}" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor" data-name="1">${esc(n.name)}</text>`
      + n.lines.map((l, k) => `<text x="${f1(n.x)}" y="${f1(top + 13 + 12 * k)}" text-anchor="middle" font-size="10" fill="currentColor" data-out="1">${esc(l)}</text>`).join('') + '</g>');
    if (n.initial) {
      const ox = Math.cos(n.entry), oy = Math.sin(n.entry), d = 1 / Math.sqrt((ox / n.rx) ** 2 + (oy / n.ry) ** 2), x1 = n.x + ox * (d + 2), y1 = n.y + oy * (d + 2);
      out.push(`<path d="M${f1(n.x + ox * (d + 30))} ${f1(n.y + oy * (d + 30))}L${f1(x1)} ${f1(y1)}" stroke="currentColor" stroke-width="1.6" fill="none" marker-end="url(#${mk})" data-initial="${esc(n.name)}"/>`);
    }
  }
  return out.join('');
}
