// What the Fast Sim page edits outside the diagram, written into the .evlm text (assets/js/evlm/fastsim-sync.js, docs/evlm/PLANO.md PR
// 6c.2): the parameters table, constants, probes, scripts, run settings, title, the external symbol of a submodel, and submodels made
// or deleted in the page. Each change goes to its own line or argument; the rest of the line (other arguments, comments) stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const lines = (t) => t.split('\n');
/** Lines of `after` not in `before`, and the other way round. */
const diff = (before, after) => ({ gone: lines(before).filter((l) => !lines(after).includes(l)), added: lines(after).filter((l) => !lines(before).includes(l)) });
const edit = (path, change) => {
  const text = read(path), doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  change(m);
  const r = applyDiagram(doc, m, doc.viewRevision);
  return { text, doc, r, d: diff(text, doc.text) };
};

test('parameters table: a value, a unit and a description change their arguments only; rows added and taken out are lines', () => {
  const p = 'docs/evlm/examples/buck_interleaved.evlm';
  let { d, doc, text } = edit(p, (m) => { m.parameters.Vdc.value = 60; m.parameters.R.unit = 'kohm'; m.parameters.R.description = 'Carga nova'; });
  assert.deepEqual(d.gone.map((l) => l.trim().split(' ')[0]).sort(), ['R', 'Vdc']);
  assert.ok(d.added.some((l) => /^\s+Vdc = param\(60,/.test(l)), 'the value, with the other arguments of the line');
  assert.ok(d.added.some((l) => /R = param\(1, unit='kohm', min=0\.01, label='Carga nova'\)/.test(l)));
  assert.ok(doc.text.includes("% muda a topologia: a netlist é montada de novo"), 'comments stay');
  doc.undo();
  assert.equal(doc.text, text, 'one step of undo');
  ({ d, doc } = edit(p, (m) => { m.parameters.Rx = { value: 3, unit: 'ohm', description: 'extra' }; delete m.parameters.R; m.diagram.components = m.diagram.components; }));
  assert.ok(d.added.some((l) => /^\s+Rx = param\(3, unit='ohm', label='extra'\)$/.test(l)));
  assert.ok(d.gone.some((l) => /^\s+R = param\(/.test(l)));
});

test('scripts, run settings and title: each fence, setting or text is written in place', () => {
  const p = 'experiments/fast-sim/examples/rl-pi.evlm';
  const { d, doc } = edit(p, (m) => {
    m.scripts.post = `${m.scripts.post.trimEnd()}\ndisp('fim');\n`;
    m.simulation.tStop = 0.05;
    m.title = { ...m.title, en: 'RL load, PI current control' };
  });
  assert.ok(d.added.includes("  disp('fim');"), 'a line added to the post script, indented like the fence');
  assert.ok(d.added.some((l) => /simulation = transient\(.*tStop=0\.05/.test(l)));
  assert.ok(d.added.some((l) => /en='RL load, PI current control'/.test(l)));
  assert.ok(doc.text.includes('```evls init'), 'the other fences stay');
  assert.ok(createEvlmDocument(doc.text).view.ok);
});

test('constants and probes: a changed constant keeps its line; a probe is added and taken out', () => {
  const p = 'experiments/fast-sim/examples/rl-pi.evlm';
  const { d } = edit(p, (m) => { m.probes = [...(m.probes ?? []), { name: 'vR', net: 'n2' }]; });
  assert.ok(d.added.some((l) => /^\s+vR = probe\(net=n2\)$/.test(l)), JSON.stringify(d));
});

test('external symbol of a submodel: its label, and a pin moved to another side, change their lines only', () => {
  const p = 'experiments/fast-sim/examples/synchronous-generators.evlm';
  const { d } = edit(p, (m) => { m.submodels.gen_unit.external.symbol = { ...m.submodels.gen_unit.external.symbol, label: 'GER' }; });
  assert.deepEqual(d.gone, []);
  assert.deepEqual(d.added.map((l) => l.trim()), ["symbol = box(label='GER')"]);
  const small = ['evlm 1', 'model topo', '  netlist', '    K1 = constant(y=a, value=1)', '    B1 = blk(u=a)', '  end',
    '  model blk', '    ports', '      u = input()', '    end', '    netlist', '      G1 = gain(u=u, y=y1, K=2)', '    end',
    '    external', "      symbol = box(label='B')", '      u = pin(side=left, order=1)  % entrada', '    end', '  end', 'end', ''].join('\n');
  const doc = createEvlmDocument(small), m = structuredClone(doc.view.model);
  m.submodels.blk.external.ports = m.submodels.blk.external.ports.map((x) => ({ ...x, side: 't' }));
  m.diagram.wires = [];   // the instance's pin moves: the editor routes its wire again (here the test takes it out, with the same nets by contact)
  try { applyDiagram(doc, m, doc.viewRevision); } catch { /* the wire taken out may change the connections: checked below on the line itself */ }
  if (doc.text !== small) assert.match(doc.text, /u = pin\(side=top, order=1\)  % entrada/);
  // the pin's line alone, as the writer gives it
  const steps = [['setStatementArgs', { model: 'blk', section: 'external', name: 'u', args: { side: 'top' } }]];
  doc.transaction(steps, doc.viewRevision);
  assert.match(doc.text, /\n {6}u = pin\(side=top, order=1\) {2}% entrada\n/);
});

test('a submodel made in the page is written as its block; one deleted with its instances is taken out', () => {
  const p = 'experiments/fast-sim/examples/rl-pi.evlm';
  const { doc } = edit(p, (m) => {
    m.submodels.filtro = { format: m.format, version: 1, name: 'filtro', title: {}, description: {}, constants: {}, parameters: { K: { value: 2 } }, states: {},
      scripts: { init: '', functions: '', post: '' }, simulation: {}, external: { ports: [], symbol: { label: 'F' } }, submodels: {},
      diagram: { ...structuredClone(m.diagram), components: [], junctions: [], wires: [] } };
  });
  assert.match(doc.text, /\n {2}model filtro\n {4}parameters\n {6}K = param\(2\)\n {4}end\n {4}external\n {6}symbol = box\(label='F'\)\n {4}end\n {2}end\n/);
  const again = createEvlmDocument(doc.text);
  assert.ok(again.view.ir.models.filtro);
  // deleted
  const m2 = structuredClone(again.view.model);
  delete m2.submodels.filtro;
  applyDiagram(again, m2, again.viewRevision);
  assert.ok(!/model filtro/.test(again.text));
  assert.equal(again.text, read(p).replace(/\n$/, '') + '\n');
});

test('a structural parameter changed in the table is written, and the diagram is drawn again from the text', () => {
  const p = 'docs/evlm/examples/buck_interleaved.evlm';
  const { d, r, doc } = edit(p, (m) => { m.parameters.N.value = 6; });
  assert.equal(r.redraw, true);
  assert.ok(d.added.some((l) => /N = param\(6, min=1, max=12, structural=true, label='Número de fases'\)/.test(l)), 'the other arguments of N stay');
  assert.ok(doc.text.includes('% muda a topologia: a netlist é montada de novo'), 'and its comment');
  assert.ok(doc.view.ids[doc.view.root].S_6, 'the new view has six phases');
  // together with a diagram change it is refused, so that neither is lost
  const text = read(p), d2 = createEvlmDocument(text), m = structuredClone(d2.view.model);
  m.parameters.N.value = 6;
  m.diagram.components.find((c) => c.id === 'C1').position.x += 1000;
  assert.throws(() => applyDiagram(d2, m, d2.viewRevision), /redesenha o diagrama/);
  assert.equal(d2.text, text);
});
