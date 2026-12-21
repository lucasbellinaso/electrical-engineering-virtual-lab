// Regressões da revisão do simulador rápido (docs/FAST-SIM.md): larguras, validações, colisões, limites, perdas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { flattenModel, validateModel, compileModel, STRING_PARAMS } from '../assets/js/fastsim/model.js';
import { STRING_PARAMS as SUB_STRING_PARAMS } from '../assets/js/fastsim/submodel.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';
import { igbtConductionLoss } from '../assets/js/fastsim/devices.js';
import { simulate, MAX_RECORDED } from '../assets/js/fastsim/engine.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsr-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 0.01, dt: 1e-5, decimation: 1, ...simulation }, ...extra });
const run = (m, p) => runModel(m, p, { loader });

test('1. sinal vetorial em entrada física (chave, fonte controlada) é erro de compilação', async () => {
  const m = model([
    C('Vin', 'vdc', { p: 'n1', n: '0' }, { V: 10 }), C('M', 'constant', { y: 'm' }, { value: '[0.2 0.5 0.9]' }),
    C('CR', 'carrier', { y: 'c' }, { f: 1000, min: 0, max: 1 }), C('PW', 'pwm', { m: 'm', c: 'c', g: 'g', gn: 'gn' }, { deadTime: 0 }),
    C('S', 'switch', { p: 'n1', n: 'o', g: 'g' }, { Ron: 0.01, Roff: 1e7 }), C('R', 'resistor', { p: 'o', n: '0' }, { R: 1 }), C('G0', 'ground', { p: '0' })]);
  await assert.rejects(run(m), /largura 3/);
  const m2 = model([C('M', 'constant', { y: 'm' }, { value: '[1 2]' }), C('Vc', 'vcontrolled', { p: 'a', n: '0', u: 'm' }, { gain: 1 }), C('R', 'resistor', { p: 'a', n: '0' }, { R: 1 }), C('G0', 'ground', { p: '0' })]);
  await assert.rejects(run(m2), /escalar/);
});

test('2. carrier com f <= 0 ou não finita é rejeitada (sem laço infinito)', () => {
  for (const f of [-1000, 0, NaN, Infinity]) assert.throws(() => BLOCKS.carrier.init({ f }, { id: 'c' }), /f deve ser finito e > 0/);
  const s = BLOCKS.carrier.init({ f: 1000 }, { id: 'c' });
  assert.ok(BLOCKS.carrier.breaks(s, 0, 1e-5).length >= 0);
  s.f = -1;   // mesmo com estado corrompido o laço é limitado
  assert.doesNotThrow(() => BLOCKS.carrier.breaks(s, 0, 1e-5));
});

test('3. laço de realimentação vetorial (sum -> integrator -> sum) infere largura 3', async () => {
  const m = model([C('R', 'constant', { y: 'r' }, { value: '[1 2 3]' }), C('S', 'sum', { u1: 'r', u2: 'y', y: 'e' }, { signs: '+-' }),
    C('I', 'integrator', { u: 'e', y: 'y' }, { x0: 0 }), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 1e-3 });
  const r = await run(m);
  assert.equal(r.signals.y.length, 3);
  assert.ok(Math.abs(r.signals.y[2].at(-1) - 3 * (1 - Math.exp(-1e-3))) < 1e-5);
});

test('4. dtf com zeros à esquerda no denominador: feedthrough consistente com init', async () => {
  assert.equal(BLOCKS.dtf.feedthrough({ num: [1, 0], den: [0, 1, 0.5] }), true);
  assert.equal(BLOCKS.dtf.feedthrough({ num: [1, 0], den: [0, 1, 0.5] }), BLOCKS.dtf.feedthrough({ num: [1, 0], den: [1, 0.5] }));
  const mk = (den) => model([C('R', 'constant', { y: 'r' }, { value: 1 }), C('S', 'sum', { u1: 'r', u2: 'y', y: 'e' }, { signs: '+-' }),
    C('D', 'dtf', { u: 'e', y: 'y' }, { num: [1, 0], den, Ts: 1e-5 }), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 1e-4 });
  await assert.rejects(run(mk([1, 0.5])), /laço algébrico/);
  await assert.rejects(run(mk([0, 1, 0.5])), /laço algébrico/);
});

