// Fonte dinâmica E … LAPLACE do EEVL Spice (assets/js/circuits/laplace-source.js, integrada em analysis-core.js).
// Verificação analítica: AC contra H(jω) em forma fechada; transiente contra soluções analíticas (integrador com degrau e
// seno, passa-baixas de 1ª e 2ª ordens, derivador filtrado com rampa) e, na ordem 3 com polos reais e complexos, contra
// y(t) = C·A⁻¹(e^{At} − I)·B + D de uma realização observável montada aqui e avaliada por expm do núcleo; convergência
// com o passo fixo (trapezoidal ~h², Euler implícito ~h). Parte opcional: comparação com o ngspice (variável NGSPICE),
// com o code model XSPICE s_xfer quando NGSPICE_CODEMODELS aponta para analog.cm, e com realizações físicas RC/RLC/G-C.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseLaplaceTransform, parseLaplaceCard, expandLaplaceSources, isLaplaceCard, LAPLACE_STATE_NODE, firstOrderInitialState, applyLaplaceStateIC} from '../assets/js/circuits/laplace-source.js';
import {expandNetlistText} from '../assets/js/circuits/netlist-expand.js';
import {expm, msolve, mmul} from '../assets/js/core/matrix.js';

const run = (kind, netlist, options = {}) => runCircuitAnalysis({kind, netlist, options});
const W = 2 * Math.PI * 1e3;                         // 1 kHz in rad/s
const wn = 2 * Math.PI * 2000, p1 = 2 * Math.PI * 500, zz = 2 * Math.PI * 3000, zeta3 = 0.2;
const a3 = 2 * zeta3 * wn, b3 = wn * wn, K3 = p1 * b3 / zz;   // order 3, unit DC gain
const fmtPoly = (c) => c.map((v, i) => `${v}*s^${c.length - 1 - i}`).join('+');
const ORDER3 = `${K3}*(s+${zz})/((s+${p1})*(s^2+${a3}*s+${b3}))`;
const net = (src, H, tail, input = 'v(in)') => `t\nV1 in 0 ${src}\nE1 out 0 LAPLACE {${input}} = {${H}}\nR1 out 0 1k\n${tail}\n.end\n`;
const maxErr = (r, f, node = 'out') => {
  let m = 0, s = 0;
  r.time.forEach((t, i) => { m = Math.max(m, Math.abs(r.nodeVoltages[node][i] - f(t))); s = Math.max(s, Math.abs(f(t))); });
  return {abs: m, scale: s};
};

// Step response of order 3 from an observable canonical realization built here (independent of tf2ss) and expm.
function order3Step(t) {
  const den = [1, a3 + p1, b3 + a3 * p1, p1 * b3], num = [0, 0, K3, K3 * zz];
  const A = [[-den[1], 1, 0], [-den[2], 0, 1], [-den[3], 0, 0]], B = [[num[1]], [num[2]], [num[3]]], C = [[1, 0, 0]];
  const E = expm(A.map((r) => r.map((v) => v * t)));
  const EmI = E.map((r, i) => r.map((v, j) => v - (i === j ? 1 : 0)));
  return mmul(C, mmul(msolve(A, EmI), B))[0][0];
}
const lp2Step = (t, w = W, z = 0.3) => { const wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z / Math.sqrt(1 - z * z) * Math.sin(wd * t)); };

