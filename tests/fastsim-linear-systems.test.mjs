// Grupo "Sistemas Lineares": domínio contínuo | discretizado | discreto em tf, ss e integrator; reset e pausa do integrador (docs/FAST-SIM.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { c2dModel } from '../assets/js/core/discretization.js';
import { tf, ss } from '../assets/js/core/models.js';
import { fastsimDomain, FASTSIM_CATEGORIES, normalizeComponent } from '../assets/js/editor/domains/fastsim.js';
import { portSpecs } from '../assets/js/fastsim/model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-lin-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop: 0.5, dt: 0.01, decimation: 1, ...sim } }, {}, { loader });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const Y = (d, n = 'y') => Array.from(d.signals[n]);

test('categoria "Sistemas Lineares": tf, ss, integrator, gain e sum; Contínuo deixou de existir', () => {
  const cat = (id) => FASTSIM_CATEGORIES.find((c) => c.id === id)?.types ?? [];
  assert.deepEqual([...cat('linear')].sort(), ['gain', 'integrator', 'ss', 'sum', 'tf']);
  assert.equal(FASTSIM_CATEGORIES.some((c) => c.id === 'continuous'), false);
  assert.ok(!cat('math').includes('gain') && !cat('math').includes('sum'));
});

test('domínio: três opções, método padrão tustin, Ts só fora do contínuo, wc só com prewarp', () => {
  for (const t of ['tf', 'ss', 'integrator']) {
    const P = fastsimDomain.types[t].params;
    assert.deepEqual(P.domain.options, ['continuous', 'discretized', 'discrete'], t);
    assert.equal(P.domain.default, 'continuous');
    assert.equal(P.dmethod.default, 'tustin');
    assert.deepEqual(P.dmethod.options, t === 'integrator' ? ['impulse', 'tustin', 'zoh'] : ['tustin', 'zoh', 'euler', 'prewarp', 'matched']);
    assert.deepEqual(P.Ts.when.domain, ['discretized', 'discrete']);
    if (t === 'integrator') assert.equal(P.wc, undefined);
    else assert.deepEqual(P.wc.when, { domain: ['discretized'], dmethod: ['prewarp'] });
  }
});

test('normalizeComponent: discretized = dtf/dss/dintegrator com dmethod; discrete = sem dmethod; contínuo sem Ts', () => {
  const n = (type, params) => normalizeComponent({ id: 'X', type, params });
  const a = n('tf', { domain: 'discretized', num: '[1]', den: '[1 1]', Ts: '0.1' });
  assert.equal(a.type, 'dtf'); assert.equal(a.params.dmethod, 'tustin'); assert.equal(a.params.domain, undefined);
  const b = n('tf', { domain: 'discrete', num: '[1]', den: '[1 -0.5]', Ts: '0.1', dmethod: 'zoh' });
  assert.equal(b.type, 'dtf'); assert.equal(b.params.dmethod, undefined);
  assert.equal(n('ss', { domain: 'discretized', A: '[-1]', B: '[1]', C: '[1]', D: '0', Ts: '0.1', dmethod: 'prewarp', wc: '3' }).params.wc, '3');
  assert.equal(n('integrator', { domain: 'discrete', Ts: '0.1', imethod: 'backward' }).type, 'dintegrator');
  const c = n('integrator', { domain: 'continuous', Ts: '0.1', x0: '0' });
  assert.equal(c.type, 'integrator'); assert.equal(c.params.Ts, undefined);
  assert.equal(n('tf', { num: '[1]', den: '[1 1]' }).type, 'tf');   // arquivo antigo, sem domain
});

test('discretized tf: o resultado é o de c2d do Scripts (core/discretization) para cada método', async () => {
  const num = [10], den = [1, 10], Ts = 0.05;
  for (const [m, wc] of [['tustin'], ['zoh'], ['euler'], ['prewarp', 8], ['matched']]) {
    const d = await run([C('R', 'step', { y: 'u' }, { t0: 0, before: 0, after: 1 }),
      C('G', 'tf', { u: 'u', y: 'y' }, { domain: 'discretized', num: '[10]', den: '[1 10]', Ts, dmethod: m, ...(wc ? { wc } : {}) }), probe('y')], { dt: Ts });
    const r = c2dModel(tf(num, den, 0), Ts, m, wc);
    // referência: equação de diferenças de r (forma direta), entrada degrau
    const a = r.den.map((x) => x / r.den[0]), b = [...Array(a.length - r.num.length).fill(0), ...r.num].map((x) => x / r.den[0]);   // b[i] multiplica u[k-i]
    const ref = []; const u = d.t.map(() => 1);
    for (let k = 0; k < d.t.length; k++) {
      let v = 0;
      for (let i = 0; i < b.length; i++) if (k - i >= 0) v += b[i] * u[k - i];
      for (let i = 1; i < a.length; i++) if (k - i >= 0) v -= a[i] * ref[k - i];
      ref.push(v);
    }
    const y = Y(d);
    assert.ok(y.length > 5, m);
    for (let k = 0; k < y.length; k++) near(y[k], ref[k], 1e-9, `${m} k=${k}`);
  }
});

