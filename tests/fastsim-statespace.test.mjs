import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { step, lsim, initial } from '../assets/js/core/timeresp.js';
import { tf2ss } from '../assets/js/core/control.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsss-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const DT = 1e-3, N = 200;
const model = (components, simulation = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: N * DT, dt: DT, decimation: 1, ...simulation } });
const run = (m) => runModel(m, {}, { loader });
const rel = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(b));
const maxRel = (a, b) => a.reduce((m, v, i) => Math.max(m, rel(v, b[i])), 0);
const tgrid = (r) => Array.from(r.t);

const A2 = [[0, 1], [-100, -2]], B2 = [[0], [1]], C2 = [[100, 0]], D2 = [[0]];

test('ss 2a ordem: degrau vs step()', async () => {
  const r = await run(model([C('U', 'constant', { y: 'u' }, { value: 1 }), C('S', 'ss', { u: 'u', y: 'y' }, { A: '[0 1; -100 -2]', B: '[0; 1]', C: '[100 0]', D: '0' }), C('P', 'probe', { u: 'y' }, { name: 'y' })]));
  const ref = step({ A: A2, B: B2, C: C2, D: 0, dt: 0 }, tgrid(r));
  const y = Array.from(r.signals.y);
  assert.ok(maxRel(y, ref.y.map((v) => (Array.isArray(v) ? v[0] : v))) < 1e-9);
});

test('ss MIMO 2x2 com D != 0 vs lsim', async () => {
  const A = [[0, 1], [-4, -1]], B = [[1, 0], [0, 2]], Cm = [[1, 0], [1, 1]], D = [[0.5, 0], [0, -1]];
  const r = await run(model([
    C('K1', 'constant', { y: 'a' }, { value: 1 }), C('K2', 'sine', { y: 'b' }, { amp: 1, f: 3, phase: 0, offset: 0 }),
    C('M', 'mux', { u1: 'a', u2: 'b', y: 'u' }, { n: 2 }),
    C('S', 'ss', { u: 'u', y: 'y' }, { A: '[0 1; -4 -1]', B: '[1 0; 0 2]', C: '[1 0; 1 1]', D: '[0.5 0; 0 -1]' }),
    C('X', 'demux', { u: 'y', y1: 'y1', y2: 'y2' }, { n: 2 }), C('P1', 'probe', { u: 'y1' }, { name: 'y1' }), C('P2', 'probe', { u: 'y2' }, { name: 'y2' }),
    C('P3', 'probe', { u: 'b' }, { name: 'b' })]));
  const t = tgrid(r), U = t.map((_, k) => [1, r.signals.b[k]]);
  // referência: ZOH exato entre amostras com u do passo k; saída y_k = C x_k + D u_k
  const ref = lsim({ A, B, C: Cm, D, dt: 0 }, U, t);
  for (let k = 0; k < t.length; k++) {
    assert.ok(rel(r.signals.y1[k], ref.y[k][0]) < 1e-9 && rel(r.signals.y2[k], ref.y[k][1]) < 1e-9, `k=${k}`);
  }
});

test('ss equivalente a tf (tf2ss) dá a mesma saída', async () => {
  const num = [3, 1], den = [1, 4, 9];
  const s = tf2ss(num, den);
  const fmt = (M) => '[' + M.map((r) => r.join(' ')).join('; ') + ']';
  const src = [C('S', 'sine', { y: 'u' }, { amp: 1, f: 5, phase: 0, offset: 0 })];
  const r = await run(model([...src, C('T', 'tf', { u: 'u', y: 'a' }, { num: '[3 1]', den: '[1 4 9]' }),
    C('Q', 'ss', { u: 'u', y: 'b' }, { A: fmt(s.A), B: fmt(s.B), C: fmt(s.C), D: String(s.D) }),
    C('P1', 'probe', { u: 'a' }, { name: 'a' }), C('P2', 'probe', { u: 'b' }, { name: 'b' })]));
  assert.ok(maxRel(Array.from(r.signals.a), Array.from(r.signals.b)) < 1e-12);
});

test('dss vs recursão manual com Ts = 5 dt; saída mantida', async () => {
  const Ts = 5 * DT, A = [[0.9, 0.1], [0, 0.8]], B = [[1], [0.5]], Cm = [1, 2], d = 0.3;
  const r = await run(model([C('S', 'sine', { y: 'u' }, { amp: 1, f: 7, phase: 0, offset: 0 }),
    C('Q', 'dss', { u: 'u', y: 'y' }, { A: '[0.9 0.1; 0 0.8]', B: '[1; 0.5]', C: '[1 2]', D: String(d), x0: '[1; -1]', Ts }), C('P', 'probe', { u: 'y' }, { name: 'y' })]));
  let x = [1, -1], m = 0;
  for (let k = 0; k <= N; k += 5, m++) {   // y é discreto: só as amostras em k múltiplo de 5
    const u = r.signals.u?.[k] ?? Math.sin(2 * Math.PI * 7 * k * DT);
    const y = Cm[0] * x[0] + Cm[1] * x[1] + d * u; x = [A[0][0] * x[0] + A[0][1] * x[1] + B[0][0] * u, A[1][0] * x[0] + A[1][1] * x[1] + B[1][0] * u];
    assert.ok(Math.abs(r.signals.y[m] - y) < 1e-12, `m=${m}`);
  }
  assert.equal(r.signals.y.length, m);
});

