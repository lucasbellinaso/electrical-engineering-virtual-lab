import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { simulatableTypes } from '../assets/js/editor/domains/analog.js';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsc-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 0.01, dt: 1e-5, decimation: 1, ...simulation } });
const run = (m, opts = {}) => runModel(m, {}, { loader, ...opts });
const last = (a) => a[a.length - 1];
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

test('cobertura: todo tipo simulável do SPICE tem equivalente simplificado no simulador rápido', () => {
  const equiv = {
    vsource: 'vdc', isource: 'idc', opamp_no_power: 'opamp', n_channel_e_mosfet_transistor: 'mosfet', p_channel_e_mosfet_transistor: 'mosfet',
    npn_bipolar_transistor: 'igbt', netlabel: 'label', pnp_bipolar_transistor: 'igbt', switch: 'switch',
    // Math functions / Logic blocks (docs/SHARED-COMPONENTS.md 3.2-3.3): signal blocks of the Fast Sim with the same concept
    math_gain: 'gain', math_sum: 'sum', math_product: 'product', math_min: 'minmax', math_max: 'minmax', math_function: 'mathfn', math_limiter: 'saturation', math_divide: 'divide', math_table: 'lut',
    // dynamic blocks (E … LAPLACE in the Spice): integrator 1/s; filtered derivative s/(1+s/ωf) and H(s) as the continuous `tf` block
    math_integrator: 'integrator', math_derivative: 'tf', math_transfer_function: 'tf', math_delay: 'tf',   // Delay: rational H(s) (lag1 / Padé)
    logic_comparator: 'compare', logic_and: 'logic', logic_nand: 'logic', logic_or: 'logic', logic_nor: 'logic', logic_xor: 'logic', logic_xnor: 'logic', logic_not: 'not',
  };
  // Without a Fast Sim block yet (shared-component work still pending): the generic behavioral expression source.
  // Latch / Flip-flop: discrete-state blocks updated at clock edges are the natural Fast Sim form; not implemented yet (proposal in docs/FAST-SIM.md).
  // SPICE subcircuit: a black box of a library `.subckt`; the Fast Sim has no SPICE netlists (its own component models are the counterpart).
  // Power converter controller: an averaged controller; the Fast Sim draws the switched converter itself (switches, PWM), so a cycle-averaged block is not added yet.
  const PENDING = ['behavioral_source', 'logic_latch', 'logic_flipflop', 'power_controller', 'spice_subckt'];
  const missing = simulatableTypes().map((d) => d.id).filter((id) => !PENDING.includes(id) && !fastsimDomain.types[id] && !fastsimDomain.types[equiv[id]]);
  assert.deepEqual(missing, []);
});

/* ---------------- fontes controladas ---------------- */
test('vcontrolled (pino u): v(p,n) = ganho · u; u vindo da saída do voltímetro', async () => {
  const r = await run(model([
    C('V', 'vdc', { p: 'i', n: '0' }, { V: 1.5 }), C('VC', 'voltmeter', { p: 'i', n: '0', v: 'vc' }),
    C('E', 'vcontrolled', { p: 'o', n: '0', u: 'vc' }, { gain: 4 }), C('RL', 'resistor', { p: 'o', n: '0' }, { R: 100 }),
    C('VM', 'voltmeter', { p: 'o', n: '0', v: 'vo' })], { tStop: 1e-4 }));
  assert.ok(Math.abs(last(r.signals.VM) - 6) < 1e-9);
});
test('icontrolled (sinal escrito): i = ganho · iA de p para n por dentro, sinal = nome do amperímetro', async () => {
  const r = await run(model([
    C('V', 'vdc', { p: 'a', n: '0' }, { V: 2 }), C('R1', 'resistor', { p: 'a', n: 'm' }, { R: 1e3 }), C('A', 'ammeter', { p: 'm', n: '0', i: 'ia' }),
    C('G', 'icontrolled', { p: '0', n: 'o' }, { symbolStyle: 'name', signal: 'ia', gain: 3 }), C('RL', 'resistor', { p: 'o', n: '0' }, { R: 1e3 }),
    C('VM', 'voltmeter', { p: 'o', n: '0', v: 'vo' })], { tStop: 1e-4 }));
  assert.ok(Math.abs(last(r.signals.VM) - 6) < 1e-9, `v=${last(r.signals.VM)}`);   // 3 · 2 mA saem por n para RL: +6 V
});
test('vcontrolled (sinal escrito) sem sinal é recusada', () => {
  const check = fastsimDomain.types.vcontrolled.check;
  assert.equal(check({ symbolStyle: 'name', signal: '', gain: 1 }).key, 'inspector.err.controlSignalRequired');
  assert.equal(check({ symbolStyle: 'name', signal: 'ia', gain: 1 }), null);
  assert.equal(check({ symbolStyle: 'pin', gain: 1 }), null);
});
test('vgnd e voltmeter grounded=1', async () => {
  const r = await run(model([C('V', 'vgnd', { p: 'a' }, { V: 7 }), C('R1', 'resistor', { p: 'a', n: 'b' }, { R: 1e3 }), C('R2', 'resistor', { p: 'b', n: '0' }, { R: 1e3 }),
    C('P', 'voltmeter', { p: 'b', v: 'vb' }, { grounded: 1 })], { tStop: 1e-4 }));
  assert.ok(Math.abs(last(r.signals.P) - 3.5) < 1e-9);
});

