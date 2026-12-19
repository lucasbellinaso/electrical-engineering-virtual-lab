// Período de amostragem herdado (Ts = -1, como no Simulink) nos blocos discretos do Fast Sim (docs/FAST-SIM.md, "Ts herdado"):
// algoritmo puro (fastsim/inherit-ts.js), resolução no motor (model.js) e equivalência com o mesmo Ts escrito à mão.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { isInheritTs, resolveInheritedTs, INHERIT_TS } from '../assets/js/fastsim/inherit-ts.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsi-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const P = (sig, name = sig) => C(`P_${name}`, 'probe', { u: sig }, { name });
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation } });
const run = (m) => runModel(m, {}, { loader });

test('isInheritTs: -1 em número, texto ou matriz 1x1; outros valores não', () => {
  assert.equal(INHERIT_TS, -1);
  for (const v of [-1, '-1', ' -1 ', '-1.0', [[-1]], [-1]]) assert.equal(isInheritTs(v), true, JSON.stringify(v));
  for (const v of [0, '0', '', '1e-4', 1, -2, '-1/2', 'Ts', undefined, null, [[1, -1]]]) assert.equal(isInheritTs(v), false, JSON.stringify(v));
});

test('resolveInheritedTs: herda do amostrado, passa por puros e por outros que herdam; a menor taxa vence', () => {
  const { rates, errors } = resolveInheritedTs([
    { id: 'S', kind: 'sampled', rate: { Ts: 1e-3, offset: 2e-4 }, ins: ['src'] },
    { id: 'src', kind: 'continuous', ins: [] },
    { id: 'G', kind: 'pure', ins: ['S'] },
    { id: 'D1', kind: 'inherit', ins: ['G'] },
    { id: 'D2', kind: 'inherit', ins: ['D1'] },
    { id: 'F', kind: 'sampled', rate: { Ts: 1e-4 }, ins: ['src'] },
    { id: 'K', kind: 'const', ins: [] },
    { id: 'M', kind: 'inherit', ins: ['D2', 'F', 'K'] },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(rates.get('D1'), { Ts: 1e-3, offset: 2e-4, from: 'S' });
  assert.deepEqual(rates.get('D2'), { Ts: 1e-3, offset: 2e-4, from: 'S' });
  assert.deepEqual(rates.get('M'), { Ts: 1e-4, offset: 0, from: 'F' });
});

test('resolveInheritedTs: erros de entrada contínua, só constantes e laço sem Ts', () => {
  const { rates, errors } = resolveInheritedTs([
    { id: 'T', kind: 'continuous', ins: [] },
    { id: 'A', kind: 'inherit', ins: ['K', 'T'] },
    { id: 'K', kind: 'const', ins: [] },
    { id: 'B', kind: 'inherit', ins: ['K'] },
    { id: 'L1', kind: 'inherit', ins: ['L2'] },
    { id: 'L2', kind: 'pure', ins: ['L1', 'K'] },
  ]);
  assert.equal(rates.size, 0);
  assert.deepEqual(errors.find((e) => e.id === 'A'), { id: 'A', reason: 'continuous', input: 1, from: 'T' });
  assert.deepEqual(errors.find((e) => e.id === 'B'), { id: 'B', reason: 'const' });
  assert.deepEqual(errors.find((e) => e.id === 'L1'), { id: 'L1', reason: 'loop' });
});

test('resolveInheritedTs: atraso que herda dentro de um laço toma a taxa da entrada externa do laço', () => {
  const { rates, errors } = resolveInheritedTs([
    { id: 'R', kind: 'sampled', rate: { Ts: 5e-5 }, ins: [] },
    { id: 'S', kind: 'pure', ins: ['R', 'D'] },
    { id: 'D', kind: 'inherit', ins: ['S'] },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(rates.get('D'), { Ts: 5e-5, offset: 0, from: 'R' });
});

/** Mesma cadeia com Ts escrito e com Ts = -1: resultados e taxas iguais. */
async function sameAsExplicit(build) {
  const a = await run(model(build(-1))), b = await run(model(build(null)));
  assert.deepEqual(Object.keys(a.signals).sort(), Object.keys(b.signals).sort());
  for (const n of Object.keys(b.signals)) {
    assert.deepEqual(a.rates[n], b.rates[n], `taxa de ${n}`);
    assert.deepEqual(Array.from(a.signals[n]), Array.from(b.signals[n]), n);
  }
  return a;
}

test('motor: zoh, delay, delayn, circbuf, dtf, dss, dintegrator, quantizador e script herdam do amostrador (com offset) como se o Ts fosse escrito', async () => {
  const Ts = 4e-5, off = 2e-5;
  const r = await sameAsExplicit((x) => {
    const t = x ?? Ts, o = x === null ? { offset: off } : {};
    return [
      C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 700 }),
      C('A', 'sampler', { u: 'u', y: 's' }, { Ts, offset: off }),
      C('G', 'gain', { u: 's', y: 'g' }, { K: 2 }),
      C('D', 'delay', { u: 'g', y: 'd' }, { Ts: t, ...o }),
      C('DN', 'delayn', { u: 'd', y: 'dn' }, { Ts: t, N: 3, ...o }),
      C('B', 'circbuf', { u: 's', y: 'buf' }, { Ts: t, size: 3, ...o }),
      C('F', 'dtf', { u: 'dn', y: 'f' }, { num: '[0.5]', den: '[1 -0.5]', Ts: t, ...o }),
      C('SS', 'dss', { u: 'f', y: 'x' }, { A: '[0.9]', B: '[1]', C: '[1]', D: '0', Ts: t, ...o }),
      C('I', 'dintegrator', { u: 'x', y: 'i' }, { Ts: t, imethod: 'forward', ...o }),
      C('Q', 'quantizer_s', { u: 'i', y: 'q' }, { Ts: t, bits: 4, levels: 16, inMin: -4, inMax: 4, outMin: -4, outMax: 4, ...o }),
      C('Z', 'zoh', { u: 'q', y: 'z' }, { Ts: t, ...o }),
      P('d'), P('dn'), P('buf'), P('f'), P('x'), P('i'), P('q'), P('z')];
  });
  assert.deepEqual(r.rates.f, { Ts, offset: off });
  assert.deepEqual(r.rates.q, { Ts, offset: off });
});

test('motor: com duas entradas de períodos diferentes herda o menor; atraso em laço herda a taxa da referência', async () => {
  const T1 = 2e-5, T2 = 6e-5;
  const r = await run(model([
    C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 500 }),
    C('A1', 'sampler', { u: 'u', y: 'a' }, { Ts: T1 }),
    C('A2', 'sampler', { u: 'u', y: 'b' }, { Ts: T2 }),
    C('S', 'sum', { u1: 'a', u2: 'b', y: 's' }, { signs: '++' }),
    C('D', 'delay', { u: 's', y: 'd' }, { Ts: -1 }),
    C('E', 'sum', { u1: 'b', u2: 'fb', y: 'e' }, { signs: '+-' }),
    C('L', 'delay', { u: 'e', y: 'fb' }, { Ts: '-1' }),
    P('d'), P('fb')]));
  assert.deepEqual(r.rates.d, { Ts: T1, offset: 0 });
  assert.deepEqual(r.rates.fb, { Ts: T2, offset: 0 });
});

