// Audit #543, item 4: terminal current of the inductor with a parallel resistance. iTerminal = iL + vL/Rpar, with vL the voltage of the parallel branch
// (the terminal voltage minus the DCR drop), checked against independent probes, the node law, the instantaneous power identity and the energy balance of
// the magnetic energy ½ L iL² (linear inductor only). Part B: the internal current as a measurement option of the editor (`l`, `il`), its signals, the
// exports (JSON, .evlm) and the applicability limits (saturable inductor: no linear energy; coupled inductors: no option).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createNetwork} from '../assets/js/fastsim/network.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-audit543-i4-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const L = 1e-3;

// ---- A. core ---------------------------------------------------------------------------------------------------------------------------------------------
// source V1 -> series ammeter (0 V source, reads the terminal current) -> optional DCR -> inductor (node m/x to ground); `flip` reverses the element polarity.
function build({rser = 0, rpar, i0 = 0, flip = false}) {
  const inner = rser > 0 ? 'x' : 'm';
  const net = createNetwork({elements: [
    {id: 'V1', kind: 'V', a: 'a', b: '0', input: 0}, {id: 'AM', kind: 'V', a: 'a', b: 'm', gain: 0, input: 1},
    ...(rser > 0 ? [{id: 'Rs', kind: 'R', a: 'm', b: 'x', value: rser}] : []),
    flip ? {id: 'L1', kind: 'L', a: '0', b: inner, value: L, i0, ...(rpar ? {rpar} : {})} : {id: 'L1', kind: 'L', a: inner, b: '0', value: L, i0, ...(rpar ? {rpar} : {})}]});
  net.addProbe({id: 'AM.i', type: 'i', element: 'AM'}); net.addProbe({id: 'L1.il', type: 'i', element: 'L1'});
  net.addProbe({id: 'vT', type: 'v', a: 'm', b: '0'});                          // voltage at the terminals of the component (after the ammeter)
  net.addProbe({id: 'vA', type: 'v', a: flip ? '0' : inner, b: flip ? inner : '0'});   // voltage of the parallel branch, a -> b of the element, independent probe
  if (rser > 0) net.addProbe({id: 'Rs.i', type: 'i', element: 'Rs'});
  return net;
}
const CASES = [
  {name: 'Rpar omitted', rser: 0, i0: 0.5}, {name: 'Rpar = 0', rser: 0, rpar: 0, i0: 0.5}, {name: 'Rpar = 10', rser: 0, rpar: 10, i0: 0},
  {name: 'Rpar = 10, DCR 0.5, iL(0) = +2', rser: 0.5, rpar: 10, i0: 2}, {name: 'Rpar = 4, DCR 1, iL(0) = -3', rser: 1, rpar: 4, i0: -3},
  {name: 'Rpar = 4, DCR 1, iL(0) = -3, reversed polarity', rser: 1, rpar: 4, i0: -3, flip: true}, {name: 'Rpar = 25, no DCR, iL(0) = -1.5, reversed polarity', rser: 0, rpar: 25, i0: -1.5, flip: true},
];
for (const c of CASES) {
  test(`iTerminal = iL + vL/Rpar with vL from an independent probe, node law, instantaneous power identity: ${c.name}`, (t) => {
    let eI = 0, eA = 0, eP = 0;
    const net = build(c), dt = 1e-5, st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny), o = (n) => y[net.outputIndex(n)];
    const sgn = c.flip ? -1 : 1;   // flipped element: its a -> b current runs against the ammeter
    for (let k = 0; k < 600; k++) {
      st.step(x, [k < 300 ? 10 : -4, 0], [], y);
      const iT = o('L1.iTerminal'), iL = o('L1.il'), vL = o('vA'), rp = c.rpar || 0;
      const expected = iL + (rp ? vL / rp : 0);
      eI = Math.max(eI, Math.abs(iT - expected) / (1 + Math.abs(expected))); eA = Math.max(eA, Math.abs(iT - sgn * o('AM.i')) / (1 + Math.abs(iT)));
      assert.ok(Math.abs(iT - expected) <= 1e-9 * (1 + Math.abs(expected)), `step ${k}: iTerminal ${iT} vs iL + vL/Rpar ${expected}`);
      assert.ok(Math.abs(iT - sgn * o('AM.i')) <= 1e-9 * (1 + Math.abs(iT)), `step ${k}: terminal current ${iT} vs series ammeter ${sgn * o('AM.i')}`);
      if (c.rser > 0) assert.ok(Math.abs(sgn * o('Rs.i') - iT) <= 1e-9 * (1 + Math.abs(iT)), `step ${k}: DCR current vs terminal current`);   // node law at the inner node: iT = iL + vL/Rpar
      // instantaneous power identity: terminal power = DCR + magnetic branch (vL iL) + Rpar
      const vT = o('vT'), rs = c.rser || 0, pT = vT * sgn * iT, pParts = rs * iT * iT + vL * iL + (rp ? vL * vL / rp : 0);
      eP = Math.max(eP, Math.abs(pT - pParts) / (1 + Math.abs(pT)));
      assert.ok(Math.abs(pT - pParts) <= 1e-9 * (1 + Math.abs(pT)), `step ${k}: power ${pT} vs ${pParts}`);
      if (!rp) assert.equal(iT, iL, 'without Rpar the terminal current is iL');
    }
    t.diagnostic(`audit543 iTerminal ${c.name}: 600 steps, |iT - (iL + vL/Rpar)| ${eI.toExponential(2)}, |iT - ammeter| ${eA.toExponential(2)}, power identity ${eP.toExponential(2)} (tolerance 1e-9, relative to 1 + |value|)`);
  });
}

