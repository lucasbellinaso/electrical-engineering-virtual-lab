import test from 'node:test';
import assert from 'node:assert/strict';
import {
  interp2,
  prepareGrid2,
  interp2Grid,
  locateCell,
  bilinear,
} from '../assets/js/core/numeric.js';

const TOL = 1e-12;
const near = (actual, expected, msg) => {
  assert.equal(typeof actual, 'number', msg);
  assert.ok(Math.abs(actual - expected) <= TOL, `${msg ?? ''} got ${actual}, expected ${expected}`);
};

// Malha NÃO quadrada com eixos irregulares: nx = 4, ny = 3.
const X = [0, 0.5, 2, 3.5];
const Y = [-1, 0.25, 1];
const f = (x, y) => 1 + 2 * x + 3 * y + 0.5 * x * y; // superfície bilinear
const Z = Y.map((y) => X.map((x) => f(x, y))); // Z[linha j (Y)][coluna i (X)]
const G = prepareGrid2(X, Y, Z);

// Gerador LCG determinístico (semente fixa), valores em [0, 1).
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

test('interp2Grid linear reproduz a superfície bilinear no domínio (malha não quadrada)', () => {
  const rnd = lcg(0x2025);
  const x0 = X[0], x1 = X[X.length - 1], y0 = Y[0], y1 = Y[Y.length - 1];
  for (let k = 0; k < 200; k++) {
    const qx = x0 + rnd() * (x1 - x0);
    const qy = y0 + rnd() * (y1 - y0);
    near(interp2Grid(G, qx, qy, 'linear', 'clamp'), f(qx, qy), `ponto ${k} (${qx}, ${qy})`);
  }
});

test('interp2Grid linear concorda com interp2 independente no domínio', () => {
  const rnd = lcg(0xbeef);
  const x0 = X[0], x1 = X[X.length - 1], y0 = Y[0], y1 = Y[Y.length - 1];
  for (let k = 0; k < 200; k++) {
    const qx = x0 + rnd() * (x1 - x0);
    const qy = y0 + rnd() * (y1 - y0);
    near(interp2Grid(G, qx, qy), interp2(X, Y, Z, qx, qy), `ponto ${k}`);
  }
});

test('interp2Grid linear com extrapolação linear é exato fora do domínio', () => {
  const rnd = lcg(0x0ff);
  // x em [-2, 6], y em [-2, 3]: inclui faixas fora em um e em dois eixos.
  for (let k = 0; k < 200; k++) {
    const qx = -2 + rnd() * 8;
    const qy = -2 + rnd() * 5;
    near(interp2Grid(G, qx, qy, 'linear', 'linear'), f(qx, qy), `ponto ${k} (${qx}, ${qy})`);
  }
});

test('nós exatos devolvem exatamente z, inclusive bordas', () => {
  for (let j = 0; j < Y.length; j++) {
    for (let i = 0; i < X.length; i++) {
      assert.equal(interp2Grid(G, X[i], Y[j], 'linear', 'clamp'), Z[j][i], `nó (${i}, ${j})`);
      assert.equal(interp2Grid(G, X[i], Y[j], 'nearest', 'clamp'), Z[j][i], `nó nearest (${i}, ${j})`);
    }
  }
  // Cantos explícitos
  assert.equal(interp2Grid(G, X[X.length - 1], Y[0]), Z[0][X.length - 1]);
  assert.equal(interp2Grid(G, X[0], Y[Y.length - 1]), Z[Y.length - 1][0]);
  assert.equal(interp2Grid(G, X[X.length - 1], Y[Y.length - 1]), Z[Y.length - 1][X.length - 1]);
  // Bordas não nodais
  near(interp2Grid(G, X[X.length - 1], 0.6), f(X[X.length - 1], 0.6), 'borda x = x[nx-1]');
  near(interp2Grid(G, 1.2, Y[0]), f(1.2, Y[0]), 'borda y = y[0]');
  near(interp2Grid(G, 0, Y[1]), f(0, Y[1]), 'borda x = x[0]');
});