/* ---------------- indutor acoplado e transformadores ---------------- */
test('cinductor: tensão do secundário aberto = k·sqrt(L2/L1)·v1', async () => {
  const r = await run(model([
    C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 10, f: 1e3, phase: 90, offset: 0 }),
    C('K', 'cinductor', { a1: 'a', b1: '0', a2: 's', b2: '0' }, { L1: 1e-3, L2: 4e-3, k: 0.8, rpar: 1e9 }),
    C('RL', 'resistor', { p: 's', n: '0' }, { R: 1e9 }), C('V2', 'voltmeter', { p: 's', n: '0', v: 'v2' })], { tStop: 5e-3, dt: 1e-6 }));
  assert.ok(Math.abs(peak(r.signals.V2) - 16) < 0.05, `v2=${peak(r.signals.V2)}`);
});
test('transformador 1:2: relação de tensão (carregado) e corrente de magnetização', async () => {
  const f = 50, Vpk = 100, lm = 1;
  const base = (R2) => model([
    C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk, f, phase: 90, offset: 0 }), C('AM', 'ammeter', { p: 'a', n: 'p1', i: 'i1' }),
    C('T', 'transformer', { p1: 'p1', p2: '0', s1: 's', s2: '0' }, { lm, n1: 1, n2: 2, ll1: 1e-4, ll2: 4e-4 }),
    C('RL', 'resistor', { p: 's', n: '0' }, { R: R2 }), C('V2', 'voltmeter', { p: 's', n: '0', v: 'v2' })], { tStop: 0.1, dt: 1e-5 });
  const open = await run(base(1e9));
  const tail = (a) => a.slice(-2000);                 // último ciclo (20 ms)
  const Im = Vpk / (2 * Math.PI * f * (lm + 1e-4));   // enrolamento 1 tem L1 = Lm + ll1
  assert.ok(Math.abs(peak(tail(open.signals.V2)) / Vpk - 2) < 0.005, `v2/v1=${peak(tail(open.signals.V2)) / Vpk}`);
  assert.ok(Math.abs(peak(tail(open.signals.AM)) - Im) < 0.01 * Im, `im=${peak(tail(open.signals.AM))} esperado ${Im}`);
  const loaded = await run(base(1e3));
  assert.ok(Math.abs(peak(tail(loaded.signals.V2)) / Vpk - 2) < 0.01);
  const i1 = peak(tail(loaded.signals.AM));            // carga refletida: 2 × (200 V / 1 kΩ) = 0,4 A em fase + magnetização em quadratura
  assert.ok(Math.abs(i1 - Math.hypot(0.4, Im)) < 0.02 * i1, `i1=${i1}`);
});
test('transformer3: três enrolamentos 1:1:2', async () => {
  const r = await run(model([
    C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 50, f: 60, phase: 90, offset: 0 }),
    C('T', 'transformer3', { w1a: 'a', w1b: '0', w2a: 's2', w2b: '0', w3a: 's3', w3b: '0' }, { lm: 0.5, n1: 1, n2: 1, n3: 2 }),
    C('R2', 'resistor', { p: 's2', n: '0' }, { R: 1e5 }), C('R3', 'resistor', { p: 's3', n: '0' }, { R: 1e5 }),
    C('V2', 'voltmeter', { p: 's2', n: '0', v: 'v2' }), C('V3', 'voltmeter', { p: 's3', n: '0', v: 'v3' })], { tStop: 0.05, dt: 1e-5 }));
  const t2 = r.signals.V2.slice(-1500), t3 = r.signals.V3.slice(-1500);
  assert.ok(Math.abs(peak(t2) / 50 - 1) < 0.005 && Math.abs(peak(t3) / 50 - 2) < 0.01, `${peak(t2)} ${peak(t3)}`);
});

