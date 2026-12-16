import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {expandNetlistText, evaluateExpression, splitTokens, EXPAND_LIMITS} from '../assets/js/circuits/netlist-expand.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import { nearRel as near } from './helpers/harness.mjs';

const ev = (s, scope = {}) => evaluateExpression(s, new Map(Object.entries(scope)));
const errs = (r) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
const op = (netlist, files) => runCircuitAnalysis({kind: 'op', netlist, files}).result.nodeVoltages;

test('LTspice B voltage and current sources bind scoped parameters and preserve their orientation',()=>{
  const net=`B sources
V1 in 0 2
X1 in out1 cell gain=2
X2 in out2 cell gain=3
Btop out3 0 V=V(in)*2
R3 out3 0 1k
.subckt cell p q gain=1
Bv local 0 V={gain}*V(p)
Bi 0 q I=1m*V(local)
R1 q 0 1k
.ends
.end
`;
  const expanded=expandNetlistText(net);
  assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  assert.match(expanded.text,/E_eevl_Bv_X1 X1_local 0 VALUE=\{\(\(2\)\)\*V\(in\)\}/i);
  const result=op(net);
  near(result.out1,4);near(result.out2,6);near(result.out3,4);
});

test('B I(V) preserves current sign and private source scope across instances',()=>{
  const net='probe\nX1 a cell gain=1\nX2 b cell gain=2\n.subckt cell out gain=1\nV1 in 0 1\nR1 in 0 1k\nB1 out 0 V=1000*gain*I(V1)\nR2 out 0 1k\n.ends\n.end\n';
  const result=op(net);near(result.a,-1);near(result.b,-2);
  for(const source of ['I(R1)','I(Vmissing)']){
    const r=expandNetlistText('invalid\nB1 o 0 V='+source+'\n.end\n');
    assert.ok(errs(r).includes('behavioral-b-current'),JSON.stringify(r.diagnostics));
  }
  const dup=expandNetlistText('bad\nV1 a 0 1\nv1 b 0 2\nB1 o 0 V=I(V1)\n.end\n');
  assert.ok(errs(dup).includes('behavioral-b-current'));
  const repeated=expandNetlistText('probe\nV1 a 0 1\nB1 o 0 V=I(V1)+I(V1)\n.end\n');
  assert.equal((repeated.text.match(/^H_eevl_bprobe_/gim)??[]).length,1);
});

test('B I(V) avoids collisions and supports instantaneous linear feedback',()=>{
  const net='probe feedback\nV1 in 0 1\nR1 in out 1k\nB1 out 0 V=-500*I(V1)\nR2 __eevl_bprobe_1 0 1k\nH_eevl_bprobe_2 free 0 V1 1\n.end\n';
  const expanded=expandNetlistText(net);
  assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  assert.match(expanded.text,/H_eevl_bprobe_3 __eevl_bprobe_3 0 V1 1/i);
  near(op(net).out,1/3,1e-8);
});

test('B I(V) follows current in AC and transient',()=>{
  const net='probe AC\nV1 in 0 DC 1 AC 1\nR1 in 0 1k\nB1 out 0 V=-1000*I(V1)\nR2 out 0 1k\n.ac lin 1 1k 1k\n.end\n';
  const ac=runCircuitAnalysis({kind:'ac',netlist:net}).result;
  near(ac.magnitude.out[0],1);near(ac.phaseDeg.out[0],0);
  const tran=net.replace('V1 in 0 DC 1 AC 1','V1 in 0 PULSE(0 1 0 1u 1u 1m 2m)').replace('.ac lin 1 1k 1k','.tran 10u 0.5m');
  const r=runCircuitAnalysis({kind:'tran',netlist:tran}).result;
  assert.ok(r.converged);near(r.nodeVoltages.out.at(-1),1,1e-5);
});

test('B sources reject unsupported expressions and generated-name collisions',()=>{
  for(const expr of ['time','V(in)+']){
    const r=expandNetlistText(`bad\nB1 o 0 V=${expr}\n.end\n`);
    assert.ok(errs(r).includes('behavioral-expression'),JSON.stringify(r.diagnostics));
  }
  const collision=expandNetlistText('bad\nB1 o 0 V=1\nE_eevl_B1 o2 0 VALUE={1}\n.end\n');
  assert.ok(errs(collision).includes('behavioral-b-name-collision'));
});

