import test from 'node:test';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { fromJSON } from '../assets/js/editor/document.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssig-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const reg = createFastsimRegistry();
function diagram(comps) {
  const cs = comps.map(([id, type, x, y, params = {}]) => {
    const d = reg.getType(type);
    return { id, type, domainId: d.domainId, position: { x, y }, rotation: 0, mirror: false, params: { ...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...params } };
  });
  return fromJSON({ format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires: [], meta: {}, counters: { component: {}, wire: 0, junction: 0 } }, reg).toJSON();
}
const net = (comps) => () => toNetlist({ diagram: diagram(comps) });

test('runModel returns the dtype and width of each driven signal (editor wire colours)', async () => {
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: { tStop: 0.001, dt: 1e-4 }, scripts: { init: '' },
    netlist: { components: [{ id: 'C', type: 'constant', params: { value: '[1 2]' }, ports: { y: 'a' } }, { id: 'P', type: 'probe', params: { name: 'p' }, ports: { u: 'a' } }] } }, {}, { loader });
  assert.equal(r.sigInfo['C.y'].width, 2);
  assert.equal(r.sigInfo['C.y'].dtype, 'real');
});

test('measure option: V_<id> and I_<id> of a component (first to second terminal), meters stay hidden', async () => {
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: { tStop: 1e-3, dt: 1e-6 }, scripts: { init: '' },
    netlist: { components: [{ id: 'V1', type: 'vdc', params: { V: '10' }, ports: { p: 'a', n: '0' } }, { id: 'R1', type: 'resistor', params: { R: '100', measure: 'vi' }, ports: { p: 'a', n: 'b' } },
      { id: 'R2', type: 'resistor', params: { R: '100' }, ports: { p: 'b', n: '0' } }, { id: 'G', type: 'ground', params: {}, ports: { p: '0' } }] } }, {}, { loader });
  const last = (v) => v[v.length - 1];
  assert.ok(Math.abs(last(r.signals.V_R1) - 5) < 1e-9);
  assert.ok(Math.abs(last(r.signals.I_R1) - 0.05) < 1e-9);
  assert.deepEqual(Object.keys(r.signals).filter((k) => k.startsWith('__m')), []);
});

test('sum over=elements adds the elements of one vector input (sign applies to the result)', async () => {
  const mk = (signs) => ({ format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: { tStop: 1e-3, dt: 1e-4 }, scripts: { init: '' },
    netlist: { components: [{ id: 'C', type: 'constant', params: { value: '[1 2 3]' }, ports: { y: 'a' } }, { id: 'S', type: 'sum', params: { signs, over: 'elements' }, ports: { u1: 'a', y: 'b' } }, { id: 'P', type: 'probe', params: { name: 'p' }, ports: { u: 'b' } }] } });
  const r = await runModel(mk('+'), {}, { loader });
  assert.equal(r.signals.p[r.signals.p.length - 1], 6);
  const q = await runModel(mk('-'), {}, { loader });
  assert.equal(q.signals.p[q.signals.p.length - 1], -6);
});

test('continuous (scope) mode: no end time, only live chunks leave, the driver stops it between slices', async () => {
  const chunks = [];
  let slices = 0;
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: { tStop: 1, dt: 1e-4, decimation: 1 }, scripts: { init: '' },
    netlist: { components: [{ id: 'R', type: 'ramp', params: { slope: 1 }, ports: { y: 'a' } }, { id: 'P', type: 'probe', params: { name: 'p' }, ports: { u: 'a' } }] } }, {},
  { loader, continuous: true, yieldMs: 1, chunkSignals: ['p'], chunkMs: 0, onChunk: (c) => chunks.push(c), onYield: async () => { if (++slices > 3) throw Object.assign(new Error('stop'), { code: 'STOP' }); } }).catch((e) => e);
  assert.equal(r.code, 'STOP');
  assert.ok(slices > 3);
  const n = chunks.reduce((a, c) => a + c.t.length, 0);
  assert.ok(n > 0 && chunks.every((c) => c.t.length <= 2048), 'chunks are bounded by the buffer');
  assert.ok(chunks.at(-1).t.at(-1) > 0, 'time advances past the first rows');
});

