import {figureText,coordinateMath} from '../../assets/js/graphics/figure-text.js';
import {ptToPx} from '../../assets/js/graphics/figure-styles.js';
// Script Studio · renderizador 3-D próprio (SVG), parte pura e sem DOM (testável em Node). Substitui o Plotly 3-D, que usa WebGL/regl e
// gera código com `new Function` (exigiria `unsafe-eval`, proibido pela CSP e por AGENTS.md). Contrato da especificação: docs/SCRIPT-EXECUTION.md
// ("Figuras 3-D"). A parte com DOM (SVG vivo, interação, tooltip) está em figure-3d.js.
//
// Projeção ORTOGRÁFICA como a do MATLAB. view(az, el): a câmera fica na direção d = (sen az cos el, -cos az cos el, sen el) a partir do centro
// da caixa (az = 0, el = 0: câmera no eixo -y, x para a direita, z para cima; az positivo gira a câmera no sentido anti-horário visto de cima);
// vetores da tela: r = (cos az, sen az, 0) (direita) e u = (-sen az sen el, cos az sen el, cos el) (para cima). Padrão az = -37,5, el = 30;
// view(2) = az 0, el 90. Os dados são normalizados para a caixa [-b/2, b/2]³ (b = 1 em cada eixo, ou proporcional aos intervalos com 'axis equal').
//
// Ordem de pintura (algoritmo do pintor): faces, trechos de linha e pontos entram numa lista única ordenada pela profundidade do centro
// (chave numérica em Float64Array, ordenação nativa). Limitações documentadas: faces que se interpenetram ou superfícies enormes sobrepostas
// podem ter ordem errada (o centro da face decide, não o pixel); linhas viram trechos de até 16 segmentos (o tracejado reinicia em cada trecho);
// pontos fora dos limites (xlim/ylim/zlim) são omitidos, sem recorte parcial de segmentos.
import { traceColor, DEFAULT_THEME } from './figures-plot.js';
import { COLORMAP_NAMES, colormapColor, colormapTable } from './colormaps.js';

export const DEFAULT_VIEW = Object.freeze({ az: -37.5, el: 30 });
export const ZOOM_RANGE = Object.freeze([0.25, 12]);
const SEG_CHUNK = 16; // segmentos por trecho de linha
const ID_BITS = 2097152; // 2^21: identificadores de primitivas por chave de ordenação
const DEPTH_LEVELS = 1073741823; // 2^30 - 1

