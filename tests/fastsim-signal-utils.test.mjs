// Signal utility blocks (docs/FAST-SIM.md section 4): selector, logic, minmax, mathfn, sigswitch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { fastsimDomain, getSpec } from '../assets/js/editor/domains/fastsim.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssu-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1 } });
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, logs) => runModel(model(comps), {}, { loader, onLog: logs ? (s) => logs.push(s) : undefined });
const K = (id, net, value) => C(id, 'constant', { y: net }, { value });
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol || (Number.isNaN(a) && Number.isNaN(b)), `${a} vs ${b}`);

test('selector fixed: [1 3], 2:4 (expressão), repetição, complexo, erros de índice', async () => {
  const v = [K('V', 'v', '[10 20 30 40]'), K('Z', 'zi', '[1 2 3 4]')];
  const r = await run([...v, C('S1', 'selector', { u: 'v', y: 'a' }, { indices: '[1 3]' }), C('S2', 'selector', { u: 'v', y: 'b' }, { indices: '2:4' }),
    C('S3', 'selector', { u: 'v', y: 'c' }, { indices: '[4 4 1]' }), C('Rz', 'real2complex', { re: 'v', im: 'zi', z: 'z' }), C('S4', 'selector', { u: 'z', y: 'd' }, { indices: '[2 4]' }),
    probe('a'), probe('b'), probe('c'), probe('d')]);
  assert.deepEqual(r.signals.a.map((c) => c[2]), [10, 30]);
  assert.deepEqual(r.signals.b.map((c) => c[2]), [20, 30, 40]);
  assert.deepEqual(r.signals.c.map((c) => c[2]), [40, 40, 10]);
  assert.deepEqual(r.signals['d.re'].map((c) => c[2]), [20, 40]); assert.deepEqual(r.signals['d.im'].map((c) => c[2]), [2, 4]);
  for (const bad of ['[5]', '[0]', '[1.5]']) await assert.rejects(run([...v, C('S', 'selector', { u: 'v', y: 'a' }, { indices: bad }), probe('a')]), /índice/);
});

test('selector port: índices em tempo de execução, clamp com um único aviso, portas dinâmicas', async () => {
  assert.deepEqual(portSpecs('selector', { mode: 'port' }).map((p) => p.id), ['u', 'idx', 'y']);
  assert.deepEqual(portSpecs('selector', { mode: 'fixed' }).map((p) => p.id), ['u', 'y']);
  assert.deepEqual(fastsimDomain.types.selector.ports({ mode: 'port' }).map((p) => p.id), ['u', 'idx', 'y']);
  const logs = [];
  const r = await run([K('V', 'v', '[10 20 30]'), K('I', 'i', '[3 1 9]'), C('S', 'selector', { u: 'v', idx: 'i', y: 'y' }, { mode: 'port' }), probe('y')], logs);
  assert.deepEqual(r.signals.y.map((c) => c[4]), [30, 10, 30]);
  assert.equal(logs.filter((l) => /selector/.test(l)).length, 1);
});

test('logic: and/or/xor/nand/nor com n variável e broadcast; dtype bool', async () => {
  const ops = ['and', 'or', 'xor', 'nand', 'nor'], comps = [K('A', 'a', '[1 1 0 0]'), K('B', 'b', '[1 0 1 0]'), K('E', 'e', 1), K('Zr', 'zr', 0)];
  for (const op of ops) comps.push(C('L_' + op, 'logic', { u1: 'a', u2: 'b', y: op }, { op }), probe(op));
  comps.push(C('L3', 'logic', { u1: 'a', u2: 'b', u3: 'e', y: 'x3' }, { n: 3, op: 'xor' }), probe('x3'));   // paridade de 3 entradas
  comps.push(C('L1', 'logic', { u1: 'a', y: 'one' }, { n: 1, op: 'and' }), probe('one'), C('Bc', 'logic', { u1: 'a', u2: 'zr', y: 'bc' }, { op: 'or' }), probe('bc'));
  const r = await run(comps), at = (n) => r.signals[n].map((c) => c[1]);
  assert.deepEqual(at('and'), [1, 0, 0, 0]); assert.deepEqual(at('or'), [1, 1, 1, 0]); assert.deepEqual(at('xor'), [0, 1, 1, 0]);
  assert.deepEqual(at('nand'), [0, 1, 1, 1]); assert.deepEqual(at('nor'), [0, 0, 0, 1]);
  assert.deepEqual(at('x3'), [1, 0, 0, 1]); assert.deepEqual(at('one'), [1, 1, 0, 0]); assert.deepEqual(at('bc'), [1, 1, 0, 0]);
  await assert.rejects(run([K('A', 'a', 1), C('L', 'logic', { u1: 'a', u2: 'a', y: 'y' }, { op: 'foo' }), probe('y')]), /op inválido/);
  await assert.rejects(run([K('A', 'a', 1), C('Z', 'real2complex', { re: 'a', im: 'a', z: 'z' }), C('L', 'logic', { u1: 'z', u2: 'a', y: 'y' }), probe('y')]), /complexa/);
});

