// Development-only packaging; reuse the offline inventory, excluding UI assets.
import {readFile, mkdir, copyFile, writeFile, readdir} from 'node:fs/promises';
import {resolve, dirname, relative, sep} from 'node:path';
import {execFileSync} from 'node:child_process';
const [toolId, target] = process.argv.slice(2);
if (!toolId || !target) throw Error('Usage: package-computational-module.mjs TOOL NEW_DIRECTORY');
const root=resolve(import.meta.dirname,'..'), out=resolve(target);
const catalog=JSON.parse(await readFile(resolve(root,'experiments/ai-connection/tools.json'),'utf8'));
const tool=catalog.tools.find(t=>t.id===toolId), spec=tool?.computationalArtifact;
if (!spec) throw Error('No computational artifact for '+toolId);
const offline=JSON.parse(await readFile(resolve(root,'data/offline-manifest.json'),'utf8'));
const app=offline.simulators[toolId.split('.')[0]];
if (!app) throw Error('No offline inventory');
const renderFiles=spec.browserArtifact?offline.integrations['ai-connection'].files.filter(p=>!p.startsWith('experiments/ai-connection/skills/')&&!p.endsWith('.md')):[];
const files=[...new Set([...app.files.filter(p=>(spec.includePrefixes??['assets/js/core/']).some(prefix=>p.startsWith(prefix)) && p.endsWith('.js')),spec.entry,...(spec.extraFiles??[]),...renderFiles,'LICENSE'])].sort();
await mkdir(out);
for(const file of files){
  const src=resolve(root,file), dst=resolve(out,file);
  if(!src.startsWith(root+sep)||!dst.startsWith(out+sep)) throw Error('Invalid path');
  await mkdir(dirname(dst),{recursive:true}); await copyFile(src,dst);
}
await writeFile(resolve(out,'package.json'),JSON.stringify({type:'module'})+'\n');
await writeFile(resolve(out,'runtime-manifest.json'),JSON.stringify({tool:toolId,sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),entry:spec.entry,files},null,2)+'\n');
