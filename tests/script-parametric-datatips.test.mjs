import test from 'node:test';
import assert from 'node:assert/strict';
import { poleCharacteristics } from '../assets/js/core/analysis.js';
import { runScript } from './helpers/run-script.mjs';
import * as F from '../assets/js/script/runtime/figures.js';
import { buildPlot } from '../experiments/script-studio/figures-plot.js';
import { dataTipText } from '../experiments/script-studio/figure-datatips.js';
import { createFigureView } from '../experiments/script-studio/figure-view.js';
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
async function spec(source, mode = 'fast') {
  const result = await runScript(source, { mode });
  assert.equal(result.error, null);
  return F.snapshotFigures()[0];
}
test('características analíticas, conjugados, instabilidade e singularidades', () => {
  const a = poleCharacteristics(-1, Math.sqrt(3));
  near(a.wn, 2); near(a.zeta, 0.5); near(a.tau, 1); near(a.overshoot, 16.303353482158);
  assert.deepEqual(a, poleCharacteristics(-1, -Math.sqrt(3)));
  near(poleCharacteristics(-2, 0).tau, 0.5);
  assert.equal(poleCharacteristics(-2, 0).overshoot, 0);
  assert.equal(poleCharacteristics(1, 2).status, 'unstable');
  assert.equal(poleCharacteristics(1, 2).tau, null);
  assert.equal(poleCharacteristics(0, 2).overshoot, null);
  assert.ok(Number.isNaN(poleCharacteristics(0, 0).zeta));
  const dt = 0.1, r = Math.exp(-dt), w = Math.sqrt(3) * dt;
  const d = poleCharacteristics(r * Math.cos(w), r * Math.sin(w), dt);
  near(d.wn, a.wn); near(d.zeta, a.zeta); near(d.tau, a.tau); near(d.overshoot, a.overshoot);
  assert.equal(poleCharacteristics(0, 0, dt).status, 'undefined');
  assert.throws(() => poleCharacteristics(NaN, 0), RangeError);
});
test('rlocus associa K e características ao ponto em Run e Fast Run, sem K nos marcadores', async () => {
  const src = 'G=tf(1,[1 2 0]); rlocus(G,[4 0 1]);';
  const a = await spec(src, 'debug'), b = await spec(src);
  assert.deepEqual(a, b);
  for (const t of a.axes[0].traces.filter((t) => t.dataTips)) {
    assert.deepEqual(t.dataTips[0].values, [4, 0, 1]);
    near(t.dataTips[1].values[0], 0.5);
    near(t.dataTips[2].values[0], 2);
    near(t.dataTips[3].values[0], 1);
    near(t.dataTips[4].values[0], 16.303353482158);
  }
  assert.equal(a.axes[0].traces.at(-1).dataTips, null);
  const clone = structuredClone(a); F.restoreFigures([clone]); assert.deepEqual(F.snapshotFigures()[0], a);
  const plot = buildPlot(a, { pins: [{ axes: 0, trace: 0, index: 0, x: a.axes[0].traces[0].x[0], y: a.axes[0].traces[0].y[0] }] });
  assert.match(plot.data[0].customdata[0], /K: 4/);
  assert.match(plot.data[0].customdata[0], /Overshoot \(2nd order\): 16.3034 %/);
  assert.match(plot.layout.annotations.find((a) => a.name === 'pin:0').text, /τ: 1 s/);
  assert.match(plot.data[0].hovertemplate, /%\{customdata\}/);
});
test('rlocus discreto mantém plano z e usa características de log(z)/Ts', async () => {
  const s = await spec('G=tf(1,[1 -0.5],0.1); rlocus(G,[0 0.25]);');
  const t = s.axes[0].traces[0];
  near(t.x[0], 0.5); near(t.dataTips[2].values[0], -Math.log(0.5) / 0.1);
  near(t.dataTips[3].values[0], -0.1 / Math.log(0.5));
});
test('Bode e margin mostram módulo linear além de dB; Nyquist/Nichols preservam ω', async () => {
  for (const mode of ['debug', 'fast']) {
    for (const command of ['bode(G,[1 2])', 'margin(G)']) {
      const s = await spec(`G=tf(2,[1 1]); ${command};`, mode);
      const t = s.axes[0].traces[0];
      t.x.forEach((w, i) => { near(t.dataTips[0].values[i], 2 / Math.hypot(1, w)); near(t.y[i], 20 * Math.log10(t.dataTips[0].values[i])); });
      assert.equal(s.axes[1].traces[0].dataTips, null);
    }
  }
  const n = await spec('G=tf(1,[1 1]); nyquist(G,[1 2 3]);');
  assert.deepEqual(n.axes[0].traces[0].dataTips[0].values, [1, 2, 3]);
  assert.deepEqual(n.axes[0].traces[1].dataTips[0].values, [-3, -2, -1]);
  const c = await spec('G=tf(1,[1 1]); nichols(G,[1 2 3]);');
  assert.deepEqual(c.axes[0].traces[0].dataTips[0].values, [1, 2, 3]);
});
test('redução de pontos preserva alinhamento dos metadados, inclusive coordenadas repetidas', () => {
  for (const kind of ['line', 'scatter']) {
    F.resetFigures();
    const n = 50000, x = Array.from({ length: n }, (_, i) => i), y = x.map((i) => Math.sin(i));
    const t = F.addSeries({ kind, x, y, dataTips: [{ label: 'parameter', values: x.map((i) => 2 * i) }] });
    assert.equal(t.dataTips[0].values.length, t.x.length);
    t.x.forEach((v, i) => assert.equal(t.dataTips[0].values[i], 2 * v));
  }
  assert.equal(dataTipText({ dataTips: [{ label: '<b>', unit: '<s>', values: ['<script>'] }] }, 0), '&lt;b&gt;: &lt;script&gt;');
});
test('datatips fixos distinguem pontos coincidentes com parâmetros diferentes', async () => {
  const s = await spec('G=tf(1,[1 2 0]); rlocus(G,[4 4]);');
  const ctx = { tr: (k) => k, announce() {}, num: String, tipMode: () => true, getPlotly: async () => { throw Error('sem DOM'); }, onError() {} };
  const v = createFigureView(ctx, 1, s, {});
  const t = s.axes[0].traces[0];
  assert.equal(v.addPin(0, t.x[0], t.y[0], 'left', 0, 0), true);
  assert.equal(v.addPin(0, t.x[1], t.y[1], 'left', 0, 1), true);
  assert.equal(v.addPin(0, t.x[0], t.y[0], 'left', 0, 0), false);
  assert.equal(v.pins.length, 2);
});

test('metadados rejeitam comprimento inválido e preservam ganho infinito', () => {
  F.resetFigures();
  assert.throws(() => F.addSeries({ kind: 'line', x: [0, 1], y: [0, 1], dataTips: [{ label: 'K', values: [1] }] }));
  assert.throws(() => F.addSeries({ kind: 'line', x: [0], y: [0], dataTips: [null] }));
  assert.equal(dataTipText({ dataTips: [{ label: 'Linear gain', values: [Infinity] }] }, 0), 'Linear gain: Inf');
});
