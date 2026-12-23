// Referência de terra interna da linha π (`grounding`: pin | solid): portas, desenho, desenhos antigos e equivalência com o pino `g` ligado à terra no EMT e no fluxo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {lineElements, portSpecs} from '../assets/js/fastsim/model.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {C, makeLoader} from './helpers/harness.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-line-gnd-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const abc = (net, s = '') => Object.fromEntries(['a', 'b', 'c'].map((k) => [k + s, net + k])), ids = (params) => componentPorts(reg, {type: 'line', params}).map((p) => p.id);
// capacitância grande e carga só na fase a: a corrente que volta pela terra não é desprezível
const LINE = {len: 80, R1: 0.1, L1: 1.2e-3, R0: 0.35, L0: 3.6e-3, C1: 2e-7, C0: 1e-7, sections: 2}, line = (p) => C('LN', 'line', {...abc('s'), ...abc('r', '2'), ...(p.grounding === 'solid' ? {} : {g: '0'})}, {...LINE, ...p});
const model = (components, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components}, ...extra});

test('portas: o pino de terra só existe no modelo π com `pin`, o padrão dos desenhos antigos', () => {
  assert.deepEqual(ids({}).at(-1), 'g'); assert.deepEqual(ids({view: 'uni'}), ['P', 'Q', 'G']);
  assert.deepEqual(ids({grounding: 'solid'}), ['a', 'b', 'c', 'a2', 'b2', 'c2']); assert.deepEqual(ids({view: 'uni', grounding: 'solid'}), ['P', 'Q']);
  assert.deepEqual(ids({view: 'uni', lineModel: 'series', grounding: 'pin'}), ['P', 'Q']);
  for (const p of [{}, {grounding: 'solid'}, {lineModel: 'series'}]) assert.deepEqual(portSpecs('line', p).map((q) => q.id), ids(p), JSON.stringify(p));
});

test('EMT: `solid` compila nos mesmos elementos do pino ligado à terra, e a solução é idêntica', async () => {
  const el = (p) => lineElements(line(p));
  assert.deepEqual(el({grounding: 'solid'}), el({})); assert.ok(el({grounding: 'solid'}).some((e) => e.kind === 'C' && e.b === '0'));
  const run = (p) => runModel(model([C('V', 'vsine3', {...abc('s'), n: '0'}, {Vll: 13800}), line(p), C('R', 'resistor', {p: 'ra', n: '0'}, {R: 60}),
    ...['a', 'b'].flatMap((k) => [C(`M${k}`, 'voltmeter', {p: `r${k}`, v: `v${k}`}, {grounded: 1}), C(`P${k}`, 'probe', {u: `v${k}`}, {name: `v${k}`})])], {simulation: {tStop: 0.03, dt: 1e-5, decimation: 5}}), {}, {loader});
  const pin = await run({}), solid = await run({grounding: 'solid'});
  for (const k of ['va', 'vb']) { assert.ok(Math.max(...pin.signals[k]) > 1000); assert.deepEqual([...solid.signals[k]], [...pin.signals[k]]); }
});

for (const representation of ['positive', 'abc', '012']) test(`fluxo ${representation}: \`solid\` igual ao pino ligado à terra`, async () => {
  const flow = async (p) => {
    const parts = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 200e6, xr: 10, z0z1: 2}), line(p), C('RB', 'resistor3ph', {...abc('r')}, {R: 150, connection: 'Y'}), ...(representation === 'positive' ? [] : [C('R', 'resistor', {p: 'ra', n: '0'}, {R: 60})])];
    const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((q) => q.id), Sbase: 10e6, representation, mode: 'steady', analysis: 'power-flow'});
    const r = await solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return r;
  };
  const pin = await flow({}), solid = await flow({grounding: 'solid'}), at = (r) => r.buses.find((b) => b.pins.includes('RB.a'));
  assert.equal(at(solid).V, at(pin).V); assert.deepEqual(at(solid).phases, at(pin).phases); assert.deepEqual(solid.totals, pin.totals);
  assert.ok(Math.abs(at(pin).V - 13800) > 1, 'o caso não é trivial');
});