test('motor: entrada contínua, só constante, laço sem Ts e amostrador com -1 dão erro claro', async () => {
  const sine = C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 500 });
  await assert.rejects(run(model([sine, C('D', 'delay', { u: 'u', y: 'd' }, { Ts: -1 }), P('d')])),
    /D: não foi possível herdar o período de amostragem: a entrada 1 vem de Sn, que é de tempo contínuo/);
  await assert.rejects(run(model([C('K', 'constant', { y: 'k' }, { value: 1 }), C('D', 'delay', { u: 'k', y: 'd' }, { Ts: -1 }), P('d')])), /D: .*só recebem constantes/);
  await assert.rejects(run(model([C('K', 'constant', { y: 'k' }, { value: 1 }), C('S', 'sum', { u1: 'k', u2: 'd', y: 's' }, { signs: '++' }), C('D', 'delay', { u: 's', y: 'd' }, { Ts: -1 }), P('d')])), /D: .*laço sem nenhum bloco com Ts definido/);
  await assert.rejects(run(model([sine, C('A', 'sampler', { u: 'u', y: 'a' }, { Ts: -1 }), P('a')])), /A: o amostrador define o período de amostragem e não herda/);
  // sensor da rede elétrica é contínuo
  await assert.rejects(run(model([C('V', 'vdc', { p: 'n1', n: '0' }, { V: 1 }), C('R', 'resistor', { p: 'n1', n: '0' }, { R: 1 }), C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'v' }, {}),
    C('D', 'delay', { u: 'v', y: 'd' }, { Ts: -1 }), P('d')])), /D: .*vem de VM.*tempo contínuo/);
});

