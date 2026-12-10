// Small-signal AC of behavioral E/G VALUE={f(v)} sources (nonlinear-ac.js, behavioralSmallSignal; behavioral-expression.js,
// evaluateSmallSignal): gains against hand-derived derivatives at several operating points, the refusal at exact thresholds and
// other non-differentiable points (AC_BEHAVIORAL_NONDIFFERENTIABLE), the editor blocks end to end, and regression of the device
// and linear AC paths (numbers captured from the code before this change).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {translateNetlist} from '../assets/js/circuits/netlist-dialect.js';
import {solveSmallSignalAC, linearizeNetlist, behavioralSmallSignal, BEHAVIORAL_AC_DEFAULTS} from '../assets/js/circuits/nonlinear-ac.js';
import {solveLinearAC} from '../assets/js/circuits/linear-ac.js';
import {solveNonlinearDC} from '../assets/js/circuits/nonlinear-dc.js';
import {parseNetlist} from '../assets/js/circuits/nonlinear-netlist.js';
import {parseBehavioralExpression} from '../assets/js/circuits/behavioral-expression.js';
import {compileBlock} from '../assets/js/circuits/block-expressions.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {createRegistry, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist, getDescriptor} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {BLOCK_TYPES, BEHAVIORAL_SOURCE_TYPE} from '../assets/js/editor/domains/analog-blocks.js';

const OP = {reltol: 1e-12, vntol: 1e-12, abstol: 1e-18};
const F = [1e3];
const ac = (text, extra = {}) => solveSmallSignalAC(text, {op: OP, frequencies: F, ...extra});
const ph = (r, node, k = 0) => ({re: r.phasors[node].re[k], im: r.phasors[node].im[k]});
const close = (got, want, tol = 1e-9, what = '') => assert.ok(Math.abs(got - want) <= tol * Math.max(1, Math.abs(want)), `${what} ${got} != ${want}`);
const closeC = (got, want, tol = 1e-9, what = '') => { close(got.re, want.re, tol, `${what} re`); close(got.im, want.im, tol, `${what} im`); };
const nondiff = (fn, check = () => true) => assert.throws(fn, (e) => e.code === 'AC_BEHAVIORAL_NONDIFFERENTIABLE' && check(e));

test('Gain, Sum, Product and Divide blocks: phasors equal the analytic small signal (several sources, phases and bias points)', () => {
  for (const vdc of [-1, 0.4, 3]) {
    // divider with load: v(a) = 0.75 v(in); Gain k=-2.5
    const r = ac(`gain\nV1 in 0 DC ${vdc} AC 1\nR1 in a 1k\nR2 a 0 3k\nE1 o 0 VALUE={${compileBlock('gain', {inputs: ['a'], params: {k: -2.5}})}}\nRL o 0 1k\n.end`);
    closeC(ph(r, 'o'), {re: -2.5 * 0.75, im: 0}, 1e-12, 'gain');
  }
  // Sum + - + with two AC sources: 1∠0 on a, 0.5∠90° on b, c only DC
  const sum = ac(`sum\nVa a 0 DC 1 AC 1\nVb b 0 DC 2 AC 0.5 90\nVc c 0 DC -3\nE1 o 0 VALUE={${compileBlock('sum', {inputs: ['a', 'b', 'c'], params: {signs: '+-+'}})}}\nRL o 0 1k\n.end`);
  closeC(ph(sum, 'o'), {re: 1, im: -0.5}, 1e-12, 'sum');
  // Product of two voltages: d(ab) = b0 da + a0 db, at several bias points
  for (const [a0, b0] of [[2, 3], [-1.5, 0.25], [0.1, -4]]) {
    const p = ac(`prod\nVa a 0 DC ${a0} AC 1\nVb b 0 DC ${b0} AC 0.5 90\nE1 o 0 VALUE={${compileBlock('product', {inputs: ['a', 'b']})}}\nRL o 0 1k\n.end`);
    closeC(ph(p, 'o'), {re: b0, im: a0 * 0.5}, 1e-12, `product ${a0},${b0}`);
    assert.deepEqual(p.smallSignal.find((s) => s.name === 'E1').gains, {a: b0, b: a0});
  }
  // Divide N/D: d(n/d) = dn/d0 - n0 dd/d0^2
  for (const [n0, d0] of [[3, 2], [-1, 0.5], [0.2, -4]]) {
    const d = ac(`div\nVn n 0 DC ${n0} AC 1\nVd d 0 DC ${d0} AC 1 90\nE1 o 0 VALUE={${compileBlock('divide', {inputs: ['n', 'd']})}}\nRL o 0 1k\n.end`);
    closeC(ph(d, 'o'), {re: 1 / d0, im: -n0 / (d0 * d0)}, 1e-12, `divide ${n0},${d0}`);
  }
});