test('parseLaplaceTransform: rational expressions in s', () => {
  const eq = (text, num, den) => { const h = parseLaplaceTransform(text); assert.deepEqual([h.num, h.den], [num, den], text); };
  eq('1/s', [1], [1, 0]);
  eq('{ 1/(1+s) }', [1], [1, 1]);
  eq('2*s/(s+4)', [2, 0], [1, 4]);
  eq('1/(s^2+2*s+1)', [1], [1, 2, 1]);
  eq('(s+1)^2/(s+2)^3', [1, 2, 1], [1, 6, 12, 8]);
  eq('1/(1+s/1k)', [1000], [1, 1000]);
  eq('s^-1', [1], [1, 0]);
  eq('-3', [-3], [1]);
  eq('1/(s*(s+1))', [1], [1, 1, 0]);
  eq('s/(s*(s+1))', [1], [1, 1]);                    // common s cancelled exactly
  const h = parseLaplaceTransform('1/(1+s/(2*pi*1k))');
  assert.ok(Math.abs(h.den[1] - W) < 1e-9);
  const bad = (text, re) => assert.throws(() => parseLaplaceTransform(text), re, text);
  bad('2s/(s+1)', /ambiguous/);
  bad('1/(1+1ms)', /ambiguous/);
  bad('s^2/(s+1)', (e) => e.code === 'TF_IMPROPER');
  bad('1/(s+1)^9', (e) => e.code === 'TF_ORDER');
  bad('1/(s-s)', /divides by zero/);
  bad('s^s', /must not depend on s/);
  bad('s^0.5', /integer/);
  bad('exp(-s)', /not allowed/);
  bad('v(a)/s', /not allowed/);
  bad('1/(s+temp)', /TEMP/);
  bad('1/(s+x)', /Unknown parameter x/);
  bad('s>1', /not allowed/);
  bad('1/(s+1)^20', /integer/);
});

test('parseLaplaceCard and expandLaplaceSources: syntax, realization text and names', () => {
  assert.equal(isLaplaceCard('E1 out 0 LAPLACE {v(in)} = {1/s}'), true);
  assert.equal(isLaplaceCard('E1 out 0 in 0 2'), false);
  const c = parseLaplaceCard('Eint OUT 0 laplace {V(a, B)}={1/(1+s)}');
  assert.deepEqual([c.name, c.p, c.n, c.input, c.tf.order], ['Eint', 'OUT', '0', {a: 'a', b: 'b'}, 1]);
  const err = (card, sub) => assert.throws(() => parseLaplaceCard(card, {lineNumber: 7}), (e) => e.code === 'PARSE_ERROR' && e.subcode === sub && e.lineNumber === 7, card);
  err('E1 out 0 LAPLACE {v(in)} {1/s}', 'laplace-syntax');
  err('E1 out 0 LAPLACE {2*v(in)} = {1/s}', 'laplace-input');
  err('E1 out 0 LAPLACE {v(in)+v(b)} = {1/s}', 'laplace-input');
  err('E1 out out LAPLACE {v(in)} = {1/s}', 'laplace-syntax');
  err('E1 out 0 LAPLACE {v(in)} = {s}', 'laplace-improper');
  err('E1 out 0 LAPLACE {v(in)} = {1/s^9}', 'laplace-order');
  err('E1 out 0 LAPLACE {v(in)} = {1/(s+q)}', 'laplace-transform');
  const text = 't\nV1 in 0 1\nE1 out 0 LAPLACE {v(in)} = {1/(s^2+2*s+1)} ; comment\n+\nR1 out 0 1k\n.end\n';
  const x = expandLaplaceSources(text);
  const lines = x.text.split('\n');
  assert.equal(lines[2], 'E1 out 0 __eevl_lap_e1_x2 0 1');   // card keeps its line and name; single output term
  assert.equal(lines[3], '*');                                 // continuation blanked
  assert.equal(lines.at(-2), '.end');
  assert.deepEqual(x.sources.map((s) => [s.name, s.lineNumber, s.order, s.originPoles, s.stateNodes]), [['E1', 3, 2, 0, ['__eevl_lap_e1_x1', '__eevl_lap_e1_x2']]]);
  for (const n of x.sources[0].stateNodes) assert.ok(LAPLACE_STATE_NODE.test(n));
  assert.ok(lines.some((l) => /^Clap__eevl_e1_x1 __eevl_lap_e1_x1 0 1$/.test(l)));
  assert.equal(expandLaplaceSources('t\nR1 a 0 1\n.end\n').text, 't\nR1 a 0 1\n.end\n');
  // biproper H: output summed on a 1-ohm node; name collisions avoided
  const y = expandLaplaceSources('t\nV1 in 0 1\nE1 out 0 LAPLACE {v(in)} = {(s+2)/(s+1)}\nR__eevl_lap_e1_y out 0 1\n.end\n');
  assert.match(y.text, /^E1 out 0 __eevl_lap_e1_y 0 1$/m);
  assert.match(y.text, /^Rlap__eevl_e1_y __eevl_lap_e1_y 0 1$/m);
  assert.match(y.text, /^Glap__eevl_e1_d 0 __eevl_lap_e1_y in 0 1$/m);
  const clash = expandLaplaceSources('t\nV1 __eevl_lap_e1_x1 0 1\nE1 out 0 LAPLACE {v(__eevl_lap_e1_x1)} = {1/(s+1)}\n.end\n');
  assert.deepEqual(clash.sources[0].stateNodes, ['__eevl_lap_e1_x1_1']);
  // pure gain and zero
  assert.match(expandLaplaceSources('t\nE1 o 0 LAPLACE {v(a,b)} = {2.5}\n.end\n').text, /^E1 o 0 a b 2.5$/m);
  assert.match(expandLaplaceSources('t\nE1 o 0 LAPLACE {v(a)} = {0}\n.end\n').text, /^E1 o 0 a 0 0$/m);
});