test('B rejects LTspice boolean semantics but preserves exponentiation, comparison and E/G behavior',()=>{
  for(const expression of ['1^2','1&0','1|0','!0.25']){
    for(const source of [`B1 o 0 V=${expression}`, `.subckt cell o\nB1 o 0 V=${expression}\n.ends\nX1 o cell`]){
      const expanded=expandNetlistText(`test\n${source}\n.end\n`);
      assert.ok(errs(expanded).includes('behavioral-b-boolean'),JSON.stringify(expanded.diagnostics));
    }
  }
  near(op('test\nB1 o 0 V=2**3\nR1 o 0 1k\n.end\n').o,8);
  near(op('test\nB1 o 0 V=(1!=2)\nR1 o 0 1k\n.end\n').o,1);
  near(op('test\nE1 o 0 VALUE={IF(0.25,2^3,0)}\nR1 o 0 1k\n.end\n').o,8);
});

test('B current source Rpar follows instance parameter scope and rejects invalid or colliding values',()=>{
  const net=`B Rpar\nV1 in 0 1\nX1 in a cell rp=1k\nX2 in b cell rp=2k\n.subckt cell p q rp=3k\nB1 0 q I=1m*V(p) Rpar={rp}\n.ends\n.end\n`;
  const expanded=expandNetlistText(net);
  assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  const v=op(net);near(v.a,1);near(v.b,2);
  for(const value of ['0','-1','1/0','unknown']){
    const x=expandNetlistText(`bad\nB1 0 o I=1m Rpar={${value}}\n.end\n`);
    assert.ok(errs(x).length,`${value}: ${JSON.stringify(x.diagnostics)}`);
  }
  for(const card of ['B1 0 o V=1 Rpar=1k','B1 0 o I=1m Rpar=1k Rpar=2k']){
    assert.ok(errs(expandNetlistText(`bad\n${card}\n.end\n`)).length,card);
  }
  const collision=expandNetlistText('bad\nB1 0 o I=1m Rpar=1k\nR_eevl_B1 o 0 1k\n.end\n');
  assert.ok(errs(collision).includes('behavioral-b-name-collision'));
});

test('B current source Cpar resolves instance scope, either attribute order, and rejects invalid values',()=>{
  const source=`B Cpar
V1 in 0 DC 1 AC 1
X1 in out cell cp=1u
.subckt cell p q cp=2u
B1 0 q I=1m*V(p) Cpar={cp} Rpar=2k
.ends
R1 out 0 2k
.ac lin 1 100 100
.end
`;
  const expanded=expandNetlistText(source);
  assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  assert.match(expanded.text,/C_eevl_B1_X1 0 out /i);
  const swapped=source.replace('Cpar={cp} Rpar=2k','Rpar=2k Cpar={cp}');
  assert.deepEqual(errs(expandNetlistText(swapped)),[]);
  const a=runCircuitAnalysis({kind:'ac',netlist:source}).result;
  near(a.operatingPoint.nodeVoltages.out,1);
  near(a.magnitude.out[0],1/Math.hypot(1,2*Math.PI*100*1e-3),1e-8);
  near(a.phaseDeg.out[0],-Math.atan(2*Math.PI*100*1e-3)*180/Math.PI,1e-8);
  const tr=source.replace('DC 1 AC 1','PULSE(0 1 0 1p 1p 1 2)').replace('.ac lin 1 100 100','.tran 10u 5m');
  const t=runCircuitAnalysis({kind:'tran',netlist:tr}).result;
  assert.ok(t.converged);let worst=0;
  t.time.forEach((time,i)=>{if(time>0)worst=Math.max(worst,Math.abs(t.nodeVoltages.out[i]-(1-Math.exp(-time/1e-3))));});
  assert.ok(worst<5e-3,`worst error ${worst}`);
  for(const value of ['0','-1','1/0','unknown']){
    const x=expandNetlistText(`bad\nB1 0 o I=1m Cpar={${value}}\n.end\n`);
    assert.ok(errs(x).length,`${value}: ${JSON.stringify(x.diagnostics)}`);
  }
  for(const card of ['B1 0 o V=1 Cpar=1u','B1 0 o I=1m Cpar=1u Cpar=2u'])
    assert.ok(errs(expandNetlistText(`bad\n${card}\n.end\n`)).length,card);
  const collision=expandNetlistText('bad\nB1 0 o I=1m Cpar=1u\nC_eevl_B1 o 0 1u\n.end\n');
  assert.ok(errs(collision).includes('behavioral-b-name-collision'));
});