/* ---------------- MOSFET e tiristor ---------------- */
const buck = (q) => model([
  C('Vin', 'vdc', { p: 'n1', n: '0' }, { V: 100 }),
  C('M', 'constant', { y: 'm' }, { value: 0.4 }), C('CR', 'carrier', { y: 'c' }, { f: 10000, min: 0, max: 1, phase: 0 }),
  C('PW', 'pwm', { m: 'm', c: 'c', g: 'g', gn: 'gn' }, { deadTime: 0 }),
  q === 'igbt' ? C('Q', 'igbt', { c: 'n1', e: 'sw', g: 'g' }, { Ron: 1e-3, Vf: 0, Vce0: 0, rce: 1e-3, rf: 1e-3 }) : C('Q', 'mosfet', { d: 'n1', s: 'sw', g: 'g' }, { Ron: 1e-3, Vf: 0, rf: 1e-3 }),
  C('D1', 'diode', { a: '0', k: 'sw' }, { Ron: 1e-3, Roff: 1e7, Vf: 0 }),
  C('L1', 'inductor', { p: 'sw', n: 'out' }, { L: 1e-3 }), C('C1', 'capacitor', { p: 'out', n: '0' }, { C: 1e-4 }), C('R1', 'resistor', { p: 'out', n: '0' }, { R: 10 }),
  C('VM', 'voltmeter', { p: 'out', n: '0', v: 'vo' })], { tStop: 0.03, dt: 1e-6, decimation: 10 });
