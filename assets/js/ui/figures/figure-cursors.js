// Figuras · medidor de dois cursores (A e B) sobre as curvas. Lógica pura, sem DOM nem Plotly (testada em Node).
// Um cursor é um ponto de uma curva: { id: 'A'|'B', axes, trace, name, x, y, side } com x e y em valores dos dados (não em pixels).
// Este módulo acha amostras, move cursores ao longo da curva, reamostra após nova simulação, monta as linhas da leitura
// (A, B, ΔT, ΔY, 1/ΔT; Δf e razão em eixo de frequência; Δx e Δy nos demais) e as camadas do Plotly (linhas, marcadores, caixa de leitura).
// Sinais: todas as diferenças são B − A. Plano: planos/plano-cursores-medidor.md (etapa 1).

/** Séries em que o cursor não se aplica (barras, contornos e polares não têm "ponto sobre a curva" em x e y). */
export const NO_CURSOR_KINDS = Object.freeze(['bar', 'contour', 'polar']);
export const CURSOR_IDS = Object.freeze(['A', 'B']);

const fin = Number.isFinite;

/** Nome mostrado da série (o mesmo que o gráfico usa quando ela não tem nome). */
export const traceName = (t, k) => (t && t.name) || `data${k + 1}`;

/** A série aceita cursor? */
export const cursorTrace = (t) => !!t && !NO_CURSOR_KINDS.includes(t.kind) && Array.isArray(t.x) && Array.isArray(t.y);

/** A figura tem alguma série com a qual os cursores funcionam (eixos cartesianos)? */
export const cursorsApplicable = (spec) => !!spec && Array.isArray(spec.axes) && spec.axes.some((a) => !a.polar && !a.dim3 && (a.traces || []).some(cursorTrace));

