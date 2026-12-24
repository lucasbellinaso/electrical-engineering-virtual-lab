// Painel Figuras do EEVL Scripts sem DOM: especificação -> Plotly (figures-plot.js), traduções e regras da CSP.
import { LINK_ORIGINS } from '../assets/js/remote-file.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlot, engineeringAxis, gridState, PALETTES, traceColor, DEFAULT_THEME } from '../assets/js/ui/figures/figures-plot.js';
import { createFigureView } from '../assets/js/ui/figures/figure-view.js';
import { ICONS } from '../assets/js/ui/figures/figure-icons.js';
import { PALETTE_SIZE } from '../assets/js/script/runtime/figures.js';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const dir = new URL('../assets/js/ui/figures/', import.meta.url);
const read = (n) => readFile(new URL(n, dir), 'utf8');
const rt = Object.freeze({ ...runtime, ...support });

test('engineering axes retain coordinates and distinguish close ticks after zoom', () => {
  const ms = engineeringAxis('s', [0.037495, 0.037535]);
  assert.equal(ms.label, 'ms');
  assert.equal(ms.format(.0375), '37.5');
  assert.equal(new Set(ms.text).size, ms.text.length);
  assert(ms.values.every(v => v >= .037495 && v <= .037535));
  assert.equal(engineeringAxis('s', [0, 0.000005]).label, 'µs');
  assert.equal(engineeringAxis('Hz', [3, 6], true).label, 'MHz');
  assert(engineeringAxis('Hz', [3.01, 3.02], true).values.length > 0);
  assert.equal(engineeringAxis('V', [0, 1]), null);
  assert.equal(engineeringAxis('s', [1, 1]), null);
});

async function specOf(src) {
  runtime.resetFigures();
  const r = translate(src, { mode: 'fast', validate: true });
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  mod.main(rt, env, { env, decls: Object.create(null), write() {}, display() {}, publish() {} });
  return runtime.snapshotFigures()[0];
}

test('paletas: sete cores por tema, como o runtime espera', () => {
  assert.equal(PALETTES.light.length, PALETTE_SIZE);
  assert.equal(PALETTES.dark.length, PALETTE_SIZE);
  assert.equal(PALETTES.light[0], '#1264a2'); assert.equal(PALETTES.dark[0], '#78beee'); // --blue do site
  assert.equal(traceColor({ colorIndex: 8 }, DEFAULT_THEME), PALETTES.light[1]);
  assert.equal(traceColor({ color: '#000000' }, { ...DEFAULT_THEME, dark: true, ink: '#e7f0f5' }), '#e7f0f5');
});

test('buildPlot: subplots, escalas log, grade, legenda, limites, datatips fixos e só traços SVG', async () => {
  const spec = await specOf("subplot(2, 1, 1); semilogx([1 10 100], [1 2 3], 'o-'); grid('on'); title('A'); xlabel('f'); legend('s'); xlim([1 100]);\nsubplot(2, 1, 2); stem([1 2 3]); bar([1 2 3]); hold('on'); stairs([3 2 1]); grid('off');");
  const { data, layout } = buildPlot(spec, { pins: [{ axes: 0, x: 10, y: 2 }], rev: '3' });
  assert.equal(layout.separators, '.,', 'ponto decimal independente do idioma');
  assert.ok(data.every((t) => t.type === 'scatter' || t.type === 'bar'), 'só scatter e bar (SVG)');
  assert.equal(layout.xaxis.type, 'log'); assert.deepEqual(layout.xaxis.range, [0, 2]);
  assert.equal(layout.xaxis.showgrid, true); assert.equal(layout.xaxis2.showgrid, false);
  assert.ok(layout.yaxis.domain[0] > layout.yaxis2.domain[1]);
  assert.equal(layout.showlegend, true);
  assert.equal(data[0].name, 's'); assert.equal(data[0].xaxis, 'x'); assert.equal(data.find((t) => t.xaxis === 'x2').yaxis, 'y2');
  const pin = layout.annotations.find((a) => a.name === 'pin:0');
  assert.equal(pin.x, 1); // coordenada em log10 num eixo logarítmico
  assert.equal(pin.captureevents, true);
  assert.ok(layout.annotations.some((a) => a.text === 'A'));
  assert.equal(layout.uirevision, `${spec.id}:3`);
  assert.equal(JSON.stringify(data).includes('undefined'), false);
  assert.equal(data.find((t) => t.type === 'scatter' && t.line && t.line.shape === 'hv') !== undefined, true);
});

test('buildPlot: NaN e Inf viram null; axis equal e tight', async () => {
  const spec = await specOf('plot([1 2 3], [1 NaN Inf]); axis("equal");');
  const { data, layout } = buildPlot(spec);
  assert.deepEqual(data[0].y, [1, null, null]);
  assert.equal(layout.yaxis.scaleanchor, 'x');
  const t = buildPlot(await specOf('plot([1 2 3], [4 5 9]); axis("tight");')).layout;
  assert.deepEqual(t.xaxis.range, [1, 3]); assert.deepEqual(t.yaxis.range, [4, 9]);
});