test('B current source Rpar participates in AC and transient analyses',()=>{
  const ac='B Rpar AC\nV1 in 0 DC 1 AC 1\nB1 0 out I=1m*V(in) Rpar=2k\nR1 out 0 2k\n.ac lin 1 1k 1k\n.end\n';
  const a=runCircuitAnalysis({kind:'ac',netlist:ac}).result;
  near(a.operatingPoint.nodeVoltages.out,1);near(a.magnitude.out[0],1);near(a.phaseDeg.out[0],0);
  const tr='B Rpar tran\nV1 in 0 PULSE(0 1 0 1p 1p 1 2)\nB1 0 out I=1m*V(in) Rpar=2k\nR1 out 0 2k\nC1 out 0 1u\n.tran 10u 5m\n.end\n';
  const t=runCircuitAnalysis({kind:'tran',netlist:tr}).result;
  assert.ok(t.converged);let worst=0;
  t.time.forEach((time,i)=>{if(time>0)worst=Math.max(worst,Math.abs(t.nodeVoltages.out[i]-(1-Math.exp(-time/1e-3))));});
  assert.ok(worst<5e-3,`worst error ${worst}`);
});

test('editor imports B voltage and current sources',()=>{
  const voltage=parseNetlistText('B voltage\nB1 o 0 V=2\nR1 o 0 1k\n.end\n');
  assert.equal(voltage.ok,true,JSON.stringify(voltage.diagnostics));
  const current=parseNetlistText('B current\nB1 o 0 I=1m\nR1 o 0 1k\n.end\n');
  assert.equal(current.ok,true,JSON.stringify(current.diagnostics));
  assert.ok(current.state.components.some(c => c.type === 'behavioral_current_source'));
  const probe=parseNetlistText('B probe\nV1 a 0 1\nR1 a 0 1k\nB1 o 0 V=I(V1)\n.end\n');
  assert.equal(probe.ok,true,JSON.stringify(probe.diagnostics));
});

test('B sources inside a subcircuit give the analytic small-signal gain in AC',()=>{
  const net=`B AC
V1 in 0 DC 2 AC 1
X1 in out cell
.subckt cell p q
Bv mid 0 V=V(p)*V(p)
Bi 0 q I=1m*V(mid)
R1 q 0 1k
.ends
.ac lin 1 1k 1k
.end
`;
  const r=runCircuitAnalysis({kind:'ac',netlist:net}).result;
  near(r.operatingPoint.nodeVoltages.out,4,1e-6);
  near(r.magnitude.out[0],4,1e-9);
  near(r.phaseDeg.out[0],0,1e-9);
});

test('B current source in transient charges an RC with the analytic time constant',()=>{
  const net=`B transient
V1 in 0 PULSE(0 1 0 1p 1p 1 2)
B1 0 out I=1m*V(in)
R1 out 0 1k
C1 out 0 1u
.tran 10u 5m
.end
`;
  const r=runCircuitAnalysis({kind:'tran',netlist:net}).result;
  assert.ok(r.converged);
  let worst=0;
  r.time.forEach((t,i)=>{if(t>0)worst=Math.max(worst,Math.abs(r.nodeVoltages.out[i]-(1-Math.exp(-t/1e-3))));});
  assert.ok(worst<5e-3,`worst error ${worst}`);
  near(r.time.at(-1),5e-3,1e-9);
});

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

