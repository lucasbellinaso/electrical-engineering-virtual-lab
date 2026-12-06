// Reproducible dense vs sparse AC sweep timing: 200-node RC ladder x 100 frequencies, median of 20 (sequential).
// Usage: node scripts/bench-linear-ac.mjs [output.json]. Wall-clock results vary by machine; correctness is tested separately.
import {writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {solveLinearAC} from '../assets/js/circuits/linear-ac.js';
const stages=200,points=100,runs=20,frequencies=Array.from({length:points},(_,i)=>10**(2+5*i/(points-1)));
const nodes=Array.from({length:stages},(_,i)=>'n'+(i+1)),components=[{name:'V1',type:'V',from:'n1',to:'0',value:0,ac:{mag:1,phaseDeg:0},lineNumber:2}];
for(let i=1;i<stages;i++)components.push({name:'R'+i,type:'R',from:'n'+i,to:'n'+(i+1),value:100,lineNumber:2});
for(let i=1;i<=stages;i++)components.push({name:'C'+i,type:'C',from:'n'+i,to:'0',value:1e-9,lineNumber:2});
const circuit={nodes,components},median=a=>{const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const p95=a=>[...a].sort((x,y)=>x-y)[Math.ceil(.95*a.length)-1];
const out={};let reference;
for(const solver of ['dense','sparse']){
  const first=solveLinearAC(circuit,{frequencies,solver});// warm-up, not timed
  if(solver==='dense')reference=first;
  const times=[];
  for(let i=0;i<runs;i++){const t=performance.now();solveLinearAC(circuit,{frequencies,solver});times.push(performance.now()-t);}
  let maxRel=0;
  for(const node of first.nodes)for(let k=0;k<points;k++){
    const a=[first.phasors[node].re[k],first.phasors[node].im[k]],b=[reference.phasors[node].re[k],reference.phasors[node].im[k]];
    maxRel=Math.max(maxRel,Math.hypot(a[0]-b[0],a[1]-b[1])/Math.max(Math.hypot(b[0],b[1]),1e-300));
  }
  out[solver]={runs,medianMs:median(times),p95Ms:p95(times),minMs:Math.min(...times),maxMs:Math.max(...times),timesMs:times,maxRelativeDifferenceVsDense:maxRel,maxResidualOverScale:Math.max(...first.residual.map((r,k)=>r/first.residualScale[k]))};
}
const report={schema:'eevl-linear-ac-evidence/1',date:new Date().toISOString().slice(0,10),
  environment:'Linux VM (Cowork) Node '+process.version,chromium:'not measured',
  case:{circuit:'RC ladder, series R=100 ohm, shunt C=1 nF at each node, AC 1 V at n1',nodes:stages,unknowns:stages+1,frequencies:points,sweepHz:[100,1e7],timedCall:'solveLinearAC (assembly + all frequencies + residuals), warm-up call excluded',statistic:'median of '+runs+' sequential runs'},
  results:out,speedupMedianDenseOverSparse:out.dense.medianMs/out.sparse.medianMs,
  limitations:['Single machine, wall-clock timings vary; not a CI gate','Node only; Chromium not measured','Linear AC only; transient and nonlinear analyses are not covered']};
const path=process.argv[2];
if(path)await writeFile(path,JSON.stringify(report,null,2)+'\n');else console.log(JSON.stringify(report,null,2));