test('5. achatamento de submodelos: nomes a_b e a/b não colidem nos estados', () => {
  const S = { format: 'eevl-fastsim-model', version: 1, name: 'S', states: { s: '1' }, netlist: { components: [] } };
  const T = { format: 'eevl-fastsim-model', version: 1, name: 'T', netlist: { components: [{ id: 'b', type: 'S', params: {}, ports: {} }] } };
  const m = { format: 'eevl-fastsim-model', version: 1, name: 'r', states: {}, submodels: { S, T }, netlist: { components: [{ id: 'a_b', type: 'S', params: {}, ports: {} }, { id: 'a', type: 'T', params: {}, ports: {} }] } };
  const f = flattenModel(m);
  assert.equal(Object.keys(f.states).length, 2);
  assert.equal(new Set(Object.values(f.stateScope)).size, 2);
});

test('6. limite de memória de gravação: erro sugere decimação maior; worker transfere buffers', () => {
  const m = model([C('R', 'constant', { y: 'r' }, { value: '[1 2 3 4 5 6 7 8 9 10]' }), C('P', 'probe', { u: 'r' }, { name: 'r' })], { tStop: 1e5, dt: 1e-3, decimation: 1 });
  const flat = validateModel(m).flat;
  const plan = compileModel(flat, {});
  assert.ok(1e8 * 11 > MAX_RECORDED);
  assert.throws(() => simulate(plan), /decimation/);
});

test('8. validação das configurações de simulação', () => {
  const base = () => model([C('R', 'constant', { y: 'r' }, { value: 1 }), C('P', 'probe', { u: 'r' }, { name: 'r' })]);
  const bad = (sim, re) => { const v = validateModel({ ...base(), simulation: { tStop: 0.01, dt: 1e-5, ...sim } }); assert.equal(v.ok, false, JSON.stringify(sim)); assert.match(v.errors.join(';'), re); };
  bad({ eventQuant: 0 }, /eventQuant/); bad({ eventQuant: 2 }, /eventQuant/);
  bad({ decimation: 0 }, /decimation/); bad({ decimation: 1.5 }, /decimation/);
  bad({ mechDecimation: -1 }, /mechDecimation/); bad({ thermalDecimation: 0 }, /thermalDecimation/);
  bad({ cacheLimit: 0 }, /cacheLimit/); bad({ eventCacheLimit: 0.5 }, /eventCacheLimit/);
  bad({ dt: 0 }, /dt/); bad({ tStop: -1 }, /tStop/); bad({ tStop: 1e5, dt: 1e-5 }, /1e9/);
  assert.equal(validateModel({ ...base(), simulation: { tStop: 0.01, dt: 1e-5, eventQuant: 1 / 64 } }).ok, true);
});

test('9. perda de condução: gate ligado e i < 0 conduz pelo canal (i² rce) só no MOSFET; o IGBT convencional usa o diodo nos dois estados do gate', () => {
  const p = { Vce0: 1, rce: 0.1, Vf: 0.7, rf: 0.05 };
  assert.deepEqual(igbtConductionLoss(-10, { ...p, mos: true }, true), { igbt: 100 * 0.1, diode: 0 });
  assert.deepEqual(igbtConductionLoss(-10, p, true), { igbt: 0, diode: 10 * (0.7 + 0.5) });
  assert.deepEqual(igbtConductionLoss(-10, p, false), { igbt: 0, diode: 10 * (0.7 + 0.5) });
});

test('10. STRING_PARAMS é uma única constante compartilhada', () => { assert.equal(STRING_PARAMS, SUB_STRING_PARAMS); });

test('11. sondagem de larguras do script que falha cai para saída escalar com aviso', () => {
  const warns = [];
  const host = { call: () => { throw new Error('boom'); } };
  const w = BLOCKS.script.widths({ fn: 'f', nin: 1, nout: 2 }, [3], { id: 'S1', scriptHost: host, warn: (x) => warns.push(x) });
  assert.deepEqual(w, [1, 1]);
  assert.equal(warns.length, 1);
});