test('magnetic energy: ½ L iL² (internal current) follows ∫ vL iL dt with convergence in dt; using the terminal current instead fails when Rpar is finite', (t) => {
  const rpar = 4, rser = 1, i0 = 2, run = (dt) => {
    const net = build({rser, rpar, i0}), st = net.stepper(dt), x = net.x0(), y = new Float64Array(net.ny), o = (n) => y[net.outputIndex(n)];
    const T = 2e-3, n = Math.round(T / dt);
    let il0 = x[0], vPrev = null, eIn = 0, pD = 0, pPrev = null, ePrev = 0.5 * L * il0 * il0, worstMono = 0, dissTotal = 0, pinTotal = 0, pinPrev = null;
    // state: x[0] is iL
    for (let k = 0; k < n; k++) {
      st.step(x, [10, 0], [], y);
      const iT = o('L1.iTerminal'), iL = o('L1.il'), vL = o('vA'), pm = vL * iL, pr = vL * vL / rpar + rser * iT * iT, pin = 10 * iT;
      if (pPrev !== null) { eIn += 0.5 * (pm + pPrev) * dt; dissTotal += 0.5 * (pr + pD) * dt; pinTotal += 0.5 * (pin + pinPrev) * dt; }
      else { eIn += pm * dt / 2; dissTotal += pr * dt / 2; pinTotal += pin * dt / 2; }
      pPrev = pm; pD = pr; pinPrev = pin;
    }
    const eEnd = 0.5 * L * o('L1.il') ** 2, eTerm = 0.5 * L * o('L1.iTerminal') ** 2;
    return {dMag: Math.abs((eEnd - 0.5 * L * i0 * i0) - eIn), dEnergy: Math.abs(pinTotal - (eEnd - 0.5 * L * i0 * i0) - dissTotal), eEnd, eTerm, eIn};
  };
  const a = run(4e-6), b = run(2e-6), c = run(1e-6);
  t.diagnostic(`audit543 magnetic energy (L ${L} H, Rpar 4, DCR 1, 2 ms): |ΔE_mag - ∫vL iL dt| ${a.dMag.toExponential(2)} (4 µs) / ${b.dMag.toExponential(2)} (2 µs) / ${c.dMag.toExponential(2)} (1 µs); final E ${c.eEnd.toExponential(3)} J, source-energy balance error ${c.dEnergy.toExponential(2)} J; ½ L iT² would give ${c.eTerm.toExponential(3)} J`);
  assert.ok(a.dMag > b.dMag && b.dMag > c.dMag && b.dMag / c.dMag > 1.5, `magnetic-energy defect decreases with dt: ${a.dMag}, ${b.dMag}, ${c.dMag}`);
  assert.ok(c.dMag < 5e-4 * Math.abs(c.eEnd), `ΔE_mag = ∫ vL iL dt to ${c.dMag / c.eEnd}`);
  assert.ok(c.dEnergy < 5e-4 * c.eEnd + 1e-9, `source energy = ΔE_mag + dissipation in DCR and Rpar: ${c.dEnergy}`);
  assert.ok(Math.abs(c.eTerm - c.eEnd) > 0.05 * c.eEnd, `½ L iT² is not the stored energy: ${c.eTerm} vs ${c.eEnd}`);
});

