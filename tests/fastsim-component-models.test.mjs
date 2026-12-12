import test from 'node:test';
import assert from 'node:assert/strict';
import {parseComponentModel, componentModelCatalog, looksLikeComponentModel} from '../assets/js/fastsim/component-models.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';

const allowedOf = (kind) => Object.keys(getSpec(kind).params);
const file = (o) => JSON.stringify({format: 'eevl-fastsim-component', version: 1, ...o});

test('a valid IGBT model: values become the strings of the block parameters; level and thermal are never set by a file', () => {
  const r = parseComponentModel(file({kind: 'igbt', name: 'FF300R12', params: {Vce0: 0.9, rce: '4e-3', Eon: 3.5e-3, T2: 125, Vce0_2: 1, level: 'ideal', thermal: 'none', nope: 1}}), allowedOf);
  assert.equal(r.ok, true);
  assert.deepEqual(r.model.params, {Vce0: '0.9', rce: '4e-3', Eon: '0.0035', T2: '125', Vce0_2: '1'});
  assert.deepEqual(r.ignored.sort(), ['level', 'nope', 'thermal']);
});
test('diode and mosfet kinds are accepted; others and bad shapes are refused with a reason', () => {
  assert.equal(parseComponentModel(file({kind: 'diode', name: 'D1', params: {Vf: 0.7, Ron: 0.01}}), allowedOf).ok, true);
  assert.equal(parseComponentModel(file({kind: 'mosfet', name: 'M1', params: {Ron: 0.02}}), allowedOf).ok, true);
  for (const bad of [{kind: 'thyristor', name: 'T', params: {Vf: 1}}, {kind: 'igbt', name: '', params: {Vf: 1}}, {kind: 'igbt', name: 'X', params: {}}, {kind: 'igbt', name: 'X', params: {Vf: NaN}}, {kind: 'igbt', name: 'X', params: {Vf: {}}}, {kind: 'igbt', name: 'X', params: {nope: 1}}])
    assert.equal(parseComponentModel(file(bad), allowedOf).ok, false, JSON.stringify(bad));
  assert.equal(parseComponentModel('{', allowedOf).ok, false);
  assert.equal(parseComponentModel(JSON.stringify({format: 'other', version: 1}), allowedOf).ok, false);
  assert.equal(parseComponentModel(JSON.stringify({format: 'eevl-fastsim-component', version: 2, kind: 'igbt', name: 'X', params: {Vf: 1}}), allowedOf).ok, false);
});
test('catalog: only files of the format; invalid ones are reported; same name twice is flagged', () => {
  const {items, problems} = componentModelCatalog([
    {path: 'm/a.json', text: file({kind: 'igbt', name: 'A', description: 'd', params: {Vce0: 1}})},
    {path: 'm/b.json', text: file({kind: 'igbt', name: 'A', params: {Vce0: 2}})},
    {path: 'm/bad.json', text: file({kind: 'igbt', name: 'Z', params: {}})},
    {path: 'model.json', text: '{"blocks": []}'},
  ], allowedOf);
  assert.equal(items.length, 2); assert.ok(items.every((i) => i.ambiguous));
  assert.deepEqual(problems.map((p) => p.path), ['m/bad.json']);
  assert.equal(looksLikeComponentModel('{"blocks":[]}'), false);
});
