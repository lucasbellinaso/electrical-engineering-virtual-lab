import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { flattenModel, compileModel, withProbes } from '../assets/js/fastsim/model.js';
import { simulate } from '../assets/js/fastsim/engine.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { createLiveBuffer, minMaxDecimate } from '../assets/js/fastsim/live-buffer.js';
import { checkModel } from '../experiments/fast-sim/model-core.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsp-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 5e-3, dt: 1e-5, decimation: 1, ...simulation }, ...extra });
const run = (m) => runModel(m, {}, { loader });
const same = (a, b) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i], `i=${i}`); };

const ELEC = [C('S', 'step', { y: 'u' }, { before: 0, after: 5 }), C('V', 'vcontrolled', { p: 'n1', n: '0', u: 'u' }, { gain: 1 }),
  C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 1e3 }), C('C1', 'capacitor', { p: 'n2', n: '0' }, { C: 1e-6 })];
const MECH = [C('K', 'constant', { y: 'um' }, { value: 2 }), C('T', 'torque_source', { p: '0', n: 'w', u: 'um' }, { gain: 1 }), C('J', 'inertia', { p: 'w' }, { J: 0.1 }),
  C('F', 'friction', { p: 'w', n: '0' }, { B: 0.5 }), C('MG', 'mech_ground', { p: '0' }), ...ELEC];   // (o laço do motor só avança as redes mecânica/térmica quando há rede elétrica)
const THERM = [C('HS', 'heatsink', { p: 'a' }, { Rth: 0.1, Cth: 1e-3, Tamb: 25 }), C('RT', 'thermal_resistor', { p: 'b', n: 'a' }, { R: 2 }), C('CT', 'thermal_capacitor', { p: 'b' }, { C: 0.002, T0: 80 }), ...ELEC];

test('sonda elétrica = voltímetro explícito (tensão em relação à rede 0)', async () => {
  const a = await run(model(ELEC, {}, { probes: [{ net: 'n2', name: 'vc' }] }));
  const b = await run(model([...ELEC, C('VM', 'vprobe', { p: 'n2', v: 'x' })], {}));
  same(a.signals.vc, b.signals.VM);
  assert.ok(a.signals.vc.at(-1) > 3);
  const byPort = await run(model(ELEC, {}, { probes: [{ net: 'R1.n', name: 'vc' }] }));   // `Componente.porta`
  same(byPort.signals.vc, b.signals.VM);
});

test('sonda mecânica = sensor de velocidade', async () => {
  const a = await run(model(MECH, { tStop: 0.05, mechDecimation: 1 }, { probes: [{ net: 'w', name: 'wm' }] }));
  const b = await run(model([...MECH, C('SP', 'speed_sensor', { p: 'w', w: 'x' })], { tStop: 0.05, mechDecimation: 1 }));
  same(a.signals.wm, b.signals.SP);
  assert.ok(a.signals.wm.at(-1) > 0.1);
});

test('sonda térmica = sensor de temperatura', async () => {
  const a = await run(model(THERM, { thermalDecimation: 1 }, { probes: [{ net: 'CT.p', name: 'Tb' }] }));
  const b = await run(model([...THERM, C('TS', 'temp_sensor', { p: 'b', T: 'x' })], { thermalDecimation: 1 }));
  same(a.signals.Tb, b.signals.TS);
  assert.ok(a.signals.Tb[0] > 70 && a.signals.Tb.at(-1) < a.signals.Tb[0]);
});

test('sonda de sinal = bloco probe', async () => {
  const a = await run(model(ELEC, {}, { probes: [{ net: 'u', name: 'ref' }] }));
  const b = await run(model([...ELEC, C('PR', 'probe', { u: 'u' }, { name: 'ref' })], {}));
  same(a.signals.ref, b.signals.ref);
});

