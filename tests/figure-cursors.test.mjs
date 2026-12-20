// Medidor de dois cursores das figuras (assets/js/ui/figures/figure-cursors.js): lógica pura, sem DOM nem Plotly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { nearestIndexByX, stepIndex, makeCursor, moveToX, moveBySamples, resampleCursors, readout, formatQuantity, unitFromLabel, cursorLayers, cursorsApplicable } from '../assets/js/ui/figures/figure-cursors.js';
import { buildPlot } from '../assets/js/ui/figures/figures-plot.js';

const L = { t: 't', f: 'f', x: 'x', y: 'y', dT: 'ΔT', dY: 'ΔY', invDT: '1/ΔT', dF: 'Δf', dX: 'Δx', ratio: 'razão', decades: 'décadas', octaves: 'oitavas', slope: 'ΔY/Δx' };
const trace = (x, y, extra = {}) => ({ kind: 'line', name: '', x, y, ...extra });
const axis = (traces, extra = {}) => ({ cell: { m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0 }, traces, texts: [], grid: { x: true, y: true, minor: false }, legend: { show: false }, xscale: 'linear', yscale: 'linear', xlabel: 't (s)', ylabel: 'V (V)', xunit: 's', ...extra });
const specOf = (traces, extra) => ({ id: 1, axes: [axis(traces, extra)] });
const THEME = { dark: false, ink: '#172f43', paper: '#ffffff', line: '#dce4e7', muted: '#5b6d79', blue: '#1264a2' };

// Seno de 500 Hz com passo de 10 µs: picos em t = 0,5 ms + k·2 ms.
const N = 1001; const T = Array.from({ length: N }, (_, i) => i * 1e-5); const S = T.map((t) => 3.2 * Math.sin(2 * Math.PI * 500 * t));

test('amostra mais próxima por x, com NaN e x fora de ordem', () => {
  assert.equal(nearestIndexByX([0, 1, 2, 3], [0, 0, 0, 0], 2.4), 2);
  assert.equal(nearestIndexByX([0, 1, 2, 3], [0, NaN, 0, 0], 1.1), 2); // a amostra 1 (NaN) é ignorada
  assert.equal(nearestIndexByX([3, 1, 2], [0, 0, 0], 1.9), 2); // curva XY: x não monotônico
  assert.equal(nearestIndexByX([NaN], [NaN], 1), -1);
  assert.equal(stepIndex([0, 1, 2, 3, 4], [0, NaN, 0, 0, 0], 0, 1), 2); // pula NaN
  assert.equal(stepIndex([0, 1, 2], [0, 0, 0], 1, 10), 2); // para na ponta
  assert.equal(stepIndex([0, 1, 2], [0, 0, 0], 1, -10), 0);
});

test('referência: seno de 500 Hz, A e B em picos consecutivos dão 1/ΔT = 500 Hz e ΔT = 2 ms', () => {
  const spec = specOf([trace(T, S)]);
  const a = moveToX(makeCursor('A', { axes: 0, trace: 0, x: 0, y: 0 }, spec), spec, 0.0005);
  const b = moveToX(makeCursor('B', { axes: 0, trace: 0, x: 0, y: 0 }, spec), spec, 0.0025);
  assert.ok(Math.abs(a.y - 3.2) < 1e-9 && Math.abs(b.y - 3.2) < 1e-9);
  const r = readout(spec, [a, b], L, 'en');
  assert.deepEqual(r.rows.map((q) => q.key), ['A', 'B', 'dT', 'dY', 'invDT']);
  assert.equal(r.rows[2].text, 'ΔT = 2 ms');
  assert.equal(r.rows[3].text, 'ΔY = 0 V');
  assert.equal(r.rows[4].text, '1/ΔT = 500 Hz');
  assert.ok(r.lines[0].startsWith('A: t = 500 µs, y = 3.2 V'));
});

test('sinais: ΔT e ΔY são B − A; B < A mostra o módulo; ΔT = 0 não divide por zero', () => {
  const spec = specOf([trace([0, 1e-3, 2e-3], [0, 5, -1])]);
  const c = (id, i) => makeCursor(id, { axes: 0, trace: 0, x: spec.axes[0].traces[0].x[i], y: spec.axes[0].traces[0].y[i] }, spec);
  const r = readout(spec, [c('A', 2), c('B', 0)], L, 'en').rows;
  assert.equal(r.find((q) => q.key === 'dT').text, 'ΔT = -2 ms (|2 ms|)');
  assert.equal(r.find((q) => q.key === 'dY').text, 'ΔY = 1 V');
  assert.equal(r.find((q) => q.key === 'invDT').text, '1/ΔT = 500 Hz');
  const z = readout(spec, [c('A', 1), c('B', 1)], L, 'en').rows;
  assert.equal(z.find((q) => q.key === 'invDT').text, '1/ΔT = —');
  assert.equal(readout(spec, [], L).lines.length, 0);
  assert.equal(readout(spec, [c('A', 1)], L, 'en').rows.length, 1); // só A: sem diferenças
});

