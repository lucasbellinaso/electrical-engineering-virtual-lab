import test from 'node:test';
import assert from 'node:assert/strict';
import {solveLinearTransient} from '../assets/js/circuits/linear-transient.js';
import {solveNonlinearTransient} from '../assets/js/circuits/nonlinear-transient.js';

const engines=[
  ['linear',solveLinearTransient],
  ['nonlinear',solveNonlinearTransient],
];
const oneSource=`many pulse events
V1 a 0 PULSE(0 1 0 1n 1n 5n 10n)
R1 a 0 1k
.tran 1u 1m
.end`;
const twoSources=`many pulse events
V1 a 0 PULSE(0 1 0 1u 1u 5u 10u)
V2 b 0 PULSE(0 1 0 1u 1u 5u 10u)
R1 a 0 1k
R2 b 0 1k
.tran 1u 1m
.end`;

for(const [name,solve] of engines){
  test(`${name} transient handles a dense single-source breakpoint list`,()=>{
    const netlist=name==='nonlinear'?oneSource.replace('R1 a 0 1k','R1 a 0 1k\nD1 a 0 DMOD').replace('.end','.model DMOD D\n.end'):oneSource;
    const result=solve(netlist,{maxSteps:100_000});
    assert.equal(result.converged,false);
    assert.equal(result.reason,'max-steps');
    assert.ok(result.breakpoints.length<=100_000);
  });

  test(`${name} transient bounds accumulated breakpoints across sources`,()=>{
    const netlist=name==='nonlinear'?twoSources.replace('R2 b 0 1k','R2 b 0 1k\nD1 a 0 DMOD\nD2 b 0 DMOD').replace('.end','.model DMOD D\n.end'):twoSources;
    const result=solve(netlist,{maxSteps:700});
    assert.equal(result.converged,false);
    assert.equal(result.reason,'max-steps');
    assert.ok(result.breakpoints.length<=700);
  });
}

test('large valid breakpoint lists do not overflow the JavaScript argument stack', async () => {
  const {transientBreakpoints} = await import('../assets/js/circuits/linear-transient.js');
  const wave = {kind:'PULSE', td:0, tr:1e-9, tf:1e-9, pw:5e-9, per:1e-8};
  const {hard, bpOverflow} = transientBreakpoints([{wave}], 1e-3, 1e6, 1e-15);
  assert.equal(bpOverflow, false);
  assert.equal(hard.length, 400000);
  assert.equal(hard[0], 1e-9);
  assert.equal(hard.at(-1), 1e-3);
});