test('clamp: fora do domínio em um e em dois eixos vale o da consulta limitada', () => {
  const x0 = X[0], x1 = X[X.length - 1], y0 = Y[0], y1 = Y[Y.length - 1];
  const cases = [
    [-5, 0.3], // só x abaixo
    [10, -0.2], // só x acima
    [1.1, -7], // só y abaixo
    [1.1, 9], // só y acima
    [-5, -7], // dois eixos abaixo
    [10, 9], // dois eixos acima
    [-5, 9], // eixos opostos
    [10, -7],
  ];
  for (const [qx, qy] of cases) {
    const cx = clamp(qx, x0, x1), cy = clamp(qy, y0, y1);
    near(interp2Grid(G, qx, qy, 'linear', 'clamp'), f(cx, cy), `clamp (${qx}, ${qy})`);
    near(interp2Grid(G, qx, qy), interp2Grid(G, cx, cy), `padrão = limitada (${qx}, ${qy})`);
  }
});

test('NaN em qualquer coordenada devolve NaN', () => {
  for (const method of ['linear', 'nearest']) {
    for (const extrapolation of ['clamp', 'linear']) {
      assert.ok(Number.isNaN(interp2Grid(G, NaN, 0.3, method, extrapolation)));
      assert.ok(Number.isNaN(interp2Grid(G, 1, NaN, method, extrapolation)));
      assert.ok(Number.isNaN(interp2Grid(G, NaN, NaN, method, extrapolation)));
    }
  }
});

test('nearest: nós mais próximos, empate vai para a coordenada maior, por eixo', () => {
  // x: 0.2 → 0 ; 0.3 → 0.5 ; empate 1.25 (entre 0.5 e 2) → 2
  // y: 0.1 → 0.25 ; -0.9 → -1 ; empate -0.375 (entre -1 e 0.25) → 0.25
  assert.equal(interp2Grid(G, 0.2, -0.9, 'nearest'), Z[0][0]);
  assert.equal(interp2Grid(G, 0.3, 0.1, 'nearest'), Z[1][1]);
  assert.equal(interp2Grid(G, 1.25, 0.1, 'nearest'), Z[1][2]); // empate só em x
  assert.equal(interp2Grid(G, 0.2, -0.375, 'nearest'), Z[1][0]); // empate só em y
  assert.equal(interp2Grid(G, 1.25, -0.375, 'nearest'), Z[1][2]); // empate nos dois eixos
  assert.equal(interp2Grid(G, 1.2499999, 0.9, 'nearest'), Z[2][1]);
  assert.equal(interp2Grid(G, 1.2500001, 0.9, 'nearest'), Z[2][2]);
});

test('nearest com clamp fora do domínio devolve o nó do canto ou da borda', () => {
  const last = X.length - 1, lastY = Y.length - 1;
  assert.equal(interp2Grid(G, -100, -100, 'nearest', 'clamp'), Z[0][0]);
  assert.equal(interp2Grid(G, 100, -100, 'nearest', 'clamp'), Z[0][last]);
  assert.equal(interp2Grid(G, -100, 100, 'nearest', 'clamp'), Z[lastY][0]);
  assert.equal(interp2Grid(G, 100, 100, 'nearest', 'clamp'), Z[lastY][last]);
  assert.equal(interp2Grid(G, -3, 0.9, 'nearest', 'clamp'), Z[2][0]); // só x fora
  assert.equal(interp2Grid(G, 1.6, 50, 'nearest', 'clamp'), Z[2][2]); // só y fora
});

test('nearest com extrapolação linear fora nos dois eixos usa a extensão bilinear', () => {
  near(interp2Grid(G, 5, 2, 'nearest', 'linear'), f(5, 2), 'dois eixos fora');
  near(interp2Grid(G, -2, -2, 'nearest', 'linear'), f(-2, -2), 'dois eixos fora');
  // Dentro do domínio, com extrapolação linear, ainda é nearest.
  assert.equal(interp2Grid(G, 1.25, 0.1, 'nearest', 'linear'), Z[1][2]);
});