test('editor: estimativa do Ts herdado antes de simular (constantes do modelo; Ts de script fica desconhecido; erros com a causa)', async () => {
  const { estimateInheritedTs } = await import('../assets/js/fastsim/inherit-ts-estimate.js');
  const m = {
    format: 'eevl-fastsim-model', version: 1, name: 't', constants: { fs: 20000 },
    netlist: { components: [
      C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 50 }),
      C('A', 'sampler', { u: 'u', y: 's' }, { Ts: '1/fs', offset: '0' }),
      C('D', 'delay', { u: 's', y: 'd' }, { Ts: '-1' }),
      C('T', 'tf', { u: 'd', y: 'tt' }, { domain: 'discrete', num: '[1]', den: '[1 -0.5]', Ts: '-1' }),
      C('I', 'integrator', { u: 'tt', y: 'ii' }, { domain: 'discretized', Ts: '-1' }),
      C('E', 'expression', { u1: 'ii', y1: 'ee' }, { nin: 1, nout: 1, expr: 'x1', Ts: '-1' }),
      C('R', 'rms_mean', { u: 'ee', rms: 'r', mean: 'mm' }, { domain: 'discrete', Ts: '-1' }),
      C('SC', 'script', { u1: 'u', y1: 'sc' }, { fn: 'f', Ts: 'Tc', nin: 1, nout: 1 }),
      C('D2', 'delay', { u: 'sc', y: 'd2' }, { Ts: '-1' }),
      C('D3', 'zoh', { u: 'u', y: 'd3' }, { Ts: '-1' }),
      C('K', 'constant', { y: 'k' }, { value: 1 }),
      C('D4', 'delay', { u: 'k', y: 'd4' }, { Ts: '-1' }),
      C('Q', 'quantizer', { u: 's', y: 'q' }, { Ts: '-1' }),
    ] },
    simulation: { tStop: 1e-3, dt: 1e-5 },
  };
  const r = estimateInheritedTs(m);
  for (const id of ['D', 'T', 'I', 'E', 'R', 'Q']) assert.deepEqual(r.get(id), { Ts: 1 / 20000, offset: 0, from: 'A' }, id);
  assert.equal(r.get('D2').unknown, true);
  assert.equal(r.get('D2').from, 'SC');
  assert.deepEqual(r.get('D3'), { error: 'continuous', input: 0, from: 'Sn' });
  assert.deepEqual(r.get('D4'), { error: 'const' });
  assert.equal(r.has('A'), false);
});

const meas = (comps, tStop, dt = 1e-5) => run(model(comps, { tStop, dt, decimation: 10 }));
const last = (r, n) => r.signals[n][r.signals[n].length - 1];

