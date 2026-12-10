// Exportação da fonte E … LAPLACE por dialeto (assets/js/circuits/netlist-dialect.js, docs/SPICE-DIALECTS.md).
// Parte determinística: forma emitida por dialeto, H(s) canônica equivalente à original, diagnósticos, cartão inválido mantido.
// Parte opcional (NGSPICE=/caminho/ngspice): a netlist traduzida para o ngspice (realização linear) é simulada no ngspice
// e comparada com o EEVL em AC e transiente (UIC).
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {translateNetlist, translateLaplaceCard} from '../assets/js/circuits/netlist-dialect.js';
import {parseLaplaceTransform} from '../assets/js/circuits/laplace-source.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const codes = (r) => r.diagnostics.map((d) => d.code);
const CARD = 'E1 out 0 LAPLACE {v(in,b)} = {(2*s-1)/(s^2+3*s+2)}';

test('LAPLACE export: native syntax for PSpice/LTspice, linear realization for ngspice/Xyce, identity for EEVL', () => {
  const e = translateLaplaceCard(CARD, 'eevl');
  assert.deepEqual([e.ok, e.lines, codes(e)], [true, [CARD], []]);
  const p = translateLaplaceCard(CARD, 'pspice');
  assert.deepEqual(p.lines, ['E1 out 0 LAPLACE {V(in,b)} = {(2*s+(-1))/(s*s+3*s+2)}']);
  assert.deepEqual(codes(p), ['dialect-unverified', 'laplace-canonical']);
  const l = translateLaplaceCard('E2 o 0 LAPLACE {v(a)} = {1/(1+s/1k)}', 'ltspice');
  assert.deepEqual(l.lines, ['E2 o 0 a 0 Laplace=(1000)/(s+1000)']);
  for (const d of ['ngspice', 'xyce']) {
    const r = translateLaplaceCard(CARD, d);
    assert.equal(r.ok, true);
    assert.match(r.lines[0], /^\* EEVL LAPLACE E1: /);
    assert.equal(r.lines[1], 'E1 out 0 __eevl_lap_e1_y 0 1');
    assert.ok(r.lines.slice(2).every((x) => /^(Clap|Glap|Rlap)__eevl_e1_\S+ /.test(x)));
    assert.ok(r.lines.every((x) => /^[\x20-\x7e]*$/.test(x)), 'ASCII only');
    assert.ok(codes(r).includes('laplace-realized'));
    assert.equal(codes(r).includes('dialect-unverified'), d === 'xyce');
  }
  assert.ok(codes(translateLaplaceCard('E3 o 0 LAPLACE {v(a)} = {1/s}', 'ngspice')).includes('laplace-dc-singular'));
  // the canonical H(s) is the same transfer function
  for (const h of ['(2*s-1)/(s^2+3*s+2)', '1/(1+s/1k)', 's/(1+s/6283.185307179586)', '1/s', '-3']) {
    const a = parseLaplaceTransform(h);
    const line = translateLaplaceCard(`E1 o 0 LAPLACE {v(a)} = {${h}}`, 'pspice').lines[0];
    const b = parseLaplaceTransform(/= \{(.*)\}$/.exec(line)[1]);
    assert.deepEqual([b.num.length, b.den.length], [a.num.length, a.den.length], h);
    [...a.num, ...a.den].forEach((v, i) => assert.ok(Math.abs([...b.num, ...b.den][i] - v) <= 1e-15 * Math.max(1, Math.abs(v)), h));
  }
});