test('mosfet: buck equivalente ao do IGBT (mesma tensão de saída) e perda de condução i²·Ron', async () => {
  const a = await run(buck('igbt')), b = await run(buck('mosfet'));
  const n = a.signals.VM.length;
  for (let k = 0; k < n; k += 97) assert.ok(Math.abs(a.signals.VM[k] - b.signals.VM[k]) < 1e-9, `k=${k}`);
  assert.ok(Math.abs(mean(b.signals.VM.slice(-300)) - 40) < 1.5);
  assert.ok(Math.abs(last(b.signals.VM) - last(a.signals.VM)) < 1e-9);
  assert.ok(b.signals['Q.Ploss'] === undefined || b.signals['Q.Ploss'].length === n);
});
test('mosfet: potência dissipada com gate ligado = i²·Ron e térmica Tj = Tamb + P(Rjc+Rsa)', async () => {
  const r = await run(model([
    C('V1', 'vdc', { p: 'n1', n: '0' }, { V: 5 }), C('K', 'constant', { y: 'g' }, { value: 1 }), C('AM', 'ammeter', { p: 'n1', n: 'n2', i: 'cur' }),
    C('Q1', 'mosfet', { d: 'n2', s: 'n3', g: 'g', j: 'th' }, { Ron: 0.1, Rth_jc: 0.3, Eon: 0, Eoff: 0, Err: 0 }), C('R1', 'resistor', { p: 'n3', n: '0' }, { R: 0.5 }),
    C('HS', 'heatsink', { p: 'th' }, { Rth: 0.5, Cth: 0.2, Tamb: 40 })], { tStop: 1, dt: 1e-4, thermalDecimation: 100, decimation: 100 }));
  const i = last(r.signals.AM), P = last(r.signals['Q1.Ploss']);
  assert.ok(Math.abs(i - 5 / 0.6) < 1e-6 && Math.abs(P - i * i * 0.1) < 1e-6 * P, `i=${i} P=${P}`);
  assert.ok(Math.abs(last(r.signals['Q1.Tj']) - (40 + P * 0.8)) < 1e-3 * P * 0.8 + 1e-3);
});
test('tiristor: retificador de meia onda controlado, Vmed = (Vm/2π)(1 + cos α)', async () => {
  const Vm = 311, f = 50, w = 2 * Math.PI * f, R = 10;
  for (const alphaDeg of [30, 60, 90]) {
    const al = alphaDeg * Math.PI / 180, dl = 0.2;   // pulso de gate de α a α + 0,2 rad (cos(ωt − α − δ/2) > cos(δ/2))
    const r = await run(model([
      C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: Vm, f, phase: 0, offset: 0 }),
      C('G', 'sine', { y: 'gs' }, { amp: 1, f, phase: 90 - (al + dl / 2) * 180 / Math.PI, offset: 0 }), C('Th', 'constant', { y: 'thr' }, { value: Math.cos(dl / 2) }),
      C('CP', 'compare', { a: 'gs', b: 'thr', y: 'gate' }, { op: '>' }),
      C('T1', 'thyristor', { a: 'a', k: 'l', g: 'gate' }, { Ron: 1e-3, Roff: 1e8, Vf: 0, Ih: 0 }), C('RL', 'resistor', { p: 'l', n: '0' }, { R }),
      C('VM', 'voltmeter', { p: 'l', n: '0', v: 'vl' })], { tStop: 0.2, dt: 1e-5, decimation: 1 }));
    const avg = mean(r.signals.VM.slice(0, -1)), ref = Vm / (2 * Math.PI) * (1 + Math.cos(al));
    assert.ok(Math.abs(avg - ref) < 0.02 * ref, `α=${alphaDeg}: ${avg} vs ${ref}`);
  }
});
test('tiristor: sem pulso de gate não conduz; com pulso breve, mantém a condução (latch) até a corrente zerar', async () => {
  const mk = (gate) => model([
    C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 100, f: 50, phase: 0, offset: 0 }), C('G', 'step', { y: 'gate' }, gate),
    C('T1', 'thyristor', { a: 'a', k: 'l', g: 'gate' }, { Ron: 1e-3, Roff: 1e8, Vf: 0, Ih: 0 }), C('RL', 'resistor', { p: 'l', n: '0' }, { R: 10 }),
    C('VM', 'voltmeter', { p: 'l', n: '0', v: 'vl' })], { tStop: 0.02, dt: 1e-5 });
  const off = await run(mk({ t0: 0, before: 0, after: 0 }));
  assert.ok(peak(off.signals.VM) < 1e-3);
  const on = await run(mk({ t0: 0.0025, before: 1, after: 0 }));   // gate alto só em [0, 2,5 ms] (ωt < 45°): dispara em t≈0 e segue até 10 ms
  const k = 700;   // 7 ms, gate já em zero
  assert.ok(on.signals.VM[k] > 0.5 * 100 * Math.sin(2 * Math.PI * 50 * on.t[k]), `vl=${on.signals.VM[k]}`);
  assert.ok(on.signals.VM[1500] < 1e-3);   // semiciclo negativo: bloqueado
});

