import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {simpleCSource,simpleCExports,simpleCSignature,bytesToBase64,createSimpleCInstance} from '../assets/js/fastsim/simple-c.js';
import {runModel} from '../assets/js/fastsim/runner.js';
const wasmBytes=await readFile(new URL('../assets/vendor/wcc/1/cc.wasm',import.meta.url));
const sysroot=JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json',import.meta.url)));
async function params(source,nin=1,nout=1){const r=await compileWithWcc({files:{'controller.c':simpleCSource(source,nin,nout)},entryPoints:simpleCExports,noMain:true},{wasmBytes,sysroot});assert.equal(r.exitCode,0,r.stderr);return {nin,nout,Ts:0.0001,cSource:source,cWasm:bytesToBase64(r.wasm),cStamp:simpleCSignature(source,nin,nout)};}
const dir=await mkdtemp(join(tmpdir(),'fastsim-c-')); let n=0;
const loader=async code=>{const f=join(dir,`${n++}.mjs`);await writeFile(f,code);return import(pathToFileURL(f).href);};
test.after(()=>rm(dir,{recursive:true,force:true}));
test('aliases, arrays and per-instance static state',async()=>{const p=await params('static float s=0; s+=x1 + in[1]; y1=s; out[1]=x2*2;',2,2); const a=createSimpleCInstance(p),b=createSimpleCInstance(p);const ins=[Float64Array.of(1),Float64Array.of(2)],oa=[Float64Array.of(0),Float64Array.of(0)],ob=[Float64Array.of(0),Float64Array.of(0)];a.step(ins,oa);a.step(ins,oa);b.step(ins,ob);assert.deepEqual(oa.map(x=>x[0]),[6,4]);assert.deepEqual(ob.map(x=>x[0]),[3,4]);assert.throws(()=>createSimpleCInstance({...p,cSource:'y1=0;'}),/compile/);});
test('discrete sample times, independent instances and reset between runs',async()=>{const p=await params('static float z=0; z+=x1; y1=z;');const m={format:'eevl-fastsim-model',version:1,name:'m',constants:{},parameters:{},states:{},scripts:{init:'',functions:'',post:''},simulation:{tStop:0.0004,dt:0.00004,decimation:1,switchingEvents:true},netlist:{components:[{id:'IN',type:'constant',params:{value:'2'},ports:{y:'u'}},...['A','B'].map(id=>({id,type:'simple_c',params:p,ports:{u1:'u',y1:id}})),...['A','B'].map(id=>({id:'P'+id,type:'probe',params:{name:'v'+id},ports:{u:id}}))]}}; const a=await runModel(m,{}, {loader}),b=await runModel(m,{}, {loader});assert.deepEqual(Array.from(a.signals.vA),[2,4,6,8,10]);assert.deepEqual(Array.from(a.signals.vB),[2,4,6,8,10]);assert.deepEqual(Array.from(b.signals.vA),[2,4,6,8,10]);});

test('editor exposes configurable ports and multiline code',async()=>{
 const {createRegistry,componentPorts}=await import('../assets/js/editor/document.js');
 const {fastsimDomain}=await import('../assets/js/editor/domains/fastsim.js');
 const registry=createRegistry([fastsimDomain]); const d=registry.getType('simple_c');
 assert.equal(d.params.cSource.multiline,true);
 const params={...Object.fromEntries(Object.entries(d.params).map(([k,v])=>[k,v.default])),nin:2,nout:3};
 assert.deepEqual(componentPorts(registry,{type:'simple_c',params}).map(p=>p.id),['u1','u2','y1','y2','y3']);
});

test('text models preserve multiline C source and compiled stamp',async()=>{
 const {printModelText,parseModelText}=await import('../assets/js/fastsim/text-model.js');
 const source='// sample with % and quotes\nstatic float s = 0;\ns += x1;\ny1 = s;\n';
 const p=await params(source);const model={format:'eevl-fastsim-model',version:1,name:'m',constants:{},parameters:{},states:{},scripts:{init:'',functions:'',post:''},simulation:{tStop:0.001,dt:0.0001},netlist:{components:[{id:'C',type:'simple_c',params:p,ports:{u1:'u',y1:'y'}}]}};
 const parsed=parseModelText(printModelText(model));assert.deepEqual(parsed.errors,[]);const got=parsed.model.netlist.components[0].params;assert.equal(got.cSource,source);assert.equal(got.cStamp,p.cStamp);assert.equal(got.cWasm,p.cWasm);
});

