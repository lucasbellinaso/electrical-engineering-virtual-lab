import {benchmark,markdownReport} from './runner.mjs';
import {writeFile} from 'node:fs/promises';
import os from 'node:os';
const report=await benchmark({id:'harness-smoke',metadata:{reference:'sum 1..1000 = 500500'},
  makeInput:()=>Array.from({length:1000},(_,i)=>i+1),
  candidates:[{id:'loop',run:a=>{let s=0;for(const x of a)s+=x;return s;}},
    {id:'reduce',run:a=>a.reduce((s,x)=>s+x,0)}],
  validate:y=>({valid:y===500500,metrics:{absoluteError:Math.abs(y-500500)}})},
  {memory:()=>process.memoryUsage(),environment:{node:process.version,v8:process.versions.v8,os:os.platform(),arch:os.arch(),cpu:os.cpus()[0]?.model}});
console.log(markdownReport(report));
if(process.argv[2]) await writeFile(process.argv[2],JSON.stringify(report,null,2)+'\n');
if(report.results.some(r=>!r.eligible)) process.exitCode=1;