test('minmax: n=2 elemento a elemento, n=3, n=1 reduz o vetor, complexo é erro', async () => {
  const r = await run([K('A', 'a', '[1 5 3]'), K('B', 'b', 2), K('C3', 'c', '[9 0 4]'),
    C('Mn', 'minmax', { u1: 'a', u2: 'b', y: 'mn' }, { op: 'min' }), C('Mx', 'minmax', { u1: 'a', u2: 'b', u3: 'c', y: 'mx' }, { n: 3, op: 'max' }),
    C('R1', 'minmax', { u1: 'a', y: 'r1' }, { n: 1, op: 'max' }), C('R2', 'minmax', { u1: 'a', y: 'r2' }, { n: 1, op: 'min' }), probe('mn'), probe('mx'), probe('r1'), probe('r2')]);
  assert.deepEqual(r.signals.mn.map((c) => c[1]), [1, 2, 2]); assert.deepEqual(r.signals.mx.map((c) => c[1]), [9, 5, 4]);
  assert.equal(r.signals.r1[1], 5); assert.equal(r.signals.r2[1], 1);
  await assert.rejects(run([K('A', 'a', 1), C('Z', 'real2complex', { re: 'a', im: 'a', z: 'z' }), C('M', 'minmax', { u1: 'z', u2: 'a', y: 'y' }), probe('y')]), /complexa/);
});

