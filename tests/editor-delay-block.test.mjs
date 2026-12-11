// Bloco Delay (math_delay) do EEVL Spice: cartão E … LAPLACE com H(s) racional — lag1 = 1/(1 + sT/ln 2) (atraso de porta:
// resposta monótona que cruza 50 % em t = T), pade1/pade2 = aproximações de Padé de e^{−sT}. Verificação: H(jω) exato no AC,
// respostas ao degrau e ao seno contra formas fechadas, ordem de convergência com passo fixo, regressão dos valores
// qualitativos do Padé com degrau (y(0+) ≈ −1 e ≈ +1 com mínimo −0,399), editor (`* @block`, Inspector, símbolo, locales),
// equivalência com o bloco `tf` do Fast Sim e, opcionalmente (NGSPICE), a realização exportada executada no ngspice-41.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, getDescriptor, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {blockCard, blockPorts, blockTransfer, blockTransferText, checkBlockParams, blockValueText, DELAY_DEFAULT_T, DELAY_FORMS}
  from '../assets/js/editor/domains/analog-blocks.js';
import {blockSymbol, blockHasArrows, BLOCK_SHAPES} from '../assets/js/editor/block-symbols.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {translateNetlist} from '../assets/js/circuits/netlist-dialect.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const reg = createRegistry([analogDomain]);
const run = (kind, netlist, options = {}) => runCircuitAnalysis({kind, netlist, options}).result;
const net = (src, form, T, tran) => ['delay', `V1 a 0 ${src}`, blockCard('math_delay', 'E1', ['o', 'a'], {T, form}), 'R1 o 0 1k', tran, '.end', ''].join('\n');
const maxErr = (r, f, from = 0) => r.time.reduce((m, t, i) => (t < from ? m : Math.max(m, Math.abs(r.nodeVoltages.o[i] - f(t)))), 0);
/** Closed-form unit-step responses (zero initial state). */
const STEP = {
  lag1: (T) => (t) => 1 - Math.exp(-t * Math.LN2 / T),
  pade1: (T) => (t) => 1 - 2 * Math.exp(-2 * t / T),
  // (1 − sT/2 + (sT)²/12)/(1 + sT/2 + (sT)²/12): poles (−3 ± j√3)/T; y = 1 − 4√3 e^{−3t/T} sin(√3 t/T)
  pade2: (T) => (t) => 1 - 4 * Math.sqrt(3) * Math.exp(-3 * t / T) * Math.sin(Math.sqrt(3) * t / T),
};
/** H(jω) in closed form. */
const H = {
  lag1: (T, w) => { const tau = T / Math.LN2, d = 1 + (w * tau) ** 2; return {re: 1 / d, im: -w * tau / d}; },
  pade1: (T, w) => { const x = w * T / 2, d = 1 + x * x; return {re: (1 - x * x) / d, im: -2 * x / d}; },
  pade2: (T, w) => {
    const a = 1 - (w * T) ** 2 / 12, b = w * T / 2, d = a * a + b * b;   // (a − jb)/(a + jb)
    return {re: (a * a - b * b) / d, im: -2 * a * b / d};
  },
};
function importText(text) {
  const r = parseNetlistText(text, {registry: reg});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  return {doc: fromJSON({format: FORMAT, ...r.state}, reg), diagnostics: r.diagnostics};
}