test('discretized ss tustin = dss com as matrizes de c2d; x0 e sistema SISO de 2ª ordem', async () => {
  const A = [[0, 1], [-100, -2]], B = [[0], [1]], Cm = [[1, 0]], D = [[0]], Ts = 0.005;
  const r = c2dModel(ss(A, B, Cm, D, 0), Ts, 'tustin');
  const fmt = (M) => `[${M.map((x) => x.join(' ')).join('; ')}]`;
  const ref = await run([C('R', 'step', { y: 'u' }, { t0: 0, before: 0, after: 1 }), C('G', 'dss', { u: 'u', y: 'y' }, { A: fmt(r.A), B: fmt(r.B), C: fmt(r.C), D: fmt(r.D), x0: '0', Ts }), probe('y')], { dt: Ts, tStop: 6 });
  const got = await run([C('R', 'step', { y: 'u' }, { t0: 0, before: 0, after: 1 }), C('G', 'ss', { u: 'u', y: 'y' }, { domain: 'discretized', A: '[0 1; -100 -2]', B: '[0; 1]', C: '[1 0]', D: '0', x0: '0', Ts }), probe('y')], { dt: Ts, tStop: 6 });
  assert.deepEqual(Y(got), Y(ref));
  near(Y(got).at(-1), 0.01, 2e-3, 'regime = 1/100');
});

test('integrator discretizado: tustin = regra trapezoidal; euler/zoh = progressivo; backward só no discreto', async () => {
  const mk = (extra) => [C('R', 'ramp', { y: 'u' }, { slope: 2 }), C('I', 'integrator', { u: 'u', y: 'y' }, { x0: '0', Ts: 0.1, ...extra }), probe('y')];
  const sim = { dt: 0.1, tStop: 1 };
  const T = Y(await run(mk({ domain: 'discretized', dmethod: 'tustin' }), sim));
  const trap = Y(await run(mk({ domain: 'discrete', imethod: 'trapezoidal' }), sim));
  T.forEach((v, k) => near(v, 0.1 * trap[k], 1e-12));
  T.forEach((v, k) => near(v, (0.1 * k) ** 2, 1e-12, `trapézio exato em rampa k=${k}`));
  const E = Y(await run(mk({ domain: 'discretized', dmethod: 'euler' }), sim)), Z = Y(await run(mk({ domain: 'discretized', dmethod: 'zoh' }), sim)), F = Y(await run(mk({ domain: 'discrete', imethod: 'forward' }), sim));
  assert.deepEqual(E, Z); E.forEach((v, k) => near(v, 0.1 * F[k], 1e-12));
  E.forEach((v, k) => near(v, (0.1 * k) ** 2 - 0.1 * 0.1 * k, 1e-12, `progressivo k=${k}`));   // atrasa Ts·t
  const Bk = Y(await run(mk({ domain: 'discrete', imethod: 'backward' }), sim));
  const I = Y(await run(mk({ domain: 'discretized', dmethod: 'impulse' }), sim));
  I.forEach((v, k) => near(v, 0.1 * Bk[k], 1e-12, `impulse k=${k}`));
  Bk.forEach((v, k) => near(v, ((0.1 * k) ** 2 + 0.1 * 0.1 * k) / 0.1, 1e-12, `atrasado k=${k}`));
});

test('portas do integrador por layout: u | u, r | u, r, h', () => {
  const ids = (lay, t = 'integrator') => portSpecs(t, { layout: lay }).map((p) => p.id);
  assert.deepEqual(ids('normal'), ['u', 'y']); assert.deepEqual(ids(undefined), ['u', 'y']);
  assert.deepEqual(ids('reset'), ['u', 'r', 'y']); assert.deepEqual(ids('reset-pause'), ['u', 'r', 'h', 'y']);
  assert.deepEqual(ids('reset-pause', 'dintegrator'), ['u', 'r', 'h', 'y']);
  const sp = fastsimDomain.types.integrator;
  assert.deepEqual(sp.ports({ layout: 'reset-pause' }).map((p) => p.id), ['u', 'r', 'h', 'y']);
});

