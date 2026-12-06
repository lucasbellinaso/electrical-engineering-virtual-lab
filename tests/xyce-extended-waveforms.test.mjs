import test from 'node:test';
import assert from 'node:assert/strict';
import {EXTENDED_WAVEFORM_CASES,waveformFixture,probeFixtureDetails,runProbeResults} from '../scripts/benchmarks/xyce-extended-waveforms.mjs';

for(const c of EXTENDED_WAVEFORM_CASES)test(`${c.id}: editor-generated circuit matches independent waveform/circuit equations`,()=>{
  const output=c.runEEVL(),check=c.validate(output);
  assert.equal(check.valid,true,JSON.stringify(check.metrics));
  assert.equal(c.commonRows(output).length,c.kind==='op'?1:c.kind==='ac'?51:201);
});
test('waveform conversion retains delay, finite edges, duty, sign and all staircase levels',()=>{
  const square=waveformFixture('wave-square'),triangle=waveformFixture('wave-triangle'),saw=waveformFixture('wave-sawtooth'),steps=waveformFixture('wave-stairs');
  assert.match(square.eevlNetlist,/V1 a 0 PULSE\(-1 3 200u 1u 1u 249u 1m\)/);
  assert.match(triangle.eevlNetlist,/I1 0 a PULSE\(-1m 3m 200u 500u 500u 0 1m\)/);
  assert.match(saw.eevlNetlist,/V1 a 0 PULSE\(-1 3 200u 0\.000999 1u 0 1m\)/);
  assert.deepEqual(steps.metadata.editorPoints,[[0,0.2],[0.0004,0.2],[0.00042,1],[0.0009,1],[0.00092,3],[0.0015,3],[0.00152,-0.5]]);
});
test('probe insertion preserves the original DC voltages/current and reads reversed polarity',()=>{
  const c=waveformFixture('probe-op-resistor-reversed'),{result,baseline,meters}=runProbeResults(c),details=probeFixtureDetails(c.id);
  assert.match(c.eevlNetlist,/VIP_R1 b ip_R1 DC 0/);
  assert.equal(details.probes[0].plus,'b');assert.equal(details.probes[0].minus,'a');
  for(const node of ['a','b'])assert.ok(Math.abs(result.nodeVoltages[node]-baseline.nodeVoltages[node])<1e-12);
  assert.ok(Math.abs(result.branchCurrents.V1-baseline.branchCurrents.V1)<1e-12);
  assert.equal(meters.get('V(R1)'),-2.5);assert.equal(meters.get('I(R1)'),-0.0025);
});
test('probe insertion preserves AC node phasors, KVL, and meter-signals magnitude/phase',()=>{
  const c=waveformFixture('probe-ac-rc'),{result,baseline,meters}=runProbeResults(c),raw=c.runEEVL();
  for(const node of ['a','b'])for(const part of ['re','im'])for(let k=0;k<51;k++)assert.ok(Math.abs(result.phasors[node][part][k]-baseline.phasors[node][part][k])<1e-12);
  assert.deepEqual(meters.volt.nodes,['V(R1)','V(C1)']);assert.deepEqual(meters.amp.nodes,['I(R1)','I(C1)']);
  raw.rows.forEach(({values},k)=>{
    assert.ok(Math.abs(values[0]+values[4]-1)<1e-12);assert.ok(Math.abs(values[1]+values[5])<1e-12);
    const mag=20*Math.log10(Math.hypot(values[0],values[1])),phase=Math.atan2(values[1],values[0])*180/Math.PI;
    assert.ok(Math.abs(meters.volt.magnitudeDb['V(R1)'][k]-mag)<1e-12);assert.ok(Math.abs(meters.volt.phaseDeg['V(R1)'][k]-phase)<1e-10);
    assert.ok(Math.abs(values[2]-values[6])<1e-12);assert.ok(Math.abs(values[3]-values[7])<1e-12);
  });
});
test('probe insertion preserves RL transient node voltages/current and meter-signals obey KVL',()=>{
  const c=waveformFixture('probe-tran-rl'),{result,baseline,meters}=runProbeResults(c),out=c.runEEVL();
  const closeAt=(r,t)=>{let best=0;for(let k=1;k<r.time.length;k++)if(Math.abs(r.time[k]-t)<Math.abs(r.time[best]-t))best=k;assert.ok(Math.abs(r.time[best]-t)<1e-12);return best;};
  for(const row of c.commonRows(out)){
    const p=closeAt(result,row.x),q=closeAt(baseline,row.x);
    for(const n of ['a','b'])assert.ok(Math.abs(result.nodeVoltages[n][p]-baseline.nodeVoltages[n][q])<2e-8);
    assert.ok(Math.abs(result.branchCurrents.L1[p]-baseline.branchCurrents.L1[q])<2e-9);
    const vr=meters.volt.nodeVoltages['V(R1)'][p],vl=meters.volt.nodeVoltages['V(L1)'][p];
    assert.ok(Math.abs(vr+vl-result.nodeVoltages.a[p])<1e-12);
    assert.ok(Math.abs(meters.amp.nodeVoltages['I(R1)'][p]-meters.amp.nodeVoltages['I(L1)'][p])<1e-12);
  }
});
test('validation refuses missing waveform grid points and nonfinite channels',()=>{
  const c=waveformFixture('wave-stairs'),out=c.runEEVL();
  assert.throws(()=>c.validate({...out,rows:out.rows.filter(r=>Math.abs(r.x-0.001)>1e-12)}),/Missing common/);
  out.rows[0].values[0]=NaN;assert.throws(()=>c.validate(out),/Invalid/);
});
