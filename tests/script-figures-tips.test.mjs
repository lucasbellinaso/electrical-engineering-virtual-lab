// Interface das figuras (seção U): legenda pelo menu, datatip no ponto da curva mais próximo do clique e menu do datatip. Sem DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPlot, legendState, legendAvailable } from '../experiments/script-studio/figures-plot.js';
import { createFigureView } from '../experiments/script-studio/figure-view.js';
import { nearestPoint, segmentDistance, HIT_TOLERANCE } from '../experiments/script-studio/figure-nearest.js';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const dir = new URL('../experiments/script-studio/', import.meta.url);
const read = (n) => readFile(new URL(n, dir), 'utf8');
const rt = Object.freeze({ ...runtime, ...support });
async function specOf(src) {
  runtime.resetFigures();
  const r = translate(src, { mode: 'fast', validate: true });
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  mod.main(rt, env, { env, decls: Object.create(null), write() {}, display() {}, publish() {} });
  return runtime.snapshotFigures()[0];
}
const shown = (layoutData) => layoutData.data.filter((t) => t.showlegend).length;

test('legenda: legendState/legendAvailable e a sobreposição só mudam a visualização (o spec não é tocado)', async () => {
  // Uma série com nome: sem legenda automática (ela exige mais de uma série), mas a legenda pode ser ligada pelo menu.
  const named = await specOf("plot([1 2 3], 'DisplayName', 'a');");
  const shownByScript = await specOf("plot([1 2 3]); hold('on'); plot([3 2 1]); legend('a', 'b');");
  const bare = await specOf('plot([1 2 3]);');
  const before = JSON.stringify(named);
  assert.equal(legendState(named), false); assert.equal(legendState(named, 'on'), true); assert.equal(legendState(shownByScript), true); assert.equal(legendState(shownByScript, 'off'), false);
  assert.equal(legendAvailable(named), true); assert.equal(legendAvailable(shownByScript), true); assert.equal(legendAvailable(bare), false);
  const off = buildPlot(shownByScript, { legendOverride: 'off' }); const none = buildPlot(shownByScript); const on = buildPlot(named, { legendOverride: 'on' });
  assert.equal(off.layout.showlegend, false); assert.equal(shown(off), 0);
  assert.equal(none.layout.showlegend, true); assert.equal(shown(none), 2);
  assert.equal(on.layout.showlegend, true); assert.equal(shown(on), 1);
  assert.equal(buildPlot(named).layout.showlegend, false);
  assert.equal(JSON.stringify(named), before);
});

test('legenda ligada pela interface mostra só as séries com nome; sem nomes não liga', async () => {
  const mixed = await specOf("plot([1 2 3], 'DisplayName', 'a'); hold('on'); plot([3 2 1]);");
  const r = buildPlot(mixed, { legendOverride: 'on' });
  assert.deepEqual(r.data.map((t) => !!t.showlegend), [true, false]);
  const bare = await specOf('plot([1 2 3]);');
  assert.equal(buildPlot(bare, { legendOverride: 'on' }).layout.showlegend, false);
  const polar = await specOf("polarplot(0:1, 1:2, 'DisplayName', 'p');");
  assert.equal(buildPlot(polar, { legendOverride: 'on' }).layout.showlegend, true);
  assert.equal(buildPlot(await specOf("subplot(2,1,1); plot(1:3); subplot(2,1,2); plot(1:3, 'DisplayName', 'q');"), { legendOverride: 'on' }).data.filter((t) => t.showlegend).length, 1);
});

test('figure-view: legenda alterna por figura, é cancelada por nova especificação e sobrevive a redesenho', async () => {
  const a = await specOf("plot([1 2 3]); hold('on'); plot([3 2 1]); legend('a', 'b');");
  const b = await specOf("plot([1 2 3]);");
  const said = [];
  const ctx = { tr: (k) => k, announce: (t) => said.push(t), num: String, tipMode: () => true, getPlotly: async () => { throw new Error('sem Plotly'); }, onError() {} };
  const v = createFigureView(ctx, 1, a, {});
  assert.equal(v.legend(), true); assert.equal(v.legendAvailable(), true);
  await v.toggleLegend(); assert.equal(v.legendOverride, 'off'); assert.equal(v.legend(), false);
  v.dirty = true; v.rendered = false; await v.draw(); assert.equal(v.legendOverride, 'off'); // redesenho (tema, idioma, seleção) preserva
  await v.toggleLegend(); assert.equal(v.legend(), true);
  assert.deepEqual(said.filter((m) => /^legend/.test(m)), ['legendOffMsg', 'legendOnMsg']);
  await v.toggleLegend(); v.setSpec(b);
  assert.equal(v.legendOverride, null); assert.equal(v.legendAvailable(), false);
});

