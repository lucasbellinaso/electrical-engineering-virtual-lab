import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {WASI} from 'node:wasi';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm',import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json',import.meta.url)));
const compile = p => compileWithWcc(p,{wasmBytes,sysroot});
test('compiles separate C files, header, struct pointer and macros', async () => {
 const result=await compile({files:{'main.c':'#include "ctrl.h"\nint main(void){ State s={{1,2,3}}; return step(&s)!=6; }', 'ctrl.h':'typedef struct {float x[3];} State; int step(State *);', 'ctrl.c':'#include "ctrl.h"\n#define ADD(a,b) ((a)+(b))\nint step(State *s){return ADD(s->x[0],s->x[1])+s->x[2];}'}});
 assert.equal(result.exitCode,0,result.stderr); assert.ok(result.wasm);
 const wasi=new WASI({version:'preview1',returnOnExit:true});
 const instance=await WebAssembly.instantiate(result.wasm,{wasi_snapshot_preview1:wasi.wasiImport});
 assert.equal(wasi.start(instance.instance),0);
});
test('reports invalid C without returning wasm',async()=>{ const r=await compile({files:{'main.c':'int main( {'}}); assert.notEqual(r.exitCode,0); assert.equal(r.wasm,null); assert.ok(r.stderr); });
test('rejects unsafe project paths',async()=>{await assert.rejects(compile({files:{'../a.c':'int main(){}'}}),/Invalid project file/);});
test('exports DSP-style callable function without main',async()=>{const r=await compile({files:{'control.c':'float step(float x){ return x*2; }'},entryPoints:['step'],noMain:true});assert.equal(r.exitCode,0,r.stderr);const {instance}=await WebAssembly.instantiate(r.wasm,{});assert.equal(instance.exports.step(1.25),2.5);});