test('prepareGrid2 rejeita entradas inválidas', () => {
  assert.throws(() => prepareGrid2([0], [0, 1], [[1], [2]]), RangeError); // eixo com 1 ponto
  assert.throws(() => prepareGrid2([0, 1], [0], [[1, 2]]), RangeError); // eixo y com 1 ponto
  assert.throws(() => prepareGrid2([0, 1, 1], [0, 1], [[1, 2, 3], [4, 5, 6]]), RangeError); // duplicado
  assert.throws(() => prepareGrid2([0, 1], [1, 0], [[1, 2], [3, 4]]), RangeError); // decrescente
  assert.throws(() => prepareGrid2([0, NaN], [0, 1], [[1, 2], [3, 4]]), (e) => e instanceof TypeError || e instanceof RangeError); // NaN em x
  assert.throws(() => prepareGrid2([0, 1], [0, Infinity], [[1, 2], [3, 4]]), (e) => e instanceof TypeError || e instanceof RangeError); // Infinity em y
  assert.throws(() => prepareGrid2([0, 1], [0, 1], [[1, 2]]), RangeError); // poucas linhas
  assert.throws(() => prepareGrid2([0, 1], [0, 1], [[1, 2], [3, 4], [5, 6]]), RangeError); // linhas demais
  assert.throws(() => prepareGrid2([0, 1], [0, 1], [[1, 2, 3], [4, 5, 6]]), RangeError); // colunas demais
  assert.throws(() => prepareGrid2([0, 1], [0, 1], [[1], [3, 4]]), RangeError); // linha curta
  assert.throws(() => prepareGrid2([0, 1], [0, 1], [[1, NaN], [3, 4]]), (e) => e instanceof TypeError || e instanceof RangeError); // z com NaN
  assert.throws(() => prepareGrid2([0, 1], [0, 1], [[1, 2], [3, Infinity]]), (e) => e instanceof TypeError || e instanceof RangeError); // z com Infinity
});

test('prepareGrid2 não guarda referência aos arrays de entrada', () => {
  const x = [0, 1, 2], y = [0, 1];
  const z = [[1, 2, 3], [4, 5, 6]];
  const g = prepareGrid2(x, y, z);
  const before = interp2Grid(g, 1.5, 0.5);
  x[1] = 99;
  y[0] = -50;
  z[0][1] = 1000;
  z[1] = [7, 7, 7];
  assert.equal(interp2Grid(g, 1.5, 0.5), before);
  assert.equal(interp2Grid(g, 1, 0), 2);
  assert.equal(interp2Grid(g, 1, 1), 5);
});

test('interp2Grid devolve number em todas as combinações de método e extrapolação', () => {
  const queries = [[0.7, 0.1], [-4, 0.1], [0.7, 9], [-4, -9], [NaN, 0], [2, 1]];
  for (const method of ['linear', 'nearest']) {
    for (const extrapolation of ['clamp', 'linear']) {
      for (const [qx, qy] of queries) {
        assert.equal(typeof interp2Grid(G, qx, qy, method, extrapolation), 'number');
      }
    }
  }
});

test('locateCell indica a célula correta em eixo não uniforme', () => {
  const axis = [0, 1, 2, 3.5];
  assert.equal(locateCell(axis, 1, 0.5), 0);
  assert.equal(locateCell(axis, 1, 1.5), 1);
  assert.equal(locateCell(axis, 1, 2.75), 2);
  // Bordas
  assert.equal(locateCell(axis, 1, 0), 0);
  assert.equal(locateCell(axis, 1, 1), 1);
  assert.equal(locateCell(axis, 1, 2), 2);
  assert.equal(locateCell(axis, 1, 3.5), 2);
  // Fora
  assert.equal(locateCell(axis, 1, -10), 0);
  assert.equal(locateCell(axis, 1, 10), 2);
  // NaN
  assert.equal(locateCell(axis, 1, NaN), -1);
});

test('bilinear reproduz cantos e o centro da célula', () => {
  assert.equal(bilinear(1, 2, 3, 4, 0, 0), 1);
  assert.equal(bilinear(1, 2, 3, 4, 1, 0), 2);
  assert.equal(bilinear(1, 2, 3, 4, 0, 1), 3);
  assert.equal(bilinear(1, 2, 3, 4, 1, 1), 4);
  assert.equal(bilinear(1, 2, 3, 4, 0.5, 0.5), 2.5);
});
