// Elementos não lineares por tabela PWL (NR, NL, NC; docs/FAST-SIM.md seção 8): divisor, diodo de Shockley amostrado, indutor saturável,
// capacitor não linear, função amostrada (mode 'fn'), expressão de tabela (linspace), submodelo e chave de topologia com segmentos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createNetwork, makeTable, locateSegment } from '../assets/js/fastsim/network.js';
import { fzero } from '../assets/js/core/solvers.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsnl-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const last = (a) => a[a.length - 1];

test('tabela PWL: segmentos, extrapolação linear e histerese de fronteira', () => {
  const tb = makeTable([0, 1, 3], [0, 2, 3], 'T');
  assert.deepEqual(Array.from(tb.slope), [2, 0.5]); assert.deepEqual(Array.from(tb.off), [0, 1.5]);
  assert.equal(locateSegment(tb, -5), 0); assert.equal(locateSegment(tb, 0.5), 0); assert.equal(locateSegment(tb, 2), 1); assert.equal(locateSegment(tb, 99), 1);
  assert.equal(locateSegment(tb, 1 + 1e-12, 0), 0, 'dentro da banda de histerese mantém o segmento corrente');
  assert.equal(locateSegment(tb, 1 + 1e-3, 0), 1);
  assert.throws(() => makeTable([0, 0, 1], [0, 1, 2], 'T'), /crescente/);
});

test('NR em divisor: ponto de operação resolvido à mão (2 segmentos)', async () => {
  // V = 10 V, R = 1 kΩ, NR: i = 1 mS·v em [0,2] V, depois 5 mS (v = 2 → 2 mA; v = 5 → 17 mA). (10 − v)/1000 = 2e-3 + 5e-3 (v − 2) → v = 3 V, i = 7 mA
  const r = await run(model([C('V', 'vdc', { p: 'n1', n: '0' }, { V: 10 }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 1000 }),
    C('N1', 'nl_resistor', { p: 'n2', n: '0' }, { v: '[0 2 5]', i: '[0 2e-3 17e-3]' }), C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })]));
  assert.ok(Math.abs(last(r.signals.vo) - 3) < 1e-9, `v = ${last(r.signals.vo)}`);
  // outro ponto de operação, no 1º segmento: V = 1 V → v = 0,5 V (i = 0,5 mA)
  const r2 = await run(model([C('V', 'vdc', { p: 'n1', n: '0' }, { V: 1 }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 1000 }),
    C('N1', 'nl_resistor', { p: 'n2', n: '0' }, { v: '[0 2 5]', i: '[0 2e-3 17e-3]' }), C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })]));
  assert.ok(Math.abs(last(r2.signals.vo) - 0.5) < 1e-9);
});

test('tabela como expressão do init (linspace) e como função amostrada (fn): curva i = v³ em PWL', async () => {
  const mk = (extra, scripts) => model([C('V', 'vdc', { p: 'n1', n: '0' }, { V: 2 }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 1 }),
    C('N1', 'nl_resistor', { p: 'n2', n: '0' }, extra), C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })], { maxSwitchIter: 32 }, { scripts });
  // 2 − v = v³ → v ≈ 0,6823 (raiz real de v³ + v − 2 = 0 em v = 1? v=1 → 1+1−2 = 0, logo v = 1 exatamente)
  const ra = await run(mk({ v: 'linspace(-2, 3, 501)', i: '(linspace(-2, 3, 501)).^3' }, { init: '', functions: '', post: '' }));
  assert.ok(Math.abs(last(ra.signals.vo) - 1) < 1e-3, `expr: ${last(ra.signals.vo)}`);
  const rb = await run(mk({ mode: 'fn', fn: 'cubo', range: '[-2 3]', n: 500 }, { init: '', functions: 'function y = cubo(x)\n y = x^3;\nend', post: '' }));
  assert.ok(Math.abs(last(rb.signals.vo) - 1) < 1e-3, `fn: ${last(rb.signals.vo)}`);
  assert.equal(last(ra.signals.vo), last(rb.signals.vo), 'mesma tabela por expressão e por função amostrada');
});

