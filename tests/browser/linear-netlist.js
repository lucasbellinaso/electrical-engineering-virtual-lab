import {solveLinearDC} from '../../assets/js/circuits/linear-netlist.js';
import {createLinearCircuitExecution} from '../../assets/js/circuits/linear-execution.js';
import {compareLinearDC} from '../../scripts/benchmarks/linear-dc.mjs';
const checks=[],netlist='divider\nV1 in 0 10\nR1 in out 1k\nR2 out 0 1k\n.end';
const assert=(v,m)=>{if(!v)throw Error(m);};
async function check(name,run){try{await run();checks.push({name,passed:true});}catch(e){checks.push({name,passed:false,error:String(e.stack??e)});}}
await check('published numeric parser/MNA/device modules execute under CSP and subdirectory',()=>{
  const r=solveLinearDC(netlist);assert(r.nodes.find(n=>n.name==='out').voltage===5,'divider');
  try{solveLinearDC('blocked\n.include private.lib');throw Error('include accepted');}catch(e){assert(e.code==='NETLIST_UNSUPPORTED','wrong unsupported result');}
});
await check('shared Worker lane executes, cancels without partial result and recovers',async()=>{
  const lane=createLinearCircuitExecution();
  try{
    const r=await lane.submit({netlist});assert(r.nodes.find(n=>n.name==='out').voltage===5,'worker divider');
    const controller=new AbortController(),cancelled=lane.submit({netlist},{signal:controller.signal});controller.abort();
    try{await cancelled;throw Error('cancellation lost');}catch(e){assert(e.name==='AbortError','wrong cancellation');}
    const again=await lane.submit({netlist});assert(again.maxKclResidual<1e-12,'recovery');
    try{await lane.submit({netlist:'bad\n.tran 1u 1m'});throw Error('unsupported accepted');}catch(e){assert(e.code==='NETLIST_UNSUPPORTED','domain error not preserved');}
  }finally{lane.dispose();}
});
await check('three real comparative benchmark reports, all 210 trials valid',async()=>{
  const report=await compareLinearDC({environment:{userAgent:navigator.userAgent,crossOriginIsolated,date:new Date().toISOString()},
    memory:()=>performance.memory?{usedJSHeapSize:performance.memory.usedJSHeapSize}:null,
    yieldBetweenTrials:()=>new Promise(r=>setTimeout(r,0))});
  window.__linearDCReport=report;
  assert(report.summary.reports===3&&report.summary.candidates===6&&report.summary.ineligible===0,'incorrect reports');
  assert(report.reports.every(r=>r.results.every(c=>c.trials.length===35&&c.trials.every(t=>t.valid))),'invalid trial');
});
document.querySelector('#results').textContent=JSON.stringify(checks,null,2);window.__workerChecks=checks;