test('Delay: Math functions block, one input, LAPLACE card per form, DC gain 1, Inspector rules, value label', () => {
  const d = getDescriptor('math_delay');
  assert.equal(d.category, 'math');
  assert.deepEqual(Object.keys(d.parameterSchema), ['T', 'form']);
  assert.deepEqual([d.parameterSchema.T.unit, d.parameterSchema.T.default, d.parameterSchema.form.default], ['s', DELAY_DEFAULT_T, 'lag1']);
  assert.deepEqual([...d.parameterSchema.form.values], [...DELAY_FORMS]);
  assert.deepEqual([...d.solver.analyses], ['dc', 'ac', 'tran']);
  assert.deepEqual(blockPorts('math_delay').map((p) => p.id), ['out', 'in1']);
  const T = 1e-3;
  assert.deepEqual(blockTransfer('math_delay', {T, form: 'lag1'}), {num: [1], den: [T / Math.LN2, 1]});
  assert.deepEqual(blockTransfer('math_delay', {T, form: 'pade1'}), {num: [-T / 2, 1], den: [T / 2, 1]});
  assert.deepEqual(blockTransfer('math_delay', {T, form: 'pade2'}), {num: [T * T / 12, -T / 2, 1], den: [T * T / 12, T / 2, 1]});
  assert.equal(blockCard('math_delay', 'E1', ['o', 'i'], {T, form: 'lag1'}), `E1 o 0 LAPLACE {v(i)} = {(1)/(${T / Math.LN2}*s+1)}`);
  assert.equal(blockCard('math_delay', 'E1', ['o', 'i'], {T, form: 'pade1'}), 'E1 o 0 LAPLACE {v(i)} = {(-0.0005*s+1)/(0.0005*s+1)}');
  assert.equal(blockTransferText('math_delay', {T, form: 'pade2'}), `(${T * T / 12}*s^2-0.0005*s+1)/(${T * T / 12}*s^2+0.0005*s+1)`);
  for (const form of DELAY_FORMS) {
    const {num, den} = blockTransfer('math_delay', {T: 3e-7, form});
    assert.equal(num.at(-1) / den.at(-1), 1, form);   // DC gain 1
  }
  assert.equal(checkBlockParams('math_delay', {T: 1e-6, form: 'pade2'}), null);
  assert.equal(checkBlockParams('math_delay', {T: '2u', form: 'lag1'}), null);
  for (const T of [0, -1, 'x', '']) assert.equal(checkBlockParams('math_delay', {T, form: 'lag1'}).key, 'block.err.delayT', String(T));
  assert.equal(validateParams('math_delay', {T: 0, form: 'lag1'}).ok, false);
  assert.equal(validateParams('math_delay', {T: 1e-6, form: 'pade3'}).ok, false);
  assert.throws(() => blockTransfer('math_delay', {T: 1e-6, form: 'pade3'}), RangeError);
  assert.equal(blockValueText({type: 'math_delay', params: {T: 1e-6, form: 'lag1'}}, String), 'T=0.000001s');
  assert.equal(blockValueText({type: 'math_delay', params: {T: 1e-6, form: 'pade2'}}, String), 'Padé 2 T=0.000001s');
});

test('Delay symbol: rectangle with e^(−sT) and the direction arrows of the non-directional blocks; locales and Padé warning', () => {
  assert.ok(BLOCK_SHAPES.includes('delay'));
  assert.equal(blockHasArrows('delay'), true);
  const s = blockSymbol('delay', {inputs: 1});
  assert.deepEqual(s.bbox, {x: 0, y: -20, w: 60, h: 40});
  assert.deepEqual(s.elements.filter((e) => e.tag === 'text').map((e) => e.text), ['e⁻ˢᵀ']);
  assert.equal(s.elements.filter((e) => e.tag === 'path' && /^M-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+L-?[\d.]+ -?[\d.]+$/.test(e.attrs.d)).length, 1);   // the input arrowhead only (open)
  const L = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) {
    for (const k of ['type.math_delay', 'param.T', 'opt.form.lag1', 'opt.form.pade1', 'opt.form.pade2', 'block.err.delayT', 'inspector.delayLagHint', 'inspector.delayPadeHint']) {
      assert.equal(typeof L[lang][k], 'string', `${lang} ${k}`);
    }
    assert.match(L[lang]['inspector.delayPadeHint'], /−1/);   // the measured undershoot is stated
    assert.match(L[lang]['inspector.delayPadeHint'], /0[,.]40/);
  }
  assert.deepEqual(Object.keys(L['pt-BR']).sort(), Object.keys(L.en).sort());
  assert.deepEqual(Object.keys(L.es).sort(), Object.keys(L.en).sort());
});

