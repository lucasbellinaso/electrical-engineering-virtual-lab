import {renderMathLabels,outlineFigureSvg,renderMathTitle} from '../../graphics/figure-math-dom.js';
import {figureText} from '../../graphics/figure-text.js';
import {scientificStyle,figureTheme,styledAxes,exportFigureSize,physicalSvg} from './figure-style-adapter.js';
import { svgToPng, blobDataUrl, decodeSvgDataUrl, svgDataUrl } from '../../graphics/image-export.js';
import { hoverPlotlyAt } from '../../presenter/plotly-hover.js?v=1.1.90';
// EEVL Scripts · figura individual e barra de ferramentas, compartilhadas pelo painel Figuras (figures.js), pela sobreposição
// "expandir" e pela janela da figura (figure-window.html). Desenha com figures-plot.js; sem estilos nem scripts inline (CSP).
// Regras (docs/SCRIPT-EXECUTION.md, "Figuras"): a grade do botão e o modo datatip são só visualização e não mudam o runtime.
import { buildPlot, engineeringAxis, gridState, legendState, legendAvailable } from './figures-plot.js';
import { nearestPoint } from './figure-nearest.js';
import { ensureFigureSprite, figureIcon } from './figure-icons.js?v=1.1.57';
import { hasAxes3d, cellFractions, composeFigureSvg } from './figure-3d-core.js';
import { createAxes3dView } from './figure-3d.js';

export const LANGS = ['pt-BR', 'en', 'es'];
export const LOCALES_URL = new URL('./figures-locales.json?v=1.1.57', import.meta.url).href;

export const el = (tag, cls, attrs = {}) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (k in p ? p[k] : m));

/** Idioma de <html lang> restrito aos três suportados. */
export function currentLang() {
  const l = document.documentElement.lang;
  return LANGS.includes(l) ? l : l && l.startsWith('es') ? 'es' : l && l.startsWith('pt') ? 'pt-BR' : 'en';
}
/** Cores do tema vindas das variáveis CSS do site (valores computados em <html>). */
export function readTheme(defaults) {
  const cs = getComputedStyle(document.documentElement);
  const v = (n, d) => (cs.getPropertyValue(n).trim() || d);
  return { dark: document.documentElement.dataset.theme === 'dark', ink: v('--ink', defaults.ink), paper: v('--paper', defaults.paper), line: v('--line', defaults.line), muted: v('--muted', defaults.muted), blue: v('--blue', defaults.blue) };
}
export const loadLocales = () => fetch(LOCALES_URL, { cache: 'no-cache' }).then((r) => r.json());
/** Função de tradução sobre o dicionário carregado (cai em en e depois na chave). */
export function makeTr(getLocales) {
  return (k, p) => { const L = getLocales(); const d = L ? (L[currentLang()] || L.en) : null; return fill((d && d[k]) ?? (L && L.en[k]) ?? k, p); };
}

/** Dicas da barra do Plotly nos três idiomas. */
export function registerPlotlyLocales(P, locales) {
  for (const l of LANGS) {
    const d = locales[l];
    P.register({ moduleType: 'locale', name: l, dictionary: {
      Zoom: d.mbZoom, Pan: d.mbPan, 'Zoom in': d.mbZoomIn, 'Zoom out': d.mbZoomOut, Autoscale: d.mbAutoscale, 'Reset axes': d.mbReset,
      'Download plot as a png': d.mbPng, 'Toggle Spike Lines': d.mbSpike, 'Show closest data on hover': d.mbClosest, 'Compare data on hover': d.mbCompare,
    }, format: l === 'en' ? {} : { decimal: ',', thousands: '.' } });
  }
}

/**
 * Uma figura numa <div>. `ctx`: {tr, theme(), lang(), num(v), announce(t), getPlotly(), tipMode(), defaults, onError(e), onDrawn(view), onExport(info)}.
 * Campos públicos: id, spec, rev, div, pins, dirty, rendered, gridOverride, legendOverride, wanted (função: ainda vale desenhar?).
 */
