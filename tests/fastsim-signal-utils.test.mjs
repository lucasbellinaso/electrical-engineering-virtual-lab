// Signal utility blocks (docs/FAST-SIM.md section 4): selector, logic, minmax, mathfn, sigswitch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { fastsimDomain, getSpec, sigswitchLayout } from '../assets/js/editor/domains/fastsim.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fssu-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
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

test('sigswitch index: comando 0, 1, 2, 3 escolhe a entrada (base 0 e 1), faixa, broadcast e complexo', async () => {
  const ins = [K('A', 'a', '[1 2]'), K('B', 'b', '[10 20]'), K('C', 'c', '[100 200]'), K('D', 'd', 5)];
  const sw = (id, cmd, p, nets = { u1: 'a', u2: 'b', u3: 'c' }) => [K('K' + id, 'k' + id, cmd), C(id, 'sigswitch', { ...nets, ctrl: 'k' + id, y: id }, { criterion: 'index', n: Object.keys(nets).length, ...p }), probe(id)];
  const r = await run([...ins, ...sw('s0', 0, {}), ...sw('s1', 1, {}), ...sw('s2', 2, {}), ...sw('t1', 1, { base: 1 }), ...sw('t3', 3, { base: 1 }), ...sw('r', 1.4, {}), ...sw('v', '[2 0]', {})]);
  assert.deepEqual(r.signals.s0.map((c) => c[1]), [1, 2]); assert.deepEqual(r.signals.s1.map((c) => c[1]), [10, 20]); assert.deepEqual(r.signals.s2.map((c) => c[1]), [100, 200]);
  assert.deepEqual(r.signals.t1.map((c) => c[1]), [1, 2]); assert.deepEqual(r.signals.t3.map((c) => c[1]), [100, 200]);
  assert.deepEqual(r.signals.r.map((c) => c[1]), [10, 20]);   // 1.4 arredonda para 1
  assert.deepEqual(r.signals.v.map((c) => c[1]), [100, 2]);   // comando por elemento: 2 -> u3[0], 0 -> u1[1]
  // entrada escalar com broadcast; fora da faixa vale a última / a primeira entrada; 0.5 e 1.5 arredondam; base 1 limita em 1..n
  const o = await run([...ins, ...sw('hi', 7, {}, { u1: 'd', u2: 'b', u3: 'c' }), ...sw('lo', -3, {}), ...sw('b1', 0, { base: 1 }), ...sw('h2', 1.6, {}), ...sw('nn', 'nan', {})]);
  assert.deepEqual(o.signals.hi.map((c) => c[1]), [100, 200]); assert.deepEqual(o.signals.lo.map((c) => c[1]), [1, 2]);
  assert.deepEqual(o.signals.b1.map((c) => c[1]), [1, 2]); assert.deepEqual(o.signals.h2.map((c) => c[1]), [100, 200]);
  assert.deepEqual(o.signals.nn.map((c) => c[1]), [1, 2]);
  await assert.rejects(run([...ins, ...sw('bb', 0, { base: 2 })]), /base/);
  // complexo em uma entrada de dados -> saída complexa; ctrl complexo é erro
  const z = await run([K('A', 'a', 3), K('B', 'b', 4), C('Z', 'real2complex', { re: 'a', im: 'b', z: 'z' }), K('R', 'r', 9), ...sw('w', 1, {}, { u1: 'r', u2: 'z', u3: 'r' })]);
  near(z.signals['w.re'][1], 3); near(z.signals['w.im'][1], 4);
  await assert.rejects(run([...ins, C('Zc', 'real2complex', { re: 'd', im: 'd', z: 'zc' }), C('W', 'sigswitch', { u1: 'a', u2: 'b', ctrl: 'zc', y: 'y' }, { criterion: 'index' }), probe('y')]), /ctrl/);
});