test('B IF uses LTspice threshold, nested .func and keeps E/G semantics',()=>{
  const net=`IF semantics
.func choose(x) {if(x,if(x>1,7,6),5)}
V1 in 0 DC 0.5 AC 1
B1 a 0 V=choose(V(in))
B2 b 0 V=if(0.4999,1,2)
B3 c 0 V=if(0.5,3,4)
E1 d 0 VALUE={if(0.25,8,9)}
R1 a 0 1k
R2 b 0 1k
R3 c 0 1k
R4 d 0 1k
.end
`;
  const out=op(net);near(out.a,6);near(out.b,2);near(out.c,3);near(out.d,8);
  const boundary=net.replace('.end','.ac lin 1 1k 1k\n.end');
  assert.throws(()=>runCircuitAnalysis({kind:'ac',netlist:boundary}),e=>e.code==='AC_BEHAVIORAL_NONDIFFERENTIABLE');
  for(const expression of ['if(1,2)','if(1,,3)','if(1,2,3,4)','if(1,2,3']){
    const r=expandNetlistText(`bad\nB1 o 0 V=${expression}\n.end\n`);
    assert.ok(errs(r).length,expression);
  }
});


test('soft limiter width can be stepped through zero',()=>{
  const net=`step soft width\n.param w=0\n.func lim(x) {dnlim(x,0,w)}\nV1 in 0 0\nB1 out 0 V=lim(V(in))\nR1 out 0 1k\n.step param w list 0 1\n.end\n`;
  const r=runCircuitAnalysis({kind:'op',netlist:net});
  near(r.steps.runs[0].result.nodeVoltages.out,0);
  near(r.steps.runs[1].result.nodeVoltages.out,Math.exp(-1));
});


