// Fast Sim model files (experiments/fast-sim/model-file.js): what Save writes and what Open reads back.
// Saving an example and opening the file again must give the same model and the same diagram (ids, positions, wires, junctions, labels),
// with nothing re-placed or re-routed by the auto-layout; old .evlm files without wires and .json files still open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { createDocument, fromJSON } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { checkModel } from '../experiments/fast-sim/model-core.js';
import { modelFileText, readModelFile, saveFormat, isModelText, MODEL_EXTENSIONS } from '../experiments/fast-sim/model-file.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsfile-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const EX = new URL('../experiments/fast-sim/examples/', import.meta.url);
const exampleFiles = readdirSync(EX).filter((n) => /\.(json|evlm)$/.test(n)).sort();
const read = (n) => readFileSync(new URL(n, EX), 'utf8');
/** The model of an example file as the page opens it. */
function openExample(n) {
  const r = readModelFile(read(n), n);
  assert.equal(r.ok, true, `${n}: ${r.message}`);
  return r.model;
}
const byId = (list) => Object.fromEntries((list ?? []).map((x) => [x.id, x]));
/** Diagram as the editor loads it (defaults filled, current schema), keyed by id: order-free comparison of components, wires and junctions.
 *  The text names the external ports of a submodel `PORT_<name>` (docs/FAST-SIM-TEXT.md section 7), so port ids are compared under that name. */
function drawing(diagram, submodels) {
  if (!diagram) return null;
  const st = structuredClone(fromJSON(diagram, createFastsimRegistry(submodels ?? {})).state);
  const ids = new Map(st.components.filter((c) => c.type === 'port').map((c) => [c.id, `PORT_${c.params.name}`]));
  for (const c of st.components) c.id = ids.get(c.id) ?? c.id;
  for (const w of st.wires) for (const end of [w.from, w.to]) if (end?.componentId) end.componentId = ids.get(end.componentId) ?? end.componentId;
  return { components: byId(st.components), wires: byId(st.wires), junctions: byId(st.junctions) };
}
/** Everything but the diagram. Known, harmless differences of the text form: trailing line breaks of scripts, empty units of parameters. */
function content(m) {
  const { diagram, submodels, ...rest } = m;
  const scripts = Object.fromEntries(Object.entries(m.scripts ?? {}).map(([k, v]) => [k, String(v).trimEnd()]));
  const parameters = Object.fromEntries(Object.entries(m.parameters ?? {}).map(([k, p]) => [k, Object.fromEntries(Object.entries(p).filter(([f, v]) => !(f === 'unit' && v === '')))]));
  return { ...rest, scripts, parameters, submodels: Object.fromEntries(Object.entries(submodels ?? {}).map(([k, s]) => [k, content(s)])) };
}
function assertSameModel(back, m, label) {
  assert.deepEqual(content(back), content(m), `${label}: model`);
  assert.deepEqual(drawing(back.diagram, back.submodels), drawing(m.diagram, m.submodels), `${label}: diagram`);
  for (const [k, s] of Object.entries(m.submodels ?? {})) assert.deepEqual(drawing(back.submodels[k].diagram, back.submodels), drawing(s.diagram, m.submodels), `${label}: submodel ${k}`);
}

test('extensions and formats: .evlm is the default; a .json file stays JSON', () => {
  assert.equal(MODEL_EXTENSIONS[0], '.evlm');
  assert.equal(saveFormat(null), 'evlm');
  assert.equal(saveFormat('motor.evlm'), 'evlm');
  assert.equal(saveFormat('motor.eevl'), 'evlm');
  assert.equal(saveFormat('motor.JSON'), 'json');
  assert.ok(isModelText('% comment\nmodel m\nend\n', 'x'));
  assert.ok(isModelText('{}', 'old.eevl'));
  assert.ok(!isModelText('{"format":"eevl-fastsim-model"}', 'm.json'));
});

for (const n of exampleFiles) {
  test(`save and reopen gives back the same circuit: ${n}`, () => {
    const m = openExample(n);
    const f = modelFileText(m);
    assert.equal(f.format, 'evlm'); assert.equal(f.extension, '.evlm'); assert.match(f.name, /\.evlm$/);
    if (m.diagram?.wires?.length) assert.match(f.text, /^\s*wires\s*$/m, 'the saved file carries the wires section');
    const r = readModelFile(f.text, f.name);
    assert.equal(r.ok, true, r.message);
    assert.equal(r.kind, 'text');
    assert.equal(r.restored, true, `${n}: nothing placed or re-routed (${JSON.stringify(r.layout)})`);
    assert.deepEqual(r.layoutWarnings, []);
    assertSameModel(r.model, m, n);
    // the file of the reopened model opens to the same model again, and from then on the text no longer changes
    const f2 = modelFileText(r.model, f.name), r2 = readModelFile(f2.text, f.name);
    assertSameModel(r2.model, m, `${n} (2nd)`);
    assert.equal(modelFileText(r2.model, f.name).text, f2.text, `${n}: stable after one round`);
  });
}

