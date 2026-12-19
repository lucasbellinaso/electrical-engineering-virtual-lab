// Editing an .evlm document from the diagram (assets/js/evlm/edit.js, docs/evlm/PLANO.md PR 6b.3): each edit changes only its characters,
// arrays edit the line of the for (with the count for the inspector's notice) and refuse a wire or a removal of one instance, variants edit
// the line of their case, an edit made on another revision or while the text has a syntax error is refused, lines inserted or removed
// before a component do not misplace a later edit, and undo and redo restore the text byte for byte across text and diagram edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEvlmDocument, EvlmEditError } from '../assets/js/evlm/edit.js';

const EX = new URL('../docs/evlm/examples/', import.meta.url);
const read = (n) => readFileSync(new URL(n, EX), 'utf8');
/** The lines of `before` that are not in `after`, and the other way round (an edit of a few lines shows as a few lines). */
function lineDiff(before, after) {
  const a = before.split('\n'), b = after.split('\n'), count = (l) => l.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const A = count(a), B = count(b), gone = [], added = [];
  for (const [l, n] of A) for (let i = 0; i < n - (B.get(l) ?? 0); i++) gone.push(l);
  for (const [l, n] of B) for (let i = 0; i < n - (A.get(l) ?? 0); i++) added.push(l);
  return { gone: gone.sort(), added: added.sort() };
}
/** Same lines changed, in any order. */
const same = (diff, expected, msg) => assert.deepEqual(diff, { gone: [...(expected.gone ?? [])].sort(), added: [...(expected.added ?? [])].sort() }, msg);

test('opening and saving without an edit gives the file back byte for byte', () => {
  for (const n of ['buck_interleaved.evlm', 'pll_lab.evlm', 'buck_isr.evlm']) {
    const text = read(n), doc = createEvlmDocument(text);
    assert.equal(doc.text, text, n);
    assert.equal(createEvlmDocument(text.replace(/\n/g, '\r\n')).text, text.replace(/\n/g, '\r\n'));
  }
});

test('moving a component writes only its layout line; an instance of an array gets its own line', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text);
  let r = doc.edit('move', { id: 'V1', x: 40, y: 200, rotation: 90 }, doc.viewRevision);
  same(lineDiff(text, doc.text), { gone: [], added: ['  layout', '    V1 = place(x=40, y=200, rot=90)', '  end'] });
  r = doc.edit('move', { id: 'S_2', x: 300, y: 80 }, doc.viewRevision);
  same({ gone: [], added: lineDiff(text, doc.text).added }, { added: ['  layout', '    V1 = place(x=40, y=200, rot=90)', '    S(2) = place(x=300, y=80)', '  end'] });
  assert.equal(r.view.model.diagram.components.find((c) => c.id === 'S_2').position.x, 300);
  const before = doc.text;
  doc.edit('move', { id: 'V1', x: 60, y: 200 }, doc.viewRevision);
  same(lineDiff(before, doc.text), { gone: ['    V1 = place(x=40, y=200, rot=90)'], added: ['    V1 = place(x=60, y=200)'] });
  assert.ok(doc.text.includes('% muda a topologia: a netlist é montada de novo'), 'comments stay');
});

test('a parameter keeps its expression; on an array it is the line of the for, with the count and the value of each instance', () => {
  const text = read('buck_interleaved.evlm').replace("    R = param(1, unit='ohm', min=0.01, label='Carga')\n", "    R = param(1, unit='ohm', min=0.01, label='Carga')\n    Lv = param([10e-6 12e-6 14e-6 16e-6], unit='H')\n");
  const doc = createEvlmDocument(text);
  const ins = doc.inspect('IND_3');
  assert.deepEqual(ins.array, { template: 'IND(k)', index: { k: 3 }, count: 4 });
  assert.deepEqual(ins.args.find((a) => a.name === 'L'), { name: 'L', expr: 'L', value: 10e-6 });
  const r = doc.edit('setParam', { id: 'IND_3', name: 'L', value: 'Lv(k)' }, doc.viewRevision);
  assert.deepEqual([r.scope, r.count, r.template], ['array', 4, 'IND']);
  same(lineDiff(text, doc.text), { gone: ['      IND(k) = inductor(p=x(k), n=vo, L=L)'], added: ['      IND(k) = inductor(p=x(k), n=vo, L=Lv(k))'] });
  // each instance shows the expression as written and its own value
  for (const [k, v] of [[1, 10e-6], [2, 12e-6], [4, 16e-6]]) assert.deepEqual(doc.inspect(`IND_${k}`).args.find((a) => a.name === 'L'), { name: 'L', expr: 'Lv(k)', value: v });
  assert.equal(doc.view.model.diagram.components.find((c) => c.id === 'IND_2').params.L, 'Lv(2)', 'the diagram keeps the expression of the instance');
  // a plain component: a new argument goes at the end of the call
  doc.edit('setParam', { id: 'C1', name: 'v0', value: 'D*Vdc' }, doc.viewRevision);
  assert.match(doc.text, /C1 = capacitor\(p=vo, n=gnd, C=C, v0=D\*Vdc\)/);
  assert.throws(() => doc.edit('setParam', { id: 'C1', name: 'v0', value: '2*(' }, doc.viewRevision), EvlmEditError);
});

