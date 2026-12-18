import test from 'node:test';
import assert from 'node:assert/strict';
import {findDefinition, scriptOrigin, viewBoxToShow, sceneBox} from '../assets/js/ui/workspace-origin.js';
import {fastSimOrigin} from '../assets/js/fastsim/signal-origin.js';
import {spiceOrigin} from '../assets/js/circuits/signal-origin.js';

const at = (text, name) => { const r = findDefinition(text, name); return r && text.slice(r.from, r.to); };

test('findDefinition: simple, indexed and multiple assignment; comments and == are not definitions', () => {
  const text = '% Vdc = 1;\nL = 1e-3;\n  Vdc = 48;\nif Vdc == 3\nend\n[a, Ts, b] = f(1);\nx(2) = 5;';
  assert.equal(findDefinition(text, 'Vdc').from, text.indexOf('  Vdc = 48') + 2);
  assert.equal(at(text, 'Vdc'), 'Vdc');
  assert.equal(at(text, 'Ts'), 'Ts');
  assert.equal(at(text, 'x'), 'x');
  assert.equal(findDefinition(text, 'ghost'), null);
  assert.equal(findDefinition('if Vdc == 3', 'Vdc'), null);
  assert.equal(findDefinition('LL = 1;', 'L'), null);
  assert.equal(findDefinition('a', 'bad name'), null);
});

test('scriptOrigin carries the role', () => {
  assert.deepEqual(scriptOrigin('post', 'y = 2;', 'y'), {kind: 'script', role: 'post', from: 0, to: 1});
  assert.equal(scriptOrigin('init', '', 'y'), null);
  assert.equal(scriptOrigin('init', undefined, 'y'), null);
});

test('viewBoxToShow keeps the zoom, centres an off-screen box and leaves a visible one alone', () => {
  const vb = {x: 0, y: 0, w: 100, h: 100};
  assert.equal(viewBoxToShow(vb, {x: 40, y: 40, w: 10, h: 10}), null);
  assert.deepEqual(viewBoxToShow(vb, {x: 300, y: 200, w: 20, h: 10}), {x: 260, y: 155, w: 100, h: 100});
  assert.deepEqual(sceneBox({components: [{id: 'a', bbox: {x: 0, y: 0, w: 10, h: 10}}, {id: 'b', bbox: {x: 20, y: 5, w: 10, h: 10}}]}, ['a', 'b']), {x: 0, y: 0, w: 30, h: 15});
  assert.equal(sceneBox({components: []}, ['a']), null);
});

const model = {
  components: [{id: 'V1', type: 'vsource', params: {}}, {id: 'VM1', type: 'voltmeter', params: {name: 'vo'}}, {id: 'AM1', type: 'ammeter', params: {}},
    {id: 'R-1', type: 'resistor', params: {measure: 'vi'}}, {id: 'PR1', type: 'probe', params: {name: 'ref'}}, {id: 'M1', type: 'motor', params: {}}],
  probes: [{net: 'R1.p', name: 'va'}, {net: 'N5', name: 'pin', vars: ['v', 'i']}],
  constants: {k: 2}, parameters: {Ts: {value: 1e-4}}, scripts: {init: 'Vdc = 48;\nk = 2;', post: 'ripple = 1;'},
};
test('fastSimOrigin: signals', () => {
  const o = (n) => fastSimOrigin(n, model, {kind: 'signal', group: 'measure'});
  assert.deepEqual(o('vo'), {kind: 'component', id: 'VM1'});
  assert.deepEqual(o('AM1'), {kind: 'component', id: 'AM1'});
  assert.deepEqual(o('ref'), {kind: 'component', id: 'PR1'});
  assert.deepEqual(o('V_R_1'), {kind: 'component', id: 'R-1'});
  assert.deepEqual(o('I_R_1'), {kind: 'component', id: 'R-1'});
  assert.equal(o('W_R_1'), null);
  assert.deepEqual(o('M1.Te'), {kind: 'component', id: 'M1'});
  assert.deepEqual(o('va'), {kind: 'wire-probe', net: 'R1.p', name: 'va'});
  assert.deepEqual(o('pin_i'), {kind: 'wire-probe', net: 'N5', name: 'pin'});
  assert.equal(o('pin'), null);
  assert.equal(o('nope'), null);
});
test('fastSimOrigin: variables', () => {
  assert.deepEqual(fastSimOrigin('Vdc', model, {kind: 'var', group: 'init'}), {kind: 'script', role: 'init', from: 0, to: 3});
  assert.deepEqual(fastSimOrigin('ripple', model, {kind: 'var', group: 'final'}), {kind: 'script', role: 'post', from: 0, to: 6});
  assert.deepEqual(fastSimOrigin('Ts', model, {kind: 'var', group: 'parameter'}), {kind: 'model', section: 'parameters', name: 'Ts'});
  assert.deepEqual(fastSimOrigin('k', model, {kind: 'var', group: 'constant'}), {kind: 'model', section: 'constants', name: 'k'});
  assert.equal(fastSimOrigin('ripple', model, {kind: 'var', group: 'init'}), null);
});
test('spiceOrigin', () => {
  const ctx = {components: [{id: 'VM1'}, {id: 'R1'}, {id: 'AM1'}], meters: [{id: 'VM1', signal: 'vout'}, {id: 'AM1'}], scripts: {init: 'R = 1k;', post: 'gain = 2;'}};
  assert.deepEqual(spiceOrigin('vout', {group: 'result'}, ctx), {kind: 'component', id: 'VM1'});
  assert.deepEqual(spiceOrigin('vout_mag', {group: 'result'}, ctx), {kind: 'component', id: 'VM1'});
  assert.deepEqual(spiceOrigin('am1', {group: 'result'}, ctx), {kind: 'component', id: 'AM1'});
  assert.deepEqual(spiceOrigin('I(r1)', {group: 'result'}, ctx), {kind: 'component', id: 'R1'});
  assert.deepEqual(spiceOrigin('R', {group: 'script'}, ctx), {kind: 'script', role: 'init', from: 0, to: 1});
  assert.deepEqual(spiceOrigin('gain', {group: 'final'}, ctx), {kind: 'script', role: 'post', from: 0, to: 4});
  assert.equal(spiceOrigin('m', {group: 'result', meas: true}, ctx), null);
  assert.equal(spiceOrigin('V(N001)', {group: 'result'}, ctx), null);
});