test('figure-view: addPin não alterna, removePin e pinIndexAt', async () => {
  const spec = await specOf('plot([1 2 3]);');
  const ctx = { tr: (k) => k, announce() {}, num: String, tipMode: () => false, getPlotly: async () => { throw new Error('sem Plotly'); }, onError() {} };
  const v = createFigureView(ctx, 1, spec, {});
  assert.equal(v.addPin(0, 1, 2), true); assert.equal(v.addPin(0, 1, 2), false); assert.equal(v.pins.length, 1); // mesmo ponto: não remove
  assert.equal(v.addPin(0, 2, 3, 'right'), true); assert.equal(v.pins.length, 2);
  assert.equal(v.removePin(5), false); assert.equal(v.removePin(0), true); assert.deepEqual(v.pins, [{ axes: 0, x: 2, y: 3, side: 'right' }]);
  v.div = { layout: { annotations: [{ name: 'title' }, { name: 'pin:0' }, { name: 'pin:7' }] } };
  const at = (i) => ({ closest: () => ({ getAttribute: () => String(i) }) });
  assert.equal(v.pinIndexAt(at(1)), 0); assert.equal(v.pinIndexAt(at(2)), 7); assert.equal(v.pinIndexAt(at(0)), -1); assert.equal(v.pinIndexAt({ closest: () => null }), -1); assert.equal(v.pinIndexAt(null), -1);
});

test('nearestPoint: ponto mais próximo do clique, sobre a linha ou o marcador, ou nenhum', () => {
  const line = { xs: [0, 100, 200], ys: [100, 0, 100], lines: true };
  assert.equal(segmentDistance(50, 0, 0, 0, 100, 0), 0); assert.equal(segmentDistance(150, 3, 0, 0, 100, 0), Math.hypot(50, 3)); assert.equal(segmentDistance(5, 5, 1, 1, 1, 1), Math.hypot(4, 4));
  // no meio do segmento 0-1 (50, 50): sobre a curva; o vértice mais próximo (empate) é o primeiro
  assert.deepEqual(nearestPoint([line], 50, 50), { curve: 0, index: 0, dist: Math.hypot(50, 50) });
  const near1 = nearestPoint([line], 80, 12); assert.equal(near1.index, 1);
  assert.equal(nearestPoint([line], 50, 20), null); // 20 px de qualquer segmento (> tolerância)
  // sem linha: só vértices
  const dots = { xs: [0, 100], ys: [0, 0], lines: false };
  assert.equal(nearestPoint([dots], 50, 0), null); assert.equal(nearestPoint([dots], 95, 5).index, 1);
  // várias séries: a de menor alcance vence; gaps (NaN) quebram a linha
  const gap = { xs: [0, NaN, 100], ys: [0, NaN, 0], lines: true };
  assert.equal(nearestPoint([gap], 50, 0), null);
  assert.equal(nearestPoint([line, { xs: [78], ys: [10], lines: true }], 80, 12).curve, 1);
  assert.equal(nearestPoint([], 0, 0), null); assert.equal(nearestPoint([{ xs: [NaN], ys: [NaN], lines: true }], 0, 0), null);
  assert.ok(HIT_TOLERANCE >= 8 && HIT_TOLERANCE <= 20);
});

test('código: duplo clique restaura o zoom, menu do datatip e inserção sem eval', async () => {
  const view = await read('figure-view.js'); const figs = await read('figures.js'); const nearest = await read('figure-nearest.js');
  assert.match(view, /doubleClick: 'reset\+autosize'/);
  assert.doesNotMatch(view + figs + nearest, /\beval\(|new Function\(/);
  assert.match(figs, /id: 'insert-tip'/); assert.match(figs, /id: 'pin-del'/); assert.match(figs, /id: 'pin-del-all'/);
  assert.match(figs, /pinMenuTitle/);
  assert.match(figs, /plotMenu, \{ touch: false/g);
  // o item de inserção é o primeiro do menu e vem antes de Grade
  assert.match(figs, /id: 'insert-tip'[^\n]*\{ separator: true \}, \.\.\.tabMenuItems\(id\)/);
});
