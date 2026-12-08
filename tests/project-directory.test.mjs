import test from 'node:test';
import assert from 'node:assert/strict';
import {imageMime,validLeaf,listVisibleDirectory,writeDirectoryFile,duplicateDirectoryFile,renameDirectoryEntry,removeDirectoryEntry} from '../assets/js/project-directory.js';
function folder(name,entries={}){return {name,kind:'directory',async *entries(){yield* Object.entries(entries)},async getDirectoryHandle(n,{create}={}){if(!entries[n]&&create)entries[n]=folder(n);return entries[n]},async getFileHandle(n,{create}={}){if(!entries[n]&&create)entries[n]={kind:'file',name:n,async createWritable(){return {write:async v=>{entries[n].data=v},close:async()=>{},abort:async()=>{}}}};return entries[n]}}}
test('lazy tree, directories first, path identity and binary writes',async()=>{
 const root=folder('root',{a:{kind:'file'},figures:folder('figures',{a:{kind:'file'}})});
 assert.deepEqual((await listVisibleDirectory(root,new Set())).map(e=>e.path),['figures','a']);
 assert.deepEqual((await listVisibleDirectory(root,new Set(['figures']))).map(e=>e.path),['figures','figures/a','a']);
 const bytes=new Blob(['png']);const file=await writeDirectoryFile(root,'figures/out.png',bytes);assert.equal(file.data,bytes);
 await assert.rejects(writeDirectoryFile(root,'../bad.png',bytes));
 assert.equal(imageMime('FIG.SVG'),'image/svg+xml');assert.equal(imageMime('a.evls'),null);
 assert.equal(validLeaf('a b.png'),true);assert.equal(validLeaf('a/b'),false);
});

test('directory operations preserve originals and require explicit recursive deletion',async()=>{
 const payload=new Blob(['image']);const original={kind:'file',name:'a.png',getFile:async()=>payload};
 const root=folder('root',{'a.png':original,'a - copy.png':{kind:'file'},empty:folder('empty'),full:folder('full',{a:original})});
 const removed=[];root.removeEntry=async(name,opts)=>{removed.push([name,opts]);};
 const entries=await listVisibleDirectory(root,new Set());const get=name=>entries.find(e=>e.name===name);
 const copy=await duplicateDirectoryFile(get('a.png'));assert.equal(copy.name,'a - copy 2.png');assert.equal(copy.handle.data,payload);
 await assert.rejects(renameDirectoryEntry(get('full'),'other'));
 await renameDirectoryEntry(get('empty'),'new');assert.deepEqual(removed.pop(),['empty',undefined]);
 await removeDirectoryEntry(get('full'));assert.deepEqual(removed.pop(),['full',{recursive:false}]);
 await removeDirectoryEntry(get('full'),{recursive:true});assert.deepEqual(removed.pop(),['full',{recursive:true}]);
});

// The shared stylesheet must not reveal actions for arbitrary hovered containers.
test('directory action visibility is scoped to a single row and versioned on EEVL Scripts entry',async()=>{
 const {readFile}=await import('node:fs/promises');
 const shared=await readFile(new URL('../assets/css/project-directory.css',import.meta.url),'utf8');
 const studio=await readFile(new URL('../experiments/script-studio/studio.css',import.meta.url),'utf8');
 const page=await readFile(new URL('../experiments/script-studio/index.html',import.meta.url),'utf8');
 assert.match(shared,/\.eevl-directory-row:hover>\.eevl-directory-actions/);
 assert.match(studio,/#folder-disk > \.s-frow > \.s-fact\{display:none!important\}/);
 assert.match(studio,/#folder-disk > \.s-frow:hover > \.s-fact\{display:inline-flex!important\}/);
 assert.match(page,/studio\.css\?v=1\.1\.107/);
 assert.match(page,/project-directory\.css\?v=1\.1\.78/);
});
