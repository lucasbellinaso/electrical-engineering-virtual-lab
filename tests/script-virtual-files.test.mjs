import test from 'node:test';
import assert from 'node:assert/strict';
import {createVirtualFiles,encodeVirtualFiles,decodeVirtualFiles} from '../assets/js/virtual-files.js';
import {virtualRunFiles,createScriptFileOutputs} from '../assets/js/script/exec/virtual-file-adapter.js';
import {runScript} from './helpers/run-script.mjs';
for(const mode of ['debug','fast']){
 test('virtual '+mode+': nested CSV input, all text writers, read-after-write, no input mutation',async()=>{
  const input=createVirtualFiles();input.write('dados/a.csv','1,2\n3,4\n');
  const r=await runScript("A=readmatrix('dados/a.csv'); writematrix(2*A,'out/a.csv'); B=csvread('out/a.csv'); csvwrite('out/b.csv',B); C=dlmread('out/b.csv',','); dlmwrite('out/c.txt',C, ';');",{mode,files:{virtual:true,virtualFiles:virtualRunFiles(input)}});
  assert.equal(r.ok,true,JSON.stringify(r.error));assert.deepEqual([...r.env.C.re],[2,6,4,8]);
  const out=createScriptFileOutputs();out.accept({type:'files-out',files:r.filesOut});
  const received=await decodeVirtualFiles(await encodeVirtualFiles(out.store));
  assert.equal(received.readText('out/c.txt'),'2;4\n6;8\n');
  assert.equal(input.readText('dados/a.csv'),'1,2\n3,4\n');assert.equal(input.count,1);
 });
 test('virtual '+mode+': reject traversal; a physical folder takes subfolders too, and no traversal',async()=>{
  const virtual={virtual:true,virtualFiles:[]};
  assert.equal((await runScript("writematrix(1,'../x.csv');",{mode,files:virtual})).error.code,'badFileName');
  assert.deepEqual((await runScript("writematrix(1,'out/x.csv');",{mode,files:{files:{},folder:'local'}})).filesOut,{'out/x.csv':'1\n'});
  assert.equal((await runScript("writematrix(1,'../x.csv');",{mode,files:{files:{},folder:'local'}})).error.code,'badFileName');
 });
}
test('figure export snapshot and rendered bytes share the same output store',async()=>{
 const r=await runScript("plot([1 2],[3 4]); exportgraphics(gcf,'figures/a.svg');",{mode:'fast',files:{virtual:true,virtualFiles:[]}});
 assert.equal(r.ok,true,JSON.stringify(r.error));assert.equal(r.figureExports.length,1);
 const out=createScriptFileOutputs();out.accept({type:'fig-export',requests:r.figureExports});
 const request=out.figureRequests()[0];assert.equal(request.filename,'figures/a.svg');
 const svg='<svg xmlns="http://www.w3.org/2000/svg"/>';
 await out.acceptFigure(request,new Blob([svg],{type:'image/svg+xml'}));
 assert.equal(out.figureRequests().length,0);assert.equal(out.store.readText(request.filename),svg);
});