export function createFigureView(ctx, id, spec, div) {
  const v = { id, spec, rev: 0, div, pins: [], dirty: true, bound: false, rendered: false, gridOverride: null, legendOverride: null, disposed: false, wanted: () => true,
    mode: '2d', cells: [], root3: null, sig3: '', cams: new Map(), active3: -1, usedPlotly: false, keyBound: false, unitScales: {}, unitSignature: null };
  let plotUpdating = false;
  const figureDebug = (message) => { if (globalThis.__EEVL_FIGURE_DEBUG) console.log(`[figure-debug ${id}] ${message}`); };
  const FULL = { m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0 };

  v.setSpec = (next) => {
    v.spec = next; v.rev += 1; v.dirty = true;
    v.unitScales = {};
    v.cams.clear(); // a câmera do usuário (giro e zoom 3-D) vale até a próxima especificação, como o zoom do Plotly
    v.pins = v.pins.filter((p) => next.axes[p.axes]);
    v.gridOverride = null; // regra: uma nova especificação do script vale de novo (docs/SCRIPT-EXECUTION.md)
    v.legendOverride = null; // idem para a legenda
  };
  v.grid = () => gridState(v.spec, v.gridOverride);
  v.toggleGrid = () => { v.gridOverride = v.grid() ? 'off' : 'on'; ctx.announce(ctx.tr(v.grid() ? 'gridOnMsg' : 'gridOffMsg')); return v.draw(); };

  v.legend = () => legendState(v.spec, v.legendOverride);
  v.legendAvailable = () => legendAvailable(v.spec);
  v.toggleLegend = () => { v.legendOverride = v.legend() ? 'off' : 'on'; ctx.announce(ctx.tr(v.legend() ? 'legendOnMsg' : 'legendOffMsg')); return v.draw(); };

  v.draw = async () => {
    if (v.disposed || !v.wanted()) return;
    if (hasAxes3d(v.spec)) { await draw3(); return; }
    if (v.mode === '3d') await leave3();
    let P;
    try { P = await ctx.getPlotly(); } catch (e) { ctx.onError(e, 'load'); return; }
    if (v.disposed || !v.wanted()) return;
    const { data, layout } = buildPlot(v.spec, { theme: ctx.theme(), tr: { x: ctx.tr('tipX'), y: ctx.tr('tipY') }, pins: v.pins, rev: String(v.rev), fmt: ctx.num, unitScales: v.unitScales, gridOverride: v.gridOverride, legendOverride: v.legendOverride });
    try {
      // Ignore Plotly relayout events while react() and the matching presentation update run.
      // A queued autorange event here can start a second restyle/relayout against the same plot.
      plotUpdating = true;
      figureDebug('react:start');
      await P.react(v.div, data, layout, plotConfig(P));
      figureDebug('react:end');
      v.unitSignature = null;
      await renderMathLabels(v.div);
      figureDebug('math-labels:end');
      v.usedPlotly = true;
      v.dirty = false; v.rendered = true;
      bind();
      await updateUnits(P);
      figureDebug('units:end');
      ctx.onDrawn && ctx.onDrawn(v);
      figureDebug('onDrawn:end');
    } catch (e) { ctx.onError(e, 'render'); }
    finally { plotUpdating = false; }
  };

  const plotConfig = (P) => ({
    displaylogo: false, responsive: true, doubleClick: 'reset+autosize', locale: ctx.lang(), scrollZoom: true, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'sendDataToCloud', 'toImage'],
    modeBarButtonsToAdd: [{ name: 'figurePng', title: ctx.tr('mbPng'), icon: P.Icons.camera, click: () => { v.exportPng().catch((e) => ctx.onError(e, 'export')); } }],
  });

  // Presentation-only tick labels: Plotly keeps original coordinates in seconds/Hz.
  let unitsUpdating = false, unitsPending = false;
  async function updateUnits(P) {
    if (unitsUpdating) { unitsPending = true; return; }
    unitsUpdating = true;
    try {
      do {
        unitsPending = false;
        const signature = JSON.stringify(v.spec.axes.map((ax, i) => ax.xunit ? [ax.xunit, v.div._fullLayout?.[`xaxis${i ? i + 1 : ''}`]?.range] : null));
        if (signature === v.unitSignature) { figureDebug('units:unchanged'); break; }
        v.unitSignature = signature;
        const updates = {}, scales = {};
        for (const [i, ax] of v.spec.axes.entries()) {
          if (!ax.xunit) continue;
          const key = `xaxis${i ? i + 1 : ''}`;
          const range = v.div._fullLayout?.[key]?.range;
          const unit = engineeringAxis(ax.xunit, range, ax.xscale === 'log');
          if (!unit || !unit.values.length) continue;
          scales[i] = unit;
          // Keep Plotly from autoranging in response to the replacement tick array.
          // The next relayout event must reflect a user range change, not this presentation update.
          updates[`${key}.range`] = [...range];
          updates[`${key}.tickmode`] = 'array'; updates[`${key}.tickvals`] = unit.values; updates[`${key}.ticktext`] = unit.text;
          if (ax.xlabel) updates[`${key}.title.text`] = figureText(ax.xlabel.replace(`(${ax.xunit})`, `(${unit.label})`), ax.xlabelMode);
          for (const [j, trace] of (v.div.data || []).entries()) {
            if (trace.meta?.axes !== i || !Array.isArray(trace.x) || !trace.hovertemplate) continue;
            const hovertemplate = trace.hovertemplate.replace(/%\{x(?::[^}]*)?\}|%\{text\}/, '%{text}');
            figureDebug(`restyle:start axes=${i} trace=${j}`);
            await P.restyle(v.div, {text: [trace.x.map(x => Number.isFinite(x) ? `${unit.format(x)} ${unit.label}` : '')], hovertemplate}, [j]);
            figureDebug(`restyle:end axes=${i} trace=${j}`);
          }
        }
        v.unitScales = scales;
        if (v.pins.length && Object.keys(scales).length) {
          const refreshed = buildPlot(v.spec, {theme: ctx.theme(), tr: {x: ctx.tr('tipX'), y: ctx.tr('tipY')}, pins: v.pins, fmt: ctx.num, unitScales: scales, gridOverride: v.gridOverride, legendOverride: v.legendOverride});
          for (const [j, annotation] of (v.div.layout.annotations || []).entries()) {
            if (!annotation.name?.startsWith('pin:')) continue;
            const next = refreshed.layout.annotations.find(a => a.name === annotation.name);
            if (next) updates[`annotations[${j}].text`] = next.text;
          }
        }
        if (Object.keys(updates).length) {
          figureDebug(`relayout:start ${JSON.stringify(Object.keys(updates))}`);
          await P.relayout(v.div, updates);
          figureDebug('relayout:end');
        }
      } while (unitsPending && !v.disposed);
    } finally { unitsUpdating = false; }
  }

  // ---- eixos 3-D (renderizador próprio em SVG, figure-3d.js): figura com eixos 3-D = uma <div> com uma célula por eixos; os eixos 2-D de uma
  // figura mista continuam no Plotly, um por célula (sem datatip fixo por clique nem menu "Inserir datatip aqui": limitação documentada).
  const cellStyle = (wrap, f) => {
    wrap.style.left = `${r4(f.x0 * 100)}%`; wrap.style.top = `${r4((1 - f.y1) * 100)}%`;
    wrap.style.width = `${r4((f.x1 - f.x0) * 100)}%`; wrap.style.height = `${r4((f.y1 - f.y0) * 100)}%`;
  };
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  async function enter3() {
    if (v.usedPlotly) { try { (await ctx.getPlotly()).purge(v.div); } catch { /* nada a limpar */ } v.usedPlotly = false; }
    v.div.textContent = '';
    v.bound = false; v.rendered = false; v.sig3 = '';
    v.mode = '3d';
    v.div.classList.add('is-3d');
    v.root3 = el('div', 's-fig3d-root');
    v.div.appendChild(v.root3);
    if (!v.keyBound) { v.keyBound = true; v.div.addEventListener('keydown', onKey3); }
  }
  function disposeCells(P) {
    for (const c of v.cells) { if (c.view) c.view.dispose(); else if (P && c.plotDiv) { try { P.purge(c.plotDiv); } catch { /* ignora */ } } }
    v.cells = [];
  }
  async function leave3() {
    disposeCells(v.usedPlotly ? await ctx.getPlotly().catch(() => null) : null);
    v.div.textContent = ''; v.div.classList.remove('is-3d'); v.root3 = null; v.mode = '2d'; v.sig3 = ''; v.rendered = false; v.usedPlotly = false;
    v.div.setAttribute('aria-label', ctx.tr('figCanvas', { n: id }));
  }
  function onKey3(e) {
    const c = v.cells.find((q) => q.view && q.i === v.active3) || v.cells.find((q) => q.view);
    if (c && c.view.key(e)) { e.preventDefault(); e.stopPropagation(); }
  }
  function build3() {
    disposeCells(null);
    v.root3.textContent = '';
    const spec = v.spec;
    v.root3.style.top = spec.sgtitle ? '30px' : '0px';
    if (spec.sgtitle) { const sg = el('div', 's-fig3d-sg'); sg.textContent = spec.sgtitle; v.div.insertBefore(sg, v.root3); }
    spec.axes.forEach((ax, i) => {
      const f = cellFractions(ax.cell);
      const wrap = el('div', 's-fig3d-cell'); cellStyle(wrap, f);
      v.root3.appendChild(wrap);
      const cell = { i, f, wrap, view: null, plotDiv: null };
      if (ax.dim3) {
        cell.view = createAxes3dView(wrap, {
          theme: () => figureTheme(ctx.theme(),v.spec), fmt: (x) => ctx.num(x), tr: (k, p) => ctx.tr(k, p), announce: (t) => ctx.announce(t), tipOn: () => ctx.tipMode(),
          gridOn: (a) => (v.gridOverride ? v.gridOverride === 'on' : !!(a.grid.x || a.grid.y)),
          legendOn: (a) => (v.legendOverride === 'off' ? false : v.legendOverride === 'on' ? true : !!a.legend.show),
          pins: () => v.pins.filter((p) => p.three && p.axes === i),
          onPin: (x, y, z, trace) => v.togglePin3(i, x, y, z, trace),
          getCam: () => v.cams.get(i) || null,
          setCam: (c) => { if (c) v.cams.set(i, c); else v.cams.delete(i); },
          onFocus: () => { v.active3 = i; if (document.activeElement !== v.div) v.div.focus({ preventScroll: true }); },
        });
      } else { cell.plotDiv = el('div', 's-fig3d-2d'); wrap.appendChild(cell.plotDiv); }
      v.cells.push(cell);
    });
  }
  async function draw3() {
    if (v.mode !== '3d') await enter3();
    if (v.disposed || !v.wanted()) return;
    const spec = v.spec;
    const sig = `${spec.sgtitle ? 1 : 0}|${spec.axes.map((a) => `${a.dim3 ? 3 : 2}${JSON.stringify(a.cell)}`).join(';')}`;
    if (sig !== v.sig3) {
      for (const sg of v.div.querySelectorAll('.s-fig3d-sg')) sg.remove();
      build3(); v.sig3 = sig;
    }
    const sgEl = v.div.querySelector('.s-fig3d-sg'); if (sgEl) await renderMathTitle(sgEl,spec.sgtitle,spec.sgtitleMode);
    v.div.setAttribute('aria-label', ctx.tr('fig3dCanvas', { n: id }));
    let P = null;
    for (const c of v.cells) {
      const ax = spec.axes[c.i];
      if (c.view) { c.view.setAxes(styledAxes(ax,scientificStyle(spec))); c.view.render(); continue; }
      try {
        P = P || await ctx.getPlotly();
        if (v.disposed || !v.wanted()) return;
        const sub = { ...spec, sgtitle: '', axes: [{ ...ax, cell: FULL }] };
        const { data, layout } = buildPlot(sub, { theme: ctx.theme(), tr: { x: ctx.tr('tipX'), y: ctx.tr('tipY') }, pins: [], rev: String(v.rev), fmt: ctx.num, gridOverride: v.gridOverride, legendOverride: v.legendOverride });
        await P.react(c.plotDiv, data, layout, { ...plotConfig(P), modeBarButtonsToAdd: [] });
        await renderMathLabels(c.plotDiv);
        v.usedPlotly = true;
      } catch (e) { ctx.onError(e, 'render'); return; }
    }
    v.dirty = false; v.rendered = true;
    ctx.onDrawn && ctx.onDrawn(v);
  }
  /** Ajusta o tamanho depois de a <div> mudar (Plotly com `P`; os eixos 3-D se observam sozinhos). */
  v.resize = (P) => {
    const visible = div => div?.isConnected && div.getClientRects().length > 0;
    const resizePlot = div => {
      if (!P || !visible(div)) return;
      figureDebug('resize:start');
      // The panel can be hidden between the animation frame and Plotly's resize.
      Promise.resolve(P.Plots.resize(div)).then(() => figureDebug('resize:end')).catch(error => { if (visible(div)) ctx.onError(error, 'render'); });
    };
    if (v.mode === '3d') { for (const c of v.cells) { if (c.view) c.view.resize(); else if (c.plotDiv?.data) resizePlot(c.plotDiv); } return; }
    if (v.rendered) resizePlot(v.div);
  };
  /** Datatip fixo em vértice de eixos 3-D (alterna); `three` distingue dos datatips 2-D. */
  v.togglePin3 = (axes, x, y, z, trace) => {
    const i = v.pins.findIndex((q) => q.three && q.axes === axes && q.x === x && q.y === y && q.z === z);
    if (i >= 0) { v.pins.splice(i, 1); ctx.announce(ctx.tr('pinRemoved')); } else { v.pins.push({ axes, x, y, z, three: true, ...(trace===undefined?{}:{trace}) }); ctx.announce(ctx.tr('pinned3', { x: ctx.num(x), y: ctx.num(y), z: ctx.num(z) })); }
    return v.draw();
  };
  /** Vista dos eixos 3-D `i` (az, el, zoom), ou null (testes). */
  v.camera3 = (i = v.active3 >= 0 ? v.active3 : 0) => { const c = v.cells.find((q) => q.view && q.i === i) || v.cells.find((q) => q.view); return c ? c.view.camera() : null; };

  function bind() {
    if (v.bound) return;
    v.bound = true;
    v.div.on('plotly_afterplot',()=>{renderMathLabels(v.div).catch(e=>ctx.onError(e,'render'));});
    v.div.on('plotly_hover',()=>{requestAnimationFrame(()=>{if(!v.disposed)renderMathLabels(v.div).catch(()=>{});});});
    v.div.on('plotly_relayout', (ev) => {
      figureDebug(`relayout:event ${JSON.stringify(ev || {})}`);
      // Plotly may emit an autorange event while restyling these same traces.
      // Re-entering updateUnits for that event causes a self-sustaining redraw.
      if (plotUpdating || unitsUpdating) return;
      if (Object.keys(ev || {}).some(k => /^xaxis\d*\.(range(?:\[\d\])?|autorange)$/.test(k))) {
        ctx.getPlotly().then(updateUnits).catch(e => ctx.onError(e, 'render'));
      }
    });
    v.div.on('plotly_click', (ev) => {
      if (!ctx.tipMode()) return; // modo datatip desligado: clicar num ponto não fixa nada
      const p = ev && ev.points && ev.points[0];
      if (!p || !p.data || !p.data.meta || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      v.togglePin(p.data.meta.axes, p.x, p.y, p.data.meta.side === 'right' ? 'right' : 'left', p.data.meta.trace, p.pointNumber);
    });
    v.div.on('plotly_clickannotation', (ev) => { // clicar num datatip fixo o remove, com o modo ligado ou não
      const m = /^pin:(\d+)$/.exec((ev && ev.annotation && ev.annotation.name) || '');
      if (m) { v.pins.splice(Number(m[1]), 1); ctx.announce(ctx.tr('pinRemoved')); v.draw(); }
    });
  }

  v.togglePin = (axes, x, y, side = 'left', trace, index) => {
    const i = v.pins.findIndex((q) => q.axes === axes && q.x === x && q.y === y && (q.side || 'left') === side && (trace === undefined || (q.trace === trace && q.index === index)));
    if (i >= 0) { v.pins.splice(i, 1); ctx.announce(ctx.tr('pinRemoved')); } else { v.pins.push({ axes, x, y, side, ...(trace === undefined ? {} : { trace, index }) }); ctx.announce(ctx.tr('pinned', { x: ctx.num(x), y: ctx.num(y) })); }
    return v.draw();
  };
  /** Fixa um datatip (sem alternar: se já existe no mesmo ponto, não faz nada). Devolve true se criou. */
  v.addPin = (axes, x, y, side = 'left', trace, index) => {
    if (v.pins.some((q) => q.axes === axes && q.x === x && q.y === y && (q.side || 'left') === side && (trace === undefined || (q.trace === trace && q.index === index)))) return false;
    v.pins.push({ axes, x, y, side, ...(trace === undefined ? {} : { trace, index }) }); ctx.announce(ctx.tr('pinned', { x: ctx.num(x), y: ctx.num(y) })); v.draw();
    return true;
  };
  v.removePin = (i) => { if (i < 0 || i >= v.pins.length) return false; v.pins.splice(i, 1); ctx.announce(ctx.tr('pinRemoved')); v.draw(); return true; };

  /** Índice do datatip fixo sob o alvo do evento (anotação `pin:k` do Plotly), ou -1. */
  v.pinIndexAt = (target) => {
    const g = target && target.closest ? target.closest('g.annotation[data-index]') : null;
    const a = g && v.div.layout && v.div.layout.annotations ? v.div.layout.annotations[Number(g.getAttribute('data-index'))] : null;
    const m = /^pin:(\d+)$/.exec((a && a.name) || '');
    return m ? Number(m[1]) : -1;
  };
  /**
   * Ponto de série mais próximo de um clique (coordenadas de viewport), se ele está sobre uma curva (até ~14 px): { axes, x, y, side } com os valores dos dados.
   * Usa os eixos já calculados pelo Plotly (d2p + deslocamento), não os eventos de hover; polares e contornos não têm x/y e são ignorados.
   */
  v.curveAt = (clientX, clientY) => {
    const fl = v.div._fullLayout; if (!fl || !Array.isArray(v.div.data)) return null;
    const r = v.div.getBoundingClientRect(); const px = clientX - r.left; const py = clientY - r.top;
    const curves = []; const src = [];
    for (const t of v.div.data) {
      if (!t.meta || t.meta.polar || (t.type !== 'scatter' && t.type !== 'bar') || t.hoverinfo === 'skip' || t.visible === 'legendonly' || !Array.isArray(t.x)) continue;
      const xa = fl[`xaxis${(t.xaxis || 'x').slice(1)}`]; const ya = fl[`yaxis${(t.yaxis || 'y').slice(1)}`];
      if (!xa || !ya || typeof xa.d2p !== 'function') continue;
      const xs = t.x.map((x) => (Number.isFinite(x) ? xa._offset + xa.d2p(x) : NaN)); const ys = t.y.map((y) => (Number.isFinite(y) ? ya._offset + ya.d2p(y) : NaN));
      curves.push({ xs, ys, lines: t.type === 'scatter' && /lines/.test(t.mode || '') }); src.push(t);
    }
    const hit = nearestPoint(curves, px, py);
    if (!hit) return null;
    const t = src[hit.curve];
    return { axes: t.meta.axes, trace: t.meta.trace, index: hit.index, x: t.x[hit.index], y: t.y[hit.index], side: t.meta.side === 'right' ? 'right' : 'left' };
  };
  v.clearPins = () => { if (v.pins.length) { v.pins = []; ctx.announce(ctx.tr('pinRemoved')); return v.draw(); } return undefined; };

  // Visual hover from the passive presenter. Reuse the active figure's axes and
  // existing tooltip handlers; no clicks, commands or execution are forwarded.
  v.hoverAt = async (point) => {
    const plots = v.mode === '3d' ? v.cells.filter(c => c.plotDiv).map(c => c.plotDiv) : [v.div];
    for (const cell of v.cells || []) cell.view?.hoverAt(point);
    if (!plots.some(div => div._fullLayout)) return;
    const P = await ctx.getPlotly();
    hoverPlotlyAt(P, plots, point);
  };

  /** SVG da figura 3-D/mista: um <svg> por célula (eixos 3-D pelo nosso renderizador, eixos 2-D pelo `toImage` do Plotly) sob o título geral. */
  async function figureSvg3(w, h) {
    const top = v.spec.sgtitle ? 30 : 0;
    const cells = [];
    for (const c of v.cells) {
      const cw = Math.round(w * (c.f.x1 - c.f.x0)); const ch = Math.round((h - top) * (c.f.y1 - c.f.y0));
      const rect = { x: w * c.f.x0, y: top + (h - top) * (1 - c.f.y1), w: cw, h: ch };
      let inner;
      if (c.view) inner = c.view.markup(cw, ch);
      else {
        const P = await ctx.getPlotly();
        const raw = await P.toImage(c.plotDiv, { format: 'svg', width: cw, height: ch });
        const comma = raw.indexOf(',');
        const txt = /;base64/.test(raw.slice(0, comma + 1)) ? atob(raw.slice(comma + 1)) : decodeURIComponent(raw.slice(comma + 1));
        inner = txt.replace(/^<\?xml[^>]*\?>\s*/, '');
      }
      cells.push({ ...rect, inner });
    }
    return composeFigureSvg({ width: w, height: h, theme: figureTheme(ctx.theme(),v.spec), sgtitle: figureText(v.spec.sgtitle,v.spec.sgtitleMode), cells });
  }
  const dataSvg = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  /** Generate bytes from the same renderers, without downloading. */
  v.svgData = async (w, h, background = ctx.theme().paper) => {
    if (!v.rendered) await v.draw();
    if (!v.rendered) throw Error('Figure rendering failed');
    if (v.mode === '3d') return physicalSvg(await outlineFigureSvg(await figureSvg3(w,h)),v.spec);
    const P = await ctx.getPlotly();
    const raw = await P.toImage(v.div, {format:'svg',width:w,height:h});
    const svg=decodeSvgDataUrl(raw);
    return physicalSvg(await outlineFigureSvg(svg.replace(/^(<svg\b[^>]*>)/, `$1<rect width="100%" height="100%" fill="${background}"/>`)),v.spec);
  };
  /** PNG sem blob: o Plotly gera o SVG (data URL), desenhado num canvas (a CSP só permite img-src 'self' data:). Eixos 3-D: o SVG é o nosso. */
  v.exportPng = async () => {
    if (!v.rendered) await v.draw();
    const size=exportFigureSize(v.spec,Math.max(320,v.div.clientWidth),Math.max(240,v.div.clientHeight),192),background=figureTheme(ctx.theme(),v.spec).paper;
    const svg=await v.svgData(Math.round(size.width),Math.round(size.height),background);
    const url=await blobDataUrl(await svgToPng(svg,{...size,background}));
    ctx.onExport && ctx.onExport({id,bytes:url.length,prefix:url.slice(0,22)});
    const a=el('a','',{href:url,download:'figure-'+id+'.png'});document.body.appendChild(a);a.click();a.remove();
    return url;
  };

  /** SVG vetorial da figura (Plotly toImage format svg; eixos 3-D: SVG próprio), baixado como figura-n.svg. Devolve o data URL. */
  v.exportSvg = async () => {
    if (!v.rendered) await v.draw();
    const size=exportFigureSize(v.spec,Math.max(320,v.div.clientWidth),Math.max(240,v.div.clientHeight),192);
    const url=svgDataUrl(await v.svgData(Math.round(size.width),Math.round(size.height),figureTheme(ctx.theme(),v.spec).paper));
    ctx.onExport && ctx.onExport({ id, bytes: url.length, prefix: url.slice(0, 26), format: 'svg' });
    const a = el('a', '', { href: url, download: `figura-${id}.svg` });
    document.body.appendChild(a); a.click(); a.remove();
    return url;
  };

  v.dispose = () => { v.disposed = true; disposeCells(null); };
  return v;
}

