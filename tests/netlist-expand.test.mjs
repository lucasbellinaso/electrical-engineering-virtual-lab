import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {expandNetlistText, evaluateExpression, splitTokens, EXPAND_LIMITS} from '../assets/js/circuits/netlist-expand.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const ev = (s, scope = {}) => evaluateExpression(s, new Map(Object.entries(scope)));
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const errs = (r) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
const op = (netlist, files) => runCircuitAnalysis({kind: 'op', netlist, files}).result.nodeVoltages;

test('behavioral E/G keep runtime expressions, map probe nodes and bind each instance scope',()=>{
  const source=`Behavioral scope
.global rail
.param gain=99
.subckt inner VC+ VC- OUT params: gain=2
G1 OUT 0 VALUE={LIMIT(gain*V(VC+,VC-), V(local,rail), 1E-3)}
E1 local 0 VALUE={IF(V(VC+,0)>0, V(VC-,local)*gain, TEMP-27)}
.ends inner
X1 input1 0 output1 inner gain=3
X2 input2 0 output2 inner gain=4
.end
`;
  const r=expandNetlistText(source);
  assert.deepEqual(errs(r),[],JSON.stringify(r.diagnostics));
  assert.match(r.text,/G1_X1 output1 0 VALUE=\{LIMIT\(\(3\)\*V\(input1,0\), V\(X1_local,rail\), 1E-3\)\}/i);
  assert.match(r.text,/G1_X2 output2 0 VALUE=\{LIMIT\(\(4\)\*V\(input2,0\), V\(X2_local,rail\), 1E-3\)\}/i);
  assert.match(r.text,/E1_X1 X1_local 0 VALUE=\{IF\(V\(input1,0\)>0, V\(0,X1_local\)\*\(3\), TEMP-27\)\}/i);
  assert.doesNotMatch(r.text,/V\(VC[+-]/i);
});

test('behavioral E/G handle top-level constants and reject invalid or unknown expressions',()=>{
  const r=expandNetlistText('test\n.param gain=-3\nG1 out 0 VALUE={gain*V(in)}\nE1 other 0 VALUE={1E-3+gain}\n.end\n');
  assert.deepEqual(errs(r),[]);
  assert.match(r.text,/G1 out 0 VALUE=\{\(-3\)\*V\(in\)\}/i);
  assert.match(r.text,/E1 other 0 VALUE=\{1E-3\+\(-3\)\}/i);
  for(const expression of ['NOPE(V(in))','MISSING*V(in)','V(in,)', 'V(in)+']){
    const bad=expandNetlistText(`test\nG1 out 0 VALUE={${expression}}\n.end\n`);
    assert.ok(errs(bad).includes('behavioral-expression'),expression);
  }
  assert.ok(errs(expandNetlistText('test\nG1 out 0 VALUE={1;evil}\n.end\n')).length);
});

test('PSpice E/G TABLE cards expand into behavioral sources and run with interpolation',()=>{
  const voltage=`voltage table
V1 in 0 DC 0.5
E1 out 0 TABLE {(V(in))} = (0,0) +(1,2)
R1 out 0 1k
.end
`;
  const expanded=expandNetlistText(voltage);
  assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  assert.match(expanded.text,/E1 out 0 VALUE=\{TABLE\(\(V\(in\)\),0,0,1,2\)\}/i);
  near(op(voltage).out,1);
  const current=`current table
V1 in 0 DC 0.5
G1 out 0 TABLE {ABS(V(in))} = (0,0) (1,0.5) (2,2.5)
R1 out 0 1
.end
`;
  near(op(current).out,-0.25);
  const bad=expandNetlistText('bad\nE1 out 0 TABLE {V(in)} = (0,0)\n.end\n');
  assert.ok(errs(bad).includes('behavioral-table'),JSON.stringify(bad.diagnostics));
  assert.throws(()=>op('bad\nV1 in 0 0\nE1 out 0 TABLE {V(in)} = (0,0) (0,1)\nR1 out 0 1k\n.end\n'),/strictly increasing/i);
});

test('subcircuit-local model names are unique after flattening',()=>{
  const source=`local models
V1 a 0 1
X1 a b cell1
X2 a c cell2
.subckt cell1 p q
D1 p q dm
.model dm D(IS=1e-12)
.model rm RES(TCE=0 T_ABS=-273.15)
R1 p q rm 1k
.ends cell1
.subckt cell2 p q
D1 p q dm
.model dm D(IS=2e-12)
.ends cell2
.end`;
  const r=expandNetlistText(source);
  assert.deepEqual(errs(r),[],JSON.stringify(r.diagnostics));
  assert.match(r.text,/\.model dm_X1 D\(IS=1e-12\)/i);
  assert.match(r.text,/D1_X1 a b dm_X1/i);
  assert.match(r.text,/R1_X1 a b rm_X1 1k/i);
  assert.match(r.text,/\.model rm_X1 RES\(TCE=0 T_ABS=-273\.15\)/i);
  assert.match(r.text,/\.model dm_X2 D\(IS=2e-12\)/i);
  assert.match(r.text,/D1_X2 a c dm_X2/i);
});

test('BJT substrate and internal nodes are mapped per instance without treating area as a node', () => {
  const input = `four terminals
.subckt amp input output supply
Q1 output input local supply np
Q2 output input local local np
Q3 output input local np 2
R1 local 0 1k
.ends amp
X1 a b v amp
X2 c d w amp
.end
`;
  const result = expandNetlistText(input);
  assert.deepEqual(errs(result), []);
  assert.match(result.text, /Q1_X1 b a X1_local v np/);
  assert.match(result.text, /Q2_X1 b a X1_local X1_local np/);
  assert.match(result.text, /Q3_X1 b a X1_local np 2/);
  assert.match(result.text, /Q1_X2 d c X2_local w np/);
  assert.match(result.text, /R1_X2 X2_local 0 1k/);
});

test('nodeset inside a subcircuit maps private nodes independently per instance',()=>{
  const input=`private nodeset\nV1 a 0 1\nX1 a b fixture\nX2 a c fixture\n.subckt fixture p q\nR1 p private 1k\nR2 private q 1k\n.nodeset private 0.2\n.ends fixture\n.end`;
  const result=expandNetlistText(input);
  assert.deepEqual(errs(result),[]);
  assert.match(result.text,/\.nodeset V\(X1_private\)=0\.2/i);
  assert.match(result.text,/\.nodeset V\(X2_private\)=0\.2/i);
  assert.equal((result.text.match(/\.nodeset/gi)||[]).length,2);
});

test('PSpice PWR evaluates absolute-base powers for model parameters',()=>{
  near(ev('1.184*PWR(80,2)'),7577.6);
  near(ev('PWR(-3,2)'),9);
});

const opampalDeck = new URL('../../xyce-access/opampal-upstream.cir', import.meta.url);
test('the original OPAMPAL deck expands its four amplifier instances', {skip: !existsSync(opampalDeck)}, () => {
  const result = expandNetlistText(readFileSync(opampalDeck, 'utf8'));
  assert.deepEqual(errs(result), []);
  assert.doesNotMatch(result.text, /^\s*(?:\.subckt|\.ends|x[abcd]\s)/im);
  assert.match(result.text, /QA_XA 800 301 XA_1 900 MN/);
  assert.match(result.text, /QA_XB 800 302 XB_1 900 MN/);
  assert.match(result.text, /R4_XD XD_11 305 150/);
  assert.match(result.text, /\.print tran \{v\(301\)\+6\}/i);
  assert.equal((result.text.match(/^Q\S+_X[ABCD]\s/gm) ?? []).length, 148);
});

test('mutually recursive subcircuits are rejected rather than partially flattened', () => {
  const result = expandNetlistText('cycle\n.subckt a p\nX1 p b\n.ends\n.subckt b p\nX2 p a\n.ends\nX0 n a\n.end\n');
  assert.ok(errs(result).includes('recursive-subckt'));
});

test('expressions: precedence, SPICE suffixes, parameters, functions; errors are readable', () => {
  near(ev('1+2*3'), 7); near(ev('(1+2)*3'), 9); near(ev('2^3^2'), 512); near(ev('-2^2'), -4); near(ev('2**3'), 8);
  near(ev('1k*2'), 2000); near(ev('10meg/1k'), 1e4); near(ev('4.7u*1e3'), 4.7e-3); near(ev('1/(2*pi*r*c)', {r: 1e3, c: 1e-6}), 159.15494309189535);
  near(ev('sqrt(16)+abs(-2)+max(1,5)+min(4,9)+pow(2,3)+atan2(0,1)'), 4 + 2 + 5 + 4 + 8);
  near(ev('log(1000)+ln(1)'), 3);
  assert.throws(() => ev('1/0'), /Division by zero/); assert.throws(() => ev('foo+1'), /Unknown parameter "foo"/); assert.throws(() => ev('bar(1)'), /Unknown function/);
  assert.throws(() => ev('(1+2'), /Missing \)/); assert.throws(() => ev('1 2'), /Unexpected/); assert.throws(() => ev('sqrt(1,2)'), /argument/);
  assert.throws(() => ev('x'.repeat(EXPAND_LIMITS.maxExpression + 1)), /too long/);
});

