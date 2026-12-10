// Transição suave das portas lógicas e do Comparator do EEVL Spice (parâmetro vs; block-expressions.js, analog-blocks.js):
// vs = 0 mantém o texto antigo byte a byte; vs > 0 troca o degrau por tanh((v − limiar)/vs) e combina as entradas por álgebra
// contínua. Verificação: fórmula fechada (Math.tanh) contra o avaliador, tabela-verdade contra a lógica dura com vs = 1e-3·Δ,
// derivada no limiar contra ±Δ/(2·vs) e contra diferença finita, AC (nonlinear-ac.js) no limiar, domínio numérico, Newton em
// laços regenerativos (com e sem .nodeset), editor (`* @block`, Inspector, locales), exportação para os quatro dialetos e,
// opcionalmente (NGSPICE=/caminho/ngspice), ponto de operação e AC contra o ngspice.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileBlock, VS_MIN, VS_MAX} from '../assets/js/circuits/block-expressions.js';
import {parseBehavioralExpression} from '../assets/js/circuits/behavioral-expression.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {translateNetlist, translateCard} from '../assets/js/circuits/netlist-dialect.js';
import {createRegistry, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist, getDescriptor, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {blockCard, checkBlockParams, blockValueText} from '../assets/js/editor/domains/analog-blocks.js';

const GATES = ['and', 'nand', 'or', 'nor', 'xor', 'xnor'];
const ev = (expr, v) => parseBehavioralExpression(expr).evaluate((n) => v[n]);
const run = (kind, netlist) => runCircuitAnalysis({kind, netlist}).result;
const names = (n) => ['a', 'b', 'c', 'd'].slice(0, n);

/** Closed-form reference of a smooth gate (independent of the compiled text): g from the continuous booleans x_i. */
function reference(kind, vals, {high = 1, low = 0, threshold = (high + low) / 2, vs}) {
  const x = vals.map((v) => 0.5 * (1 + Math.tanh((v - threshold) / vs)));
  const prod = (f) => x.reduce((p, xi) => p * f(xi), 1);
  const base = {and: 'and', nand: 'and', or: 'or', nor: 'or', xor: 'xor', xnor: 'xor', not: 'not'}[kind];
  const g = base === 'and' ? prod((xi) => xi) : base === 'or' ? 1 - prod((xi) => 1 - xi) : base === 'xor' ? 0.5 * (1 - prod((xi) => 1 - 2 * xi)) : 1 - x[0];
  const inv = kind === 'nand' || kind === 'nor' || kind === 'xnor';
  return low + (high - low) * (inv ? 1 - g : g);
}
const hardBool = (kind, b) => ({and: b.every(Boolean), nand: !b.every(Boolean), or: b.some(Boolean), nor: !b.some(Boolean),
  xor: b.filter(Boolean).length % 2 === 1, xnor: b.filter(Boolean).length % 2 === 0, not: !b[0]})[kind];

test('vs = 0 (and absent) compiles exactly the old step text; vs > 0 the documented tanh forms', () => {
  const old = {and: 'if((v(a)>0.5)&(v(b)>0.5),1,0)', nand: 'if((v(a)>0.5)&(v(b)>0.5),0,1)', or: 'if((v(a)>0.5)|(v(b)>0.5),1,0)',
    nor: 'if((v(a)>0.5)|(v(b)>0.5),0,1)', xor: 'if((((v(a)>0.5))!=(v(b)>0.5)),1,0)', xnor: 'if((((v(a)>0.5))!=(v(b)>0.5)),0,1)'};
  for (const k of GATES) {
    assert.equal(compileBlock(k, {inputs: ['a', 'b']}), old[k]);
    assert.equal(compileBlock(k, {inputs: ['a', 'b'], params: {vs: 0}}), old[k]);
  }
  assert.equal(compileBlock('not', {inputs: ['a'], params: {vs: 0}}), 'if(v(a)>0.5,0,1)');
  assert.equal(compileBlock('comparator', {inputs: ['p', 'n'], params: {vs: 0}}), 'if(v(p,n)>0,1,0)');
  // convex combination high·w + low·(1 − w); a level 0 drops its term and a level 1 its factor
  assert.equal(compileBlock('and', {inputs: ['a', 'b'], params: {vs: 0.1}}), '(0.5+0.5*tanh((v(a)-0.5)/0.1))*(0.5+0.5*tanh((v(b)-0.5)/0.1))');
  assert.equal(compileBlock('nor', {inputs: ['a', 'b'], params: {vs: 0.1}}), '(0.5-0.5*tanh((v(a)-0.5)/0.1))*(0.5-0.5*tanh((v(b)-0.5)/0.1))');
  assert.equal(compileBlock('nand', {inputs: ['a', 'b'], params: {vs: 0.1, high: 5, low: -1, threshold: 2}}),
    '5*(1-(0.5+0.5*tanh((v(a)-2)/0.1))*(0.5+0.5*tanh((v(b)-2)/0.1)))+(-1)*(0.5+0.5*tanh((v(a)-2)/0.1))*(0.5+0.5*tanh((v(b)-2)/0.1))');
  assert.equal(compileBlock('xor', {inputs: ['a', 'b'], params: {vs: 0.1}}), '(0.5+(-0.5)*tanh((v(a)-0.5)/0.1)*tanh((v(b)-0.5)/0.1))');
  assert.equal(compileBlock('not', {inputs: ['a'], params: {vs: 0.1, high: 5}}), '5*(0.5-0.5*tanh((v(a)-2.5)/0.1))');
  assert.equal(compileBlock('comparator', {inputs: ['p', 'n'], params: {vs: 0.1}}), '(0.5+0.5*tanh(v(p,n)/0.1))');
  assert.equal(compileBlock('comparator', {inputs: ['p', 'n'], params: {vs: 0.1, threshold: -0.2, high: 0, low: 0}}), '0');
  // 16 inputs stay far below the 4096-character limit of the parser
  const sixteen = Array.from({length: 16}, (_, i) => 'node_' + i);
  for (const k of GATES) assert.ok(compileBlock(k, {inputs: sixteen, params: {vs: 1e-3}}).length < 1200);
});

test('smooth gates equal the closed form (x_i = (1 + tanh)/2; AND Π, OR 1 − Π(1 − x), XOR parity, inversions) at random points', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const levels of [{high: 1, low: 0}, {high: 5, low: 0, threshold: 1.4}, {high: 3.3, low: -1.2}, {high: -1, low: 1}]) {
    for (const vs of [1e-3, 0.05, 0.4]) {
      for (const k of [...GATES, 'not']) for (const n of k === 'not' ? [1] : [2, 3, 4]) {
        const ins = names(n), expr = compileBlock(k, {inputs: ins, params: {...levels, vs}});
        const th = levels.threshold ?? (levels.high + levels.low) / 2;
        for (let s = 0; s < 20; s++) {
          const vals = ins.map(() => th + (rnd() - 0.5) * 8 * vs);
          const got = ev(expr, Object.fromEntries(ins.map((x, i) => [x, vals[i]]))).value;
          const want = reference(k, vals, {...levels, threshold: th, vs});
          // rounding of (v − threshold)/vs and of the products: 1e-11·max(1, |Δ|)
          assert.ok(Math.abs(got - want) <= 1e-11 * Math.max(1, Math.abs(levels.high - levels.low)), `${k}/${n} vs=${vs}: ${got} != ${want}`);
        }
      }
    }
  }
  const cmp = compileBlock('comparator', {inputs: ['p', 'n'], params: {high: 2, low: -2, threshold: 0.3, vs: 0.1}});
  for (const d of [-1, 0, 0.25, 0.3, 0.35, 1]) assert.ok(Math.abs(ev(cmp, {p: d + 1, n: 1}).value - 2 * Math.tanh((d - 0.3) / 0.1)) < 1e-14);
  // the transition band is the only difference to the hard gate: at 20·vs of the threshold tanh is ±1 in double precision
  assert.equal(Math.tanh(19.1), 1); assert.ok(Math.tanh(18) < 1);
});