test('one instance of an array is not wired or removed on its own', () => {
  const doc = createEvlmDocument(read('buck_interleaved.evlm')), text = doc.text;
  assert.throws(() => doc.edit('setPin', { id: 'S_2', pin: 'n', net: 'other' }, doc.viewRevision), (e) => e instanceof EvlmEditError && e.kind === 'array' && /linha do for/.test(e.message));
  assert.throws(() => doc.edit('remove', { id: 'S_2' }, doc.viewRevision), (e) => e.kind === 'array');
  assert.equal(doc.text, text, 'nothing changed');
});

test('variants: the line of the active case is edited; a call of one argument per line keeps its style', () => {
  const text = read('pll_lab.evlm'), doc = createEvlmDocument(text);
  assert.deepEqual(doc.inspect('CTL').case, { param: 'method', value: 'srf' });
  doc.edit('setParam', { id: 'CTL', name: 'bypass', value: 'false' }, doc.viewRevision);
  same(lineDiff(text, doc.text), { gone: [], added: ['          bypass=false,'] });
  assert.match(doc.text, / {10}Ts=Ts,\n {10}bypass=false,\n {8}\)/);
  assert.ok(doc.text.includes("CTL = script(fn=dsogi_pll, inputs=[abc], outputs=[theta, f, locked], args=[Kp, Ki, w0, dw, k, Vpk, Ts], Ts=Ts)\n"), 'the other case is untouched');
  // a new component only in the active case
  doc.edit('add', { name: 'K9', type: 'constant', args: { y: 'k9', value: '1' }, inCase: { param: 'method', value: 'srf' }, at: { x: 10, y: 20 } }, doc.viewRevision);
  const srf = doc.text.slice(doc.text.indexOf("case 'srf'"), doc.text.indexOf("case 'dsogi'"));
  assert.match(srf, /\n {8}K9 = constant\(y=k9, value=1\)\n {6}end\n/);
  assert.match(doc.text, /\n {4}K9 = place\(x=10, y=20\)\n/);
});

test('removing a component takes its line, its layout line and the wires that end on it', () => {
  const doc = createEvlmDocument(read('buck_interleaved.evlm'));
  doc.edit('move', { id: 'R1', x: 500, y: 300 }, doc.viewRevision);
  doc.edit('addWire', { from: { component: 'R1', pin: 'p' }, to: { component: 'C1', pin: 'p' }, via: [{ x: 500, y: 280 }] }, doc.viewRevision);
  doc.edit('addWire', { from: { component: 'C1', pin: 'n' }, to: { component: 'VM', pin: 'n' } }, doc.viewRevision);
  assert.match(doc.text, /W1 = wire\(R1\.p, C1\.p, via=\[500 280\]\)/);
  const before = doc.text;
  doc.edit('remove', { id: 'R1' }, doc.viewRevision);
  same(lineDiff(before, doc.text), { gone: ['    R1 = resistor(p=vo, n=gnd, R=R)', '    R1 = place(x=500, y=300)', '    W1 = wire(R1.p, C1.p, via=[500 280])'], added: [] });
  assert.match(doc.text, /W2 = wire\(C1\.n, VM\.n\)/);
});

test('an edit made on another revision, or while the text has a syntax error, is refused and changes nothing', () => {
  const doc = createEvlmDocument(read('buck_interleaved.evlm')), r0 = doc.revision, v0 = doc.viewRevision;
  doc.setText(doc.text.replace('  netlist\n', '  netlist\n    % uma linha nova antes de todos os componentes\n'));
  assert.equal(doc.revision, r0 + 1);
  const text = doc.text;
  assert.throws(() => doc.edit('setParam', { id: 'C1', name: 'C', value: '2*C' }, v0), /revision/);
  assert.equal(doc.text, text);
  doc.setText(text.replace('C1 = capacitor(p=vo, n=gnd, C=C)', 'C1 = capacitor(p=vo, n=gnd, C='));
  assert.equal(doc.view.editable, false);
  assert.throws(() => doc.edit('move', { id: 'C1', x: 1, y: 1 }, doc.viewRevision), /syntax error/);
});

