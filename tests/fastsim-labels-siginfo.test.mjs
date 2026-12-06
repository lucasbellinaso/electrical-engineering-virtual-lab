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

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssig-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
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

test('labels: from without goto, duplicate goto and a name used in two kinds are errors', () => {
  assert.throws(net([['F', 'from', 0, 0, { name: 'a' }]]), /from "a" sem goto/);
  assert.throws(net([['G1', 'goto', 0, 0, { name: 'a' }], ['G2', 'goto', 0, 100, { name: 'a' }]]), /mais de um goto/);
  assert.throws(net([['G1', 'goto', 0, 0, { name: 'a' }], ['N', 'net_label', 0, 100, { name: 'a' }]]), /tipos diferentes/);
  assert.doesNotThrow(net([['G1', 'goto', 0, 0, { name: 'a' }], ['F', 'from', 0, 100, { name: 'a' }]]));
});

test('runModel returns the dtype and width of each driven signal (editor wire colours)', async () => {
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 'x', simulation: { tStop: 0.001, dt: 1e-4 }, scripts: { init: '' },
    netlist: { components: [{ id: 'C', type: 'constant', params: { value: '[1 2]' }, ports: { y: 'a' } }, { id: 'P', type: 'probe', params: { name: 'p' }, ports: { u: 'a' } }] } }, {}, { loader });
  assert.equal(r.sigInfo['C.y'].width, 2);
  assert.equal(r.sigInfo['C.y'].dtype, 'real');
});