test('AC: the realization gives H(jω) of each form exactly (|H| = 1 for Padé, phase −ωT at low frequency)', () => {
  const T = 1e-6;
  for (const form of DELAY_FORMS) {
    const r = run('ac', net('DC 0 AC 1', form, T, '.ac dec 10 1k 10meg'));
    r.frequencies.forEach((f, k) => {
      const w = 2 * Math.PI * f, want = H[form](T, w), got = {re: r.phasors.o.re[k], im: r.phasors.o.im[k]};
      assert.ok(Math.hypot(got.re - want.re, got.im - want.im) <= 1e-9, `${form} f=${f}: ${got.re}+j${got.im} != ${want.re}+j${want.im}`);
      if (form !== 'lag1') assert.ok(Math.abs(Math.hypot(got.re, got.im) - 1) <= 1e-9);   // all-pass
    });
    // at ωT = 0.01 the phase of Padé is −ωT within (ωT)^3 / 12 (order 1) or (ωT)^5 / 720 (order 2); lag1 has group delay T/ln 2
    const w = 0.01 / T, p = Math.atan2(H[form](T, w).im, H[form](T, w).re);
    if (form === 'pade1') assert.ok(Math.abs(p + 0.01) < 1e-6 / 12 * 1.01);
    if (form === 'pade2') assert.ok(Math.abs(p + 0.01) < 1e-10 / 720 * 1.01 + 1e-15);
    if (form === 'lag1') assert.ok(Math.abs(p + Math.atan(0.01 / Math.LN2)) < 1e-15 && Math.abs(p + 0.01 / Math.LN2) < (0.01 / Math.LN2) ** 3 / 3 * 1.01);
  }
});

test('step from zero state (UIC): closed forms; lag1 monotone and crossing 50 % at t = T; Padé undershoot and feedthrough (regression)', () => {
  const T = 1e-3;
  for (const form of DELAY_FORMS) {
    const r = run('tran', net('DC 1', form, T, '.tran 10u 6m UIC'), {reltol: 1e-6});
    const e = maxErr(r, STEP[form](T));
    assert.ok(e < 2e-4, `${form}: max error ${e}`);
  }
  // lag1: monotone, 50 % crossing at T (tpd 50 % -> 50 %)
  const lag = run('tran', net('PULSE(0 1 0 1n 1n 1 2)', 'lag1', T, '.tran 10u 6m'));
  const y = lag.nodeVoltages.o;
  assert.ok(y.every((v, i) => i === 0 || v >= y[i - 1] - 1e-12), 'lag1 is monotone');
  let c50 = null;
  for (let i = 1; i < y.length && c50 === null; i++) if (y[i - 1] < 0.5 && y[i] >= 0.5) c50 = lag.time[i - 1] + (0.5 - y[i - 1]) * (lag.time[i] - lag.time[i - 1]) / (y[i] - y[i - 1]);
  assert.ok(Math.abs(c50 - T) < 1e-3 * T, `50 % at ${c50}`);
  // Padé with an edge (step of 1 ns, T = 1 ms, the owner's measurement): order 1 jumps to about −1, order 2 to about +1 and dips to −0.399
  const p1 = run('tran', net('PULSE(0 1 0 1n 1n 1 2)', 'pade1', T, '.tran 10u 5m')).nodeVoltages.o;
  const p2r = run('tran', net('PULSE(0 1 0 1n 1n 1 2)', 'pade2', T, '.tran 10u 5m')), p2 = p2r.nodeVoltages.o;
  assert.ok(Math.min(...p1) < -0.99, `Padé 1 minimum ${Math.min(...p1)}`);
  const first = p2r.time.findIndex((t) => t > 2e-9);
  assert.ok(p2[first] > 0.9, `Padé 2 right after the edge ${p2[first]}`);
  const min2 = Math.min(...p2), analytic = 1 - 2 * Math.sqrt(3) * Math.exp(-Math.PI / (2 * Math.sqrt(3)));   // t* = πT/(6√3)
  assert.ok(Math.abs(analytic + 0.398715) < 1e-6);
  assert.ok(min2 < 0 && Math.abs(min2 - analytic) < 2e-3, `Padé 2 minimum ${min2} (analytic ${analytic})`);
  // a 0.5 threshold is crossed three times by Padé 2 (up, down, up): a false switching event for a logic input
  const crossings = p2.reduce((n, v, i) => n + (i > 0 && (p2[i - 1] - 0.5) * (v - 0.5) < 0 ? 1 : 0), 0);
  assert.ok(crossings >= 3, `${crossings} crossings`);
});

test('sine from the operating point (u(0) = 0): lag1 against the closed form; DC input: the output starts at the operating point', () => {
  const T = 1e-3, tau = T / Math.LN2, f = 500, w = 2 * Math.PI * f, wt = w * tau;
  const ref = (t) => (wt * Math.exp(-t / tau) + Math.sin(w * t) - wt * Math.cos(w * t)) / (1 + wt * wt);
  const r = run('tran', net(`SIN(0 1 ${f})`, 'lag1', T, '.tran 5u 8m'), {reltol: 1e-6});
  assert.ok(maxErr(r, ref) < 1e-4, String(maxErr(r, ref)));
  for (const form of DELAY_FORMS) {
    const s = run('tran', net(`SIN(0.7 0.2 ${f})`, form, T, '.tran 5u 1m'));
    assert.ok(Math.abs(s.nodeVoltages.o[0] - 0.7) < 1e-9, `${form}: y(0) = ${s.nodeVoltages.o[0]}`);
  }
  assert.ok(Math.abs(run('op', net('DC 0.7', 'pade2', T, '')).nodeVoltages.o - 0.7) < 1e-12);
});