test('medidas com Ts: rms_mean, power_meter, power_split, harmonic_meter e pll leem só a cada Ts, a saída é discreta e o valor confere', async () => {
  const Ts = 1e-4, f = 60, A = 100;
  const src = [C('SV', 'sine', { y: 'v' }, { amp: A, f }), C('SI', 'sine', { y: 'i' }, { amp: 10, f, phase: -30 }),
    C('SA', 'sine', { y: 'a' }, { amp: A, f }), C('SB', 'sine', { y: 'b' }, { amp: A, f, phase: -120 }), C('SC', 'sine', { y: 'c' }, { amp: A, f, phase: 120 }),
    C('MX', 'mux', { u1: 'a', u2: 'b', u3: 'c', y: 'abc' }, { n: 3 })];
  const r = await meas([...src,
    C('RM', 'rms_mean', { u: 'v', rms: 'rms', mean: 'mean' }, { domain: 'discrete', method: 'fullcycle', f1: f, Ts }),
    C('WM', 'power_meter', { v: 'v', i: 'i' }, { domain: 'discrete', input: 'signals', f1: f, Ts, show_P: true }),
    C('PS', 'power_split', { v: 'v', i: 'i' }, { domain: 'discrete', input: 'signals', f1: f, Ts }),
    C('HM', 'harmonic_meter', { u: 'v' }, { domain: 'discrete', input: 'signal', f1: f, Ts, show_rms1: true }),
    C('PL', 'pll', { abc: 'abc', f: 'pf' }, { domain: 'discrete', fases: '3', f1: f, Ts, show_f: true }),
    P('rms'), P('pf')], 0.5);
  for (const n of ['rms', 'pf', 'WM_P', 'HM_rms1']) assert.deepEqual(r.rates[n], { Ts, offset: 0 }, `taxa de ${n}`);
  assert.equal(r.signals.rms.length, Math.round(0.5 / Ts) + 1);
  assert.ok(Math.abs(last(r, 'rms') - A / Math.SQRT2) < 1e-2 * A, `rms ${last(r, 'rms')}`);
  assert.ok(Math.abs(last(r, 'WM_P') - 0.5 * A * 10 * Math.cos(Math.PI / 6)) < 1e-2 * 500, `P ${last(r, 'WM_P')}`);
  assert.ok(Math.abs(last(r, 'HM_rms1') - A / Math.SQRT2) < 1e-2 * A, `rms1 ${last(r, 'HM_rms1')}`);
  assert.ok(Math.abs(last(r, 'pf') - f) < 0.05, `f da PLL ${last(r, 'pf')}`);
});

test('medidas com Ts = 0 (padrão) continuam contínuas; Ts = -1 herda do amostrador como se fosse escrito', async () => {
  const src = [C('SV', 'sine', { y: 'v' }, { amp: 1, f: 60 }), C('AM', 'sampler', { u: 'v', y: 'vs' }, { Ts: 2e-4 })];
  const c = await meas([...src, C('RM', 'rms_mean', { u: 'v', rms: 'rms' }, { method: 'fullcycle', f1: 60, outputs: 'rms' }), P('rms')], 0.05);
  assert.equal(c.rates.rms, undefined);
  const build = (Ts) => [...src, C('RM', 'rms_mean', { u: 'vs', rms: 'rms' }, { domain: 'discrete', method: 'fullcycle', f1: 60, outputs: 'rms', Ts }),
    C('PL', 'pll', { u: 'vs', f: 'pf' }, { domain: 'discrete', fases: '1', f1: 60, Ts, show_f: true }), P('rms'), P('pf')];
  const a = await meas(build(-1), 0.2), b = await meas(build(2e-4), 0.2);
  for (const n of ['rms', 'pf']) { assert.deepEqual(a.rates[n], { Ts: 2e-4, offset: 0 }); assert.deepEqual(Array.from(a.signals[n]), Array.from(b.signals[n]), n); }
});

test('medidor com pinos elétricos e Ts = -1: erro que fala dos pinos elétricos', async () => {
  await assert.rejects(meas([C('V', 'vsine', { p: 'n1', n: '0' }, { Vpk: 100, f: 60, phase: 0, offset: 0 }), C('R', 'resistor', { p: 'n1', n: '0' }, { R: 10 }),
    C('HM', 'harmonic_meter', { p: 'n1', n: '0' }, { domain: 'discrete', input: 'voltage', f1: 60, Ts: -1 })], 0.01), /HM: .*pinos elétricos do medidor/);
});