test('tokens: braces and quotes stay whole, name = value is joined', () => {
  assert.deepEqual(splitTokens('X1 a b amp gain = {2 * k} r=\'1k + 1\''), ['X1', 'a', 'b', 'amp', 'gain={2 * k}', "r='1k + 1'"]);
});

test('nothing to expand: the text comes back untouched', () => {
  const t = 'plain\nV1 a 0 1\nR1 a 0 1k\n.end\n';
  const r = expandNetlistText(t);
  assert.equal(r.expanded, false); assert.equal(r.text, t);
});

test('.param: global parameters with expressions in braces and quotes reach every card, including directives', () => {
  const t = 'p\n.param vin=10 rtop=2k\n.param rbot={rtop/2}\nV1 a 0 {vin}\nR1 a m {rtop}\nR2 m 0 \'rbot\'\n.end\n';
  const r = expandNetlistText(t);
  assert.ok(r.expanded && !errs(r).length, JSON.stringify(r.diagnostics));
  assert.match(r.text, /V1 a 0 10\nR1 a m 2000\nR2 m 0 1000\n\.end/);
  near(op(t).m, 10 / 3);
  assert.deepEqual(errs(expandNetlistText('p\nR1 a 0 {nope}\n.end\n')), ['bad-expression']);
});

test('.subckt with parameters: defaults, overrides in the instance, expressions, and each instance is independent', () => {
  const t = `divider with parameters
V1 in 0 12
X1 in mid div rtop=3k
X2 mid out div
R9 out 0 1k
.subckt div a b rtop=1k rbot={rtop/2}
R1 a m {rtop}
R2 m b {rbot}
.ends
.end
`;
  const r = expandNetlistText(t);
  assert.ok(!errs(r).length, JSON.stringify(r.diagnostics));
  assert.match(r.text, /R1_X1 in X1_m 3000/); assert.match(r.text, /R2_X1 X1_m mid 1500/); assert.match(r.text, /R1_X2 mid X2_m 1000/); assert.match(r.text, /R2_X2 X2_m out 500/);
  const v = op(t);   // chain in -3k-1.5k- mid -1k-0.5k- out -1k- 0: 12 V over 7 k
  near(v.out, 12 * 1 / 7); near(v.mid, 12 * 2.5 / 7);
  assert.deepEqual(errs(expandNetlistText('t\nV1 a 0 1\nX1 a b d nope=1\nR1 b 0 1\n.subckt d p q\nR1 p q 1\n.ends\n.end\n')), ['unknown-subckt-param']);
  assert.deepEqual(errs(expandNetlistText('t\nV1 a 0 1\nX1 a b d w=1\nR1 b 0 1\n.subckt d p q w=1\nR1 p q 1\n.ends\n.end\n')), []);
  assert.deepEqual(errs(expandNetlistText('t\nV1 a 0 1\nX1 a b d\nR1 b 0 1\n.subckt d p q params: w\nR1 p q 1\n.ends\n.end\n')), ['subckt-syntax']);
});

