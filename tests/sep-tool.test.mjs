import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runSepTool} from '../assets/js/fastsim/sep-tool.js';
const catalog=JSON.parse(readFileSync(new URL('../experiments/ai-connection/tools.json',import.meta.url),'utf8'));
const entry=catalog.tools.find(t=>t.id==='fastsim.sep.run');
test('catalog SEP Tool example uses the real region solver',()=>{
  assert.ok(entry&&entry.status==='available');
  const r=runSepTool(entry.example.input);
  assert.ok(r.ok);assert.ok(r.result.converged);
  assert.ok(Math.abs(r.result.buses[1].voltage.re-0.95)<1e-8);
  assert.ok(Math.abs(r.result.buses[1].voltage.im+0.1)<1e-8);
  assert.equal(r.metadata.buses[1].V,13800);
});
test('SEP tool rejects oversized inputs and propagates non-convergence',()=>{
  const input=structuredClone(entry.example.input);
  assert.throws(()=>runSepTool({...input,unrecognized:1}),/fields/);
  assert.throws(()=>runSepTool({...input,options:{maxIter:2001}}),/maxIter/);
  input.region.buses[1].p.value=-100;
  assert.equal(runSepTool({...input,options:{maxIter:1}}).ok,false);
  assert.throws(()=>runSepTool({region:{...input.region,buses:Array(101).fill(input.region.buses[0])}}),/bus count/);
});