test('motor: tf, ss e integrador do editor (discreto e discretizado), zpk, script, expressão e nlss discreto herdam como se o Ts fosse escrito', async () => {
  const Ts = 5e-5;
  const fns = 'function y = dobra(u, t)\n  y = 2*u;\nend\nfunction xn = f(x, u, k)\n  xn = 0.5*x + u;\nend\nfunction y = g(x, u, k)\n  y = x;\nend\n';
  const build = (x) => {
    const t = x ?? Ts;
    return [
      C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 300 }),
      C('A', 'sampler', { u: 'u', y: 's' }, { Ts }),
      C('T', 'tf', { u: 's', y: 'tt' }, { domain: 'discrete', num: '[0.5]', den: '[1 -0.5]', Ts: t }),
      C('SS', 'ss', { u: 'tt', y: 'x' }, { domain: 'discretized', A: '[-100]', B: '[100]', C: '[1]', D: '0', x0: '0', dmethod: 'zoh', Ts: t }),
      C('I', 'integrator', { u: 'x', y: 'ii' }, { domain: 'discretized', dmethod: 'tustin', Ts: t }),
      C('Z', 'tf', { u: 's', y: 'zz' }, { domain: 'discretized', form: 'zpk', z: '[]', p: '[-1000]', k: '1000', Ts: t }),
      C('SC', 'script', { u1: 'ii', y1: 'sc' }, { fn: 'dobra', nin: 1, nout: 1, Ts: t }),
      C('E', 'expression', { u1: 'sc', y1: 'ee' }, { nin: 1, nout: 1, expr: 'x1 + 1', Ts: t }),
      C('N', 'nlss', { u1: 'ee', y1: 'nn' }, { domain: 'discrete', nin: 1, nout: 1, x0: '0', fn: 'f', gn: 'g', Ts: t }),
      P('tt'), P('x'), P('ii'), P('zz'), P('sc'), P('ee'), P('nn')];
  };
  const sim = { tStop: 2e-3, dt: 1e-5, decimation: 1 };
  const mk = (x) => ({ ...model(build(x), sim), scripts: { init: '', functions: fns, post: '' } });
  const a = await run(mk(-1)), b = await run(mk(null));
  for (const n of ['tt', 'x', 'ii', 'zz', 'sc', 'ee', 'nn']) {
    assert.deepEqual(a.rates[n], { Ts, offset: 0 }, `taxa de ${n}`);
    assert.deepEqual(Array.from(a.signals[n]), Array.from(b.signals[n]), n);
  }
});

// DOM mínimo para o painel do inspetor (sem navegador nos testes de Node): só o que inherit-ts-panel.js usa.
class El {
  constructor(tag, attrs = {}, kids = []) {
    this.tag = tag; this.attrs = { ...attrs }; this.children = []; this.parentElement = null; this.hidden = false; this.listeners = {};
    this.value = attrs.value ?? ''; this.checked = !!attrs.checked; this.textContent = attrs.text ?? ''; this.dataset = {};
    const cls = new Set(String(attrs.class ?? '').split(/\s+/).filter(Boolean));
    this.classList = { contains: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) };
    for (const k of kids) this.append(k);
  }
  append(...ks) { for (const k of ks) { k.parentElement = this; this.children.push(k); } }
  after(...ks) { const p = this.parentElement, i = p.children.indexOf(this); for (const k of ks) k.parentElement = p; p.children.splice(i + 1, 0, ...ks); }
  addEventListener(e, f) { (this.listeners[e] ??= []).push(f); }
  dispatch(e) { for (const f of this.listeners[e] ?? []) f(); }
  *all() { for (const c of this.children) { yield c; yield* c.all(); } }
  querySelector(sel) {
    const m = /^\[data-param="(.+)"\]$/.exec(sel), c = /^\.(.+)$/.exec(sel);
    for (const e of this.all()) if ((m && e.dataset.param === m[1]) || (c && e.classList.contains(c[1]))) return e;
    return null;
  }
}
const h = (tag, attrs, ...kids) => new El(tag, attrs, kids);
function inspectorRow(Ts) {
  const input = h('input', { type: 'text', value: Ts }); input.dataset.param = 'Ts';
  const line = h('div', { class: 'eev-input-line' }, input, h('input', { type: 'checkbox', class: 'eev-show-param' }));
  const row = h('div', { class: 'eev-field' }, h('label', { text: 'Ts' }), line, h('div', { class: 'eev-field-error' }), h('p', { class: 'eev-field-hint eev-field-computed' }));
  const calls = [];
  const api = { h, t: (k, p) => (p ? `${k}${JSON.stringify(p)}` : k), get: () => input.value, fieldLine: (n) => (n === 'Ts' ? line : null),
    set: (n, v) => { input.value = v; calls.push(['set', n, v]); }, apply: () => calls.push(['apply']) };
  return { input, line, row, api, calls };
}

