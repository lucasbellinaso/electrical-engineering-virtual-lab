// Script blocks of EEVL Spice (slice 2a): a canvas note with `role` init|post carries the initial / final script; one per role.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, layoutLines} from '../assets/js/editor/domains/analog-sync.js';

const reg = createRegistry([analogDomain]);
const BASE = '* t\nV1 in 0 DC 1\nR1 in 0 1k\n';
const notesOf = (st) => st.components.filter((c) => c.type === 'note');

test('a note with a role survives text -> diagram -> text; plain notes are unchanged', () => {
  const text = `${BASE}* @note S1 0 -100 r0 14 Rl%20%3D%202000%3B ${encodeURIComponent(JSON.stringify({role: 'init'}))}\n* @note T1 0 -60 r0 16 hello\n`;
  const r = parseNetlistText(text);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const [s1, t1] = [notesOf(r.state).find((c) => c.id === 'S1'), notesOf(r.state).find((c) => c.id === 'T1')];
  assert.equal(s1.params.role, 'init');
  assert.equal(t1.params.role, 'none');
  const doc = fromJSON({format: FORMAT, ...r.state}, reg);
  const lines = layoutLines(doc).filter((l) => l.startsWith('* @note'));
  assert.ok(lines.some((l) => l.startsWith('* @note S1') && l.includes(encodeURIComponent('"role":"init"'))), lines.join('\n'));
  assert.ok(lines.some((l) => l.startsWith('* @note T1') && !l.includes('role')));
});

test('only one script per role: the second one is ignored with a warning', () => {
  const style = (role) => encodeURIComponent(JSON.stringify({role}));
  const r = parseNetlistText(`${BASE}* @note S1 0 -100 r0 14 a%3D1%3B ${style('post')}\n* @note S2 0 -60 r0 14 b%3D2%3B ${style('post')}\n`);
  assert.deepEqual(notesOf(r.state).map((c) => c.id), ['S1']);
  assert.ok(r.diagnostics.some((d) => d.code === 'duplicate-script'), JSON.stringify(r.diagnostics));
});

test('an unknown role is rejected like any bad note style', () => {
  const r = parseNetlistText(`${BASE}* @note S1 0 -100 r0 14 a%3D1%3B ${encodeURIComponent(JSON.stringify({role: 'x'}))}\n`);
  assert.equal(notesOf(r.state).length, 0);
  assert.ok(r.diagnostics.some((d) => d.code === 'bad-layout'));
});
