import {test} from 'node:test';
import assert from 'node:assert/strict';
import {harden, STRIP_PASSES, OBFUSCATION_LEVELS} from '../assets/js/c-compiler/harden.js';
// The real Binaryen is exercised by tools/blackbox-wasm (npm test there) and tests/browser/harden.html;
// here a stub binaryen checks the shared module's own logic: levels, pass order, validation, disposal.
function stub({valid = [true, true]} = {}) {
  const calls = []; let n = 0;
  return {calls, readBinary(bytes) { calls.push(['read', bytes.length]); return {
    validate() { calls.push(['validate']); return valid[n++] ?? true; },
    runPasses(p) { calls.push(['passes', p]); }, emitBinary() { calls.push(['emit']); return new Uint8Array([1, 2, 3]); },
    dispose() { calls.push(['dispose']); } }; }};
}
test('levels are none and strip, and none returns the same bytes untouched', () => {
  assert.deepEqual([...OBFUSCATION_LEVELS], ['none', 'strip']);
  const bytes = new Uint8Array([0, 97, 115, 109]), b = stub();
  assert.equal(harden(b, bytes, 'none'), bytes); assert.equal(b.calls.length, 0);
});
test('strip runs the shared pass list between two validations and disposes the module', () => {
  const b = stub(), out = harden(b, new Uint8Array(8), 'strip');
  assert.deepEqual([...out], [1, 2, 3]);
  assert.deepEqual(b.calls.map(c => c[0]), ['read', 'validate', 'passes', 'validate', 'emit', 'dispose']);
  assert.deepEqual(b.calls[2][1], [...STRIP_PASSES]);
});
test('an invalid module before or after the passes throws and still disposes', () => {
  for (const valid of [[false], [true, false]]) {
    const b = stub({valid});
    assert.throws(() => harden(b, new Uint8Array(8)), /failed to validate/);
    assert.equal(b.calls.at(-1)[0], 'dispose');
  }
});
test('unknown level and missing binaryen are rejected', () => {
  assert.throws(() => harden(stub(), new Uint8Array(1), 'encrypt'), /unknown level/);
  assert.throws(() => harden({}, new Uint8Array(1), 'strip'), /binaryen object is required/);
});
