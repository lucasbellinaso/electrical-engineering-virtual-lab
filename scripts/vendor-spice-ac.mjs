// Add the complex sparse AC solver to the pinned MIT snapshot without touching
// UPSTREAM.json, FOUNDATION.json or any previously emitted JavaScript.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url),vendor=new URL('assets/vendor/spice-ts/solver/',root);
const lock=JSON.parse(await readFile(new URL('scripts/spice-ac-lock.json',root),'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex'),check=process.argv.includes('--check');
const prior=spawnSync(process.execPath,[fileURLToPath(new URL('scripts/vendor-spice-foundation.mjs',root)),'--check'],{cwd:fileURLToPath(root),encoding:'utf8'});
assert.equal(prior.status,0,prior.stdout+prior.stderr);
const base=JSON.parse(await readFile(new URL('UPSTREAM.json',vendor),'utf8')),found=JSON.parse(await readFile(new URL('FOUNDATION.json',vendor),'utf8'));
const work=new URL('artifacts/spice-ac/',root),compile=new URL('compile/',work),dist=new URL('dist/',work);
await mkdir(compile,{recursive:true});
for(const name of ['types.d.ts','package.json'])await writeFile(new URL(name,compile),await readFile(new URL('artifacts/spice-lu/compile/'+name,root)));
const baseTs=base.files.filter(f=>f.path.endsWith('.ts')&&!f.path.endsWith('/types.ts'));
const all=[...baseTs,...found.files,...lock.files];
for(const f of all){
  const source=new URL('source/'+f.path,vendor);let bytes;
  try{bytes=await readFile(source);}catch{}
  const own=lock.files.some(x=>x.path===f.path);
  if(!bytes){
    assert.ok(own&&!check,'Missing preserved source: '+f.path);
    const response=await fetch(`https://raw.githubusercontent.com/spicets/spice-ts/${lock.commit}/${f.path}`);assert.ok(response.ok);
    bytes=Buffer.from(await response.arrayBuffer());
  }
  assert.equal(sha(bytes),f.sha256,f.path);
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),f.gitBlob,f.path);
  if(!check&&own){await mkdir(dirname(fileURLToPath(source)),{recursive:true});await writeFile(source,bytes);}
  const target=new URL(f.path.replace('packages/core/src/',''),compile);
  await mkdir(dirname(fileURLToPath(target)),{recursive:true});await writeFile(target,bytes);
}
const tsc=new URL('artifacts/benchmark-tools/node_modules/typescript/bin/tsc',root);
const result=spawnSync(process.execPath,[fileURLToPath(tsc),'--target','ES2022','--module','NodeNext','--strict','--noEmitOnError',
  '--rootDir',fileURLToPath(compile),'--outDir',fileURLToPath(dist),...all.map(f=>fileURLToPath(new URL(f.path.replace('packages/core/src/',''),compile)))],{encoding:'utf8'});
assert.equal(result.status,0,result.stdout+result.stderr);
for(const f of base.emitted)assert.equal(sha(await readFile(new URL(f.path,dist))),f.sha256,'Base emission changed: '+f.path);
for(const f of found.emitted)assert.equal(sha(await readFile(new URL(f.path,dist))),f.sha256,'Foundation emission changed: '+f.path);
const emitted=[];
for(const f of lock.files){
  const path=f.path.replace('packages/core/src/','').replace(/\.ts$/,'.js'),bytes=await readFile(new URL(path,dist)),target=new URL('dist/'+path,vendor);
  emitted.push({path,sha256:sha(bytes)});
  if(check)assert.equal(sha(await readFile(target)),sha(bytes),path);
  else{await mkdir(dirname(fileURLToPath(target)),{recursive:true});await writeFile(target,bytes);}
}
const manifest=JSON.stringify({...lock,baseSha256:sha(await readFile(new URL('UPSTREAM.json',vendor))),foundationSha256:sha(await readFile(new URL('FOUNDATION.json',vendor))),emitted},null,2)+'\n';
if(check)assert.equal(await readFile(new URL('AC.json',vendor),'utf8'),manifest);
else await writeFile(new URL('AC.json',vendor),manifest);
console.log(`MIT AC solver ${check?'verified':'generated'}: ${lock.files.length} new sources, ${emitted.length} new JS; base and foundation unchanged`);
