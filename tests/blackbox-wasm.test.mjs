import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileWithWcc} from '../assets/js/c-compiler/compile-core.js';
import {inspectBlackBoxModule, compareBlackBoxModules} from '../assets/js/fastsim/blackbox-wasm.js';
const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
const EXPORTS = ['__eevl_inputs', '__eevl_outputs', '__eevl_step'];
const build = async (c) => {
  const r = await compileWithWcc({files: {'controller.c': c}, entryPoints: EXPORTS, noMain: true}, {wasmBytes, sysroot});
  assert.equal(r.exitCode, 0, r.stderr); return r.wasm;
};
const ctl = (gain) => `static float in_[2], out_[1], integ = 0.0f;
float *__eevl_inputs(void){return in_;} float *__eevl_outputs(void){return out_;}
void __eevl_step(void){float e = in_[0] - in_[1]; integ += 0.35f * e; out_[0] = ${gain}f * e + integ;}`;

test('a compiled controller satisfies the contract: three exports, memory, no imports, no start', async () => {
  const r = inspectBlackBoxModule(await build(ctl('1.7')));
  assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.deepEqual(r.imports, []);
});
test('missing exports, imports, a start section and garbage are reported', async () => {
  const withImport = new Uint8Array([0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 2,7,1,1,109,1,102,0,0]);
  assert.ok(inspectBlackBoxModule(withImport).problems.some(p => p.code === 'has-imports'));
  assert.ok(inspectBlackBoxModule(withImport).problems.some(p => p.code === 'missing-export'));
  const withStart = new Uint8Array([0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 3,2,1,0, 8,1,0, 10,4,1,2,0,11]);
  assert.ok(inspectBlackBoxModule(withStart).problems.some(p => p.code === 'has-start'));
  assert.equal(inspectBlackBoxModule(new Uint8Array([1, 2, 3])).problems[0].code, 'invalid-module');
});
test('equal controllers compare equal and a different gain is caught at the first step', async () => {
  const a = await build(ctl('1.7')), b = await build(ctl('1.7')), c = await build(ctl('1.8'));
  const same = await compareBlackBoxModules(a, b, {nin: 2, nout: 1});
  assert.deepEqual([same.same, same.steps, same.firstDifference], [true, 500, null]);
  const diff = await compareBlackBoxModules(a, c, {nin: 2, nout: 1});
  assert.equal(diff.same, false); assert.equal(diff.firstDifference.step, 0); assert.notEqual(diff.firstDifference.a, diff.firstDifference.b);
});
test('invalid port counts are rejected', async () => {
  const a = await build(ctl('1.7'));
  await assert.rejects(compareBlackBoxModules(a, a, {nin: 0, nout: 1}), RangeError);
  await assert.rejects(compareBlackBoxModules(a, a, {nin: 17, nout: 1}), RangeError);
});