test('C diagnostics refer to the user body instead of the generated wrapper',async()=>{
 const {simpleCDiagnostics}=await import('../assets/js/fastsim/simple-c.js');
 assert.equal(simpleCDiagnostics('/work/controller.c(8): error\n/work/controller.c(2): wrapper','one\ntwo',1,1),'/work/controller.c(2): error\n/work/controller.c(2): wrapper');
 assert.equal(simpleCDiagnostics('/work/controller.c(10): error','one\ntwo',2,2),'/work/controller.c(2): error');
});

test('custom input/output names replace x1.. / y1.. and keep the stamp compatible',async()=>{
 const {simpleCNames,simpleCPortNames}=await import('../assets/js/fastsim/simple-c.js');
 assert.equal(simpleCSignature('y1=x1;',1,1),JSON.stringify(['y1=x1;',1,1]),'unnamed blocks keep their old stamp');
 assert.notEqual(simpleCSignature('y1=x1;',1,1,'erro','sai'),simpleCSignature('y1=x1;',1,1));
 assert.deepEqual(simpleCNames('erro, ,ref',3,'x'),['erro','x2','ref']);
 assert.deepEqual(simpleCPortNames({nin:2,nout:1,inNames:'a',outNames:''}),{ins:['a','x2'],outs:['y1']});
 assert.deepEqual(simpleCPortNames({nin:1,nout:1,inNames:'int',outNames:''}),{ins:['x1'],outs:['y1']},'invalid lists show the defaults on the symbol');
 for (const bad of ['1a','a b','int','in','__x','x2']) assert.throws(()=>simpleCNames(bad,2,'x'),/Simple C Function/,bad);
 assert.throws(()=>simpleCNames('a,a',2,'x'),/duplicate/);
 assert.throws(()=>simpleCNames('a,b,c',2,'x'),/names for 2 ports/);
 assert.throws(()=>simpleCSource('y1=0;',1,1,'a','a'),/duplicate/);
 const src='static float s=0; s+=erro*ganho; sai=s; y2=-s;';
 const inNames='erro,ganho', outNames='sai';
 assert.throws(()=>simpleCSource(src,2,2,inNames,outNames+',y1'),/reserved/);
 const code=simpleCSource(src,2,2,inNames,outNames);
 assert.match(code,/#define erro in\[0\]\n#define ganho in\[1\]\n#define sai out\[0\]\n#define y2 out\[1\]/);
 assert.equal(code.split('\n').indexOf('static float s=0; s+=erro*ganho; sai=s; y2=-s;'),2+2+4,'wrapper keeps the line offset of the diagnostics');
 const r=await compileWithWcc({files:{'controller.c':code},entryPoints:simpleCExports,noMain:true},{wasmBytes,sysroot});assert.equal(r.exitCode,0,r.stderr);
 const p={nin:2,nout:2,Ts:0.0001,inNames,outNames,cSource:src,cWasm:bytesToBase64(r.wasm),cStamp:simpleCSignature(src,2,2,inNames,outNames)};
 const c=createSimpleCInstance(p),outs=[Float64Array.of(0),Float64Array.of(0)];
 c.step([Float64Array.of(2),Float64Array.of(3)],outs);assert.deepEqual(outs.map(x=>x[0]),[6,-6]);
 assert.throws(()=>createSimpleCInstance({...p,inNames:'a,b'}),/compile/,'renaming a port requires recompiling');
});

test('text models keep the custom port names',async()=>{
 const {printModelText,parseModelText}=await import('../assets/js/fastsim/text-model.js');
 const model={format:'eevl-fastsim-model',version:1,name:'m',constants:{},parameters:{},states:{},scripts:{init:'',functions:'',post:''},simulation:{tStop:0.001,dt:0.0001},netlist:{components:[{id:'C',type:'simple_c',params:{nin:2,nout:1,Ts:0.0001,cSource:'sai=erro;',inNames:'erro,ref',outNames:'sai'},ports:{u1:'u',u2:'v',y1:'y'}}]}};
 const parsed=parseModelText(printModelText(model));assert.deepEqual(parsed.errors,[]);
 const got=parsed.model.netlist.components[0].params;assert.equal(got.inNames,'erro,ref');assert.equal(got.outNames,'sai');
});