test('Math Function blocks: gain = f\'(x0) at several operating points, and the RC after the block keeps its phase', () => {
  const cases = [
    ['sqrt', [0.25, 1, 9], (x) => 1 / (2 * Math.sqrt(x))],
    ['exp', [-2, 0, 1.5], Math.exp],
    ['sin', [-1, 0.3, 2], Math.cos],
    ['cos', [0.5, 2], (x) => -Math.sin(x)],
    ['tan', [0.2, -1], (x) => 1 / Math.cos(x) ** 2],
    ['ln', [0.1, 1, 20], (x) => 1 / x],
    ['log10', [0.5, 100], (x) => 1 / (x * Math.LN10)],
    ['tanh', [-0.7, 0, 2], (x) => 1 - Math.tanh(x) ** 2],
    ['atan', [-3, 0.5], (x) => 1 / (1 + x * x)],
    ['asin', [-0.5, 0.9], (x) => 1 / Math.sqrt(1 - x * x)],
    ['sinh', [1], Math.cosh], ['cosh', [-1, 0.5], Math.sinh],
  ];
  for (const [fn, points, df] of cases) for (const x0 of points) {
    // input through a loaded divider: v(a) = x0 (V1 = 2 x0, R1 = R2), AC 1 at the source gives 0.5 at a
    const r = ac(`fn\nV1 in 0 DC ${2 * x0} AC 1\nR1 in a 1k\nR2 a 0 1k\nE1 o 0 VALUE={${compileBlock('mathFunction', {inputs: ['a'], params: {fn}})}}\nRL o 0 10k\n.end`);
    closeC(ph(r, 'o'), {re: 0.5 * df(x0), im: 0}, 1e-9, `${fn}(${x0})`);
  }
  // ATAN2(y,x): ∂/∂y = x/r², ∂/∂x = -y/r²
  for (const [y, x] of [[1, 2], [-0.5, 0.3], [2, -1]]) {
    const r = ac(`atan2\nVy y 0 DC ${y} AC 1\nVx x 0 DC ${x} AC 1 90\nE1 o 0 VALUE={atan2(v(y),v(x))}\nRL o 0 1k\n.end`);
    const r2 = x * x + y * y;
    closeC(ph(r, 'o'), {re: x / r2, im: -y / r2}, 1e-12, `atan2(${y},${x})`);
  }
  // sqrt block followed by an RC low-pass: v(c) = f'(x0) dv / (1 + jωRC)
  const R = 1e3, C = 1e-7, f = 2e3, w = 2 * Math.PI * f;
  const r = solveSmallSignalAC(`rc\nV1 a 0 DC 4 AC 1\nE1 o 0 VALUE={sqrt(v(a))}\nR1 o c ${R}\nC1 c 0 ${C}\n.end`, {op: OP, frequencies: [f]});
  const g = 1 / (2 * Math.sqrt(4)), den = 1 + (w * R * C) ** 2;
  closeC(ph(r, 'c'), {re: g / den, im: -g * w * R * C / den}, 1e-12, 'sqrt + RC');
});

test('nonlinear feedback: E senses its own output, closed-loop gain f\'/(1 + beta f\') at the converged operating point', () => {
  for (const vin of [0.05, 0.3, 1]) {
    const r = ac(`fb\nV1 in 0 DC ${vin} AC 1\nE1 o 0 VALUE={10*tanh(v(in)-0.5*v(o))}\nRL o 0 1k\n.end`);
    const vo = r.operatingPoint.nodeVoltages.o, x = vin - 0.5 * vo, fp = 10 * (1 - Math.tanh(x) ** 2);
    close(vo, 10 * Math.tanh(x), 1e-10, 'operating point');
    closeC(ph(r, 'o'), {re: fp / (1 + 0.5 * fp), im: 0}, 1e-9, `feedback vin=${vin}`);
  }
  // a behavioral G with a nonlinear load (current into o through RL): i = 1m v(a)^2 -> dv(o) = 2m a0 da RL
  for (const a0 of [0.5, 2]) {
    const r = ac(`g\nVa a 0 DC ${a0} AC 1\nG1 0 o VALUE={1m*v(a)*v(a)}\nRL o 0 2k\n.end`);
    closeC(ph(r, 'o'), {re: 2e-3 * a0 * 2e3, im: 0}, 1e-12, `G a0=${a0}`);
  }
  // G between two non-ground nodes with a differential control V(a,b) and a diode in the circuit (devices and behavioral together)
  const text = `mix\nVa a 0 DC 1 AC 1\nVb b 0 DC 0.2\nG1 p q VALUE={2m*v(a,b)^2}\nRP p 0 1k\nRQ q 0 3k\nD1 a d dm\nRD d 0 1k\n.model dm D(IS=1e-14)\n.end`;
  const r = ac(text), x = 0.8, gm = 4e-3 * x;
  closeC(ph(r, 'p'), {re: -gm * 1e3, im: 0}, 1e-10, 'G p');
  closeC(ph(r, 'q'), {re: gm * 3e3, im: 0}, 1e-10, 'G q');
});