test('sondas inválidas viram aviso e não quebram a simulação', () => {
  const m = model(ELEC, {}, { probes: [{ net: 'nada', name: 'a' }, { net: 'n2', name: 'R1' }, { net: 'n2', name: 'b-c' }, { net: 'n2', name: 'ok' }, { net: 'n1', name: 'ok' }] });
  const r = withProbes(flattenModel(m));
  assert.equal(r.warnings.length, 4);
  assert.equal(r.flat.components.filter((c) => c.id === 'ok').length, 1);
  assert.ok(compileModel(flattenModel(m), { params: {}, states: {} }).warnings.length >= 4);
});

test('texto: seção probes (imprime e lê de volta)', () => {
  const m = { ...model(ELEC, {}), probes: [{ net: 'R1.n', name: 'vc' }, { net: 'u', name: 'ref' }] };
  const text = printModelText(m);
  assert.match(text, /\bprobes\b[\s\S]*vc = R1\.n[\s\S]*ref = u[\s\S]*\bend\b/);
  const back = parseModelText(text);
  assert.ok(back.ok, JSON.stringify(back.errors));
  assert.deepEqual(back.model.probes, m.probes);
  assert.equal(printModelText(back.model), text);
  const dup = parseModelText(text.replace('ref = u', 'vc = u'));
  assert.ok(!dup.ok);
  assert.ok(parseModelText(printModelText(model(ELEC, {}))).model.probes === undefined);
});

test('modelo: probes validadas no arquivo JSON', () => {
  const base = { format: 'eevl-fastsim-model', version: 1 };
  assert.ok(checkModel({ ...base, probes: [{ net: 'R1.p', name: 'v1' }] }).ok);
  assert.equal(checkModel(base).model.probes.length, 0);
  assert.ok(!checkModel({ ...base, probes: [{ net: 'R1.p', name: '1x' }] }).ok);
  assert.ok(!checkModel({ ...base, probes: 'x' }).ok);
});

test('engine: onChunk é chamado e as fatias concatenadas == resultado final', async () => {
  const m = model(ELEC, { tStop: 0.1, dt: 1e-6, decimation: 7 }, { probes: [{ net: 'n2', name: 'vc' }, { net: 'u', name: 'ref' }] });
  const flat = flattenModel(m);
  const plan = compileModel(flat, { params: {}, states: {} }, {});
  const chunks = [];
  const res = simulate(plan, { chunkMs: 0, chunkSignals: ['vc', 'ref'], onChunk: (c) => chunks.push(c) });
  assert.ok(chunks.length >= 2, `chunks=${chunks.length}`);
  assert.equal(chunks.at(-1).final, true);
  const cat = (pick) => { const a = []; for (const c of chunks) a.push(...pick(c)); return Float64Array.from(a); };
  same(cat((c) => c.t), res.t);
  same(cat((c) => c.signals.vc), res.signals.vc);
  same(cat((c) => c.signals.ref), res.signals.ref);
  assert.deepEqual(Object.keys(chunks[0].signals).sort(), ['ref', 'vc']);
  const plain = simulate(plan, {});   // sem onChunk o resultado é o mesmo
  same(plain.signals.vc, res.signals.vc);
});

test('buffer ao vivo: acumula fatias e reduz com min/máx preservando picos', () => {
  const b = createLiveBuffer({ maxPoints: 100 });
  const n = 10000, t = Float64Array.from({ length: n }, (_, i) => i), y = Float64Array.from({ length: n }, (_, i) => (i === 4321 ? 50 : Math.sin(i / 50)));
  for (let o = 0; o < n; o += 2500) b.append(t.slice(o, o + 2500), { s: y.slice(o, o + 2500) });
  assert.equal(b.length, n);
  const s = b.snapshot();
  assert.ok(s.time.length <= 220 && s.time.length >= 50);
  assert.equal(Math.max(...s.series.s), 50);
  assert.equal(s.series.s.length, s.time.length);
  const d = minMaxDecimate(t, y, 100);
  assert.ok(d.t.length <= 100 && Math.max(...d.y) === 50);
  b.append(Float64Array.of(1, 2), { v: [Float64Array.of(1, 2), Float64Array.of(3, 4)] });   // vetor: uma série por coluna
  assert.deepEqual(b.labels().sort(), ['s', 'v(1)', 'v(2)']);
});