test('painel Herdar: caixa à direita do Ts; marcada grava -1 na hora e mostra o Ts herdado e fₛ só para leitura; desmarcada volta ao Ts escrito', async () => {
  const { attachInheritTs, inheritedText } = await import('../experiments/fast-sim/inherit-ts-panel.js');
  const { input, line, row, api, calls } = inspectorRow('2e-4');
  const comp = { id: 'DLY1', type: 'delay', params: { Ts: '2e-4' } };
  const estimate = () => ({ Ts: 1e-4, offset: 0, from: 'A1' });
  assert.equal(attachInheritTs(comp, api, { estimate, defaultTs: () => '1e-4' }), null);
  const box = row.querySelector('.eev-inherit-box'), shown = row.querySelector('.eev-inherit-value'), hint = row.querySelector('.eev-inherit-hint');
  assert.ok(box && shown && hint);
  assert.deepEqual(line.children.map((c) => c.attrs.class ?? c.dataset.param), ['Ts', 'eev-inherit-value', 'eev-inherit', 'eev-show-param'], 'ordem: campo, valor herdado, Herdar, mostrar');
  assert.equal(box.checked, false); assert.equal(input.hidden, false); assert.equal(shown.hidden, true); assert.equal(hint.hidden, true);
  box.checked = true; box.dispatch('change');
  assert.deepEqual(calls, [['set', 'Ts', '-1'], ['apply']]);
  assert.equal(input.hidden, true); assert.equal(shown.hidden, false); assert.equal(shown.attrs.readonly, true);
  assert.equal(shown.value, '0.0001 s');
  assert.match(hint.textContent, /fₛ = 10000 Hz {3}· {3}ωₛ = 62832 rad\/s {3}· {3}inherit\.from\{"id":"A1"\}/);
  box.checked = false; box.dispatch('change');
  assert.deepEqual(calls.slice(2), [['set', 'Ts', '2e-4'], ['apply']]);
  assert.equal(input.hidden, false); assert.equal(shown.hidden, true);
  // amostrador e arquivo de sinais não têm a caixa; textos de erro e de "ao simular"
  for (const type of ['sampler', 'from_file']) { const r = inspectorRow('1e-4'); attachInheritTs({ id: 'X', type, params: {} }, r.api, { estimate, defaultTs: () => '1e-4' }); assert.equal(r.row.querySelector('.eev-inherit-box'), null, type); }
  const t = (k, p) => (p ? `${k}${JSON.stringify(p)}` : k);
  assert.deepEqual(inheritedText({ error: 'continuous', input: 0, from: 'Sn1' }, t), { value: '—', hint: 'inherit.errContinuous{"n":1,"id":"Sn1"}', error: true });
  assert.equal(inheritedText({ error: 'continuous', input: 0, from: '__wmvm_HM1' }, t).hint, 'inherit.errElectrical{"n":1,"id":"__wmvm_HM1"}');
  assert.equal(inheritedText({ Ts: NaN, offset: NaN, from: 'SC1', unknown: true }, t).value, 'inherit.atRun');
  assert.equal(inheritedText(undefined, t).value, 'inherit.atRun');
  // aberto com -1 salvo: já marcado; desmarcar sem Ts escrito antes volta ao padrão do bloco
  const r2 = inspectorRow('-1');
  attachInheritTs({ id: 'RMS1', type: 'rms_mean', params: { Ts: '-1' } }, r2.api, { estimate, defaultTs: () => '0' });
  const b2 = r2.row.querySelector('.eev-inherit-box');
  assert.equal(b2.checked, true); assert.equal(r2.input.hidden, true);
  b2.checked = false; b2.dispatch('change');
  assert.deepEqual(r2.calls, [['set', 'Ts', '0'], ['apply']]);
});

