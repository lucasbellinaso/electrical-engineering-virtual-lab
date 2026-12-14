import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {analyzeEquation} from '../assets/js/fastsim/equation.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fseq-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));
const C = (id, type, ports, params = {}) => ({id, type, ports, params});

function model(expr, sources, {constants = {}, init = '', functions = ''} = {}) {
  const exprs = [].concat(expr), outs = exprs.map((_, k) => (k ? `y${k + 1}` : 'y'));
  const components = sources.map((value, i) => C(`C${i + 1}`, 'constant', {y: `s${i + 1}`}, {value}));
  components.push(C('EQ1', 'expression', {...Object.fromEntries(sources.map((_, i) => [`u${i + 1}`, `s${i + 1}`])), ...Object.fromEntries(exprs.map((_, k) => [`y${k + 1}`, `o${k + 1}`]))},
    {...Object.fromEntries(exprs.map((e, k) => [k ? `expr${k + 1}` : 'expr', e])), nin: sources.length, nout: exprs.length}));
  outs.forEach((name, k) => components.push(C(`P${k + 1}`, 'probe', {u: `o${k + 1}`}, {name})));
  return {format: 'eevl-fastsim-model', version: 1, constants, scripts: {init, functions, post: ''}, netlist: {components}, simulation: {tStop: 3e-3, dt: 1e-3, decimation: 1}};
}
const run = (m) => runModel(m, {}, {loader});
const last = async (m) => { const v = (await run(m)).signals.y.at(-1); return typeof v === 'number' ? v : Array.from((await run(m)).signals.y, (column) => column.at(-1)); };

test('equation with several inputs, constants, init variables and time', async () => {
  assert.equal(await last(model('x1 + 2*x2 - x3', ['1', '2', '3'])), 2);
  assert.ok(Math.abs(await last(model('K*sqrt(x1^2 + x2^2) + b', ['3', '4'], {constants: {K: 2}, init: 'b = 1;'})) - 11) < 1e-12);
  assert.ok(Math.abs(await last(model('sin(2*pi*50*t) + x1', ['0'])) - Math.sin(2 * Math.PI * 50 * 3e-3)) < 1e-9);
});

test('works element by element on vector inputs and next to user functions', async () => {
  assert.deepEqual(await last(model('x1 .* x2 + 1', ['[1;2;3]', '2'])), [3, 5, 7]);
  const functions = 'function y = twice(u)\n  y = 2*u;\nend\n';
  assert.equal(await last(model('twice(x1) + 1', ['4'], {functions})), 9);
});

test('one line per output, sharing inputs, names and time', async () => {
  const m = model(['x1 + x2', 'K*x1*x2', 'x2 + 0*t'], ['2', '5'], {constants: {K: 3}});
  const r = await run(m);
  assert.deepEqual(['y', 'y2', 'y3'].map((n) => r.signals[n].at(-1)), [7, 30, 5]);
  await assert.rejects(run(model(['x1', ''], ['1'])), /EQ1: equação inválida \(y2\): escreva uma expressão/);
  await assert.rejects(run(model(['x1', 'y1 + 1'], ['1'])), /saída não pode usar outra saída/);
  await assert.rejects(run(model(['x1', 'x1 +'], ['1'])), /EQ1: equação inválida: y2:/);
});

test('clear errors', async () => {
  assert.throws(() => analyzeEquation('EQ1', 'x1 + x3', 2), /x3 não existe: o bloco tem 2 entrada/);
  assert.throws(() => analyzeEquation('EQ1', 'y = x1', 1), /lado direito/);
  assert.throws(() => analyzeEquation('EQ1', '  ', 1), /escreva uma expressão/);
  await assert.rejects(run(model('x1 + (', ['1'])), /EQ1: equação inválida/);
  await assert.rejects(run(model('x1 + nada', ['1'])), /nada/);
});

test('from a drawn diagram: pins follow nin / nout and the model simulates', async () => {
  const registry = createRegistry([fastsimDomain]), doc = createDocument({registry}), stack = createCommandStack(doc);
  stack.transaction('x', (t) => {
    const at = (type, x, y, params) => t.addComponent({type, position: {x, y}, rotation: 0, mirror: false, params});
    const a = at('constant', 0, 0, {value: '2'}), b = at('constant', 0, 100, {value: '5'});
    const eq = at('expression', 200, 40, {nin: 2, nout: 2, expr: 'x1 + x2', expr2: 'x1*x2'});
    const p = at('probe', 400, 0, {name: 'sum'}), q = at('probe', 400, 100, {name: 'prod'});
    for (const [from, port, to, into] of [[a, 'y', eq, 'u1'], [b, 'y', eq, 'u2'], [eq, 'y1', p, 'u'], [eq, 'y2', q, 'u']]) {
      t.addWire({from: {componentId: from, portId: port}, to: {componentId: to, portId: into}});
    }
  });
  const r = await run({format: 'eevl-fastsim-model', version: 1, diagram: doc.toJSON(), simulation: {tStop: 3e-3, dt: 1e-3, decimation: 1}});
  assert.equal(r.signals.sum.at(-1), 7);
  assert.equal(r.signals.prod.at(-1), 10);
});

test('matrices written with ; inside brackets', async () => {
  assert.deepEqual(await last(model('[1 2; 3 4]*x1', ['[1;1]'])), [3, 7]);
  assert.throws(() => analyzeEquation('EQ1', 'x1; 2', 1), /lado direito/);
});

test('vector outputs of equations that have no value at zero', async () => {
  assert.deepEqual(await last(model('sqrt(x1 - 1)', ['[5;10]'])), [2, 3]);
  assert.deepEqual(await last(model('x2(x1)', ['[2;1]', '[7;8]'])), [8, 7]);   // an index cannot be zero nor NaN
});
