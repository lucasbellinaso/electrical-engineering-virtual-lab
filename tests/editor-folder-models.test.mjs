import test from 'node:test';
import assert from 'node:assert/strict';
import {assignModelText, validateModelSelection, insertModelText, folderCatalog} from '../experiments/circuit-editor/folder-core.js';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, FOLDER_MODEL, usesFolderModel} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {expandNetlistText} from '../assets/js/circuits/netlist-expand.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';

const files = {'q/parts.lib': '.model QX NPN(IS=2e-14 BF=250)\n.model QP PNP(IS=3e-14 BF=80)\n.model MX NMOS(VTO=1.5 KP=3e-5)\n'};
const reg = createRegistry([analogDomain]);
const comp = (graph, id) => graph.state.components.find((c) => c.id === id);

test('FOLDER_MODEL: one entry per diode, BJT and MOSFET type, with the model kind they accept', () => {
  assert.deepEqual(Object.values(FOLDER_MODEL).map((f) => f.kind).sort(), ['D', 'NMOS', 'NPN', 'PMOS', 'PNP']);
  assert.equal(usesFolderModel('npn_bipolar_transistor', {bjtModel: 'folder-bjt'}), true);
  assert.equal(usesFolderModel('npn_bipolar_transistor', {bjtModel: 'ebers-moll'}), false);
  assert.equal(usesFolderModel('resistor', {}), false);
});

test('BJT with a model of the folder: card + include + @params; the values come from the file and the level survives the round trip', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), stack = createCommandStack(doc);
  const id = stack.addComponent({type: 'npn_bipolar_transistor', position: {x: 0, y: 0}});
  stack.transaction('folder', (s) => { s.setParam(id, 'libraryFile', 'parts.lib'); s.setParam(id, 'libraryModel', 'QX'); s.setParam(id, 'bjtModel', 'folder-bjt'); });
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, new RegExp(`^${id} \\S+ \\S+ \\S+ QX$`, 'm'));
  assert.match(text, /\.include "parts\.lib"/);
  assert.match(text, new RegExp(`\\* @params ${id} bjtModel=folder-bjt libraryFile=parts\\.lib libraryModel=QX`));
  assert.doesNotMatch(text, new RegExp(`${id}_m`));
  const g = parseNetlistText(text, {files});
  assert.equal(g.ok, true, JSON.stringify(g.diagnostics));
  const q = comp(g, id);
  assert.deepEqual([q.params.bjtModel, q.params.libraryFile, q.params.libraryModel, q.params.is, q.params.bf], ['folder-bjt', 'parts.lib', 'QX', 2e-14, 250]);
  assert.equal(g.diagnostics.some((d) => d.severity === 'error' || d.code === 'stale-library-reference'), false);
  // second round trip: same text
  const doc2 = fromJSON({format: FORMAT, ...g.state}, reg);
  assert.equal(buildNetlist(doc2, {layout: true}).text.split('\n').filter((l) => /@params/.test(l)).join('\n'), text.split('\n').filter((l) => /@params/.test(l)).join('\n'));
});

test('MOSFET with a model of the folder keeps W and L on the card', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), stack = createCommandStack(doc);
  const id = stack.addComponent({type: 'n_channel_e_mosfet_transistor', position: {x: 0, y: 0}, params: {w: 50e-6, l: 3e-6}});
  stack.transaction('folder', (s) => { s.setParam(id, 'libraryFile', 'parts.lib'); s.setParam(id, 'libraryModel', 'MX'); s.setParam(id, 'modelLevel', 'folder-mos'); });
  const text = buildNetlist(doc, {layout: true}).text;
  assert.match(text, new RegExp(`^${id} \\S+ \\S+ \\S+ \\S+ MX W=50u L=3u$`, 'm'));
  const g = parseNetlistText(text, {files});
  assert.equal(g.ok, true, JSON.stringify(g.diagnostics));
  const m = comp(g, id);
  assert.deepEqual([m.params.modelLevel, m.params.libraryModel, m.params.vto], ['folder-mos', 'MX', 1.5]);
  for (const [got, want] of [[m.params.kp, 3e-5], [m.params.w, 50e-6], [m.params.l, 3e-6]]) assert.ok(Math.abs(got - want) <= 1e-9 * want, `${got} vs ${want}`);
});

