// EEVL Scripts · painel Figuras: especificação de figura (runtime, figures.js) -> dados e layout do Plotly. Sem DOM (testável em Node).
// Só traços SVG (scatter e bar): nada de WebGL. Contrato da especificação: docs/SCRIPT-EXECUTION.md ("Figuras").

import {figureText,coordinateMath} from '../../graphics/figure-text.js';
export {engineeringAxis} from '../../graphics/engineering-axis.js';
import {plotlyStyle,ptToPx} from '../../graphics/figure-styles.js';
import {scientificStyle,figureTheme,styledAxes} from './figure-style-adapter.js';
import { dataTipText } from './figure-datatips.js';
import { VIRIDIS_COLORS, colormapScale } from './colormaps.js';
import { cursorLayers } from './figure-cursors.js';

/** Ordem padrão de cores (documentada em docs/SCRIPT-EXECUTION.md): azul, laranja, verde, vermelho do site, mais roxo, ocre e ciano. */
export const PALETTES = Object.freeze({
  light: Object.freeze(['#1264a2', '#e8710a', '#25765c', '#b3261e', '#7b4fa3', '#8a5a00', '#2a8a9b']),
  dark: Object.freeze(['#78beee', '#f0a050', '#82d5b1', '#ff9a92', '#c4a2e8', '#f0c060', '#7fd0dc']),
});

const DASH = { '-': 'solid', '--': 'dash', ':': 'dot', '-.': 'dashdot' };
const SYMBOL = { o: 'circle', '+': 'cross-thin', '*': 'asterisk', '.': 'circle', x: 'x-thin', s: 'square', d: 'diamond', '^': 'triangle-up', v: 'triangle-down', '>': 'triangle-right', '<': 'triangle-left', p: 'star', h: 'hexagram' };
const OPEN_ONLY = new Set(['+', '*', 'x']); // símbolos sem versão preenchida visível
const LEGEND_POS = {
  best: { x: 1, y: 1, xanchor: 'right', yanchor: 'top' }, north: { x: 0.5, y: 1, xanchor: 'center', yanchor: 'top' },
  south: { x: 0.5, y: 0, xanchor: 'center', yanchor: 'bottom' }, east: { x: 1, y: 0.5, xanchor: 'right', yanchor: 'middle' },
  west: { x: 0, y: 0.5, xanchor: 'left', yanchor: 'middle' }, northeast: { x: 1, y: 1, xanchor: 'right', yanchor: 'top' },
  northwest: { x: 0, y: 1, xanchor: 'left', yanchor: 'top' }, southeast: { x: 1, y: 0, xanchor: 'right', yanchor: 'bottom' },
  southwest: { x: 0, y: 0, xanchor: 'left', yanchor: 'bottom' },
};

/** Cores do tema (valores computados das variáveis do site). */
export const DEFAULT_THEME = Object.freeze({ dark: false, ink: '#172f43', paper: '#ffffff', line: '#dce4e7', muted: '#5b6d79', blue: '#1264a2' });

const finite = (v) => (Number.isFinite(v) ? v : null);
const clean = (a) => a.map(finite);
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/** Cor de uma série: explícita (preto/branco acompanham o tema escuro) ou a da ordem padrão. */
export function traceColor(t, theme = DEFAULT_THEME) {
  if (typeof t.color === 'string') {
    if (theme.dark && t.color === '#000000') return theme.ink;
    if (theme.dark && t.color === '#ffffff') return theme.paper;
    return t.color;
  }
  const pal = PALETTES[theme.dark ? 'dark' : 'light'];
  return pal[(t.colorIndex ?? 0) % pal.length];
}

/** Escala de cores dos contornos (viridis, 9 pontos): o mesmo desenho no traço único e nos traços por nível. */
export const CONTOUR_SCALE = VIRIDIS_COLORS;
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
/** Cor da escala em t em [0, 1] (interpolação linear entre os pontos). */
export function scaleColor(t) {
  const k = Math.min(1, Math.max(0, t)) * (CONTOUR_SCALE.length - 1); const i = Math.min(CONTOUR_SCALE.length - 2, Math.floor(k));
  const a = hexRgb(CONTOUR_SCALE[i]); const b = hexRgb(CONTOUR_SCALE[i + 1]); const f = k - i;
  return `#${a.map((v, j) => Math.round(v + (b[j] - v) * f).toString(16).padStart(2, '0')).join('')}`;
}
const uniform = (lv) => lv.length < 3 || lv.every((v, k) => k === 0 || Math.abs(v - lv[k - 1] - (lv[1] - lv[0])) <= 1e-9 * Math.max(Math.abs(lv[1] - lv[0]), Math.abs(lv[lv.length - 1] - lv[0])));
const themed = (c, theme) => (theme.dark && c === '#000000' ? theme.ink : theme.dark && c === '#ffffff' ? theme.paper : c);