test('LAPLACE in .param/.subckt expansion: parameters folded, nodes mapped, s reserved', () => {
  const text = 't\n.param fc=1k s=99\nV1 in 0 DC 1\nX1 in out lp\n.subckt lp a b\nE1 b 0 LAPLACE {v(a)} = {1/(1+s/(2*pi*fc))}\n.ends\nR1 out 0 1k\n.end\n';
  const e = expandNetlistText(text);
  assert.deepEqual(e.diagnostics.filter((d) => d.severity === 'error'), []);
  assert.match(e.text, /^E1_X1 out 0 LAPLACE \{v\(in\)\} = \{1\/\(1\+s\/\(2\*pi\*\(1000\)\)\)\}$/m);
  const op = run('op', text).result;
  assert.ok(Math.abs(op.nodeVoltages.out - 1) < 1e-12);
  const ac = run('ac', text.replace('DC 1', 'DC 1 AC 1').replace(/\.end\n$/, '.ac lin 1 1k 1k\n.end\n')).result;
  assert.ok(Math.abs(ac.magnitude.out[0] - Math.SQRT1_2) < 1e-12);
  const bad = expandNetlistText('t\nE1 b 0 LAPLACE {v(a)} = {1/(1+q*s)}\n.end\n');
  assert.equal(bad.diagnostics[0].code, 'laplace-transform');
});

test('DC: H(0) gain, input v(a,b), integrator singular unless a loop fixes its input', () => {
  const lp = run('op', net('DC 2', '3/(1+s/1k)', '')).result.nodeVoltages;
  assert.ok(Math.abs(lp.out - 6) < 1e-12);
  const d = run('op', 't\nV1 a 0 5\nV2 b 0 2\nE1 out 0 LAPLACE {v(a,b)} = {(s+4)/(s^2+3*s+2)}\nR1 out 0 1k\n.end\n').result.nodeVoltages;
  assert.ok(Math.abs(d.out - 3 * 2) < 1e-12);
  const der = run('op', net('DC 2', `s/(1+s/${W})`, '')).result.nodeVoltages;
  assert.ok(Math.abs(der.out) < 1e-12, 'filtered derivative: H(0) = 0');
  for (const kind of ['op', 'dc']) {
    assert.throws(() => run(kind, net('DC 1', '1/s', kind === 'dc' ? '.dc V1 0 1 0.5' : '')), (e) => e.code === 'LAPLACE_DC_SINGULAR' && e.sources[0] === 'E1' && /pole at s = 0/.test(e.message), kind);
  }
  // unity feedback around 10/s: the loop fixes v(r,out) = 0 at DC
  const loop = run('op', 't\nV1 r 0 DC 2\nE1 out 0 LAPLACE {v(r,out)} = {10/s}\nR1 out 0 1k\n.end\n').result.nodeVoltages;
  assert.ok(Math.abs(loop.out - 2) < 1e-12);
  const sweep = run('dc', 't\nV1 r 0 DC 2\nE1 out 0 LAPLACE {v(r,out)} = {10/(s*(s+3))}\nR1 out 0 1k\n.dc V1 -1 1 1\n.end\n').result;
  assert.deepEqual(Array.from(sweep.nodeVoltages.out).map((v) => Math.round(v * 1e12) / 1e12), [-1, 0, 1]);
  // with a diode (nonlinear Newton) the same rules hold
  const diode = 't\nV1 in 0 DC 1\nR0 in a 1k\nD1 a 0 dm\n.model dm D(IS=1e-14)\nE1 out 0 LAPLACE {v(a)} = {H}\nR1 out 0 1k\n.end\n';
  const nl = run('op', diode.replace('{H}', '{2/(1+s)}')).result.nodeVoltages;
  assert.ok(Math.abs(nl.out - 2 * nl.a) < 1e-9 && nl.a > 0.5 && nl.a < 0.7);
  assert.throws(() => run('op', diode.replace('{H}', '{1/s}')), (e) => e.code === 'LAPLACE_DC_SINGULAR');
});