test('truth tables: vs = 1e-3·(high − low) reproduces the hard logic exactly at the levels and within 1e-12·Δ at ±0.4·Δ of the threshold', () => {
  for (const {high, low} of [{high: 1, low: 0}, {high: 5, low: 0}, {high: 3.3, low: -1.2}]) {
    const d = high - low, th = (high + low) / 2, vs = 1e-3 * d;
    for (const k of [...GATES, 'not']) for (const n of k === 'not' ? [1] : [2, 3, 4]) {
      const ins = names(n), smooth = compileBlock(k, {inputs: ins, params: {high, low, vs}}), hard = compileBlock(k, {inputs: ins, params: {high, low}});
      for (let m = 0; m < 1 << n; m++) {
        const bits = ins.map((_, i) => (m >> i) & 1);
        const want = hardBool(k, bits.map(Boolean)) ? high : low;
        const at = Object.fromEntries(ins.map((x, i) => [x, bits[i] ? high : low]));
        assert.equal(ev(smooth, at).value, ev(hard, at).value, `${k}/${n} ${bits}`);
        // the SPICE number reader of the parser reads 3.3 as 3.3000000000000003 (both gates share it): 1e-15·Δ against the JS literal
        assert.ok(Math.abs(ev(smooth, at).value - want) <= 1e-15 * d);
        // noise margin: inputs at 0.1·Δ inside the levels (|v − th| = 0.4·Δ = 400·vs): tanh = ±1 in double precision
        const margin = Object.fromEntries(ins.map((x, i) => [x, bits[i] ? high - 0.1 * d : low + 0.1 * d]));
        assert.ok(Math.abs(ev(smooth, margin).value - want) <= 1e-12 * d);
      }
    }
  }
});

