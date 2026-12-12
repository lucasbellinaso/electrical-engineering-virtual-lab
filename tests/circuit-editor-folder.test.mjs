import test from 'node:test';
import {scanModelDefinitions, eligibleFolderModels, assignDiodeModelText, validateDiodeModelSelection} from '../experiments/circuit-editor/folder-core.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {expandNetlistText} from '../assets/js/circuits/netlist-expand.js';
import {createRegistry,createDocument,fromJSON,FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain,buildNetlist} from '../assets/js/editor/domains/analog.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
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
  for (const n of ['a.cir', 'A.SP', 'x.net', 'n.txt', 'k.spice', 'demo.asc']) assert.ok(isCircuitFile(n) && isNetlistFile(n) && !isLibraryFile(n), n);
  for (const n of ['p.lib', 'p.INC', 'p.sub', 'p.subckt', 'p.mod', 'LT8610.asy']) assert.ok(isLibraryFile(n) && isNetlistFile(n) && !isCircuitFile(n), n);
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
  assert.equal(a.text, 't\nV1 a 0 1\n.include "parts.lib"\nX1 N001 N002 N003 divider\n.end\n');
  const b = insertSubcircuitText(a.text, sub, 'lib/parts.lib');
  assert.equal(b.instance, 'X2'); assert.equal(b.text.match(/\.include/g).length, 1);
  assert.ok(b.text.endsWith('X2 N004 N005 N006 divider\n.end\n'), 'the new pins take free automatic names, not labels');
  assert.equal(insertSubcircuitText('t\nR1 a 0 1', sub, 'p.lib').text, 't\nR1 a 0 1\n.include "p.lib"\nX1 N001 N002 N003 divider');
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
test('model catalog identifies device type and subcircuit-local scope', () => {
  const text = '* comment\n.model d1 D(IS=1f)\n+ N=1\n.subckt amp in out\n.model local NPN(IS=2f)\n.ends\n.MODEL m1 PMOS(VTO=-2)';
  assert.deepEqual(scanModelDefinitions(text), [
    {name:'d1',kind:'D',line:2,nested:false},
    {name:'local',kind:'NPN',line:5,nested:true},
    {name:'m1',kind:'PMOS',line:7,nested:false}
  ]);
});

test('eligible folder models exclude nested and ambiguous definitions', () => {
  const files = {'a/good.lib':'.model good D(IS=1f)\n.subckt x a b\n.model hidden D(IS=1f)\n.ends',
    'a/shared.lib':'.model repeated D(IS=1f)', 'b/shared.lib':'.model second D(IS=1f)',
    'other.lib':'.model GOOD NPN(IS=1f)\n.model unique D(IS=1f)'};
  assert.deepEqual(eligibleFolderModels(files,'d').map(m=>m.name), ['unique']);
  assert.deepEqual(eligibleFolderModels(null,'D'), []);
});

test('models inside named library sections are not globally offered', () => {
  const text = '.lib TT\n.model local D(IS=1f)\n.endl TT\n.model global D(IS=2f)';
  assert.deepEqual(eligibleFolderModels({'parts.lib':text},'D').map(m=>m.name), ['global']);
});

test('assigning a library diode preserves nodes and layout and loads the chosen model', () => {
  const files = {'parts/diodes.lib':'* library\n.model fast D(IS=2e-12 N=1.5)'};
  const input = 'circuit\nV1 a 0 DC 1\nR1 a b 1k\nD1 b 0 old\n.model old D(IS=1e-14)\n* @pos D1 100 0 r0\n.end\n';
  const result = assignDiodeModelText(input, 'D1', {path:'parts/diodes.lib',name:'fast'}, files);
  assert.match(result, /D1 b 0 fast/);
  assert.match(result, /\* @pos D1 100 0 r0/);
  assert.equal((result.match(/\.include/g) ?? []).length, 1);
  const expanded = expandNetlistText(result, {files});
  assert.deepEqual(expanded.diagnostics.filter(d=>d.severity==='error'), []);
  const parsed = parseNetlist(expanded.text);
  assert.equal(parsed.diodes[0].Is, 2e-12);
  assert.equal(parsed.diodes[0].n, 1.5);
  const graph = parseNetlistText(result, {files});
  assert.equal(graph.ok, true, JSON.stringify(graph.diagnostics));
  const doc = fromJSON({format:FORMAT,...graph.state},createRegistry([analogDomain]));
  const rebuilt = buildNetlist(doc,{layout:true}).text;
  assert.match(rebuilt,/\.include "diodes\.lib"/);
  assert.match(rebuilt,/libraryFile=diodes\.lib libraryModel=fast/);
  const reopened = parseNetlistText(rebuilt,{files});
  assert.equal(reopened.ok,true,JSON.stringify(reopened.diagnostics));
  assert.equal(reopened.state.components.find(c=>c.id==='D1').params.libraryModel,'fast');
  const regenerated = expandNetlistText(buildNetlist(doc,{analysis:'op'}).text,{files});
  assert.deepEqual(regenerated.diagnostics.filter(d=>d.severity==='error'),[]);
  const initial = solveNonlinearDC(expanded.text), after = solveNonlinearDC(regenerated.text);
  assert.ok(initial.converged && after.converged);
  assert.ok(Math.abs(initial.diodes[0].i-after.diodes[0].i)<1e-10);
  assert.ok(expandNetlistText(rebuilt).diagnostics.some(d=>d.severity==='error'));
  const changed = parseNetlistText(result.replace('D1 b 0 fast','D1 b 0 old'), {files});
  assert.equal(changed.ok, true);
  assert.ok(changed.diagnostics.some(d=>d.code==='stale-library-reference'));
  assert.equal(changed.state.components.find(c=>c.id==='D1').params.libraryFile,'');
  assert.equal(changed.state.components.find(c=>c.id==='D1').params.modelLevel,'spice-diode');
  const localReplacement = result.replace('.include "diodes.lib"','.model fast D(IS=3p)');
  const localGraph = parseNetlistText(localReplacement,{files});
  assert.equal(localGraph.ok,true,JSON.stringify(localGraph.diagnostics));
  assert.ok(localGraph.diagnostics.some(d=>d.code==='stale-library-reference'));
  assert.equal(localGraph.state.components.find(c=>c.id==='D1').params.libraryFile,'');
  assert.equal(localGraph.state.components.find(c=>c.id==='D1').params.modelLevel,'spice-diode');
  assert.equal(localGraph.state.components.find(c=>c.id==='D1').params.is,3e-12);
  const incomplete = parseNetlistText('circuit\nD1 b 0 old\n.model old D(IS=3p)\n* @params D1 modelLevel=folder-diode\n.end');
  assert.equal(incomplete.ok, true, JSON.stringify(incomplete.diagnostics));
  assert.ok(incomplete.diagnostics.some(d=>d.code==='stale-library-reference'));
  assert.equal(incomplete.state.components.find(c=>c.id==='D1').params.modelLevel,'spice-diode');
  assert.throws(() => assignDiodeModelText(input, 'D2', {path:'parts/diodes.lib',name:'fast'}, files));
  assert.throws(() => assignDiodeModelText(input.replace('.end','.model FAST D(IS=1n)\n.end'), 'D1', {path:'parts/diodes.lib',name:'fast'}, files), /already defined/);
});

