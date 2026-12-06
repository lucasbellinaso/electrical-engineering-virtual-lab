import test from 'node:test';
import assert from 'node:assert/strict';
import {indexProjectDirectory,projectNameConflict} from '../assets/js/project-directory.js';
const file={kind:'file'};
const dir=entries=>({kind:'directory',async *entries(){yield* Object.entries(entries)}});
const policy={symbolOf:n=>n.endsWith('.c')?n.slice(0,-2):null,isReserved:n=>n==='printf'};
test('recursive index uses injected language rules, including collapsed directories',async()=>{
 const index=await indexProjectDirectory(dir({'a.c':file,'sub':dir({'a.c':file,'printf.c':file,'a.csv':file})}),policy);
 assert.equal(index.conflicts.get('a.c').kind,'duplicate');
 assert.equal(index.conflicts.get('sub/a.c').kind,'duplicate');
 assert.equal(index.conflicts.get('sub/printf.c').kind,'reserved');
 assert.equal(index.conflicts.has('sub/a.csv'),false);
 assert.equal(projectNameConflict(index,'a.c',policy).kind,'duplicate');
 assert.equal(projectNameConflict(index,'b.c',policy),null);
});
test('incomplete indexes fail closed',async()=>assert.rejects(indexProjectDirectory(dir({'sub':dir({'a.c':file})}),{...policy,maxDepth:0})));