test('Limiter: gain 1 inside, 0 outside, refused exactly on a bound (code, source, line, expression, nodes, value)', () => {
  const lim = compileBlock('limiter', {inputs: ['a'], params: {lo: -0.5, hi: 0.5}});
  const net = (a0) => `lim\nV1 a 0 DC ${a0} AC 1\nRA a 0 1k\nE1 o 0 VALUE={${lim}}\nRL o 0 1k\n.end`;
  closeC(ph(ac(net(0.2)), 'o'), {re: 1, im: 0}, 1e-12, 'inside');
  closeC(ph(ac(net(0.9)), 'o'), {re: 0, im: 0}, 0, 'above');
  closeC(ph(ac(net(-2)), 'o'), {re: 0, im: 0}, 0, 'below');
  for (const a0 of [0.5, -0.5]) nondiff(() => ac(net(a0)), (e) => {
    assert.equal(e.source, 'E1'); assert.equal(e.lineNumber, 4); assert.equal(e.expression, lim);
    assert.deepEqual(e.voltages, {a: a0}); assert.equal(e.value, a0);
    assert.equal(e.boundaries[0].origin, 'limit'); assert.deepEqual(e.boundaries[0].nodes, ['a']);
    assert.match(e.message, /E1 \(line 4, VALUE=\{limit/); assert.match(e.message, /V\(a\)=/);
    assert.deepEqual(e.details.voltages, {a: a0});
    return true;
  });
  // a point within the documented tolerance of the bound is "on" it; one just outside is not
  const eps = 0.5 * (BEHAVIORAL_AC_DEFAULTS.abstol + BEHAVIORAL_AC_DEFAULTS.reltol * 0.5);
  nondiff(() => ac(net(0.5 + eps)));
  closeC(ph(ac(net(0.5 - 1e-6)), 'o'), {re: 1, im: 0}, 1e-12, 'just inside');
  // the tolerance is an option
  closeC(ph(ac(net(0.5 + eps), {behavioral: {reltol: 0, abstol: 0}}), 'o'), {re: 0, im: 0}, 0, 'zero tolerance');
});

test('Comparator and logic gates: zero gain away from the threshold, refused exactly on it (unless the input is masked)', () => {
  const cmp = compileBlock('comparator', {inputs: ['p', 'n'], params: {high: 5, low: -5, threshold: 0.1}});
  const net = (p0) => `cmp\nVp p 0 DC ${p0} AC 1\nVn n 0 DC 0.4\nE1 o 0 VALUE={${cmp}}\nRL o 0 1k\n.end`;
  for (const p0 of [0.9, 0.2]) {
    const r = ac(net(p0));
    closeC(ph(r, 'o'), {re: 0, im: 0}, 0, `comparator ${p0}`);
    assert.equal(r.operatingPoint.nodeVoltages.o, p0 - 0.4 > 0.1 ? 5 : -5);
  }
  nondiff(() => ac(net(0.5)), (e) => e.boundaries[0].origin === '>' && e.voltages.p === 0.5 && e.voltages.n === 0.4);
  const gate = (kind, a0, b0) => `gate\nVa a 0 DC ${a0} AC 1\nVb b 0 DC ${b0} AC 1\nE1 o 0 VALUE={${compileBlock(kind, {inputs: kind === 'not' ? ['a'] : ['a', 'b'], params: {high: 1, low: 0}})}}\nRL o 0 1k\n.end`;
  for (const kind of ['and', 'nand', 'or', 'nor', 'xor', 'xnor', 'not']) {
    for (const [a0, b0] of [[0.9, 0.1], [0.2, 0.8], [0.9, 0.9], [0, 0]]) closeC(ph(ac(gate(kind, a0, b0)), 'o'), {re: 0, im: 0}, 0, `${kind} ${a0},${b0}`);
    nondiff(() => ac(gate(kind, 0.5, kind === 'and' || kind === 'nand' ? 0.9 : 0.1)), (e) => e.boundaries.some((b) => b.origin === '>'));
  }
  // masked boundaries: AND with the other input low, OR with the other input high -> the output does not change, AC is defined
  for (const [kind, other] of [['and', 0.1], ['nand', 0.1], ['or', 0.9], ['nor', 0.9]]) {
    const r = ac(gate(kind, 0.5, other));
    closeC(ph(r, 'o'), {re: 0, im: 0}, 0, `${kind} masked`);
    assert.ok(r.smallSignal.find((s) => s.name === 'E1').maskedBoundaries.length >= 1, `${kind} masked boundary reported`);
  }
  // generic IF / comparison operators and ! of a voltage
  for (const expr of ['if(v(a)<0.5,2,3)', 'if(v(a)>=0.5,v(a),0)', '(v(a)!=0.5)*2', '!(v(a)-0.5)', 'if(v(a)-0.5,1,2)', '(v(a)==0.5)'])
    nondiff(() => ac(`x\nVa a 0 DC 0.5 AC 1\nE1 o 0 VALUE={${expr}}\nRL o 0 1k\n.end`), (e) => e.lineNumber === 3);
  // a continuous IF (both branches agree in value and slope at the threshold) is differentiable there
  closeC(ph(ac(`x\nVa a 0 DC 0.5 AC 1\nE1 o 0 VALUE={if(v(a)>0.5,2*v(a),2*v(a))}\nRL o 0 1k\n.end`), 'o'), {re: 2, im: 0}, 1e-12, 'continuous if');
});

test('Table, Min/Max, ABS/SGN, Divide clamp: selected-branch slope away from breakpoints, refused on them', () => {
  const table = compileBlock('table', {inputs: ['a'], params: {points: [[-1, 2], [0, 0], [0.5, -0.25], [1, 3], [2, 6.25]]}});
  const tnet = (a0) => `t\nVa a 0 DC ${a0} AC 1\nE1 o 0 VALUE={${table}}\nRL o 0 1k\n.end`;
  for (const [a0, slope] of [[-0.5, -2], [0.25, -0.5], [0.75, 6.5], [-3, 0], [5, 0]]) closeC(ph(ac(tnet(a0)), 'o'), {re: slope, im: 0}, 1e-12, `table ${a0}`);
  for (const a0 of [-1, 0, 0.5, 1, 2]) nondiff(() => ac(tnet(a0)), (e) => e.boundaries[0].origin === 'table' && e.boundaries[0].threshold === a0);
  // a breakpoint between collinear segments is not a kink: slope of both sides
  closeC(ph(ac(`t\nVa a 0 DC 1 AC 1\nE1 o 0 VALUE={TABLE(v(a),0,0,1,2,2,4)}\nRL o 0 1k\n.end`), 'o'), {re: 2, im: 0}, 1e-12, 'collinear');
  for (const kind of ['min', 'max']) {
    const e3 = compileBlock(kind, {inputs: ['a', 'b', 'c']});
    // c (DC only) is out of the way: above the others for MIN, below them for MAX
    const n = (a0, b0, c0 = kind === 'min' ? 5 : 0.3) => `m\nVa a 0 DC ${a0} AC 1\nVb b 0 DC ${b0} AC 1 90\nVc c 0 DC ${c0}\nE1 o 0 VALUE={${e3}}\nRL o 0 1k\n.end`;
    closeC(ph(ac(n(1, 2)), 'o'), kind === 'min' ? {re: 1, im: 0} : {re: 0, im: 1}, 1e-15, `${kind} (1,2)`);
    closeC(ph(ac(n(-1, -2)), 'o'), kind === 'min' ? {re: 0, im: 1} : {re: 0, im: 0}, 1e-15, `${kind} (-1,-2)`);
    nondiff(() => ac(n(1, 1)), (e) => e.boundaries.some((b) => b.origin === (kind === 'min' ? '<' : '>')));
    // the a = b tie is masked when c is selected: AC defined (zero gain from a and b)
    closeC(ph(ac(n(1, 1, kind === 'min' ? 0.3 : 5)), 'o'), {re: 0, im: 0}, 0, `${kind} masked tie`);
    nondiff(() => ac(`m\nVa a 0 DC 1 AC 1\nVb b 0 DC 1\nE1 o 0 VALUE={${kind}(v(a),v(b))}\nRL o 0 1k\n.end`), (e) => e.boundaries[0].origin === kind);
  }
  closeC(ph(ac('a\nVa a 0 DC -2 AC 1\nE1 o 0 VALUE={abs(v(a))}\nRL o 0 1k\n.end'), 'o'), {re: -1, im: 0}, 0, 'abs');
  nondiff(() => ac('a\nVa a 0 DC 0 AC 1\nE1 o 0 VALUE={abs(v(a))}\nRL o 0 1k\n.end'), (e) => e.boundaries[0].origin === 'abs');
  nondiff(() => ac('a\nVa a 0 DC 0 AC 1\nE1 o 0 VALUE={sgn(v(a))}\nRL o 0 1k\n.end'), (e) => e.boundaries[0].origin === 'sgn');
  nondiff(() => ac('a\nVa a 0 DC 0 AC 1\nE1 o 0 VALUE={pwr(v(a),1)}\nRL o 0 1k\n.end'), (e) => e.boundaries[0].origin === 'pwr');
  closeC(ph(ac('a\nVa a 0 DC 0 AC 1\nE1 o 0 VALUE={pwr(v(a),2)+3*v(a)}\nRL o 0 1k\n.end'), 'o'), {re: 3, im: 0}, 0, 'pwr(x,2) smooth at 0');
  nondiff(() => ac('a\nVy y 0 DC 0 AC 1\nVx x 0 DC -1\nE1 o 0 VALUE={atan2(v(y),v(x))}\nRL o 0 1k\n.end'), (e) => e.boundaries[0].origin === 'atan2');
  const clamp = compileBlock('divide', {inputs: ['n', 'd'], params: {zeroPolicy: 'clamp', eps: 0.01}});
  const cnet = (d0) => `c\nVn n 0 DC 1\nVd d 0 DC ${d0} AC 1\nE1 o 0 VALUE={${clamp}}\nRL o 0 1k\n.end`;
  closeC(ph(ac(cnet(0.5)), 'o'), {re: -1 / 0.25, im: 0}, 1e-12, 'clamp off');
  closeC(ph(ac(cnet(0.001)), 'o'), {re: 0, im: 0}, 0, 'clamp active');
  nondiff(() => ac(cnet(0.01)));
  nondiff(() => ac(cnet(0)));
});

test('parameters, TEMP and the analysis entry point; out-of-scope cards keep a clear diagnostic', () => {
  const {result} = runCircuitAnalysis({kind: 'ac', netlist: 'p\n.param k=3\nV1 a 0 DC 1 AC 1\nRA a 0 1k\nE1 o 0 VALUE={k*TEMP/27*v(a)*v(a)}\nRL o 0 1k\n.ac lin 1 1k 1k\n.end'});
  close(result.phasors.o.re[0], 6, 1e-12, 'param/TEMP');
  assert.equal(result.smallSignal[0].type, 'behavioral');
  close(result.operatingPoint.behavioralSources[0].value, 3, 1e-12, 'op value');
  // a behavioral card takes no AC of its own (it is a parse error of every analysis, with a message saying so); TIME is refused
  assert.throws(() => ac('x\nV1 a 0 DC 1\nE1 o 0 VALUE={v(a)} AC 1\nRL o 0 1k\n.end'), (e) => e.code === 'PARSE_ERROR' && /no AC, DC or transient specification/.test(e.message) && e.lineNumber === 3);
  assert.throws(() => ac('x\nV1 a 0 DC 1 AC 1\nE1 o 0 VALUE={v(a)*time}\nRL o 0 1k\n.end'), (e) => e.code === 'PARSE_ERROR' && /TIME is not supported/.test(e.message));
  // no AC source anywhere: the usual AC_NO_SOURCE
  assert.throws(() => ac('x\nV1 a 0 DC 1\nE1 o 0 VALUE={v(a)*v(a)}\nRL o 0 1k\n.end'), (e) => e.code === 'AC_NO_SOURCE');
  // an operating point that cannot be reached keeps the DC diagnostic (BEHAVIORAL_DOMAIN), never an AC number
  assert.throws(() => ac('x\nV1 a 0 DC -1 AC 1\nE1 o 0 VALUE={sqrt(v(a))}\nRL o 0 1k\n.end'), (e) => e.code === 'BEHAVIORAL_DOMAIN');
});

test('E stamps: a behavioral E equals the linear E card bit for bit; linearizeNetlist returns text + stamps', () => {
  const tail = 'V1 in 0 DC 0.7 AC 1\nR1 in a 100\nD1 a 0 dm\nRL o x 1k\nC1 x 0 1n\n.model dm D(IS=1e-14 CJO=2p)\n.end';
  const lin = solveSmallSignalAC(`l\nE1 o 0 a 0 2\n${tail}`, {frequencies: [1e3, 1e6, 1e9]});
  const beh = solveSmallSignalAC(`l\nE1 o 0 VALUE={2*v(a)}\n${tail}`, {frequencies: [1e3, 1e6, 1e9]});
  for (const n of ['in', 'a', 'o', 'x']) { assert.deepEqual(beh.phasors[n].re, lin.phasors[n].re, n); assert.deepEqual(beh.phasors[n].im, lin.phasors[n].im, n); }
  assert.deepEqual(beh.branchCurrents.E1.re, lin.branchCurrents.E1.re);
  const l = linearizeNetlist('l\nV1 a 0 DC 2 AC 1\nE1 o 0 VALUE={v(a)*v(o)/4+1}\nRL o 0 1k\n.end');
  assert.deepEqual(l.stamps.map((s) => [s.row.branch, s.col.node]), [['E1', 'a'], ['E1', 'o']]);
  assert.match(l.text, /^E1 o 0 0 0 0$/m);
  // the same model from behavioralSmallSignal on an operating point the caller solved
  const parsed = parseNetlist('l\nV1 a 0 DC 2 AC 1\nG1 0 o VALUE={v(a)*v(a)}\nRL o 0 1k\n.end'), op = solveNonlinearDC(parsed);
  assert.deepEqual(behavioralSmallSignal(parsed, op).cards, ['G__ss_G1_b0 0 o a 0 4']);
  assert.throws(() => solveLinearAC('x\nV1 a 0 DC 1 AC 1\nR1 a 0 1\n.end', {frequencies: F, extraStamps: [{row: {node: 'zz'}, col: {node: 'a'}, value: 1}]}), {code: 'INTERNAL_STAMP'});
});

test('evaluateSmallSignal: additive to evaluate (identical value and derivatives), boundaries with their origin', () => {
  const exprs = ['limit(v(a),-0.5,0.5)', 'if(v(a)>v(b),v(a)*v(b),2)', 'TABLE(v(a),0,0,1,1,2,4)', 'atan2(v(a),v(b))+abs(v(b))*sgn(v(a))', 'min(v(a),v(b))+max(v(a),3)', 'pwr(v(b),1.5)'];
  for (const e of exprs) for (const [a, b] of [[0.3, -0.7], [1.5, 2], [-2, 0.25]]) {
    const p = parseBehavioralExpression(e), f = (n) => ({a, b})[n];
    const u = p.evaluate(f), s = p.evaluateSmallSignal(f);
    assert.equal(s.value, u.value, e);
    assert.deepEqual(Object.fromEntries(s.derivatives), Object.fromEntries(u.derivatives), e);
  }
  const s = parseBehavioralExpression('if(v(a)>0.5,1,0)').evaluateSmallSignal(() => 0.5);
  assert.equal(s.onBoundary, true); assert.equal(s.differentiable, false);
  assert.deepEqual(s.boundaries.map((b) => [b.origin, b.value, b.threshold, b.nodes]), [['>', 0.5, 0.5, ['a']]]);
  // a constant comparison is never a boundary; neither is a boolean compared with a boolean
  assert.equal(parseBehavioralExpression('if(1>1,2,3)+v(a)').evaluateSmallSignal(() => 0).onBoundary, false);
  assert.equal(parseBehavioralExpression('((v(a)>0.5)!=(v(b)>0.5))').evaluateSmallSignal((n) => (n === 'a' ? 1 : 0)).onBoundary, false);
  // the branch exploration is bounded: beyond maxEvaluations the result is "not differentiable" (never a guessed gain)
  const many = Array.from({length: 12}, (_, i) => `(v(a${i})>0)`).join('+');
  const t = parseBehavioralExpression(`if(${many},1,1)`).evaluateSmallSignal(() => 0, {maxEvaluations: 64});
  assert.equal(t.truncated, true); assert.equal(t.differentiable, false);
  assert.throws(() => parseBehavioralExpression('v(a)').evaluateSmallSignal(() => 0, {reltol: -1}), RangeError);
});

/* ---------- editor blocks end to end ---------- */
const reg = createRegistry([analogDomain]);
function importText(text) {
  const r = parseNetlistText(text, {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  return fromJSON({format: FORMAT, ...r.state}, reg);
}

test('editor: every Math/Logic block and the generic behavioral source declare AC; a drawn document simulates AC end to end', () => {
  for (const t of [...BLOCK_TYPES.map((x) => x.id), BEHAVIORAL_SOURCE_TYPE]) assert.deepEqual([...getDescriptor(t).solver.analyses], ['dc', 'ac', 'tran'], t);
  const doc = importText(['blocks',
    'V1 a 0 DC 2 AC 1', 'R1 a 0 1k', 'V2 b 0 DC 3 AC 0.5 90', 'R2 b 0 1k',
    `E1 p 0 VALUE={${compileBlock('product', {inputs: ['a', 'b']})}}`, '* @block E1 math_product inputs=2',
    `E2 s 0 VALUE={${compileBlock('mathFunction', {inputs: ['p'], params: {fn: 'sqrt'}})}}`, '* @block E2 math_function fn=sqrt',
    `E3 q 0 VALUE={${compileBlock('limiter', {inputs: ['s'], params: {lo: -10, hi: 10}})}}`, '* @block E3 math_limiter lo=-10 hi=10',
    'RL q 0 1k', '.end', ''].join('\n'));
  assert.deepEqual(['E1', 'E2', 'E3'].map((id) => doc.getComponent(id).type), ['math_product', 'math_function', 'math_limiter']);
  const text = buildNetlist(doc).text.replace(/\.end\s*$/i, '.ac lin 1 1k 1k\n.end\n');
  const node = (id) => text.split('\n').find((l) => l.startsWith(id + ' ')).split(' ')[1].toLowerCase();
  const {result} = runCircuitAnalysis({kind: 'ac', netlist: text});
  // p = a b = 6, dp = 3·1 + 2·0.5j ; s = sqrt(p), ds = dp / (2 sqrt 6) ; q = s (inside the limits)
  const k = 1 / (2 * Math.sqrt(6));
  closeC(ph(result, node('E3')), {re: 3 * k, im: 1 * k}, 1e-10, 'product -> sqrt -> limiter');
  // the same document with the limiter saturating exactly: the editor gets the dedicated code and structured details
  const sat = importText(['blocks', 'V1 a 0 DC 4 AC 1', 'R1 a 0 1k',
    `E1 q 0 VALUE={${compileBlock('limiter', {inputs: ['a'], params: {lo: -4, hi: 4}})}}`, '* @block E1 math_limiter lo=-4 hi=4', 'RL q 0 1k', '.end', ''].join('\n'));
  assert.throws(() => runCircuitAnalysis({kind: 'ac', netlist: buildNetlist(sat).text.replace(/\.end\s*$/i, '.ac lin 1 1k 1k\n.end\n')}),
    (e) => e.code === 'AC_BEHAVIORAL_NONDIFFERENTIABLE' && e.details.source === 'E1' && e.details.boundaries[0].origin === 'limit');
});

test('editor locales: the non-differentiability message exists in pt-BR, en and es with the same placeholders', async () => {
  const {readFileSync} = await import('node:fs');
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  for (const key of ['anAcNondiff', 'anBiasFailed', 'anNoAcSource']) {
    const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();
    const want = holes(L.en[key]);
    for (const lang of ['pt-BR', 'en', 'es']) { assert.equal(typeof L[lang][key], 'string', `${lang} ${key}`); assert.equal(holes(L[lang][key]), want, `${lang} ${key}`); }
  }
});

/* ---------- regression: device and linear AC unchanged (values from the code before behavioral AC) ---------- */
test('regression: diode, MOSFET, BJT and linear AC give the numbers of the previous implementation', () => {
  const nets = {
    diode: ['d\nV1 a 0 DC 0.7 AC 1\nR1 a b 100\nD1 b 0 dm\n.model dm D(IS=1e-14 CJO=2p TT=1n)\n.ac dec 5 1k 1g\n.end', 1e6, {b: [0.3050398588037279, -0.0015206623652978134]}],
    mos: ['m\nV1 vdd 0 DC 5\nV2 g 0 DC 2 AC 1\nR1 vdd d 4k\nM1 d g 0 0 mn W=20u L=2u\n.model mn NMOS(VTO=1 KP=100u LAMBDA=0.02 CGS=1p CGD=0.2p)\n.ac dec 5 1k 1g\n.end', 1e6, {d: [-4.067928933906485, 0.024494412686830357]}],
    bjt: ['q\nV1 vcc 0 DC 10\nVs in 0 DC 0.65 AC 1\nRB in b 1k\nRC vcc c 2k\nQ1 c b 0 qn\n.model qn NPN(IS=1e-15 BF=100 CJE=2p TF=0.3n CJC=1p)\n.ac dec 5 1k 1g\n.end', 1e6,
      {b: [0.9678608644855958, -0.042086130749265], c: [-6.028467502953608, 0.29969225889602746]}],
    lin: ['l\nV1 a 0 DC 1 AC 1\nR1 a b 1k\nC1 b 0 1u\nL1 b c 1m\nR2 c 0 50\nE1 o 0 b 0 2\nR3 o 0 1k\n.ac dec 5 1 1meg\n.end', 1e3,
      {b: [0.04675007811628189, -0.008606965397628551], o: [0.09350015623256377, -0.017213930795257102]}],
  };
  for (const [name, [text, f, want]] of Object.entries(nets)) {
    const r = solveSmallSignalAC(text), k = r.frequencies.findIndex((x) => Math.abs(x - f) <= 1e-9 * f);
    assert.ok(k >= 0, name);
    for (const [n, [re, im]] of Object.entries(want)) { close(r.phasors[n].re[k], re, 1e-13, `${name} ${n} re`); close(r.phasors[n].im[k], im, 1e-13, `${name} ${n} im`); }
    assert.equal(r.operatingPoint?.behavioralSources, undefined, name);
  }
});

/* ---------- optional: AC of exported B sources in ngspice (NGSPICE=/path/to/ngspice or `ngspice` on the PATH) ---------- */
function findNgspice() {
  for (const bin of [process.env.NGSPICE, 'ngspice'].filter(Boolean)) {
    const r = spawnSync(bin, ['-v'], {encoding: 'utf8', timeout: 10000});
    if (r.status === 0 || /ngspice/i.test(`${r.stdout}${r.stderr}`)) return {bin, version: (/ngspice-(\S+)/.exec(`${r.stdout}${r.stderr}`) ?? [])[1] ?? 'unknown'};
  }
  return null;
}

test('optional: AC magnitude and phase of Gain, Product, Math Function and a nonlinear loop match ngspice (B sources from netlist-dialect.js)', (t) => {
  const ng = findNgspice();
  if (!ng) { t.skip('ngspice not found (set NGSPICE=/path/to/ngspice)'); return; }
  const blocks = [
    ['gain', compileBlock('gain', {inputs: ['a'], params: {k: -2.5}})],
    ['product', compileBlock('product', {inputs: ['a', 'b']})],
    ['product3', compileBlock('product', {inputs: ['a', 'b', 'c']})],
    ...['sqrt', 'exp', 'sin', 'cos', 'ln', 'log10', 'tanh', 'atan', 'sinh'].map((fn) => [`fn-${fn}`, compileBlock('mathFunction', {inputs: ['c'], params: {fn}})]),
    ['fn-atan2', compileBlock('mathFunction', {inputs: ['a', 'b'], params: {fn: 'atan2'}})],
  ];
  // a and b carry AC (1∠0 and 0.5∠90°), c is fed through an RC so that its AC has a phase; f = 2 kHz
  const points = [{a: 2, b: 3, c: 0.7}, {a: -1.5, b: 0.25, c: 4}, {a: 0.35, b: -2, c: 0.05}];
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ngspice-ac-'));
  let compared = 0, maxAbs = 0, maxRel = 0, maxPhase = 0;
  const run = (lines, outputs) => {
    const text = translateNetlist([...lines, '.control', 'set numdgt=15', 'ac lin 1 2k 2k', `print ${outputs.map((o) => `vr(${o}) vi(${o}) vm(${o}) vp(${o})`).join(' ')}`, '.endc', '.end'].join('\n'), 'ngspice');
    assert.equal(text.ok, true, JSON.stringify(text.diagnostics));
    const file = join(dir, `c${compared}_${Math.random().toString(36).slice(2)}.cir`);
    writeFileSync(file, text.text, 'utf8');
    const out = spawnSync(ng.bin, ['-b', file], {cwd: dir, encoding: 'utf8', timeout: 60000});
    const s = `${out.stdout}${out.stderr}`;
    const get = (q, o) => { const m = new RegExp(`^${q}\\(${o}\\) = (\\S+)`, 'm').exec(s); assert.ok(m, `ngspice gave no ${q}(${o}):\n${s.slice(-1500)}`); return Number(m[1]); };
    return Object.fromEntries(outputs.map((o) => [o, {re: get('vr', o), im: get('vi', o), mag: get('vm', o), ph: get('vp', o)}]));
  };
  const compare = (mine, theirs, what) => {
    const err = Math.hypot(mine.re - theirs.re, mine.im - theirs.im), mag = Math.hypot(mine.re, mine.im);
    // B-source literals keep 11 significant digits and print keeps 15: 1e-9 relative + 1e-12 absolute (as for the operating point)
    assert.ok(err <= 1e-12 + 1e-9 * mag, `${what}: ngspice ${theirs.re}+j${theirs.im}, EEVL ${mine.re}+j${mine.im}`);
    close(theirs.mag, mag, 1e-9, `${what} |v|`);
    if (mag > 1e-9) { const dp = Math.abs(Math.atan2(mine.im, mine.re) - theirs.ph); maxPhase = Math.max(maxPhase, Math.min(dp, 2 * Math.PI - dp)); assert.ok(Math.min(dp, 2 * Math.PI - dp) <= 1e-8, `${what} phase`); }
    maxAbs = Math.max(maxAbs, err); if (mag > 0) maxRel = Math.max(maxRel, err / mag); compared++;
  };
  try {
    points.forEach((v, k) => {
      const lines = [`eevl vs ngspice ac ${k}`, `Va a 0 DC ${v.a} AC 1`, `Vb b 0 DC ${v.b} AC 0.5 90`, `Vc cs 0 DC ${v.c} AC 1`, 'RC1 cs c 1k', 'CC1 c 0 100n'];
      blocks.forEach(([, expr], i) => lines.push(`E${i} o${i} 0 VALUE={${expr}}`, `R${i} o${i} 0 1k`));
      const eevl = solveSmallSignalAC([...lines, '.end'].join('\n'), {op: OP, frequencies: [2e3]});
      const ngr = run(lines, blocks.map((_, i) => `o${i}`));
      blocks.forEach(([id], i) => compare(ph(eevl, `o${i}`), ngr[`o${i}`], `${id} at ${JSON.stringify(v)}`));
    });
    for (const vin of [0.05, 0.3]) {
      const lines = ['loop', `V1 in 0 DC ${vin} AC 1`, 'E1 o 0 VALUE={10*tanh(v(in)-0.5*v(o))}', 'RL o 0 1k'];
      compare(ph(solveSmallSignalAC([...lines, '.end'].join('\n'), {op: OP, frequencies: [2e3]}), 'o'), run(lines, ['o']).o, `tanh loop vin=${vin}`);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
  t.diagnostic(`ngspice-${ng.version}: ${compared} AC phasors at 2 kHz, max |error| ${maxAbs.toExponential(2)} V, max relative ${maxRel.toExponential(2)}, max phase error ${maxPhase.toExponential(2)} rad`);
});
