import test from 'node:test';
import assert from 'node:assert/strict';
import {expandNetlistText,EXPAND_LIMITS} from '../assets/js/circuits/netlist-expand.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const errors = text => expandNetlistText(text).diagnostics.filter(d => d.severity === 'error');
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9, `${a} != ${b}`);

test('.func uses dynamic parameters, definitions after use, nested calls and continuation lines',()=>{
  const net=`func
.param k=2
V1 in 0 2
B0 top 0 V=compose(V(in))
X1 in a outer k=3
X2 in b outer k=5
R0 top 0 1k
.func globalf(x) {x*k}
.func compose(x) {
+ globalf(x)+x
+ }
.subckt outer p o k=1
.func localf(x) {compose(x)+k}
B1 o 0 V=localf(V(p))
R1 o 0 1k
.ends
.end
`;
  const r=runCircuitAnalysis({kind:'op',netlist:net});
  near(r.result.nodeVoltages.top,6);
  near(r.result.nodeVoltages.a,11);
  near(r.result.nodeVoltages.b,17);
});

test('local function does not escape into an unrelated global subcircuit',()=>{
  const net='scope\nV1 in 0 1\nX1 in out outer\n.subckt outer p o\n.func localf(x) {x*2}\nX2 p o inner\n.ends\n.subckt inner p o\nB1 o 0 V=localf(V(p))\n.ends\n.end\n';
  assert.ok(errors(net).length, 'unavailable local function must not be silently inherited');
});

test('.func rejects malformed, recursive, reserved and unsafe constructs',()=>{
  for(const def of [
    '.func f(x,x) {x}', '.func if(x) {x}', '.func table(x) {x}',
    '.func f(x) {v(x)}', '.func f(x) {i(x)}', '.func f(x {x}',
  ]) assert.ok(errors(`bad\n${def}\n.end\n`).length,def);
  for(const body of [
    '.func f(x) {f(x)}', '.func f(x) {g(x)}\n.func g(x) {f(x)}',
  ]) assert.ok(errors(`bad\n${body}\nB1 o 0 V=f(1)\n.end\n`).some(d=>d.code==='func-expansion'),body);
  assert.ok(errors('bad\n.func f(x,y) {x+y}\nB1 o 0 V=f(1)\n.end\n').some(d=>d.code==='func-expansion'));
});

test('.func cannot smuggle LTspice boolean operators into B expressions',()=>{
  for(const expression of ['x^2','x&1','!x']){
    const r=errors(`bad\n.func f(x) {${expression}}\nB1 o 0 V=f(0.25)\n.end\n`);
    assert.ok(r.some(d=>d.code==='behavioral-b-boolean'),JSON.stringify(r));
  }
});

test('.func accepts behavioral TABLE, parameter functions and stepped values',()=>{
  const net=`functions
.func scale(x) {x*2}
.func curve(x) {table(x,0,0,1,2)}
.param k={scale(1)}
V1 in 0 DC 0.5
B1 out 0 V=curve(V(in))*k
R1 out 0 1k
.step param k list 2 3
.end
`;
  const result=runCircuitAnalysis({kind:'op',netlist:net});
  near(result.steps.runs[0].result.nodeVoltages.out,2);
  near(result.steps.runs[1].result.nodeVoltages.out,3);
});

test('.func rejects excessive recursive expansion and does not execute input',()=>{
  const defs=Array.from({length:18},(_,i)=>`.func f${i}(x) {${i===17?'x':`f${i+1}(x)`}}`).join('\n');
  assert.ok(errors(`depth\n${defs}\nB1 out 0 V=f0(1)\n.end\n`).some(d=>d.code==='func-expansion'));
  assert.ok(errors('bad\n.func f(x) {x; alert(1)}\nB1 out 0 V=f(1)\n.end\n').length);
});

test('.func expands inside LAPLACE using instance parameters in OP, AC and transient',()=>{
  const net=`laplace functions
.param k=2
.func lowpass(x) {k/(1+x/1000)}
V1 in 0 DC 1 AC 1
Etop top 0 LAPLACE {V(in)} = {lowpass(s)}
Rtop top 0 1k
X1 in out cell k=3
.subckt cell p o k=1
.func local(x) {lowpass(x)}
E1 o 0 LAPLACE {V(p)} = {local(s)}
R1 o 0 1k
.ends
.end
`;
  const op=runCircuitAnalysis({kind:'op',netlist:net}).result.nodeVoltages;
  near(op.top,2);near(op.out,3);
  const ac=runCircuitAnalysis({kind:'ac',netlist:net.replace(/\.end\s*$/i,'.ac lin 1 159.15494309189535 159.15494309189535\n.end')}).result;
  near(ac.magnitude.top[0],Math.SQRT2);near(ac.magnitude.out[0],3/Math.SQRT2);
  const tr=runCircuitAnalysis({kind:'tran',netlist:net.replace('V1 in 0 DC 1 AC 1','V1 in 0 PULSE(0 1 0 1n 1n 1 2)').replace(/\.end\s*$/i,'.tran 10u 5m\n.end')}).result;
  assert.ok(tr.converged);assert.ok(Math.abs(tr.nodeVoltages.out.at(-1)-3*(1-Math.exp(-5)))<0.005);
});

