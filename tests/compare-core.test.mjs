import test from 'node:test';
import assert from 'node:assert/strict';
import {resample, compareSignal, metricValue, diffParams, diffWorkspace, commonSignals, compareFigureSpecs} from '../assets/js/ui/compare-core.js';

const linspace = (a, b, n) => Float64Array.from({length: n}, (_, i) => a + (b - a) * i / (n - 1));
const near = (actual, expected, tol, msg = '') => assert.ok(Math.abs(actual - expected) <= tol, `${msg} got ${actual}, expected ${expected} ± ${tol}`);
const sig = (label, x, y, discrete) => ({label, x, y, discrete});
const run = (series, workspace = [], params = {}) => ({series, workspace, params});

test('sine vs same sine + 0.1 on grids of 2001 and 1001 points: max, RMS and final error are 0.1', () => {
  const f = (t) => Math.sin(2 * Math.PI * 5 * t);
  const xr = linspace(0, 1, 2001), xc = linspace(0, 1, 1001);
  const ref = run([sig('v', xr, xr.map(f))]);
  const cur = run([sig('v', xc, xc.map((t) => f(t) + 0.1))]);
  const c = compareSignal(ref, cur, 'v');
  near(metricValue('maxError', c), 0.1, 1e-4, 'maxError');
  near(metricValue('rmsError', c), 0.1, 1e-4, 'rmsError');
  near(metricValue('finalDiff', c), 0.1, 1e-4, 'finalDiff');
  assert.equal(c.partial, false);
});

test('sine vs sine shifted by phi: max error 2|sin(phi/2)|, RMS sqrt(2)|sin(phi/2)|', () => {
  const phi = 1, x = linspace(0, 2 * Math.PI, 2001);
  const ref = run([sig('v', x, x.map((t) => Math.sin(t)))]);
  const cur = run([sig('v', x, x.map((t) => Math.sin(t + phi)))]);
  const c = compareSignal(ref, cur, 'v');
  near(Math.abs(metricValue('maxError', c)), 2 * Math.abs(Math.sin(phi / 2)), 1e-3, 'maxError');
  near(metricValue('rmsError', c), Math.SQRT2 * Math.abs(Math.sin(phi / 2)), 1e-3, 'rmsError');
});

test('exponential tau=1 vs tau=2 on [0,10]: final difference, and largest error of 1/4 at t = 2 ln 2', () => {
  const x = linspace(0, 10, 10001);
  const step = (tau) => x.map((t) => 1 - Math.exp(-t / tau));
  const ref = run([sig('v', x, step(2))]), cur = run([sig('v', x, step(1))]);
  const c = compareSignal(ref, cur, 'v');
  near(metricValue('finalDiff', c), (1 - Math.exp(-10)) - (1 - Math.exp(-5)), 1e-3, 'finalDiff');
  near(metricValue('maxError', c), 0.25, 1e-3, 'maxError');
  let k = 0;
  for (let i = 1; i < c.err.length; i++) if (Math.abs(c.err[i]) > Math.abs(c.err[k])) k = i;
  near(c.x[k], 2 * Math.log(2), 1e-2, 'instant of max error');
});

test('resample: linear interpolation is exact for a straight line', () => {
  const xs = [0, 1, 2, 3], ys = xs.map((x) => 2 * x + 1);
  const out = resample(xs, ys, [0.5, 1.5, 2.7]);
  near(out[0], 2, 1e-12); near(out[1], 4, 1e-12); near(out[2], 6.4, 1e-12);
});

test('resample: NaN outside [first, last]', () => {
  const out = resample([0, 1, 2], [5, 7, 9], [-1, 2.5, 3]);
  assert.ok(Number.isNaN(out[0]) && Number.isNaN(out[1]) && Number.isNaN(out[2]));
});

test('resample: hold keeps the previous sample for discrete signals', () => {
  const xs = [0, 1, 2], ys = [5, 7, 9];
  assert.deepEqual([...resample(xs, ys, [0, 0.5, 1, 1.5, 2], true)], [5, 5, 7, 7, 9]);
  assert.deepEqual([...resample(xs, ys, [0.5], false)], [6]);
});

test('compareSignal: a shorter cur window is partial; windows without overlap or a missing label give null', () => {
  const ref = run([sig('v', linspace(0, 10, 1001), linspace(0, 10, 1001))]);
  const cur = run([sig('v', linspace(2, 5, 301), linspace(2, 5, 301))]);
  const c = compareSignal(ref, cur, 'v');
  assert.equal(c.partial, true);
  assert.equal(c.t0, 2); assert.equal(c.t1, 5);
  assert.equal(c.x.length, 301);
  assert.ok(c.err.every((e) => Math.abs(e) < 1e-12));
  assert.equal(compareSignal(run([sig('v', [0, 1], [0, 1])]), run([sig('v', [2, 3], [0, 1])]), 'v'), null);
  assert.equal(compareSignal(ref, cur, 'missing'), null);
});

