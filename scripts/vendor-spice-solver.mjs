// Publish only the audited solver closure. Compilation reuses the benchmark build.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),vendor=new URL('assets/vendor/spice-ts/solver/',root);
const build=spawnSync(process.execPath,[fileURLToPath(new URL('scripts/benchmarks/prepare-spice.mjs',root))],{cwd:fileURLToPath(root),encoding:'utf8'});
assert.equal(build.status,0,build.stdout+build.stderr);
const artifact=new URL('artifacts/spice-lu/',root);
const provenance=JSON.parse(await readFile(new URL('provenance.json',artifact),'utf8'));
const check=process.argv.includes('--check'),sha=b=>createHash('sha256').update(b).digest('hex');
const files=[...provenance.files.map(f=>({from:'source/'+f.path,to:'source/'+f.path,sha256:f.sha256})),
  ...provenance.emitted.map(f=>({from:'dist/'+f.path,to:'dist/'+f.path,sha256:f.sha256})),
  {from:'LICENSE',to:'LICENSE',sha256:provenance.files.find(f=>f.path==='LICENSE').sha256}];
for(const f of files){
  const bytes=await readFile(new URL(f.from,artifact));assert.equal(sha(bytes),f.sha256,f.from);
  const target=new URL(f.to,vendor);
  if(check)assert.equal(sha(await readFile(target)),f.sha256,f.to+' differs; investigate before regenerating');
  else{await mkdir(dirname(fileURLToPath(target)),{recursive:true});await writeFile(target,bytes);}
}
const manifest=JSON.stringify(provenance,null,2)+'\n';
if(check)assert.equal(await readFile(new URL('UPSTREAM.json',vendor),'utf8'),manifest);
else await writeFile(new URL('UPSTREAM.json',vendor),manifest);
console.log(`spice-ts solver ${check?'verified':'generated'}: ${provenance.files.length} preserved sources/notices, ${provenance.emitted.length} emitted JS modules`);
