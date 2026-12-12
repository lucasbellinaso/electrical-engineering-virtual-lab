import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSignature, scriptPinLabels} from '../assets/js/editor/domains/fastsim-script-pins.js';

const src = 'function [y1, y2] = ctrl(ref, meas, t, K)\n  y1 = K*(ref-meas); y2 = ref;\nend\nfunction z = dbl(x)\n z = 2*x;\nend\nfunction [a, b] = va(varargin)\nend\n';

test('script pins: signature of the function (outputs, inputs, single output, varargin)', () => {
  assert.deepEqual(parseSignature(src, 'ctrl'), {ins: ['ref', 'meas', 't', 'K'], outs: ['y1', 'y2']});
  assert.deepEqual(parseSignature(src, 'dbl'), {ins: ['x'], outs: ['z']});
  assert.deepEqual(parseSignature(src, 'va'), {ins: [], outs: ['a', 'b']});
  assert.equal(parseSignature(src, 'nope'), null);
  assert.equal(parseSignature(src, ''), null);
});

test('script pins: only the first nin inputs / nout outputs are signals; vectors come from the widths', () => {
  const l = scriptPinLabels({fn: 'ctrl', nin: 2, nout: 2}, src, {u2: 3, y1: 1, y2: 4});
  assert.deepEqual(l.ins, [{id: 'u1', name: 'ref', vector: false}, {id: 'u2', name: 'meas', vector: true}]);
  assert.deepEqual(l.outs, [{id: 'y1', name: 'y1', vector: false}, {id: 'y2', name: 'y2', vector: true}]);
  assert.deepEqual(scriptPinLabels({fn: 'ctrl', nin: 3, nout: 1}, src).ins.map((x) => x.name), ['ref', 'meas', 't'], 'a declared name is written even if it is t (the user sets nin)');
  assert.deepEqual(scriptPinLabels({fn: 'missing', nin: 1, nout: 1}, src), {ins: [], outs: []});
});
