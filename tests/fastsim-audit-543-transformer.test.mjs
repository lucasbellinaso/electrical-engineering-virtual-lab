// Audit #543, item 1: transformer with perfect coupling (level=coupled, k = 1). Every check against an analytic reference with relative tolerance 1e-8.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runModel} from '../assets/js/fastsim/runner.js';
import {printModelText, parseModelText} from '../assets/js/fastsim/text-model.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-audit543-t-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const L1 = 0.01, L2 = 0.04, N = Math.sqrt(L2 / L1), DT = 1e-6, TSTOP = 2e-3, RL = 100;
const modelOf = (components, sim = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components}, simulation: {dt: DT, tStop: TSTOP, decimation: 1, ...sim}});
const run = (components, sim) => runModel(modelOf(components, sim), {}, {loader});
const circuit = (params) => [
  C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('AM', 'ammeter', {p: 'a', n: 'p', i: 'ip'}),
  C('TR', 'transformer', {p1: 'p', p2: '0', s1: 's', s2: '0'}, {level: 'coupled', L1, L2, k: 1, r1: 0, r2: 0, ...params}),
  C('RL', 'resistor', {p: 's', n: '0'}, {R: RL}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'})];
const rel = (a, b) => Math.abs(a - b) / Math.abs(b);
// r = 0: V2 = N V1 = 2 V constant; i_m = V t / L1; primary current = i_m + N V2 / RL = t/L1 + 0.04 (exact for ZOH: the input is constant)
function checkIdeal(r, label) {
  assert.ok(r.t.length > 100);
  let worst = 0;
  const check = (got, want, what) => { const e = rel(got, want); worst = Math.max(worst, e); assert.ok(e < 1e-8, `${label}: ${what} ${got} vs ${want} (relative error ${e})`); };
  for (let i = 1; i < r.t.length; i += 97) {
    const t = r.t[i];
    check(r.signals.AM[i], t / L1 + N * N / RL * 1, `Ip(${t})`);
    check(r.signals.VM[i], N, 'V2');
  }
  const i1 = r.t.findIndex((t) => t > 0), dIdt = (r.signals.AM[i1] - N * N / RL) / r.t[i1];
  check(dIdt, 1 / L1, 'initial di_m/dt');
  return worst;
}

test('k = 1: magnetizing current, primary current, secondary voltage and initial slope match the analytic values to 1e-8, whatever the inactive fields hold', async (t) => {
  const residual = [{}, {lm: 0}, {lm: 0.01}, {lm: 0.1}, {lm: 1e9}, {lm: -3}, {n1: -1, n2: 0}, {n1: 7, n2: 11, lm: 0.5}, {rpar: -1, ll1: -2, ll2: 5, lm0: -1}];
  let worst = 0;
  for (const extra of residual) worst = Math.max(worst, checkIdeal(await run(circuit(extra)), JSON.stringify(extra)));
  t.diagnostic(`audit543 transformer k=1: ${residual.length} residual-field cases, worst relative error ${worst.toExponential(2)} (tolerance 1e-8)`);
});

test('k = 1 with series resistances r1, r2 > 0: matches the closed form (L1 in parallel with the reflected load behind r1)', async (t) => {
  let worst = 0;
  const r1 = 0.5, r2 = 1, Rr = (RL + r2) / (N * N), Rth = r1 * Rr / (r1 + Rr), tau = L1 / Rth;
  for (const extra of [{}, {lm: 0.3, n1: 9, n2: 2}]) {
    const r = await run(circuit({r1, r2, ...extra}));
    for (let i = 1; i < r.t.length; i += 89) {
      const t = r.t[i], vm = (1 * Rr / (r1 + Rr)) * Math.exp(-t / tau), ip = (1 - vm) / r1, v2 = N * vm * RL / (RL + r2);
      worst = Math.max(worst, Math.abs(r.signals.AM[i] - ip) / Math.abs(ip), Math.abs(r.signals.VM[i] - v2) / Math.abs(v2));
      assert.ok(Math.abs(r.signals.AM[i] - ip) <= 1e-8 * Math.abs(ip), `Ip(${t}): ${r.signals.AM[i]} vs ${ip}`);
      assert.ok(Math.abs(r.signals.VM[i] - v2) <= 1e-8 * Math.abs(v2), `V2(${t}): ${r.signals.VM[i]} vs ${v2}`);
    }
  }
  t.diagnostic(`audit543 transformer k=1 with r1=0.5, r2=1: worst relative error ${worst.toExponential(2)} (tolerance 1e-8)`);
});

test('level 3 with k < 1 and series resistances agrees with explicit resistors and two mutually coupled inductors (k = 0, 0.9, 0.999)', async (t) => {
  let worst = 0;
  for (const k of [0, 0.9, 0.999]) for (const [r1, r2] of [[0, 0], [0.3, 0.7]]) {
    const src = C('V1', 'vsine', {p: 'a', n: '0'}, {Vpk: 10, f: 50});
    const tr = await run([src, C('TR', 'transformer', {p1: 'a', p2: '0', s1: 's', s2: '0'}, {level: 'coupled', L1: 0.1, L2: 0.4, k, r1, r2}), C('RL', 'resistor', {p: 's', n: '0'}, {R: 20}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'}), C('AM', 'ammeter', {p: 'a', n: 'a2', i: 'ia'})], {dt: 1e-5, tStop: 0.04});
    const ref = await run([src, ...(r1 ? [C('R1', 'resistor', {p: 'a', n: 'x1'}, {R: r1})] : []), C('CI', 'cinductor', {a1: r1 ? 'x1' : 'a', b1: '0', a2: r2 ? 'x2' : 's', b2: '0'}, {L1: 0.1, L2: 0.4, k}), ...(r2 ? [C('R2', 'resistor', {p: 'x2', n: 's'}, {R: r2})] : []), C('RL', 'resistor', {p: 's', n: '0'}, {R: 20}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'})], {dt: 1e-5, tStop: 0.04});
    const peak = Math.max(...ref.signals.VM.map(Math.abs), 1e-30);
    const err = Math.max(...tr.signals.VM.map((v, i) => Math.abs(v - ref.signals.VM[i])));
    worst = Math.max(worst, err / peak);
    assert.ok(err <= 1e-8 * peak + 1e-12, `k=${k} r=${r1}/${r2}: ${err}`);
  }
  t.diagnostic(`audit543 transformer level 3 vs coupled inductors (6 cases): worst error relative to the peak ${worst.toExponential(2)} (tolerance 1e-8)`);
});

test('level changes in the editor keep the residual fields and do not change the k = 1 result; export and re-import give the same simulation', async () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({domain: 'fastsim', registry}), cs = createCommandStack(doc);
  const t = cs.addComponent({type: 'transformer', position: {x: 100, y: 100}, params: {}});
  for (const [k, v] of [['L1', '0.01'], ['L2', '0.04'], ['k', '1'], ['r1', '0'], ['r2', '0'], ['lm', '0.7'], ['n1', '3'], ['n2', '5']]) cs.setParam(t, k, v);
  for (const level of ['equivalent', 'ideal', 'coupled', 'equivalent', 'coupled']) cs.setParam(t, 'level', level);
  const p = doc.getComponent(t).params;
  assert.equal(p.level, 'coupled'); assert.equal(p.lm, '0.7'); assert.equal(p.n1, '3'); assert.equal(p.n2, '5');   // residual values survive the level changes
  const comp = (params) => C('TR', 'transformer', {p1: 'p', p2: '0', s1: 's', s2: '0'}, params);
  const base = (params) => [C('V1', 'vdc', {p: 'a', n: '0'}, {V: 1}), C('AM', 'ammeter', {p: 'a', n: 'p', i: 'ip'}), comp(params), C('RL', 'resistor', {p: 's', n: '0'}, {R: RL}), C('VM', 'voltmeter', {p: 's', n: '0', v: 'vo'})];
  const fromDoc = await run(base(Object.fromEntries(Object.entries(p).filter(([k]) => ['level', 'L1', 'L2', 'k', 'r1', 'r2', 'lm', 'n1', 'n2', 'rpar'].includes(k)))));
  checkIdeal(fromDoc, 'editor level changes');
  // saved diagram: JSON round trip keeps the parameters and the result
  const again = fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), registry).getComponent(t).params;
  assert.deepEqual(again, p);
  // the model: JSON, the text format and the .evlm text give the same signals bit for bit
  const m = modelOf(base(Object.fromEntries(Object.entries(p).filter(([k]) => ['level', 'L1', 'L2', 'k', 'r1', 'r2', 'lm', 'n1', 'n2'].includes(k)))));
  const viaJson = await runModel(JSON.parse(JSON.stringify(m)), {}, {loader});
  const viaText = await runModel(parseModelText(printModelText(m)).model ?? parseModelText(printModelText(m)), {}, {loader});
  const evlm = compileEvlm(printEvlmModel(m).text, {engine: FASTSIM_ENGINE});
  assert.ok(evlm.canSimulate, JSON.stringify(evlm.problems));
  const viaEvlm = await runModel(evlm.model, {}, {loader});
  for (const r of [viaJson, viaText, viaEvlm]) { checkIdeal(r, 'export/import'); assert.deepEqual(Array.from(r.signals.AM), Array.from(fromDoc.signals.AM)); assert.deepEqual(Array.from(r.signals.VM), Array.from(fromDoc.signals.VM)); }
});