test('the circuit with the folder model solves like the one with a copy of the model', () => {
  const doc = createDocument({domain: 'analog', registry: reg}), stack = createCommandStack(doc);
  const base = 'bias\nV1 vcc 0 DC 10\nR1 vcc b 100k\nR2 vcc c 1k\nQ1 c b 0 QX\n.end\n';
  const withFolder = base.replace('.end', '.include "parts.lib"\n* @params Q1 bjtModel=folder-bjt libraryFile=parts.lib libraryModel=QX\n.end');
  const g = parseNetlistText(withFolder, {files});
  assert.equal(g.ok, true, JSON.stringify(g.diagnostics));
  const d = fromJSON({format: FORMAT, ...g.state}, reg);
  const out = expandNetlistText(buildNetlist(d, {analysis: 'op'}).text, {files});
  assert.deepEqual(out.diagnostics.filter((x) => x.severity === 'error'), []);
  const copy = base.replace('.end', '.model QX NPN(IS=2e-14 BF=250)\n.end');
  const a = solveNonlinearDC(out.text), b = solveNonlinearDC(copy);
  assert.ok(a.converged && b.converged);
  assert.ok(Math.abs(a.bjts[0].ic - b.bjts[0].ic) < 1e-12, `${a.bjts[0].ic} vs ${b.bjts[0].ic}`);
  void stack;
});

test('assign/validate a model to an existing D / Q / M card; the model type must match the part', () => {
  const text = 'c\nV1 a 0 5\nQ1 a b 0 old\nM1 a b 0 0 oldm W=10u L=1u\n.model old NPN(IS=1e-14)\n.model oldm NMOS(VTO=1 KP=2e-5)\n.end';
  const ok = validateModelSelection(text, 'Q1', {path: 'q/parts.lib', name: 'QX'}, files, 'NPN');
  assert.equal(ok.ok, true, JSON.stringify(ok.diagnostics));
  assert.match(ok.text, /^Q1 a b 0 QX$/m);
  const mos = validateModelSelection(text, 'M1', {path: 'q/parts.lib', name: 'MX'}, files, 'NMOS');
  assert.equal(mos.ok, true, JSON.stringify(mos.diagnostics));
  assert.match(mos.text, /^M1 a b 0 0 MX W=10u L=1u$/m);
  assert.equal(validateModelSelection(text, 'Q1', {path: 'q/parts.lib', name: 'QP'}, files, 'NPN').ok, false, 'a PNP model does not fit an NPN part');
  assert.equal(validateModelSelection(text, 'Q1', {path: 'q/parts.lib', name: 'MX'}, files, 'NPN').ok, false);
  assert.throws(() => assignModelText(text, 'Q9', {path: 'q/parts.lib', name: 'QX'}, files), /exactly one/);
});

test('editing the card by hand (another model) clears the stale folder reference of a BJT', () => {
  const text = 'c\nV1 a 0 5\nQ1 a b 0 other\n.model other NPN(IS=1f BF=90)\n.include "parts.lib"\n* @params Q1 bjtModel=folder-bjt libraryFile=parts.lib libraryModel=QX\n.end';
  const g = parseNetlistText(text, {files});
  assert.equal(g.ok, true, JSON.stringify(g.diagnostics));
  assert.ok(g.diagnostics.some((d) => d.code === 'stale-library-reference'));
  const q = comp(g, 'Q1');
  assert.deepEqual([q.params.libraryFile, q.params.bjtModel, q.params.is], ['', 'ebers-moll', 1e-15]);
});

test('inserting a model from the "Buscar na pasta" dialog yields a part that already uses the folder model', () => {
  for (const [name, type, level] of [['QX', 'npn_bipolar_transistor', 'folder-bjt'], ['MX', 'n_channel_e_mosfet_transistor', 'folder-mos']]) {
    const item = folderCatalog(files).find((i) => i.name === name);
    const {text, instance} = insertModelText('c\nV1 a 0 1\n.end', item, 'q/parts.lib');
    const g = parseNetlistText(text, {files});
    assert.equal(g.ok, true, JSON.stringify(g.diagnostics));
    const c = comp(g, instance);
    assert.equal(c.type, type);
    assert.equal(usesFolderModel(type, c.params), true, `${name}: ${level}`);
    assert.equal(c.params.libraryModel, name);
  }
});