test('transition band: middle value and slope ±Δ/(2·vs) at the threshold (analytic derivative and central finite difference)', () => {
  const fd = (expr, at, node, h) => (ev(expr, {...at, [node]: at[node] + h}).value - ev(expr, {...at, [node]: at[node] - h}).value) / (2 * h);
  // the other inputs sit at the levels, at least 20·vs from the threshold (saturated exactly), so the expected slope is exact
  for (const {high, low, vs} of [{high: 1, low: 0, vs: 0.02}, {high: 5, low: 0, vs: 0.1}, {high: 3.3, low: -1.2, vs: 1e-3}]) {
    const d = high - low, m = (high + low) / 2, th = m, h = 1e-4 * vs;
    const cases = [
      ['not', ['a'], {a: th}, 'a', -1], ['and', ['a', 'b'], {a: th, b: high}, 'a', 1], ['nand', ['a', 'b'], {a: th, b: high}, 'a', -1],
      ['or', ['a', 'b'], {a: th, b: low}, 'a', 1], ['nor', ['a', 'b'], {a: th, b: low}, 'a', -1],
      ['xor', ['a', 'b'], {a: th, b: low}, 'a', 1], ['xor', ['a', 'b'], {a: th, b: high}, 'a', -1], ['xnor', ['a', 'b', 'c'], {a: th, b: high, c: low}, 'a', 1],
    ];
    for (const [k, ins, at, node, sign] of cases) {
      const expr = compileBlock(k, {inputs: ins, params: {high, low, vs}}), r = ev(expr, at);
      assert.ok(Math.abs(r.value - m) <= 1e-12 * Math.abs(d), `${k} value ${r.value}`);
      const want = sign * d / (2 * vs);
      assert.ok(Math.abs(r.derivatives.get(node) - want) <= 1e-12 * Math.abs(want), `${k} slope ${r.derivatives.get(node)} != ${want}`);
      assert.ok(Math.abs(fd(expr, at, node, h) - want) <= 1e-6 * Math.abs(want), `${k} finite difference`);
    }
    const cmp = compileBlock('comparator', {inputs: ['p', 'n'], params: {high, low, threshold: 0, vs}}), r = ev(cmp, {p: 1, n: 1});
    assert.ok(Math.abs(r.value - m) < 1e-12 * d);
    assert.ok(Math.abs(r.derivatives.get('p') - d / (2 * vs)) < 1e-12 * d / vs && Math.abs(r.derivatives.get('n') + d / (2 * vs)) < 1e-12 * d / vs);
  }
  // masked input: AND with the other input low has zero slope at the threshold of the first (as the hard gate)
  const and = compileBlock('and', {inputs: ['a', 'b'], params: {vs: 0.02}});
  assert.equal(ev(and, {a: 0.5, b: 0}).derivatives.get('a'), 0);
  // 10 % - 90 % of one input's transition spans 2·atanh(0.8)·vs ≈ 2.197·vs
  const not = compileBlock('not', {inputs: ['a'], params: {vs: 0.05}});
  const at = (y) => 0.5 + 0.05 * Math.atanh(1 - 2 * y);   // input at which NOT = y
  assert.ok(Math.abs(ev(not, {a: at(0.9)}).value - 0.9) < 1e-12 && Math.abs(ev(not, {a: at(0.1)}).value - 0.1) < 1e-12);
  assert.ok(Math.abs((at(0.1) - at(0.9)) - 2 * Math.atanh(0.8) * 0.05) < 1e-15);
});

