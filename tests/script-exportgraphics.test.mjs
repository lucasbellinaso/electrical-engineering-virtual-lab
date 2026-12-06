import test from 'node:test';
import assert from 'node:assert/strict';
import {runScript} from './helpers/run-script.mjs';
import * as F from '../assets/js/script/runtime/figures.js';
import {isValidOutputPath} from '../assets/js/script/runtime/io.js';
import {createFileWriter} from '../experiments/script-studio/files-io.js';
test('capture snapshots before modification and close',()=>{
 F.resetFigures();F.figure(2);F.setTitle('first');F.requestFigureExport(2,{filename:'a.svg'});F.setTitle('second');F.requestFigureExport(2,{filename:'b.svg'});F.closeFigure(2);
 const r=F.takeFigureExports();assert.equal(r.length,2);assert.equal(r[0].spec.axes[0].title,'first');assert.equal(r[1].spec.axes[0].title,'second');
});
test('valid scripts and rejected options in both modes',async()=>{
 for(const mode of ['debug','fast']){
  assert.equal((await runScript('plot(1:3); exportgraphics(gcf, "a.svg");',{mode})).ok,true);
  for(const code of ['exportgraphics(99,"a.svg");','exportgraphics(gcf,"../a.svg");','exportgraphics(gcf,"a.pdf");','exportgraphics(gcf,"a.png","Resolution",-1);'])assert.equal((await runScript(code,{mode})).ok,false,code);
 }
});
test('safe relative paths and binary download',async()=>{
 assert.equal(isValidOutputPath('figuras/a.png'),true);
 for(const p of ['../a.svg','/a.svg','a//b.svg','C:/a.svg','a\\b.svg'])assert.equal(isValidOutputPath(p),false,p);
 const got=[];const w=createFileWriter({download:(...args)=>got.push(args)});const png=new Blob([new Uint8Array([137,80,78,71])],{type:'image/png'});
 w.addBinary('figuras/a.png',png);assert.deepEqual((await w.finish()).names,['figuras/a.png']);assert.deepEqual(got,[['figuras__a.png',png]]);
});
