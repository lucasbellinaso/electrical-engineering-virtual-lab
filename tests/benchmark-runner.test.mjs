import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmark,summarize,markdownReport} from '../scripts/benchmarks/runner.mjs';
test('statistics, including even median and nearest-rank p95',()=>{
  assert.deepEqual(summarize([4,1,3,2]),{median:2.5,p95:4,min:1,max:4});
  assert.equal(summarize([]),null);
  assert.throws(()=>summarize([NaN]));
});
test('fresh inputs, rotated order, async candidates, failures retained',async()=>{
  let tick=0; const order=[];
  const report=await benchmark({id:'fixture',makeInput:()=>[2],
    candidates:[{id:'a',run:x=>{order.push('a');return x.pop()*2;}},
      {id:'b',run:async x=>{order.push('b');return x[0]*3;}}],
    validate:y=>({valid:y===4,metrics:{error:Math.abs(y-4)}})},
    {warmups:1,samples:2,clock:()=>tick++});
  assert.deepEqual(order,['a','b','a','b','b','a']);
  assert.equal(report.results[0].eligible,true);
  assert.equal(report.results[0].statistics.runMs.median,1);
  assert.equal(report.results[1].failures,2);
  assert.equal(report.results[1].warmupFailures,1);
  assert.equal(report.results[1].statistics.runMs,null);
  assert.match(markdownReport(report),/\| b \| 0 \| 2 \(1\)/);
});
test('exceptions and cleanup failures are recorded',async()=>{
  const report=await benchmark({id:'errors',makeInput:()=>0,
    candidates:[{id:'throw',run(){throw Error('boom');}},
      {id:'cleanup',run:()=>1,cleanup(){throw Error('cleanup');}}],
    validate:()=>({valid:true})},{warmups:0,samples:1});
  assert.equal(report.results[0].trials[0].error.stage,'run');
  assert.equal(report.results[1].trials[0].error.stage,'cleanup');
  assert.equal(report.results[1].eligible,false);
});