test('AC: H(jω) exact against closed forms (magnitude and phase)', () => {
  const cases = [
    ['integrator', '1/s', (w) => [0, -1 / w]],
    ['lowpass 1', `1/(1+s/${W})`, (w) => { const d = 1 + (w / W) ** 2; return [1 / d, -(w / W) / d]; }],
    ['lowpass 2', `${W * W}/(s^2+${0.6 * W}*s+${W * W})`, (w) => { const re = W * W - w * w, im = 0.6 * W * w, d = re * re + im * im; return [W * W * re / d, -W * W * im / d]; }],
    ['filtered derivative', `s/(1+s/${W})`, (w) => { const d = 1 + (w / W) ** 2; return [w * w / W / d, w / d]; }],
    ['order 3', ORDER3, (w) => {
      const m = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
      const inv = (x) => { const d = x[0] * x[0] + x[1] * x[1]; return [x[0] / d, -x[1] / d]; };
      return m([K3, 0], m([zz, w], inv(m([p1, w], [b3 - w * w, a3 * w]))));
    }],
  ];
  for (const [name, H, ref] of cases) {
    const r = run('ac', net('DC 0 AC 1', H, '.ac dec 20 1 1meg')).result;
    let worst = 0, worstPhase = 0;
    r.frequencies.forEach((f, i) => {
      const w = 2 * Math.PI * f, [re, im] = ref(w), got = [r.phasors.out.re[i], r.phasors.out.im[i]];
      worst = Math.max(worst, Math.hypot(got[0] - re, got[1] - im) / Math.hypot(re, im));
      const ph = Math.atan2(im, re) * 180 / Math.PI;
      worstPhase = Math.max(worstPhase, Math.abs(((r.phaseDeg.out[i] - ph + 540) % 360) - 180));
    });
    assert.ok(worst < 1e-11, `${name}: relative phasor error ${worst}`);
    assert.ok(worstPhase < 1e-9, `${name}: phase error ${worstPhase} deg`);
    assert.equal(r.frequencies.length, 121);
  }
  // the derivative's magnitude: ω/√(1+(ω/ωf)²), +45° at ωf, saturates at ωf
  const d = run('ac', net('DC 0 AC 1', `s/(1+s/${W})`, '.ac lin 1 1k 1k')).result;
  assert.ok(Math.abs(d.magnitude.out[0] - W / Math.SQRT2) < 1e-9 * W && Math.abs(d.phaseDeg.out[0] - 45) < 1e-9);
});