test('diffParams lists only changed keys, one-sided keys included; all:true lists everything', () => {
  const ref = {R: 10, C: 1e-6, L: 'x'}, cur = {R: 10, C: 2e-6, K: 3};
  const d = diffParams(ref, cur);
  assert.deepEqual(d.map((r) => r.key), ['C', 'K', 'L']);
  assert.deepEqual(d[1], {key: 'K', ref: undefined, cur: 3, same: false});
  assert.deepEqual(d[2], {key: 'L', ref: 'x', cur: undefined, same: false});
  const all = diffParams(ref, cur, {all: true});
  assert.deepEqual(all.map((r) => r.key), ['C', 'K', 'L', 'R']);
  assert.equal(all[3].same, true);
});

test('diffWorkspace: scalar vars on both sides, sorted by |pct|, pct null when ref is 0', () => {
  const ref = [
    {name: 'V', kind: 'var', last: 2}, {name: 'I', kind: 'var', last: 0}, {name: 'P', kind: 'var', last: 4},
    {name: 'Z', kind: 'var', last: 0}, {name: 'Vec', kind: 'var', rows: 3, cols: 1, last: 1},
    {name: 'Gone', kind: 'var', last: 1}, {name: 'Sig', kind: 'plot', last: 1},
  ];
  const cur = [
    {name: 'V', kind: 'var', last: 3}, {name: 'I', kind: 'var', last: 0.5}, {name: 'P', kind: 'var', last: 3},
    {name: 'Z', kind: 'var', last: 0}, {name: 'Vec', kind: 'var', rows: 3, cols: 1, last: 9},
    {name: 'New', kind: 'var', last: 7}, {name: 'Sig', kind: 'var', last: 5},
  ];
  const d = diffWorkspace(ref, cur);
  assert.deepEqual(d.map((r) => r.name), ['I', 'V', 'P']);
  assert.equal(d[0].pct, null);
  assert.equal(d[1].pct, 50);
  assert.equal(d[2].pct, -25);
  assert.equal(d[1].diff, 1);
  const all = diffWorkspace(ref, cur, {all: true});
  assert.deepEqual(all.map((r) => r.name), ['I', 'V', 'P', 'Z']);
  assert.equal(all[3].pct, 0);
});

test('commonSignals: labels present in both runs, in the order of cur', () => {
  const ref = run([sig('v', [0], [0]), sig('old', [0], [0]), sig('i', [0], [0])]);
  const cur = run([sig('i', [0], [0]), sig('v', [0], [0]), sig('new', [0], [0])]);
  assert.deepEqual(commonSignals(ref, cur), ['i', 'v']);
});

const fig = (names) => ({id: 1, axes: [{traces: names.map((n, i) => ({kind: 'line', name: n, x: [0, 1], y: [i, i + 1], colorIndex: i, lineStyle: '-'})), legend: {show: false}, nextColor: names.length}]});

test('compareFigureSpecs: curves of recorded signals are repeated once per run, named "curve [run]", legend on, input untouched', () => {
  const spec = fig(['v', 'misc']);
  const before = structuredClone(spec);
  const r1 = {name: 'Run 1', series: [sig('v', [0, 1], [5, 6])]}, r2 = {name: 'Run 2', series: [sig('v', [0, 1], [7, 8])]};
  const {specs, added} = compareFigureSpecs([spec], [r1, r2], {currentName: 'Atual'});
  assert.deepEqual(spec, before);
  assert.equal(added, 2);
  const ax = specs[0].axes[0];
  assert.deepEqual(ax.traces.map((t) => t.name), ['v [Atual]', 'misc', 'v [Run 1]', 'v [Run 2]']);
  assert.notEqual(ax.traces[2].lineStyle, ax.traces[3].lineStyle);
  assert.equal(ax.traces[2].colorIndex, ax.traces[0].colorIndex);
  assert.deepEqual(ax.traces[3].y, [7, 8]);
  assert.equal(ax.legend.show, true);
});

test('compareFigureSpecs: one saved run already gives a legend naming it; without the current run only the saved curves remain; subplots all handled', () => {
  const spec = {id: 2, axes: [fig(['a']).axes[0], fig(['b', 'a']).axes[0], {dim3: true, traces: [{name: 'a'}]}]};
  const r = {name: 'Run 1', series: [sig('a', [0, 1], [1, 1])]};
  const withCur = compareFigureSpecs([spec], [r], {currentName: 'Atual'});
  assert.equal(withCur.added, 2);
  assert.deepEqual(withCur.specs[0].axes[1].traces.map((t) => t.name), ['b', 'a [Atual]', 'a [Run 1]']);
  assert.equal(withCur.specs[0].axes[2].traces.length, 1);
  const only = compareFigureSpecs([spec], [r], {currentName: ''});
  assert.deepEqual(only.specs[0].axes[0].traces.map((t) => t.name), ['a [Run 1]']);
});

test('compareFigureSpecs: no matching signal leaves the figure as is; overlays the Figures panel already drew are not duplicated', () => {
  const r = {name: 'Run 1', series: [sig('a', [0, 1], [1, 1])]};
  const none = compareFigureSpecs([fig(['zzz'])], [r], {currentName: 'Atual'});
  assert.equal(none.added, 0);
  assert.deepEqual(none.specs[0].axes[0].traces.map((t) => t.name), ['zzz']);
  const drawn = fig(['a', 'a [Run 1]']);
  const out = compareFigureSpecs([drawn], [r], {currentName: 'Atual', allRuns: [r]});
  assert.deepEqual(out.specs[0].axes[0].traces.map((t) => t.name), ['a [Atual]', 'a [Run 1]']);
});

