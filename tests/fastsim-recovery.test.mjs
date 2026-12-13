import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetwork} from '../assets/js/fastsim/network.js';

// A single coarse step jumps from the first to the last segment, then back
// to the middle. Two half steps can each converge in two iterations.
function trial(dt, tauQuant, edge = false) {
  const net = createNetwork({elements: [
    {id: 'I', kind: 'I', a: '0', b: 'x', input: 0},
    {id: 'C', kind: 'C', a: 'x', b: '0', value: 1, v0: 0},
    {id: 'N', kind: 'NR', a: 'x', b: '0', x: [0, 1, 2, 3], y: [0, 1, 5, 20]},
    {id: 'S', kind: 'SW', a: 'aux', b: '0', ron: 1, roff: 1e7},
  ]});
  const st = net.stepper(dt, {maxSwitchIter: 2, tauQuant}), x = net.x0(), hooks = [];
  st.setSubStepHook((h, y0, y1, sw) => hooks.push([h, sw[0]]));
  const advance = () => edge
    ? st.stepEvents(x, [3], [0], [{tau: 2, switchIndex: 0, newState: 1}])
    : st.step(x, [3], [0]);
  return {x, st, hooks, advance};
}

test('recovery matches independent half steps, with no duplicate loss intervals', () => {
  const coarse = trial(2, 1 / 64), fine = trial(1, 1 / 64);
  coarse.advance(); fine.advance(); fine.advance();
  assert.deepEqual(coarse.x, fine.x);
  assert.deepEqual(coarse.hooks, [[1, 0], [1, 0]]);
  assert.equal(coarse.st.stats().recoverySplits, 1);
  assert.equal(fine.st.stats().recoverySplits, 0);
});

test('recovery preserves a scheduled switching edge', () => {
  const r = trial(4, 1 / 64, true);
  r.advance();
  assert.deepEqual(r.hooks, [[1, 0], [1, 0], [2, 1]]);
});

test('no finer tick available reports the failure without committing the trial', () => {
  const r = trial(2, 1);
  assert.throws(r.advance, e => e.code === 'FASTSIM_CONVERGENCE' && e.offset === 2);
  assert.equal(r.x[0], 0);
  assert.deepEqual(r.hooks, []);
});
