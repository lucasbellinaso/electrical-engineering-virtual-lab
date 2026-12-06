// Sequential Node timing of the linear transient solver (median of 20): 100-section RC ladder pulse response to 10 tau.
import {writeFile} from 'node:fs/promises';
import {solveLinearTransient} from '../../assets/js/circuits/linear-transient.js';
const N=100,R=1e3,C=1e-9,tau=4*(N+0.5)**2*R*C/Math.PI**2,tstop=10*tau;   // slowest mode of the open-ended RC line
let net=`ladder\nV1 n0 0 PULSE(0 1 0 1u 1u ${tstop} ${2*tstop})\n`;
for(let i=1;i<=N;i++)net+=`R${i} n${i-1} n${i} ${R}\nC${i} n${i} 0 ${C}\n`;
net+=`.tran ${tstop/50} ${tstop}\n.end`;
const times=[];let last;
for(let k=0;k<20;k++){const t0=performance.now();last=solveLinearTransient(net);times.push(performance.now()-t0);}
times.sort((a,b)=>a-b);
const exact=1-Math.exp(-tstop/tau)*8/Math.PI**2;   // final-value sanity (dominant mode)
const out={schema:'eevl-linear-transient-evidence/1',date:new Date().toISOString().slice(0,10),
  environment:{node:process.version,platform:'Linux cloud container (Claude Code)',chromium:'not measured'},
  case:{description:'100-section RC ladder (R=1 kohm, C=1 nF), PULSE step, tstop = 10 x slowest time constant',unknowns:N+1,tau:tau,tstop,method:'trap',reltol:1e-3},
  stats:last.stats,points:last.time.length,
  measurements:{samples:20,medianMs:+times[10].toFixed(3),minMs:+times[0].toFixed(3),maxMs:+times.at(-1).toFixed(3)},
  sanity:{finalNodeVoltage:last.nodeVoltages.n100.at(-1),dominantModeEstimate:exact},
  note:'Sequential runs on one machine; not a cross-environment comparison. ngspice comparison not run.'};
await writeFile(new URL('../../docs/validation/benchmarks/linear-transient-evidence.json',import.meta.url),JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify(out,null,2));