test('numerical domain: huge inputs and the smallest vs give finite values equal to the hard gate; vs outside its range is refused', () => {
  for (const k of [...GATES, 'not']) {
    const ins = k === 'not' ? ['a'] : ['a', 'b'];
    const expr = compileBlock(k, {inputs: ins, params: {vs: VS_MIN}}), hard = compileBlock(k, {inputs: ins});
    for (const v of [-1e9, -1e6, 1e6, 1e9]) for (const w of [-1e9, 0, 1e9]) {
      const at = {a: v, b: w}, r = ev(expr, at);
      assert.ok(Number.isFinite(r.value) && [...r.derivatives.values()].every(Number.isFinite));
      assert.equal(r.value, ev(hard, at).value);
    }
  }
  assert.ok(Number.isFinite(ev(compileBlock('not', {inputs: ['a'], params: {vs: VS_MAX}}), {a: 1e9}).value));
  for (const vs of [-1e-3, VS_MIN / 2, VS_MAX * 2, NaN, Infinity]) {
    assert.throws(() => compileBlock('and', {inputs: ['a', 'b'], params: {vs}}), (e) => e instanceof RangeError || e instanceof TypeError, String(vs));
  }
  assert.throws(() => compileBlock('comparator', {inputs: ['p', 'n'], params: {vs: -1}}), RangeError);
  assert.throws(() => compileBlock('and', {inputs: ['a', 'b'], params: {vs: '0.1'}}), TypeError);
});

/* ---------------- circuit level: AC, Newton ---------------- */
const acAt = (block, params, ins, dc) => {
  const sources = ins.map((n, i) => `V${i} ${n} 0 DC ${dc[i]}${i === 0 ? ' AC 1' : ''}`);
  const text = ['ac', ...sources, blockCard(block, 'E1', ['o', ...ins], params), 'R1 o 0 1k', '.ac lin 1 1k 1k', '.end', ''].join('\n');
  return run('ac', text);
};
const opAt = (block, params, ins, dc) => run('op', ['op', ...ins.map((n, i) => `V${i} ${n} 0 DC ${dc[i]}`), blockCard(block, 'E1', ['o', ...ins], params), 'R1 o 0 1k', '.end', ''].join('\n')).nodeVoltages.o;