test('translateNetlist: LAPLACE lines replaced, names stay unique, invalid card kept with an error', () => {
  const text = 't\nV1 in 0 1\nV2 __eevl_lap_e1_x1 0 1\n' + CARD + '\nR1 out 0 1\n.end\n';
  const r = translateNetlist(text, 'ngspice');
  assert.equal(r.ok, true);
  assert.ok(r.text.includes('__eevl_lap_e1_x1_1'), 'state node renamed away from the existing node');
  assert.ok(!/LAPLACE \{/.test(r.text.split('\n').filter((x) => !x.startsWith('*')).join('\n')));
  const bad = translateNetlist('t\nE1 o 0 LAPLACE {v(a)} = {s^2/(s+1)}\n.end\n', 'pspice');
  assert.equal(bad.ok, false);
  assert.ok(codes(bad).includes('laplace-improper'));
  assert.ok(bad.text.includes('{s^2/(s+1)}'));
  assert.equal(translateNetlist(text, 'eevl').text, text);
});

const Y0 = -0.75;
const Y0_NET = (src, tail = '') => `t\nV1 in 0 ${src}\nE1 out 0 LAPLACE {v(in)} = {1/s}\nR1 out 0 1k\n.ic V(__eevl_lap_e1_x1)=${Y0}\n${tail}.end\n`;

test('LAPLACE initial state (.ic on a state node, Integrator y0): IC= + .ic for ngspice/Xyce, comment and warning for LTspice/PSpice', () => {
  const text = Y0_NET('DC 1', '.ic V(out)=1\n');
  for (const d of ['ngspice', 'xyce']) {
    const r = translateNetlist(text, d);
    assert.equal(r.ok, true);
    assert.match(r.text, /^Clap__eevl_e1_x1 __eevl_lap_e1_x1 0 1 IC=-0\.75$/m);   // used with UIC
    assert.match(r.text, /^\.ic V\(__eevl_lap_e1_x1\)=-0\.75$/m);                  // holds the node in the operating point without UIC
    assert.ok(!r.text.includes('__eevl_lap_e1_x1_1'), 'the .ic reference does not push the state node to another name');
    assert.ok(codes(r).includes('laplace-initial-state'));
  }
  for (const d of ['ltspice', 'pspice']) {
    const r = translateNetlist(text, d);
    assert.equal(r.ok, true);
    assert.doesNotMatch(r.text, /^\.ic .*__eevl_lap/m);
    assert.match(r.text, /^\* EEVL: V\(__eevl_lap_e1_x1\)=-0\.75 \(initial state of LAPLACE source E1; Integrator: output at t = 0\) not translated/m);
    assert.match(r.text, /^\.ic V\(out\)=1$/m);   // the other entries stay
    assert.ok(r.diagnostics.some((x) => x.code === 'laplace-initial-state' && x.severity === 'warning'));
    assert.ok(codes(r).includes('dialect-unverified'));
  }
  assert.equal(translateNetlist(text, 'eevl').text, text);
  // without .ic nothing changes in the realization
  assert.doesNotMatch(translateNetlist('t\nV1 in 0 1\nE1 out 0 LAPLACE {v(in)} = {1/s}\n.end\n', 'ngspice').text, /IC=/);
});

function findNgspice() {
  for (const c of [process.env.NGSPICE, 'ngspice'].filter(Boolean)) { const r = spawnSync(c, ['-v'], {encoding: 'utf8'}); if (!r.error && /ngspice/i.test(r.stdout + r.stderr)) return c; }
  return null;
}
const NG = findNgspice();

test('ngspice-41 runs the exported realization and agrees with the EEVL in AC and transient', {skip: NG ? false : 'ngspice not found (set NGSPICE)'}, () => {
  const W = 2 * Math.PI * 1e3;
  const cases = [
    ['lowpass 2', `${W * W}/(s^2+${0.6 * W}*s+${W * W})`, 'v(in)'],
    ['filtered derivative', `s/(1+s/${W})`, 'v(in)'],
    ['order 2 with zero, differential input', '(2*s-1000)/(s^2+3000*s+2e6)', 'v(in,b)'],
    ['integrator', '1/s', 'v(in)'],
  ];
  const dir = mkdtempSync(join(tmpdir(), 'eevl-lapdial-'));
  const ng = (netlist) => {
    writeFileSync(join(dir, 'c.cir'), netlist);
    const r = spawnSync(NG, ['-b', 'c.cir'], {cwd: dir, encoding: 'utf8', timeout: 60000});
    assert.ok(existsSync(join(dir, 'o.txt')), (r.stdout + r.stderr).slice(-600));
    const rows = readFileSync(join(dir, 'o.txt'), 'utf8').trim().split('\n').map((x) => x.trim().split(/\s+/).map(Number));
    rmSync(join(dir, 'o.txt'));
    return rows;
  };
  const ctl = (a) => `.control\n${a}\nset numdgt=15\nwrdata o.txt v(out)\n.endc\n.end\n`;
  try {
    for (const [name, H, input] of cases) {
      const base = (src) => `t\nV1 in 0 ${src}\nV2 b 0 DC 0.25\nR2 b 0 1k\nE1 out 0 LAPLACE {${input}} = {${H}}\nR1 out 0 1k\n`;
      const tr = translateNetlist(base('DC 0 AC 1') + '.end\n', 'ngspice');
      assert.equal(tr.ok, true, JSON.stringify(tr.diagnostics));
      const ac = ng(tr.text.replace(/\.end\n?$/, ctl('ac dec 10 10 100k')));
      const ev = runCircuitAnalysis({kind: 'ac', netlist: base('DC 0 AC 1') + '.ac dec 10 10 100k\n.end\n'}).result;
      let worst = 0;
      ac.forEach(([f, re, im], i) => { assert.ok(Math.abs(f - ev.frequencies[i]) < 1e-9 * f); worst = Math.max(worst, Math.hypot(ev.phasors.out.re[i] - re, ev.phasors.out.im[i] - im) / Math.hypot(re, im)); });
      assert.ok(worst < 1e-9, `${name} AC: ${worst}`);
      const src = 'SIN(0 1 1k)';
      const tt = translateNetlist(base(src) + '.end\n', 'ngspice').text.replace(/\.end\n?$/, `.options reltol=1e-6\n${ctl('tran 1u 3m 0 1u uic')}`);
      const rows = ng(tt), et = runCircuitAnalysis({kind: 'tran', netlist: base(src) + '.tran 1u 3m UIC\n.end\n', options: {reltol: 1e-6}}).result;
      const t = rows.map((x) => x[0]), y = rows.map((x) => x[1]);
      const at = (x) => { let i = t.findIndex((v) => v >= x); if (i <= 0) return y[Math.max(i, 0)]; const f = (x - t[i - 1]) / (t[i] - t[i - 1]); return y[i - 1] + f * (y[i] - y[i - 1]); };
      let te = 0, sc = 0;
      et.time.forEach((x, i) => { te = Math.max(te, Math.abs(et.nodeVoltages.out[i] - at(x))); sc = Math.max(sc, Math.abs(et.nodeVoltages.out[i])); });
      assert.ok(te <= 1e-4 * sc, `${name} transient: ${te} (scale ${sc})`);
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('ngspice-41 runs the exported integrator with initial output y0: .ic with and without UIC, IC= with UIC (y = y0 + ∫u)', {skip: NG ? false : 'ngspice not found (set NGSPICE)'}, () => {
  const W = 2 * Math.PI * 1e3, ref = (t) => Y0 + (1 - Math.cos(W * t)) / W;
  const dir = mkdtempSync(join(tmpdir(), 'eevl-lapy0-'));
  const ng = (netlist) => {
    writeFileSync(join(dir, 'c.cir'), netlist);
    const r = spawnSync(NG, ['-b', 'c.cir'], {cwd: dir, encoding: 'utf8', timeout: 60000});
    assert.ok(existsSync(join(dir, 'o.txt')), (r.stdout + r.stderr).slice(-600));
    const rows = readFileSync(join(dir, 'o.txt'), 'utf8').trim().split('\n').map((x) => x.trim().split(/\s+/).map(Number));
    rmSync(join(dir, 'o.txt'));
    return rows;
  };
  const ctl = (a) => `.options reltol=1e-6\n.control\n${a}\nset numdgt=15\nwrdata o.txt v(out)\n.endc\n.end\n`;
  const err = (rows) => Math.max(...rows.map(([t, y]) => Math.abs(y - ref(t))));
  try {
    const exported = translateNetlist(Y0_NET('SIN(0 1 1k)'), 'ngspice').text;
    const withUic = ng(exported.replace(/\.end\n?$/, ctl('tran 1u 3m 0 1u uic')));
    const noUic = ng(exported.replace(/\.end\n?$/, ctl('tran 1u 3m 0 1u')));
    const capOnly = exported.replace(/^\.ic .*$/m, '*');                     // IC= on the state capacitor only
    const capUic = ng(capOnly.replace(/\.end\n?$/, ctl('tran 1u 3m 0 1u uic')));
    const capNoUic = ng(capOnly.replace(/\.end\n?$/, ctl('tran 1u 3m 0 1u')));
    const scale = 1 / W;
    for (const [name, rows] of [['.ic + IC=, uic', withUic], ['.ic + IC=, no uic', noUic], ['IC= only, uic', capUic]]) assert.ok(err(rows) <= 1e-4 * scale, `${name}: ${err(rows)}`);
    // IC= without UIC is ignored (SPICE): the operating point of the open-loop integrator is not y0
    assert.ok(Math.abs(capNoUic[0][1] - Y0) > 0.1, `IC= without uic: y(0) = ${capNoUic[0][1]}`);
    // the EEVL transient of the original netlist (UIC) agrees with the same closed form
    const ev = runCircuitAnalysis({kind: 'tran', netlist: Y0_NET('SIN(0 1 1k)', '.tran 1u 3m UIC\n'), options: {reltol: 1e-6}}).result;
    assert.ok(Math.max(...ev.time.map((t, i) => Math.abs(ev.nodeVoltages.out[i] - ref(t)))) <= 1e-4 * scale);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