test('transient: analytic responses with the default adaptive trapezoidal method (UIC: zero states)', () => {
  const cases = [
    ['integrator, step', '1/s', 'DC 1', '.tran 0.1m 10m UIC', (t) => t, 1e-12],
    ['integrator, sine', '1/s', 'SIN(0 1 1k)', '.tran 10u 3m UIC', (t) => (1 - Math.cos(W * t)) / W, 1e-3],
    ['lowpass 1, step', `1/(1+s/${W})`, 'PULSE(0 1 0 1n 1n 1 2)', '.tran 10u 3m UIC', (t) => 1 - Math.exp(-W * t), 1e-3],
    ['lowpass 2, step', `${W * W}/(s^2+${0.6 * W}*s+${W * W})`, 'DC 1', '.tran 10u 3m UIC', (t) => lp2Step(t), 1e-3],
    ['filtered derivative, ramp', `s/(1+s/${W})`, 'PWL(0 0 3m 3m)', '.tran 10u 3m UIC', (t) => 1 - Math.exp(-W * t), 1e-3],
    ['order 3, step', ORDER3, 'DC 1', '.tran 10u 4m UIC', order3Step, 1e-3],
  ];
  for (const [name, H, src, tran, f, tol] of cases) {
    const r = run('tran', net(src, H, tran)).result;
    assert.equal(r.converged, true, name);
    assert.equal(r.initial, 'uic');
    const e = maxErr(r, f);
    assert.ok(e.abs <= tol * e.scale, `${name}: max error ${e.abs} (scale ${e.scale})`);
  }
  // order 3 settles to its unit DC gain (the real pole at 500 Hz dominates: overshoot below 0.1 %)
  const r = run('tran', net('DC 1', ORDER3, '.tran 10u 20m UIC')).result;
  assert.ok(Math.abs(r.nodeVoltages.out.at(-1) - 1) < 1e-6 && maxErr(r, order3Step).abs < 1e-3);
});

test('transient: convergence with the fixed step (trapezoidal ~h², backward Euler ~h)', () => {
  const cases = [
    ['integrator, sine', '1/s', 'SIN(0 1 1k)', 3e-3, (t) => (1 - Math.cos(W * t)) / W],
    ['lowpass 2, step', `${W * W}/(s^2+${0.6 * W}*s+${W * W})`, 'DC 1', 3e-3, (t) => lp2Step(t)],
    ['filtered derivative, ramp', `s/(1+s/${W})`, 'PWL(0 0 3m 3m)', 3e-3, (t) => 1 - Math.exp(-W * t)],
    ['order 3, step', ORDER3, 'DC 1', 3e-3, order3Step],
  ];
  for (const [name, H, src, tstop, f] of cases) {
    for (const [method, order] of [['trap', 2], ['be', 1]]) {
      const errs = [10e-6, 5e-6, 2.5e-6].map((h) => maxErr(run('tran', net(src, H, `.tran ${h} ${tstop} UIC`), {fixedStep: true, method}).result, f).abs);
      const p1o = Math.log2(errs[0] / errs[1]), p2o = Math.log2(errs[1] / errs[2]);
      assert.ok(Math.abs(p1o - order) < 0.25 && Math.abs(p2o - order) < 0.25, `${name} ${method}: observed orders ${p1o.toFixed(3)}, ${p2o.toFixed(3)} (errors ${errs})`);
    }
  }
});

test('transient: initial state from the operating point, .ic on a state node, integrator without UIC', () => {
  // DC 1 from t = 0 with a DC operating point: the states start in equilibrium, the output stays at H(0)
  const r = run('tran', net('DC 1', `2/(1+s/${W})`, '.tran 10u 1m')).result;
  assert.equal(r.initial, 'dc-op');
  assert.ok(r.nodeVoltages.out.every((v) => Math.abs(v - 2) < 1e-12));
  assert.throws(() => run('tran', net('DC 1', '1/s', '.tran 10u 1m')), (e) => e.code === 'LAPLACE_DC_SINGULAR' && /UIC/.test(e.message));
  // .ic fixes the integrator state: y(t) = y0 + t
  const ic = run('tran', net('DC 1', '1/s', '.tran 0.1m 1m\n.ic V(__eevl_lap_e1_x1)=0.5')).result;
  assert.ok(ic.time.every((t, i) => Math.abs(ic.nodeVoltages.out[i] - (0.5 + t)) < 1e-12));
  // nonlinear transient (diode) with a LAPLACE low-pass
  const d = run('tran', 't\nV1 in 0 PULSE(0 1 0 1n 1n 1 2)\nR0 in a 1k\nD1 a 0 dm\n.model dm D(IS=1e-14)\nE1 out 0 LAPLACE {v(a)} = {1/(1+s/1k)}\nR1 out 0 1k\n.tran 0.1m 10m\n.end\n').result;
  assert.equal(d.converged, true);
  assert.ok(Math.abs(d.nodeVoltages.out.at(-1) - d.nodeVoltages.a.at(-1)) < 1e-3 * d.nodeVoltages.a.at(-1));
});

