import {compareLinearDC} from './linear-dc.mjs';
import {collectionMarkdown} from './aggregate.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import os from 'node:os';
const out=resolve(process.argv[2]??'artifacts/linear-dc');await mkdir(out,{recursive:true});
const result=await compareLinearDC({environment:{node:process.version,v8:process.versions.v8,os:os.platform(),release:os.release(),cpu:os.cpus()[0]?.model,date:new Date().toISOString()},memory:()=>process.memoryUsage()});
await writeFile(join(out,'node.json'),JSON.stringify(result,null,2)+'\n');await writeFile(join(out,'node.md'),collectionMarkdown(result));
console.log(result.summary);if(result.summary.ineligible)process.exitCode=1;