test('lines inserted or removed before a component do not misplace a later edit', () => {
  const doc = createEvlmDocument(read('buck_interleaved.evlm'));
  // insert three lines (with a statement) before C1, then edit C1 from the diagram on the new revision
  doc.setText(doc.text.replace('    C1 = capacitor', '    % comentário\n    R0 = resistor(p=vo, n=gnd, R=1e3)\n\n    C1 = capacitor'));
  doc.edit('setParam', { id: 'C1', name: 'C', value: '2*C' }, doc.viewRevision);
  assert.match(doc.text, /R0 = resistor\(p=vo, n=gnd, R=1e3\)\n\n {4}C1 = capacitor\(p=vo, n=gnd, C=2\*C\)/);
  // remove lines before it, then edit again
  doc.setText(doc.text.replace('    % comentário\n    R0 = resistor(p=vo, n=gnd, R=1e3)\n\n', ''));
  doc.edit('setParam', { id: 'C1', name: 'C', value: '3*C' }, doc.viewRevision);
  assert.match(doc.text, /\n {4}C1 = capacitor\(p=vo, n=gnd, C=3\*C\)\n {4}R1 = resistor/);
  assert.equal(doc.text, read('buck_interleaved.evlm').replace('C=C)', 'C=3*C)'));
});

test('undo and redo go through text and diagram edits and give the text back byte for byte', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text);
  const states = [doc.text];
  doc.setText(doc.text.replace('  netlist\n', '  netlist\n    % nota\n')); states.push(doc.text);
  doc.edit('move', { id: 'S_2', x: 300, y: 80 }, doc.viewRevision); states.push(doc.text);
  doc.edit('setParam', { id: 'C1', name: 'C', value: '2*C' }, doc.viewRevision); states.push(doc.text);
  doc.setText(doc.text.replace('R = param(1,', 'R = param(2,')); states.push(doc.text);
  const revs = [];
  for (let i = states.length - 2; i >= 0; i--) { doc.undo(); assert.equal(doc.text, states[i], `undo to ${i}`); revs.push(doc.viewRevision); }
  assert.equal(doc.text, text);
  assert.equal(doc.canUndo, false);
  for (let i = 1; i < states.length; i++) { doc.redo(); assert.equal(doc.text, states[i], `redo to ${i}`); revs.push(doc.viewRevision); }
  assert.ok(revs.every((r, i) => i === 0 || r > revs[i - 1]), 'every undo and redo is a new revision');
  // a diagram edit after an undo uses the spans of the restored text, and drops the redo history
  doc.undo(); doc.undo();
  doc.edit('setParam', { id: 'C1', name: 'C', value: '5*C' }, doc.viewRevision);
  assert.equal(doc.canRedo, false);
  assert.match(doc.text, /C1 = capacitor\(p=vo, n=gnd, C=5\*C\)/);
  assert.match(doc.text, /S\(2\) = place\(x=300, y=80\)/);
});

test('a change of values (N = 4 to N = 6, another variant) is a new view: diagram edits made on the old one are refused', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text);
  const v4 = doc.viewRevision, r = doc.revision;
  assert.ok(doc.view.ids[doc.view.root]?.S_4 && !doc.view.ids[doc.view.root]?.S_6, 'four phases');
  doc.setValues({ N: 6 });
  assert.equal(doc.text, text, 'the text does not change');
  assert.equal(doc.revision, r, 'nor does its revision');
  assert.equal(doc.viewRevision, v4 + 1);
  assert.ok(doc.view.ids[doc.view.root]?.S_6, 'six phases');
  assert.throws(() => doc.edit('move', { id: 'S_4', x: 1, y: 1 }, v4), /revision/);
  assert.equal(doc.text, text);
  doc.edit('move', { id: 'S_6', x: 300, y: 80 }, doc.viewRevision);
  assert.match(doc.text, /S\(6\) = place\(x=300, y=80\)/);
  // the same values again is not a new view
  const v = doc.viewRevision;
  doc.setValues({ N: 6 });
  assert.equal(doc.viewRevision, v);

  const pll = createEvlmDocument(read('pll_lab.evlm')), vs = pll.viewRevision;
  pll.setValues({ method: 'dsogi' });
  assert.equal(pll.viewRevision, vs + 1);
  assert.throws(() => pll.edit('setParam', { id: 'CTL', name: 'Ts', value: '2*Ts' }, vs), /revision/);
  pll.edit('setParam', { id: 'CTL', name: 'Ts', value: '2*Ts' }, pll.viewRevision);
  const dsogi = pll.text.slice(pll.text.indexOf("case 'dsogi'"));
  assert.match(dsogi, /Ts=2\*Ts\)/, 'the edit goes to the active case');
  assert.match(pll.text.slice(0, pll.text.indexOf("case 'dsogi'")), /\n {10}Ts=Ts,\n/, 'the other case is untouched');
});