test('unidade do Y e do X vêm do último parêntese do rótulo; LaTeX e rótulo sem parêntese ficam sem unidade', () => {
  assert.equal(unitFromLabel('V (V)'), 'V'); assert.equal(unitFromLabel('Corrente (mA)'), 'mA'); assert.equal(unitFromLabel('tensão'), '');
  assert.equal(unitFromLabel('$v_{out}$ (V)'), ''); assert.equal(unitFromLabel(undefined), '');
  const spec = specOf([trace([0, 1], [0, 2])], { xunit: undefined, xlabel: 'tempo (s)', ylabel: 'ganho' });
  const a = makeCursor('A', { axes: 0, trace: 0, x: 1, y: 2 }, spec);
  assert.equal(readout(spec, [a], L, 'en').lines[0], 'A: t = 1 s, y = 2');
});

test('formatação: prefixos SI só para unidades do SI; ponto decimal em todos os idiomas', () => {
  assert.equal(formatQuantity(0.0025, 's', 'en'), '2.5 ms'); assert.equal(formatQuantity(0.0025, 's', 'pt-BR'), '2.5 ms');
  assert.equal(formatQuantity(1500, 'Hz', 'en'), '1.5 kHz'); assert.equal(formatQuantity(-6.3, 'V', 'en'), '-6.3 V');
  assert.equal(formatQuantity(3e-7, 's', 'en'), '300 ns'); assert.equal(formatQuantity(-20, 'dB', 'en'), '-20 dB'); assert.equal(formatQuantity(0.003, 'dB', 'en'), '0.003 dB');
  assert.equal(formatQuantity(NaN, 'V'), '—'); assert.equal(formatQuantity(0, 'V'), '0 V'); assert.equal(formatQuantity(0.5, ''), '0.5');
});

test('eixo de frequência em escala log: Δf, razão, décadas e oitavas; sem 1/ΔT', () => {
  const f = [1, 10, 100, 1000, 10000]; const spec = specOf([trace(f, [0, -3, -20, -40, -60])], { xunit: 'Hz', xscale: 'log', xlabel: 'f (Hz)', ylabel: 'dB (dB)' });
  const a = makeCursor('A', { axes: 0, trace: 0, x: 10, y: -3 }, spec); const b = makeCursor('B', { axes: 0, trace: 0, x: 1000, y: -40 }, spec);
  const r = readout(spec, [a, b], L, 'en').rows; const k = (key) => r.find((q) => q.key === key)?.text;
  assert.equal(k('dF'), 'Δf = 990 Hz'); assert.equal(k('ratio'), 'razão = 100'); assert.equal(k('decades'), 'décadas = 2'); assert.equal(k('octaves'), 'oitavas = 6.644');
  assert.equal(k('dY'), 'ΔY = -37 dB'); assert.equal(k('invDT'), undefined);
});

test('eixo sem unidade de tempo: Δx, Δy e inclinação; Y em escala log: razão', () => {
  const spec = specOf([trace([0, 2, 4], [1, 10, 100])], { xunit: undefined, xlabel: 'espaço', ylabel: 'ganho', yscale: 'log' });
  const a = makeCursor('A', { axes: 0, trace: 0, x: 0, y: 1 }, spec); const b = makeCursor('B', { axes: 0, trace: 0, x: 4, y: 100 }, spec);
  const r = readout(spec, [a, b], L, 'en').rows; const k = (key) => r.find((q) => q.key === key)?.text;
  assert.equal(k('dX'), 'Δx = 4'); assert.equal(k('dY'), 'ΔY: razão = 100'); assert.equal(k('slope'), 'ΔY/Δx = 24.75');
});

test('curvas diferentes: o nome aparece na leitura e ΔY é a diferença entre elas', () => {
  const spec = specOf([trace([0, 1, 2], [0, 1, 2], { name: 'Vout' }), trace([0, 1, 2], [5, 4, 3], { name: 'Vref' })]);
  const a = makeCursor('A', { axes: 0, trace: 0, x: 1, y: 1 }, spec); const b = makeCursor('B', { axes: 0, trace: 1, x: 1, y: 4 }, spec);
  const r = readout(spec, [a, b], L, 'en');
  assert.ok(r.lines[0].startsWith('A (Vout)') && r.lines[1].startsWith('B (Vref)'));
  assert.equal(r.rows.find((q) => q.key === 'dY').text, 'ΔY = 3 V'); assert.equal(r.rows.find((q) => q.key === 'dT').text, 'ΔT = 0 s');
});

test('arraste e teclado andam sobre a amostra da própria curva', () => {
  const spec = specOf([trace([0, 1, 2, 3, 4], [0, 1, 4, 9, 16])]);
  let a = makeCursor('A', { axes: 0, trace: 0, x: 1, y: 1 }, spec);
  a = moveToX(a, spec, 2.6); assert.deepEqual([a.x, a.y], [3, 9]);
  a = moveBySamples(a, spec, 1); assert.deepEqual([a.x, a.y], [4, 16]);
  a = moveBySamples(a, spec, 10); assert.equal(a.x, 4); // para na ponta
  a = moveBySamples(a, spec, -10); assert.equal(a.x, 0);
  assert.equal(moveToX(a, spec, NaN), a);
  const gone = specOf([]); assert.equal(moveToX(a, gone, 2), a);
});