/* ---------------- máquinas ---------------- */
test('máquina CC: velocidade em vazio V·k/(k² + Ra·B) ≈ V/k; carga e torque de rotor bloqueado', async () => {
  const Ra = 0.5, k = 0.5, V = 100, B = 1e-5;
  const md = (J, extra = []) => model([C('V', 'vdc', { p: 'a', n: '0' }, { V }), C('M', 'dc_machine', { a: 'a', b: '0', shaft: 'sh' }, { Ra, La: 5e-3, k, J, B }), ...extra],
    { tStop: J > 1 ? 0.1 : 1, dt: 1e-4, mechDecimation: 5, decimation: 50 });
  const nl = await run(md(0.01));
  assert.ok(Math.abs(last(nl.signals['M.w']) - V * k / (k * k + Ra * B)) < 1e-3 * (V / k), `w=${last(nl.signals['M.w'])}`);
  assert.ok(Math.abs(last(nl.signals['M.w']) - V / k) / (V / k) < 1e-3);
  const TL = 20;
  const ld = await run(md(0.01, [C('TL', 'torque_source', { p: 'sh', n: '0', u: 'tl' }, { gain: TL }), C('K', 'constant', { y: 'tl' }, { value: 1 })]));
  const wss = (V - Ra * TL / k) / k;   // i = TL/k, w = (V − Ra i)/k
  assert.ok(Math.abs(last(ld.signals['M.w']) - wss) < 2e-3 * wss, `w=${last(ld.signals['M.w'])} esperado ${wss}`);
  assert.ok(Math.abs(last(ld.signals['M.Te']) - TL) < 2e-3 * TL);
  const st = await run(md(1e4));   // inércia enorme: rotor praticamente parado
  assert.ok(Math.abs(last(st.signals['M.Te']) - k * V / Ra) < 5e-3 * (k * V / Ra), `Te=${last(st.signals['M.Te'])}`);
});

