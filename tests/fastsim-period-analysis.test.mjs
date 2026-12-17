import test from 'node:test';
import assert from 'node:assert/strict';
import { createPeriodAccumulator } from '../assets/js/fastsim/period-analysis.js';

function near(actual, expected, tolerance = 2e-14) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);
}

test('period analysis splits linear segments at window boundaries and keeps whole windows', () => {
  const a = createPeriodAccumulator({ period: 0.25, start: 0.125, signals: ['ramp', 'constant'] });
  for (const [t0, t1] of [[0, 0.17], [0.17, 0.42], [0.42, 0.81]]) {
    a.add(t0, t1, Float64Array.of(t0, -3), Float64Array.of(t1, -3));
  }

  const r = a.result(), { ramp, constant } = r.signals;
  assert.deepEqual(r.windowStarts, Float64Array.of(0.125, 0.375));
  assert.deepEqual(r.windowEnds, Float64Array.of(0.375, 0.625));
  for (let i = 0; i < r.windowStarts.length; i++) {
    const l = r.windowStarts[i], u = r.windowEnds[i];
    near(ramp.integral[i], (u ** 2 - l ** 2) / 2);
    near(ramp.integralSquared[i], (u ** 3 - l ** 3) / 3);
    near(ramp.mean[i], (u + l) / 2);
    near(ramp.rms[i], Math.sqrt((u ** 2 + u * l + l ** 2) / 3));
    near(constant.integral[i], -0.75);
    near(constant.integralSquared[i], 2.25);
    near(constant.mean[i], -3);
    near(constant.rms[i], 3);
  }
});

test('period analysis integrates held gate duty without smoothing discontinuities', () => {
  const a = createPeriodAccumulator({ period: 1, signals: ['gate', 'inverted'] });
  for (const [l, u, gate] of [[0, 0.15, 0], [0.15, 0.55, 1], [0.55, 1, 0], [1, 1.4, 1], [1.4, 2, 0]]) {
    a.add(l, u, [gate, 1 - gate], [gate, 1 - gate]);
  }
  const r = a.result();
  assert.deepEqual(r.windowStarts, Float64Array.of(0, 1));
  for (const [name, duty] of [['gate', 0.4], ['inverted', 0.6]]) {
    const s = r.signals[name];
    for (let i = 0; i < 2; i++) {
      near(s.integral[i], duty);
      near(s.integralSquared[i], duty);
      near(s.mean[i], duty);
      near(s.rms[i], Math.sqrt(duty));
    }
  }
});

test('period analysis handles many noncommensurate steps and close floating-point clock boundaries', () => {
  const dt = 3e-6, period = 10e-6, a = createPeriodAccumulator({ period, signals: ['x'] });
  for (let i = 0; i < 3000; i++) {
    const t = i * dt;
    a.add(t, t + dt, [-0.75], [-0.75]);
  }
  const r = a.result(), { mean, rms } = r.signals.x;
  assert.equal(r.windowEnds.length, 900);
  assert.equal(r.windowEnds.at(-1), 900 * period);
  for (let i = 0; i < mean.length; i++) {
    near(mean[i], -0.75);
    near(rms[i], 0.75);
  }
});

test('period analysis reports an excess of complete windows and ignores a partial tail', () => {
  const a = createPeriodAccumulator({ period: 1, signals: ['x'], maxWindows: 2 });
  a.add(0, 2.75, [2], [2]);
  assert.deepEqual(a.result().windowEnds, Float64Array.of(1, 2));
  assert.throws(() => a.add(2.75, 3, [2], [2]), /excede o limite de 2 janelas/);
});

test('period analysis validates options and intervals before changing its moments', () => {
  const options = { period: 1, signals: ['x'] };
  for (const override of [{ period: 0 }, { period: Infinity }, { start: -1 }, { start: 1e17 }, { maxWindows: 1.5 }, { signals: ['x', 'x'] }, { signals: [''] }]) {
    assert.throws(() => createPeriodAccumulator({ ...options, ...override }));
  }
  const a = createPeriodAccumulator(options);
  assert.throws(() => a.add(0.1, 0.2, [1], [1]), /intervalos consecutivos/);
  assert.throws(() => a.add(0, 1, [], [1]), /largura/);
  assert.throws(() => a.add(0, 1, [1], [NaN]), /valores finitos/);
  assert.throws(() => a.add(0, 0, [1], [1]), /intervalo.*inválido/);
  a.add(0, 0.5, [2], [2]);
  assert.throws(() => a.add(0.6, 1, [2], [2]), /intervalos consecutivos/);
  assert.throws(() => a.add(0.4, 1, [2], [2]), /intervalos consecutivos/);
  a.add(0.5, 1, [2], [2]);
  assert.deepEqual(a.result().signals.x.integral, Float64Array.of(2));
});

test('integral quadrática de valores extremos evita overflow intermediário', () => {
  const a = createPeriodAccumulator({period: 1, signals: ['x']});
  a.add(0, 1, [1e154], [1e154]);
  const x = a.result().signals.x;
  assert.ok(Number.isFinite(x.integralSquared[0]));
  assert.ok(Math.abs(x.rms[0] / 1e154 - 1) < 1e-14);
  const b = createPeriodAccumulator({period: 1, signals: ['x']});
  assert.throws(() => b.add(0, 1, [1e200], [1e200]), /intervalo numérico/);
});

test('sub-ulp accepted intervals keep both moments without inventing a clock tick', () => {
  const a = createPeriodAccumulator({period:1, signals:['pulse']});
  const h = 2 ** -60;
  assert.equal(0.5 + h, 0.5);
  a.add(0, 0.5, [0], [0]);
  assert.throws(() => a.add(0.5, 0.5, [0], [0]), /intervalo.*inválido/);
  assert.throws(() => a.addDuration(0.5, 0, [0], [0]), /intervalo.*inválido/);
  assert.throws(() => a.addDuration(0.5, h, [NaN], [0]), /requer valores finitos/);
  a.addDuration(0.5, h, [0], [2/h]);
  a.add(0.5, 1, [0], [0]);
  const r = a.result().signals.pulse;
  near(r.integral[0], 1);
  near(r.integralSquared[0] * h, 4/3);
});