test('nova simulação: o cursor fica no mesmo X, com Y reamostrado na curva de mesmo nome; curva que sumiu remove o cursor', () => {
  const v1 = specOf([trace([0, 1, 2], [0, 1, 2], { name: 'Vout' }), trace([0, 1, 2], [9, 9, 9], { name: 'I' })]);
  const a = makeCursor('A', { axes: 0, trace: 0, x: 1, y: 1 }, v1); const b = makeCursor('B', { axes: 0, trace: 1, x: 2, y: 9 }, v1);
  const v2 = specOf([trace([0, 0.5, 1, 1.5, 2], [0, 5, 10, 15, 20], { name: 'Vout' })]);
  const r = resampleCursors([a, b], v2);
  assert.deepEqual(r.cursors.map((c) => [c.id, c.x, c.y]), [['A', 1, 10]]); assert.deepEqual(r.lost, ['B']);
  const reorder = specOf([trace([0, 1], [7, 7], { name: 'I' }), trace([0, 1, 2], [0, 3, 6], { name: 'Vout' })]);
  assert.equal(resampleCursors([a], reorder).cursors[0].trace, 1); // acha pelo nome, não pelo índice
  assert.deepEqual(resampleCursors([a], { axes: [] }).lost, ['A']);
});

test('buildPlot com cursores: linhas, marcadores A e B e a caixa de leitura (saem no PNG/SVG); sem cursores nada muda', () => {
  const spec = specOf([trace(T, S, { name: 'v' })]);
  const plain = buildPlot(spec);
  assert.equal(plain.layout.shapes, undefined); assert.ok(!plain.data.some((t) => t.meta?.cursor));
  const a = makeCursor('A', { axes: 0, trace: 0, x: 0.0005, y: 3.2 }, spec); const b = makeCursor('B', { axes: 0, trace: 0, x: 0.0025, y: 3.2 }, spec);
  const lines = readout(spec, [a, b], L, 'en').lines;
  const p = buildPlot(spec, { cursors: [a, b], cursorLines: lines });
  assert.deepEqual(p.layout.shapes.map((s) => [s.name, s.x0, s.yref]), [['cursor:A', 0.0005, 'y domain'], ['cursor:B', 0.0025, 'y domain']]);
  assert.deepEqual(p.data.filter((t) => t.meta?.cursor).map((t) => [t.text[0], t.hoverinfo, t.showlegend]), [['A', 'skip', false], ['B', 'skip', false]]);
  const ann = p.layout.annotations.find((q) => q.name === 'cursor:readout'); assert.ok(ann.text.includes('1/ΔT = 500 Hz'));
  assert.equal(buildPlot(spec, { cursors: [a, b], cursorLines: lines, cursorInside: false }).layout.annotations.some((q) => q.name === 'cursor:readout'), false); // celular: leitura fora do gráfico
  // eixos 2, eixo y à direita e eixo X log
  const two = { id: 2, axes: [axis([trace([0, 1], [0, 1])]), axis([trace([1, 10, 100], [0, 1, 2], { yside: 'right' })], { xscale: 'log', yright: { ylabel: 'I (A)', yscale: 'linear' } })] };
  const c = makeCursor('A', { axes: 1, trace: 0, x: 10, y: 1, side: 'right' }, two);
  const q = cursorLayers(two, [c], { theme: THEME, text: ['x'] });
  assert.equal(q.shapes[0].xref, 'x2'); assert.equal(q.shapes[0].x0, 1); assert.equal(q.traces[0].yaxis, 'y18'); assert.equal(q.annotations[0].xref, 'x2 domain');
});

test('cursorsApplicable: barras, contornos, polares e figuras 3-D não aceitam cursores', () => {
  assert.equal(cursorsApplicable(specOf([trace([0, 1], [0, 1])])), true);
  assert.equal(cursorsApplicable(specOf([trace([0, 1], [0, 1], { kind: 'bar' })])), false);
  assert.equal(cursorsApplicable(specOf([trace([0, 1], [0, 1], { kind: 'contour' })])), false);
  assert.equal(cursorsApplicable({ axes: [axis([trace([0, 1], [0, 1])], { polar: true })] }), false);
  assert.equal(cursorsApplicable(null), false);
});

test('textos: pt-BR, en e es trazem as chaves do medidor', async () => {
  const loc = JSON.parse(await readFile(new URL('../assets/js/ui/figures/figures-locales.json', import.meta.url), 'utf8'));
  const keys = ['cursors', 'cursorsTip', 'cursorsOnMsg', 'cursorsOffMsg', 'cursorsNA', 'clearCursors', 'cursorsCleared', 'cursorAnnounce', 'cursorLost', 'cursorRestart', 'curT', 'curF', 'curX', 'curY', 'curDT', 'curDY', 'curInvDT', 'curDF', 'curDX', 'curRatio', 'curDecades', 'curOctaves', 'curSlope'];
  for (const l of ['pt-BR', 'en', 'es']) for (const k of keys) assert.ok(typeof loc[l][k] === 'string' && loc[l][k].length, `${l}.${k}`);
});