test('sigswitch: pinos e desenho no editor (limiar antigo, índice, chavezinhas)', () => {
  const pins = (p) => getSpec('sigswitch').layout(p).ports.map((q) => `${q.id}@${q.offset.x},${q.offset.y}`);
  assert.deepEqual(getSpec('sigswitch').layout({}).ports.map((q) => q.id), ['u1', 'ctrl', 'u3', 'y']);   // arquivo antigo: pinos e ordem intactos
  assert.deepEqual(getSpec('sigswitch').layout({ criterion: 'index', n: 4 }).ports.map((q) => q.id), ['u1', 'u2', 'u3', 'u4', 'ctrl', 'y']);
  assert.equal(getSpec('sigswitch').layout({ criterion: 'index', n: 16 }).ports.length, 18);
  assert.deepEqual(pins({ criterion: 'index', n: 3, symbolStyle: 'blade' }), ['u1@0,20', 'u2@0,40', 'u3@0,60', 'ctrl@30,80', 'y@60,40']);
  assert.deepEqual(pins({ criterion: 'index', n: 2, symbolStyle: 'blade' }), ['u1@0,20', 'u2@0,40', 'ctrl@30,60', 'y@60,30']);
  assert.deepEqual(pins({ criterion: 'index', n: 3, symbolStyle: 'box' }), ['u1@0,20', 'u2@0,40', 'u3@0,60', 'ctrl@40,80', 'y@80,40']);   // retângulo: ctrl por baixo
  assert.deepEqual(pins({ symbolStyle: 'box' }), ['u1@0,20', 'ctrl@40,60', 'u3@0,40', 'y@80,30']);   // limiar: ctrl também por baixo, ordem dos pinos intacta
  // valores das primeiras versões (entradas em 3 lados) continuam válidos e viram a chavezinha de entradas à esquerda
  for (const old of ['blade-lb', 'blade-tlb']) {
    assert.deepEqual(pins({ criterion: 'index', n: 2, symbolStyle: old }), pins({ criterion: 'index', n: 2, symbolStyle: 'blade' }));
    assert.equal(sigswitchLayout({ criterion: 'index', n: 3, symbolStyle: old }), 'blade');
    assert.equal(sigswitchLayout({ criterion: 'index', n: 5, symbolStyle: old }), 'box');
  }
  assert.equal(sigswitchLayout({ criterion: 'index', n: 2, symbolStyle: 'qualquer' }), 'blade');
  assert.equal(sigswitchLayout({}), 'blade');   // padrão: chave desenhada
  const sch = getSpec('sigswitch').params.symbolStyle;
  assert.equal(sch.default, 'blade');
  assert.ok(['blade', 'box', 'blade-lb', 'blade-tlb'].every((o) => sch.options.includes(o)));   // arquivos antigos não quebram
  const d = fastsimDomain.types.sigswitch;   // mais de 3 entradas: só o retângulo
  assert.deepEqual(d.derive({ criterion: 'index', n: 4, symbolStyle: 'blade' }, 'n'), { set: { symbolStyle: 'box' } });
  assert.deepEqual(d.derive({ criterion: 'index', n: 4, symbolStyle: 'blade-lb' }, 'n'), { set: { symbolStyle: 'box' } });
  assert.deepEqual(d.derive({ criterion: 'index', n: 3, symbolStyle: 'blade' }, 'n'), {});
  assert.deepEqual(d.derive({ criterion: 'index', n: 2, symbolStyle: 'box' }, 'symbolStyle'), {});
  assert.equal(sigswitchLayout({ criterion: 'index', n: 4, symbolStyle: 'blade' }), 'box');
});
test('sigswitch: o desenho escreve cada entrada (0, 1, 2... ou 1..n com base 1; 1 e 0 no limiar) e a sigla ctrl; chavezinhas têm linha pontilhada do comando', async () => {
  const view = await import('../assets/js/editor/domains/fastsim-view.js');
  const fake = { createElementNS: (ns, tag) => ({ tag, attrs: {}, children: [], style: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; } }) };
  const draw = (params) => {
    const out = view.fastsimSymbolRenderer({ id: 'S', type: 'sigswitch', domainId: 'fastsim', position: { x: 0, y: 0 }, rotation: 0, mirror: false, params }, { document: fake });
    const all = []; const walk = (n) => { all.push(n); for (const c of n.children ?? []) walk(c); }; walk(out.node);
    return { texts: all.filter((n) => n.tag === 'text').map((n) => n.text), dotted: all.filter((n) => n.attrs?.['stroke-dasharray']).length };
  };
  for (const [symbolStyle, n] of [['box', 2], ['box', 16], ['blade', 2], ['blade', 3], ['blade-lb', 2], ['blade-tlb', 3]]) {
    for (const base of [0, 1]) {
      const d = draw({ criterion: 'index', n, base: String(base), symbolStyle });
      assert.deepEqual(d.texts.filter((t) => t !== 'ctrl'), Array.from({ length: n }, (_, k) => String(base + k)), `${symbolStyle} n=${n} base=${base}`);
      assert.equal(d.texts.filter((t) => t === 'ctrl').length, 1, `${symbolStyle} n=${n}: ctrl`);
      assert.equal(d.dotted, symbolStyle === 'box' || n > 3 ? 0 : 1, `${symbolStyle}: linha pontilhada`);
    }
  }
  const th = draw({ criterion: '>=', symbolStyle: 'box' });
  assert.deepEqual(th.texts.filter((t) => t !== 'ctrl ≥ 0').sort(), ['0', '1', 'ctrl'], 'limiar (retângulo): 1 = condição verdadeira (u1), 0 = falsa (u3), sem u1/u3');
  assert.deepEqual([...draw({ criterion: '>=', symbolStyle: 'blade' }).texts.filter((t) => /^[01]$|^ctrl$/.test(t))].sort(), ['0', '1', 'ctrl'], 'limiar (chavezinha)');
  assert.ok(draw({ criterion: '>=', symbolStyle: 'box' }).texts.includes('ctrl ≥ 0'), 'condição escrita com ctrl e o limiar');
  assert.ok(draw({ criterion: '>', threshold: '2.5', symbolStyle: 'box' }).texts.includes('ctrl > 2.5'));
  assert.ok(draw({ criterion: '~=0', symbolStyle: 'box' }).texts.includes('ctrl ≠ 0'));
  assert.ok(!['box', 'blade'].some((st) => draw({ criterion: '>=', symbolStyle: st }).texts.includes('≥ t')), 'sem "t" (tempo)');
  assert.ok(!draw({ criterion: '>=' }).texts.some((t) => /^u\d$/.test(t)), 'padrão: sem u1/u3 escritos');
});
