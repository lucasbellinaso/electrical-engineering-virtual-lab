// Origin of a parameter value written by name (assets/js/editor/param-origin.js): names found in a field, definition in a script, text "Vdc → 48 V".
import test from 'node:test';
import assert from 'node:assert/strict';
import {referencedNames, findDefinition, describeOrigin, formatResolved} from '../assets/js/editor/param-origin.js';

test('referencedNames: names only, without numbers, engineering suffixes, function names, comments or repeats', () => {
  assert.deepEqual(referencedNames('Vdc'), ['Vdc']);
  assert.deepEqual(referencedNames('2*pi*f0*L + sin(x) + 1e3 + 10u + .5k + f0'), ['pi', 'f0', 'L', 'x']);
  assert.deepEqual(referencedNames('Rl/2 % Rl is the load'), ['Rl']);
  assert.deepEqual(referencedNames('48'), []);
  assert.deepEqual(referencedNames(''), []);
  assert.deepEqual(referencedNames(undefined), []);
});

test('findDefinition: first assignment, also in [a, b] = f() and name(2) = ..., never a comment or ==', () => {
  const s = '% Vdc = 1\nTs = 1/fsw;\nD0 = Vref/Vdc;   % Vdc here is a use\nVref = 12;\n[a, Vdc] = f(1);\nif Vdc == 3\nend\n';
  const d = findDefinition(s, 'Vdc');
  assert.equal(d.line, 5); assert.equal(s.slice(d.from, d.to), 'Vdc');
  assert.equal(s.slice(...(({from, to}) => [from, to])(findDefinition(s, 'Ts'))), 'Ts');
  assert.equal(findDefinition(s, 'Vref').line, 4);
  assert.equal(findDefinition('x(2) = 3', 'x').line, 1);
  assert.equal(findDefinition('if y == 3', 'y'), null);
  assert.equal(findDefinition('A = 1', 'AA'), null);
  assert.equal(findDefinition('xA = 1', 'A'), null, 'a longer name is not the name');
  assert.equal(findDefinition(undefined, 'A'), null);
});

test('describeOrigin: "name → value unit" for known names only, the place alone when there is no value yet', () => {
  const known = {Vdc: {value: 48, unit: 'V', source: 'parameter', go: () => 'p'}, k: {source: 'script'}};
  const items = describeOrigin('Vdc*k + w', (n) => known[n] ?? null);
  assert.deepEqual(items.map((i) => [i.name, i.text, i.source]), [['Vdc', 'Vdc → 48 V', 'parameter'], ['k', 'k', 'script']]);
  assert.equal(items[0].go(), 'p'); assert.equal('go' in items[1], false);
  assert.deepEqual(describeOrigin('12', () => ({value: 1, source: 's'})), []);
});

test('formatResolved: unit only follows a number; text and empty values are kept or dropped', () => {
  assert.equal(formatResolved(1.5, 'A'), '1.5 A');
  assert.equal(formatResolved(2), '2');
  assert.equal(formatResolved('matrix 2×2', 'V'), 'matrix 2×2');
  assert.equal(formatResolved(undefined, 'V'), '');
  assert.equal(formatResolved(0, 'V', (v) => `<${v}>`), '<0> V');
});
