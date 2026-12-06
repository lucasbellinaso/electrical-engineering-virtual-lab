import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis,ANALYSIS_KINDS} from '../assets/js/circuits/analysis-core.js';

const DIVIDER='divider\nV1 in 0 DC 5\nR1 in out 1k\nR2 out 0 2k\n.end\n';
const RC_AC='rc lowpass\nV1 in 0 DC 0 AC 1 0\nR1 in out 1k\nC1 out 0 159.15494309189535n\n.ac dec 10 10 100k\n.end\n';
const RC_TRAN='rc step\nV1 in 0 PULSE(0 1 0 1p 1p 1 2)\nR1 in out 1k\nC1 out 0 1u\n.tran 10u 5m\n.end\n';

test('op: resistive divider matches V*R2/(R1+R2)',()=>{
  const {kind,result}=runCircuitAnalysis({kind:'op',netlist:DIVIDER});
  assert.equal(kind,'op');assert.ok(result.converged);
  assert.ok(Math.abs(result.nodeVoltages.out-5*2/3)<1e-9);
  assert.ok(result.maxKclResidual<1e-9);
});
test('ac: RC low-pass at fc has |H|=1/sqrt2 and -45 deg; -3 dB point on the grid',()=>{
  const {result}=runCircuitAnalysis({kind:'ac',netlist:RC_AC});
  const fc=1/(2*Math.PI*1e3*159.15494309189535e-9);// 1 kHz
  const k=result.frequencies.findIndex(f=>Math.abs(f/fc-1)<1e-9);
  assert.ok(k>=0,'fc must be on the dec grid (10 points/decade from 10 Hz)');
  assert.ok(Math.abs(result.magnitude.out[k]-Math.SQRT1_2)<1e-9);
  assert.ok(Math.abs(result.phaseDeg.out[k]+45)<1e-7);
});
test('tran: RC charge follows V(1-exp(-t/RC)) within the LTE tolerance',()=>{
  const {result}=runCircuitAnalysis({kind:'tran',netlist:RC_TRAN});
  assert.ok(result.converged);
  const tau=1e-3;let worst=0;
  result.time.forEach((t,i)=>{if(t>0)worst=Math.max(worst,Math.abs(result.nodeVoltages.out[i]-(1-Math.exp(-t/tau))));});
  assert.ok(worst<5e-3,`worst error ${worst}`);
  assert.ok(Math.abs(result.time.at(-1)-5e-3)<1e-9);
});
test('invalid requests fail with a code instead of running',()=>{
  assert.deepEqual(ANALYSIS_KINDS,['op','ac','tran','dc']);
  assert.throws(()=>runCircuitAnalysis({kind:'noise',netlist:DIVIDER}),{code:'ANALYSIS_KIND'});
  assert.throws(()=>runCircuitAnalysis({kind:'op',netlist:42}),{code:'ANALYSIS_INPUT'});
  assert.throws(()=>runCircuitAnalysis(undefined),{code:'ANALYSIS_KIND'});
});
test('results survive structured clone (what the Worker posts)',()=>{
  for(const [kind,netlist] of [['op',DIVIDER],['ac',RC_AC],['tran',RC_TRAN]]){
    const out=runCircuitAnalysis({kind,netlist});
    assert.doesNotThrow(()=>structuredClone(out),kind);
  }
});
