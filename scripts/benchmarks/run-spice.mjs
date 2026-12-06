import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import {compareSpice} from './spice-lu.mjs';
import {collectionMarkdown} from './aggregate.mjs';
const out=resolve(process.argv[2]??'artifacts/spice-comparison');
await mkdir(out,{recursive:true});
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const provenance=JSON.parse(await readFile(new URL('../../artifacts/spice-lu/provenance.json',import.meta.url),'utf8'));
const collection=await compareSpice({full:process.argv.includes('--full'),eevlVersion:revision,
  environment:{node:process.version,v8:process.versions.v8,os:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,totalMemory:os.totalmem(),date:new Date().toISOString(),eevlRevision:revision},
  memory:()=>process.memoryUsage(),onReport:r=>console.log(r.id+': '+r.results.map(c=>c.id+' '+(c.eligible?'PASS':'FAIL')).join(', '))});
collection.provenance=provenance;
await writeFile(join(out,'report.json'),JSON.stringify(collection)+'\n');
await writeFile(join(out,'report.md'),collectionMarkdown(collection));
console.log(collection.summary);
if(collection.summary.ineligible)process.exitCode=1;
