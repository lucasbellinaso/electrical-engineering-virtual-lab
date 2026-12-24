// Protected mode (docs/FAST-SIM.md): the guard of the command stack, what a lock lets change, `open=true` in the text and the note of a copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { createDocument } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeLoader } from './helpers/harness.mjs';
import { copyText, mayEditParam, mayEditSimulation, mayRemoveProbe, originText, publicationState } from '../experiments/fast-sim/protection.js';

const MODEL = `evlm 1\nmodel t\nparameters\nk = param(3, min=1, open=true)\nr = param(1)\nend\nnetlist\nG = ground(p=gnd)\nV = vdc(p=x, n=gnd, V=k)\nR1 = resistor(p=x, n=gnd, R=r)\nend\nprobes\nvx = probe(net=R1.p)\nend\nsimulation = transient(tStop=1e-4, dt=1e-5, open=true)\nend\n`;

test('a guarded stack refuses every change, undo and redo, and is as before without the guard', () => {
  const doc = createDocument({ registry: createFastSimRegistry({}) }), stack = createCommandStack(doc);
  const id = stack.addComponent({ type: 'resistor', position: { x: 0, y: 0 } });
  stack.setParam(id, 'R', '2'); stack.undo();
  const state = doc.state;
  stack.setGuard(() => 'protected model');
  assert.equal(stack.refusal, 'protected model');
  for (const f of [() => stack.setParam(id, 'R', '9'), () => stack.moveComponents([id], 10, 0), () => stack.removeComponent([id]), () => stack.addComponent({ type: 'resistor', position: { x: 50, y: 0 } }),
    () => stack.transaction('t', (s) => s.rotate([id], 90))]) assert.throws(f, (e) => e.code === 'protected');
  assert.equal(stack.undo(), false); assert.equal(stack.redo(), false);
  assert.equal(doc.state, state); assert.equal(stack.inTransaction, false);
  stack.setGuard(null);
  assert.equal(stack.refusal, null); assert.equal(stack.redo(), true); assert.equal(doc.getComponent(id).params.R, '2');
});

test('open=true is read, kept when the model is printed, and written or taken out one line at a time', async () => {
  const doc = createEvlmDocument(MODEL), m = doc.view.model;
  assert.equal(m.parameters.k.open, true); assert.equal(m.parameters.r.open, undefined); assert.equal(m.simulation.open, true);
  assert.match(printEvlmModel(m).text, /k = param\(3, min=1, open=true\)/); assert.match(printEvlmModel(m).text, /transient\(.*open=true\)/);
  const e = structuredClone(m); e.parameters.r.open = true; delete e.parameters.k.open; delete e.simulation.open;
  applyDiagram(doc, e, doc.view.viewRevision);
  assert.equal(doc.text, MODEL.replace('min=1, open=true', 'min=1').replace('r = param(1)', 'r = param(1, open=true)').replace('dt=1e-5, open=true', 'dt=1e-5'));
  const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-open-')));
  const run = (text) => runModel(createEvlmDocument(text).view.model, {}, { loader });
  assert.deepEqual((await run(MODEL)).signals, (await run(MODEL.replaceAll(', open=true', ''))).signals, 'it says who may change, not what is simulated');
});

test('what a lock lets change', () => {
  const m = createEvlmDocument(MODEL).view.model, lock = { kind: 'link', probes: ['vx'] };
  assert.deepEqual([mayEditParam(null, m, [], 'r'), mayEditParam(lock, m, [], 'k'), mayEditParam(lock, m, [], 'r'), mayEditParam(lock, m, ['sub'], 'k'), mayEditParam(lock, m, [], 'new')], [true, true, false, false, false]);
  assert.deepEqual([mayEditSimulation(null, {}), mayEditSimulation(lock, m), mayEditSimulation(lock, { simulation: {} })], [true, true, false]);
  assert.deepEqual([mayRemoveProbe(null, 'vx'), mayRemoveProbe(lock, 'vx'), mayRemoveProbe(lock, 'mine')], [true, false, true]);
});

test('the copy of a model from a link says where it came from and means the same', () => {
  const lock = { kind: 'link', origin: 'https://example.org/a.evlm', sha256: 'ab12' }, t = copyText(MODEL, lock, 'Copy of');
  assert.equal(t, MODEL.replace('evlm 1\n', 'evlm 1\n% Copy of https://example.org/a.evlm sha256=ab12\n'));
  assert.deepEqual(createEvlmDocument(t).view.model.parameters, createEvlmDocument(MODEL).view.model.parameters);
  assert.equal(copyText(MODEL, { ...lock, origin: 'https://example.org/a\nmodel x' }, 'Copy of').split('\n').length, MODEL.split('\n').length + 1, 'an address never adds lines of model');
  assert.equal(copyText(MODEL, { kind: 'example' }, 'Copy of'), MODEL);
});

test('the state against what was published: a scenario of the author is the original, and only a change of values may change the results', () => {
  const base = { values: { G: 10, R: 1, L: '1e-3' }, simulation: 's' }, lock = { kind: 'link', probes: ['vx'], base }, now = { values: base.values, simulation: 's', scenarios: [{ G: 4 }, { G: 7, L: 0.002 }], probes: ['vx'], analysis: false };
  const of = (x, l = lock) => publicationState(l, { ...now, ...x }), values = (v) => of({ values: { ...base.values, ...v } });
  assert.deepEqual([of({}), values({ L: 0.001 }), values({ G: 4 }), values({ G: 7, L: '2e-3' })], [['original'], ['original'], ['original'], ['original']]); assert.deepEqual([values({ G: 5 }), values({ G: 7 }), of({ simulation: 't' })], [['modified'], ['modified'], ['modified']]);
  assert.deepEqual([values({ R: 2 }), values({ G: 4, R: 2 }), values({ G: 7, L: '2e-3', R: 2 })], [['modified'], ['modified'], ['modified']], 'what no scenario sets, changed before or after a scenario is opened');
  assert.deepEqual(of({ values: { ...base.values, G: 5 }, probes: ['vx', 'meu'], analysis: true }), ['modified', 'probes', 'analysis']); assert.deepEqual(of({ probes: ['vx', 'meu'] }), ['probes']);
  const other = { values: { ...base.values, G: 5 } }; assert.deepEqual([of({}, null), of(other, { kind: 'own', probes: [] })], [[], []]); for (const x of [{}, other]) assert.deepEqual(of(x, { kind: 'link', probes: ['vx'] }), ['unknown'], 'a session kept from before has nothing to compare with');
  assert.deepEqual(of({ analysis: true }, { kind: 'link', probes: ['vx'] }), ['unknown', 'analysis']);
  assert.equal(originText([['Modelo', 'a\nb'], ['Autores', ''], ['EEVL', undefined], ['Cenário', 0]]), 'Modelo: a b\r\nCenário: 0\r\n');
});