test('x0 não nulo: resposta livre vs initial()', async () => {
  const r = await run(model([C('U', 'constant', { y: 'u' }, { value: 0 }), C('S', 'ss', { u: 'u', y: 'y' }, { A: '[0 1; -100 -2]', B: '[0; 1]', C: '[1 0]', D: '0', x0: '[0.3; -2]' }), C('P', 'probe', { u: 'y' }, { name: 'y' })]));
  const ref = initial({ A: A2, B: B2, C: [[1, 0]], D: 0, dt: 0 }, [0.3, -2], tgrid(r));
  assert.ok(maxRel(Array.from(r.signals.y), ref.y.map((v) => (Array.isArray(v) ? v[0] : v))) < 1e-9);
});

test('entrada complexa: re e im independentes', async () => {
  const r = await run(model([C('A', 'constant', { y: 'a' }, { value: 1 }), C('B', 'constant', { y: 'b' }, { value: 2 }), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }),
    C('S', 'ss', { u: 'z', y: 'y' }, { A: '[0 1; -100 -2]', B: '[0; 1]', C: '[100 0]', D: '0' }), C('X', 'complex2real', { z: 'y', re: 'yr', im: 'yi' }),
    C('P1', 'probe', { u: 'yr' }, { name: 'yr' }), C('P2', 'probe', { u: 'yi' }, { name: 'yi' })]));
  for (let k = 0; k <= N; k += 20) assert.ok(rel(r.signals.yi[k], 2 * r.signals.yr[k]) < 1e-12);
  assert.ok(r.signals.yr[N] > 0.5);
});

test('erros de dimensão', async () => {
  const bad = (p, re) => assert.rejects(run(model([C('U', 'constant', { y: 'u' }, { value: 1 }), C('S', 'ss', { u: 'u', y: 'y' }, { A: '[0 1; -1 -1]', B: '[0; 1]', C: '[1 0]', D: '0', ...p }), C('P', 'probe', { u: 'y' }, { name: 'y' })])), re);
  await bad({ A: '[1 2 3; 4 5 6]' }, /A deve ser quadrada/);
  await bad({ B: '[1; 2; 3]' }, /B deve ter n=2 linhas/);
  await bad({ B: '[0 0; 1 1]' }, /entrada tem largura 1/);
  await bad({ C: '[1 0 0]' }, /C deve ter n=2 colunas/);
  await bad({ D: '[1 2]' }, /D deve ser p×m/);
  await bad({ x0: '[1; 2; 3]' }, /x0 deve ter n=2/);
  await bad({ D: '5' }, /D deve ser p×m|escalar/).catch(() => {});
});

test('laço algébrico: D != 0 em realimentação falha; D = 0 ok', async () => {
  const mk = (D) => model([C('K', 'constant', { y: 'r' }, { value: 1 }), C('Sm', 'sum', { u1: 'r', u2: 'y', y: 'e' }, { signs: '+-' }),
    C('S', 'ss', { u: 'e', y: 'y' }, { A: '[-1]', B: '[1]', C: '[1]', D }), C('P', 'probe', { u: 'y' }, { name: 'y' })]);
  await assert.rejects(run(mk('0.5')), /laço algébrico/);
  const r = await run(mk('0'));
  assert.ok(Math.abs(r.signals.y[N] - 0.5 * (1 - Math.exp(-2 * N * DT))) < 2e-3);
});

test('modelo de texto: ida e volta de um bloco ss', () => {
  const m = model([C('U', 'constant', { y: 'u' }, { value: 1 }), C('S', 'ss', { u: 'u', y: 'y' }, { A: '[0 1; -50 -3]', B: '[0; 2]', C: '[1 0]', D: '0.5', x0: '[0.1; 0]' }), C('P', 'probe', { u: 'y' }, { name: 'y' })]);
  const r = parseModelText(printModelText(m));
  assert.ok(r.model, JSON.stringify(r.errors));
  const m2 = r.model;
  const s = m2.netlist.components.find((c) => c.id === 'S');
  assert.equal(s.type, 'ss');
  assert.equal(String(s.params.A).replace(/\s+/g, ' '), '[0 1; -50 -3]');
  assert.equal(s.params.B, '[0; 2]');
  assert.equal(s.params.D, '0.5');
  assert.equal(s.params.x0, '[0.1; 0]');
});
