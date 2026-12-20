// Estatísticas robustas compartilhadas (assets/js/script/runtime/robust-stats.js): extremos iterativos, mediana, média e variância.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extent, midpoint, medianOfSorted, meanOf, varianceStd, plainSum } from '../assets/js/script/runtime/robust-stats.js';

const close = (x, y, rel) => assert.ok(x === y || Math.abs(x - y) <= rel * Math.abs(y), `${x} vs ${y}`);

test('extent: 5 milhões de elementos sem estourar a pilha, NaN ignorado, infinitos mantidos, vazio e só NaN dão NaN', () => {
  const v = new Float64Array(5e6);
  for (let i = 0; i < v.length; i++) v[i] = (i % 1000) - 500;
  v[17] = NaN;
  assert.deepEqual(extent(v), [-500, 499]);
  assert.deepEqual(extent(Float64Array.of(-Infinity, 3, Infinity)), [-Infinity, Infinity]);
  assert.ok(extent(new Float64Array(0)).every(Number.isNaN));
  assert.ok(extent(Float64Array.of(NaN, NaN)).every(Number.isNaN));
});
test('midpoint e mediana: sem overflow e sem trocar infinitos', () => {
  assert.equal(midpoint(1e308, 1e308), 1e308); close(midpoint(1.7e308, 1.6e308), 1.65e308, 1e-15); assert.equal(midpoint(-1e308, 1e308), 0);
  assert.ok(Number.isNaN(midpoint(-Infinity, Infinity))); assert.equal(midpoint(Infinity, Infinity), Infinity);
  assert.equal(medianOfSorted(Float64Array.of(1, 2, 3, 4)), 2.5); assert.equal(medianOfSorted(Float64Array.of(5)), 5); assert.ok(Number.isNaN(medianOfSorted(new Float64Array(0))));
});
test('meanOf: caminho comum idêntico à soma / n; soma que estoura volta à média exata', () => {
  const v = Float64Array.of(0.1, 0.2, 0.3, 0.4);
  assert.equal(meanOf(v), plainSum(v) / 4);
  assert.equal(meanOf(Float64Array.of(1e308, 1e308)), 1e308); assert.equal(meanOf(Float64Array.of(-1.7e308, -1.7e308, -1.7e308)), -1.7e308);
  assert.equal(meanOf(Float64Array.of(1e308, 1e308, -1e308, -1e308, 4)), 0.8);
  assert.equal(meanOf(Float64Array.of(1, Infinity)), Infinity); assert.ok(Number.isNaN(meanOf(Float64Array.of(-Infinity, Infinity))));
});
test('varianceStd: extremos, subnormais, constantes, um elemento e não finitos', () => {
  assert.deepEqual(varianceStd(Float64Array.of(1e308, 1e308)), [0, 0]);
  const [v, s] = varianceStd(Float64Array.of(-1e308, 1e308));
  assert.equal(v, Infinity); close(s, 1.4142135623730951e308, 1e-15);
  const [v4, s4] = varianceStd(Float64Array.of(1e308, -1e308, 1e308, -1e308)); assert.equal(v4, Infinity); close(s4, Math.sqrt(4 / 3) * 1e308, 1e-15);
  assert.deepEqual(varianceStd(Float64Array.of(2, 2, 2)), [0, 0]); assert.deepEqual(varianceStd(Float64Array.of(9)), [0, 0]);
  assert.ok(varianceStd(Float64Array.of(1, Infinity)).every(Number.isNaN)); assert.ok(varianceStd(Float64Array.of(Infinity)).every(Number.isNaN));
  assert.ok(varianceStd(new Float64Array(0)).every(Number.isNaN));
  const [vs, ss] = varianceStd(Float64Array.of(5e-324, 1e-323, 1.5e-323)); assert.ok(ss > 0 && vs === 0);
  const v1 = varianceStd(Float64Array.of(1e8 + 1, 1e8 + 2, 1e8 + 3, 1e8 + 4)); close(v1[0], 5 / 3, 1e-13);
  const [v5, s5] = varianceStd(Float64Array.of(1, 2, 3, 4, 5)); assert.equal(v5, 2.5); close(s5, Math.sqrt(2.5), 1e-16);
});
