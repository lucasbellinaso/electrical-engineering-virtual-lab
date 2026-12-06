import test from 'node:test';
import assert from 'node:assert/strict';
import { lookup, callFunction, names } from '../assets/js/script/runtime/registry.js';
import { takeWarnings } from '../assets/js/script/runtime/io.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import { nelderMead } from '../assets/js/script/runtime/fn-handles.js';
import { fromRows, toRows, makeMatrix, complexScalar, isMatrix } from '../assets/js/script/runtime/value.js';

// Valores função falsos: recebem os argumentos do runtime e devolvem um valor do runtime.
const fn = (f) => ({ type: 'function', name: 'f', text: '@f', callSync: (args) => [f(...args)] });
const R = (rows) => fromRows(rows);
const call = (name, args, nargout = 1) => callFunction(name, args, nargout);
const err = (f) => { try { f(); } catch (e) { assert.ok(e instanceof ScriptError, String(e)); return e; } return assert.fail('esperava ScriptError'); };
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b} (tol ${tol})`);
const el = (v) => (isMatrix(v) ? v.re[0] : v);
const colTimes = (v) => Array.from(v.re);

// Referências do GNU Octave 8.4 (octave-cli), valores com 10-15 dígitos; tolerâncias documentadas em cada teste.

test('metadados: funções com handle, impuras, nomes únicos', () => {
  assert.equal(new Set(names()).size, names().length);
  for (const n of ['ode45', 'ode23', 'fzero', 'fsolve', 'integral', 'fminsearch', 'fminbnd']) {
    const e = lookup(n);
    assert.ok(e, n);
    assert.equal(e.pure, false, n);
    assert.equal(e.retClass, 'alwaysReal');
    assert.equal(e.onComplex, 'n/a');
    assert.ok(e.doc.length > 20 && e.example.length > 5, n);
  }
  assert.equal(lookup('ode45').maxOut, 2);
  assert.equal(lookup('fzero').maxOut, 3);
  assert.equal(lookup('fsolve').maxOut, 3);
});

test('ode45 escalar: y(1) de y\'=-2y (Octave 0.1353352836, tol 1e-6 com RelTol/AbsTol apertados)', () => {
  const f = fn((t, y) => -2 * y);
  const [t, y] = call('ode45', [f, R([[0, 1]]), 1, 'RelTol', 1e-8, 'AbsTol', 1e-10], 2);
  assert.equal(t.cols, 1);
  assert.equal(y.cols, 1);
  assert.equal(t.rows, y.rows);
  assert.equal(t.re[0], 0);
  near(t.re[t.rows - 1], 1, 1e-12);
  near(y.re[y.rows - 1], 0.135335283591, 1e-9); // Octave; exato 0.135335283237
  // opções sem diferenciar maiúsculas
  const [, y2] = call('ode45', [f, R([[0, 1]]), 1, 'reltol', 1e-8, 'ABSTOL', 1e-10], 2);
  assert.equal(y2.re[y2.rows - 1], y.re[y.rows - 1]);
});

test('ode45 sistema com tspan de vários instantes (Octave, tol 1e-6)', () => {
  // y' = [y2; -y1], y0 = [1; 0]: y = [cos t, -sin t]. Octave nos instantes 0, 0.5, 1, 2:
  const f = fn((t, y) => makeMatrix(2, 1, Float64Array.of(y.re[1], -y.re[0])));
  const [t, y] = call('ode45', [f, R([[0, 0.5, 1, 2]]), R([[1], [0]])], 2);
  assert.deepEqual(colTimes(t), [0, 0.5, 1, 2]);
  assert.deepEqual([y.rows, y.cols], [4, 2]);
  const ref = [[1, 0], [0.8775825463, -0.4794255413], [0.5403021963, -0.8414710261], [-0.4161468232, -0.9092972792]];
  const rows = toRows(y);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) near(rows[i][j], ref[i][j], 1e-6);
});

test('ode45 aceita f devolvendo linha, y0 linha, e f com retorno de tamanho errado dá erro', () => {
  const [t, y] = call('ode45', [fn((t, y) => R([[y.re[1], -y.re[0]]])), R([[0, 1, 2]]), R([[1, 0]])], 2);
  assert.deepEqual([t.rows, y.rows, y.cols], [3, 3, 2]);
  const e = err(() => call('ode45', [fn(() => R([[1, 2]])), R([[0, 1]]), 1], 2));
  assert.equal(e.code, 'badArgument');
  assert.match(e.message, /2 elemento/);
});

test('ode23 (Octave nos instantes 0, 0.5, 1: 1, 0.36777736, 0.13525087; tol 1e-4)', () => {
  const [t, y] = call('ode23', [fn((t, y) => -2 * y), R([[0, 0.5, 1]]), 1], 2);
  assert.deepEqual(colTimes(t), [0, 0.5, 1]);
  const ref = [1, 0.36777736, 0.13525087];
  for (let i = 0; i < 3; i++) near(y.re[i], ref[i], 1e-4); // exato: exp(-2t) = 1, 0.36787944, 0.13533528
});

test('ode45 com uma saída devolve t; erros de entrada', () => {
  const f = fn((t, y) => -y);
  const out = call('ode45', [f, R([[0, 1]]), 1], 1);
  assert.equal(out.length, 1);
  assert.equal(out[0].cols, 1);
  assert.equal(err(() => call('ode45', [1, R([[0, 1]]), 1], 2)).code, 'badArgument');
  assert.equal(err(() => call('ode45', [f, R([[0, 1]])], 2)).code, 'tooFewInputs');
  assert.equal(err(() => call('ode45', [f, R([[0, 1]]), 1, 'RelTol'], 2)).code, 'badArgument');
  assert.equal(err(() => call('ode45', [f, R([[0, 1]]), 1, 'Foo', 1], 2)).code, 'badArgument');
  assert.equal(err(() => call('ode45', [f, R([[0]]), 1], 2)).code, 'badArgument'); // erro do core vira badArgument
  assert.equal(err(() => call('ode45', [f, R([[0, 1]]), complexScalar(1, 1)], 2)).code, 'badArgument');
});

test('erros da função do usuário atravessam sem alteração', () => {
  const boom = new ScriptError('userError', { message: 'falhou' });
  const f = { type: 'function', callSync: () => { throw boom; } };
  for (const [name, args] of [['ode45', [f, R([[0, 1]]), 1]], ['fzero', [f, 1]], ['fsolve', [f, 1]], ['integral', [f, 0, 1]], ['fminsearch', [f, 1]], ['fminbnd', [f, 0, 1]]]) {
    assert.equal(err(() => call(name, args, 1)), boom, name);
  }
});

test('fzero: cos(x)-x de 0.5 (Octave 0.739085133215161, tol 1e-12) e x^2-2 em [1 2]', () => {
  const [x, fval, flag] = call('fzero', [fn((x) => Math.cos(x) - x), 0.5], 3);
  near(x, 0.739085133215161, 1e-12);
  near(fval, 0, 1e-12);
  assert.equal(flag, 1);
  const [x2, f2, fl2] = call('fzero', [fn((x) => el(x) * el(x) - 2), R([[1, 2]])], 3);
  near(x2, 1.4142135623731, 1e-12); // Octave 1.4142135623731
  near(f2, 0, 1e-14);
  assert.equal(fl2, 1);
});

test('fzero: opções, erros e função que devolve valor de matriz 1×1', () => {
  const f = fn((x) => R([[x * x * x - 8]]));
  const [x] = call('fzero', [f, 1, 'TolX', 1e-10], 1);
  near(x, 2, 1e-9);
  const [, , flag] = call('fzero', [f, 1, 'MaxIter', 1], 3);
  assert.equal(flag, 0);
  assert.equal(err(() => call('fzero', [fn((x) => x * x + 1), R([[0, 1]])], 1)).code, 'badArgument'); // sem mudança de sinal
  assert.equal(err(() => call('fzero', [fn((x) => x), R([[1, 2, 3]])], 1)).code, 'badArgument');
  assert.equal(err(() => call('fzero', [fn(() => R([[1, 2]])), 1], 1)).code, 'scalarRequired');
  assert.equal(err(() => call('fzero', [fn((x) => x), 1, 'TolX', -1], 1)).code, 'badArgument');
});

test('fsolve: sistema 2×2, forma de x0/fval e três saídas', () => {
  const F = fn((x) => R([[x.re[0] ** 2 + x.re[1] ** 2 - 5], [x.re[0] - x.re[1] - 1]]));
  const [x, fval, flag] = call('fsolve', [F, R([[1.5], [0.5]]), 'TolFun', 1e-12, 'LineSearch', true], 3);
  assert.deepEqual([x.rows, x.cols], [2, 1]);
  assert.deepEqual([fval.rows, fval.cols], [2, 1]);
  near(x.re[0], 2, 1e-9);
  near(x.re[1], 1, 1e-9);
  near(fval.re[0], 0, 1e-10);
  near(fval.re[1], 0, 1e-10);
  assert.equal(flag, 1);
});

test('fsolve: preserva x0 linha, aceita Jacobian e DiffType', () => {
  let seen = null;
  const F = fn((x) => { seen = [x.rows, x.cols]; return R([[x.re[0] ** 2 - 4, x.re[1] - 3]]); });
  const J = fn((x) => R([[2 * x.re[0], 0], [0, 1]]));
  const [x, fval, flag] = call('fsolve', [F, R([[1, 0]]), 'Jacobian', J, 'DiffType', 'central'], 3);
  assert.deepEqual(seen, [1, 2]);
  assert.deepEqual([x.rows, x.cols], [1, 2]);
  assert.deepEqual([fval.rows, fval.cols], [1, 2]);
  near(x.re[0], 2, 1e-10);
  near(x.re[1], 3, 1e-10);
  assert.equal(flag, 1);
});

test('fsolve: escalar e erros de contrato/opções', () => {
  const [x, fval, flag] = call('fsolve', [fn((x) => x * x - 2), 1], 3);
  near(x, Math.SQRT2, 1e-8);
  near(fval, 0, 1e-8);
  assert.equal(flag, 1);
  assert.equal(err(() => call('fsolve', [fn(() => R([[1, 2]])), 1])).code, 'badArgument');
  assert.equal(err(() => call('fsolve', [fn((x) => x), complexScalar(1, 1)])).code, 'badArgument');
  assert.equal(err(() => call('fsolve', [fn((x) => x), 1, 'Foo', 1])).code, 'badArgument');
  assert.equal(err(() => call('fsolve', [fn((x) => x), 1, 'DiffType', 'bad'])).code, 'badArgument');
  assert.equal(err(() => call('fsolve', [fn((x) => x), 1], 4)).code, 'tooManyOutputs');
});

test('integral: valores do Octave (tol 1e-9) e sinal', () => {
  const sin = fn((x) => Math.sin(x));
  near(call('integral', [sin, 0, Math.PI])[0], 2, 1e-9); // Octave 2
  near(call('integral', [fn((x) => x * x), 1, 0])[0], -0.333333333333, 1e-9); // Octave -0.333333333333
  assert.equal(call('integral', [sin, 1, 1])[0], 0);
  const [q, errbnd] = call('integral', [sin, 0, Math.PI], 2);
  assert.ok(errbnd >= 0 && errbnd < 1e-6);
  near(q, 2, 1e-9);
});

test('integral com limites infinitos (Octave: pi/2 = 1.57079632679, 1, sqrt(pi) = 1.77245385091; tol 1e-6)', () => {
  near(call('integral', [fn((x) => 1 / (1 + x * x)), 0, Infinity])[0], 1.57079632679, 1e-6);
  near(call('integral', [fn((x) => Math.exp(-x)), 0, Infinity])[0], 1, 1e-6);
  near(call('integral', [fn((x) => Math.exp(-x * x)), -Infinity, Infinity])[0], 1.77245385091, 1e-6);
  near(call('integral', [fn((x) => Math.exp(x)), -Infinity, 0])[0], 1, 1e-6);
  near(call('integral', [fn((x) => Math.exp(-x)), Infinity, 0])[0], -1, 1e-6);
});

test('integral: opções, avisos e erros', () => {
  const f = fn((x) => Math.sin(1 / x));
  takeWarnings();
  call('integral', [f, 1e-6, 1, 'AbsTol', 1e-14, 'RelTol', 1e-14]);
  const w = takeWarnings();
  assert.equal(w.length, 1);
  assert.equal(w[0].identifier, 'EEVL:integral:tolerance');
  assert.equal(err(() => call('integral', [f, R([[0, 1]]), 1])).code, 'scalarRequired');
  assert.equal(err(() => call('integral', [fn((x) => 1 / Math.sqrt(x)), 0, 1])).code, 'badArgument'); // singular no extremo
  assert.equal(err(() => call('integral', [f, NaN, 1])).code, 'badArgument');
  assert.equal(err(() => call('integral', [3, 0, 1])).code, 'badArgument');
  assert.equal(err(() => call('integral', [f, 0])).code, 'tooFewInputs');
});

test('fminsearch: Rosenbrock com tolerâncias apertadas (Octave [1 1], fval 4.5e-18; tol 1e-6)', () => {
  const rosen = fn((x) => 100 * (x.re[1] - x.re[0] ** 2) ** 2 + (1 - x.re[0]) ** 2);
  const [x, fval, flag] = call('fminsearch', [rosen, R([[-1.2, 1]]), 'TolX', 1e-8, 'TolFun', 1e-8, 'MaxIter', 1000, 'MaxFunEvals', 2000], 3);
  assert.deepEqual([x.rows, x.cols], [1, 2]);
  near(x.re[0], 1, 1e-6);
  near(x.re[1], 1, 1e-6);
  near(fval, 0, 1e-10);
  assert.equal(flag, 1);
});

test('fminsearch: padrão (tol 1e-4) e forma de x0', () => {
  // Octave: x = [1.000061 2.000023], fval 4.18e-09 (algoritmo diferente: tolerância 1e-3)
  const [x, fval] = call('fminsearch', [fn((x) => (x.re[0] - 1) ** 2 + (x.re[1] - 2) ** 2), R([[0, 0]])], 2);
  near(x.re[0], 1, 1e-3);
  near(x.re[1], 2, 1e-3);
  assert.ok(fval < 1e-6);
  // escalar: x chega como número e volta como número (Octave 3.00000, 1.00000)
  const [xs, fs] = call('fminsearch', [fn((x) => (x - 3) ** 2 + 1), 0], 2);
  assert.equal(typeof xs, 'number');
  near(xs, 3, 1e-3);
  near(fs, 1, 1e-6);
  // x0 coluna: f recebe coluna e x volta coluna
  let seen = null;
  const [xc] = call('fminsearch', [fn((x) => { seen = [x.rows, x.cols]; return (x.re[0] - 1) ** 2 + x.re[1] ** 2; }), R([[0], [1]])], 1);
  assert.deepEqual(seen, [2, 1]);
  assert.deepEqual([xc.rows, xc.cols], [2, 1]);
});

test('fminsearch: limite de avaliações dá exitflag 0; erros', () => {
  const [, , flag] = call('fminsearch', [fn((x) => (x.re[0] - 1) ** 2 + (x.re[1] - 2) ** 2), R([[0, 0]]), 'MaxFunEvals', 5], 3);
  assert.equal(flag, 0);
  assert.equal(err(() => call('fminsearch', [fn((x) => x), makeMatrix(0, 0)])).code, 'badArgument');
  assert.equal(err(() => call('fminsearch', [fn((x) => x), complexScalar(1, 1)])).code, 'badArgument');
  assert.equal(err(() => call('fminsearch', [fn(() => R([[1, 2]])), 1])).code, 'scalarRequired');
});

test('nelderMead direto (n = 1, ponto de partida nulo usa 0.00025)', () => {
  const pts = [];
  const r = nelderMead((x) => { pts.push(x[0]); return (x[0] - 0.5) ** 2; }, [0]);
  assert.equal(pts[1], 0.00025);
  near(r.x[0], 0.5, 1e-3);
  assert.equal(r.exitflag, 1);
});

test('fminbnd: parábola, TolX e saídas [x, fval, exitflag]', () => {
  const [x, fval, flag] = call('fminbnd', [fn((x) => (x - 2) ** 2), 0, 5], 3);
  near(x, 2, 1e-4);
  near(fval, 0, 1e-8);
  assert.equal(flag, 1);
  const [x2] = call('fminbnd', [fn((x) => (x - 2) ** 2), 0, 5, 'tolx', 1e-10], 1);
  near(x2, 2, 1e-7);
  assert.equal(lookup('fminbnd').maxOut, 3);
  // MATLAB: fminbnd(@cos, 3, 4) = pi
  near(call('fminbnd', [fn((x) => Math.cos(x)), 3, 4])[0], Math.PI, 1e-4);
});

test('fminbnd: mínimo na fronteira, f recebe escalares reais nunca nos extremos', () => {
  const seen = [];
  const [x] = call('fminbnd', [fn((x) => { seen.push(typeof x); return x; }), 0, 1]);
  assert.ok(x > 0 && x < 2e-4);
  assert.ok(seen.every((t) => t === 'number'));
});

test('fminbnd: limite de avaliações dá exitflag 0; erros', () => {
  const f = fn((x) => Math.abs(x - 0.3));
  assert.equal(call('fminbnd', [f, 0, 1, 'TolX', 1e-12, 'MaxFunEvals', 4], 3)[2], 0);
  assert.equal(call('fminbnd', [f, 0, 1, 'TolX', 1e-12, 'MaxIter', 2], 3)[2], 0);
  assert.equal(err(() => call('fminbnd', [f, 2, 1])).code, 'badArgument'); // x1 > x2
  assert.equal(err(() => call('fminbnd', [f, 0, Infinity])).code, 'badArgument');
  assert.equal(err(() => call('fminbnd', [f, 0, 1, 'Foo', 1])).code, 'badArgument'); // opção desconhecida
  assert.equal(err(() => call('fminbnd', [f, 0, 1, 'TolX'])).code, 'badArgument'); // par incompleto
  assert.equal(err(() => call('fminbnd', [1, 0, 1])).code, 'badArgument'); // não é função
  assert.equal(err(() => call('fminbnd', [f, 0])).code, 'tooFewInputs');
  err(() => call('fminbnd', [f, 0, complexScalar(1, 1)])); // limite complexo é erro
  assert.equal(err(() => call('fminbnd', [fn(() => complexScalar(1, 1)), 0, 1])).code, 'scalarRequired');
  assert.equal(err(() => call('fminbnd', [f, 0, 1], 4)).code, 'tooManyOutputs');
});