const rightId = (i) => `y${17 + i}`; // eixo y direito do conjunto de eixos i (até 16 eixos usam y1..y16)
const hoverFmt = (ax) => `${ax.xscale === 'log' ? '%{x:.4g}' : '%{x:.6g}'}`;

// legendOn: true/false, ou 'named' (legenda ligada pela interface sem o script ter pedido: só as séries com nome aparecem)
const showFor = (legendOn, t) => (t.noLegend ? false : legendOn === 'named' ? !!t.name : legendOn);
// scatter com cor por valor: parula aproximado de colormaps.js (a mesma fonte do 3-D)
function toTraces(ax, i, theme, legendOn, tr) {
  const out = [];
  const xa = i === 0 ? 'x' : `x${i + 1}`;
  ax.traces.forEach((t, k) => {
    const ya = t.yside === 'right' ? rightId(i) : i === 0 ? 'y' : `y${i + 1}`;
    const color = traceColor(t, theme);
    const rawName = t.name || `data${k + 1}`;
    const hoverName=t.nameDisplay?figureText(t.nameDisplay,'latex'):rawName;
    const hoverLabel=(k,fallback)=>t[k+'Display']?figureText(t[k+'Display'],'latex'):fallback;
    const name = t.nameDisplay?figureText(t.nameDisplay,'latex'):figureText(rawName,ax.legend?.textMode??t.nameMode);
    if (t.kind === 'polar') {
      out.push({
        type: 'scatterpolar', mode: t.lineStyle !== 'none' && t.marker !== 'none' ? 'lines+markers' : t.marker !== 'none' ? 'markers' : 'lines', subplot: `polar${i === 0 ? '' : i + 1}`,
        theta: t.x.map((v) => finite(v) === null ? null : (v * 180) / Math.PI), r: clean(t.y), name, showlegend: showFor(legendOn, t), legendgroup: `${i}-${k}`, meta: { axes: i, trace: k, polar: true },
        line: t.lineStyle !== 'none' ? { color, width: t.lineWidth * 1.5, dash: DASH[t.lineStyle] || 'solid' } : undefined,
        marker: t.marker !== 'none' ? { symbol: (SYMBOL[t.marker] || 'circle') + (OPEN_ONLY.has(t.marker) ? '' : '-open'), size: t.markerSize, color } : undefined,
        connectgaps: false, hovertemplate: `r: %{r:.6g}<br>\u03b8: %{theta:.6g}\u00b0<extra>${hoverName}</extra>`,
      });
      return;
    }
    if (t.kind === 'contour') {
      const lv = t.levels && t.levels.length ? t.levels : [0];
      const z = t.z.map(clean); const hv = `${hoverLabel('x',tr.x)}: %{x:.6g}<br>${hoverLabel('y',tr.y)}: %{y:.6g}<br>${hoverLabel('z','z')}: %{z:.6g}<extra>${hoverName}</extra>`;
      const mk = (o) => ({ type: 'contour', x: clean(t.x), y: clean(t.y), z, xaxis: xa, yaxis: ya, name, showscale: false, showlegend: false, meta: { axes: i, trace: k, side: 'left' }, hovertemplate: hv, ...o });
      const step = lv.length > 1 ? lv[1] - lv[0] : 1;
      if (t.filled) out.push(mk({ colorscale: CONTOUR_SCALE.map((c, j) => [j / (CONTOUR_SCALE.length - 1), c]), contours: { coloring: 'fill', start: lv[0], end: lv[lv.length - 1], size: step, showlines: true }, line: { color: theme.ink, width: t.lineWidth } }));
      else if (uniform(lv) && !t.color) out.push(mk({ colorscale: CONTOUR_SCALE.map((c, j) => [j / (CONTOUR_SCALE.length - 1), c]), contours: { coloring: 'lines', start: lv[0], end: lv[lv.length - 1], size: step }, line: { width: t.lineWidth * 1.5 } }));
      else {
        // níveis irregulares (ou cor única): um traço por nível, cada um com a sua cor
        lv.forEach((l, j) => out.push(mk({ contours: { coloring: 'none', start: l, end: l, size: 1 }, line: { color: t.color ? themed(t.color, theme) : scaleColor(lv.length > 1 ? j / (lv.length - 1) : 0.5), width: t.lineWidth * 1.5 }, hoverinfo: j === 0 ? undefined : 'skip' })));
      }
      return;
    }
    const base = { xaxis: xa, yaxis: ya, name, showlegend: showFor(legendOn, t), legendgroup: `${i}-${k}`, meta: { axes: i, trace: k, side: t.yside === 'right' ? 'right' : 'left' }, hovertemplate: `${hoverLabel('x',tr.x)}: ${hoverFmt(ax)}<br>${hoverLabel('y',tr.y)}: %{y:.6g}<extra>${hoverName}</extra>` };
    if (t.dataTips?.length) {
      base.customdata = t.x.map((_, j) => dataTipText(t, j));
      base.hovertemplate = base.hovertemplate.replace('<extra>', '<br>%{customdata}<extra>');
    }
    const x = clean(t.x); const y = clean(t.y);
    const face = t.markerFace && t.markerFace !== 'none' ? (t.markerFace === 'auto' ? color : t.markerFace) : null;
    const edge = t.markerEdge && t.markerEdge !== 'none' ? (t.markerEdge === 'auto' ? color : t.markerEdge) : color;
    const hasMarker = t.marker !== 'none';
    const filled = face !== null || (t.kind === 'stem' && t.filled) || (t.kind === 'scatter' && t.filled);
    const marker = hasMarker ? {
      symbol: (SYMBOL[t.marker] || 'circle') + (filled || OPEN_ONLY.has(t.marker) ? '' : '-open'),
      size: t.marker === '.' ? Math.max(3, t.markerSize * 0.6) : t.sizes || t.markerSize,
      color: filled ? (face || color) : edge,
      line: { color: edge, width: 1.2 },
    } : undefined;
    const line = { color, width: t.lineWidth * 1.5, dash: DASH[t.lineStyle] || 'solid' };
    if (t.kind === 'fill') {
      const edgeOn = t.edge && t.edge !== 'none' && t.lineStyle !== 'none';
      out.push({
        ...base, type: 'scatter', mode: 'lines', x: [...x, x[0]], y: [...y, y[0]], fill: 'toself', fillcolor: rgba(color, t.faceAlpha ?? 1),
        line: edgeOn ? { color: themed(t.edge, theme), width: t.lineWidth * 1.5, dash: DASH[t.lineStyle] || 'solid' } : { width: 0 }, hoveron: 'points', connectgaps: false,
      });
    } else if (t.kind === 'bar') {
      const edgeOn = t.edge && t.edge !== 'none';
      out.push({ ...base, type: 'bar', x, y, marker: { color: t.faceAlpha !== null && t.faceAlpha !== undefined ? rgba(color, t.faceAlpha) : color, line: edgeOn ? { color: themed(t.edge, theme), width: 1 } : t.edge === 'none' ? { width: 0 } : undefined }, width: t.barWidth ?? undefined });
    } else if (t.kind === 'stem') {
      const sx = []; const sy = [];
      x.forEach((v, j) => { sx.push(v, v, null); sy.push(t.baseline, y[j], null); });
      out.push({ ...base, type: 'scatter', mode: 'lines', x: sx, y: sy, line, hoverinfo: 'skip', hovertemplate: undefined, showlegend: false, meta: base.meta });
      out.push({ ...base, type: 'scatter', mode: 'markers', x, y, marker, legendgroup: base.legendgroup });
    } else if (t.kind === 'scatter') {
      const mk = marker || { color, size: 6 };
      if (t.pointColors) mk.color = t.pointColors;
      else if (t.cvalues) Object.assign(mk, { color: t.cvalues, colorscale: colormapScale('parula'), cmin: t.cmin, cmax: t.cmax, showscale: false });
      if (t.pointColors || t.cvalues) mk.line = { width: filled ? 0 : 1.2, ...(t.pointColors ? { color: t.pointColors } : {}) };
      out.push({ ...base, type: 'scatter', mode: 'markers', x, y, marker: mk });
    } else {
      const lines = t.lineStyle !== 'none';
      out.push({
        ...base, type: 'scatter', mode: lines && hasMarker ? 'lines+markers' : hasMarker ? 'markers' : 'lines', x, y, line: lines ? line : undefined, marker,
        connectgaps: false, ...(t.kind === 'stairs' ? { line: { ...line, shape: 'hv' } } : {}),
        ...(t.kind === 'area' ? { fill: 'tozeroy', fillcolor: rgba(color, 0.3) } : {}),
        ...(t.kind === 'errorbar' ? { error_y: { type: 'data', symmetric: false, array: clean(t.errPos), arrayminus: clean(t.errNeg), color, thickness: Math.max(1, t.lineWidth * 1.2), width: 4 } } : {}),
      });
    }
  });
  return out;
}

