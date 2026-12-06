// Optional external validation; Xyce is never a browser/runtime dependency.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import os from 'node:os';
import {benchmark} from './runner.mjs';
import {aggregateReports,collectionMarkdown} from './aggregate.mjs';
import {loadXyceCases,compareXyceRows} from './xyce-suite.mjs';
const exec=promisify(execFile),sha=b=>createHash('sha256').update(b).digest('hex');
const exe=process.env.XYCE;
if(!exe)throw new Error('Set XYCE to the external Xyce executable path');
const extended=process.argv.includes('--extended'),gummelPoon=process.argv.includes('--gummel-poon'),mainComponents=process.argv.includes('--main-components');
if([extended,gummelPoon,mainComponents].filter(Boolean).length>1)throw new Error('Choose one Xyce suite');
const mode=gummelPoon?'gummel-poon':extended?'extended':mainComponents?'main-components':'linear', suite='xyce-'+mode;
const cases=await loadXyceCases(mode);
const out=resolve(process.argv.slice(2).find(a=>!a.startsWith('--'))??`artifacts/${suite}`);await mkdir(out,{recursive:true});
const version=(await exec(exe,['-v'],{timeout:30000,windowsHide:true})).stdout.trim();
const environment={node:process.version,v8:process.versions.v8,os:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,date:new Date().toISOString(),xyce:version,
  xyceExecutableSHA256:sha(await readFile(exe)),eevlCommit:(await exec('git',['rev-parse','HEAD'])).stdout.trim(),
  workingDiff:(await exec('git',['status','--porcelain'])).stdout.trim()};
const reports=[],evidence=[];
for(const c of cases){
  const dir=join(out,c.id);await mkdir(dir,{recursive:true});
  const input=join(dir,'circuit.cir'),csv=input+(c.kind==='ac'?'.FD.csv':'.csv');
  const xyceText=c.xyceNetlist;await writeFile(input,xyceText);await writeFile(join(dir,'eevl.cir'),c.eevlNetlist);
  let firstXyce,firstEEVL;
  const report=await benchmark({id:suite+'/'+c.id,metadata:{...c.metadata,kind:c.kind,
    eevlNetlistSHA256:sha(c.eevlNetlist),xyceNetlistSHA256:sha(xyceText),
    workload:'EEVL: in-process parse/assemble/solve/output. Xyce: process launch, netlist I/O, parse/assemble/solve/CSV read. No solver-speed ranking.',
    grid:c.metadata?.grid??(mode!=='linear'?'Fixture-defined common grid and explicit adapter contracts':'Same DC point or logarithmic frequency grid; transients use common output points, explicit small Xyce seed and equal maximum steps')},
    makeInput:()=>c,candidates:[{id:'eevl-editor-analysis',run:()=>{const r=c.runEEVL();firstEEVL??=r;return r;}},
      {id:'xyce-external',run:async()=>{
        await rm(csv,{force:true});
        const {stdout,stderr}=await exec(exe,[input],{cwd:dir,timeout:60000,maxBuffer:16*1024*1024,windowsHide:true});
        const text=await readFile(csv,'utf8'),r=c.parseXyceCSV(text);
        if(!firstXyce){firstXyce=r;await writeFile(join(dir,'stdout.log'),stdout);await writeFile(join(dir,'stderr.log'),stderr);}
        return r;
      }}],validate:(r)=>c.validate(r)},
    {warmups:Number(process.env.WARMUPS??5),samples:Number(process.env.SAMPLES??30),environment});
  reports.push(report);
  if(firstEEVL&&firstXyce){
    await writeFile(join(dir,'eevl-output.json'),JSON.stringify(firstEEVL)+'\n');
    await writeFile(join(dir,'xyce-output.json'),JSON.stringify(firstXyce)+'\n');
    try{evidence.push(compareXyceRows(c,firstEEVL,firstXyce));}
    catch(error){evidence.push({id:c.id,error:String(error.message)});}
  }
  console.log(c.id,report.results.map(r=>`${r.id}: ${r.failures} failures (${r.warmupFailures} warmup)`).join('; '));
}
const result={...aggregateReports(reports),crossEngine:evidence,crossEngineFailures:evidence.filter(e=>e.error).length};
await writeFile(join(out,'node.json'),JSON.stringify(result,null,2)+'\n');
await writeFile(join(out,'node.md'),collectionMarkdown(result));
console.log(result.summary);if(result.summary.ineligible||result.crossEngineFailures)process.exitCode=1;