test('compareFigureSpecs: a run saved with the figures its script drew gives every curve of them, whatever the name, in the same place', () => {
  const tr = (name, y, kind = 'line') => ({kind, name, x: [0, 1], y, lineStyle: '-', colorIndex: 0, marker: 'none'});
  const fig = (...ts) => ({axes: [{traces: ts, legend: {show: false}}]}), cur = fig(tr('', [1, 1]), tr('eff', [2, 2]), tr('only now', [3, 3]));
  const run = {name: 'Sombra', series: [{label: 'eff', x: [0, 1], y: [9, 9]}], figures: [fig(tr('', [5, 5]), tr('eff', [6, 6]))]};
  const {specs, added} = compareFigureSpecs([cur], [run], {currentName: 'Atual'});
  assert.equal(added, 2);
  assert.deepEqual(specs[0].axes[0].traces.map((t) => [t.name, t.y[0]]), [['Atual', 1], ['eff [Atual]', 2], ['only now', 3], ['Sombra', 5], ['eff [Sombra]', 6]]);
  assert.deepEqual(compareFigureSpecs([cur], [run]).specs[0].axes[0].traces.map((t) => t.name), ['only now', 'Sombra', 'eff [Sombra]']);
  assert.equal(compareFigureSpecs([fig(tr('eff', [2, 2]))], [{...run, figures: [fig(tr('eff', [6, 6], 'bar'))]}]).specs[0].axes[0].traces[0].y[0], 9, 'another kind of curve: the signal of that name');
});

test('métrica RMS com lacuna interna: o intervalo sem dados não é ligado por trapézio nem entra na duração', () => {
  const x = Array.from({length: 11}, (_, i) => i);   // 0..10
  const ref = {series: [{label: 'v', x, y: x.map(() => 0)}]};
  // o erro é 1 nas amostras de 0 a 2 e de 8 a 10, e a corrente não tem dados (NaN) de 3 a 7
  const cur = {series: [{label: 'v', x, y: x.map((t) => (t >= 3 && t <= 7 ? NaN : 1))}]};
  const c = compareSignal(ref, cur, 'v');
  assert.ok(c.partial && c.x.length === 6);
  assert.deepEqual([...c.brk], [0, 0, 0, 1, 0, 0]);
  assert.ok(Math.abs(metricValue('rmsError', c) - 1) < 1e-12, `RMS ${metricValue('rmsError', c)} (ligando a lacuna daria 1 com dado inventado, mas a duração incluiria 5 s sem dados)`);
  // sem a quebra, o erro de um trecho curto e outro com valor 3 daria a média errada: aqui os dois trechos pesam só pelo tempo coberto (2 s com erro 1 e 2 s com erro 3)
  const cur2 = {series: [{label: 'v', x, y: x.map((t) => (t >= 3 && t <= 7 ? NaN : t <= 2 ? 1 : 3))}]};
  const c2 = compareSignal(ref, cur2, 'v');
  assert.ok(Math.abs(metricValue('rmsError', c2) - Math.sqrt((2 * 1 + 2 * 9) / 4)) < 1e-12, `RMS com lacuna ${metricValue('rmsError', c2)}`);
});

test('métrica RMS: lacuna só na referência entre duas amostras adjacentes da corrente corta o intervalo; sem intervalo coberto o RMS é amostral e partial é verdadeiro', () => {
  const ref = {series: [{label: 'v', x: [0, 1, 2, 3, 4], y: [0, 0, NaN, 0, 0]}]}, cur = {series: [{label: 'v', x: [0, 4], y: [1, 3]}]};
  const c = compareSignal(ref, cur, 'v');
  assert.deepEqual([...c.brk], [0, 1]);
  assert.equal(c.covered, 0);
  assert.ok(c.partial, 'a lacuna da referência marca a comparação como parcial');
  assert.ok(Math.abs(metricValue('rmsError', c) - Math.sqrt((1 + 9) / 2)) < 1e-12, 'só amostral: raiz da média dos quadrados dos dois pares');
  // com grades iguais e a mesma lacuna da referência, o intervalo coberto antes e depois pesa pelo tempo coberto
  const x = [0, 1, 2, 3, 4, 5, 6];
  const ref2 = {series: [{label: 'v', x, y: [0, 0, 0, NaN, 0, 0, 0]}]}, cur2 = {series: [{label: 'v', x, y: x.map((t) => (t <= 2 ? 1 : 3))}]};
  const c2 = compareSignal(ref2, cur2, 'v');
  assert.equal(c2.covered, 4);
  assert.ok(Math.abs(metricValue('rmsError', c2) - Math.sqrt((2 * 1 + 2 * 9) / 4)) < 1e-12, `RMS ${metricValue('rmsError', c2)}`);
});