/** Ponto de operação de Shockley (com gmin) de Vs → R → diodo, resolvido por fzero (referência independente do motor). */
const shockley = (Vs, R, Is, nn, Vt, gmin) => fzero((v) => (Vs - v) / R - Is * Math.expm1(v / (nn * Vt)) - gmin * v, [-1, Math.max(Vs, 1)]).x;
test('diode_curve: ponto de operação vs Shockley (fzero); erro cai com o número de segmentos', async () => {
  const Is = 1e-12, nn = 1, Vt = 25.85e-3, R = 1000, Vs = 5, gmin = 1e-12, ref = shockley(Vs, R, Is, nn, Vt, gmin);
  const errs = [];
  for (const N of [8, 32, 128]) {
    const r = await run(model([C('V', 'vdc', { p: 'n1', n: '0' }, { V: Vs }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R }),
      C('D1', 'diode_curve', { a: 'n2', k: '0' }, { Is, n: nn, Vt, range: '[-1 0.9]', segments: N, gmin }), C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })], { maxSwitchIter: 64 }));
    errs.push(Math.abs(last(r.signals.vo) - ref) / ref);
  }
  console.log(`diode_curve: v_ref = ${ref.toFixed(6)} V; erro relativo n=8: ${errs[0].toExponential(2)}, n=32: ${errs[1].toExponential(2)}, n=128: ${errs[2].toExponential(2)}`);
  assert.ok(errs[0] > errs[1] && errs[1] > errs[2], `erros devem decrescer: ${errs}`);
  assert.ok(errs[2] < 1e-3, `n=128: ${errs[2]}`);
  assert.ok(errs[1] / errs[2] > 4, 'convergência ~ O(h²): n×4 reduz o erro bem mais que 4×');
});

test('retificador de meia onda com diode_curve vs Shockley instantâneo (fzero)', async () => {
  const Is = 1e-12, nn = 1, Vt = 25.85e-3, R = 100, Vpk = 5, f = 50, dt = 1e-5, gmin = 1e-12, worst = {};
  for (const N of [8, 32, 128]) {
    const r = await run(model([C('V', 'vsine', { p: 'n1', n: '0' }, { Vpk, f, phase: 0, offset: 0 }), C('D1', 'diode_curve', { a: 'n1', k: 'n2' }, { Is, n: nn, Vt, range: '[-6 0.9]', segments: N * 2, gmin }),
      C('R1', 'resistor', { p: 'n2', n: '0' }, { R }), C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })], { tStop: 0.02, dt, maxSwitchIter: 64 }));
    let e = 0;
    for (let k = 100; k < r.t.length; k += 97) {
      const vs = Vpk * Math.sin(2 * Math.PI * f * ((k - 1) * dt + dt / 2));   // o sensor devolve o fim do passo anterior (fonte avaliada em t + dt/2)
      const vd = fzero((v) => (vs - v) / R * 1 - Is * Math.expm1(v / (nn * Vt)) - gmin * v, [-7, Math.max(vs, 1)]).x;   // corrente do ramo série: (Vs − v_d)/R com v_o = Vs − v_d
      const vo = vs - vd;
      e = Math.max(e, Math.abs(r.signals.vo[k] - vo) / Vpk);
    }
    worst[N] = e;
  }
  console.log(`retificador: erro máx / Vpk  n=16: ${worst[8].toExponential(2)}, n=64: ${worst[32].toExponential(2)}, n=256: ${worst[128].toExponential(2)}`);
  assert.ok(worst[128] < worst[8] && worst[128] < 2e-3);
});

test('indutor saturável: pico de corrente sob tensão senoidal = tabela invertida em λ = ∫v dt', async () => {
  const Lu = 0.1, Ls = 0.01, Isat = 1, Vpk = 40, f = 50, w = 2 * Math.PI * f, dt = 1e-5;
  const r = await run(model([C('V', 'vsine', { p: 'n1', n: '0' }, { Vpk, f, phase: 0, offset: 0 }), C('AM', 'ammeter', { p: 'n1', n: 'n2', i: 'ia' }),
    C('L1', 'sat_inductor', { p: 'n2', n: '0' }, { mode: 'simple', Lunsat: Lu, Lsat: Ls, Isat }), C('P', 'probe', { u: 'ia' }, { name: 'i' })], { tStop: 0.02, dt }));
  const lamSat = Lu * Isat, inv = (lam) => (Math.abs(lam) <= lamSat ? lam / Lu : Math.sign(lam) * (Isat + (Math.abs(lam) - lamSat) / Ls));
  const lamPk = 2 * Vpk / w, iPk = inv(lamPk);   // v = Vpk sen ωt, λ(0) = 0 → λ = (Vpk/ω)(1 − cos ωt), máx em ωt = π
  const peak = Math.max(...r.signals.i);
  console.log(`indutor saturável: λ_pico = ${lamPk.toFixed(4)} Wb (λ_sat ${lamSat}), i_pico analítico ${iPk.toFixed(3)} A, simulado ${peak.toFixed(3)} A, topologias ${r.stats.topologies}`);
  assert.ok(Math.abs(peak - iPk) / iPk < 5e-3, `${peak} vs ${iPk}`);
  let e = 0;
  for (let k = 2; k < r.t.length; k += 53) e = Math.max(e, Math.abs(r.signals.i[k] - inv(Vpk / w * (1 - Math.cos(w * r.t[k])))));   // sensor = fim do passo anterior = t_k
  assert.ok(r.stats.topologies >= 2, 'segmentos saturado/linear são topologias distintas');
  assert.ok(e < 0.05, `erro de forma de onda ${e}`);
});

