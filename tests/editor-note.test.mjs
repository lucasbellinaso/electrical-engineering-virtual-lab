import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, visualOnlyTypes} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText, parseNetlistText, encodeNoteText, decodeNoteText} from '../assets/js/editor/domains/analog-sync.js';
import {noteBox} from '../assets/js/editor/domains/analog-view.js';

const registry = createRegistry([analogDomain]);
const setup = () => { const doc = createDocument({domain: 'analog', registry}); return {doc, cs: createCommandStack(doc)}; };
const P = (componentId, portId) => ({componentId, portId});
const noteDefaults = {color:'currentColor', fontFamily:'system-ui', width:0, bold:false, italic:false, underline:false, align:'left', groupId:'', behind:false, role:'none'};
function circuit() {
  const {doc, cs} = setup();
  const v = cs.addComponent({type: 'vsource', position: {x: 60, y: 60}, params: {dc: 5}}), r = cs.addComponent({type: 'resistor', position: {x: 140, y: 60}}), g = cs.addComponent({type: 'ground', position: {x: 60, y: 160}});
  cs.addWire({from: P(v, 'plus'), to: P(r, 'a')}); cs.addWire({from: P(v, 'minus'), to: P(g, 'gnd')}); cs.addWire({from: P(r, 'b'), to: P(g, 'gnd')});
  return {doc, cs, v, r, g};
}
const text = (doc) => buildNetlist(doc, {layout: true}).text;

test('a note is a component with no pins that is not a simulatable or visual-only type', () => {
  const {doc, cs} = setup();
  const id = cs.addComponent({type: 'note', position: {x: 30, y: 40}, params: {text: 'Filtro RC', size: 20}});
  assert.match(id, /^TXT\d+$/);
  const c = doc.getComponent(id);
  assert.deepEqual(registry.getType('note').ports, []);
  assert.equal(registry.getType('note').annotation, true);
  assert.deepEqual(c.params, {...noteDefaults, text: 'Filtro RC', size: 20});
  assert.ok(!visualOnlyTypes().some((d) => d.id === 'note'));
  assert.ok(!registry.typeNames({includeHidden: false}).includes('note'));
});

test('notes do not enter the netlist cards, are saved as @note lines and come back through the text', () => {
  const {doc, cs, r} = circuit();
  const plain = buildNetlist(doc).text;
  const id = cs.addComponent({type: 'note', position: {x: 100, y: 200}, params: {text: 'Saída: 2,5 V (R_1)', size: 18}});
  assert.equal(buildNetlist(doc).text, plain, 'no card, no node, no diagnostic for the note');
  assert.equal(buildNetlist(doc).diagnostics.length, 0);
  const t = text(doc);
  assert.match(t, new RegExp(`^\\* @note ${id} 100 200 r0 18 \\S+$`, 'm'));
  assert.ok(!/@pos TXT/.test(t));
  // text -> diagram on an empty document: the note is rebuilt, nothing else changes
  const fresh = setup();
  const res = applyNetlistText(fresh.cs, t);
  assert.ok(res.ok !== false);
  const n = fresh.doc.getComponent(id);
  assert.ok(n, 'note recreated'); assert.deepEqual(n.params, {...noteDefaults, text: 'Saída: 2,5 V (R_1)', size: 18}); assert.deepEqual(n.position, {x: 100, y: 200});
  assert.equal(text(fresh.doc), t, 'round trip is stable');
  void r;
});

test('editing the netlist text keeps the notes; editing the @note line edits the note; deleting the line deletes it', () => {
  const {doc, cs, r} = circuit();
  const id = cs.addComponent({type: 'note', position: {x: 100, y: 200}, params: {text: 'olá', size: 16}});
  let t = text(doc);
  applyNetlistText(cs, t.replace(/^R\d+ (\S+) (\S+) 1k$/m, (m, a, b) => m.replace('1k', '2k')));
  assert.ok(doc.getComponent(id), 'a card edit does not drop the note');
  assert.equal(doc.getComponent(r).params.value, 2000);
  applyNetlistText(cs, text(doc).replace(/^(\* @note \S+ )100 200( r0 )16 \S+$/m, `$1120 220$224 ${encodeNoteText('novo texto')}`));
  const n = doc.getComponent(id);
  assert.deepEqual([n.position, n.params], [{x: 120, y: 220}, {...noteDefaults, text: 'novo texto', size: 24}]);
  applyNetlistText(cs, text(doc).replace(/^\* @note .*\n/m, ''));
  assert.ok(!doc.getComponent(id), 'removing the layout line removes the note');
  // a bare netlist without layout comments keeps the notes of the diagram
  const id2 = cs.addComponent({type: 'note', position: {x: 10, y: 10}, params: {text: 'fica', size: 16}});
  const bare = buildNetlist(doc).text;
  applyNetlistText(cs, bare);
  assert.ok(doc.getComponent(id2), 'bare text keeps the diagram notes');
});

test('malformed @note lines are warnings, not errors; the diagram is still built', () => {
  const {doc, cs} = circuit();
  const t = text(doc) + '\n';
  const bad = t.replace(/\.end\n/, '* @note TXT1 10 10 r0 99 abc\n* @note TXT2 x y r0 16 abc\n* @note TXT3 10 10 r0 16 %E0%A4%A\n.end\n');
  const parsed = parseNetlistText(bad, {previousDoc: doc, registry});
  assert.equal(parsed.diagnostics.filter((d) => d.severity === 'error').length, 0, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.diagnostics.filter((d) => d.code === 'bad-layout').length, 3);
  void cs;
});

test('note text token: spaces become _, a literal underscore is escaped, everything round trips', () => {
  for (const t of ['a b', 'a_b', 'Vout = 2,5 V\nlinha 2', '100% ∑ "x"', '  ']) assert.equal(decodeNoteText(encodeNoteText(t)), t);
  assert.ok(!/\s/.test(encodeNoteText('a b\nc')));
  assert.equal(decodeNoteText('%E0%A4%A'), null);
});

test('the picking box grows with the longest line and the number of lines', () => {
  const a = noteBox('abc', 16), b = noteBox('abcdefgh', 16), c = noteBox('abc\nabc\nabc', 16), d = noteBox('abc', 32);
  assert.ok(b.w > a.w && c.h > a.h && d.w > a.w && d.h > a.h);
  assert.deepEqual([a.x, a.y], [0, 0]);
});
