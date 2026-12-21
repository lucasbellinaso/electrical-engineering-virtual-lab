// Módulo compartilhado de transformadas (assets/js/fastsim/transforms.js): regressão bit a bit dos seis blocos contra uma cópia congelada
// da implementação anterior (inline em blocks.js), em todas as combinações de scaling, zeroseq, refaxis e qaxis, e propriedades das funções puras.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { clarke, iclarke, parkAxes, dqToAlphaBeta, alphaBetaToDq } from '../assets/js/fastsim/transforms.js';

// ---- referência congelada (cópia literal do código anterior) ----
const SQRT3 = Math.sqrt(3);
function refClarke(x, out, power) {
  const [a, b, c] = x, k = power ? Math.sqrt(2 / 3) : 2 / 3;
  out[0] = k * (a - (b + c) / 2); out[1] = k * (SQRT3 / 2) * (b - c); out[2] = (a + b + c) * (power ? 1 / SQRT3 : 1 / 3);
}
function refIclarke(al, be, z, y, power) {
  const k = power ? Math.sqrt(2 / 3) : 1, z0 = power ? z / SQRT3 : z;
  y[0] = k * al + z0; y[1] = k * (-al / 2 + (SQRT3 / 2) * be) + z0; y[2] = k * (-al / 2 - (SQRT3 / 2) * be) + z0;
}
function refAxes(p, th) {
  const lead = p.qaxis === 'lag' ? -Math.PI / 2 : Math.PI / 2, d = p.refaxis === 'q' ? th - lead : th;
  return [d, d + lead];
}
function refRun(from, to, p, x, theta) {
  const power = p.scaling === 'power', ab = new Float64Array(3);
  const n = to === 'abc' ? 3 : p.zeroseq === 'yes' ? 3 : 2, y = new Float64Array(n);
  if (from === 'abc') refClarke(x, ab, power);
  else if (from === 'ab') { ab[0] = x[0]; ab[1] = x[1]; ab[2] = x.length > 2 ? x[2] : 0; }
  else { const [d, q] = refAxes(p, theta); ab[0] = x[0] * Math.cos(d) + x[1] * Math.cos(q); ab[1] = x[0] * Math.sin(d) + x[1] * Math.sin(q); ab[2] = x.length > 2 ? x[2] : 0; }
  if (to === 'abc') { refIclarke(ab[0], ab[1], ab[2], y, power); return y; }
  if (to === 'dq') { const [d, q] = refAxes(p, theta); y[0] = ab[0] * Math.cos(d) + ab[1] * Math.sin(d); y[1] = ab[0] * Math.cos(q) + ab[1] * Math.sin(q); }
  else { y[0] = ab[0]; y[1] = ab[1]; }
  if (y.length > 2) y[2] = ab[2];
  return y;
}

const TYPES = [['abc2ab', 'abc', 'ab'], ['ab2abc', 'ab', 'abc'], ['abc2dq', 'abc', 'dq'], ['dq2abc', 'dq', 'abc'], ['ab2dq', 'ab', 'dq'], ['dq2ab', 'dq', 'ab']];
const THETAS = [0, 0.3, -1.7, 2.4, Math.PI, 7.9, -12.3];
const INPUTS = [[3, -1, 2.5], [10, 0, 0], [-0.7, 4.2, 1e-3], [1e6, -3e5, 7], [0, 0, 0]];

test('os seis blocos coincidem bit a bit com a implementação anterior', () => {
  let n = 0;
  for (const [type, from, to] of TYPES) for (const scaling of ['amplitude', 'power']) for (const zeroseq of ['no', 'yes'])
    for (const refaxis of ['d', 'q']) for (const qaxis of ['lead', 'lag']) {
      const p = { scaling, zeroseq, refaxis, qaxis }, b = BLOCKS[type];
      const inLen = from === 'abc' || zeroseq === 'yes' ? 3 : 2;
      for (const theta of THETAS) for (const raw of INPUTS) {
        const x = Float64Array.from(raw.slice(0, inLen)), w = b.widths(p, [inLen], { id: 'T' })[0], y = new Float64Array(w);
        b.output(b.init(p), [x, Float64Array.of(theta)], [y]);
        const e = refRun(from, to, p, x, theta);
        assert.equal(y.length, e.length);
        for (let i = 0; i < y.length; i++) assert.ok(Object.is(y[i], e[i]), `${type} ${JSON.stringify(p)} θ=${theta} x=${raw}: ${y[i]} != ${e[i]}`);
        n++;
      }
    }
  assert.ok(n > 1000);
});

test('funções puras: ida e volta e invariâncias', () => {
  const x = [3, -1, 2.5];
  for (const power of [false, true]) {
    const ab = new Float64Array(3), y = new Float64Array(3);
    clarke(x, ab, power); iclarke(ab[0], ab[1], ab[2], y, power);
    x.forEach((v, i) => assert.ok(Math.abs(v - y[i]) < 1e-12));
    // invariância de potência: |αβ0|² = |abc|²
    if (power) assert.ok(Math.abs(ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 - x.reduce((s, v) => s + v * v, 0)) < 1e-12);
  }
  for (const p of [{}, { refaxis: 'q' }, { qaxis: 'lag' }, { refaxis: 'q', qaxis: 'lag' }]) {
    const [d, q] = parkAxes(p, 0.8), ab = new Float64Array(2), dq = new Float64Array(2);
    dqToAlphaBeta(2, -3, d, q, ab); alphaBetaToDq(ab[0], ab[1], d, q, dq);
    assert.ok(Math.abs(dq[0] - 2) < 1e-12 && Math.abs(dq[1] + 3) < 1e-12);
  }
  const [d, q] = parkAxes({}, 0.5);
  assert.equal(d, 0.5); assert.equal(q, 0.5 + Math.PI / 2);
});