test('folder diode selection refuses unsupported physical parameters', () => {
  const input = 'circuit\nV1 a 0 DC 1\nR1 a b 1k\nD1 b 0 old\n.model old D(IS=1e-14)\n.end';
  const files = {'good.lib':'.model good D(IS=2p RS=3)', 'bad.lib':'.model unsupported D(IS=2p UNKNOWN=3)'};
  const good = validateDiodeModelSelection(input, 'D1', {path:'good.lib',name:'good'}, files);
  assert.equal(good.ok, true);
  assert.equal(good.model.rs, 3);
  const bad = validateDiodeModelSelection(input, 'D1', {path:'bad.lib',name:'unsupported'}, files);
  assert.equal(bad.ok, false);
  assert.ok(bad.diagnostics.length);
});

test('folder model is rejected if editor cannot reconstruct its parameters', () => {
  const input = 'circuit\nV1 a 0 DC 1\nR1 a b 1k\nD1 b 0 old\n.model old D(IS=1e-14)\n.end';
  const files = {'large.lib':'.model large D(IS=0.1)'};
  const result = validateDiodeModelSelection(input,'D1',{path:'large.lib',name:'large'},files);
  assert.equal(result.ok,false);
  assert.ok(result.diagnostics.length);
});

test('folder diode retains the previous parameterized model for switching back', () => {
  const registry = createRegistry([analogDomain]), doc = createDocument({domain:'analog',registry}), stack = createCommandStack(doc);
  stack.addComponent({type:'diode',position:{x:0,y:0},params:{is:5e-13,n:1.3}});
  stack.transaction('folder', s => { s.setParam('D1','libraryFile','good.lib'); s.setParam('D1','libraryModel','good'); s.setParam('D1','modelLevel','folder-diode'); });
  const files = {'good.lib':'.model good D(IS=2p N=1.5)'};
  const text = buildNetlist(doc,{layout:true}).text, graph = parseNetlistText(text,{files});
  assert.equal(graph.ok,true,JSON.stringify(graph.diagnostics));
  const reopened = fromJSON({format:FORMAT,...graph.state},registry);
  assert.ok(Math.abs(reopened.getComponent('D1').params.is-5e-13)<1e-24);
  assert.equal(reopened.getComponent('D1').params.n,1.3);
  const next = createCommandStack(reopened);
  next.setParam('D1','modelLevel','spice-diode');
  assert.match(buildNetlist(reopened).text,/IS=500f N=1\.3/);
});

test('diode library filenames with spaces and UTF-8 survive layout round trip', () => {
  const files = {'modelos/diodo rápido.lib':'.model fast D(IS=2p)'};
  const input = 'circuit\nD1 a 0 old\n.model old D(IS=1p)\n.end';
  const selected = assignDiodeModelText(input,'D1',{path:'modelos/diodo rápido.lib',name:'fast'},files);
  const graph = parseNetlistText(selected,{files});
  assert.equal(graph.ok,true,JSON.stringify(graph.diagnostics));
  const comp = graph.state.components.find(c=>c.id==='D1');
  assert.equal(comp.params.libraryFile,'diodo rápido.lib');
  assert.equal(comp.params.modelLevel,'folder-diode');
  const doc = fromJSON({format:FORMAT,...graph.state},createRegistry([analogDomain]));
  const roundtrip = parseNetlistText(buildNetlist(doc,{layout:true}).text,{files});
  assert.equal(roundtrip.ok,true,JSON.stringify(roundtrip.diagnostics));
  assert.equal(roundtrip.state.components.find(c=>c.id==='D1').params.libraryFile,'diodo rápido.lib');
});
