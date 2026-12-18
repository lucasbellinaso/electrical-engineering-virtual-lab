import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileBlackBox } from '../src/compile.mjs';
import { obfuscate, OBFUSCATION_LEVELS } from '../src/obfuscate.mjs';

// A small stateful controller (PI with an accumulator), exercising the same contract the Fast Sim
// `simple_c` block already uses (assets/js/fastsim/simple-c.js): two inputs, one output, static
// state across steps, float32 throughout.
const CONTROLLER_C = `
static float integ = 0.0f;
static float kp = 1.7f, ki = 0.35f;
float *__eevl_inputs(void);
float *__eevl_outputs(void);
void __eevl_step(void){
  float *in = __eevl_inputs(); float *out = __eevl_outputs();
  float ref = in[0], meas = in[1], err = ref - meas;
  integ += ki * err;
  out[0] = kp * err + integ;
}
static float in_[2], out_[1];
float *__eevl_inputs(void){ return in_; }
float *__eevl_outputs(void){ return out_; }
`;
const ENTRY_POINTS = ['__eevl_inputs', '__eevl_outputs', '__eevl_step'];

async function instantiate(wasmBytes) {
  const instance = await WebAssembly.instantiate(await WebAssembly.compile(wasmBytes), {});
  const e = instance.exports;
  return { e, mem: () => new Float32Array(e.memory.buffer) };
}

// Deterministic PRNG (no external dependency): mulberry32.
function prng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 20 - 10;
  };
}

test('obfuscated (strip) module matches the raw module step by step', async () => {
  const raw = await compileBlackBox({ files: { 'controller.c': CONTROLLER_C }, entryPoints: ENTRY_POINTS });
  const obf = obfuscate(raw, 'strip');
  assert.ok(obf.length > 0);

  const a = await instantiate(raw), b = await instantiate(obf);
  const ipA = a.e.__eevl_inputs() / 4, opA = a.e.__eevl_outputs() / 4;
  const ipB = b.e.__eevl_inputs() / 4, opB = b.e.__eevl_outputs() / 4;
  const rand = prng(12345);

  for (let i = 0; i < 500; i++) {
    const ref = rand(), meas = rand();
    const memA = a.mem(); memA[ipA] = ref; memA[ipA + 1] = meas; a.e.__eevl_step();
    const memB = b.mem(); memB[ipB] = ref; memB[ipB + 1] = meas; b.e.__eevl_step();
    assert.equal(a.mem()[opA], b.mem()[opB], `step ${i}: outputs diverged (ref=${ref}, meas=${meas})`);
  }
});

test('obfuscated module keeps the Fast Sim black-box contract (exports and memory)', async () => {
  const raw = await compileBlackBox({ files: { 'controller.c': CONTROLLER_C }, entryPoints: ENTRY_POINTS });
  const obf = obfuscate(raw, 'strip');
  const { e } = await instantiate(obf);
  assert.deepEqual(new Set(Object.keys(e)), new Set([...ENTRY_POINTS, 'memory']));
  assert.ok(e.memory instanceof WebAssembly.Memory);
});

test('level "none" returns the module unchanged', async () => {
  const raw = await compileBlackBox({ files: { 'controller.c': CONTROLLER_C }, entryPoints: ENTRY_POINTS });
  assert.equal(obfuscate(raw, 'none'), raw);
});

test('an unknown level is rejected', async () => {
  const raw = await compileBlackBox({ files: { 'controller.c': CONTROLLER_C }, entryPoints: ENTRY_POINTS });
  assert.throws(() => obfuscate(raw, 'encrypt'), /unknown level/);
  assert.deepEqual(OBFUSCATION_LEVELS, ['none', 'strip']);
});

test('a compile error surfaces the compiler diagnostics', async () => {
  await assert.rejects(
    compileBlackBox({ files: { 'controller.c': 'this is not C' }, entryPoints: ENTRY_POINTS }),
    /WCC compilation failed/,
  );
});