// ---- utilidades ---------------------------------------------------------------------------------------

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const isHex = (c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);
/** Cor segura para atributos SVG (a especificação pode vir de outra janela): só #rrggbb. */
export const safeColor = (c, fallback = '#000000') => (isHex(c) ? c.toLowerCase() : fallback);
export function esc(s) { return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
const defaultFmt = (v) => String(Number(Number(v).toPrecision(6)));

/** Tema padrão se faltar (nunca falha por um tema incompleto). */
const themeOf = (t) => ({ ...DEFAULT_THEME, ...(t || {}) });
const themed = (c, th) => (th.dark && c === '#000000' ? th.ink : th.dark && c === '#ffffff' ? th.paper : c);

// ---- mapas de cores: fonte única em colormaps.js (compartilhada com o 2-D) ---------------------------------------
export { COLORMAP_NAMES, colormapColor, colormapTable };

// ---- limites e marcas ----------------------------------------------------------------------------------

/** Passo "redondo" (1, 2 ou 5 × 10^k) para cerca de `target` intervalos. */
export function niceStep(range, target = 5) {
  const raw = range / target;
  const e = 10 ** Math.floor(Math.log10(raw));
  const m = raw / e;
  return (m < 1.5 ? 1 : m < 3.2 ? 2 : m < 7.5 ? 5 : 10) * e;
}
const tidy = (v) => Number(v.toPrecision(12));

/** Menor passo redondo (1, 2, 5 × 10^k) com no máximo `maxN` intervalos entre as marcas (limites arredondados, ou exatos se !round). */
function pickStep(lo, hi, maxN, round) {
  const range = hi - lo;
  let e = 10 ** Math.floor(Math.log10(range / maxN)) / 10;
  for (let guard = 0; guard < 40; guard++, e *= 10) {
    for (const m of [1, 2, 5]) {
      const step = m * e;
      const n = round ? Math.ceil(hi / step - 1e-9) - Math.floor(lo / step + 1e-9) : Math.floor(range / step + 1e-9);
      if (n <= maxN) return step;
    }
  }
  return range;
}

/**
 * Marcas de [lo, hi]. `round` (automático, como o MATLAB) arredonda os limites para múltiplos do passo; sem `round` os limites ficam
 * exatos (xlim manual, axis tight) e só as marcas dentro deles são devolvidas. Intervalo vazio ganha uma folga.
 */
export function niceTicks(lo, hi, { target = 5, round = true } = {}) {
  if (!(Number.isFinite(lo) && Number.isFinite(hi))) { lo = 0; hi = 1; }
  if (hi < lo) [lo, hi] = [hi, lo];
  if (!(hi > lo)) { const d = Math.abs(lo) > 0 ? Math.abs(lo) * 0.5 : 1; lo -= d; hi += d; }
  const step = pickStep(lo, hi, target + 1, round);
  const nlo = round ? tidy(Math.floor(lo / step + 1e-9) * step) : lo;
  const nhi = round ? tidy(Math.ceil(hi / step - 1e-9) * step) : hi;
  const ticks = [];
  for (let k = Math.ceil(nlo / step - 1e-9); k <= Math.floor(nhi / step + 1e-9) && ticks.length < 50; k++) ticks.push(tidy(k * step));
  return { lo: nlo, hi: nhi, ticks, step };
}

/** Extremos finitos dos dados de cada eixo ([0, 1] se não houver dado). */
export function dataExtent(ax) {
  const out = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
  for (const t of ax.traces || []) {
    for (const k of ['x', 'y', 'z']) {
      const a = t[k]; const e = out[k];
      if (!a) continue;
      for (let i = 0; i < a.length; i++) { const v = a[i]; if (Number.isFinite(v)) { if (v < e[0]) e[0] = v; if (v > e[1]) e[1] = v; } }
    }
  }
  for (const k of ['x', 'y', 'z']) if (!(out[k][0] <= out[k][1])) out[k] = [0, 1];
  return out;
}

/** Limites efetivos e marcas de cada eixo: xlim/ylim/zlim do script > axis tight (dados exatos) > automático (arredondado). */
export function axisLimits(ax) {
  const ext = dataExtent(ax);
  const out = {};
  for (const k of ['x', 'y', 'z']) {
    const manual = ax[`${k}lim`];
    if (Array.isArray(manual) && manual.length === 2 && manual[0] < manual[1]) out[k] = niceTicks(manual[0], manual[1], { round: false });
    else if (ax.tight) out[k] = niceTicks(ext[k][0], ext[k][1], { round: false });
    else out[k] = niceTicks(ext[k][0], ext[k][1], { round: true });
  }
  return out;
}

/** Intervalo da escala de cores (surf/mesh: C ou Z; scatter3 com cor por valor: cvals); null se nada usa o mapa. */
export function colorRange(ax) {
  let lo = Infinity; let hi = -Infinity;
  for (const t of ax.traces || []) {
    let a = null;
    if (t.kind === 'surf' || t.kind === 'mesh') a = t.cvals || t.z;
    else if (t.kind === 'scatter3' && t.cvals) a = t.cvals;
    if (!a) continue;
    for (let i = 0; i < a.length; i++) { const v = a[i]; if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  }
  if (!(lo <= hi)) return null;
  if (lo === hi) { lo -= 0.5; hi += 0.5; }
  return [lo, hi];
}

// ---- câmera e projeção -----------------------------------------------------------------------------------

/** Vista efetiva {az, el, zoom}: câmera do usuário > view() do script > padrão. */
export function viewOf(ax, cam) {
  const v = (cam && Number.isFinite(cam.az) && Number.isFinite(cam.el) ? cam : null) || ax.view || DEFAULT_VIEW;
  return { az: v.az, el: clamp(v.el, -90, 90), zoom: clamp(cam && Number.isFinite(cam.zoom) ? cam.zoom : 1, ZOOM_RANGE[0], ZOOM_RANGE[1]) };
}

/** Base da câmera: r (direita), u (cima) e d (do centro para a câmera); maior profundidade = mais perto. */
export function cameraBasis(az, el) {
  const a = (az * Math.PI) / 180; const e = (el * Math.PI) / 180;
  const sa = Math.sin(a); const ca = Math.cos(a); const se = Math.sin(e); const ce = Math.cos(e);
  return { r: [ca, sa, 0], u: [-sa * se, ca * se, ce], d: [sa * ce, -ca * ce, se] };
}

/** Dimensões da caixa: 1 × 1 × 1 ou proporcionais aos intervalos (axis equal). */
export function boxDims(lim, equal) {
  if (!equal) return [1, 1, 1];
  const rg = ['x', 'y', 'z'].map((k) => lim[k].hi - lim[k].lo);
  const m = Math.max(...rg);
  return rg.map((v) => Math.max(0.05, v / m));
}

/**
 * Projetor ortográfico. `area` = {x, y, w, h} (pixels) onde a caixa projetada é ajustada (escala uniforme, centrada) vezes `zoom`.
 * `project(nx, ny, nz)` recebe coordenadas normalizadas (caixa) e devolve [X, Y, profundidade] em pixels (Y para baixo).
 */
export function makeProjector({ az, el, box, area, zoom = 1 }) {
  const { r, u, d } = cameraBasis(az, el);
  let minx = Infinity; let maxx = -Infinity; let miny = Infinity; let maxy = -Infinity; let mind = Infinity; let maxd = -Infinity;
  for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
    const p = [sx * box[0], sy * box[1], sz * box[2]];
    const X = r[0] * p[0] + r[1] * p[1] + r[2] * p[2]; const Y = u[0] * p[0] + u[1] * p[1] + u[2] * p[2]; const D = d[0] * p[0] + d[1] * p[1] + d[2] * p[2];
    minx = Math.min(minx, X); maxx = Math.max(maxx, X); miny = Math.min(miny, Y); maxy = Math.max(maxy, Y); mind = Math.min(mind, D); maxd = Math.max(maxd, D);
  }
  const ew = Math.max(maxx - minx, 1e-9); const eh = Math.max(maxy - miny, 1e-9);
  const scale = Math.max(1, Math.min(area.w / ew, area.h / eh)) * zoom;
  const cx = area.x + area.w / 2; const cy = area.y + area.h / 2; const mx = (minx + maxx) / 2; const my = (miny + maxy) / 2;
  const project = (nx, ny, nz) => [
    cx + (r[0] * nx + r[1] * ny + r[2] * nz - mx) * scale,
    cy - (u[0] * nx + u[1] * ny + u[2] * nz - my) * scale,
    d[0] * nx + d[1] * ny + d[2] * nz,
  ];
  return { project, scale, basis: { r, u, d }, depth: [mind - 1e-6, maxd + 1e-6], center: [cx, cy] };
}

// ---- figura com eixos 3-D --------------------------------------------------------------------------------

export const hasAxes3d = (spec) => !!spec && Array.isArray(spec.axes) && spec.axes.some((a) => a && a.dim3);
export const allAxes3d = (spec) => hasAxes3d(spec) && spec.axes.every((a) => a && a.dim3);

/** Retângulo (frações da figura, y de baixo para cima) de uma célula de subplot, com o mesmo espaçamento do Plotly (figures-plot.js). */
export function cellFractions(c) {
  const padX = c.n > 1 ? 0.08 : 0; const padY = c.m > 1 ? 0.12 : 0;
  const x0 = c.c0 / c.n + (c.c0 > 0 ? padX / 2 : 0); const x1 = (c.c1 + 1) / c.n - (c.c1 < c.n - 1 ? padX / 2 : 0);
  const y1 = 1 - c.r0 / c.m - (c.r0 > 0 ? padY / 2 : 0); const y0 = 1 - (c.r1 + 1) / c.m + (c.r1 < c.m - 1 ? padY / 2 : 0);
  return { x0, x1, y0, y1 };
}

// ---- marcadores ------------------------------------------------------------------------------------------

const OPEN_MARKERS = new Set(['+', 'x', '*']);
/** Caminho SVG do marcador `m` centrado em (x, y) com raio r (p e h saem como círculos). */
export function markerPath(m, x, y, r) {
  const X = r1(x); const Y = r1(y); const R = r1(r) || 0.5;
  switch (m) {
    case 's': return `M${r1(X - R)} ${r1(Y - R)}h${r1(2 * R)}v${r1(2 * R)}h${r1(-2 * R)}z`;
    case 'd': return `M${X} ${r1(Y - R)}L${r1(X + R)} ${Y}L${X} ${r1(Y + R)}L${r1(X - R)} ${Y}z`;
    case '^': return `M${X} ${r1(Y - R)}L${r1(X + R)} ${r1(Y + R)}L${r1(X - R)} ${r1(Y + R)}z`;
    case 'v': return `M${X} ${r1(Y + R)}L${r1(X + R)} ${r1(Y - R)}L${r1(X - R)} ${r1(Y - R)}z`;
    case '>': return `M${r1(X + R)} ${Y}L${r1(X - R)} ${r1(Y - R)}L${r1(X - R)} ${r1(Y + R)}z`;
    case '<': return `M${r1(X - R)} ${Y}L${r1(X + R)} ${r1(Y - R)}L${r1(X + R)} ${r1(Y + R)}z`;
    case '+': return `M${r1(X - R)} ${Y}h${r1(2 * R)}M${X} ${r1(Y - R)}v${r1(2 * R)}`;
    case 'x': return `M${r1(X - R)} ${r1(Y - R)}l${r1(2 * R)} ${r1(2 * R)}M${r1(X - R)} ${r1(Y + R)}l${r1(2 * R)} ${r1(-2 * R)}`;
    case '*': return `M${r1(X - R)} ${Y}h${r1(2 * R)}M${X} ${r1(Y - R)}v${r1(2 * R)}M${r1(X - R)} ${r1(Y - R)}l${r1(2 * R)} ${r1(2 * R)}M${r1(X - R)} ${r1(Y + R)}l${r1(2 * R)} ${r1(-2 * R)}`;
    default: return `M${r1(X - R)} ${Y}a${R} ${R} 0 1 0 ${r1(2 * R)} 0a${R} ${R} 0 1 0 ${r1(-2 * R)} 0`;
  }
}

const DASH = { '--': '6 3', ':': '1.5 3', '-.': '6 3 1.5 3' };

// ---- cena ------------------------------------------------------------------------------------------------

/**
 * Constrói a cena SVG de UM conjunto de eixos 3-D. `o`: {width, height, theme, cam: {az, el, zoom}, fmt, gridOn (bool), legendOn (bool),
 * pins: [{x, y, z}], lod (passo >= 1 para superfícies/linhas enquanto se arrasta), uid, lang}.
 * Devolve {markup, pts, info}: `markup` é o conteúdo do <svg> (sem o elemento externo); `pts` guarda os vértices projetados para o datatip
 * ({trace, sx, sy, sd}); `info` traz contagens e a projeção para os testes e o desempenho.
 */
export function buildScene(ax, o) {
  const W = o.width; const H = o.height;
  const th = themeOf(o.theme);
  const fmt = o.fmt || defaultFmt;
  const uid = o.uid || 'a';
  const lod = Math.max(1, o.lod || 1);
  const view = viewOf(ax, o.cam);
  const lim = axisLimits(ax);
  const box = boxDims(lim, ax.equal);
  const cr = colorRange(ax);
  const cmap = colormapTable(ax.colormap);
  const hasCbar = !!(ax.colorbar && cr);
  const small = Math.min(W, H) < 260;
  const padAll = small ? 22 : 46;
  const top = (ax.title ? 28 : 8) + (small ? 0 : 6);
  const right = hasCbar ? 74 : 8;
  const area = { x: padAll, y: top + (small ? 2 : 8), w: Math.max(40, W - padAll * 2 - right + 8), h: Math.max(40, H - top - padAll - 6) };
  const P = makeProjector({ az: view.az, el: view.el, box, area, zoom: view.zoom });
  const { project, basis } = P;
  const norm = (v, k) => ((v - lim[k].lo) / (lim[k].hi - lim[k].lo) - 0.5) * box['xyz'.indexOf(k)];
  const out = [];
  const info = { faces: 0, chunks: 0, points: 0, elements: 0, scale: P.scale, view, limits: lim, colorRange: cr, box, area, hasCbar };

  // -- paredes de fundo, grade e arestas da caixa
  const wallSign = { x: basis.d[0] > 0 ? -1 : 1, y: basis.d[1] > 0 ? -1 : 1, z: basis.d[2] > 0 ? -1 : 1 }; // lado oposto ao da câmera
  const h = [box[0] / 2, box[1] / 2, box[2] / 2];
  const tickN = (k) => lim[k].ticks.map((v) => norm(v, k));
  const poly = (pts) => pts.map((p) => { const q = project(p[0], p[1], p[2]); return `${r1(q[0])} ${r1(q[1])}`; }).join('L');
  const seg = (a, b) => `M${poly([a])}L${poly([b])}`;
  const gridOn = o.gridOn !== false;
  const wallFill = th.dark ? 0.35 : 0.22;
  const g1 = [];
  const g2 = [];
  const sx_ = wallSign.x * h[0]; const sy_ = wallSign.y * h[1]; const sz_ = wallSign.z * h[2];
  g1.push(`<path d="M${poly([[sx_, -h[1], -h[2]], [sx_, h[1], -h[2]], [sx_, h[1], h[2]], [sx_, -h[1], h[2]]])}Z" fill="${th.line}" fill-opacity="${wallFill}"/>`);
  g1.push(`<path d="M${poly([[-h[0], sy_, -h[2]], [h[0], sy_, -h[2]], [h[0], sy_, h[2]], [-h[0], sy_, h[2]]])}Z" fill="${th.line}" fill-opacity="${wallFill}"/>`);
  g1.push(`<path d="M${poly([[-h[0], -h[1], sz_], [h[0], -h[1], sz_], [h[0], h[1], sz_], [-h[0], h[1], sz_]])}Z" fill="${th.line}" fill-opacity="${wallFill}"/>`);
  let gd = '';
  if (gridOn) {
    for (const t of tickN('y')) gd += seg([sx_, t, -h[2]], [sx_, t, h[2]]);
    for (const t of tickN('z')) gd += seg([sx_, -h[1], t], [sx_, h[1], t]);
    for (const t of tickN('x')) gd += seg([t, sy_, -h[2]], [t, sy_, h[2]]);
    for (const t of tickN('z')) gd += seg([-h[0], sy_, t], [h[0], sy_, t]);
    for (const t of tickN('x')) gd += seg([t, -h[1], sz_], [t, h[1], sz_]);
    for (const t of tickN('y')) gd += seg([-h[0], t, sz_], [h[0], t, sz_]);
    g2.push(`<path d="${gd}" fill="none" stroke="${th.muted}" stroke-opacity="0.45" stroke-width="0.8"/>`);
  }
  // 9 arestas das paredes de fundo
  const E = [];
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    if (a === wallSign.y || b === wallSign.z) E.push([[-h[0], a * h[1], b * h[2]], [h[0], a * h[1], b * h[2]]]);
  }
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    if (a === wallSign.x || b === wallSign.z) E.push([[a * h[0], -h[1], b * h[2]], [a * h[0], h[1], b * h[2]]]);
  }
  for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    if (a === wallSign.x || b === wallSign.y) E.push([[a * h[0], b * h[1], -h[2]], [a * h[0], b * h[1], h[2]]]);
  }
  g2.push(`<path d="${E.map(([a, b]) => seg(a, b)).join('')}" fill="none" stroke="${th.muted}" stroke-width="1"/>`);
  out.push(`<g>${g1.join('')}${g2.join('')}</g>`);

  // -- primitivas dos dados
  const trs = ax.traces || [];
  const pts = [];
  const meta = []; // por série: dados preparados
  let total = 0;
  let anyDense = false;
  const lo = [lim.x.lo, lim.y.lo, lim.z.lo]; const hi = [lim.x.hi, lim.y.hi, lim.z.hi];
  const eps = 1e-9;
  const inside = (v, k) => v >= lo[k] - eps * Math.abs(hi[k] - lo[k]) && v <= hi[k] + eps * Math.abs(hi[k] - lo[k]);
  for (let ti = 0; ti < trs.length; ti++) {
    const t = trs[ti];
    const n = t.x ? t.x.length : 0;
    const sx = new Float64Array(n); const sy = new Float64Array(n); const sd = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const x = t.x[i]; const y = t.y[i]; const z = t.z[i];
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && inside(x, 0) && inside(y, 1) && inside(z, 2)) {
        const q = project(norm(x, 'x'), norm(y, 'y'), norm(z, 'z'));
        sx[i] = q[0]; sy[i] = q[1]; sd[i] = q[2];
      } else { sx[i] = NaN; sy[i] = NaN; sd[i] = NaN; }
    }
    pts.push({ trace: ti, sx, sy, sd });
    const m = { t, n, sx, sy, sd, kind: 0, a: 0, b: 0, first: total };
    if (t.kind === 'surf' || t.kind === 'mesh') {
      const idx = (len) => { const out2 = []; for (let i = 0; i < len; i += lod) out2.push(i); if (out2[out2.length - 1] !== len - 1) out2.push(len - 1); return out2; };
      m.kind = 1; m.ri = idx(t.rows); m.ci = idx(t.cols);
      m.count = (m.ri.length - 1) * (m.ci.length - 1);
      m.cellPx = Math.min(area.w, area.h) / Math.max(m.ri.length - 1, m.ci.length - 1, 1) * 0.8;
      // modo denso (muitas faces ou células de poucos pixels): sem bordas, coordenadas inteiras e shape-rendering crispEdges (sem emendas
      // de antialiasing); o texto das coordenadas é calculado uma vez por vértice (cada vértice entra em até 4 faces)
      m.dense = t.edgeColor !== 'flat' && (m.count > 6000 || m.cellPx < 3.2);
      m.X = new Array(n); m.Y = new Array(n);
      for (let i = 0; i < n; i++) { if (sx[i] === sx[i]) { m.X[i] = String(m.dense ? Math.round(sx[i]) : r1(sx[i])); m.Y[i] = String(m.dense ? Math.round(sy[i]) : r1(sy[i])); } }
      if (m.dense) anyDense = true;
    } else {
      const hasLine = t.kind === 'line3' && t.lineStyle !== 'none';
      const hasMark = t.kind === 'scatter3' || (t.kind === 'line3' && t.marker !== 'none');
      m.kind = 2; m.hasLine = hasLine; m.hasMark = hasMark;
      m.step = Math.max(1, lod > 1 && n > 4000 ? lod : 1);
      m.chunks = hasLine ? Math.ceil(Math.max(0, n - 1) / (SEG_CHUNK * m.step)) : 0;
      m.mpts = hasMark ? Math.ceil(n / m.step) : 0;
      m.count = m.chunks + m.mpts;
    }
    total += m.count;
    meta.push(m);
  }
  // tabelas de primitivas e ordenação
  const nPrim = Math.min(total, ID_BITS - 1);
  const keys = new Float64Array(nPrim);
  const pT = new Int32Array(nPrim); const pA = new Int32Array(nPrim); const pB = new Int32Array(nPrim);
  const [dmin, dmax] = P.depth; const dspan = Math.max(dmax - dmin, 1e-9);
  let np = 0;
  const addPrim = (ti, a, b, depth) => {
    if (np >= nPrim || !Number.isFinite(depth)) return;
    const q = Math.floor(((depth - dmin) / dspan) * DEPTH_LEVELS);
    keys[np] = clamp(q, 0, DEPTH_LEVELS) * ID_BITS + np;
    pT[np] = ti; pA[np] = a; pB[np] = b; np++;
  };
  for (let ti = 0; ti < meta.length; ti++) {
    const m = meta[ti];
    const { t, sd } = m;
    if (m.kind === 1) {
      const { ri, ci } = m; const cols = t.cols;
      for (let a = 0; a < ri.length - 1; a++) {
        for (let b = 0; b < ci.length - 1; b++) {
          const i00 = ri[a] * cols + ci[b]; const i01 = ri[a] * cols + ci[b + 1]; const i11 = ri[a + 1] * cols + ci[b + 1]; const i10 = ri[a + 1] * cols + ci[b];
          const d = (sd[i00] + sd[i01] + sd[i11] + sd[i10]) / 4;
          if (d === d) addPrim(ti, a, b, d); // NaN em qualquer vértice: sem face
        }
      }
    } else {
      const stepSeg = SEG_CHUNK * m.step;
      for (let c = 0; c < m.chunks; c++) {
        const i0 = c * stepSeg; const i1 = Math.min(m.n - 1, i0 + stepSeg);
        let s = 0; let k = 0;
        for (let i = i0; i <= i1; i += m.step) { if (sd[i] === sd[i]) { s += sd[i]; k++; } }
        if (k) addPrim(ti, 0, c, s / k);
      }
      for (let p = 0; p < m.mpts; p++) { const i = p * m.step; if (sd[i] === sd[i]) addPrim(ti, 1, i, sd[i]); }
    }
  }
  const order = keys.subarray(0, np).sort();

  // -- emissão em ordem de fundo para frente, juntando primitivas vizinhas de mesmo estilo
  const data = [];
  let curKey = ''; let curD = []; let curAttr = '';
  const flush = () => { if (curD.length) { data.push(`<path d="${curD.join('')}"${curAttr}/>`); info.elements++; } curD = []; curKey = ''; };
  const cIndex = (v) => (cr ? clamp(Math.round(((v - cr[0]) / (cr[1] - cr[0])) * 255), 0, 255) : 0);
  const colorOf = (t) => safeColor(themed(traceColor(t, th), th), th.ink);
  for (let q = 0; q < order.length; q++) {
    const id = order[q] % ID_BITS;
    const ti = pT[id]; const m = meta[ti]; const t = m.t; const { sx, sy } = m;
    if (m.kind === 1) {
      const cols = t.cols; const a = pA[id]; const b = pB[id];
      const i00 = m.ri[a] * cols + m.ci[b]; const i01 = m.ri[a] * cols + m.ci[b + 1]; const i11 = m.ri[a + 1] * cols + m.ci[b + 1]; const i10 = m.ri[a + 1] * cols + m.ci[b];
      const src = t.cvals || t.z;
      const v = (src[i00] + src[i01] + src[i11] + src[i10]) / 4;
      if (!Number.isFinite(v)) continue;
      const ci = cIndex(v);
      const flat = cmap[ci];
      const fc = t.faceColor === 'none' ? 'none' : t.faceColor === 'background' ? th.paper : t.faceColor === 'flat' || !t.faceColor ? flat : safeColor(themed(t.faceColor, th), flat);
      const sc = t.edgeColor === 'flat' ? flat : t.edgeColor === 'none' || !t.edgeColor ? (fc === 'none' ? 'none' : fc) : safeColor(themed(t.edgeColor, th), th.ink);
      let sw = t.lineWidth || 0.5;
      if (t.edgeColor === 'none' && fc !== 'none') sw = 0.6; // cobre as emendas de antialiasing
      else if (t.edgeColor === 'flat' && t.kind === 'mesh') sw = Math.max(sw, 1);
      if (m.dense) {
        const key = `${ti}|D|${fc}`;
        if (key !== curKey) {
          flush(); curKey = key;
          curAttr = ` fill="${fc}"${t.faceAlpha < 1 ? ` fill-opacity="${t.faceAlpha}"` : ''}`;
        }
        const X = m.X; const Y = m.Y;
        curD.push(`M${X[i00]} ${Y[i00]}L${X[i01]} ${Y[i01]}L${X[i11]} ${Y[i11]}L${X[i10]} ${Y[i10]}Z`);
        info.faces++;
        continue;
      }
      const key = `${ti}|${fc}|${sc}`;
      if (key !== curKey) {
        flush(); curKey = key;
        const op = t.faceAlpha < 1 ? ` fill-opacity="${t.faceAlpha}" stroke-opacity="${t.faceAlpha}"` : '';
        curAttr = ` fill="${fc}" stroke="${sc}" stroke-width="${sw}" stroke-linejoin="round"${op}`;
      }
      const X = m.X; const Y = m.Y;
      curD.push(`M${X[i00]} ${Y[i00]}L${X[i01]} ${Y[i01]}L${X[i11]} ${Y[i11]}L${X[i10]} ${Y[i10]}Z`);
      info.faces++;
    } else if (pA[id] === 0) { // trecho de linha
      const stepSeg = SEG_CHUNK * m.step; const c = pB[id];
      const i0 = c * stepSeg; const i1 = Math.min(m.n - 1, i0 + stepSeg);
      const key = `${ti}|L`;
      if (key !== curKey) {
        flush(); curKey = key;
        const dash = DASH[t.lineStyle] ? ` stroke-dasharray="${DASH[t.lineStyle]}"` : '';
        curAttr = ` fill="none" stroke="${colorOf(t)}" stroke-width="${t.lineWidth * 1.5}" stroke-linecap="round" stroke-linejoin="round" shape-rendering="auto"${dash}`;
      }
      let pen = false; let d = '';
      for (let i = i0; i <= i1; i += m.step) {
        if (sx[i] !== sx[i]) { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${r1(sx[i])} ${r1(sy[i])}`; pen = true;
      }
      curD.push(d); info.chunks++;
    } else { // marcador
      const i = pB[id];
      let fill = 'none'; let stroke;
      let base = colorOf(t);
      if (t.cvals) base = cmap[cIndex(t.cvals[i])];
      else if (t.crgb) base = safeColor(t.crgb[i], base);
      const face = t.markerFace && t.markerFace !== 'none' ? (t.markerFace === 'auto' ? base : safeColor(themed(t.markerFace, th), base)) : null;
      const edge = t.markerEdge && t.markerEdge !== 'none' ? (t.markerEdge === 'auto' ? base : safeColor(themed(t.markerEdge, th), base)) : base;
      const filled = face !== null || (t.kind === 'scatter3' && t.filled);
      if (!OPEN_MARKERS.has(t.marker) && filled) fill = face || base;
      stroke = OPEN_MARKERS.has(t.marker) ? base : edge;
      const key = `${ti}|M|${fill}|${stroke}`;
      if (key !== curKey) { flush(); curKey = key; curAttr = ` fill="${fill}" stroke="${stroke}" stroke-width="1.2" shape-rendering="auto"`; }
      const rad = (t.sizes ? t.sizes[i] : t.markerSize) / 2;
      curD.push(markerPath(t.marker === 'none' ? 'o' : t.marker, sx[i], sy[i], t.marker === '.' ? Math.max(1.5, rad * 0.6) : rad));
      info.points++;
    }
  }
  flush();
  out.push(`<g${anyDense ? ' shape-rendering="crispEdges"' : ''}>${data.join('')}</g>`);

  // -- eixos: marcas, números e rótulos nas arestas do contorno
  const proj = (nx, ny, nz) => project(nx, ny, nz);
  const center = P.center;
  const decor = [];
  const edgesOf = (axis) => { // as 4 arestas paralelas ao eixo `axis` (0, 1, 2)
    const res = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      const p0 = [0, 0, 0]; const p1 = [0, 0, 0];
      const others = [0, 1, 2].filter((k) => k !== axis);
      p0[axis] = -h[axis]; p1[axis] = h[axis];
      p0[others[0]] = p1[others[0]] = a * h[others[0]]; p0[others[1]] = p1[others[1]] = b * h[others[1]];
      const A = proj(p0[0], p0[1], p0[2]); const B = proj(p1[0], p1[1], p1[2]);
      res.push({ p0, p1, A, B, mid: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] });
    }
    return res;
  };
  const best = (list, cmp) => list.reduce((acc, e) => (acc === null || cmp(e, acc) < 0 ? e : acc), null);
  const lowest = (e, f) => (Math.abs(e.mid[1] - f.mid[1]) > 1 ? f.mid[1] - e.mid[1] : e.mid[0] - f.mid[0]); // mais baixo; empate: mais à esquerda
  const leftmost = (e, f) => (Math.abs(e.mid[0] - f.mid[0]) > 1 ? e.mid[0] - f.mid[0] : e.mid[1] - f.mid[1]);
  const chosen = [best(edgesOf(0), lowest), best(edgesOf(1), lowest), best(edgesOf(2), leftmost)];
  const names = [(ax.xlabelDisplay?figureText(ax.xlabelDisplay,'latex'):figureText(ax.xlabel,ax.xlabelMode)),(ax.ylabelDisplay?figureText(ax.ylabelDisplay,'latex'):figureText(ax.ylabel,ax.ylabelMode)),(ax.zlabelDisplay?figureText(ax.zlabelDisplay,'latex'):figureText(ax.zlabel,ax.zlabelMode))];
  const fsz = th.scientific?ptToPx(th.scientific.tickPt):small ? 10 : 12;
  const font = `font-family="${esc(th.scientific?.fontFamily??'system-ui, sans-serif')}" font-size="${fsz}" fill="${th.ink}"`;
  const textAt = (x, y, s, anchor, extra = '') => `<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" ${font}${extra}>${esc(s)}</text>`;
  const anchorOf = (nx) => (nx > 0.35 ? 'start' : nx < -0.35 ? 'end' : 'middle');
  ['x', 'y', 'z'].forEach((k, ai) => {
    const e = chosen[ai];
    const dir = [e.mid[0] - center[0], e.mid[1] - center[1]];
    const len = Math.hypot(dir[0], dir[1]) || 1;
    // direção para fora: afastamento do centro, preferindo a perpendicular à aresta
    let ox = dir[0] / len; let oy = dir[1] / len;
    const ex = e.B[0] - e.A[0]; const ey = e.B[1] - e.A[1]; const el = Math.hypot(ex, ey) || 1;
    if (ai < 2 && el > 1e-6) { // x e y: afasta na normal da aresta, do lado oposto ao centro
      let nx = -ey / el; let ny = ex / el;
      if (nx * dir[0] + ny * dir[1] < 0) { nx = -nx; ny = -ny; }
      ox = nx; oy = ny;
    }
    const tn = lim[k].ticks;
    const tl = [];
    let tk = '';
    for (const v of tn) {
      const pos = [0, 0, 0]; pos[ai] = norm(v, k);
      const p = [e.p0[0], e.p0[1], e.p0[2]]; p[ai] = pos[ai];
      const q = proj(p[0], p[1], p[2]);
      tk += `M${r1(q[0])} ${r1(q[1])}L${r1(q[0] + ox * 5)} ${r1(q[1] + oy * 5)}`;
      tl.push(textAt(q[0] + ox * 9, q[1] + oy * 9 + fsz * 0.35 + oy * 3, fmt(v), anchorOf(ox)));
    }
    decor.push(`<path d="${tk}" fill="none" stroke="${th.ink}" stroke-width="1"/>`, ...tl);
    const lab = names[ai];
    if (lab) {
      const off = ai === 2 ? (small ? 30 : 44) : (small ? 24 : 34);
      const lx = e.mid[0] + ox * off; const ly = e.mid[1] + oy * off;
      let rot = 0;
      if (ai === 2) rot = -90;
      else { rot = (Math.atan2(ey, ex) * 180) / Math.PI; if (rot > 90) rot -= 180; if (rot < -90) rot += 180; }
      decor.push(`<text x="${r1(lx)}" y="${r1(ly)}" text-anchor="middle" ${font} font-weight="600" transform="rotate(${r1(rot)} ${r1(lx)} ${r1(ly)})">${esc(lab)}</text>`);
    }
  });
  out.push(`<g>${decor.join('')}</g>`);

  // -- título, barra de cores, legenda, datatips fixos
  const over = [];
  if (ax.title) over.push(`<text x="${r1(W / 2)}" y="${small ? 14 : 20}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="${small ? 12 : 14}" font-weight="600" fill="${th.ink}">${esc(figureText(ax.title,ax.titleMode))}</text>`);
  if (hasCbar) {
    const bx = W - 62; const by = top + 10; const bh = Math.max(60, Math.min(H - top - 40, area.h * 0.9)); const bw = 14;
    const stops = Array.from({ length: 9 }, (_, i) => `<stop offset="${i / 8}" stop-color="${cmap[Math.round((i / 8) * 255)]}"/>`).join('');
    over.push(`<defs><linearGradient id="cb${esc(uid)}" x1="0" y1="1" x2="0" y2="0">${stops}</linearGradient></defs>`);
    over.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${r1(bh)}" fill="url(#cb${esc(uid)})" stroke="${th.muted}" stroke-width="1"/>`);
    const ct = niceTicks(cr[0], cr[1], { target: 5, round: false });
    let tk = '';
    for (const v of ct.ticks) {
      const y = by + bh - ((v - cr[0]) / (cr[1] - cr[0])) * bh;
      tk += `M${bx + bw} ${r1(y)}l4 0`;
      over.push(textAt(bx + bw + 7, y + fsz * 0.35, fmt(v), 'start'));
    }
    over.push(`<path d="${tk}" fill="none" stroke="${th.ink}" stroke-width="1"/>`);
  }
  const legendOn = o.legendOn !== undefined ? o.legendOn : !!(ax.legend && ax.legend.show);
  const named = trs.map((t, i) => ({ t, i })).filter(({ t }) => t.name);
  if (legendOn && named.length) {
    const rows = named.map(({ t }) => ({ name: t.name, t }));
    const lw = Math.min(W * 0.6, 34 + Math.max(...rows.map((r) => r.name.length)) * (fsz * 0.58));
    const lh = rows.length * (fsz + 6) + 8;
    const loc = (ax.legend && ax.legend.location) || 'best';
    const left = /west/.test(loc); const bottom = /south/.test(loc);
    const lx = left ? area.x : Math.max(0, W - right - lw - 6); const ly = bottom ? H - lh - 8 : top + 4;
    const g = [`<rect x="${r1(lx)}" y="${r1(ly)}" width="${r1(lw)}" height="${r1(lh)}" rx="3" fill="${th.paper}" fill-opacity="0.85" stroke="${th.line}"/>`];
    rows.forEach((rw, k) => {
      const yy = ly + 8 + k * (fsz + 6) + fsz * 0.5;
      const col = rw.t.kind === 'surf' || rw.t.kind === 'mesh' ? cmap[170] : colorOf(rw.t);
      if (rw.t.kind === 'scatter3') g.push(`<circle cx="${r1(lx + 15)}" cy="${r1(yy)}" r="3.5" fill="${rw.t.filled ? col : 'none'}" stroke="${col}" stroke-width="1.2"/>`);
      else if (rw.t.kind === 'surf' || rw.t.kind === 'mesh') g.push(`<rect x="${r1(lx + 8)}" y="${r1(yy - 4)}" width="14" height="8" fill="${rw.t.kind === 'mesh' ? th.paper : col}" stroke="${col}" stroke-width="1"/>`);
      else g.push(`<path d="M${r1(lx + 8)} ${r1(yy)}h14" stroke="${col}" stroke-width="${rw.t.lineWidth * 1.5}" fill="none"${DASH[rw.t.lineStyle] ? ` stroke-dasharray="${DASH[rw.t.lineStyle]}"` : ''}/>`);
      g.push(textAt(lx + 28, yy + fsz * 0.35, rw.t.nameDisplay?figureText(rw.t.nameDisplay,'latex'):figureText(rw.name,ax.legend?.textMode??rw.t.nameMode), 'start'));
    });
    over.push(`<g>${g.join('')}</g>`);
  }
  for (const pin of o.pins || []) {
    if (![pin.x, pin.y, pin.z].every(Number.isFinite)) continue;
    const q = project(norm(pin.x, 'x'), norm(pin.y, 'y'), norm(pin.z, 'z'));
    const source=ax.traces[pin.trace]??(ax.traces.length===1?ax.traces[0]:null);
    const label = ['x','y','z'].map(k=>coordinateMath(source,k,k,fmt(pin[k]))).join('  ');
    const w = label.length * fsz * 0.6 + 10;
    const bx2 = clamp(q[0] + 8, 2, Math.max(2, W - w - 2)); const by2 = clamp(q[1] - fsz - 14, 2, Math.max(2, H - fsz - 8));
    over.push(`<g><circle cx="${r1(q[0])}" cy="${r1(q[1])}" r="5" fill="none" stroke="${th.blue}" stroke-width="2"/><path d="M${r1(q[0])} ${r1(q[1])}L${r1(bx2)} ${r1(by2 + fsz)}" stroke="${th.blue}" stroke-width="1"/><rect x="${r1(bx2)}" y="${r1(by2)}" width="${r1(w)}" height="${fsz + 8}" rx="3" fill="${th.paper}" stroke="${th.blue}"/>${textAt(bx2 + 5, by2 + fsz + 1, label, 'start')}</g>`);
  }
  out.push(`<g>${over.join('')}</g>`);
  info.bytes = out.reduce((s, x) => s + x.length, 0);
  return { markup: out.join(''), pts, info, project, norm };
}

/** Vértice mais próximo de (px, py) em pixels, até `tol`; entre os candidatos a até 4 px do melhor, o mais perto da câmera. */
export function nearestVertex(scene, ax, px, py, tol = 14) {
  let bestD = tol * tol; let found = null;
  const cands = [];
  for (const p of scene.pts) {
    const { sx, sy } = p;
    for (let i = 0; i < sx.length; i++) {
      const dx = sx[i] - px; if (dx > tol || dx < -tol) continue;
      const dy = sy[i] - py; if (dy > tol || dy < -tol) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 <= tol * tol) { cands.push({ p, i, d2 }); if (d2 < bestD) bestD = d2; }
    }
  }
  const near = (Math.sqrt(bestD) + 4) ** 2;
  for (const c of cands) {
    if (c.d2 > near) continue;
    if (!found || c.p.sd[c.i] > found.depth) found = { p: c.p, i: c.i, depth: c.p.sd[c.i], d2: c.d2 };
  }
  if (!found) return null;
  const t = ax.traces[found.p.trace];
  return { trace: found.p.trace, index: found.i, x: t.x[found.i], y: t.y[found.i], z: t.z[found.i], sx: found.p.sx[found.i], sy: found.p.sy[found.i], dist: Math.sqrt(found.d2) };
}

/** Texto do datatip. */
export const tipText = (v, fmt = defaultFmt) => `x: ${fmt(v.x)}\ny: ${fmt(v.y)}\nz: ${fmt(v.z)}`;

/** Passo da câmera por teclado e arrasto: novo {az, el, zoom} (az normalizado em (-180, 180], el limitado a ±90). */
export function rotateCamera(cam, dAz, dEl, zoomFactor = 1) {
  const az = cam.az + dAz;
  return { az: ((((az + 180) % 360) + 360) % 360) - 180, el: clamp(cam.el + dEl, -90, 90), zoom: clamp(cam.zoom * zoomFactor, ZOOM_RANGE[0], ZOOM_RANGE[1]) };
}

/** SVG independente (arquivo/PNG): elemento externo com o fundo do tema e o conteúdo da cena (todos os atributos inline). */
export function standaloneSvg(markup, w, h, th) {
  const t = themeOf(th);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${t.paper}"/>${markup}</svg>`;
}

/** Figura inteira: SVGs aninhados por célula (`cells`: [{x, y, w, h, inner}], `inner` = <svg ...>...</svg> ou conteúdo) e o título geral. */
export function composeFigureSvg({ width, height, theme, sgtitle = '', cells }) {
  const t = themeOf(theme);
  const parts = cells.map((c) => `<svg x="${r1(c.x)}" y="${r1(c.y)}" width="${r1(c.w)}" height="${r1(c.h)}" viewBox="0 0 ${r1(c.w)} ${r1(c.h)}" overflow="hidden">${c.inner}</svg>`);
  const title = sgtitle ? `<text x="${r1(width / 2)}" y="22" text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" font-weight="600" fill="${t.ink}">${esc(sgtitle)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${t.paper}"/>${title}${parts.join('')}</svg>`;
}