const stepsAt = (t0, t1) => C('CMD', 'step', { y: 'cmd' }, { t0, before: 0, after: 1 });
test('reset (nível): enquanto ativo a saída vai a x0 e fica; solto, integra de x0 (um dt de atraso)', async () => {
  for (const method of ['euler', 'tustin', 'rk4']) {
    const d = await run([C('K', 'constant', { y: 'u' }, { value: 1 }), C('RS', 'step', { y: 'rst' }, { t0: 0.30, before: 0, after: 1 }), C('RS2', 'step', { y: 'off' }, { t0: 0.40, before: 0, after: 1 }),
      C('SUB', 'sum', { u1: 'rst', u2: 'off', y: 'pulse' }, { signs: '+-' }),
      C('I', 'integrator', { u: 'u', r: 'pulse', y: 'y' }, { x0: '0.5', layout: 'reset' }), probe('y')], { integration: method });
    const y = Y(d), t = Array.from(d.t);
    const at = (tt) => y[t.findIndex((x) => Math.abs(x - tt) < 1e-9)];
    near(at(0.25), 0.5 + 0.25, 0.02, `${method} integra antes`);
    near(at(0.36), 0.5, 1e-9, `${method} em reset`);
    near(at(0.45), 0.5 + 0.05, 0.02, `${method} retoma de x0`);
  }
});

test('pausa: segura a saída; reset vence a pausa; dintegrator (discretizado) respeita os comandos', async () => {
  const mk = (type, extra) => [C('K', 'constant', { y: 'u' }, { value: 1 }),
    C('H1', 'step', { y: 'h1' }, { t0: 0.2, before: 0, after: 1 }), C('H2', 'step', { y: 'h2' }, { t0: 0.4, before: 0, after: 1 }), C('HS', 'sum', { u1: 'h1', u2: 'h2', y: 'hold' }, { signs: '+-' }),
    C('R0', 'constant', { y: 'rst' }, { value: 0 }),
    C('I', type, { u: 'u', r: 'rst', h: 'hold', y: 'y' }, { x0: '0', layout: 'reset-pause', ...extra }), probe('y')];
  for (const [type, extra] of [['integrator', {}], ['integrator', { domain: 'discretized', Ts: 0.01, dmethod: 'tustin' }], ['integrator', { domain: 'discrete', Ts: 0.01, imethod: 'forward' }]]) {
    const d = await run(mk(type, extra)), y = Y(d), t = Array.from(d.t);
    const at = (tt) => y[t.findIndex((x) => Math.abs(x - tt) < 1e-9)];
    const scale = extra.domain === 'discrete' ? 100 : 1;
    near(at(0.15), 0.15 * scale, 0.02 * scale, 'integra'); near(at(0.35), at(0.25), 1e-9, 'pausado'); near(at(0.35), 0.2 * scale, 0.02 * scale, 'valor segurado');
    near(at(0.5), at(0.4) + 0.1 * scale, 0.03 * scale, 'retoma após a pausa');
  }
  // reset e pausa ao mesmo tempo: reset vence
  const d = await run([C('K', 'constant', { y: 'u' }, { value: 1 }), C('R1', 'constant', { y: 'rst' }, { value: 1 }), C('H1', 'constant', { y: 'hold' }, { value: 1 }),
    C('I', 'integrator', { u: 'u', r: 'rst', h: 'hold', y: 'y' }, { x0: '2', layout: 'reset-pause' }), probe('y')]);
  Y(d).slice(2).forEach((v) => assert.equal(v, 2));
});

test('anti-windup: integrador com limite e reset condicional fica limitado e sai da saturação sem sobrepasso acumulado', async () => {
  // planta pura 1/s com limite superior 1: u=1 satura em 1; o reset do exemplo leva o estado de volta quando a referência cai
  const d = await run([C('K', 'step', { y: 'u' }, { t0: 0, before: 0, after: 1 }), C('R', 'step', { y: 'rst' }, { t0: 0.8, before: 0, after: 1 }),
    C('I', 'integrator', { u: 'u', r: 'rst', y: 'y' }, { x0: '0', lower: '-1', upper: '0.5', layout: 'reset' }), probe('y')], { tStop: 1, integration: 'euler' });
  const y = Y(d); assert.ok(Math.max(...y) <= 0.5 + 1e-12); near(y.at(-1), 0, 1e-12, 'reset leva a x0');
});

test('exemplo anti-windup.evlm: o integrador pausado não "enrola"; o simples fica saturado após a referência cair', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseModelText } = await import('../assets/js/fastsim/text-model.js');
  const r = parseModelText(readFileSync(new URL('../experiments/fast-sim/examples/anti-windup.evlm', import.meta.url), 'utf8'));
  assert.ok(r.ok, JSON.stringify(r.errors));
  const d = await runModel(r.model, {}, { loader });
  const t = Array.from(d.t), at = (x) => t.findIndex((v) => v >= x);
  const yA = Y(d, 'yA'), yB = Y(d, 'yB');
  near(yB.at(-1), 0.8, 0.01, 'B segue a referência final');
  assert.ok(yA[at(3)] > 0.9 && yB[at(3)] < 0.8, `A (enrolado) ${yA[at(3)]} vs B ${yB[at(3)]}`);
});