test('mathfn: funções reais, atan2/mod com portas dinâmicas, complexas e erros', async () => {
  const fns = { abs: -2.5, sqrt: 4, exp: 1, log: Math.E, sin: 1, cos: 1, tan: 1, atan: 1, sign: -3, floor: -1.5, ceil: -1.5, round: -2.5, square: -3, reciprocal: 4, conj: 7 };
  const ref = { abs: 2.5, sqrt: 2, exp: Math.E, log: 1, sin: Math.sin(1), cos: Math.cos(1), tan: Math.tan(1), atan: Math.PI / 4, sign: -1, floor: -2, ceil: -1, round: -3, square: 9, reciprocal: 0.25, conj: 7 };
  const comps = [];
  for (const [fn, x] of Object.entries(fns)) comps.push(K('K_' + fn, 'x_' + fn, x), C('F_' + fn, 'mathfn', { u: 'x_' + fn, y: fn }, { fn }), probe(fn));
  comps.push(K('Ya', 'ya', -1), K('Xa', 'xa', -1), C('At', 'mathfn', { u: 'ya', v: 'xa', y: 'at' }, { fn: 'atan2' }), probe('at'));
  comps.push(K('Ma', 'ma', '[5 -5 5 -5]'), K('Mb', 'mb', '[3 3 -3 -3]'), C('Md', 'mathfn', { u: 'ma', v: 'mb', y: 'md' }, { fn: 'mod' }), probe('md'));
  const r = await run(comps);
  for (const fn of Object.keys(fns)) near(r.signals[fn][1], ref[fn], 1e-12);
  near(r.signals.at[1], -3 * Math.PI / 4); assert.deepEqual(r.signals.md.map((c) => c[1]), [2, 1, -1, -2]);
  assert.deepEqual(portSpecs('mathfn', { fn: 'mod' }).map((p) => p.id), ['u', 'v', 'y']); assert.deepEqual(portSpecs('mathfn', { fn: 'sin' }).map((p) => p.id), ['u', 'y']);
  assert.equal(getSpec('mathfn', { fn: 'atan2' }).ports.filter((p) => p.kind === 'signal-in').length, 2);
  // complexo z = 3 + 4j
  const cz = [K('A', 'a', 3), K('B', 'b', 4), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' })];
  const mk = (fn) => [...cz, C('F', 'mathfn', { u: 'z', y: 'y' }, { fn }), probe('y')];
  near((await run(mk('abs'))).signals.y[1], 5);
  let o = await run(mk('conj')); near(o.signals['y.re'][1], 3); near(o.signals['y.im'][1], -4);
  o = await run(mk('square')); near(o.signals['y.re'][1], -7); near(o.signals['y.im'][1], 24);
  o = await run(mk('reciprocal')); near(o.signals['y.re'][1], 3 / 25); near(o.signals['y.im'][1], -4 / 25);
  o = await run(mk('sqrt')); near(o.signals['y.re'][1], 2); near(o.signals['y.im'][1], 1);
  o = await run(mk('exp')); near(o.signals['y.re'][1], Math.exp(3) * Math.cos(4)); near(o.signals['y.im'][1], Math.exp(3) * Math.sin(4));
  o = await run(mk('log')); near(o.signals['y.re'][1], Math.log(5)); near(o.signals['y.im'][1], Math.atan2(4, 3));
  await assert.rejects(run(mk('sin')), /complexa/); await assert.rejects(run(mk('floor')), /complexa/);
  await assert.rejects(run([K('A', 'a', 1), C('F', 'mathfn', { u: 'a', y: 'y' }, { fn: 'foo' }), probe('y')]), /fn inválido/);
});

test('sigswitch: critérios, broadcast, complexo e tipo comum', async () => {
  const base = [K('A', 'a', '[1 2]'), K('B', 'b', '[-1 -2]'), K('C0', 'c0', 0), K('C1', 'c1', 0.5)];
  const sw = (id, ctrl, p) => [C(id, 'sigswitch', { u1: 'a', ctrl, u3: 'b', y: id }, p), probe(id)];
  const r = await run([...base, ...sw('ge', 'c0', { criterion: '>=', threshold: 0 }), ...sw('gt', 'c0', { criterion: '>', threshold: 0 }), ...sw('nz', 'c1', { criterion: '~=0', threshold: 99 }), ...sw('th', 'c1', { criterion: '>', threshold: 0.7 })]);
  assert.deepEqual(r.signals.ge.map((c) => c[1]), [1, 2]); assert.deepEqual(r.signals.gt.map((c) => c[1]), [-1, -2]);
  assert.deepEqual(r.signals.nz.map((c) => c[1]), [1, 2]); assert.deepEqual(r.signals.th.map((c) => c[1]), [-1, -2]);
  // vetor de controle por elemento
  const e = await run([...base, K('Cv', 'cv', '[1 -1]'), ...sw('ev', 'cv', { criterion: '>=', threshold: 0 })]); assert.deepEqual(e.signals.ev.map((c) => c[1]), [1, -2]);
  // complexo em u1, real em u3 -> complexo
  const z = await run([K('A', 'a', 3), K('B', 'b', 4), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }), K('R', 'r', 9), K('S', 'c', 1),
    C('W', 'sigswitch', { u1: 'r', ctrl: 'c', u3: 'z', y: 'y' }, { criterion: '>=', threshold: 2 }), probe('y')]);
  near(z.signals['y.re'][1], 3); near(z.signals['y.im'][1], 4);
  await assert.rejects(run([...base, C('Zc', 'real2complex', { re: 'c0', im: 'c0', z: 'zc' }), C('W', 'sigswitch', { u1: 'a', ctrl: 'zc', u3: 'b', y: 'y' }), probe('y')]), /ctrl/);
  await assert.rejects(run([...base, C('K3', 'constant', { y: 'k3' }, { value: '[1 2 3]' }), C('W', 'sigswitch', { u1: 'a', ctrl: 'c0', u3: 'k3', y: 'y' }), probe('y')]), /incompat/);
});

test('texto: os blocos novos fazem ida e volta (print -> parse) com portas dinâmicas', () => {
  const m = model([K('V', 'v', '[10 20 30]'), K('I', 'i', '[3 1 2]'),
    C('S', 'selector', { u: 'v', idx: 'i', y: 'a' }, { mode: 'port' }), C('L', 'logic', { u1: 'a', u2: 'i', u3: 'v', y: 'l' }, { n: 3, op: 'nor' }),
    C('M', 'minmax', { u1: 'a', u2: 'i', y: 'm' }, { op: 'max' }), C('F', 'mathfn', { u: 'a', v: 'i', y: 'f' }, { fn: 'atan2' }),
    C('W', 'sigswitch', { u1: 'a', ctrl: 'l', u3: 'm', y: 'w' }, { criterion: '~=0', threshold: 2 }), probe('w')]);
  const text = printModelText(m), back = parseModelText(text);
  assert.ok(back.ok, JSON.stringify(back.errors));
  const comp = (mm, id) => mm.netlist.components.find((c) => c.id === id);
  for (const id of ['S', 'L', 'M', 'F', 'W']) {
    assert.equal(comp(back.model, id).type, comp(m, id).type);
    assert.deepEqual(comp(back.model, id).ports, comp(m, id).ports, id);
    for (const [k, v] of Object.entries(comp(m, id).params)) assert.equal(String(comp(back.model, id).params[k]), String(v), `${id}.${k}`);
  }
});