test('medidas no editor: seletor de domínio (contínuo padrão) como no tf; Ts só no discreto; o motor não recebe `domain`', async () => {
  const { getSpec, normalizeComponent, hasPeriod, MEASURE_TYPES } = await import('../assets/js/editor/domains/fastsim.js');
  const { inspectorParamOrder } = await import('../assets/js/editor/view/inspector.js');
  const { diagramFromNetlist } = await import('../assets/js/fastsim/netlist-diagram.js').then((m) => ({ diagramFromNetlist: m.netlistToDiagram ?? m.diagramFromNetlist ?? null, m }));
  for (const type of MEASURE_TYPES) {
    const p = getSpec(type).params;
    assert.deepEqual(p.domain.options, ['continuous', 'discrete'], type);
    assert.equal(p.domain.default, 'continuous', type);
    assert.deepEqual(p.Ts.when, { domain: ['discrete'] }, type);
    const names = Object.keys(p);
    assert.equal(inspectorParamOrder(type, names)[0], 'domain', `${type}: o domínio vem primeiro no inspetor`);
    assert.deepEqual(normalizeComponent({ id: 'M', type, params: { domain: 'continuous', Ts: '1e-4', offset: '0' } }).params, {}, type);
    assert.deepEqual(normalizeComponent({ id: 'M', type, params: { domain: 'discrete', Ts: '-1', offset: '0' } }).params, { Ts: '-1', offset: '0' }, type);
    assert.deepEqual(normalizeComponent({ id: 'M', type, params: { Ts: '2e-4' } }).params, {}, `${type}: sem domain é contínuo`);
    assert.equal(hasPeriod({ type, params: { domain: 'continuous', Ts: '1e-4' } }), false);
    assert.equal(hasPeriod({ type, params: { domain: 'discrete', Ts: '1e-4' } }), true);
  }
  // o tf não muda de ordem (o domínio já vinha primeiro)
  const tfNames = Object.keys(getSpec('tf').params);
  assert.deepEqual(inspectorParamOrder('tf', tfNames), tfNames);
});

test('medidas: domínio contínuo ignora o Ts; discreto amostra; o texto guarda o domínio', async () => {
  const { mergeTextIntoModel, parseModelText } = await import('../assets/js/fastsim/text-model.js');
  const sim = { tStop: 0.05, dt: 1e-5, decimation: 10 };
  const comps = (domain) => [C('S', 'sine', { y: 'u' }, { amp: 1, f: 60 }), C('R', 'rms_mean', { u: 'u', rms: 'r' }, { outputs: 'rms', method: 'fullcycle', f1: 60, domain, Ts: '2e-4' }), P('r')];
  const cont = await run(model(comps('continuous'), sim)), disc = await run(model(comps('discrete'), sim));
  assert.equal(cont.rates.r, undefined);
  assert.deepEqual(disc.rates.r, { Ts: 2e-4, offset: 0 });
  const parsed = parseModelText("model t\nnetlist\n  S = sine(y=u, amp=1, f=60)\n  R = rms_mean(u=u, rms=r, outputs='rms', domain='discrete', Ts=2e-4)\n  K = rms_mean(u=u, rms=k, outputs='rms')\nend\nend\n", { lang: 'en' });
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  const merged = mergeTextIntoModel(null, parsed);
  const byId = Object.fromEntries((merged.model ?? merged).diagram.components.map((c) => [c.id, c]));
  assert.equal(byId.R.params.domain, 'discrete');
  assert.equal(byId.R.params.Ts, '2e-4');
  assert.equal(byId.K.params.domain, 'continuous');
});

test('seletor de domínio em barra de botões (Contínuo | Discreto) no tf, ss, integrador, nlss e nas medidas; os valores salvos não mudam', async () => {
  const { createRegistry } = await import('../assets/js/editor/document.js');
  const { fastsimDomain, MEASURE_TYPES } = await import('../assets/js/editor/domains/fastsim.js');
  const reg = createRegistry([fastsimDomain]);
  for (const type of ['tf', 'ss', 'integrator', 'nlss', ...MEASURE_TYPES]) {
    const d = reg.getType(type).params.domain;
    assert.equal(d.type, 'enum', type);
    assert.equal(d.segmented, true, type);
    assert.equal(d.default, 'continuous', type);
  }
  assert.deepEqual(reg.getType('tf').params.domain.options, ['continuous', 'discretized', 'discrete']);
  assert.deepEqual(reg.getType('nlss').params.domain.options, ['continuous', 'discrete']);
  assert.equal(reg.getType('pwm').params.carrier?.segmented, undefined);   // só os seletores de domínio
  const loc = JSON.parse((await import('node:fs')).readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of ['opt.continuous', 'opt.discrete', 'opt.domain.discretized', 'inherit.box']) assert.ok(loc[lang][k], `${lang} ${k}`);
});

