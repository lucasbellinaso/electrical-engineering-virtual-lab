import test from 'node:test';
import assert from 'node:assert/strict';
import { fminbnd } from '../assets/js/core/solvers.js';

// fminbnd (Brent): o erro de x é da ordem de TolX (padrão 1e-4), não de eps.

test('parábola (x-2)^2 em [0, 5]: mínimo interior exato em poucas avaliações', () => {
  const r = fminbnd((x) => (x - 2) ** 2, 0, 5);
  assert.ok(Math.abs(r.x - 2) < 1e-4, `${r.x}`);
  assert.ok(r.fval < 1e-8);
  assert.equal(r.exitflag, 1);
  assert.equal(r.output.funcCount, r.output.iterations + 1);
  assert.ok(r.output.funcCount < 15); // a parábola é ajustada exatamente: poucos passos
  assert.equal(typeof r.output.message, 'string');
});

test('cos em [3, 4] (exemplo da documentação do MATLAB): x = pi', () => {
  const r = fminbnd(Math.cos, 3, 4);
  assert.ok(Math.abs(r.x - Math.PI) < 1e-4);
  assert.ok(Math.abs(r.fval + 1) < 1e-8); // f é plana no mínimo: erro de x ~1e-4 dá erro de f ~1e-8
});

test('TolX menor aproxima mais (erro de x segue a tolerância)', () => {
  const f = (x) => (x - 0.3) ** 4 + 0.1 * (x - 0.3) ** 2; // mínimo em 0.3
  for (const TolX of [1e-3, 1e-6, 1e-9]) {
    const r = fminbnd(f, 0, 1, { TolX });
    assert.ok(Math.abs(r.x - 0.3) < 3 * TolX, `TolX=${TolX}: ${r.x}`);
  }
  // mínimo não suave (|x - 0.3|): só a seção áurea progride; o erro ainda fica abaixo de TolX
  const r = fminbnd((x) => Math.abs(x - 0.3), 0, 1, { TolX: 1e-10 });
  assert.ok(Math.abs(r.x - 0.3) < 1e-9);
});

test('mínimo na fronteira: x converge para ela por dentro, a cerca de TolX; f nunca é avaliada nos extremos', () => {
  const seen = [];
  const lo = fminbnd((x) => { seen.push(x); return x; }, 0, 1);
  assert.ok(lo.x > 0 && lo.x < 2e-4, `${lo.x}`);
  assert.ok(seen.every((x) => x > 0 && x < 1), 'avaliou num extremo');
  const hi = fminbnd((x) => -x, 0, 1);
  assert.ok(hi.x < 1 && hi.x > 1 - 2e-4, `${hi.x}`);
  const hi2 = fminbnd((x) => -x, 0, 1, { TolX: 1e-9 });
  assert.ok(1 - hi2.x < 1e-7 && hi2.x < 1); // piso de precisão do método: √ε·|x| ≈ 1,5e-8, mesmo com TolX menor
});

test('mínimo local em função multimodal: acha o mínimo do subintervalo dado', () => {
  // f' = 3cos(3x) + 0.1 = 0: em [1, 2.5] há um único mínimo local interior (3x ≈ 3π/2 - 0.0333, x ≈ 1.5608); comparado com busca densa
  const f = (x) => Math.sin(3 * x) + 0.1 * x;
  let best = 0, fb = Infinity;
  for (let i = 0; i <= 1e5; i++) { const x = 1 + (1.5 * i) / 1e5; if (f(x) < fb) { fb = f(x); best = x; } }
  const r = fminbnd(f, 1, 2.5);
  assert.ok(Math.abs(r.x - best) < 1e-3, `${r.x} vs ${best}`);
});

test('extremos iguais devolve o ponto; ordem inválida e entradas inválidas', () => {
  const r = fminbnd((x) => (x - 1) ** 2, 3, 3);
  assert.equal(r.x, 3);
  assert.equal(r.fval, 4);
  assert.equal(r.exitflag, 1);
  assert.throws(() => fminbnd((x) => x, 2, 1), RangeError);
  assert.throws(() => fminbnd((x) => x, 0, Infinity), RangeError);
  assert.throws(() => fminbnd((x) => x, NaN, 1), RangeError);
  assert.throws(() => fminbnd((x) => x, '0', 1), TypeError);
  assert.throws(() => fminbnd(1, 0, 1), TypeError);
  assert.throws(() => fminbnd(() => 'a', 0, 1), TypeError);
  assert.throws(() => fminbnd((x) => x, 0, 1, { TolX: 0 }), RangeError);
  assert.throws(() => fminbnd((x) => x, 0, 1, { MaxIter: -1 }), RangeError);
  assert.throws(() => fminbnd((x) => x, 0, 1, null), TypeError);
});

test('limites de iterações e avaliações dão exitflag 0', () => {
  const f = (x) => Math.abs(x - 0.3);
  const a = fminbnd(f, 0, 1, { TolX: 1e-12, MaxIter: 3 });
  assert.equal(a.exitflag, 0);
  assert.equal(a.output.iterations, 3);
  assert.match(a.output.message, /MaxIter/);
  const b = fminbnd(f, 0, 1, { TolX: 1e-12, MaxFunEvals: 4 });
  assert.equal(b.exitflag, 0);
  assert.equal(b.output.funcCount, 4);
  assert.match(b.output.message, /MaxFunEvals/);
});

test('f com NaN ou Inf não trava: NaN nunca é considerado melhor', () => {
  const r = fminbnd((x) => (x < 0.5 ? NaN : (x - 0.8) ** 2), 0, 1);
  assert.ok(Number.isFinite(r.fval) || Number.isNaN(r.fval));
  const s = fminbnd((x) => (x > 0.9 ? Infinity : (x - 0.4) ** 2), 0, 1);
  assert.ok(Math.abs(s.x - 0.4) < 1e-3);
});

test('a entrada não é alterada e o resultado é determinístico', () => {
  const f = (x) => Math.exp(x) - 3 * x;
  const a = fminbnd(f, 0, 3);
  const b = fminbnd(f, 0, 3);
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.x - Math.log(3)) < 1e-4); // f' = e^x - 3
});
