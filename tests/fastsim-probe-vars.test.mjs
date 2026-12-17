import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { flattenModel, withProbes } from '../assets/js/fastsim/model.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { PROBE_VARS, probeSignalNames, probeDomainOfPort } from '../assets/js/fastsim/probe-vars.js';
import { checkModel } from '../experiments/fast-sim/model-core.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fspv-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 5e-3, dt: 1e-5, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const same = (a, b, tol = 1e-12) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) <= tol * (1 + Math.abs(b[i])), `i=${i}: ${a[i]} vs ${b[i]}`); };

const SRC = [C('S', 'step', { y: 'u' }, { before: 0, after: 5 }), C('V', 'vcontrolled', { p: 'n1', n: '0', u: 'u' }, { gain: 1 })];
const ELEC = [...SRC, C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 1e3 }), C('C1', 'capacitor', { p: 'n2', n: '0' }, { C: 1e-6 })];
const MECH = [C('K', 'constant', { y: 'um' }, { value: 2 }), C('T', 'torque_source', { p: '0', n: 'w', u: 'um' }, { gain: 1 }), C('J', 'inertia', { p: 'w' }, { J: 0.1 }),
  C('F', 'friction', { p: 'w', n: '0' }, { B: 0.5 }), C('MG', 'mech_ground', { p: '0' })];
const THERM = [C('HS', 'heatsink', { p: 'a' }, { Rth: 0.1, Cth: 1e-3, Tamb: 25 }), C('RT', 'thermal_resistor', { p: 'b', n: 'a' }, { R: 2 }), C('CT', 'thermal_capacitor', { p: 'b' }, { C: 0.002, T0: 80 })];

test('porta elétrica: tensão e corrente do pino = voltímetro e amperímetro explícitos', async () => {
  const a = await run(model(ELEC, {}, { probes: [{ net: 'R1.p', name: 'a', vars: ['v', 'i'] }] }));
  const explicit = [...SRC, C('R1', 'resistor', { p: 'n1m', n: 'n2' }, { R: 1e3 }), C('C1', 'capacitor', { p: 'n2', n: '0' }, { C: 1e-6 }),
    C('AM', 'ammeter', { p: 'n1', n: 'n1m', i: 'x' }), C('VM', 'voltmeter', { p: 'n1', v: 'y' }, { grounded: 1 })];
  const b = await run(model(explicit, {}));
  same(a.signals.a_v, b.signals.VM); same(a.signals.a_i, b.signals.AM);
  assert.deepEqual(Object.keys(a.signals).filter((k) => k.startsWith('a')).sort(), ['a_i', 'a_v']);
  assert.ok(a.signals.a_i[3] > 0 && Math.abs(a.signals.a_i.at(-1)) < 1e-4);   // corrente entra no resistor e decai
});

test('porta mecânica: velocidade, torque e posição', async () => {
  const sim = { tStop: 0.05, mechDecimation: 1 };
  const a = await run(model(MECH, sim, { probes: [{ net: 'J.p', name: 'm', vars: ['w', 'T', 'theta'] }] }));
  const explicit = [...MECH.filter((c) => c.id !== 'J'), C('J', 'inertia', { p: 'wm' }, { J: 0.1 }), C('TM', 'torque_meter', { p: 'w', n: 'wm', T: 't' }),
    C('SP', 'speed_sensor', { p: 'w', w: 'x' }), C('I', 'integrator', { u: 'x', y: 'th' }, {})];
  const b = await run(model(explicit, sim));
  same(a.signals.m_w, b.signals.SP); same(a.signals.m_T, b.signals.TM);
  assert.ok(Math.abs(a.signals.m_T.at(-1) - (2 - 0.5 * a.signals.m_w.at(-1))) < 0.05);   // torque que entra no volante = fonte - atrito
  const th = a.signals.m_theta, w = a.signals.m_w;   // theta é a integral de w a partir de 0
  assert.equal(th[0], 0); assert.ok(th.at(-1) > 0.005 && th.at(-1) < w.at(-1) * 0.05);
});

test('porta térmica: temperatura e fluxo de calor (entra no componente: negativo se sai)', async () => {
  const a = await run(model(THERM, { thermalDecimation: 1 }, { probes: [{ net: 'RT.n', name: 'h', vars: ['T', 'q'] }] }));
  assert.ok(Math.abs(a.signals.h_T[0] - 25) < 1e-6);
  assert.ok(Math.abs(a.signals.h_q[0] - -27.5) < 1e-3);   // (80 - 25) / 2 W saem de RT.n em direção ao dissipador
  const b = await run(model(THERM, { thermalDecimation: 1 }, { probes: [{ net: 'RT.p', name: 'h', vars: ['q'] }] }));
  assert.ok(Math.abs(b.signals.h_q[0] - 27.5) < 1e-3);    // e entram em RT.p
});

test('sem vars a sonda é a de sempre; vars inválidas e fluxo sem pino viram aviso', async () => {
  const plain = await run(model(ELEC, {}, { probes: [{ net: 'R1.p', name: 'a' }] }));
  assert.ok(plain.signals.a && !plain.signals.a_v);
  const m = model(ELEC, {}, { probes: [{ net: 'R1.p', name: 'a', vars: ['v', 'w'] }, { net: 'n2', name: 'b', vars: ['i'] }, { net: 'u', name: 'c', vars: ['v'] }] });
  const r = withProbes(flattenModel(m));
  assert.equal(r.warnings.length, 3, r.warnings.join(' | '));
  const res = await run(m);
  assert.ok(res.signals.a_v && !res.signals.a_w && !res.signals.b_i);
});

test('arquivos: vars é opcional (validação, texto ida e volta, nomes dos sinais)', () => {
  const ok = checkModel({ format: 'eevl-fastsim-model', version: 1, name: 'x', netlist: { components: [] }, probes: [{ net: 'R1.p', name: 'a', vars: ['v', 'i'] }, { net: 'n2', name: 'b' }] });
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.ok(!checkModel({ format: 'eevl-fastsim-model', version: 1, name: 'x', netlist: { components: [] }, probes: [{ net: 'a.p', name: 'a', vars: 'v' }] }).ok);
  assert.deepEqual(probeSignalNames({ name: 'a', vars: ['v', 'i'] }), ['a_v', 'a_i']);
  assert.deepEqual(probeSignalNames({ name: 'b' }), ['b']);
  assert.deepEqual(PROBE_VARS, { e: ['v', 'i'], m: ['w', 'T', 'theta'], th: ['T', 'q'] });
  assert.equal(probeDomainOfPort({ domain: 'thermal' }), 'th'); assert.equal(probeDomainOfPort({ domain: 'signal' }), null);
  const m = { format: 'eevl-fastsim-model', version: 1, name: 'x', netlist: { components: ELEC }, probes: [{ net: 'R1.p', name: 'a', vars: ['v', 'i'] }, { net: 'n2', name: 'b' }] };
  const text = printModelText(m);
  assert.match(text, /a = R1\.p:v,i/); assert.match(text, /b = n2\n/);
  const back = parseModelText(text);
  assert.deepEqual(back.model.probes, m.probes);
});
