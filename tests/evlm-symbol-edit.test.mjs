// The symbol of a block edited in the Canvas (assets/js/evlm/symbol-edit.js, docs/FAST-SIM.md "Símbolo no Canvas"): external -> document -> external, and to the text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { createDocument, emptyState, validateState } from '../assets/js/editor/document.js';
import { createCommandStack } from '../assets/js/editor/commands.js';
import { createFastSimRegistry, deriveSubSpec, reconcileModel } from '../assets/js/fastsim/submodel.js';
import { flattenModel } from '../assets/js/fastsim/model.js';
import { allowedInSymbol, externalFromState, frameSize, movePin, nearestSide, symbolDocument, symbolRefusal, withFrame } from '../assets/js/evlm/symbol-edit.js';

const EXT = `external\nsymbol = box(width=115, height=80, label='Buck')\nvi = pin(side='left', order=1)\nref = pin(side='left', order=2)\nvo = pin(side='right', order=1)\nL1 = line(points=[10 20; 30 20], x=2, y=3)   % a chave\nC1 = circle(points=[50 40; 60 40], color='#2563eb', strokeWidth=3, fill='#00ff00')\nA1 = arrow(points=[0 0; 0 20], x=90, y=30, rot=90)\nT1 = note(text='$V_o$', size=12, x=70, y=50)\nend\n`;
const model = (ext = EXT) => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nX = buck(vi=a, ref=gnd, vo=o)\nR1 = resistor(p=o, n=gnd, R=1)\nend\nmodel buck\nports\nvi = electrical()\nref = electrical()\nvo = electrical()\nend\nnetlist\nR1 = resistor(p=vi, n=vo, R=1)\nR2 = resistor(p=vo, n=ref, R=9)\nend\n${ext}end\nend\n`;
const NAMES = ['vi', 'ref', 'vo'];
/** The symbol of `text` open in an editor, as the page has it. */
function open(text = model()) {
  const doc = createEvlmDocument(text, { lang: 'pt-BR' }), edited = structuredClone(doc.view.model), registry = createFastSimRegistry(), sub = edited.submodels.buck;
  const canvas = createDocument({ domain: 'fastsim', registry }), stack = createCommandStack(canvas);
  stack.applyState(symbolDocument(sub.external, emptyState('fastsim')), 'open'); stack.clearHistory();
  const capture = () => { sub.external = externalFromState(canvas.state, sub.external, NAMES); return sub.external; };
  return { doc, edited, sub, canvas, stack, capture, write() { capture(); reconcileModel(edited); applyDiagram(doc, edited, doc.view.viewRevision); return doc.text; } };
}
const line = (points, extra = {}) => ({ type: 'drawing', position: { x: 5, y: 5 }, params: { kind: 'line', points: JSON.stringify(points), color: 'currentColor', strokeWidth: 1.5, ...extra } });

test('opening and closing changes nothing: the same external and the same text', () => {
  const s = open(), before = structuredClone(s.sub.external);
  validateState(s.canvas.state, createFastSimRegistry());
  assert.deepEqual(s.canvas.state.components.map((c) => [c.id, c.params.color, c.params.strokeWidth]), [['L1', 'currentColor', 1.5], ['C1', '#2563eb', 3], ['A1', 'currentColor', 1.5], ['T1', 'currentColor', undefined]]);
  assert.deepEqual(s.capture(), before);
  assert.equal(s.write(), model());
  assert.deepEqual(open(model('')).capture(), { ports: [], symbol: {} });
});

test('drawn, moved and removed lines go to their own lines of the text; comments and the other lines stay', () => {
  const s = open(), id = s.stack.addComponent(line([{ x: 0, y: 0 }, { x: 10, y: 0 }]));
  s.stack.setParam('T1', 'text', 'V'); s.stack.removeComponent(['A1']);
  const text = s.write();
  assert.match(text, /L1 = line\(points=\[10 20; 30 20\], x=2, y=3\) {3}% a chave/);
  assert.match(text, new RegExp(`${id} = line\\(points=\\[0 0; 10 0\\], x=5, y=5\\)`), 'neither the ink nor the default line is written');
  assert.ok(!/A1 =|currentColor/.test(text));
  const back = evlmView(text).model.submodels.buck.external;
  assert.deepEqual(back.symbol.drawings.map((d) => d.id), ['L1', 'C1', 'T1', id]); assert.equal(back.symbol.drawings[2].params.text, 'V');
  assert.deepEqual([back.symbol.drawings[1].params.color, back.symbol.drawings[1].params.strokeWidth], ['#2563eb', 3], 'a colour equal to the one of the Canvas is still a colour');
});

test('a colour or width equal to the default of the Canvas survives printing the model', () => {
  const m = evlmView(model()).model;
  assert.deepEqual(evlmView(printEvlmModel(m).text).model.submodels.buck.external, m.submodels.buck.external);
});

test('sent to the back: drawn first, and the lines are written in that order', () => {
  const s = open(); s.stack.setParam('A1', 'behind', true);
  assert.deepEqual(evlmView(s.write()).model.submodels.buck.external.symbol.drawings.map((d) => d.id), ['A1', 'L1', 'C1', 'T1']);
  assert.equal(s.sub.external.symbol.drawings[0].params.behind, false);
});

test('size, title and pins are undone with the drawings and written in the text', () => {
  const s = open();
  s.stack.applyState(withFrame(s.canvas.state, { width: 160, label: '' }), 'size');
  const placed = deriveSubSpec('buck', { ...s.sub, external: s.capture() }).ports;
  s.stack.applyState(withFrame(s.canvas.state, { ports: movePin(placed, 'ref', 'b', 20) }), 'pin');
  const text = s.write();
  assert.match(text, /symbol = box\(width=160, height=80\)/); assert.match(text, /ref = pin\(side=bottom, order=1\)/);
  const spec = deriveSubSpec('buck', evlmView(text).model.submodels.buck);
  assert.deepEqual(spec.ports.map((p) => [p.id, p.offset.x, p.offset.y]), [['vi', 0, 20], ['ref', 20, 80], ['vo', 160, 20]]);
  s.stack.undo(); s.stack.undo();
  assert.deepEqual([s.canvas.state.meta.symbol.width, s.canvas.state.meta.symbol.label, s.canvas.state.meta.symbol.ports[1].side], [115, 'Buck', 'l']);
  assert.match(open(model('')).write(), /^((?!external)[\s\S])*$/);
});

test('the symbol never changes the circuit', () => {
  const s = open(); s.stack.addComponent(line([{ x: 0, y: 0 }, { x: 10, y: 0 }]));
  const net = (t) => flattenModel(evlmView(t).model).components.map((c) => [c.id, c.type, c.params]);
  assert.deepEqual(net(s.write()), net(model()));
});

test('names: a drawing never takes the name of a pin, and one the editor cannot use keeps its own in the text', () => {
  const s = open(model(EXT.replace('L1 =', 'a__b =')));
  assert.equal(s.canvas.state.components[0].id, 'D1'); assert.match(s.write(), /a__b = line/);
  s.stack.addComponent({ ...line([{ x: 0, y: 0 }, { x: 9, y: 0 }]), id: 'vo' });
  assert.match(s.write(), /vo_2 = line/); assert.match(s.doc.text, /vo = pin/);
});

test('helpers: only drawings and texts, sizes on the grid, side nearest to a point, order by position', () => {
  assert.deepEqual([{ type: 'drawing' }, { type: 'note' }, { type: 'resistor' }, { type: 'sep_region' }].map(allowedInSymbol), [true, true, false, false]);
  assert.deepEqual(['', 'x', -3, 7, 115, 5000].map(frameSize), [null, null, null, 20, 120, 1000]);
  assert.deepEqual([nearestSide({ x: 3, y: 30 }, 120, 80), nearestSide({ x: 60, y: 78 }, 120, 80)], [{ side: 'l', at: 30 }, { side: 'b', at: 60 }]);
  const placed = deriveSubSpec('buck', evlmView(model()).model.submodels.buck).ports;
  assert.deepEqual(movePin(placed, 'vi', 'l', 60).map((p) => p.id + p.side + p.order), ['refl0', 'vil1', 'vor0']);
  assert.equal(movePin(placed, 'none', 'l', 0), null);
});

test('the limit of drawings refuses the change before it happens and never cuts what is there', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => `D${i + 1} = line(points=[0 0; ${i + 1} 0])`).join('\n'), names = (x) => x.symbol.drawings.map((d) => d.id).sort();
  const s = open(model(`external\n${many(200)}\nend\n`)), before = names(s.capture()); assert.equal(before.length, 200);
  s.stack.setGuard((next) => (next ? symbolRefusal(next, s.canvas.state) : null));
  const state = s.canvas.state, add = (behind) => s.stack.addComponent(line([{ x: 0, y: 0 }, { x: 5, y: 5 }], { behind }));
  for (const behind of [false, true]) assert.throws(() => add(behind), /sym\.full/);
  assert.equal(s.canvas.state, state, 'nothing changed');
  s.stack.removeComponent(['D200']);   // room for one: a paste of two is refused whole
  const room = s.canvas.state;
  assert.throws(() => s.stack.transaction('colar', () => { add(true); add(true); }), /sym\.full/); assert.equal(s.canvas.state, room);
  s.stack.undo(); s.stack.setParam('D199', 'behind', true);
  assert.deepEqual(names(evlmView(s.write()).model.submodels.buck.external), before, 'the same 200 after saving and opening');
  // the conversion itself keeps everything, whatever reaches it
  const over = { ...s.canvas.state, components: [...s.canvas.state.components, { ...s.canvas.state.components[0], id: 'D201', params: { ...s.canvas.state.components[0].params, behind: true } }] };
  assert.equal(externalFromState(over, s.sub.external, NAMES).symbol.drawings.length, 201);
  assert.equal(symbolRefusal({ components: over.components.slice(0, 200) }, over), null, 'and one over the limit can get smaller');
});

test('drawing the symbol keeps the SEP profile of the component, and no drawing takes its name', () => {
  const profile = "sep = sep_profile(analyses='power-flow steady-state', representations='abc')";
  const s = open(model(EXT.replace(/\nend\s*$/, `\n${profile}\nend\n`))), before = structuredClone(s.sub.sep);
  assert.deepEqual(before.representations, ['abc']);
  s.stack.addComponent({ ...line([{ x: 0, y: 0 }, { x: 10, y: 0 }]), id: 'sep' });
  const text = s.write();
  assert.ok(text.includes(profile), text);
  assert.equal(s.doc.view.ok ?? true, true);
  assert.deepEqual(s.doc.view.model.submodels.buck.sep, before);
  assert.ok(s.sub.external.symbol.drawings.length > 4 && s.sub.external.symbol.drawings.every((d) => d.id !== 'sep'));
});

test('printed and read again: the SEP profile and the explicit default color and width of a drawing', () => {
  const s = open(model("external\nsep = sep_profile(analyses='power-flow steady-state', representations='abc')\nend\n"));
  s.stack.addComponent(line([{ x: 0, y: 0 }, { x: 10, y: 0 }], { color: '#2563eb', strokeWidth: 3 }));
  s.capture(); reconcileModel(s.edited);
  const { text } = printEvlmModel(s.edited), back = evlmView(text, { lang: 'pt-BR' }).model.submodels.buck, [d] = back.external.symbol.drawings;
  assert.deepEqual(back.sep, { analyses: ['power-flow', 'steady-state'], representations: ['abc'] });
  assert.deepEqual([d.params.color, d.params.strokeWidth], ['#2563eb', 3], text);
  assert.match(text, /line\(.*color='#2563eb'.*\)/);
});