test('runCircuitAnalysis reports the realization metadata; .step re-realizes', () => {
  const r = run('op', net('DC 1', `1/(1+s/${W})`, ''));
  assert.equal(r.laplace.length, 1);
  assert.deepEqual([r.laplace[0].name, r.laplace[0].order, r.laplace[0].originPoles], ['E1', 1, 0]);
  assert.ok(Math.abs(r.laplace[0].omega0 - W) < 1e-9);
  const s = run('op', 't\n.param k=1\nV1 in 0 1\nE1 out 0 LAPLACE {v(in)} = {k/(1+s)}\nR1 out 0 1k\n.step param k list 1 2 3\n.end\n');
  assert.deepEqual(s.steps.runs.map((x) => Math.round(x.result.nodeVoltages.out * 1e12) / 1e12), [1, 2, 3]);
  assert.equal(run('op', 't\nV1 in 0 1\nR1 in 0 1\n.end\n').laplace, undefined);
});

test('integrator with initial output y0 (.ic on the state node): y = y0 + ∫u for step and sine, UIC or not, orders 2 and 1', () => {
  // for 1/s the realization is (1/ω0)·x' = u with ω0 = 1 and y = 1·x1 (C = [1], σ = 1): the state IS the output, x1 = y0
  const tf = parseLaplaceTransform('1/s');
  assert.equal(firstOrderInitialState(tf, -0.75), -0.75);
  assert.equal(firstOrderInitialState(tf, 0), 0);
  assert.throws(() => firstOrderInitialState(parseLaplaceTransform('s/(1+s)'), 1), RangeError);       // D ≠ 0
  assert.throws(() => firstOrderInitialState(parseLaplaceTransform('1/(s^2+1)'), 1), RangeError);     // order 2
  assert.throws(() => firstOrderInitialState(tf, NaN), RangeError);
  const y0 = -0.75, ic = `.ic V(__eevl_lap_e1_x1)=${y0}`;
  const cases = [
    ['step', 'DC 1', 1, (t) => y0 + t, 1e-12],
    ['sine', 'SIN(0 1 1k)', 3, (t) => y0 + (1 - Math.cos(W * t)) / W, 1e-3 / W],
  ];
  for (const [name, src, ms, f, tol] of cases) {
    for (const uic of [' UIC', '']) {
      const r = run('tran', net(src, '1/s', `.tran 10u ${ms}m${uic}\n${ic}`)).result;
      assert.equal(r.initial, uic ? 'uic' : 'dc-op');
      assert.ok(Math.abs(r.nodeVoltages.out[0] - y0) < 1e-15, `${name}${uic}: y(0) = ${r.nodeVoltages.out[0]}`);
      const e = maxErr(r, f).abs;
      assert.ok(e <= tol, `${name}${uic}: ${e}`);
    }
  }
  for (const [method, order] of [['trap', 2], ['be', 1]]) {
    const errs = [10e-6, 5e-6, 2.5e-6].map((h) => maxErr(run('tran', net('SIN(0 1 1k)', '1/s', `.tran ${h} 3m UIC\n${ic}`), {fixedStep: true, method}).result, cases[1][3]).abs);
    const o1 = Math.log2(errs[0] / errs[1]), o2 = Math.log2(errs[1] / errs[2]);
    assert.ok(Math.abs(o1 - order) < 0.25 && Math.abs(o2 - order) < 0.25, `${method}: orders ${o1}, ${o2} (${errs})`);
  }
  // UIC + .ic on a state node = IC= of the state capacitor (SPICE semantics); on any other node UIC + .ic is still refused
  const exp = expandLaplaceSources(net('DC 1', '1/s', ''));
  assert.deepEqual(exp.sources[0].stateCapacitors, ['Clap__eevl_e1_x1']);
  const moved = applyLaplaceStateIC(exp.text, exp.sources, {'__eevl_lap_e1_x1': 0.5, out: 1});
  assert.deepEqual(moved.ic, {out: 1});
  assert.match(moved.text, /^Clap__eevl_e1_x1 __eevl_lap_e1_x1 0 1 IC=0\.5$/m);
  assert.throws(() => run('tran', 't\nV1 in 0 1\nR1 in a 1k\nC1 a 0 1u\n.tran 10u 1m UIC\n.ic V(a)=0.5\n.end\n'), (e) => e.code === 'IC_CONFLICT');
  // y0 = 0 written explicitly is the same as no .ic with UIC
  const z = run('tran', net('DC 1', '1/s', '.tran 0.1m 1m UIC\n.ic V(__eevl_lap_e1_x1)=0')).result;
  assert.ok(z.time.every((t, i) => Math.abs(z.nodeVoltages.out[i] - t) < 1e-12));
});

