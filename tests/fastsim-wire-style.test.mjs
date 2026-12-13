import test from 'node:test';
import assert from 'node:assert/strict';
import {commandNames, isCommandNet} from '../experiments/fast-sim/wire-style.js';

const c = (type, params = {}) => ({type, params});

test('gate pins, PWM outputs and named commands are commands; other signals are not', () => {
  const names = commandNames([c('switch', {symbolStyle: 'name', signal: 'g1'}), c('switch', {symbolStyle: 'pin', signal: 'zz'})]);
  assert.deepEqual([...names], ['g1']);
  for (const t of ['switch', 'igbt', 'mosfet', 'thyristor']) assert.ok(isCommandNet([{component: c(t), port: 'g'}], names), t);
  assert.ok(isCommandNet([{component: c('pwm'), port: 'gn'}], names));
  assert.ok(isCommandNet([{component: c('label', {name: 'g1'}), port: 'p'}], names));
  assert.ok(!isCommandNet([{component: c('label', {name: 'zz'}), port: 'p'}], names));
  assert.ok(!isCommandNet([{component: c('gain'), port: 'y'}, {component: c('probe'), port: 'u'}], names));
});
