// Reproduce the recorded numerical failure and deliberate model divergence.
// The old module comes from a trusted Git revision, never user-supplied code.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {solveLinearTransient} from '../../assets/js/circuits/linear-transient.js';
import {diodeEval} from '../../assets/js/circuits/diode-model.js';
import {TRANSIENT_OPTIONS} from './xyce-linear.mjs';
import {waveformFixture,probeFixtureDetails} from './xyce-extended-waveforms.mjs';
import {EQUIVALENT_XYCE_TEMPERATURE_C} from './xyce-extended-dc.mjs';
const exec=promisify(execFile),sha=b=>createHash('sha256').update(b).digest('hex');
if(!process.env.XYCE)throw new Error('Set XYCE to the external executable');
const out=resolve(process.argv[2]??'artifacts/xyce-extended'),beforeRevision=process.argv[3]??'9ecf1ae';
await mkdir(out,{recursive:true});
const sourcePath='assets/js/circuits/linear-transient.js',url=pathToFileURL(resolve(sourcePath));
const source=(await exec('git',['show',`${beforeRevision}:${sourcePath}`],{maxBuffer:1024*1024})).stdout;
const adapted=source.replace(/from\s+(['"])(\.[^'"]+)\1/g,(_match,_quote,spec)=>`from '${new URL(spec,url).href}'`);
const snapshot=join(out,'linear-transient-before.mjs');await writeFile(snapshot,adapted);
const old=await import(pathToFileURL(snapshot).href);
const c=waveformFixture('probe-tran-rl');
const netlists={baseline:probeFixtureDetails(c.id).baselineNetlist,probed:c.eevlNetlist},results=[];
for(const [engine,solve] of [['before',old.solveLinearTransient],['after',solveLinearTransient]])for(const [id,netlist] of Object.entries(netlists)){
  const r=solve(netlist,TRANSIENT_OPTIONS);let maxErrorV=0,maxErrorA=0;
  for(let k=0;k<r.time.length;k++){
    const t=r.time[k],tau=1e-4,u=t<tau?t/tau:1;
    const current=t<=tau?0.1*(t/tau-1+Math.exp(-t/tau)):0.1*(1-(1-Math.exp(-1))*Math.exp(-(t-tau)/tau));
    for(const name of r.nodes){const expected=['a','ip_r1'].includes(name)?u:u-10*current;maxErrorV=Math.max(maxErrorV,Math.abs(r.nodeVoltages[name][k]-expected));}
    maxErrorA=Math.max(maxErrorA,Math.abs(r.branchCurrents.L1[k]-current));
  }
  results.push({engine,id,converged:r.converged,reason:r.reason,lastTime:r.time.at(-1),stats:r.stats,maxErrorV,maxErrorA});
}
const temp=EQUIVALENT_XYCE_TEMPERATURE_C;
const netlist=`leakage diagnostic\nV1 a 0 DC -0.1\nD1 a 0 DZ\n.model DZ D(IS=1e-14 N=1 BV=5.1 IBV=0.001 TNOM=${temp})\n.dc V1 -0.1 -0.1 1\n.options device gmin=0 temp=${temp}\n.options nonlin reltol=1e-10 abstol=1e-18\n.print dc format=csv precision=16 V(a) I(V1)\n.end\n`;
const path=join(out,'leakage-diagnostic.cir');await writeFile(path,netlist);
await exec(process.env.XYCE,[path],{cwd:out,timeout:60000,windowsHide:true});
const csv=await readFile(path+'.csv','utf8'),xyce=-Number(csv.trim().split(/\r?\n/)[1].split(',')[1]);
if(!Number.isFinite(xyce))throw new Error('Invalid leakage diagnostic CSV');
const eevl=diodeEval(-0.1,{Is:1e-14,n:1,bv:5.1,ibv:.001,gmin:0}).i;
const data={schema:'eevl-xyce-extended-diagnostics/1',probeRoundoff:{schema:'eevl-probe-transient-roundoff-repro/1',date:new Date().toISOString(),beforeRevision,
  beforeSourceSHA256:sha(source),afterSourceSHA256:sha(await readFile(sourcePath)),snapshotImportAdaptation:'Only relative ESM specifiers readdressed to their original absolute file URLs in an ignored development snapshot.',
  options:TRANSIENT_OPTIONS,netlists,results},leakage:{netlist,csv,voltage:-0.1,eevlDiodeCurrent:eevl,xyceDiodeCurrent:xyce,
  absoluteDifference:Math.abs(eevl-xyce),relativeDifference:Math.abs(eevl-xyce)/Math.abs(eevl),meaning:'Known smooth versus piecewise reverse-leakage model difference, not an equivalent-candidate benchmark.'}};
await writeFile(join(out,'diagnostics.json'),JSON.stringify(data,null,2)+'\n');
console.log('Actual before/after and leakage diagnostics written; original Git source preserved.');