test('integrador discretizado: amostra atual e passada após degrau em k=0', async () => {
  const expected = { impulse: [0.1, 0.2, 0.3], tustin: [0.05, 0.15, 0.25], zoh: [0, 0.1, 0.2] };
  for (const [method, ref] of Object.entries(expected)) {
    const blocks = [C('R', 'step', {y: 'u'}, {t0: 0, before: 0, after: 1}),
      C('I', 'integrator', {u: 'u', y: 'y'}, {domain: 'discretized', dmethod: method, Ts: 0.1, x0: '0'}), probe('y')];
    const y = Y(await run(blocks, {dt: 0.1, tStop: 0.2}));
    ref.forEach((v, k) => near(y[k], v, 1e-12, `${method} k=${k}`));
  }
});


test('integrador discreto acumula sem Ts, com três regras e períodos distintos', async () => {
  const expected = {forward: [0, 1, 2], backward: [1, 2, 3], trapezoidal: [0.5, 1.5, 2.5]};
  for (const Ts of [0.1, 0.25]) for (const [method, ref] of Object.entries(expected)) {
    const blocks = [C('R', 'step', {y: 'u'}, {t0: 0, before: 0, after: 1}),
      C('I', 'integrator', {u: 'u', y: 'y'}, {domain: 'discrete', imethod: method, Ts, x0: '0'}), probe('y')];
    const y = Y(await run(blocks, {dt: Ts, tStop: 2 * Ts}));
    ref.forEach((v, k) => near(y[k], v, 1e-12, `${method}, Ts=${Ts}, k=${k}`));
  }
});

test('ganho integral em todos os domínios e métodos contínuos', async () => {
  const make = (params) => [C('R', 'step', {y: 'u'}, {t0: 0, before: 0, after: 1}),
    C('I', 'integrator', {u: 'u', y: 'y'}, {ki: '3', x0: '0', ...params}), probe('y')];
  for (const integration of ['euler', 'tustin', 'predictive', 'heun', 'rk4', 'rosenbrock']) {
    const d = await run(make({}), {dt: 0.01, tStop: 0.2, integration});
    near(Y(d).at(-1), 0.6, 0.04, integration);
  }
  for (const method of ['impulse', 'tustin', 'zoh']) {
    const y = Y(await run(make({domain: 'discretized', dmethod: method, Ts: 0.1}), {dt: 0.1, tStop: 0.2}));
    const ref = {impulse: [0.3, 0.6, 0.9], tustin: [0.15, 0.45, 0.75], zoh: [0, 0.3, 0.6]}[method];
    ref.forEach((v, k) => near(y[k], v, 1e-12, method));
  }
  for (const method of ['forward', 'backward', 'trapezoidal']) {
    const y = Y(await run(make({domain: 'discrete', imethod: method, Ts: 0.1}), {dt: 0.1, tStop: 0.2}));
    const ref = {forward: [0, 3, 6], backward: [3, 6, 9], trapezoidal: [1.5, 4.5, 7.5]}[method];
    ref.forEach((v, k) => near(y[k], v, 1e-12, method));
  }
});

test('constante de tempo e funções de transferência simbólicas do integrador', async () => {
  const {integratorHint} = await import('../assets/js/editor/domains/fastsim.js');
  const {integratorTransferLatex} = await import('../experiments/fast-sim/integrator-panel.js');
  assert.equal(integratorHint('ki', '2', {domain: 'continuous'}), 'Tᵢ = 0.5 s');
  assert.equal(integratorHint('ki', '0', {domain: 'discretized'}), 'Tᵢ = ∞');
  assert.equal(integratorHint('ki', 'K', {domain: 'continuous'}), 'Tᵢ = 1 / Kᵢ');
  assert.equal(integratorHint('ki', '2', {domain: 'discrete'}), null);
  assert.match(integratorTransferLatex('continuous'), /K_i.*s/);
  assert.match(integratorTransferLatex('discretized', 'impulse'), /K_iT_sz/);
  assert.match(integratorTransferLatex('discretized', 'tustin'), /K_iT_s\(z\+1\)/);
  assert.match(integratorTransferLatex('discrete', 'forward'), /K_i/);
  assert.doesNotMatch(integratorTransferLatex('discrete', 'forward'), /T_s/);
});