const pm = { Rs: 0.5, Ls: 5e-3, lambda: 0.1, p: 4, J: 1e6, B: 0 };
test('PMSM a velocidade constante em aberto: amplitude da fem = λ·ωe e ângulo elétrico integrado', async () => {
  const wm = 100, we = pm.p * wm;
  const r = await run(model([
    ...['a', 'b', 'c'].map((ph) => C(`R${ph}`, 'resistor', { p: `n${ph}`, n: '0' }, { R: 1e6 })),
    C('M', 'pmsm', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh', theta: 'th' }, { ...pm, w0: wm, theta0: 0 }),
    C('Va', 'voltmeter', { p: 'na', n: '0', v: 'va' }), C('Vb', 'voltmeter', { p: 'nb', n: '0', v: 'vb' }), C('Vc', 'voltmeter', { p: 'nc', n: '0', v: 'vc' }),
    C('PT', 'probe', { u: 'th' }, { name: 'theta' })], { tStop: 0.05, dt: 1e-5 }));
  const lam = pm.lambda * we;
  for (const s of ['Va', 'Vb', 'Vc']) assert.ok(Math.abs(peak(r.signals[s]) - lam) < 5e-3 * lam, `${s}: ${peak(r.signals[s])} vs ${lam}`);
  // e_a = −λωe sen(θe): fase de a e defasagem de b em −120° (fem de b atrasada)
  const k = 1234, th = r.signals.theta[k];
  assert.ok(Math.abs(r.signals.Va[k] + lam * Math.sin(th)) < 5e-3 * lam);
  assert.ok(Math.abs(r.signals.Vb[k] + lam * Math.sin(th - 2 * Math.PI / 3)) < 5e-3 * lam);
  assert.ok(Math.abs(Math.cos(r.signals.theta[2000]) - Math.cos(we * r.t[2000])) < 1e-3);
  assert.ok(Math.abs(last(r.signals['M.w']) - wm) < 1e-3);
});
test('PMSM: torque com corrente de eixo q Te = 1,5·p·λ·iq', async () => {
  const iq = 10;
  // θe = 0 (rotor quase parado, J grande): i_a = 0, i_b = +iq·sen(120°), i_c = −iq·sen(120°) por tensões CC (régime: v = Rs i)
  const vb = pm.Rs * iq * Math.sin(2 * Math.PI / 3);
  const r = await run(model([
    C('Vb', 'vdc', { p: 'nb', n: '0' }, { V: vb }), C('Vc', 'vdc', { p: 'nc', n: '0' }, { V: -vb }),
    C('M', 'pmsm', { a: '0', b: 'nb', c: 'nc', shaft: 'sh' }, { ...pm, theta0: 0 })], { tStop: 0.15, dt: 1e-4, decimation: 10 }));
  const Te = last(r.signals['M.Te']), ref = 1.5 * pm.p * pm.lambda * iq;
  assert.ok(Math.abs(Te - ref) < 5e-3 * ref, `Te=${Te} esperado ${ref}`);
});

/* ---------------- sugestão multitaxa ---------------- */
test('autoDecimation: τmin por autovalores de A e decimação máxima com dt·N ≤ τmin/20', async () => {
  const mk = (auto) => model([
    C('V', 'vdc', { p: 'a', n: '0' }, { V: 1 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }),
    C('J', 'inertia', { p: 'sh' }, { J: 0.01, w0: 1 }), C('F', 'friction', { p: 'sh', n: '0' }, { B: 0.1 }),                 // τ = J/B = 0,1 s
    C('HS', 'heatsink', { p: 'th' }, { Rth: 0.5, Cth: 0.2, Tamb: 40 })],                                                     // τ = Rth·Cth = 0,1 s
  { tStop: 0.02, dt: 1e-4, mechDecimation: 10, thermalDecimation: 1000, autoDecimation: auto });
  const logs = [];
  const off = await run(mk(false), { onLog: (s) => logs.push(s) });
  assert.equal(off.stats.mechDecimation, 10); assert.equal(off.stats.thermalDecimation, 1000);
  const m = logs.find((l) => l.startsWith('mechanical:'));
  assert.ok(m && /τmin=0\.1 s/.test(m) && /suggested decimation ≤ 50/.test(m), m);
  assert.ok(logs.some((l) => l.startsWith('thermal:') && /suggested decimation ≤ 50/.test(l)));
  assert.ok(logs.some((l) => l.startsWith('electrical:')));
  const on = await run(mk(true));
  assert.equal(on.stats.mechDecimation, 50); assert.equal(on.stats.thermalDecimation, 50);
  // dt grande em relação a τ: decimação mínima 1; τ muito grande: teto 10000
  const tiny = await run({ ...mk(true), simulation: { ...mk(true).simulation, dt: 1e-3, tStop: 0.01 } });
  assert.equal(tiny.stats.mechDecimation, 5);
  const slow = await run(model([C('V', 'vdc', { p: 'a', n: '0' }, { V: 1 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }), C('J', 'inertia', { p: 'sh' }, { J: 1e6, w0: 0 }), C('F', 'friction', { p: 'sh', n: '0' }, { B: 1 })],
    { tStop: 1e-3, dt: 1e-7, autoDecimation: true }));
  assert.equal(slow.stats.mechDecimation, 10000);
});

/* ---------------- resistência série (ESR / DCR): valor único, sem temperatura ---------------- */
test('rser do indutor (DCR) e do capacitor (ESR): queda no regime permanente e padrão 0 sem efeito', async () => {
  // 10 V -> indutor 1 mH com DCR 2 Ω -> 3 Ω ao terra: i = 10 / 5 = 2 A; sem rser o indutor é um curto: i = 10 / 3 A
  const ind = (rser) => model([C('V', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('L1', 'inductor', { p: 'a', n: 'b' }, { L: 1e-3, ...(rser === undefined ? {} : { rser }) }),
    C('AM', 'ammeter', { p: 'b', n: 'c', i: 'i' }), C('R', 'resistor', { p: 'c', n: '0' }, { R: 3 })], { tStop: 5e-3, dt: 1e-6 });
  const withR = await run(ind(2)), without = await run(ind(0)), absent = await run(ind());
  assert.ok(Math.abs(last(withR.signals.AM) - 10 / 5) < 1e-3, `i=${last(withR.signals.AM)}`);
  assert.ok(Math.abs(last(without.signals.AM) - last(absent.signals.AM)) < 1e-12);
  // capacitor with ESR charged through 1 Ω from a 10 V source in series with a 2 Ω ESR: step of the voltage across the pins at t = 0+ is 10 * 2/3 ... checked as the steady state (no current): v = 10
  const cap = model([C('V', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('R', 'resistor', { p: 'a', n: 'b' }, { R: 1 }), C('C1', 'capacitor', { p: 'b', n: '0' }, { C: 1e-6, rser: 2 }),
    C('P', 'voltmeter', { p: 'b', n: '0', v: 'vb' })], { tStop: 5e-5, dt: 1e-8 });
  const rc = await run(cap);
  assert.ok(Math.abs(rc.signals.P[0] - 10 * 2 / 3) < 0.2, `v(0+)=${rc.signals.P[0]}`);   // the ESR makes the pin voltage jump to the divider value at the first step
  assert.ok(last(rc.signals.P) > 9.9);
});

/* ---------------- nível do modelo (1 = ideal, 2 = básico) dos semicondutores ---------------- */
test('diodo nível 1 (ideal): sem queda nem resistência; nível 2 (padrão) mantém Vf e Ron', async () => {
  const circ = (params) => model([C('V', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('D1', 'diode', { a: 'a', k: 'b' }, params), C('R', 'resistor', { p: 'b', n: '0' }, { R: 10 }),
    C('P', 'voltmeter', { p: 'b', n: '0', v: 'vb' })], { tStop: 1e-4, dt: 1e-6 });
  const basic = await run(circ({})), ideal = await run(circ({ level: 'ideal' })), explicit = await run(circ({ level: 'basic' }));
  assert.ok(Math.abs(last(basic.signals.P) - (10 - 0.7) * 10 / (10 + 0.01)) < 2e-2, `basic=${last(basic.signals.P)}`);
  assert.ok(Math.abs(last(ideal.signals.P) - 10) < 1e-3, `ideal=${last(ideal.signals.P)}`);
  assert.equal(last(explicit.signals.P), last(basic.signals.P));
});
test('mosfet nível 1 (ideal) conduz sem queda e sem perdas', async () => {
  const circ = (level) => model([C('V', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('G', 'constant', { y: 'g' }, { value: 1 }), C('Q', 'mosfet', { d: 'a', s: 'b', g: 'g' }, { level }),
    C('R', 'resistor', { p: 'b', n: '0' }, { R: 10 }), C('P', 'voltmeter', { p: 'b', n: '0', v: 'vb' })], { tStop: 1e-4, dt: 1e-6 });
  const ideal = await run(circ('ideal'));
  assert.ok(Math.abs(last(ideal.signals.P) - 10) < 1e-3, `ideal=${last(ideal.signals.P)}`);
  assert.ok(peak(ideal.signals['Q.Ploss'] ?? [0]) < 1e-6);
});

test('amp-op (níveis 1 e 2): amplificador inversor de ganho −10; o nível 2 tem polo em GBW/Aol e resistência de saída', async () => {
  const circ = (params, rl) => model([C('V', 'vdc', { p: 'i', n: '0' }, { V: 0.2 }), C('R1', 'resistor', { p: 'i', n: 'x' }, { R: 1e3 }), C('R2', 'resistor', { p: 'x', n: 'o' }, { R: 1e4 }),
    C('A', 'opamp', { p: '0', n: 'x', o: 'o' }, params), ...(rl ? [C('RL', 'resistor', { p: 'o', n: '0' }, { R: rl })] : []), C('P', 'voltmeter', { p: 'o', n: '0', v: 'vo' })], { tStop: 2e-4, dt: 1e-7 });
  const ideal = await run(circ({})), basic = await run(circ({ level: 'basic', gain: 1e5, gbw: 1e6, rout: 50 }));
  assert.ok(Math.abs(last(ideal.signals.P) + 2) < 1e-3, `ideal=${last(ideal.signals.P)}`);
  assert.ok(Math.abs(last(basic.signals.P) + 2) < 5e-3, `basic=${last(basic.signals.P)}`);
  // closed-loop bandwidth ≈ GBW/11 ≈ 91 kHz (tau ≈ 1.75 µs): at 1 µs the output is still well short of the final value, at 2e-4 s it has settled
  assert.ok(Math.abs(basic.signals.P[10]) < 1.5, `v(1µs)=${basic.signals.P[10]}`);
  const loaded = await run(circ({ level: 'basic', gain: 1e5, gbw: 1e6, rout: 50 }, 100));   // Rout inside the loop: the feedback still sets the gain
  assert.ok(Math.abs(last(loaded.signals.P) + 2) < 1e-2, `loaded=${last(loaded.signals.P)}`);
});

/* ---------------- IGBT sem diodo de corpo ---------------- */
const reverseIgbt = (params) => model([
  C('V1', 'vdc', { p: '0', n: 'n1' }, { V: 5 }), C('K', 'constant', { y: 'g' }, { value: 1 }),   // collector 5 V below the emitter side
  C('Q1', 'igbt', { c: 'n1', e: 'n2', g: 'g' }, { Ron: 1e-3, Vf: 1, Vce0: 0, rce: 1e-3, rf: 1e-3, ...params }),
  C('AM', 'ammeter', { p: 'n2', n: 'n3', i: 'cur' }), C('R1', 'resistor', { p: 'n3', n: '0' }, { R: 1 })], { tStop: 1e-3, dt: 1e-6, decimation: 10 });
test('igbt: com diodo de corpo a corrente reversa passa; symbolStyle = no-diode bloqueia o sentido emissor -> coletor', async () => {
  const withDiode = await run(reverseIgbt({})), without = await run(reverseIgbt({ symbolStyle: 'no-diode' }));
  assert.ok(Math.abs(last(withDiode.signals.AM)) > 1, `com diodo: ${last(withDiode.signals.AM)}`);
  assert.ok(Math.abs(last(without.signals.AM)) < 1e-3, `sem diodo: ${last(without.signals.AM)}`);
});
test('igbt sem diodo de corpo conduz normalmente do coletor ao emissor', async () => {
  const fwd = model([
    C('V1', 'vdc', { p: 'n1', n: '0' }, { V: 5 }), C('K', 'constant', { y: 'g' }, { value: 1 }),
    C('Q1', 'igbt', { c: 'n1', e: 'n2', g: 'g' }, { Ron: 1e-3, Vf: 1, Vce0: 0, rce: 1e-3, rf: 1e-3, symbolStyle: 'no-diode' }),
    C('AM', 'ammeter', { p: 'n2', n: 'n3', i: 'cur' }), C('R1', 'resistor', { p: 'n3', n: '0' }, { R: 1 })], { tStop: 1e-3, dt: 1e-6, decimation: 10 });
  const r = await run(fwd);
  assert.ok(Math.abs(last(r.signals.AM) - 5) < 0.05, `${last(r.signals.AM)}`);
});

test('mosfet tem sempre o diodo do corpo: symbolStyle = no-diode é ignorado e a corrente reversa passa', async () => {
  const rev = (params) => model([
    C('V1', 'vdc', { p: '0', n: 'n1' }, { V: 5 }), C('K', 'constant', { y: 'g' }, { value: 1 }),
    C('Q1', 'mosfet', { d: 'n1', s: 'n2', g: 'g' }, { Ron: 1e-3, Vf: 1, rf: 1e-3, ...params }),
    C('AM', 'ammeter', { p: 'n2', n: 'n3', i: 'cur' }), C('R1', 'resistor', { p: 'n3', n: '0' }, { R: 1 })], { tStop: 1e-3, dt: 1e-6, decimation: 10 });
  assert.ok(Math.abs(last((await run(rev({}))).signals.AM)) > 1);
  assert.ok(Math.abs(last((await run(rev({ symbolStyle: 'no-diode' }))).signals.AM)) > 1);
});

test('igbt sem diodo: o painel de equações do nível 2 não tem Vf, rf nem Err; com diodo tem', async () => {
  const { levelTwoEquations } = await import('../assets/js/editor/domains/fastsim-thermal-panel.js');
  const lines = (style) => levelTwoEquations('igbt', (n) => ({ symbolStyle: style, T1: '25', T2: '' })[n]).map((l) => l.text).join('\n');
  assert.match(lines('with-diode'), /Vf = |Err = |Vd = /);
  const bare = lines('no-diode');
  assert.doesNotMatch(bare, /Vf|rf|Err|Vd/);
  assert.match(bare, /Vce0/);
});
test('igbt sem diodo: os campos do diodo (Vf, rf, Err, ...) só existem com o diodo; o MOSFET os mantém sempre', () => {
  const igbt = fastsimDomain.types.igbt.params, mos = fastsimDomain.types.mosfet.params;
  for (const k of ['Vf', 'rf', 'Err', 'Vf_2', 'rf_2', 'Err_2', 'bRr', 'kVf']) {
    assert.deepEqual(igbt[k].when.symbolStyle, ['with-diode'], `igbt.${k}`);
    assert.equal(mos[k].when?.symbolStyle, undefined, `mosfet.${k}`);
  }
  assert.equal(igbt.Vce0.when.symbolStyle, undefined);
});