test('AC at the threshold: refused for vs = 0, equal to ±Δ/(2·vs) for vs > 0 and to the finite difference of two operating points', () => {
  const cases = [
    ['logic_not', {high: 1, low: 0}, ['a'], [0.5], -1], ['logic_nand', {inputs: 2, high: 1, low: 0}, ['a', 'b'], [0.5, 1], -1],
    ['logic_xor', {inputs: 2, high: 5, low: 0}, ['a', 'b'], [2.5, 0], 1], ['logic_comparator', {high: 1, low: -1, threshold: 0.2}, ['p', 'n'], [0.7, 0.5], 1],
  ];
  for (const [block, params, ins, dc, sign] of cases) {
    assert.throws(() => acAt(block, {...params, vs: 0}, ins, dc), (e) => e.code === 'AC_BEHAVIORAL_NONDIFFERENTIABLE', block);
    for (const vs of [0.01, 0.02]) {   // levels ≥ 20·vs from the threshold: the other inputs are exactly saturated
      const d = params.high - params.low, want = sign * d / (2 * vs), r = acAt(block, {...params, vs}, ins, dc);
      assert.ok(Math.abs(r.phasors.o.re[0] - want) <= 1e-9 * Math.abs(want) && Math.abs(r.phasors.o.im[0]) <= 1e-12, `${block} vs=${vs}: ${r.phasors.o.re[0]} != ${want}`);
      const h = 1e-5 * vs, up = [...dc], dn = [...dc]; up[0] += h; dn[0] -= h;
      const fd = (opAt(block, {...params, vs}, ins, up) - opAt(block, {...params, vs}, ins, dn)) / (2 * h);
      assert.ok(Math.abs(fd - r.phasors.o.re[0]) <= 1e-5 * Math.abs(want), `${block} finite difference ${fd}`);
    }
  }
});

const SR = (vs, extra = []) => ['sr', 'VS s 0 0', 'VR r 0 0',
  blockCard('logic_nor', 'E1', ['g1', 'r', 'qb'], {inputs: 2, high: 1, low: 0, vs}), blockCard('math_delay', 'E2', ['q', 'g1'], {T: 1e-6, form: 'lag1'}),
  blockCard('logic_nor', 'E3', ['g2', 's', 'q'], {inputs: 2, high: 1, low: 0, vs}), blockCard('math_delay', 'E4', ['qb', 'g2'], {T: 1e-6, form: 'lag1'}),
  ...extra, '.end', ''].join('\n');
const INV_LOOP = (vs, extra = []) => ['inverter loop', blockCard('logic_not', 'E1', ['g', 'q'], {high: 1, low: 0, vs}),
  blockCard('math_delay', 'E2', ['q', 'g'], {T: 1e-6, form: 'lag1'}), ...extra, '.end', ''].join('\n');

test('Newton in regenerative loops: .nodeset selects the state; the smooth inverter loop has its DC solution at the threshold (measured)', () => {
  // inverter with its output fed back: no DC solution with the hard step; with vs > 0 the solution is v = 0.5 (gain −1/(2vs) there)
  assert.equal(run('op', INV_LOOP(0)).converged, false);
  for (const vs of [0.2, 0.5]) { const r = run('op', INV_LOOP(vs)); assert.equal(r.converged, true); assert.ok(Math.abs(r.nodeVoltages.q - 0.5) < 1e-6, String(r.nodeVoltages.q)); }
  // vs = 0.05 from 0 V: the tanh is saturated (slope 8e-9) and Newton jumps between 0 and 1 (measured: max-iterations); a start near the threshold converges
  assert.equal(run('op', INV_LOOP(0.05)).converged, false);
  const near = run('op', INV_LOOP(0.05, ['.nodeset V(q)=0.45 V(g)=0.45']));
  assert.equal(near.converged, true); assert.ok(Math.abs(near.nodeVoltages.q - 0.5) < 1e-6);
  // SR latch (S = R = 0): bistable; .nodeset picks the state in a few iterations, for the step (vs = 0) and the smooth gate
  for (const vs of [0, 0.05]) {
    for (const [q, qb] of [[1, 0], [0, 1], [0.6, 0.4]]) {
      const r = run('op', SR(vs, [`.nodeset V(q)=${q} V(qb)=${qb}`]));
      assert.equal(r.converged, true, `vs=${vs} nodeset ${q}`);
      assert.ok(r.iterations <= 5, `${r.iterations} iterations`);
      const hi = q > qb;
      assert.ok(Math.abs(r.nodeVoltages.q - (hi ? 1 : 0)) < 1e-6 && Math.abs(r.nodeVoltages.qb - (hi ? 0 : 1)) < 1e-6);
    }
    // without .nodeset the symmetric latch has no preferred state: Newton from 0 V does not converge (measured, both vs)
    assert.equal(run('op', SR(vs)).converged, false);
  }
  // a wider transition makes the symmetric (metastable) point reachable from 0 V: v(q) = v(qb) ≈ 0.499; with no noise it stays there
  const meta = run('op', SR(0.2));
  assert.equal(meta.converged, true); assert.ok(Math.abs(meta.nodeVoltages.q - meta.nodeVoltages.qb) < 1e-12 && Math.abs(meta.nodeVoltages.q - 0.5) < 2e-3);
  const exact = run('op', SR(0.05, ['.nodeset V(q)=0.5 V(qb)=0.5 V(g1)=0.5 V(g2)=0.5']));
  assert.equal(exact.converged, true); assert.ok(Math.abs(exact.nodeVoltages.q - 0.5) < 1e-9 && Math.abs(exact.nodeVoltages.qb - 0.5) < 1e-9);
});