test('convergence with the fixed step: trapezoidal ~h², backward Euler ~h (sine input, every form)', () => {
  const T = 1e-3, f = 200;
  // reference: the same circuit with a 0.1 µs trapezoidal step (its error, ~(0.1/5)² of the finest case, is negligible here)
  for (const form of DELAY_FORMS) {
    const fine = run('tran', net(`SIN(0 1 ${f})`, form, T, '.tran 0.1u 4m'), {fixedStep: true, method: 'trap'});
    const ref = (t) => { const i = Math.min(Math.round(t / 1e-7), fine.time.length - 1); return fine.nodeVoltages.o[i]; };
    for (const [method, order] of [['trap', 2], ['be', 1]]) {
      const errs = [20e-6, 10e-6, 5e-6].map((h) => maxErr(run('tran', net(`SIN(0 1 ${f})`, form, T, `.tran ${h} 4m`), {fixedStep: true, method}), ref));
      const o1 = Math.log2(errs[0] / errs[1]), o2 = Math.log2(errs[1] / errs[2]);
      assert.ok(Math.abs(o1 - order) < 0.25 && Math.abs(o2 - order) < 0.25, `${form} ${method}: orders ${o1.toFixed(3)} ${o2.toFixed(3)} (${errs})`);
    }
  }
});

test('editor: `* @block` round trip idempotent; a delay LAPLACE card without @block imports as Transfer Function (same H(s))', () => {
  const text = ['dl', 'V1 a 0 DC 1 AC 1', blockCard('math_delay', 'E1', ['o1', 'a'], {T: 2e-6, form: 'pade2'}), 'R1 o1 0 1k',
    blockCard('math_delay', 'E2', ['o2', 'a'], {T: 1e-9, form: 'lag1'}), 'R2 o2 0 1k',
    '* @block E1 math_delay T=0.000002 form=pade2', '* @block E2 math_delay T=1e-9 form=lag1', '.end', ''].join('\n');
  const {doc, diagnostics} = importText(text);
  assert.deepEqual(diagnostics.filter((d) => d.severity !== 'info'), []);
  assert.deepEqual(doc.getComponent('E1').params, {T: 2e-6, form: 'pade2'});
  assert.deepEqual(doc.getComponent('E2').params, {T: 1e-9, form: 'lag1'});
  const t1 = buildNetlist(doc, {layout: true}).text;
  assert.match(t1, /^\* @block E1 math_delay T=0\.000002 form=pade2$/m);
  assert.match(t1, /^\* @block E2 math_delay T=1e-9 form=lag1$/m);
  assert.equal(buildNetlist(importText(t1).doc, {layout: true}).text, t1);
  // without @block: the H(s) of the card, as a Transfer Function (never guessed as a Delay)
  const bare = importText(text.split('\n').filter((l) => !l.startsWith('* @block')).join('\n'));
  assert.equal(bare.doc.getComponent('E1').type, 'math_transfer_function');
  // a @block whose T does not match the card: warning, imported from H(s)
  const bad = parseNetlistText(text.replace('T=0.000002', 'T=0.000003'), {registry: reg});
  assert.ok(bad.diagnostics.some((d) => d.code === 'block-mismatch'));
  // drawn with commands: the card follows T and form
  const d2 = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(d2);
  const v = cs.addComponent({type: 'vgnd', position: {x: 0, y: 0}, params: {dc: 2}});
  const dl = cs.addComponent({type: 'math_delay', position: {x: 100, y: 0}});
  cs.addWire({from: {componentId: v, portId: 'p'}, to: {componentId: dl, portId: 'in1'}});
  const card = buildNetlist(d2).text.split('\n').find((l) => l.startsWith(dl + ' '));
  assert.match(card, new RegExp(`LAPLACE \\{v\\(\\S+\\)\\} = \\{\\(1\\)\\/\\(${String(DELAY_DEFAULT_T / Math.LN2).replace('.', '\\.')}\\*s\\+1\\)\\}$`));
  const out = card.split(' ')[1].toLowerCase();
  assert.ok(Math.abs(run('op', buildNetlist(d2).text).nodeVoltages[out] - 2) < 1e-12);
  cs.setParam(dl, 'form', 'pade1');
  assert.match(buildNetlist(d2).text, /= \{\(-5e-7\*s\+1\)\/\(5e-7\*s\+1\)\}/);
});