// ---- barra de ferramentas ----------------------------------------------------------------------
const BUTTONS = {
  grid: { icon: 'f-grid', key: 'grid', tip: 'gridTip', id: 'grid', toggle: true },
  tip: { icon: 'f-tip', key: 'tipMode', tip: 'tipModeTip', id: 'tipmode', toggle: true },
  clear: { icon: 'f-tip-clear', key: 'clearTips', tip: 'clearTipsTip', id: 'clear-tips' },
  png: { icon: 'f-png', key: 'exportPng', tip: 'exportPngTip', id: 'export' },
  expand: { icon: 'f-expand', key: 'expand', tip: 'expandTip', id: 'expand' },
  window: { icon: 'f-window', key: 'newWindow', tip: 'newWindowTip', id: 'window' },
  close: { icon: 'f-close', key: 'closeExpanded', tip: 'closeExpandedTip', id: 'close' },
};

/**
 * Barra de botões-ícone. `names` na ordem; `actions[nome]` é o clique; `prefix` forma os ids (`fig-grid`...);
 * `titles` usa o atributo title em vez de data-tip (a janela da figura não tem o tooltip do EEVL Scripts).
 */
export function createToolbar(ctx, { names, actions, prefix = 'fig-', titles = false, label = 'figsTitle' }) {
  ensureFigureSprite();
  const root = el('div', 's-fig-tools', { role: 'toolbar' });
  const btns = {}; const lbls = {};
  for (const n of names) {
    const d = BUTTONS[n];
    const b = el('button', 's-fig-btn', { type: 'button', id: `${prefix}${d.id}` });
    if (d.toggle) b.setAttribute('aria-pressed', 'false');
    const l = el('span', 'sr-only');
    b.append(figureIcon(d.icon), l);
    b.addEventListener('click', () => actions[n]());
    root.appendChild(b); btns[n] = b; lbls[n] = l;
  }
  const retext = () => {
    root.setAttribute('aria-label', ctx.tr(label));
    for (const n of names) {
      const d = BUTTONS[n]; const t = ctx.tr(d.tip);
      lbls[n].textContent = ctx.tr(d.key);
      if (titles) btns[n].title = t; else btns[n].dataset.tip = t;
    }
  };
  /** `state`: {has: há figura, grid, tip, pins}. */
  const refresh = (state) => {
    for (const n of names) if (n !== 'close') btns[n].disabled = !state.has;
    if (btns.grid) btns.grid.setAttribute('aria-pressed', String(!!state.grid));
    if (btns.tip) btns.tip.setAttribute('aria-pressed', String(!!state.tip));
  };
  return { root, buttons: btns, retext, refresh };
}
