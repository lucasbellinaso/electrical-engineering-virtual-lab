import {sparseSolve,createSparseFactorization} from '../../assets/js/core/sparse.js';
import {compareIntegratedSparse} from '../../scripts/benchmarks/integrated-sparse.mjs';
const checks=[];
async function check(name,run){try{await run();checks.push({name,passed:true});}catch(e){checks.push({name,passed:false,error:String(e.stack??e)});}}
const assert=(condition,message)=>{if(!condition)throw Error(message);};
await check('published ESM works under self-only CSP in a subdirectory',()=>{
  const A={format:'csc',rows:2,cols:2,colPtr:[0,2,4],rowIndex:[0,1,0,1],values:[0,1,1,0]},b=[2,3];
  assert(JSON.stringify([...sparseSolve(A,b)])==='[3,2]','pivot solution');assert(JSON.stringify(b)==='[2,3]','RHS mutated');
  const factor=createSparseFactorization(A);try{factor.refactor([0,0,0,0]);}catch{}
  factor.refactor(A.values);assert(JSON.stringify([...factor.solve(b)])==='[3,2]','failure recovery');
});
await check('public adapter benchmarks: 8 reports, all 560 trials valid',async()=>{
  const report=await compareIntegratedSparse({environment:{userAgent:navigator.userAgent,date:new Date().toISOString(),crossOriginIsolated},
    memory:()=>performance.memory?{usedJSHeapSize:performance.memory.usedJSHeapSize}:null,
    yieldBetweenTrials:()=>new Promise(r=>setTimeout(r,0))});
  window.__sparseBenchmark=report;
  assert(report.summary.reports===8&&report.summary.candidates===16&&!report.summary.ineligible,'incorrect/ineligible reports');
  assert(report.reports.every(r=>r.results.every(c=>c.trials.length===35&&c.trials.every(t=>t.valid))),'invalid trial');
});
window.__workerChecks=checks;document.querySelector('#results').textContent=JSON.stringify(checks,null,2);
