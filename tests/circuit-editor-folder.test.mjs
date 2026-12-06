import test from 'node:test';
import assert from 'node:assert/strict';
import {isCircuitFile, isLibraryFile, isNetlistFile, scanSubcircuits, scanModels, planLibraryReads, buildFilesMap, nextInstanceName, insertSubcircuitText, FOLDER_LIMITS} from '../experiments/circuit-editor/folder-core.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const LIB = `* parts
.model dfast D(IS=1e-12)
.subckt divider in out gnd params: ratio=2 rtop=1k
R1 in out {rtop}
R2 out gnd {rtop*(ratio-1)}
.ends divider
.subckt amp
+ a b c
.subckt hidden x y
R1 x y 1
.ends
R9 a b 1
.ends amp
`;

test('file kinds: circuits open, libraries list their subcircuits, others are ignored', () => {
  for (const n of ['a.cir', 'A.SP', 'x.net', 'n.txt', 'k.spice']) assert.ok(isCircuitFile(n) && isNetlistFile(n) && !isLibraryFile(n), n);
  for (const n of ['p.lib', 'p.INC', 'p.sub', 'p.subckt', 'p.mod']) assert.ok(isLibraryFile(n) && isNetlistFile(n) && !isCircuitFile(n), n);
  for (const n of ['a.png', 'readme', 'a.pdf']) assert.ok(!isNetlistFile(n), n);
});

test('scanSubcircuits: ports, parameters with defaults, continuation lines, nested definitions flagged', () => {
  const subs = scanSubcircuits(LIB);
  assert.deepEqual(subs.map((s) => [s.name, s.nested]), [['divider', false], ['amp', false], ['hidden', true]]);
  assert.deepEqual(subs[0].ports, ['in', 'out', 'gnd']); assert.deepEqual(subs[0].params, [['ratio', '2'], ['rtop', '1k']]);
  assert.deepEqual(subs[1].ports, ['a', 'b', 'c']);
  assert.deepEqual(scanModels(LIB), ['dfast']);
  assert.deepEqual(scanSubcircuits('just a title\nR1 a 0 1\n'), []);
});

test('planLibraryReads: only netlist files, per-file, count and total limits, reasons for the skipped', () => {
  const e = (path, size, kind = 'file') => ({path, size, kind});
  const r = planLibraryReads([e('a.lib', 10), e('dir', 0, 'directory'), e('pic.png', 5), e('big.lib', FOLDER_LIMITS.fileBytes + 1), e('b.cir', 20)]);
  assert.deepEqual(r.read, ['a.lib', 'b.cir']); assert.deepEqual(r.skipped, [{path: 'big.lib', reason: 'file-too-big'}]);
  const many = Array.from({length: 5}, (_, i) => e(`f${i}.lib`, 10));
  const cut = planLibraryReads(many, {fileBytes: 100, totalBytes: 25, files: 10});
  assert.deepEqual(cut.read, ['f0.lib', 'f1.lib']); assert.equal(cut.skipped.length, 3);
  assert.deepEqual(planLibraryReads(many, {fileBytes: 100, totalBytes: 1000, files: 2}).read, ['f0.lib', 'f1.lib']);
});

test('buildFilesMap: path keys and the base names that repeat in different folders', () => {
  const {files, duplicates} = buildFilesMap([['lib/a.lib', 'A'], ['b.lib', 'B'], ['old/A.lib', 'A2']]);
  assert.deepEqual(Object.keys(files), ['lib/a.lib', 'b.lib', 'old/A.lib']); assert.deepEqual(duplicates, ['a.lib']);
});

test('insertSubcircuitText: instance name, .include once, pins named after the instance, placed before .end', () => {
  const sub = scanSubcircuits(LIB)[0];
  assert.equal(nextInstanceName('t\nR1 a 0 1\nX1 a b s\nX3 a b s\n.end\n'), 'X2');
  const a = insertSubcircuitText('t\nV1 a 0 1\n.end\n', sub, 'lib/parts.lib');
  assert.equal(a.instance, 'X1');
  assert.equal(a.text, 't\nV1 a 0 1\n.include "parts.lib"\nX1 X1_in X1_out X1_gnd divider\n.end\n');
  const b = insertSubcircuitText(a.text, sub, 'lib/parts.lib');
  assert.equal(b.instance, 'X2'); assert.equal(b.text.match(/\.include/g).length, 1);
  assert.ok(b.text.endsWith('X2 X2_in X2_out X2_gnd divider\n.end\n'));
  assert.equal(insertSubcircuitText('t\nR1 a 0 1', sub, 'p.lib').text, 't\nR1 a 0 1\n.include "p.lib"\nX1 X1_in X1_out X1_gnd divider');
});

test('an inserted subcircuit parses into the diagram with the folder files (and fails clearly without them)', () => {
  const sub = scanSubcircuits(LIB)[0], files = {'lib/parts.lib': LIB};
  const {text} = insertSubcircuitText('t\nV1 X1_in 0 DC 5\nR3 X1_out X1_gnd 1k\nR4 X1_gnd 0 1\n.end\n', sub, 'lib/parts.lib');
  const ok = parseNetlistText(text, {files});
  assert.ok(ok.ok, JSON.stringify(ok.diagnostics));
  const ids = ok.state.components.filter((c) => c.type !== 'ground').map((c) => c.id).sort();
  assert.deepEqual(ids, ['R1_X1', 'R2_X1', 'R3', 'R4', 'V1']);
  assert.equal(ok.state.components.find((c) => c.id === 'R2_X1').params.value, 1000);   // rtop*(ratio-1) = 1k*1
  const miss = parseNetlistText(text, {files: {}});
  assert.ok(!miss.ok && miss.diagnostics.some((d) => d.code === 'include-unavailable'));
  const other = parseNetlistText(text, {files: {'x.lib': ''}});
  assert.ok(other.diagnostics.some((d) => d.code === 'include-not-found'));
});