test('.subckt: definitions inside another one are private to it, .global nodes are shared, nested instances flatten recursively', () => {
  const t = `nested
V1 a 0 5
X1 a b outer
R9 b 0 1k
.global vbias
V2 vbias 0 2
.subckt outer p q
.subckt inner x y
R1 x y 1k
R2 y vbias 1k
.ends
X7 p q inner
R0 q 0 10k
.ends
.end
`;
  const r = expandNetlistText(t);
  assert.ok(!errs(r).length, JSON.stringify(r.diagnostics));
  assert.match(r.text, /R1_X7_X1 a b 1k/); assert.match(r.text, /R2_X7_X1 b vbias 1k/); assert.match(r.text, /R0_X1 b 0 10k/);
  assert.deepEqual(errs(expandNetlistText('t\nV1 a 0 1\nX1 a b inner\nR1 b 0 1\n.subckt outer p q\n.subckt inner x y\nR1 x y 1\n.ends\nR2 p q 1\n.ends\n.end\n')), ['unknown-subckt']);
  assert.ok(errs(expandNetlistText('t\nV1 a 0 1\nX1 a r\n.subckt r p\nX1 p r\n.ends\n.end\n')).includes('recursive-subckt'));
});

const LIB = `* vendor-like library
.model dfast D(IS=1e-12 N=1.5)
.lib typical
.model dsmall D(IS=1e-15 N=1)
.subckt rect in out
D1 in out dsmall
.ends
.endl typical
.lib corner
.model dsmall D(IS=1e-9 N=1)
.endl corner
.subckt pad a b
R1 a b 100
.ends pad
`;
test('.include and .lib: files by base name, sections chosen by name, a plain include skips the sections, the circuit solves', () => {
  const files = {'models/parts.lib': LIB};
  const inc = 'i\nV1 in 0 5\n.include "parts.lib"\nX1 in out pad\nR2 out 0 100\n.end\n';
  const r = expandNetlistText(inc, {files});
  assert.ok(!errs(r).length, JSON.stringify(r.diagnostics));
  assert.doesNotMatch(r.text, /dsmall/); assert.match(r.text, /\.model dfast D\(IS=1e-12 N=1.5\)/);
  near(op(inc, files).out, 2.5);
  const lib = 'l\nV1 in 0 5\n.lib "parts.lib" typical\nX1 in out rect\nR2 out 0 1k\n.end\n';
  const t = expandNetlistText(lib, {files});
  assert.ok(!errs(t).length, JSON.stringify(t.diagnostics)); assert.match(t.text, /\.model dsmall D\(IS=1e-15 N=1\)/); assert.doesNotMatch(t.text, /IS=1e-9/);
  const out = op(lib, files).out; assert.ok(out > 4 && out < 4.8, `diode drop: ${out}`);
  assert.match(expandNetlistText(lib.replace('typical', 'corner'), {files}).text, /IS=1e-9/);
  assert.ok(errs(expandNetlistText(lib.replace('typical', 'nosuch'), {files})).includes('lib-section-not-found'));
});

