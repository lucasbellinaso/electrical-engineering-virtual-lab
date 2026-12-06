import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {LINEAR_XYCE_CASES as cases,runEEVL,validateLinearOutput,parseXyceCSV,commonRows,eevlNetlist,xyceNetlist} from '../scripts/benchmarks/xyce-linear.mjs';
import {loadXyceCases,compareXyceRows} from '../scripts/benchmarks/xyce-suite.mjs';

for(const c of cases)test(`external validation fixture: ${c.id} satisfies independent analytic reference`,()=>{
  const result=runEEVL(c),check=validateLinearOutput(result,c);
  assert.equal(check.valid,true,JSON.stringify(check.metrics));
  assert.ok(eevlNetlist(c).includes(c.body));assert.ok(xyceNetlist(c).includes(c.body));
});
test('DC adapter preserves the source-current sign and rejects an inverted result',()=>{
  const c=cases[0],out=parseXyceCSV('V(OUT),I(V1)\n5,-0.005\n',c);
  assert.equal(validateLinearOutput(out,c).valid,true);
  out.rows[0].values[1]*=-1;assert.equal(validateLinearOutput(out,c).valid,false);
});
test('shared suite keeps the linear fixtures and rejects incompatible cross-engine coordinates/channels',async()=>{
  const suite=await loadXyceCases();assert.deepEqual(suite.map(c=>c.id),cases.map(c=>c.id));
  const c=suite[0],output=c.runEEVL();assert.equal(c.validate(output).valid,true);
  assert.equal(compareXyceRows(c,output,output).maximumDifference,0);
  assert.throws(()=>compareXyceRows(c,output,{rows:[]}),/length mismatch/);
  assert.throws(()=>compareXyceRows(c,output,{rows:[{x:1,values:output.rows[0].values}]}),/grid mismatch/);
  assert.throws(()=>compareXyceRows(c,output,{rows:[{x:0,values:[5]}]}),/channel mismatch/);
  assert.throws(()=>compareXyceRows(c,output,{rows:[{x:0,values:[5,NaN]}]}),/channel mismatch/);
});
test('CSV parser rejects absent channels, incomplete rows, blanks, nonfinite numbers and duplicate coordinates',()=>{
  const dc=cases[0],ac=cases[2];
  for(const text of ['V(OUT)\n5','V(OUT),I(V1)\n5','V(OUT),I(V1)\n5,','V(OUT),I(V1)\nNaN,0'])assert.throws(()=>parseXyceCSV(text,dc));
  assert.throws(()=>parseXyceCSV('FREQ,Re(V(OUT)),Im(V(OUT)),Re(I(V1)),Im(I(V1))\n1,1,0,0,0\n1,1,0,0,0',ac),/Unordered/);
});
test('common-grid validation rejects missing time points and wrong frequency coordinates',()=>{
  const c=cases[4],out=runEEVL(c);
  const common=commonRows(out,c);
  assert.equal(common.length,51);
  assert.throws(()=>commonRows({...out,rows:out.rows.filter(r=>Math.abs(r.x-c.dt)>c.dt*1e-7)},c),/Missing common/);
  const ac=runEEVL(cases[2]);ac.rows[0].x=2;
  assert.throws(()=>validateLinearOutput(ac,cases[2]),/frequency grid/);
});
test('archived external evidence preserves hashes, every trial and analytically valid waveforms',()=>{
  const root=new URL('../docs/validation/benchmarks/xyce-linear/',import.meta.url);
  const manifest=JSON.parse(readFileSync(new URL('manifest.json',root),'utf8'));
  for(const f of manifest.files)assert.equal(createHash('sha256').update(readFileSync(new URL(f.path,root))).digest('hex'),f.sha256,f.path);
  let samples=0,warmups=0;
  for(const name of ['node','browser']){
    const report=JSON.parse(gunzipSync(readFileSync(new URL(`${name}.json.gz`,root))));
    assert.equal(report.summary.ineligible,0);assert.equal(report.reports.length,7);
    for(const r of report.reports)for(const c of r.results)for(const t of c.trials){
      assert.equal(t.valid,true);if(t.phase==='sample')samples++;else warmups++;
    }
  }
  assert.equal(samples,630);assert.equal(warmups,105);
  const waves=JSON.parse(gunzipSync(readFileSync(new URL('waveforms.json.gz',root))));
  assert.deepEqual(waves.map(w=>w.id),cases.map(c=>c.id));
  for(const w of waves)for(const engine of ['eevl','xyce'])assert.equal(validateLinearOutput({rows:w[engine],residual:null},cases.find(c=>c.id===w.id)).valid,true,`${w.id}/${engine}`);
});