test('invalid, recursive or nonrational .func in LAPLACE fails explicitly',()=>{
  for(const [def,call] of [['.func f(x) {f(x)}','f(s)'],['.func f(x,y) {x+y}','f(s)'],['.func f(x) {sin(x)}','f(s)']]){
    const r=errors(`bad\n${def}\nE1 o 0 LAPLACE {V(in)} = {${call}}\n.end\n`);
    assert.ok(r.some(d=>['func-expansion','laplace-transform'].includes(d.code)),JSON.stringify(r));
  }
});

test('LAPLACE function is re-expanded for each stepped parameter',()=>{
  const net='step func\n.param k=1000\n.func pole(x) {1/(1+x/k)}\nV1 in 0 DC 1 AC 1\nE1 out 0 LAPLACE {V(in)} = {pole(s)}\nR1 out 0 1k\n.ac lin 1 159.15494309189535 159.15494309189535\n.step param k list 1000 2000\n.end\n';
  const result=runCircuitAnalysis({kind:'ac',netlist:net});
  near(result.steps.runs[0].result.magnitude.out[0],1/Math.SQRT2);
  near(result.steps.runs[1].result.magnitude.out[0],1/Math.sqrt(1.25));
});


test('long .func TABLE supports 61 pairs while keeping expansion limits',()=>{
  const pairs=Array.from({length:61},(_,i)=>`${i/2},${(i*1.23456789).toFixed(8)}*y`).join(',');
  const body=`table(x,${pairs})`;assert.ok(body.length>EXPAND_LIMITS.maxExpression);assert.ok(body.length<EXPAND_LIMITS.maxFunctionText);
  const net=`long TABLE\n.func curve(x,y) {${body}}\nVx x 0 DC 12.25 AC 1\nVy y 0 DC 2 AC 0\nB1 out 0 V=curve(V(x),V(y))\nR1 out 0 1k\n.ac lin 1 1k 1k\n.end\n`;
  const expanded=expandNetlistText(net);assert.deepEqual(errors(net),[],JSON.stringify(expanded.diagnostics));
  assert.ok(expanded.diagnostics.some(d=>d.code==='behavioral-table-approximation'));
  near(runCircuitAnalysis({kind:'op',netlist:net}).result.nodeVoltages.out,24.5*1.23456789*2);
  near(runCircuitAnalysis({kind:'ac',netlist:net}).result.magnitude.out[0],2*1.23456789*2);
  const tooLong='1+'.repeat(Math.ceil(EXPAND_LIMITS.maxFunctionBody/2))+'1';
  assert.ok(errors(`bad\n.func f(x) {${tooLong}}\nB1 o 0 V=f(1)\n.end\n`).some(d=>d.code==='func-size'));
  const duplicated=Array.from({length:15},()=> 'double(').join('')+'1'+')'.repeat(15);
  assert.ok(errors(`bad\n.func double(x) {x+x}\nB1 o 0 V=${duplicated}\n.end\n`).some(d=>d.code==='func-expansion'));
  const tooMany=Array.from({length:65},(_,i)=>`${i},${i}`).join(',');
  assert.ok(errors(`bad\n.func f(x) {table(x,${tooMany})}\nB1 o 0 V=f(1)\n.end\n`).some(d=>d.code==='behavioral-expression'));
});

test('function expansion accepts a bounded expression above 16k without stack overflow',()=>{
  const pairs=Array.from({length:61},(_,i)=>`${i/2},${(i*1.23456789).toFixed(8)}`).join(',');
  const repeated=Array.from({length:30},()=> 'curve(x)').join('+');
  const net=`large expression\n.func curve(x) {table(x,${pairs})}\n.func sum(x) {${repeated}}\nV1 in 0 DC 12.25 AC 1\nB1 out 0 V=sum(V(in))\nR1 out 0 1k\n.ac lin 1 1k 1k\n.end\n`;
  const expanded=expandNetlistText(net);assert.deepEqual(errors(net),[],JSON.stringify(expanded.diagnostics));
  assert.ok(expanded.text.length>16504);assert.ok(expanded.text.length<EXPAND_LIMITS.maxFunctionText);
  const op=runCircuitAnalysis({kind:'op',netlist:net}).result.nodeVoltages.out;
  near(op,30*24.5*1.23456789);
  const ac=runCircuitAnalysis({kind:'ac',netlist:net}).result;near(ac.magnitude.out[0],30*2*1.23456789);
  const deep=Array.from({length:600},()=> 'V(in)').join('+');
  assert.ok(errors(`deep\nB1 out 0 V=${deep}\n.end\n`).some(d=>/AST depth limit/.test(d.message)));
});