test('a .json file saved over keeps the JSON format and reopens identical', () => {
  const m = checkModel(JSON.parse(read('buck-submodel.json'))).model;
  const f = modelFileText(m, 'buck.json');
  assert.equal(f.name, 'buck.json'); assert.equal(f.format, 'json'); assert.equal(f.mime, 'application/json');
  const r = readModelFile(f.text, f.name);
  assert.equal(r.ok, true); assert.equal(r.kind, 'json');
  assert.deepEqual(r.model, m);
});

test('older .evlm files without wires still open: the diagram is drawn by the auto-layout', () => {
  const m = openExample('dab-battery.json');
  const noWires = readModelFile(modelFileText(m).text.replace(/^ {2}wires\n[\s\S]*?^ {2}end\n/m, ''), 'old.evlm');
  assert.equal(noWires.ok, true, noWires.message);
  assert.equal(noWires.restored, false);
  assert.ok(noWires.layout.netsRouted > 0);
  // same components in the same places; only the wires are new
  const a = drawing(noWires.model.diagram), b = drawing(m.diagram);
  const reg = createFastsimRegistry(), placed = Object.entries(b.components).filter(([, c]) => c.type !== 'ground' && !reg.getType(c.type).netLabel);
  assert.ok(placed.length > 10);
  for (const [id, c] of placed) assert.deepEqual(a.components[id]?.position, c.position, id);
});

test('reopened file simulates exactly like the model that was saved', async () => {
  const m = openExample('buck-submodel.json');
  m.simulation.tStop = 0.002;
  const back = readModelFile(modelFileText(m).text, 'buck.evlm').model;
  const [ra, rb] = await Promise.all([runModel(m, {}, { loader }), runModel(back, {}, { loader })]);
  assert.equal(ra.t.length, rb.t.length);
  for (const k of ['vo', 'iL', 'duty']) assert.deepEqual(Array.from(rb.signals[k]), Array.from(ra.signals[k]), k);
});

test('probes, drawings and notes survive the file', () => {
  const m = openExample('rl-pi.evlm');
  const pin = m.diagram.components.find((c) => c.type === 'resistor');
  m.probes = [{ net: `${pin.id}.p`, name: 'va' }, { net: `${pin.id}.n`, name: 'vb', vars: ['v'] }];
  const reg = createFastsimRegistry(), doc = createDocument({ registry: reg, domain: 'fastsim' }), stack = createCommandStack(doc);
  stack.applyState(fromJSON(m.diagram, reg).state, 'load');
  stack.addComponent({ type: 'note', position: { x: 40, y: -80 }, params: { text: 'Teste: "50%"\n$\\frac{1}{2}$' } });
  stack.addComponent({ type: 'drawing', position: { x: 300, y: -60 }, params: { kind: 'box', behind: true, fill: '#aabbcc' } });
  const note = doc.state.components.find((c) => c.type === 'note').id, box = doc.state.components.find((c) => c.type === 'drawing').id;
  m.diagram = doc.toJSON();
  const fixed = checkModel(JSON.parse(JSON.stringify(m))).model;
  const r = readModelFile(modelFileText(fixed).text, 'rl.evlm');
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.model.probes, fixed.probes);
  for (const id of [note, box]) assert.deepEqual(drawing(r.model.diagram).components[id], drawing(fixed.diagram).components[id], id);
  assertSameModel(r.model, fixed, 'rl-pi + probes + drawings');
});

test('broken files are refused with a readable reason', () => {
  const bad = readModelFile('model m\n  netlist\n    R1 = resitor(p=a, n=b)\n  end\nend\n', 'bad.evlm');
  assert.equal(bad.ok, false); assert.equal(bad.kind, 'text');
  assert.equal(bad.errors[0].line, 3);
  const json = readModelFile('{"format": "other"}', 'x.json');
  assert.equal(json.ok, false); assert.equal(json.kind, 'json'); assert.match(json.message, /format/);
  assert.equal(readModelFile('{', 'x.json').ok, false);
  const big = readModelFile('x'.repeat(24 * 1024 * 1024 + 1), 'big.evlm');
  assert.equal(big.ok, false); assert.equal(big.tooBig, true);
});
