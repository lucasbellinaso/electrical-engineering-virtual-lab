// Development only: fetch the audited closure, verify bytes, then type-check/emit.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname,resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const lock=JSON.parse(await readFile(new URL('./spice-source-lock.json',import.meta.url),'utf8'));
const out=resolve(root,'artifacts/spice-lu'),src=join(out,'source');
const sha=b=>createHash('sha256').update(b).digest('hex');
for(const entry of lock.files){
  const target=join(src,entry.path);await mkdir(dirname(target),{recursive:true});
  let bytes;try{bytes=await readFile(target);}catch{}
  if(!bytes||sha(bytes)!==entry.sha256){
    const response=await fetch(`https://raw.githubusercontent.com/spicets/spice-ts/${lock.commit}/${entry.path}`);
    assert.ok(response.ok,`${entry.path}: HTTP ${response.status}`);
    bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(sha(bytes),entry.sha256,`${entry.path}: upstream hash mismatch`);
    await writeFile(target,bytes);
  }
  assert.equal(sha(bytes),entry.sha256,entry.path);
}
const tool=resolve(root,'artifacts/benchmark-tools/node_modules/typescript');
assert.equal(JSON.parse(await readFile(join(tool,'package.json'),'utf8')).version,lock.typescript);
// errors.ts has one type-only edge into the simulator-wide types.ts. Extract
// its three exact telemetry interfaces into a declaration file in a separate
// compilation tree. Do not pull circuit/device engines into a solver benchmark.
const ts=await import(pathToFileURL(join(tool,'lib/typescript.js')).href);
const typeSource=await readFile(join(src,'packages/core/src/types.ts'),'utf8');
const ast=ts.default.createSourceFile('types.ts',typeSource,ts.default.ScriptTarget.Latest,true);
const names=['DCConvergenceTelemetry','TransientConvergenceTelemetry','ConvergenceTelemetry'];
const declarations=ast.statements.filter(n=>ts.default.isInterfaceDeclaration(n)&&names.includes(n.name.text));
assert.equal(declarations.length,3);
const sourceRoot=join(out,'compile'),dist=join(out,'dist');
await mkdir(sourceRoot,{recursive:true});
await writeFile(join(sourceRoot,'types.d.ts'),'// Exact declarations extracted from pinned MIT types.ts; see ../LICENSE.\n'+declarations.map(n=>n.getFullText(ast)).join('\n'));
const compileFiles=lock.files.filter(f=>f.path.endsWith('.ts')&&!f.path.endsWith('/types.ts')&&!f.path.includes('/devices/'));
for(const f of compileFiles){const target=join(sourceRoot,f.path.replace('packages/core/src/',''));await mkdir(dirname(target),{recursive:true});await writeFile(target,await readFile(join(src,f.path)));}
await writeFile(join(sourceRoot,'package.json'),'{"type":"module"}\n');
const result=spawnSync(process.execPath,[join(tool,'bin/tsc'),'--target','ES2022','--module','NodeNext',
  '--strict','--noEmitOnError','--rootDir',sourceRoot,'--outDir',dist,
  ...compileFiles.map(f=>join(sourceRoot,f.path.replace('packages/core/src/','')))],{encoding:'utf8'});
assert.equal(result.status,0,result.stdout+result.stderr);
await writeFile(join(out,'package.json'),'{"type":"module","private":true}\n');
await writeFile(join(out,'LICENSE'),await readFile(join(src,'LICENSE')));
const emitted=[];
for(const f of compileFiles){
  const path=f.path.replace('packages/core/src/','').replace(/\.ts$/,'.js');
  emitted.push({path,sha256:sha(await readFile(join(dist,path)))});
}
await writeFile(join(out,'provenance.json'),JSON.stringify({...lock,typeOnlyExtraction:names,emitted},null,2)+'\n');
console.log(`Verified ${lock.files.length} upstream files; TypeScript ${lock.typescript} strict check and emit passed`);
