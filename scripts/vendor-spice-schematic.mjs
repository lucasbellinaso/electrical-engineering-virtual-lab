// Development-only conversion of pinned MIT source to native ESM.
// No npm dependencies, no production build. Use Node 22.18.0 for reproducibility.
import { readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';

const entries = [
  ...['symbols','symbol-styles','layout'].map(name=>['spice-ts/schematic/',name]),
  ['tscircuit/schematic-trace-solver/','minimum-spanning-tree'],
];
const normalize = s => s.replace(/\r\n/g,'\n').replace(/[ \t]+$/gm,'').trim();
for(const [folder,name] of entries){
  const dir=new URL('../assets/vendor/'+folder,import.meta.url);
  const source=await readFile(new URL(name+'.ts',dir),'utf8');
  const code=stripTypeScriptTypes(source,{mode:'strip'});
  const target=new URL(name+'.js',dir);
  const output='// Generated from pinned MIT source; see LICENSE and UPSTREAM.md.\n'+code;
  if(process.argv.includes('--check')){
    const existing=await readFile(target,'utf8');
    assert.equal(normalize(existing),normalize(output),name+' differs from source; regenerate and review');
  }else await writeFile(target,output,'utf8');
}
console.log('Schematic vendor modules '+(process.argv.includes('--check')?'verified':'generated'));