/** Limites dos dados finitos de um eixo (para axis('tight')). */
function dataRange(ax, key, side = 'left') {
  let lo = Infinity; let hi = -Infinity;
  for (const t of ax.traces.filter((q) => key === 'x' || (q.yside === 'right') === (side === 'right'))) for (const v of t[key]) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return lo <= hi ? [lo, hi] : null;
}
const rangeFor = (r, scale) => (r && Number.isFinite(r[0]) && Number.isFinite(r[1]) ? (scale === 'log' ? [Math.log10(r[0]), Math.log10(r[1])] : r) : undefined);

/**
 * Estado efetivo da grade de uma figura (para o botão Grade): `override` 'on'/'off' vence; sem ele vale a especificação do script
 * (verdadeiro se algum eixo tem grade em x ou y). Só visualização: não altera o runtime.
 */
export function gridState(spec, override = null) {
  if (override === 'on') return true;
  if (override === 'off') return false;
  const stylePreset=scientificStyle(spec);
  return spec.axes.some((a) => stylePreset&&!a.gridExplicit?stylePreset.grid:a.grid.x || a.grid.y);
}

/** Legenda efetiva da figura (para o item Legenda do menu): `override` 'on'/'off' vence; sem ele vale a especificação (algum eixo com legend.show e séries). */
export function legendState(spec, override = null) {
  if (override === 'on') return true;
  if (override === 'off') return false;
  return spec.axes.some((a) => a.legend.show && a.traces.length > 0);
}
/** A legenda pode ser alternada quando algum eixo tem série com nome (ou a legenda já está ligada pelo script, para poder desligá-la). */
export function legendAvailable(spec) {
  return spec.axes.some((a) => a.traces.some((t) => t.name)) || legendState(spec, null);
}
/** Legenda de um eixo: false, true (script) ou 'named' (só as séries com nome, quando a interface liga a legenda). */
function axisLegend(ax, legendOverride) {
  if (legendOverride === 'off') return false;
  if (legendOverride === 'on') return ax.legend.show && ax.traces.length ? true : ax.traces.some((t) => t.name) ? 'named' : false;
  return !!(ax.legend.show && ax.traces.length);
}

