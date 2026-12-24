// Current probe on a pin of an inductor (docs/FAST-SIM.md section 13): read inside the engine, so the circuit that is solved is the same with and without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { withProbes, flattenModel } from '../assets/js/fastsim/model.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { INTERNAL_CURRENT, passiveProbeVars } from '../assets/js/fastsim/probe-vars.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fspl-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, probes = []) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, probes, simulation: { tStop: 5e-3, dt: 1e-5, decimation: 1 } });
const run = (m) => runModel(m, {}, { loader });
const near = (a, b, sign = 1) => { assert.equal(a.length, b.length); let top = 0; for (let i = 0; i < a.length; i++) { top = Math.max(top, Math.abs(b[i])); assert.ok(Math.abs(a[i] - sign * b[i]) <= 1e-9 * (1 + Math.abs(b[i])), `i=${i}: ${a[i]} vs ${b[i]}`); } assert.ok(top > 1e-3, 'there is a current'); };

const circuit = (type, params, ammeter) => [C('V', 'vsine', { p: 'a', n: '0' }, { Vpk: 10, f: 200 }), C('R', 'resistor', { p: 'a', n: 'b' }, { R: 2 }),
  ...(ammeter ? [C('AM', 'ammeter', { p: 'b', n: 'm', i: 'x' }), C('S', 'probe', { u: 'x' }, { name: 'ref' })] : []), C('L', type, { p: ammeter ? 'm' : 'b', n: '0' }, params), C('RC', 'resistor', { p: 'b', n: '0' }, { R: 5 })];

for (const [label, type, params] of [['with DCR, initial current and parallel resistance', 'inductor', { L: 1e-3, i0: 0.5, rser: 0.3, rpar: 20 }], ['ideal', 'inductor', { L: 1e-3 }],
  ['with saturation', 'sat_inductor', { rpar: 50 }]]) {
  test(`inductor ${label}: the probe reads what a series ammeter reads, on both pins, and changes nothing`, async () => {
    const plain = await run(model(circuit(type, params))), ref = await run(model(circuit(type, params, true)));
    const got = await run(model(circuit(type, params), [{ net: 'L.p', name: 'a', vars: ['v', 'i'] }, { net: 'L.n', name: 'b', vars: ['i'] }]));
    assert.deepEqual(got.warnings ?? [], plain.warnings ?? []);
    near(got.signals.a_i, ref.signals.ref); near(got.signals.b_i, ref.signals.ref, -1);
    for (const [k, y] of Object.entries(plain.signals)) assert.deepEqual(got.signals[k], y, k);
  });
}

const PINS = ['a', 'b', 'c'], bank = (params, meter) => { const phases = (params.phases ?? 'ABC').toLowerCase(), second = params.role === 'series', neutral = !second && params.connection === 'Yg', pins = [...phases, ...(second ? [...phases].map((k) => k + '2') : neutral ? ['n'] : [])];
  const outer = (pin) => (pin === 'n' ? '0' : pin.length > 1 ? `load${pin[0]}` : `s${pin}`);
  return { pins, components: [...PINS.map((k, j) => C(`V${k}`, 'vsine', { p: `v${k}`, n: '0' }, { Vpk: 10 + j, f: 200, phase: -120 * j })), ...PINS.map((k) => C(`R${k}`, 'resistor', { p: `v${k}`, n: `s${k}` }, { R: 2 })), ...PINS.map((k) => C(`Q${k}`, 'resistor', { p: `load${k}`, n: '0' }, { R: 3 })),
    ...(meter ? pins.flatMap((pin) => [C(`AM${pin}`, 'ammeter', { p: outer(pin), n: `m${pin}`, i: `x${pin}` }), C(`S${pin}`, 'probe', { u: `x${pin}` }, { name: `ref_${pin}` })]) : []),
    C('L', 'inductor3ph', Object.fromEntries(pins.map((pin) => [pin, meter ? `m${pin}` : outer(pin)])), { L: 1e-3, rser: 0.2, rpar: 40, ...params })] }; };
