import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PARAMETERS, simulateMRAC } from '../simulators/control-systems/mrac-design/model.js';

const firstOrder = {
  ...DEFAULT_PARAMETERS,
  pn: [2], pd: [1, 2], mn: [2], md: [1, 2],
  ts: 0.1, T: 0.6, ref: 'step', amp: 1, theta: [0, 0.5],
  F: 0, q: 0, g: 2, p0: 3, norm: '1',
};

function close(actual, expected, tolerance = 1e-13) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≈ ${expected} (±${tolerance})`);
}

test('first-order ZOH and step responses preserve the leading samples and one-sample delay', () => {
  const result = simulateMRAC({ ...firstOrder, g: 0 });
  const { N, time, r, plant, model, series } = result;
  const [[theta1, theta2, thetaY, thetaR], [y, ym], [e], [u]] = series;
  const pole = Math.exp(-0.2);
  assert.equal(N, 6);
  assert.deepEqual(Array.from(time), [0, 0, 0, 0.1, 0.2, 0.30000000000000004]);
  assert.deepEqual(Array.from(r), [0, 0, 1, 1, 1, 1]);
  assert.deepEqual(plant, model);
  assert.equal(plant.b[0], 0);
  close(plant.a[1], -pole);
  close(plant.b[1], 1 - pole);
  for (let k = 0; k < N; k++) {
    const expectedModel = 1 - pole ** Math.max(0, k - 2);
    close(ym[k], expectedModel);
    close(y[k], 0.5 * expectedModel);
    close(e[k], -0.5 * expectedModel);
    assert.equal(u[k], 0.5 * r[k]);
    assert.deepEqual([theta1[k], theta2[k], thetaY[k], thetaR[k]], [0, 0, 0, 0.5]);
  }
});

test('ZOH preserves a small nonzero numerator', () => {
  const { plant } = simulateMRAC({ ...firstOrder, pn: [1e-25] });
  const expected = -0.5e-25 * Math.expm1(-0.2);
  close(plant.b[1] / expected, 1);
});

test('third-order plant and second-order model match repeated-pole step solutions', () => {
  const { ts, N, series, plant, model } = simulateMRAC({
    ...firstOrder, pn: [1], pd: [1, 3, 3, 1], mn: [1], md: [1, 2, 1], T: 2, g: 0,
  });
  assert.equal(plant.n, 3);
  assert.equal(model.n, 2);
  const [y, ym] = series[1];
  for (let k = 0; k < N; k++) {
    const t = Math.max(0, k - 4) * ts;
    close(y[k], 0.5 * (1 - Math.exp(-t) * (1 + t + t * t / 2)));
    close(ym[k], 1 - Math.exp(-t) * (1 + t));
  }
});

test('gradient and least squares use the previous augmented error, regressor and normalization', () => {
  const step = -Math.expm1(-0.2);
  const previousError = -0.5 * step;
  for (const law of ['Gradient', 'LS']) {
    for (const sgn of [1, -1]) {
      const { series } = simulateMRAC({ ...firstOrder, law, sgn, norm: 'z' });
      const gain = law === 'LS' ? firstOrder.p0 : firstOrder.g;
      const previousM2 = 1 + step ** 2;
      const thetaR = series[0][3];
      const p22 = series[4][1];
      close(series[8][0][3], previousError);
      close(series[7][0][3], Math.sqrt(previousM2));
      assert.equal(thetaR[3], 0.5);
      close(thetaR[4], 0.5 - sgn * firstOrder.ts * gain * step * previousError / previousM2);
      if (law === 'LS') {
        assert.deepEqual(Array.from(p22.slice(0, 4)), [0, 0, 3, 3]);
        close(p22[4], 3 - firstOrder.ts * (gain * step) ** 2 / previousM2);
      } else {
        assert.equal(p22[4], 0);
      }
    }
  }
});

test('normalizers compute the regressor, filtered regressor and gain-weighted norms', () => {
  const step = -Math.expm1(-0.2);
  for (const [norm, law, expected] of [
    ['w', 'Gradient', 2 + (step / 2) ** 2],
    ['z', 'Gradient', 1 + step ** 2],
    ['G', 'Gradient', 1 + firstOrder.g * step ** 2],
    ['P', 'LS', 1 + firstOrder.p0 * step ** 2],
    ['1', 'LS', 1],
  ]) {
    const { series } = simulateMRAC({ ...firstOrder, norm, law });
    close(series[7][0][3], Math.sqrt(expected));
  }
});

test('sigma uses the previous gain norm and its original switch is open at the threshold', () => {
  for (const [initial, sig, expected] of [
    [1, 'Original', 1],
    [1.5, 'Original', 1.5 * 0.8],
    [1.5, 'Linear transition', 1.5 * 0.9],
    [2.5, 'Linear transition', 2.5 * 0.8],
    [2.5, 'Off', 2.5],
  ]) {
    const { series } = simulateMRAC({
      ...firstOrder, amp: 0, M: 1, s0: 1, theta: [initial, 0], sig,
    });
    const thetaY = series[0][2];
    assert.equal(thetaY[2], initial);
    close(thetaY[3], expected);
  }
});

test('default case returns finite data and retains the reference phase convention', () => {
  const { ts, N, plant, r, series } = simulateMRAC();
  const first = plant.n + 1;
  assert.equal(N, 1000);
  assert.deepEqual(Array.from(r.slice(0, first)), [0, 0, 0]);
  close(r[first], 311 * Math.sin(2 * Math.PI * (first + 1) * ts * 60));
  assert.ok(series.flat().every(values => values.length === N && values.every(Number.isFinite)));
  assert.ok(series[0][3].some(value => value !== 0));
});

test('invalid times, dimensions, normalizations and nonfinite calculations report errors', () => {
  for (const [overrides, code] of [
    [{ ts: 0 }, 'invalidTimes'],
    [{ T: 0.1 }, 'invalidTimes'],
    [{ T: 1e8 }, 'invalidTimes'],
    [{ sgn: 0 }, 'invalidParameter'],
    [{ q: NaN }, 'invalidParameter'],
    [{ norm: 'P' }, 'invalidNormalizer'],
    [{ norm: 'G', law: 'LS' }, 'invalidNormalizer'],
    [{ pn: [1, 1] }, 'invalidTransfer'],
    [{ pd: [0] }, 'invalidTransfer'],
    [{ md: [1, 1, 1, 1] }, 'invalidTransfer'],
    [{ theta: [0, , 0, 0] }, 'invalidTheta'],
    [{ F: 1 }, 'invalidTheta'],
    [{ amp: Number.MAX_VALUE, norm: 'w' }, 'divergence'],
  ]) {
    assert.throws(() => simulateMRAC({ ...firstOrder, ...overrides }), { code });
  }
});