test('a composed diagram edit is one transaction: all steps or none, and one step of undo', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text);
  const r = doc.transaction([
    ['add', { name: 'R9', type: 'resistor', args: { p: 'vo', n: 'gnd', R: '10' } }],
    ['move', { id: 'R9', x: 600, y: 300 }],
    ['addWire', { from: { component: 'R9', pin: 'p' }, to: { component: 'C1', pin: 'p' } }],
  ], doc.viewRevision);
  assert.match(doc.text, /R9 = resistor\(p=vo, n=gnd, R=10\)/);
  assert.match(doc.text, /R9 = place\(x=600, y=300\)/);
  assert.match(doc.text, /= wire\(R9\.p, C1\.p\)/);
  assert.ok(r.view.model.diagram.components.some((c) => c.id === 'R9'));
  const after = doc.text;
  doc.undo();
  assert.equal(doc.text, text, 'one undo takes back the three steps');
  doc.redo();
  assert.equal(doc.text, after, 'one redo puts them back');
  // a step that cannot be written in the text stops the whole transaction, with the reason
  const v = doc.viewRevision;
  assert.throws(() => doc.transaction([
    ['move', { id: 'V1', x: 1, y: 1 }],
    ['remove', { id: 'S_2' }],
  ], v), (e) => e instanceof EvlmEditError && /for/.test(e.message));
  assert.equal(doc.text, after, 'nothing of it is kept');
  assert.equal(doc.viewRevision, v);
  doc.undo();
  assert.equal(doc.text, text, 'and the undo history is the same');
});

test('an edit that cannot be written faithfully in the text is refused with the reason, never rebuilt from the IR', () => {
  const text = read('buck_interleaved.evlm'), doc = createEvlmDocument(text), v = doc.viewRevision;
  const refused = (op, args, re) => {
    assert.throws(() => doc.edit(op, args, v), (e) => e instanceof EvlmEditError && re.test(e.message), op);
    assert.equal(doc.text, text, op);
  };
  refused('remove', { id: 'S_2' }, /for/);
  refused('setPin', { id: 'S_2', pin: 'p', net: 'vo' }, /for/);
  refused('nope', {}, /desconhecida/);
  assert.equal(doc.viewRevision, v);
});

test('the document keeps its own copy of the values: changing the caller\'s object and setting it again is a new view', () => {
  const text = read('buck_interleaved.evlm').replace("    R = param(1, unit='ohm', min=0.01, label='Carga')\n", "    R = param(1, unit='ohm', min=0.01, label='Carga')\n    Lv = param([10e-6 12e-6 14e-6 16e-6], unit='H')\n    G = param([1 2; 3 4])\n");
  const vals = { N: 4, Lv: [10e-6, 12e-6, 14e-6, 16e-6], G: [[1, 2], [3, 4]] };
  const doc = createEvlmDocument(text, { values: vals });
  let v = doc.viewRevision;
  vals.N = 6;   // the caller changes its own object: the document does not see it until it is set again
  assert.equal(doc.values.N, 4);
  assert.ok(!doc.view.ids[doc.view.root].S_6);
  doc.setValues(vals);
  assert.equal(doc.viewRevision, ++v, 'a scalar changed in place');
  assert.ok(doc.view.ids[doc.view.root].S_6);
  vals.Lv[1] = 20e-6;
  doc.setValues(vals);
  assert.equal(doc.viewRevision, ++v, 'an element of a vector changed in place');
  vals.G[1][0] = 9;
  doc.setValues(vals);
  assert.equal(doc.viewRevision, ++v, 'an element of a matrix changed in place');
  assert.deepEqual(doc.values.G, [[1, 2], [9, 4]]);
  assert.ok(Object.isFrozen(doc.values) && Object.isFrozen(doc.view.values));
  doc.setValues(vals);
  assert.equal(doc.viewRevision, v, 'the same values again: the same view');
  assert.throws(() => doc.edit('move', { id: 'S_6', x: 1, y: 1 }, v - 1), /revision/);
});

test('while the text has a syntax error the inspector reads the revision that was drawn, never the current text', () => {
  const doc = createEvlmDocument(read('buck_interleaved.evlm'));
  const drawn = doc.revision, before = doc.inspect('C1');
  assert.equal(before.stale, false);
  // three lines before C1 and a broken line: the current text has C1 at other characters
  doc.setText(doc.text.replace('    C1 = capacitor', '    % a\n    % b\n    X = resistor(p=vo,\n    C1 = capacitor'));
  assert.equal(doc.view.editable, false);
  const i = doc.inspect('C1');
  assert.equal(i.stale, true);
  assert.equal(i.revision, drawn);
  assert.deepEqual(i.args, before.args);
  assert.equal(i.line, before.line);
  const blank = createEvlmDocument('evlm 1\nmodel m\n  netlist\n    R1 = resistor(p=a,\nend\n');
  assert.throws(() => blank.inspect('R1'), (e) => e instanceof EvlmEditError && /sintaxe/.test(e.message));
});