test('Discretizado (parâmetros contínuos, bloco em tempo discreto): mostra Ts e Herdar como o Discreto, e quem vem depois herda o Ts dele', async () => {
  const { getSpec } = await import('../assets/js/editor/domains/fastsim.js');
  for (const type of ['tf', 'ss', 'integrator']) assert.deepEqual(getSpec(type).params.Ts.when, { domain: ['discretized', 'discrete'] }, type);
  const Ts = 1e-4;
  const r = await run(model([
    C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 100 }),
    C('A', 'sampler', { u: 'u', y: 's' }, { Ts }),
    C('T', 'tf', { u: 's', y: 'tt' }, { domain: 'discretized', num: '[1]', den: '[1e-3 1]', dmethod: 'tustin', Ts }),
    C('D', 'delay', { u: 'tt', y: 'd' }, { Ts: -1 }),
    C('T2', 'tf', { u: 'd', y: 't2' }, { domain: 'discretized', num: '[1]', den: '[1e-3 1]', Ts: -1 }),
    P('d'), P('t2')], { tStop: 2e-3, dt: 1e-5 }));
  assert.deepEqual(r.rates.d, { Ts, offset: 0 });
  assert.deepEqual(r.rates.t2, { Ts, offset: 0 });
});

test('o -1 gravado nunca aparece na tela: canvas sem "Ts", caixa "mostrar" escondida, dica e mensagens sem -1', async () => {
  const { valueText } = await import('../assets/js/editor/domains/fastsim-view.js');
  assert.equal(valueText({ type: 'zoh', params: { Ts: '-1' } }), '');
  assert.equal(valueText({ type: 'delay', params: { Ts: '-1' } }), '');
  assert.equal(valueText({ type: 'delayn', params: { N: '3', Ts: '-1' } }), 'N = 3');
  assert.equal(valueText({ type: 'delay', params: { Ts: '1e-4' } }), '1e-4s');
  const src = (await import('node:fs')).readFileSync(new URL('../assets/js/editor/domains/fastsim-view.js', import.meta.url), 'utf8');
  assert.match(src, /isInheritTs\(component\.params\?\.Ts\) \? \{hideParams: \['Ts'\]\}/, 'o desenho não escreve o parâmetro Ts herdado');
  const { attachInheritTs } = await import('../experiments/fast-sim/inherit-ts-panel.js');
  const r = inspectorRow('-1');
  attachInheritTs({ id: 'D1', type: 'delay', params: { Ts: '-1' } }, r.api, { estimate: () => ({ Ts: 2e-4, offset: 0, from: 'A1' }), defaultTs: () => '1e-4' });
  const visible = r.row.children.flatMap(function walk(e) { return e.hidden ? [] : [e, ...e.children.flatMap(walk)]; });
  assert.ok(!visible.some((e) => /-1/.test(String(e.value ?? '')) || /-1/.test(String(e.textContent ?? ''))), 'nada visível com -1');
  assert.equal(r.line.querySelector('.eev-show-param').hidden, true);
  assert.equal(r.row.querySelector('.eev-inherit-value').value, '0.0002 s');
  const loc = JSON.parse((await import('node:fs')).readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const [k, v] of Object.entries(loc[lang])) if (k.startsWith('inherit.')) assert.ok(!/-1/.test(v), `${lang} ${k}`);
  await assert.rejects(run(model([C('Sn', 'sine', { y: 'u' }, { amp: 1, f: 50 }), C('D', 'delay', { u: 'u', y: 'd' }, { Ts: -1 }), P('d')])), (e) => !/-1/.test(e.message));
});