for (const params of [{ role: 'shunt', connection: 'Yg' }, { role: 'shunt', connection: 'Y' }, { role: 'shunt', connection: 'D' }, { role: 'series' }, { role: 'shunt', connection: 'D', phases: 'AB' }, { role: 'shunt', connection: 'Yg', phases: 'BC' },
  { role: 'shunt', connection: 'D', phases: 'AC' }, { role: 'shunt', connection: 'D', phases: 'BC' }, { role: 'shunt', connection: 'Y', phases: 'AC' }, { role: 'series', phases: 'AC' }, { role: 'shunt', connection: 'Yg', phases: 'B' }, { role: 'series', phases: 'C' }]) {
  test(`three-phase inductor ${Object.values(params).join(' ')}: each pin reads what a series ammeter reads, and nothing changes`, async () => {
    const { pins, components } = bank(params), all = ['sa', 'sb', 'sc', ...(params.role === 'series' ? ['loada', 'loadb', 'loadc'] : [])].map((net) => ({ net, name: `v_${net}` })), plain = await run(model(components, all)), ref = await run(model(bank(params, true).components));
    const got = await run(model(components, [...all, ...pins.map((pin) => ({ net: `L.${pin}`, name: `m_${pin}`, vars: ['v', 'i'] }))])); assert.deepEqual(got.warnings ?? [], plain.warnings ?? []);
    const sensors = withProbes(flattenModel(model(components, pins.map((pin) => ({ net: `L.${pin}`, name: `m_${pin}`, vars: ['i'] }))))).flat.components.filter((c) => c.type === 'ammeter'); assert.deepEqual(sensors, [], 'no sensor in the circuit'); assert.equal(Object.keys(plain.signals).length, all.length);
    for (const pin of pins) { near(got.signals[`m_${pin}_i`], ref.signals[`ref_${pin}`]); assert.ok(got.signals[`m_${pin}_i`].some((x) => Math.abs(x) > 1e-3) || pin === 'n', pin); }
    for (const [k, y] of Object.entries(plain.signals)) assert.deepEqual(got.signals[k], y, k);
  });
}

test('no sensor goes into the circuit for an inductor; the other components still need one', () => {
  const parts = (net) => withProbes(flattenModel(model(circuit('inductor', { L: 1e-3 }), [{ net, name: 'a', vars: ['i'] }]))).flat.components.filter((c) => c.type === 'ammeter').length;
  assert.deepEqual([parts('L.p'), parts('L.n'), parts('R.p')], [0, 0, 1]);
});

test('what a protected model lets the reader measure on a pin', () => {
  assert.deepEqual(INTERNAL_CURRENT.map((t) => passiveProbeVars('e', t)), [['v', 'i'], ['v', 'i'], ['v', 'i']]);
  assert.deepEqual([passiveProbeVars('e', 'resistor'), passiveProbeVars('m', 'inertia'), passiveProbeVars('th', 'heatsink')], [['v'], ['w', 'theta'], ['T']]);
});

const example = (file) => {
  const text = readFileSync(new URL(`../experiments/fast-sim/examples/${file}`, import.meta.url), 'utf8');
  return file.endsWith('.json') ? JSON.parse(text) : evlmView(text, { lang: 'pt-BR' }).model;
};
for (const [file, tStop] of [['buck-submodel.json', 2e-3], ['inverter-motor.json', 5e-3], ['rectifier-12-pulse-scr.json', 0.02], ['rl-pi.evlm', 0.02]]) {
  test(`example ${file}: a current probe on each inductor leaves every signal of the author identical`, async () => {
    const m = example(file), coils = flattenModel(m).components.filter((c) => INTERNAL_CURRENT.includes(c.type)).map((c) => c.id);
    assert.ok(coils.length > 0, 'the example has inductors');
    m.simulation = { ...m.simulation, tStop }; m.scripts = { ...m.scripts, post: '' }; delete m.checks;
    const plain = await run(m), got = await run({ ...m, probes: [...(m.probes ?? []), ...coils.map((id, k) => ({ net: `${id}.p`, name: `mine${k}`, vars: ['v', 'i'] }))] });
    coils.forEach((id, k) => assert.ok(got.signals[`mine${k}_i`]?.some((x) => x !== 0), id));
    assert.ok(Object.keys(plain.signals).length > 1);
    for (const [k, y] of Object.entries(plain.signals)) assert.deepEqual(got.signals[k], y, k);
  });
}