// ---- B. editor / model / exports --------------------------------------------------------------------------------------------------------------------------------
const sim = {dt: 1e-5, tStop: 3e-3, decimation: 1};
const rlModel = (type, params) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: [C('V1', 'vdc', {p: 'a', n: '0'}, {V: 10}), C('R1', 'resistor', {p: 'a', n: 'b'}, {R: 2}), C('L1', type, {p: 'b', n: '0'}, params), C('G0', 'ground', {p: '0'})]}, simulation: sim});
const LIN = {L, i0: 1, rser: 0.5, rpar: 8};
test('model: measure `il` records the terminal current I_L1 and the internal current L1.iL; I = iL + vL/Rpar holds at every sample; `l` records only the internal one', async () => {
  const r = await runModel(rlModel('inductor', {...LIN, measure: 'vil'}), {}, {loader});
  for (const k of ['V_L1', 'I_L1', 'L1.iL']) assert.ok(r.signals[k] && r.signals[k].length === r.t.length, `signal ${k}`);
  let diffSeen = 0;
  for (let k = 0; k < r.t.length; k++) {
    const I = r.signals.I_L1[k], vT = r.signals.V_L1[k], vL = vT - LIN.rser * I, iL = r.signals['L1.iL'][k];
    assert.ok(Math.abs(I - (iL + vL / LIN.rpar)) <= 1e-9 * (1 + Math.abs(I)), `sample ${k}: ${I} vs ${iL + vL / LIN.rpar}`);
    diffSeen = Math.max(diffSeen, Math.abs(I - iL));
  }
  assert.ok(diffSeen > 0.05, `the two currents are different signals (max difference ${diffSeen} A)`);
  const only = await runModel(rlModel('inductor', {...LIN, measure: 'l'}), {}, {loader});
  assert.ok(only.signals['L1.iL'] && !only.signals.I_L1, 'measure l: internal current only');
  const none = await runModel(rlModel('inductor', {...LIN, measure: 'i'}), {}, {loader});
  assert.ok(none.signals.I_L1 && !none.signals['L1.iL'], 'measure i: existing meaning (terminal current) unchanged');
  assert.deepEqual(Array.from(none.signals.I_L1), Array.from(r.signals.I_L1), 'the terminal current is the same signal with or without the new option');
  const noRpar = await runModel(rlModel('inductor', {L, i0: 1, rser: 0.5, measure: 'il'}), {}, {loader});
  assert.deepEqual(Array.from(noRpar.signals.I_L1), Array.from(noRpar.signals['L1.iL']), 'without Rpar the two currents coincide');
});

test('saturable inductor: the same identity holds with a nonlinear table; the linear-inductor energy is not applied (documented), the option exists', async () => {
  const tbl = {i: [-10, -5, 5, 10], lambda: [-0.05, -0.04, 0.04, 0.05], i0: 1, rpar: 8, measure: 'il'};   // λ saturates: L(i) varies
  const r = await runModel(rlModel('sat_inductor', tbl), {}, {loader});
  for (let k = 0; k < r.t.length; k++) {
    const I = r.signals.I_L1[k], iL = r.signals['L1.iL'][k], vL = (10 - 2 * I);   // source minus the 2 Ω resistor: the terminal voltage (no DCR in this element)
    assert.ok(Math.abs(I - (iL + vL / tbl.rpar)) <= 1e-8 * (1 + Math.abs(I)), `sample ${k}: ${I} vs ${iL + vL / tbl.rpar}`);
  }
  const T = fastsimDomain.types;
  assert.ok(T.sat_inductor.params.measure.options.includes('l') && T.inductor.params.measure.options.includes('il'));
  assert.ok(!T.cinductor.params.measure || !T.cinductor.params.measure.options.some((o) => o.includes('l')), 'coupled inductors: not applicable (two windings, no single iL)');
  assert.ok(!T.capacitor.params.measure.options.includes('l'), 'only inductors have the internal-current option');
});

test('editor descriptor and locales: options l / il for inductor and saturable inductor, labelled in pt-BR, en and es; switching levels keeps the option valid', () => {
  const T = fastsimDomain.types, loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const t of ['inductor', 'sat_inductor']) {
    assert.deepEqual(T[t].params.measure.options, ['', 'v', 'i', 'vi', 'l', 'il']);
    for (const lang of ['pt-BR', 'en', 'es']) for (const o of ['v', 'i', 'vi', 'l', 'il']) assert.ok(typeof loc[lang][`opt.${t}.${o}`] === 'string' && loc[lang][`opt.${t}.${o}`].length > 2, `${lang} opt.${t}.${o}`);
  }
  assert.deepEqual(T.inductor.params.measure.options, T.sat_inductor.params.measure.options);
});

test('exports: the measure option survives .evlm export, re-import and re-simulation with the same signals', async () => {
  const {printEvlmModel} = await import('../assets/js/evlm/fastsim-print.js');
  const {compileEvlm} = await import('../assets/js/evlm/compile-fastsim.js'), {FASTSIM_ENGINE} = await import('../assets/js/evlm/fastsim-engine.js');
  const m = rlModel('inductor', {...LIN, measure: 'il'}), text = printEvlmModel(m).text, c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.ok(c.canSimulate, text);
  const a = await runModel(m, {}, {loader}), b = await runModel(c.model, {}, {loader});
  for (const k of ['I_L1', 'L1.iL']) assert.deepEqual(Array.from(b.signals[k]), Array.from(a.signals[k]), k);
});