test('AC sweep: first-order lag 1/(s+1) has -3 dB and -45° at 1/(2π) Hz; DC sweep reads the last value per point', async () => {
  const { runAcSweep, runDcSweep } = await import('../assets/js/fastsim/analysis.js');
  const model = { format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: { tStop: 1, dt: 1e-3, decimation: 1 }, scripts: { init: '' }, parameters: { k: 1 },
    netlist: { components: [{ id: 'R', type: 'constant', params: { value: '0' }, ports: { y: 'r' } }, { id: 'G', type: 'tf', params: { num: '[1]', den: '[1 1]' }, ports: { u: 'r', y: 'y' } },
      { id: 'K', type: 'gain', params: { K: 'k' }, ports: { u: 'y', y: 'z' } }, { id: 'P', type: 'probe', params: { name: 'y' }, ports: { u: 'y' } }, { id: 'Q', type: 'probe', params: { name: 'z' }, ports: { u: 'z' } }] } };
  const run = (m, p, extra) => runModel(m, p, { loader, ...extra });
  const f0 = 1 / (2 * Math.PI);
  const ac = await runAcSweep(model, { input: 'R.y', amp: 1, out: ['y'], fstart: f0, fstop: f0 * 10, points: 2, settle: 8, measure: 4 }, { run });
  assert.ok(Math.abs(ac.magnitudeDb.y[0] + 3.0103) < 0.15, `mag ${ac.magnitudeDb.y[0]}`);
  assert.ok(Math.abs(ac.phaseDeg.y[0] + 45) < 2, `phase ${ac.phaseDeg.y[0]}`);
  assert.ok(ac.magnitudeDb.y[1] < -19 && ac.magnitudeDb.y[1] > -21, `decade ${ac.magnitudeDb.y[1]}`);
  await assert.rejects(() => runAcSweep(model, { input: 'nope', amp: 1, out: ['y'], fstart: 1, fstop: 2, points: 1 }, { run }), /Componente\.porta/);
  const dc = await runDcSweep({ ...model, simulation: { tStop: 0.05, dt: 1e-3, decimation: 1 } }, { param: 'k', start: 1, stop: 3, points: 3, out: ['z'] }, { run });
  assert.deepEqual(dc.x, [1, 2, 3]);
  assert.deepEqual(dc.series.z, [0, 0, 0]);
});

test('análise por período pedida nos medidores usa o nome do medidor', async () => {
  const model = {format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: {tStop: 1e-3, dt: 1e-4, switchingEvents: true},
    netlist: {components: [
      {id: 'V1', type: 'vdc', params: {V: '10'}, ports: {p: 'a', n: '0'}},
      {id: 'R1', type: 'resistor', params: {R: '100'}, ports: {p: 'a', n: 'b'}},
      {id: 'VM1', type: 'voltmeter', params: {analysisMean: true, analysisPeriod: '5e-4'}, ports: {p: 'a', n: 'b', v: 'vm1'}},
      {id: 'AM1', type: 'ammeter', params: {analysisMean: true, analysisPeriod: '5e-4'}, ports: {p: 'b', n: 'c', i: 'am1'}},
      {id: 'R2', type: 'resistor', params: {R: '100'}, ports: {p: 'c', n: '0'}}
    ]}};
  const r = await runModel(model, {}, {loader});
  assert.ok(Math.abs(r.signals.analysis_VM1_mean[0] - 5) < 1e-9);
  assert.ok(Math.abs(r.signals.analysis_AM1_mean[0] - 0.05) < 1e-9);
  assert.ok(!Object.keys(r.signals).some(n => n.startsWith('analysis___m')));
});
