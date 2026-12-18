// Galeria de figuras embutida (aba Comparar do Fast Sim): desenha uma lista de especificações de figura, uma sob a outra, com o mesmo
// renderizador do painel Figuras (figure-view.js + figures-plot.js: subplots, eixos, rótulos LaTeX, legenda, datatips). Genérica: a página
// entrega as especificações; nada aqui conhece aplicativos. Sem innerHTML nem estilo inline (CSP).
// createFigureGallery({host, label}) -> {setSpecs(specs: {id, spec}[]), refresh(), dispose(), views()}
import {DEFAULT_THEME} from './figures-plot.js';
import {createFigureView, el, readTheme, currentLang, makeTr, loadLocales, registerPlotlyLocales} from './figure-view.js?v=1.1.184';
import {loadPlotly} from './figures.js?v=1.1.183';

export function createFigureGallery({host, label = ''} = {}) {
  let locales = null, plotly = null;
  const views = new Map();   // id -> visão da figura
  const state = {errors: [], renders: 0};
  const ready = loadLocales().then((j) => { locales = j; }).catch((e) => state.errors.push(String(e)));
  const tr = makeTr(() => locales);
  const ctx = {
    tr, theme: () => readTheme(DEFAULT_THEME), lang: currentLang, defaults: DEFAULT_THEME,
    num: (v) => new Intl.NumberFormat('en', {maximumSignificantDigits: 6, useGrouping: false}).format(v),
    announce: () => {}, tipMode: () => true, cursorMode: () => false, onCursors: () => {}, onExport: () => {},
    onError: (e) => state.errors.push(String(e?.message ?? e)), onDrawn: () => { state.renders += 1; },
    async getPlotly() {
      if (!plotly) { plotly = await loadPlotly(); await ready; if (locales) registerPlotlyLocales(plotly, locales); }
      return plotly;
    },
  };
  function drop(id) {
    const v = views.get(id); if (!v) return;
    v.dispose(); try { plotly?.purge(v.div); } catch { /* ignora */ }
    v.div.remove(); views.delete(id);
  }
  /** Troca o conjunto de figuras: reaproveita a visão de mesmo id (setSpec) e remove as que sumiram. */
  function setSpecs(list) {
    const keep = new Set(list.map((f) => f.id));
    for (const id of [...views.keys()]) if (!keep.has(id)) drop(id);
    for (const {id, spec} of list) {
      const v = views.get(id);
      if (v) { const {gridOverride, legendOverride} = v; v.setSpec(spec); v.gridOverride = gridOverride; v.legendOverride = legendOverride; v.draw(); continue; }
      const div = el('div', 'fig-gallery-plot', {tabindex: '0', role: 'img', 'aria-label': `${label} ${id}`.trim(), 'data-fig': String(id)});
      host.append(div);
      const nv = createFigureView(ctx, id, spec, div); views.set(id, nv); nv.draw();
    }
    for (const {id} of list) host.append(views.get(id).div);   // mantém a ordem
  }
  return {
    setSpecs, views: () => views, state,
    /** Redesenha tudo (idioma ou tema mudou, ou o painel ficou visível). */
    refresh() { for (const v of views.values()) { v.dirty = true; v.rendered = false; v.draw(); } },
    dispose() { for (const id of [...views.keys()]) drop(id); },
  };
}
