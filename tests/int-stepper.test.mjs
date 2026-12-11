import test from 'node:test';
import assert from 'node:assert/strict';
import {stepInteger} from '../assets/js/ui/int-stepper.js';

test('stepInteger: steps by the step size inside [min, max]; text that is not a whole number is left alone', () => {
  assert.equal(stepInteger('4', 1), 5);
  assert.equal(stepInteger('4', -1, {min: 4}), 4);
  assert.equal(stepInteger('8', 1, {max: 8}), 8);
  assert.equal(stepInteger('2000', 1, {step: 100, min: 100, max: 20000}), 2100);
  assert.equal(stepInteger(' -3 ', 1), -2);
  for (const bad of ['', 'np', '1.5', '1e3', '2k']) assert.equal(stepInteger(bad, 1), null, bad);
  assert.equal(stepInteger('5', 1, {step: 0}), 6);
});