/* ---------------- editor ---------------- */
const reg = createRegistry([analogDomain]);
function importText(text) {
  const r = parseNetlistText(text, {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  return {doc: fromJSON({format: FORMAT, ...r.state}, reg), diagnostics: r.diagnostics};
}

test('editor: vs in the schema of every gate and the Comparator (V, ≥ 0, default 0); Inspector rule; value label; locales', () => {
  for (const id of ['logic_comparator', 'logic_not', ...GATES.map((k) => 'logic_' + k)]) {
    const s = getDescriptor(id).parameterSchema.vs;
    assert.deepEqual([s.unit, s.min, s.default, s.omitDefault, s.since], ['V', 0, 0, true, true], id);
    assert.equal(checkBlockParams(id, {inputs: 2, high: 1, low: 0, threshold: 0, vs: 0.05}), null);
    assert.equal(checkBlockParams(id, {inputs: 2, high: 1, low: 0, threshold: 0, vs: '50m'}), null);
    assert.equal(checkBlockParams(id, {inputs: 2, high: 1, low: 0, threshold: 0, vs: 1e-13}).key, 'block.err.vs');
    assert.equal(checkBlockParams(id, {inputs: 2, high: 1, low: 0, threshold: 0, vs: 'x'}).key, 'block.err.vs');
    assert.equal(validateParams(id, {inputs: 2, high: 1, low: 0, threshold: 0, vs: -1}).ok, false);
  }
  assert.equal(blockValueText({type: 'logic_and', params: {vs: 0.05}}, String), 'vs=0.05V');
  assert.equal(blockValueText({type: 'logic_and', params: {vs: 0}}, String), '');
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const k of ['param.vs', 'block.err.vs', 'inspector.logicVsHint']) assert.equal(typeof L[lang][k], 'string', `${lang} ${k}`);
  assert.deepEqual(Object.keys(L['pt-BR']).sort(), Object.keys(L.en).sort());
  assert.deepEqual(Object.keys(L.es).sort(), Object.keys(L.en).sort());
});

test('editor: `* @block` omits vs = 0 (old netlists byte for byte) and writes vs ≠ 0; text -> diagram -> text idempotent', () => {
  const head = ['logic', 'Va a 0 DC 0.2', 'Vb b 0 DC 0.9'];
  const old = [...head, 'E1 o1 0 VALUE={if((v(a)>0.5)&(v(b)>0.5),0,1)}', 'R1 o1 0 1k', '* @block E1 logic_nand inputs=2 high=1 low=0', '.end', ''].join('\n');
  const a = importText(old);
  assert.deepEqual(a.diagnostics.filter((d) => d.code.startsWith('block')), []);
  assert.equal(a.doc.getComponent('E1').params.vs, 0);
  const t0 = buildNetlist(a.doc, {layout: true}).text;
  assert.match(t0, /^\* @block E1 logic_nand inputs=2 high=1 low=0$/m);
  assert.match(t0, /^E1 \S+ 0 VALUE=\{if\(\(v\(\S+\)>0\.5\)&\(v\(\S+\)>0\.5\),0,1\)\}$/m);
  const smooth = [...head, `E1 o1 0 VALUE={${compileBlock('nand', {inputs: ['a', 'b'], params: {vs: 0.05}})}}`, 'R1 o1 0 1k',
    '* @block E1 logic_nand inputs=2 high=1 low=0 vs=0.05',
    `E2 o2 0 VALUE={${compileBlock('comparator', {inputs: ['a', 'b'], params: {vs: 0.01}})}}`, 'R2 o2 0 1k', '* @block E2 logic_comparator high=1 low=0 threshold=0 vs=0.01', '.end', ''].join('\n');
  const b = importText(smooth);
  assert.deepEqual(b.diagnostics.filter((d) => d.code.startsWith('block')), []);
  assert.equal(b.doc.getComponent('E1').params.vs, 0.05);
  assert.equal(b.doc.getComponent('E2').type, 'logic_comparator');
  const t1 = buildNetlist(b.doc, {layout: true}).text;
  assert.match(t1, /^\* @block E1 logic_nand inputs=2 high=1 low=0 vs=0\.05$/m);
  assert.match(t1, /^\* @block E2 logic_comparator high=1 low=0 threshold=0 vs=0\.01$/m);
  assert.equal(buildNetlist(importText(t1).doc, {layout: true}).text, t1);
  // the card with vs but an @block without it: not that block -> generic behavioral source with a warning (never guessed)
  const mismatch = importText(smooth.replace(' vs=0.05', ''));
  assert.ok(mismatch.diagnostics.some((d) => d.code === 'block-mismatch'));
  assert.equal(mismatch.doc.getComponent('E1').type, 'behavioral_source');
  // the operating point follows the smooth expression (v(a) = 0.2 is 6·vs below the threshold: NAND ≈ 1 − 1.0e-5)
  const op = run('op', buildNetlist(b.doc).text), out = buildNetlist(b.doc).text.split('\n').find((l) => l.startsWith('E1 ')).split(' ')[1].toLowerCase();
  assert.ok(Math.abs(op.nodeVoltages[out] - reference('nand', [0.2, 0.9], {vs: 0.05})) < 1e-9);
});

test('export: the smooth cards translate to the four dialects without errors (tanh / TANH)', () => {
  const card = `E1 o 0 VALUE={${compileBlock('xnor', {inputs: ['a', 'b', 'c'], params: {high: 5, low: 0, vs: 0.1}})}}`;
  const want = {ngspice: /^B1 o 0 V=.*tanh\(/, ltspice: /^B1 o 0 V=.*tanh\(/, pspice: /^E1 o 0 VALUE=\{.*TANH\(/, xyce: /^B1 o 0 V=\{.*TANH\(/};
  for (const [dialect, re] of Object.entries(want)) {
    const r = translateCard(card, dialect);
    assert.equal(r.ok, true, dialect);
    assert.match(r.line, re, dialect);
    assert.ok(!r.diagnostics.some((d) => d.severity === 'error'), dialect);
    if (dialect === 'ngspice') assert.deepEqual(r.diagnostics, []);   // verified dialect: no warnings for this card
  }
  for (const k of [...GATES, 'not', 'comparator']) {
    const ins = k === 'not' ? ['a'] : ['a', 'b'];
    const t = translateNetlist(['t', 'Va a 0 1', 'Vb b 0 0', `E1 o 0 VALUE={${compileBlock(k, {inputs: ins, params: {vs: 0.05}})}}`, 'R1 o 0 1', '.end'].join('\n'), 'ngspice');
    assert.equal(t.ok, true, k);
  }
});

/* ---------------- optional: ngspice-41 ---------------- */
function findNgspice() {
  for (const bin of [process.env.NGSPICE, 'ngspice'].filter(Boolean)) {
    const r = spawnSync(bin, ['-v'], {encoding: 'utf8', timeout: 10000});
    if (!r.error && /ngspice/i.test(`${r.stdout}${r.stderr}`)) return bin;
  }
  return null;
}
test('optional: operating point and AC of smooth gates match ngspice (B sources from netlist-dialect.js)', (t) => {
  const ng = findNgspice();
  if (!ng) { t.skip('ngspice not found (set NGSPICE=/path/to/ngspice)'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ng-smooth-'));
  try {
    const blocks = [
      ['logic_not', {high: 1, low: 0, vs: 0.05}, ['a']], ['logic_nand', {inputs: 2, high: 1, low: 0, vs: 0.05}, ['a', 'b']],
      ['logic_xor', {inputs: 3, high: 5, low: 0, vs: 0.2}, ['a', 'b', 'c']], ['logic_nor', {inputs: 2, high: 3.3, low: -1.2, vs: 0.1}, ['a', 'c']],
      ['logic_comparator', {high: 1, low: -1, threshold: 0.2, vs: 0.05}, ['a', 'b']],
    ];
    let compared = 0;
    for (const [a, b, c] of [[0.5, 1, 0], [0.47, 0.52, 2.5], [0.3, 0.55, 2.45], [0.7, 0.5, 0.95]]) {
      const lines = [`smooth ${a}`, `Va a 0 DC ${a} AC 1`, `Vb b 0 DC ${b}`, `Vc c 0 DC ${c}`];
      blocks.forEach(([id, p, ins], i) => lines.push(blockCard(id, `E${i}`, [`o${i}`, ...ins], p), `R${i} o${i} 0 1k`));
      const eevlOp = run('op', [...lines, '.end', ''].join('\n'));
      let eevlAc = null;
      try { eevlAc = run('ac', [...lines, '.ac lin 1 1k 1k', '.end', ''].join('\n')); } catch (e) { assert.fail(e.message); }
      const outs = blocks.map((_, i) => `o${i}`);
      const tx = translateNetlist([...lines, '.control', 'set numdgt=15', 'op', `print ${outs.map((o) => `v(${o})`).join(' ')}`, 'ac lin 1 1k 1k',
        `print ${outs.map((o) => `vr(${o}) vi(${o})`).join(' ')}`, '.endc', '.end'].join('\n'), 'ngspice');
      assert.equal(tx.ok, true, JSON.stringify(tx.diagnostics));
      const file = join(dir, `c${compared}.cir`); writeFileSync(file, tx.text, 'utf8');
      const out = spawnSync(ng, ['-b', file], {cwd: dir, encoding: 'utf8', timeout: 60000}), s = `${out.stdout}${out.stderr}`;
      const get = (q) => { const m = new RegExp(`^${q.replace(/[()]/g, '\\$&')} = (\\S+)`, 'm').exec(s); assert.ok(m, `ngspice gave no ${q}:\n${s.slice(-1200)}`); return Number(m[1]); };
      outs.forEach((o) => {
        const vOp = get(`v(${o})`), vr = get(`vr(${o})`), vi = get(`vi(${o})`);
        // B-source literals keep 11 significant digits (docs/SPICE-DIALECTS.md): 1e-9 relative + 1e-12 absolute
        assert.ok(Math.abs(vOp - eevlOp.nodeVoltages[o]) <= 1e-12 + 1e-9 * Math.abs(vOp), `${o} op: ngspice ${vOp}, EEVL ${eevlOp.nodeVoltages[o]}`);
        const mine = eevlAc.phasors[o].re[0];
        assert.ok(Math.abs(vr - mine) <= 1e-9 + 1e-8 * Math.abs(mine) && Math.abs(vi) <= 1e-9, `${o} ac: ngspice ${vr}+j${vi}, EEVL ${mine}`);
        compared++;
      });
    }
    assert.equal(compared, 20);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