test('figures-locales.json: mesmas chaves e placeholders em pt-BR, en e es; chaves usadas existem', async () => {
  const loc = JSON.parse(await read('figures-locales.json'));
  const keys = Object.keys(loc.en).sort();
  for (const l of ['pt-BR', 'en', 'es']) {
    assert.deepEqual(Object.keys(loc[l]).sort(), keys, l);
    for (const k of keys) {
      assert.ok(loc[l][k].length, `${l}/${k}`);
      const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
      assert.equal(ph(loc[l][k]), ph(loc.en[k]), `placeholders ${l}/${k}`);
    }
  }
  for (const f of ['figures.js', 'figure-view.js', 'figure-window.js']) {
    const js = await read(f);
    for (const m of js.matchAll(/\btr\('(\w+)'/g)) assert.ok(m[1] in loc.en, `chave ausente: ${m[1]} (${f})`);
    for (const m of js.matchAll(/\bd\.(mb\w+)/g)) assert.ok(m[1] in loc.en, `chave ausente: ${m[1]}`);
    for (const m of js.matchAll(/\b(?:tip|key): '(\w+)'/g)) assert.ok(m[1] in loc.en, `chave de botão ausente: ${m[1]}`);
  }
});

test('figures.js: sem eval, Function, innerHTML, atributo style nem <style>; Plotly pelo caminho relativo do vendor', async () => {
  for (const f of ['figures.js', 'figures-plot.js', 'figure-view.js', 'figure-icons.js', 'figure-window.js']) {
    const js = await read(f);
    assert.ok(!/\beval\s*\(/.test(js) && !/new\s+Function/.test(js), f);
    assert.ok(!/innerHTML|insertAdjacentHTML/.test(js), f);
    assert.ok(!/setAttribute\('style'|\.cssText|\bstyle\s*=/.test(js.replace(/\/\/.*$/gm, '')), f);
  }
  const js = await read('figures.js');
  assert.match(js, /new URL\('\.\.\/\.\.\/\.\.\/vendor\/plotly-2\.35\.2\.min\.js', import\.meta\.url\)/);
  const css = await read('figures.css');
  assert.ok(!/@import|url\(http/.test(css));
  const app = await readFile(new URL('../experiments/scripts/app.js', import.meta.url), 'utf8');
  assert.match(app, /createFigurePanel/);
  const html = await readFile(new URL('../experiments/scripts/index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes('unsafe-'), 'CSP intacta');
});

test('grade da figura: gridState e gridOverride só mudam a visualização (o spec do runtime não é tocado)', async () => {
  const spec = await specOf("subplot(2, 1, 1); plot([1 2 3]); grid('on'); subplot(2, 1, 2); plot([3 2 1]); grid('off');");
  const before = JSON.stringify(spec);
  assert.equal(gridState(spec), true); assert.equal(gridState(spec, 'off'), false); assert.equal(gridState(spec, 'on'), true);
  const off = buildPlot(spec, { gridOverride: 'off' }).layout; const on = buildPlot(spec, { gridOverride: 'on' }).layout; const none = buildPlot(spec).layout;
  assert.deepEqual([off.xaxis.showgrid, off.yaxis.showgrid, off.xaxis2.showgrid, off.yaxis2.showgrid], [false, false, false, false]);
  assert.deepEqual([on.xaxis.showgrid, on.yaxis.showgrid, on.xaxis2.showgrid, on.yaxis2.showgrid], [true, true, true, true]);
  assert.deepEqual([none.xaxis.showgrid, none.xaxis2.showgrid], [true, false]);
  assert.equal(JSON.stringify(spec), before);
  const bare = await specOf("plot([1 2 3]); grid('off');");
  assert.equal(gridState(bare), false);
});

test('figure-view: nova especificação do script cancela a grade do botão e descarta datatips de eixos que sumiram', async () => {
  const two = await specOf("subplot(2, 1, 1); plot([1 2 3]); grid('off'); subplot(2, 1, 2); plot([3 2 1]); grid('off');");
  const one = await specOf('plot([1 2 3]); grid("on");');
  const ctx = { tr: (k) => k, announce() {}, num: String, tipMode: () => true, getPlotly: async () => { throw new Error('sem Plotly'); }, onError() {} };
  const v = createFigureView(ctx, 1, two, {});
  assert.equal(v.grid(), false);
  await v.toggleGrid(); assert.equal(v.gridOverride, 'on'); assert.equal(v.grid(), true);
  await v.toggleGrid(); assert.equal(v.gridOverride, 'off'); assert.equal(v.grid(), false);
  v.pins.push({ axes: 1, x: 1, y: 1 }, { axes: 0, x: 1, y: 1 });
  v.setSpec(one);
  assert.equal(v.gridOverride, null); assert.equal(v.grid(), true); assert.deepEqual(v.pins, [{ axes: 0, x: 1, y: 1 }]); assert.equal(v.rev, 1);
});

const LINKS = ` ${LINK_ORIGINS.join(' ')}`;
test('janela da figura: mesma CSP do EEVL Scripts, sem unsafe-*, ícones do sprite e protocolo do canal', async () => {
  const csp = (h) => /Content-Security-Policy" content="([^"]+)"/.exec(h)[1];
  const win = await read('figure-window.html'); const idx = await readFile(new URL('../experiments/scripts/index.html', import.meta.url), 'utf8');
  assert.equal(csp(idx).split(LINKS).length, 2);   // a página principal alcança também as três origens de «Abrir de link», e só elas a mais; as páginas auxiliares não usam a rede
  assert.equal(csp(win), csp(idx).replace(LINKS, '')); assert.ok(!win.includes('unsafe-'));
  assert.ok(!/<style|style=|<script(?![^>]*src=)/.test(win), 'sem estilo nem script inline');
  assert.match(win, /figure-window\.js/);
  for (const n of ['f-grid', 'f-tip', 'f-tip-clear', 'f-png', 'f-expand', 'f-window', 'f-close']) assert.ok(ICONS[n] && ICONS[n].length, n);
  const js = await read('figure-window.js'); const fig = await read('figures.js');
  for (const t of ['hello', 'bye', 'state', 'prefs', 'studio']) { assert.ok(js.includes(`'${t}'`) || fig.includes(`'${t}'`), t); }
  assert.match(fig, /export const FIGURE_CHANNEL = 'eevl-script-studio-figures'/);
});

test('buildPlot: histogram, errorbar, fill, yyaxis, polar e contour usam só traços SVG (nada de WebGL)', async () => {
  const types = (d) => d.map((t) => t.type);
  const h = buildPlot(await specOf("histogram([1 2 2 3 4 4 4], 3, 'Normalization', 'pdf');"));
  assert.deepEqual(types(h.data), ['bar']); assert.equal(h.layout.barmode, 'overlay'); assert.match(h.data[0].marker.color, /^rgba\(/);
  const e = buildPlot(await specOf("errorbar(1:3, [1 2 3], [0.1 0.2 0.3], [0.3 0.2 0.1]);"));
  assert.deepEqual(e.data[0].error_y.array, [0.3, 0.2, 0.1]); assert.deepEqual(e.data[0].error_y.arrayminus, [0.1, 0.2, 0.3]); assert.equal(e.data[0].type, 'scatter');
  const f = buildPlot(await specOf("fill([0 1 1], [0 0 1], 'b', 'FaceAlpha', 0.3);"));
  assert.equal(f.data[0].fill, 'toself'); assert.deepEqual(f.data[0].x, [0, 1, 1, 0]);
  const yy = buildPlot(await specOf("plot(1:3); yyaxis('right'); plot(1:3, [10 20 30]); ylabel('d'); ylim([0 40]);"));
  assert.equal(yy.data[1].yaxis, 'y17'); assert.equal(yy.layout.yaxis17.side, 'right'); assert.equal(yy.layout.yaxis17.overlaying, 'y');
  assert.deepEqual(yy.layout.yaxis17.range, [0, 40]); assert.equal(yy.layout.yaxis17.title.text, 'd');
  const p = buildPlot(await specOf("polarplot([0 pi/2 pi], [1 2 1]); grid('off');"));
  assert.equal(p.data[0].type, 'scatterpolar'); assert.deepEqual(p.data[0].theta, [0, 90, 180]); assert.equal(p.layout.polar.angularaxis.showgrid, false);
  assert.equal(p.layout.xaxis, undefined);
  assert.equal(buildPlot(await specOf("polarplot(0:1, 1:2);"), { gridOverride: 'off' }).layout.polar.radialaxis.showgrid, false);
  const src = '[X, Y] = meshgrid(-2:1:2); Z = X.^2 + Y.^2;';
  const c = buildPlot(await specOf(`${src} contour(X, Y, Z, [1 2 3]);`));
  assert.equal(c.data[0].type, 'contour'); assert.equal(c.data[0].contours.coloring, 'lines'); assert.equal(c.data[0].showscale, false);
  const irr = buildPlot(await specOf(`${src} contour(X, Y, Z, [1 2 6]);`));
  assert.equal(irr.data.length, 3); assert.ok(irr.data.every((t) => t.contours.coloring === 'none'));
  const cf = buildPlot(await specOf(`${src} contourf(X, Y, Z, 4);`));
  assert.equal(cf.data[0].contours.coloring, 'fill'); assert.equal(cf.data[0].contours.size, 2);
  for (const b of [h, e, f, yy, p, c, irr, cf]) {
    assert.ok(b.data.every((t) => ['scatter', 'bar', 'scatterpolar', 'contour'].includes(t.type)), 'sem scatter3d/scattergl/surface');
    assert.equal(JSON.stringify(b).includes('undefined'), false);
  }
});

test('o Plotly do EEVL Scripts é o bundle SVG com os traços usados (polar e contour sem WebGL no código do EEVL Scripts)', async () => {
  const src = await read('figures-plot.js');
  assert.doesNotMatch(src, /scattergl|scatter3d|surface|mesh3d|heatmapgl|pointcloud/);
});