test('LTspice E/G VALUE accepts optional equals with scoped functions',()=>{
  const net=`VALUE without equals\nV1 in 0 DC 1 AC 1\nX1 in a b cell gain=2\nR1 a 0 1k\nR2 b 0 1k\n.subckt cell p o1 o2 gain=1\n.func f(x) {gain*x}\nE1 o1 0 VALUE {f(V(p))}\nG1 0 o2 VALUE {1m*f(V(p))}\n.ends\n.ac lin 1 1k 1k\n.end\n`;
  const expanded=expandNetlistText(net);assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  assert.match(expanded.text,/E1_X1 a 0 VALUE=\{/i);assert.match(expanded.text,/G1_X1 0 b VALUE=\{/i);
  const dc=op(net);near(dc.a,2);near(dc.b,2);
  const cond=op('conditions\nE1 a 0 VALUE {if(0.25,1,2)}\nG1 0 b VALUE {1m*if(0.5,3,4)}\nE2 c 0 VALUE={if(0.25,5,6)}\nR1 a 0 1k\nR2 b 0 1k\nR3 c 0 1k\n.end\n');near(cond.a,2);near(cond.b,3);near(cond.c,5);
  assert.ok(errs(expandNetlistText('bad\nE1 out 0 VALUE {1^2}\n.end\n')).includes('behavioral-b-boolean'));
  const ac=runCircuitAnalysis({kind:'ac',netlist:net}).result;near(ac.magnitude.a[0],2);near(ac.magnitude.b[0],2);
  for(const bad of ['VALUE 2','VALUE {V(in)} extra','VALUE = V(in)']){
    assert.throws(()=>runCircuitAnalysis({kind:'op',netlist:`bad\nE1 out 0 ${bad}\nR1 out 0 1k\n.end\n`}),undefined,bad);
  }
});


test('behavioral DDT reports its unsupported dynamic model explicitly',()=>{
  for(const source of ['G1 out 0 VALUE {V(in)*ddt(V(in))} Rpar=1Meg','.func f(x) {ddt(x)}\nG1 out 0 VALUE {f(V(in))}']){
    const r=expandNetlistText(`ddt\n${source}\n.end\n`);
    assert.ok(errs(r).includes('behavioral-ddt-unsupported'),JSON.stringify(r.diagnostics));
  }
});

test('G VALUE supports Rpar and Cpar with scoped parameters and rejects invalid cases',()=>{
  const net=`G parallel\nV1 in 0 DC 1 AC 1\nX1 in out cell rp=1k cp=1u\nR1 out 0 1k\n.subckt cell p o rp=2k cp=2u\nG1 0 o VALUE {1m*V(p)} Cpar={cp} Rpar={rp}\n.ends\n.ac lin 1 100 100\n.end\n`;
  const exp=expandNetlistText(net);assert.deepEqual(errs(exp),[],JSON.stringify(exp.diagnostics));
  assert.match(exp.text,/R_eevl_G1_X1 0 out/i);assert.match(exp.text,/C_eevl_G1_X1 0 out/i);
  near(op(net).out,0.5);const ac=runCircuitAnalysis({kind:'ac',netlist:net}).result;
  near(ac.magnitude.out[0],1/Math.hypot(2,2*Math.PI*100*0.001),1e-8);
  for(const attrs of ['Rpar=-1','Rpar=0','Cpar=0','Rpar=1k Rpar=2k','Rpar=1k bad=2']){
    const r=expandNetlistText(`bad\nG1 0 o VALUE {1m} ${attrs}\n.end\n`);
    assert.ok(errs(r).length,attrs);
  }
  const collision=expandNetlistText('bad\nG1 0 o VALUE {1m} Rpar=1k\nR_eevl_G1 o 0 1k\n.end\n');
  assert.ok(errs(collision).includes('behavioral-b-name-collision'));
  near(op('if\nG1 0 o VALUE {1m*if(0.25,1,2)} Rpar=1k\nR1 o 0 1k\n.end\n').o,1);
  near(op('if\nG1 0 o VALUE={1m*if(0.25,1,2)} Rpar=1k\nR1 o 0 1k\n.end\n').o,0.5);
});

test('same-terminal constant DDT is normalized as an exact capacitor',()=>{
  const net=`DDT capacitor\n.param cp=1u\nV1 in 0 DC 1 AC 1\nR1 in out 1k\nG1 out 0 VALUE {cp*ddt(V(out))} Rpar=1Meg\n.ac lin 1 1k 1k\n.end\n`;
  const expanded=expandNetlistText(net);assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  assert.ok(expanded.diagnostics.some(d=>d.code==='behavioral-ddt-capacitor'&&d.severity==='info'));
  assert.match(expanded.text,/C_eevl_ddt_G1 out 0 0\.000001/i);assert.match(expanded.text,/R_eevl_G1 out 0 1000000/i);
  const dc=op(net);near(dc.out,1000/1001,1e-8);
  const stepped=runCircuitAnalysis({kind:'ac',netlist:net.replace('.end','.step param cp list 1u 2u\n.end')});
  near(stepped.steps.runs[0].result.magnitude.out[0],1/Math.hypot(1.001,2*Math.PI),1e-8);
  near(stepped.steps.runs[1].result.magnitude.out[0],1/Math.hypot(1.001,4*Math.PI),1e-8);
  const ac=runCircuitAnalysis({kind:'ac',netlist:net}).result;near(ac.magnitude.out[0],1/Math.hypot(1.001,2*Math.PI),1e-8);
  const braced=expandNetlistText('braced\nB1 o 0 I={1u}*ddt(V(o))\n.end\n');assert.deepEqual(errs(braced),[],JSON.stringify(braced.diagnostics));assert.match(braced.text,/C_eevl_ddt_G_eevl_B1/i);
  const scoped=`DDT local\nV1 in 0 DC 1 AC 1\nX1 in a cell cap=1u\nX2 in b cell cap=2u\n.subckt cell p o cap=1n\nR1 p o 1k\nB1 o 0 I={cap}*ddt(V(o,0))\n.ends\n.ac lin 1 1k 1k\n.end\n`;
  const r=expandNetlistText(scoped);assert.deepEqual(errs(r),[],JSON.stringify(r.diagnostics));
  assert.match(r.text,/C_eevl_ddt_G_eevl_B1_X1/i);assert.match(r.text,/C_eevl_ddt_G_eevl_B1_X2/i);
  const a=runCircuitAnalysis({kind:'ac',netlist:scoped}).result;near(a.magnitude.a[0],1/Math.hypot(1,2*Math.PI),1e-8);near(a.magnitude.b[0],1/Math.hypot(1,4*Math.PI),1e-8);
  for(const body of ['-1u*ddt(V(o))','0*ddt(V(o))'])assert.ok(errs(expandNetlistText(`bad\nG1 o 0 VALUE {${body}}\n.end\n`)).includes('behavioral-ddt-coefficient'));
  for(const body of ['V(o)*ddt(V(o))','ddt(V(o))+1'])assert.ok(errs(expandNetlistText(`bad\nG1 o 0 VALUE {${body}}\n.end\n`)).includes('behavioral-ddt-unsupported'));
  const duplicate=expandNetlistText('bad\nG1 o 0 VALUE {1u*ddt(V(o))}\nG1 a 0 VALUE={1}\n.end\n');assert.ok(errs(duplicate).includes('behavioral-ddt-name-collision'));
  const collision=expandNetlistText('bad\nG1 o 0 VALUE {1u*ddt(V(o))}\nC_eevl_ddt_G1 a 0 1u\n.end\n');assert.ok(errs(collision).includes('behavioral-b-name-collision'));
});

test('constant controlled DDT preserves input isolation, scope and name safety',()=>{
  const net=`controlled DDT\nV1 drive 0 DC 0 AC 1\nRctrl drive in 1k\nX1 in a cell cap=1u\nX2 in b cell cap=2u\n.subckt cell control out cap=1n\nG1 out 0 VALUE {cap*ddt(V(control))}\nR1 out 0 1k\n.ends\n.ac lin 1 100 100\n.end\n`;
  const expanded=expandNetlistText(net);assert.deepEqual(errs(expanded),[],JSON.stringify(expanded.diagnostics));
  const ac=runCircuitAnalysis({kind:'ac',netlist:net}).result;near(ac.magnitude.a[0],2*Math.PI*100*0.001,1e-8);near(ac.magnitude.b[0],2*Math.PI*100*0.002,1e-8);
  near(ac.phaseDeg.a[0],-90,1e-8);near(ac.phaseDeg.b[0],-90,1e-8);
  const stepNet=net.replace('X1 in a cell cap=1u','X1 in a cell cap={cp}').replace(/\.end\s*$/i,'.param cp=1u\n.step param cp list 1u 2u\n.end');
  const stepped=runCircuitAnalysis({kind:'ac',netlist:stepNet});near(stepped.steps.runs[0].result.magnitude.a[0],2*Math.PI*100*0.001,1e-8);near(stepped.steps.runs[1].result.magnitude.a[0],2*Math.PI*100*0.002,1e-8);
  assert.equal(expanded.diagnostics.filter(d=>d.code==='behavioral-ddt-capacitor').length,2);
  const reserved='collision\nV1 in 0 0\nR1 __eevl_ddt_1_a 0 1k\nV_eevl_ddt_2 x 0 0\nG1 out 0 VALUE {1u*ddt(V(in))}\nR2 out 0 1k\n.end\n';
  const r=expandNetlistText(reserved);assert.deepEqual(errs(r),[],JSON.stringify(r.diagnostics));assert.match(r.text,/E_eevl_ddt_3/i);
  const duplicate=expandNetlistText('bad\nG1 out 0 VALUE {1u*ddt(V(in))}\nG1 a 0 VALUE={1}\n.end\n');assert.ok(errs(duplicate).includes('behavioral-ddt-name-collision'));
  const invalid=expandNetlistText('bad\nG1 out 0 VALUE {V(in)*ddt(V(in))}\n.end\n');assert.ok(errs(invalid).includes('behavioral-ddt-unsupported'));
  const uicNet=net.replace('.ac lin 1 100 100','.tran 1u 10u');
  assert.throws(()=>runCircuitAnalysis({kind:'tran',netlist:uicNet,options:{tran:{tstep:1e-6,tstop:1e-5,uic:true}}}),e=>e.code==='DDT_CONTROLLED_UIC_UNSUPPORTED');
});
