import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {loadXyceCases,compareXyceRows} from '../scripts/benchmarks/xyce-suite.mjs';

const root=new URL('../docs/validation/benchmarks/xyce-extended/',import.meta.url);
const unpack=name=>JSON.parse(gunzipSync(readFileSync(new URL(name+'.json.gz',root))));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
test('extended archive preserves hashes, case identities and all 2310 real trials',async()=>{
  const cases=await loadXyceCases(true),manifest=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
  assert.equal(cases.length,22);
  for(const f of manifest.files)assert.equal(sha(readFileSync(new URL(f.path,root))),f.sha256,f.path);
  let samples=0,warmups=0;
  for(const [name,multiplier] of [['node',2],['browser',1]]){
    const r=unpack(name);assert.equal(r.summary.ineligible,0);assert.equal(r.summary.candidates,22*multiplier);
    assert.deepEqual(r.reports.map(r=>r.id.split('/').at(-1)),cases.map(c=>c.id));
    for(const report of r.reports)for(const c of report.results){
      assert.equal(c.trials.length,35);
      for(const t of c.trials){assert.equal(t.valid,true);assert.ok(Number.isFinite(t.metrics.maxNormalized));if(t.phase==='sample')samples++;else warmups++;}
    }
  }
  assert.equal(samples,1980);assert.equal(warmups,330);
  const node=unpack('node'),waves=unpack('waveforms');assert.equal(node.crossEngineFailures,0);
  for(const [i,w] of waves.entries()){
    const c=cases[i];assert.equal(c.id,w.id);
    assert.equal(sha(w.eevlNetlist),node.reports[i].metadata.eevlNetlistSHA256);
    assert.equal(sha(w.xyceNetlist),node.reports[i].metadata.xyceNetlistSHA256);
    for(const engine of ['eevl','xyce'])assert.equal(c.validate({rows:w[engine],residual:null,stats:null,converged:true}).valid,true,w.id+'/'+engine);
    assert.deepEqual(compareXyceRows(c,{rows:w.eevl},{rows:w.xyce}),node.crossEngine[i]);
  }
});
test('diagnostic archive retains the old probe failure and the deliberate leakage-model difference',()=>{
  const {probeRoundoff:probe,leakage}=unpack('diagnostics');
  assert.equal(probe.results.find(r=>r.engine==='before'&&r.id==='probed').reason,'timestep-too-small');
  assert.ok(probe.results.filter(r=>r.engine==='after').every(r=>r.converged&&r.lastTime===0.002&&r.maxErrorV<1e-6));
  assert.ok(leakage.relativeDifference>0.002&&leakage.relativeDifference<0.003);
  assert.ok(leakage.absoluteDifference<1e-16);
});
