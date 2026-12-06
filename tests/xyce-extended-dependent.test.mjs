import test from 'node:test';
import assert from 'node:assert/strict';
import {EXTENDED_DEPENDENT_CASES as cases} from '../scripts/benchmarks/xyce-extended-dependent.mjs';

for(const c of cases)test(`${c.id}: all source types match independent reference and load KCL`,()=>{
  const out=c.runEEVL(),check=c.validate(out);
  assert.equal(check.valid,true,JSON.stringify(check.metrics));
  assert.equal(c.commonRows(out).length,c.kind==='op'?1:c.kind==='ac'?51:201);
  for(const type of ['E1','G1','F1','H1'])assert.ok(c.eevlNetlist.includes(`${type} `));
});
test('negative gains and reversing only controller polarity produce the expected signed outputs',()=>{
  const [a,b]=cases.slice(0,2).map(c=>c.runEEVL().rows[0].values);
  assert.deepEqual(a,[-4,-6,8,-4,0.002,0.008,0.008]);
  assert.deepEqual(b,[-4,-6,-8,4,-0.002,0.008,-0.008]);
});
test('AC fixture has complex drive and nontrivial RC phase rather than only real DC gains',()=>{
  const c=cases.find(c=>c.kind==='ac'),out=c.runEEVL();
  assert.ok(Math.abs(out.rows[0].values[1])>0.1,'E has imaginary component');
  const first=out.rows[0].values,last=out.rows.at(-1).values;
  assert.ok(Math.hypot(last[2],last[3])<Math.hypot(first[2],first[3])/100,'G load RC rolloff');
  const corrupted=structuredClone(out);corrupted.rows[0].values[8]*=-1;
  assert.equal(c.validate(corrupted).valid,false,'I(Vs) sign inversion rejected');
});
test('incomplete frequency grid and missing transient output landings are rejected',()=>{
  const ac=cases.find(c=>c.kind==='ac'),out=ac.runEEVL();out.rows.pop();
  assert.throws(()=>ac.validate(out),/Incomplete/);
  const tr=cases.find(c=>c.kind==='tran'),r=tr.runEEVL();r.rows=r.rows.filter(row=>Math.abs(row.x-0.0005)>1e-12);
  assert.throws(()=>tr.validate(r),/Missing common/);
});