/** Índice da amostra finita com x mais próximo de `x`, ou -1. Vale para x não monotônico (curvas XY): varre todos os pontos. */
export function nearestIndexByX(xs, ys, x) {
  let best = -1; let bd = Infinity;
  for (let i = 0; i < xs.length; i++) {
    if (!fin(xs[i]) || !fin(ys[i])) continue;
    const d = Math.abs(xs[i] - x);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** Anda `delta` amostras finitas a partir de `index` (para a direita se positivo), parando nas pontas. Devolve o novo índice, ou -1 sem amostras. */
export function stepIndex(xs, ys, index, delta) {
  if (index < 0) return -1;
  const dir = delta < 0 ? -1 : 1; let left = Math.abs(delta); let i = index;
  while (left > 0) {
    let j = i + dir;
    while (j >= 0 && j < xs.length && !(fin(xs[j]) && fin(ys[j]))) j += dir;
    if (j < 0 || j >= xs.length) break;
    i = j; left -= 1;
  }
  return i;
}

/** Cursor a partir de um ponto de série ({axes, trace, x, y, side}) e da especificação da figura. */
export function makeCursor(id, hit, spec) {
  const t = spec.axes[hit.axes]?.traces[hit.trace];
  return { id, axes: hit.axes, trace: hit.trace, name: traceName(t, hit.trace), x: hit.x, y: hit.y, side: hit.side === 'right' ? 'right' : 'left' };
}
const seriesOf = (cursor, spec) => { const t = spec.axes[cursor.axes]?.traces[cursor.trace]; return cursorTrace(t) ? t : null; };

/** Move o cursor para a amostra da sua curva com x mais próximo de `x` (arraste). Devolve o novo cursor, ou o mesmo se a série sumiu. */
export function moveToX(cursor, spec, x) {
  const t = seriesOf(cursor, spec); if (!t || !fin(x)) return cursor;
  const i = nearestIndexByX(t.x, t.y, x);
  return i < 0 ? cursor : { ...cursor, x: t.x[i], y: t.y[i] };
}
/** Move o cursor `delta` amostras ao longo da curva (teclado). */
export function moveBySamples(cursor, spec, delta) {
  const t = seriesOf(cursor, spec); if (!t) return cursor;
  const i0 = nearestIndexByX(t.x, t.y, cursor.x); const i = stepIndex(t.x, t.y, i0, delta);
  return i < 0 ? cursor : { ...cursor, x: t.x[i], y: t.y[i] };
}

/**
 * Depois de uma nova especificação (nova simulação): cada cursor fica no mesmo X, na curva de mesmo nome do mesmo conjunto de eixos,
 * com Y reamostrado. Cursores cuja curva sumiu saem em `lost`. Se a nova figura tem eixos 2-D diferentes, os cursores correspondentes somem.
 */
export function resampleCursors(cursors, spec) {
  const kept = []; const lost = [];
  for (const c of cursors) {
    const ax = spec.axes[c.axes];
    const k = ax ? ax.traces.findIndex((t, j) => cursorTrace(t) && traceName(t, j) === c.name && (t.yside === 'right' ? 'right' : 'left') === c.side) : -1;
    if (k < 0) { lost.push(c.id); continue; }
    const t = ax.traces[k]; const i = nearestIndexByX(t.x, t.y, c.x);
    if (i < 0) { lost.push(c.id); continue; }
    kept.push({ ...c, trace: k, x: t.x[i], y: t.y[i] });
  }
  return { cursors: kept, lost };
}

// ---- formatação ------------------------------------------------------------------------------------------------------------------
const PREFIXES = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'], [1e-15, 'f']];
const SI_UNITS = new Set(['s', 'Hz', 'V', 'A', 'W', 'Ω', 'ohm', 'F', 'H', 'S', 'J', 'C', 'T', 'VA', 'var', 'Wb', 'N', 'm']);

/** Número com prefixo SI quando a unidade é do SI (2.5 ms, 400 Hz, -6.3 V; ponto decimal em todos os idiomas, docs/I18N.md); outras unidades (dB, °, %) ficam sem prefixo. Sem unidade: só o número. */
export function formatQuantity(v, unit = '', locale = 'en', digits = 5) {
  if (!fin(v)) return '—';
  const nf = (n) => new Intl.NumberFormat('en', { maximumSignificantDigits: digits, useGrouping: false }).format(n);
  if (v === 0) return unit ? `0 ${unit}` : '0';
  if (!SI_UNITS.has(unit)) return unit ? `${nf(v)} ${unit}` : nf(v);
  const a = Math.abs(v);
  const [scale, p] = PREFIXES.find(([s]) => a >= s * 0.9999999) || PREFIXES[PREFIXES.length - 1];
  return `${nf(v / scale)} ${p}${unit}`;
}

/** Unidade do Y tirada do último parêntese do rótulo ('V (V)' → 'V'); vazio se não houver, ou se o rótulo for LaTeX. */
export function unitFromLabel(label) {
  if (typeof label !== 'string' || /[$\\]/.test(label)) return '';
  const m = /\(([^()]{1,8})\)\s*$/.exec(label.trim());
  return m ? m[1].trim() : '';
}

const yInfo = (spec, c) => {
  const ax = spec.axes[c.axes] || {};
  const right = c.side === 'right' && ax.yright;
  return { unit: unitFromLabel(right ? ax.yright.ylabel : ax.ylabel), scale: right ? ax.yright.yscale : ax.yscale };
};

/**
 * Linhas da leitura. `L` traz os rótulos traduzidos: {t, f, x, y, dT, dY, invDT, dF, dX, ratio, decades, octaves, slope}.
 * Eixo X em segundos: A, B, ΔT, ΔY, 1/ΔT. Em Hz: Δf (e razão, décadas e oitavas se o eixo é log). Outros: Δx, Δy e inclinação.
 * Y em escala log: ΔY vira razão. Devolve { lines: string[], rows: [{key, text}] }.
 */
export function readout(spec, cursors, L, locale = 'en') {
  const rows = [];
  if (!cursors.length) return { lines: [], rows };
  const ax = spec.axes[cursors[0].axes] || {};
  const xunit = ax.xunit || unitFromLabel(ax.xlabel); const xlog = ax.xscale === 'log';
  const xl = xunit === 's' ? L.t : xunit === 'Hz' ? L.f : L.x;
  const q = (v, u) => formatQuantity(v, u, locale);
  const multi = (spec.axes[cursors[0].axes]?.traces || []).filter(cursorTrace).length > 1;
  const show = multi || cursors.some((c) => c.trace !== cursors[0].trace);
  for (const c of cursors) {
    const yi = yInfo(spec, c);
    rows.push({ key: c.id, text: `${c.id}${show ? ` (${c.name})` : ''}: ${xl} = ${q(c.x, xunit)}, ${L.y} = ${q(c.y, yi.unit)}` });
  }
  if (cursors.length === 2) {
    const [a, b] = cursors; const yi = yInfo(spec, b);
    const dx = b.x - a.x; const dy = b.y - a.y;
    const sign = (v, u) => (dx < 0 && v === dx ? `${q(v, u)} (|${q(Math.abs(v), u)}|)` : q(v, u));
    if (xunit === 's' && !xlog) {
      rows.push({ key: 'dT', text: `${L.dT} = ${sign(dx, 's')}` });
    } else if (xunit === 'Hz') {
      rows.push({ key: 'dF', text: `${L.dF} = ${sign(dx, 'Hz')}` });
      if (xlog && a.x > 0 && b.x > 0) {
        const r = b.x / a.x;
        rows.push({ key: 'ratio', text: `${L.ratio} = ${new Intl.NumberFormat('en', { maximumSignificantDigits: 5 }).format(r)}` });
        rows.push({ key: 'decades', text: `${L.decades} = ${new Intl.NumberFormat('en', { maximumSignificantDigits: 4 }).format(Math.log10(r))}` });
        rows.push({ key: 'octaves', text: `${L.octaves} = ${new Intl.NumberFormat('en', { maximumSignificantDigits: 4 }).format(Math.log2(r))}` });
      }
    } else rows.push({ key: 'dX', text: `${L.dX} = ${sign(dx, xunit)}` });
    if (yi.scale === 'log' && a.y > 0 && b.y > 0) rows.push({ key: 'dY', text: `${L.dY}: ${L.ratio} = ${new Intl.NumberFormat('en', { maximumSignificantDigits: 5 }).format(b.y / a.y)}` });
    else rows.push({ key: 'dY', text: `${L.dY} = ${q(dy, yi.unit)}` });
    if (xunit === 's' && !xlog) rows.push({ key: 'invDT', text: `${L.invDT} = ${dx === 0 ? '—' : q(1 / Math.abs(dx), 'Hz')}` });
    else if (xunit !== 'Hz') rows.push({ key: 'slope', text: `${L.slope} = ${dx === 0 ? '—' : formatQuantity(dy / dx, '', locale)}` });
  }
  return { lines: rows.map((r) => r.text), rows };
}

// ---- camadas do Plotly ---------------------------------------------------------------------------------------------------------
const colorOf = (id, theme) => (id === 'A' ? (theme.dark ? '#f0a050' : '#c2410c') : (theme.dark ? '#82d5b1' : '#0f766e'));
const axisIds = (c) => { const n = c.axes === 0 ? '' : String(c.axes + 1); return { xa: `x${n}`, ya: c.side === 'right' ? `y${17 + c.axes}` : `y${n}`, yd: `y${n}` }; };

/**
 * Linhas verticais (shapes), marcadores (traços) e caixa de leitura (anotação) dos cursores. `text` são as linhas da leitura; `inside` false
 * omite a caixa (no celular a leitura vai numa faixa fora do gráfico). Nomes `cursor:*` para o estilo e o desenho incremental as reconhecerem.
 */
export function cursorLayers(spec, cursors, { theme, text = [], inside = true }) {
  const shapes = []; const traces = []; const annotations = [];
  for (const c of cursors) {
    const ax = spec.axes[c.axes]; if (!ax) continue;
    const { xa, ya, yd } = axisIds(c); const color = colorOf(c.id, theme);
    const xv = ax.xscale === 'log' ? Math.log10(c.x) : c.x;
    shapes.push({ type: 'line', name: `cursor:${c.id}`, xref: xa, yref: `${yd} domain`, x0: xv, x1: xv, y0: 0, y1: 1, line: { color, width: 1.2, dash: 'dot' } });
    traces.push({
      type: 'scatter', mode: 'markers+text', x: [c.x], y: [c.y], text: [c.id], textposition: 'top center', xaxis: xa, yaxis: ya, hoverinfo: 'skip', showlegend: false, cliponaxis: false,
      marker: { size: 10, color, symbol: 'circle', line: { color: theme.paper, width: 2 } }, textfont: { color, size: 13 }, meta: { cursor: c.id },
    });
  }
  if (inside && text.length && cursors.length) {
    const { xa, yd } = axisIds(cursors[0]);
    annotations.push({
      name: 'cursor:readout', xref: `${xa} domain`, yref: `${yd} domain`, x: 0.99, y: 0.98, xanchor: 'right', yanchor: 'top', showarrow: false, align: 'left',
      text: text.join('<br>'), bgcolor: theme.paper, opacity: 0.92, bordercolor: theme.muted, borderwidth: 1, borderpad: 4, font: { color: theme.ink, size: 11 },
    });
  }
  return { shapes, traces, annotations };
}