/* ------------------------------------------------------------------ optional: ngspice */

function findNgspice() {
  const candidates = [process.env.NGSPICE, 'ngspice'].filter(Boolean);
  for (const c of candidates) { const r = spawnSync(c, ['-v'], {encoding: 'utf8'}); if (!r.error && /ngspice/i.test(r.stdout + r.stderr)) return c; }
  return null;
}
const NG = findNgspice();
const CM = process.env.NGSPICE_CODEMODELS && existsSync(process.env.NGSPICE_CODEMODELS) ? process.env.NGSPICE_CODEMODELS : null;
const ngRun = (dir, netlist) => {
  writeFileSync(join(dir, 'c.cir'), netlist);
  const r = spawnSync(NG, ['-b', 'c.cir'], {cwd: dir, encoding: 'utf8', timeout: 60000});
  assert.ok(existsSync(join(dir, 'o.txt')), `ngspice produced no output: ${(r.stdout + r.stderr).slice(-600)}`);
  const rows = readFileSync(join(dir, 'o.txt'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  rmSync(join(dir, 'o.txt'));
  return rows;
};
const interp = (t, y, x) => { let i = t.findIndex((v) => v >= x); if (i < 0) return y.at(-1); if (i === 0) return y[0]; const f = (x - t[i - 1]) / (t[i] - t[i - 1]); return y[i - 1] + f * (y[i] - y[i - 1]); };
const ctl = (analysis) => `.control\n${analysis}\nset numdgt=15\nwrdata o.txt v(out)\n.endc\n.end\n`;
// Physical realizations written by hand (no LAPLACE): RC, series RLC, CR high-pass x ωf, G into C, RLC + lag network.
const L2 = 10e-3, C2 = 1 / (W * W * L2), R2 = 0.6 * W * L2;
const Cl = 1e-6, Rl2 = 1 / (zz * Cl), Rl1 = 1 / (p1 * Cl) - Rl2, L3 = 10e-3, C3 = 1 / (b3 * L3), R3 = a3 * L3;
const NG_CASES = [
  {name: 'lowpass 1', H: `1/(1+s/${W})`, num: [1], den: [1 / W, 1], src: 'PULSE(0 1 0 1n 1n 1 2)', phys: `R1 in out 1k\nC1 out 0 ${1 / (W * 1000)}`},
  {name: 'lowpass 2', H: `${W * W}/(s^2+${0.6 * W}*s+${W * W})`, num: [W * W], den: [1, 0.6 * W, W * W], src: 'PULSE(0 1 0 1n 1n 1 2)', phys: `R1 in m ${R2}\nL1 m out ${L2}\nC1 out 0 ${C2}`},
  {name: 'filtered derivative', H: `s/(1+s/${W})`, num: [1, 0], den: [1 / W, 1], src: 'PWL(0 0 3m 3m)', phys: `C1 in hp ${1 / (W * 1000)}\nR1 hp 0 1k\nE2 out 0 hp 0 ${W}`},
  {name: 'integrator', H: '1/s', num: [1], den: [1, 0], src: 'SIN(0 1 1k)', phys: 'G1 0 out in 0 1\nC1 out 0 1\nRleak out 0 1e15'},
  {name: 'order 3', H: ORDER3, num: [K3, K3 * zz], den: [1, a3 + p1, b3 + a3 * p1, p1 * b3], src: 'PULSE(0 1 0 1n 1n 1 2)',
    phys: `R1 in m ${R3}\nL1 m q ${L3}\nC1 q 0 ${C3}\nE2 q2 0 q 0 1\nRa q2 out ${Rl1}\nRb out r ${Rl2}\nCb r 0 ${Cl}`},
];

test('ngspice: physical realizations (RC, RLC, CR, G-C, RLC + lag) agree with E … LAPLACE in AC and transient', {skip: NG ? false : 'ngspice not found (set NGSPICE)'}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-laplace-'));
  try {
    for (const c of NG_CASES) {
      const phys = `t\nV1 in 0 DC 0 AC 1\n${c.phys}\n${ctl('ac dec 10 10 100k')}`;
      const ac = ngRun(dir, phys), ev = run('ac', net('DC 0 AC 1', c.H, '.ac dec 10 10 100k')).result;
      assert.equal(ac.length, ev.frequencies.length);
      let worst = 0;
      ac.forEach(([f, re, im], i) => { assert.ok(Math.abs(f - ev.frequencies[i]) < 1e-9 * f); worst = Math.max(worst, Math.hypot(ev.phasors.out.re[i] - re, ev.phasors.out.im[i] - im) / Math.hypot(re, im)); });
      assert.ok(worst < 1e-9, `${c.name} AC vs ngspice physical: ${worst}`);
      const tr = ngRun(dir, `t\nV1 in 0 ${c.src}\n${c.phys}\n.options reltol=1e-6\n${ctl('tran 1u 3m 0 1u uic')}`);
      const et = run('tran', net(c.src, c.H, '.tran 1u 3m UIC'), {reltol: 1e-6}).result;
      const tt = tr.map((r) => r[0]), yy = tr.map((r) => r[1]);
      let te = 0, sc = 0;
      et.time.forEach((t, i) => { te = Math.max(te, Math.abs(et.nodeVoltages.out[i] - interp(tt, yy, t))); sc = Math.max(sc, Math.abs(et.nodeVoltages.out[i])); });
      assert.ok(te <= 1e-4 * sc, `${c.name} transient vs ngspice physical: ${te} (scale ${sc})`);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('ngspice XSPICE s_xfer: AC agrees to rounding; transient within the first-order error of s_xfer', {skip: NG && CM ? false : 'ngspice or analog.cm not found (set NGSPICE and NGSPICE_CODEMODELS)'}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-laplace-'));
  try {
    writeFileSync(join(dir, '.spiceinit'), `codemodel ${CM}\n`);
    for (const c of NG_CASES) {
      const model = `a1 in out filt\n.model filt s_xfer(gain=1 num_coeff=[${c.num.join(' ')}] den_coeff=[${c.den.join(' ')}] int_ic=[${Array(c.den.length - 1).fill(0).join(' ')}] denormalized_freq=1)\nR1 out 0 1k`;
      const ac = ngRun(dir, `t\nV1 in 0 DC 0 AC 1\n${model}\n${ctl('ac dec 10 10 100k')}`), ev = run('ac', net('DC 0 AC 1', c.H, '.ac dec 10 10 100k')).result;
      let worst = 0;
      ac.forEach(([, re, im], i) => { worst = Math.max(worst, Math.hypot(ev.phasors.out.re[i] - re, ev.phasors.out.im[i] - im) / Math.hypot(re, im)); });
      assert.ok(worst < 1e-12, `${c.name} AC vs s_xfer: ${worst}`);
      const tr = ngRun(dir, `t\nV1 in 0 ${c.src}\n${model}\n${ctl('tran 0.1u 3m 0 0.1u')}`);
      const et = run('tran', net(c.src, c.H, '.tran 1u 3m UIC'), {reltol: 1e-6}).result;
      const tt = tr.map((r) => r[0]), yy = tr.map((r) => r[1]);
      let te = 0, sc = 0;
      et.time.forEach((t, i) => { te = Math.max(te, Math.abs(et.nodeVoltages.out[i] - interp(tt, yy, t))); sc = Math.max(sc, Math.abs(et.nodeVoltages.out[i])); });
      assert.ok(te <= 1e-3 * sc, `${c.name} transient vs s_xfer: ${te} (scale ${sc})`);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