test('.include and .lib: missing files, no files at all, cycles and wrong syntax are reported', () => {
  assert.deepEqual(errs(expandNetlistText('t\n.include "x.lib"\nR1 a 0 1\n.end\n')), ['include-unavailable']);
  assert.deepEqual(errs(expandNetlistText('t\n.include "x.lib"\nR1 a 0 1\n.end\n', {files: {'y.lib': ''}})), ['include-not-found']);
  assert.deepEqual(errs(expandNetlistText('t\n.include a.lib\n.end\n', {files: {'a.lib': '.include b.lib\n', 'b.lib': '.include a.lib\n'}})), ['include-cycle']);
  assert.deepEqual(errs(expandNetlistText('t\n.include\n.end\n', {files: {'a.lib': ''}})), ['include-syntax']);
  assert.throws(() => runCircuitAnalysis({kind: 'op', netlist: 't\n.include "x.lib"\nR1 a 0 1\n.end\n'}), (e) => e.code === 'PARSE_ERROR' && e.subcode === 'include-unavailable' && e.lineNumber === 2);
});

test('the editor reads the same expanded netlist (parameters and library files) into its diagram', () => {
  const t = 'e\nV1 in 0 5\n.include parts.lib\nX1 in out pad\nR2 out 0 {rl}\n.param rl=100\n.end\n';
  const r = parseNetlistText(t, {files: {'parts.lib': LIB}});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const ids = r.state.components.filter((c) => c.type !== 'ground').map((c) => c.id).sort();
  assert.deepEqual(ids, ['R1_X1', 'R2', 'V1']); assert.equal(r.state.components.find((c) => c.id === 'R2').params.value, 100);
  assert.ok(parseNetlistText(t).diagnostics.some((d) => d.code === 'include-unavailable'), 'without files the include is an error, never ignored');
});
