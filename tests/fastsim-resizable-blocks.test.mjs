// Item 5: the boxes of TF / SS (one block each, continuous or discrete) can be enlarged with `cols` x `rows` cells of 20 px; the default stays 80 x 40.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fastsimDomain, boxSize, getSpec} from '../assets/js/editor/domains/fastsim.js';

const T = fastsimDomain.types;
const RESIZABLE = ['tf', 'ss', 'expression', 'script', 'simple_c', 'gain'];   // dtf / dss are engine-only now (tf / ss with domain=discrete)

test('default sizes give state-space equations room while keeping pins on the grid', () => {
  for (const [id, w, h, cols, rows] of [['tf', 80, 40, 4, 2], ['ss', 160, 60, 8, 3]]) {
    const lay = getSpec(id, {});
    assert.deepEqual([lay.W, lay.H], [w, h], id);
    assert.deepEqual(lay.ports.map((p) => [p.id, p.offset.x, p.offset.y]), [['u', 0, h / 2], ['y', w, h / 2]], id);
    assert.equal(T[id].params.cols.default, cols); assert.equal(T[id].params.rows.default, rows);
  }
});

test('cols x rows resize the box; the pins stay in the middle of their sides, on the 10 px grid', () => {
  const lay = getSpec('tf', {cols: 6, rows: 3});
  assert.deepEqual([lay.W, lay.H], [120, 60]);
  assert.deepEqual(lay.ports.map((p) => [p.offset.x, p.offset.y]), [[0, 30], [120, 30]]);
  for (let rows = 2; rows <= 12; rows++) assert.equal((boxSize({rows}).H / 2) % 10, 0, `rows ${rows}`);
});

test('text from a netlist (strings) works and anything out of range falls back to the default', () => {
  assert.deepEqual(boxSize({cols: '8', rows: '4'}), {W: 160, H: 80});
  assert.deepEqual(boxSize({cols: 2, rows: 1}), {W: 80, H: 40});
  assert.deepEqual(boxSize({cols: 'abc', rows: 99}), {W: 80, H: 40});
  assert.deepEqual(boxSize({cols: 4.5}), {W: 80, H: 40});
});

test('only resizable blocks got the size parameters', () => {
  for (const [id, d] of Object.entries(T)) assert.equal('cols' in (d.params ?? {}), RESIZABLE.includes(id), id);
});