test('Fast Sim: the continuous `tf` block with the same num/den gives the same step response (ZOH: exact for a step)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-delayfs-'));
  let seq = 0;
  const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
  try {
    const T = 1e-3, C = (id, type, ports, params = {}) => ({id, type, ports, params});
    for (const form of DELAY_FORMS) {
      const {num, den} = blockTransfer('math_delay', {T, form});
      const fs = await runModel({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: [
        C('S', 'step', {y: 'u'}, {t0: 0, before: 0, after: 1}), C('F', 'tf', {u: 'u', y: 'y'}, {num: `[${num.join(' ')}]`, den: `[${den.join(' ')}]`}),
        C('P', 'probe', {u: 'y'}, {name: 'y'})]}, simulation: {tStop: 5e-3, dt: 1e-6, decimation: 1}}, {}, {loader});
      const ref = STEP[form](T);
      let e = 0;
      fs.t.forEach((t, i) => { if (t > 5e-6) e = Math.max(e, Math.abs(fs.signals.y[i] - ref(t))); });
      if (process.env.EEVL_REPORT) console.log('fastsim', form, e);
      assert.ok(e < 1e-9, `${form}: Fast Sim error ${e}`);   // ZOH discretization is exact for a step input (measured ~3e-13)
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

/* ---------------- optional: ngspice-41 ---------------- */
function findNgspice() {
  for (const bin of [process.env.NGSPICE, 'ngspice'].filter(Boolean)) {
    const r = spawnSync(bin, ['-v'], {encoding: 'utf8', timeout: 10000});
    if (!r.error && /ngspice/i.test(`${r.stdout}${r.stderr}`)) return bin;
  }
  return null;
}
test('optional: the exported realization of every form runs in ngspice (step with UIC and AC) and matches the EEVL', (t) => {
  const ng = findNgspice();
  if (!ng) { t.skip('ngspice not found (set NGSPICE=/path/to/ngspice)'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ng-delay-'));
  try {
    const T = 1e-3;
    for (const form of DELAY_FORMS) {
      const body = ['delay', 'V1 a 0 DC 1 AC 1', blockCard('math_delay', 'E1', ['o', 'a'], {T, form}), 'R1 o 0 1k'];
      const tx = translateNetlist([...body, '.options reltol=1e-6', '.control', 'tran 5u 5m 0 5u uic', 'set numdgt=15', 'wrdata o.txt v(o)', 'ac lin 3 100 1k',
        'print vr(o) vi(o)', '.endc', '.end'].join('\n'), 'ngspice');
      assert.equal(tx.ok, true, JSON.stringify(tx.diagnostics));
      writeFileSync(join(dir, 'c.cir'), tx.text, 'utf8');
      const out = spawnSync(ng, ['-b', 'c.cir'], {cwd: dir, encoding: 'utf8', timeout: 60000}), s = `${out.stdout}${out.stderr}`;
      const rows = readFileSync(join(dir, 'o.txt'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
      const ref = STEP[form](T);
      const e = rows.reduce((m, [tt, v]) => Math.max(m, Math.abs(v - ref(tt))), 0);
      if (process.env.EEVL_REPORT) console.log('ngspice step', form, e);
      assert.ok(e < 2e-3, `${form}: ngspice step error ${e}`);   // trapezoidal with a 5 µs maximum step
      const vr = [...s.matchAll(/^\d+\s+\S+\s+(\S+)\s+(\S+)\s*$/gm)];
      const ev = run('ac', [...body, '.ac lin 3 100 1k', '.end', ''].join('\n'));
      assert.ok(vr.length >= 3, s.slice(-800));
      vr.slice(0, 3).forEach((m, k) => {
        assert.ok(Math.abs(Number(m[1]) - ev.phasors.o.re[k]) < 1e-9 && Math.abs(Number(m[2]) - ev.phasors.o.im[k]) < 1e-9, `${form} ac ${k}: ${m[1]} ${m[2]}`);
      });
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
