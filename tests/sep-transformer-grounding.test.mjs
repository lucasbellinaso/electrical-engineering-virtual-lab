// Y aterrado / Y não aterrado por enrolamento do transformador trifásico (`grounding1..3`: pin | solid | open): portas, símbolo e comportamento EMT.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {C, makeLoader} from './helpers/harness.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-gnd-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ports = (params) => componentPorts(reg, {type: 'transformer3ph', params: {windings: '2', conn1: 'Y', conn2: 'Y', ...params}}).map((p) => p.id).sort();

test('portas: neutro só no modo pin; aterrado e isolado não têm pino; triângulo nunca', () => {
  assert.deepEqual(ports({}), ['A', 'B', 'C', 'N', 'a', 'b', 'c', 'n']);                                     // padrão = como antes
  assert.deepEqual(ports({grounding1: 'solid'}), ['A', 'B', 'C', 'a', 'b', 'c', 'n']);
  assert.deepEqual(ports({grounding2: 'open'}), ['A', 'B', 'C', 'N', 'a', 'b', 'c']);
  assert.deepEqual(ports({conn1: 'D', grounding1: 'pin'}), ['A', 'B', 'C', 'a', 'b', 'c', 'n']);
  assert.deepEqual(ports({view: 'uni', grounding1: 'solid'}), ['H', 'X', 'Xn']);
  assert.deepEqual(ports({view: 'uni', grounding2: 'open'}), ['H', 'Hn', 'X']);
  assert.deepEqual(ports({view: 'uni', windings: '3', conn3: 'Y', grounding3: 'solid'}), ['H', 'Hn', 'T', 'X', 'Xn']);
});

// Yg-Yg com carga só na fase a: com o neutro do secundário aterrado a corrente fecha pela terra; isolado, não há retorno
const run = (g2, load = 'a') => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '100', f: '50'}),
    C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', a: 'a', b: 'b', c: 'c', ...(g2 === 'pin-0' ? {n: '0'} : {})},
      {conn1: 'Y', conn2: 'Y', grounding1: 'solid', grounding2: g2 === 'pin-0' ? 'pin' : g2, n1: '2', n2: '1'}),
    C('R', 'resistor', {p: load, n: '0'}, {R: '100'}),
    C('VM', 'voltmeter', {p: load, v: 's'}, {grounded: '1'}),
    C('P', 'probe', {u: 's'}, {name: 'u'}),
  ]},
  simulation: {tStop: 0.02, dt: 1e-5, decimation: 1},
}, {}, {loader});
const peak = (y) => y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('EMT: secundário aterrado fecha o circuito pela terra; isolado não; pino ligado a 0 equivale a aterrado', async () => {
  const solid = await run('solid'), open = await run('open'), pin = await run('pin-0');
  assert.ok(Math.abs(peak(solid.signals.u) - 50) < 0.5, `solid ${peak(solid.signals.u)}`);
  assert.ok(peak(open.signals.u) < 0.5, `open ${peak(open.signals.u)}`);
  assert.ok(Math.abs(peak(pin.signals.u) - peak(solid.signals.u)) < 1e-6);
});

import {deriveNameplate} from '../assets/js/editor/transformer-nameplate.js';
test('placa: o aterramento do neutro (só em Y) e a ligação passam como escolhas do modelo', () => {
  const base = {Snom: 10e6, Vn1: 69000, Vn2: 13800, zpu: 0.08};
  const r = deriveNameplate({...base, conn1: 'D', conn2: 'Y', grounding1: 'solid', grounding2: 'solid'});
  assert.ok(r.ok); assert.equal(r.choices.grounding2, 'solid'); assert.equal(r.choices.grounding1, undefined); assert.equal(r.choices.conn1, 'D');
  assert.equal(deriveNameplate({...base, conn1: 'Y', conn2: 'Y'}).choices.grounding1, undefined);
  assert.deepEqual(deriveNameplate({...base, grounding2: 'x'}), {ok: false, code: 'nameplate-invalid', field: 'grounding2'});
});