/**
 * Dados e layout do Plotly para a especificação `spec`. `pins` são datatips fixos [{axes, x, y}] (valores dos dados); `gridOverride` e `legendOverride` ('on'|'off'|null) ligam/desligam a grade e a legenda só na visualização;
 * `cursors` são os cursores A e B [{id, axes, trace, x, y, side}] e `cursorLines` as linhas da leitura (`cursorInside` false: a leitura fica fora do gráfico).
 * `tr` traz os textos {x, y}; `rev` mantém o zoom do usuário entre redesenhos (uirevision).
 */
export function buildPlot(spec, { theme = DEFAULT_THEME, tr = { x: 'x', y: 'y' }, pins = [], rev = '', fmt = (v) => String(Number(v.toPrecision(6))), unitScales = {}, gridOverride = null, legendOverride = null, cursors = [], cursorLines = [], cursorInside = true } = {}) {
  const stylePreset=scientificStyle(spec);theme=figureTheme(theme,spec);
  const data = []; const layout = {
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: theme.paper, font: { color: theme.ink, size: 12 },
    margin: { l: 56, r: 18, t: spec.sgtitle ? 56 : 30, b: 44 }, hovermode: 'closest', dragmode: 'zoom', uirevision: `${spec.id}:${rev}`,
    showlegend: false, annotations: [], barmode: 'group', separators: '.,',
  };
  const axes = spec.axes.map(a=>styledAxes(a,stylePreset));
  const anyLegend = axes.find((a) => axisLegend(a, legendOverride));
  axes.forEach((ax, i) => {
    const c = ax.cell; const n = i === 0 ? '' : String(i + 1);
    const padX = c.n > 1 ? 0.08 : 0; const padY = c.m > 1 ? 0.12 : 0;
    const x0 = c.c0 / c.n + (c.c0 > 0 ? padX / 2 : 0); const x1 = (c.c1 + 1) / c.n - (c.c1 < c.n - 1 ? padX / 2 : 0);
    const y1 = 1 - c.r0 / c.m - (c.r0 > 0 ? padY / 2 : 0); const y0 = 1 - (c.r1 + 1) / c.m + (c.r1 < c.m - 1 ? padY / 2 : 0);
    if (ax.polar) { // eixos polares: theta em graus (como o MATLAB), sentido anti-horário a partir de +x; só grade, título e legenda se aplicam
      const gp = gridOverride ? gridOverride === 'on' : ax.grid.x || ax.grid.y;
      const axis = { gridcolor: theme.line, linecolor: theme.muted, tickcolor: theme.muted, showgrid: gp };
      layout[`polar${n}`] = { domain: { x: [x0, x1], y: [y0, y1] }, bgcolor: theme.paper, angularaxis: { ...axis, direction: 'counterclockwise', rotation: 0, dtick: 30 }, radialaxis: { ...axis, angle: 0, showline: true } };
      if (ax.title) layout.annotations.push({ text: figureText(ax.title,ax.titleMode), xref: 'paper', yref: 'paper', x: (x0 + x1) / 2, y: y1, xanchor: 'center', yanchor: 'bottom', showarrow: false, font: { size: 14 }, name: 'title' });
      data.push(...toTraces(ax, i, theme, axisLegend(ax, legendOverride), tr));
      return;
    }
    const common = (label, scale, grid, range, minor) => ({
      title: { text: label, standoff: 6 }, type: scale, showgrid: grid, gridcolor: theme.line, zeroline: false, linecolor: theme.muted, mirror: true, ticks: 'outside', tickcolor: theme.muted, automargin: true,
      ...(range ? { range, autorange: false } : { autorange: true }), ...(grid && minor ? { minor: { showgrid: true, gridcolor: theme.line, griddash: 'dot' } } : {}),
    });
    const tight = ax.tight;
    const gx = gridOverride ? gridOverride === 'on' : ax.grid.x; const gy = gridOverride ? gridOverride === 'on' : ax.grid.y;
    layout[`xaxis${n}`] = { ...common(ax.xlabelDisplay?figureText(ax.xlabelDisplay,'latex'):figureText(ax.xlabel,ax.xlabelMode), ax.xscale, gx, rangeFor(ax.xlim || (tight ? dataRange(ax, 'x') : null), ax.xscale), ax.grid.minor), domain: [x0, x1], anchor: `y${n}` };
    layout[`yaxis${n}`] = { ...common(ax.ylabelDisplay?figureText(ax.ylabelDisplay,'latex'):figureText(ax.ylabel,ax.ylabelMode), ax.yscale, gy, rangeFor(ax.ylim || (tight ? dataRange(ax, 'y') : null), ax.yscale), ax.grid.minor), domain: [y0, y1], anchor: `x${n}` };
    if (ax.yright) {
      const rid = `yaxis${17 + i}`;
      const yr = ax.yright;
      layout[rid] = { ...common(figureText(yr.ylabel,yr.ylabelMode), yr.yscale, false, rangeFor(yr.ylim || (tight ? dataRange(ax, 'y', 'right') : null), yr.yscale), false), domain: [y0, y1], anchor: `x${n}`, overlaying: `y${n}`, side: 'right', mirror: false, showgrid: false };
      layout[`yaxis${n}`].mirror = false;
    }
    if (ax.equal) { layout[`yaxis${n}`].scaleanchor = `x${n}`; layout[`yaxis${n}`].scaleratio = 1; }
    if (ax.traces.some((t) => t.kind === 'bar')) layout.barmode = ax.barmode;
    if (ax.title) layout.annotations.push({ text: figureText(ax.title,ax.titleMode), xref: 'paper', yref: 'paper', x: (x0 + x1) / 2, y: y1, xanchor: 'center', yanchor: 'bottom', showarrow: false, font: { size: 14 }, name: 'title' });
    for (const t of ax.texts) layout.annotations.push({ text: figureText(t.text,t.mode), x: ax.xscale === 'log' ? Math.log10(t.x) : t.x, y: ax.yscale === 'log' ? Math.log10(t.y) : t.y, xref: `x${n}`, yref: `y${n}`, showarrow: false, name: 'text' });
    data.push(...toTraces(ax, i, theme, axisLegend(ax, legendOverride), tr));
  });
  if (spec.sgtitle) layout.annotations.push({ text: figureText(spec.sgtitle,spec.sgtitleMode), xref: 'paper', yref: 'paper', x: 0.5, y: 1, yshift: 38, xanchor: 'center', yanchor: 'bottom', showarrow: false, font: { size: 16 }, name: 'sgtitle' });
  if (anyLegend) {
    layout.showlegend = true;
    layout.legend = { ...(LEGEND_POS[anyLegend.legend.location] || LEGEND_POS.best), bgcolor: rgba(theme.dark ? '#162733' : '#ffffff', 0.8), bordercolor: theme.line, borderwidth: 1 };
  }
  pins.forEach((p, k) => {
    const ax = axes[p.axes]; if (!ax) return;
    const n = p.axes === 0 ? '' : String(p.axes + 1);
    const source = ax.traces[p.trace];
    const extra = source?.x[p.index] === p.x && source?.y[p.index] === p.y ? dataTipText(source, p.index) : '';
    layout.annotations.push({
      name: `pin:${k}`, x: ax.xscale === 'log' ? Math.log10(p.x) : p.x, y: (p.side === 'right' && ax.yright ? ax.yright.yscale : ax.yscale) === 'log' ? Math.log10(p.y) : p.y, xref: `x${n}`, yref: p.side === 'right' && ax.yright ? `y${17 + p.axes}` : `y${n}`,
      text: `${coordinateMath(source,'x',tr.x,unitScales[p.axes] ? unitScales[p.axes].format(p.x) : fmt(p.x),' = ')}${unitScales[p.axes] ? ` ${unitScales[p.axes].label}` : ''}<br>${coordinateMath(source,'y',tr.y,fmt(p.y),' = ')}${extra ? `<br>${extra}` : ''}`, showarrow: true, arrowhead: 2, arrowcolor: theme.blue, ax: 36, ay: -36,
      bgcolor: theme.paper, bordercolor: theme.blue, borderwidth: 1, borderpad: 3, font: { color: theme.ink, size: 11 }, captureevents: true, align: 'left',
    });
  });
  if (cursors.length) { // medidor de dois cursores: linhas, marcadores e leitura (figure-cursors.js); saem no PNG e no SVG
    const layers = cursorLayers(spec, cursors, { theme, text: cursorLines, inside: cursorInside });
    layout.shapes = layers.shapes; data.push(...layers.traces); layout.annotations.push(...layers.annotations);
  }
  if(stylePreset){
    const preset=plotlyStyle(stylePreset);
    Object.assign(layout,{font:preset.font,paper_bgcolor:preset.paper_bgcolor,plot_bgcolor:preset.plot_bgcolor,colorway:preset.colorway});
    const baseFont=ptToPx(stylePreset.fontPt);
    layout.margin={l:Math.ceil(baseFont*4),r:Math.ceil(baseFont*1.5),t:Math.ceil(baseFont*(spec.sgtitle?4:2.5)),b:Math.ceil(baseFont*3.5)};
    for(const [key,ax] of Object.entries(layout)){
      if(/^[xy]axis\d*$/.test(key)){
        const p=preset.xaxis,oldMinor=ax.minor;
        Object.assign(ax,{showline:p.showline,linewidth:p.linewidth,ticks:p.ticks,ticklen:p.ticklen,tickwidth:p.tickwidth,tickfont:p.tickfont,gridwidth:p.gridwidth,mirror:ax.overlaying?false:p.mirror,title:{...ax.title,font:p.title.font}});
        if(p.minor||oldMinor)ax.minor={...p.minor,...oldMinor};
      }
      if(/^polar\d*$/.test(key))for(const q of [ax.angularaxis,ax.radialaxis])Object.assign(q,{tickfont:{size:ptToPx(stylePreset.tickPt)},linewidth:ptToPx(stylePreset.axisPt),ticklen:ptToPx(stylePreset.tickLengthPt)});
    }
    if(layout.legend)Object.assign(layout.legend,preset.legend,{bgcolor:stylePreset.background,bordercolor:stylePreset.ink});
    for(const a of layout.annotations)if(!a.name?.startsWith('pin:')&&!a.name?.startsWith('cursor:'))a.font={...a.font,size:baseFont,color:stylePreset.ink};
  }
  return JSON.parse(JSON.stringify({ data, layout })); // sem chaves undefined (o Plotly não as aceita em alguns atributos)
}