test('chave de topologia inclui segmentos; cache conta acertos e perdas; passo dividido no cruzamento (NL)', () => {
  const net = createNetwork({ elements: [{ id: 'V1', kind: 'V', a: '1', b: '0', input: 0 }, { id: 'L1', kind: 'NL', a: '1', b: '0', x: [-10, -1, 1, 10], y: [-1.9, -0.1, 0.1, 1.9] }] });
  const dt = 1.3e-3, st = net.stepper(dt, { tauQuant: 1 / 64 }), x = net.x0(), keys = new Set();
  for (let k = 0; k < 231; k++) keys.add(st.step(x, [1], []).topologyKey);
  // λ = t: i(t) = t/0,1 até i = 1 (t = 0,1 s), depois 1 + (t − 0,1)/0,2
  const t = 231 * dt, iRef = 1 + (t - 0.1) / 0.2;
  assert.ok(Math.abs(x[0] - iRef) < 2e-5, `${x[0]} vs ${iRef}`);
  assert.deepEqual([...keys].map((k) => k.split('|').pop()), ['1', '2']);
  const s = st.stats();
  assert.equal(s.topologies, 2); assert.equal(s.cacheMisses, 2); assert.ok(s.segmentSplits >= 1);
  assert.deepEqual(s.segments, [2]);
  // sem elementos não lineares, a chave não ganha o sufixo de segmentos
  const lin = createNetwork({ elements: [{ id: 'V1', kind: 'V', a: '1', b: '0', input: 0 }, { id: 'R1', kind: 'R', a: '1', b: '0', value: 1 }] });
  assert.equal(lin.stepper(1e-3).step(lin.x0(), [1], []).topologyKey, '|');
});

test('capacitor não linear: q(v) por tabela, corrente constante → v por inversão de q = I·t', async () => {
  // q(v): C = 1 µF até ±5 V, 0,5 µF além; I = 1 mA constante → q = I t. Em t = 10 ms, q = 10 µC = 5 µC + 0,5 µF (v − 5) → v = 15 V
  const I = 1e-3, dt = 1e-5;
  const r = await run(model([C('I1', 'idc', { p: '0', n: 'n1' }, { I }), C('C1', 'nl_capacitor', { p: 'n1', n: '0' }, { v: '[-10 -5 5 10]', q: '[-7.5e-6 -5e-6 5e-6 7.5e-6]', rser: 0 }),
    C('R1', 'resistor', { p: 'n1', n: '0' }, { R: 1e9 }), C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })], { tStop: 0.01, dt }));
  const q = (t) => I * t, inv = (qq) => (qq <= 5e-6 ? qq / 1e-6 : 5 + (qq - 5e-6) / 0.5e-6);
  for (const k of [200, 500, 1000]) assert.ok(Math.abs(r.signals.vo[k] - inv(q(r.t[k]))) < 0.02 * inv(q(r.t[k])) + 0.05, `k=${k}: ${r.signals.vo[k]} vs ${inv(q(r.t[k]))}`);
  assert.ok(Math.abs(last(r.signals.vo) - 15) < 0.3, `${last(r.signals.vo)}`);
});

test('elemento não linear dentro de submodelo (achatamento) e em duas instâncias', async () => {
  const SUB = { format: 'eevl-fastsim-model', version: 1, name: 'nlsub', parameters: { Isat: { value: 1 } },
    netlist: { components: [C('L1', 'sat_inductor', { p: 'a', n: 'b' }, { mode: 'simple', Lunsat: 0.1, Lsat: 0.01, Isat: 'Isat' }),
      C('P1', 'port', { p: 'a' }, { name: 'in', portKind: 'e' }), C('P2', 'port', { p: 'b' }, { name: 'out', portKind: 'e' })] } };
  const m = model([C('V', 'vsine', { p: 'n1', n: '0' }, { Vpk: 40, f: 50, phase: 0, offset: 0 }), C('X1', 'nlsub', { in: 'n1', out: 'n2' }, { Isat: '1' }), C('X2', 'nlsub', { in: 'n1', out: 'n3' }, { Isat: '2' }),
    C('A1', 'ammeter', { p: 'n2', n: '0', i: 'i1' }), C('A2', 'ammeter', { p: 'n3', n: '0', i: 'i2' }), C('P1', 'probe', { u: 'i1' }, { name: 'i1' }), C('P2', 'probe', { u: 'i2' }, { name: 'i2' })],
  { tStop: 0.02, dt: 1e-5 }, { submodels: { nlsub: SUB } });
  const r = await run(m), w = 2 * Math.PI * 50, lamPk = 2 * 40 / w;
  const inv = (Isat) => { const ls = 0.1 * Isat; return lamPk <= ls ? lamPk / 0.1 : Isat + (lamPk - ls) / 0.01; };
  assert.ok(Math.abs(Math.max(...r.signals.i1) - inv(1)) / inv(1) < 5e-3);
  assert.ok(Math.abs(Math.max(...r.signals.i2) - inv(2)) / inv(2) < 5e-3, `${Math.max(...r.signals.i2)} vs ${inv(2)}`);
});
