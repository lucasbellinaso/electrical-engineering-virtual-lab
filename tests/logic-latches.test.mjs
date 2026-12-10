// Latch SR, latch D e flip-flop D mestre-escravo montados com portas comportamentais suavizadas (vs > 0) e um bloco Delay lag1
// por porta (exemplos logic-sr-latch e logic-d-flipflop do editor). É uma APROXIMAÇÃO ANALÓGICA: tensões contínuas, atraso de
// 1ª ordem e Newton/transiente do EEVL; não é lógica digital por eventos (motor híbrido do ROADMAP). Verificação: estados e
// instantes de comutação contra o cálculo à mão (cada porta atrasa tpd = T = 1 µs no cruzamento de 50 %), .nodeset para o estado
// inicial, comportamento documentado de S = R = 1 e da liberação simultânea (metaestabilidade), sensibilidade a passo e reltol
// (medida) e, opcionalmente (NGSPICE=/caminho/ngspice), o mesmo transiente exportado e executado no ngspice-41.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {translateNetlist} from '../assets/js/circuits/netlist-dialect.js';
import {blockCard} from '../assets/js/editor/domains/analog-blocks.js';
import {EXAMPLES} from '../experiments/circuit-editor/examples.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';

const HI = 5, TPD = 1e-6;
const run = (netlist, options = {}) => runCircuitAnalysis({kind: 'tran', netlist, options}).result;
const SR_TEXT = EXAMPLES.find((e) => e.id === 'logic-sr-latch').text;
const DFF_TEXT = EXAMPLES.find((e) => e.id === 'logic-d-flipflop').text;
/** Instants where node n crosses `level` (linear interpolation), with the direction. */
const crossings = (r, n, level = HI / 2) => {
  const y = r.nodeVoltages[n], out = [];
  for (let i = 1; i < y.length; i++) if ((y[i - 1] - level) * (y[i] - level) < 0) out.push({t: r.time[i - 1] + (level - y[i - 1]) * (r.time[i] - r.time[i - 1]) / (y[i] - y[i - 1]), up: y[i] > y[i - 1]});
  return out;
};
const at = (r, n, t) => { const i = r.time.findIndex((x) => x >= t); return r.nodeVoltages[n][i]; };
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} != ${want} ± ${tol}`);

test('the examples parse in the editor as smooth gates and lag1 Delay blocks (no generic sources, no warnings)', () => {
  for (const [text, gates] of [[SR_TEXT, 2], [DFF_TEXT, 11]]) {
    const r = parseNetlistText(text);
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.deepEqual(r.diagnostics.filter((d) => d.severity !== 'info'), []);
    const types = r.state.components.map((c) => c.type);
    assert.equal(types.filter((t) => t === 'math_delay').length, gates);
    assert.equal(types.filter((t) => t.startsWith('logic_')).length, gates);
    assert.ok(!types.includes('behavioral_source'));
    assert.ok(r.state.components.filter((c) => c.type.startsWith('logic_')).every((c) => c.params.vs === 0.1 && c.params.high === HI));
  }
});

test('(a) SR latch of two NOR gates: set, hold, reset, hold, S = R = 1, release; switching instants = 2·tpd and 1·tpd after the input', () => {
  const r = run(SR_TEXT);
  assert.equal(r.converged, true);
  const v = (t) => [at(r, 'q', t), at(r, 'qb', t)];
  // .nodeset V(q)=0 V(qb)=5: the operating point at t = 0 is the reset state (S = R = 0 is bistable)
  near(r.nodeVoltages.q[0], 0, 1e-6, 'q(0)'); near(r.nodeVoltages.qb[0], HI, 1e-6, 'qb(0)');
  const states = [[5e-6, 0, HI], [30e-6, HI, 0], [50e-6, 0, HI], [99e-6, 0, HI]];   // hold, after set, after reset, after the S = R release
  for (const [t, q, qb] of states) { const [a, b] = v(t); near(a, q, 1e-3 * HI, `q(${t})`); near(b, qb, 1e-3 * HI, `qb(${t})`); }
  // S = R = 1 (60–70 µs): both NOR outputs low (Q = Q̄ = 0, not complementary: the forbidden input of the NOR latch)
  const [q65, qb65] = v(68e-6);
  assert.ok(q65 < 0.01 * HI && qb65 < 0.01 * HI, `S = R = 1: ${q65} ${qb65}`);
  // switching instants (50 %): S rises at 10.05 µs -> Q̄ falls one tpd later, Q rises two tpd later; R at 35.05 µs -> Q falls one tpd later
  const q = crossings(r, 'q'), qb = crossings(r, 'qb');
  assert.deepEqual(q.map((c) => c.up), [true, false]);
  near(q[0].t, 10.05e-6 + 2 * TPD, 0.01 * TPD, 'Q rises'); near(q[1].t, 35.05e-6 + TPD, 0.01 * TPD, 'Q falls');
  near(qb[0].t, 10.05e-6 + TPD, 0.01 * TPD, 'Q̄ falls'); near(qb[1].t, 35.05e-6 + 2 * TPD, 0.01 * TPD, 'Q̄ rises');
  // release of S = R = 1 at 70.05 µs: Q̄ wins (it was the high output before, its residual after 10 µs ≈ 5·e^(−10 µs/τ) is larger);
  // both outputs start rising, so the race takes longer than one tpd (measured 1.08·tpd)
  assert.equal(qb.length, 4); assert.equal(qb[3].up, true); near(qb[3].t, 70.05e-6 + 1.08 * TPD, 0.02 * TPD, 'Q̄ after the release');
});

test('(a) SR latch: initial state by .nodeset (both states), metastable symmetric release decided by rounding, step and reltol (measured)', () => {
  const set = run(SR_TEXT.replace('.nodeset V(q)=0 V(qb)=5', '.nodeset V(q)=5 V(qb)=0'));
  near(set.nodeVoltages.q[0], HI, 1e-6, 'q(0) set'); near(at(set, 'q', 9e-6), HI, 1e-3, 'q holds before the set pulse');
  // S and R high from t = 0 and released together at 10 µs: the circuit is exactly symmetric, both outputs rise together to the
  // metastable point 2.5 V (measured at 12 µs) and the tie is broken by rounding, not by the circuit (measured: Q̄ wins)
  const sym = run(SR_TEXT.replace(/VS s 0 PWL\([^)]*\)/, 'VS s 0 PWL(0 5 10u 5 10.1u 0)').replace(/VR r 0 PWL\([^)]*\)/, 'VR r 0 PWL(0 5 10u 5 10.1u 0)').replace(/\.nodeset.*\n/, ''));
  near(at(sym, 'q', 12e-6), HI / 2, 0.01, 'q at the metastable point'); near(at(sym, 'qb', 12e-6), HI / 2, 0.01, 'qb at the metastable point');
  assert.ok(Math.abs(at(sym, 'q', 99e-6) - at(sym, 'qb', 99e-6)) > 0.99 * HI, 'resolved to one state');
  // time step: tstep 0.02 µs and 0.1 µs agree within 0.1 % of tpd; tstep 1 µs (= tpd) moves the instants by about 5 % of tpd
  const fine = crossings(run(SR_TEXT.replace('.tran 0.1u', '.tran 0.02u')), 'q'), base = crossings(run(SR_TEXT), 'q'), coarse = crossings(run(SR_TEXT.replace('.tran 0.1u', '.tran 1u')), 'q');
  fine.forEach((c, i) => near(c.t, base[i].t, 1e-3 * TPD, `tstep 0.02u vs 0.1u #${i}`));
  coarse.forEach((c, i) => assert.ok(Math.abs(c.t - base[i].t) < 0.1 * TPD, `tstep 1u #${i}: ${c.t}`));
  // reltol 1e-4 keeps the instants within 0.1 % of tpd; reltol 1e-2 fails with timestep-too-small at the S = R release (measured)
  crossings(run(SR_TEXT, {reltol: 1e-4}), 'q').forEach((c, i) => near(c.t, base[i].t, 1e-3 * TPD, `reltol 1e-4 #${i}`));
  const loose = run(SR_TEXT, {reltol: 1e-2});
  assert.equal(loose.converged, false); assert.equal(loose.reason, 'timestep-too-small'); assert.ok(loose.time.at(-1) > 70e-6 && loose.time.at(-1) < 75e-6);
  // the same latch with hard gates (vs = 0): the transient also runs (the lag1 states carry the dynamics) and switches within 0.5 % of tpd
  const hard = SR_TEXT.replace(/ vs=0\.1/g, '').replace(/VALUE=\{[^}]*v\(r\)[^}]*\}/, 'VALUE={if((v(r)>2.5)|(v(qb)>2.5),0,5)}').replace(/VALUE=\{[^}]*v\(s\)[^}]*\}/, 'VALUE={if((v(s)>2.5)|(v(q)>2.5),0,5)}');
  assert.equal(parseNetlistText(hard).diagnostics.filter((d) => d.code === 'block-mismatch').length, 0);
  crossings(run(hard), 'q').forEach((c, i) => near(c.t, base[i].t, 5e-3 * TPD, `hard gates #${i}`));
});

/** Gated D latch: SR (two NOR) + steering AND gates + NOT, each gate followed by a lag1 Delay (tpd = 1 µs). */
function dLatchText(vs = 0.1) {
  let k = 0;
  const lines = ['D latch', 'VEN en 0 PWL(0 0 20u 0 20.1u 5 60u 5 60.1u 0)', 'VD d 0 PWL(0 0 30u 0 30.1u 5 40u 5 40.1u 0 50u 0 50.1u 5 80u 5 80.1u 0)'];
  const gate = (type, out, ins) => {
    const g = `E${++k}`, dl = `E${++k}`, p = type === 'logic_not' ? {high: HI, low: 0, vs} : {inputs: ins.length, high: HI, low: 0, vs};
    lines.push(blockCard(type, g, [out + '_g', ...ins], p), blockCard('math_delay', dl, [out, out + '_g'], {T: TPD, form: 'lag1'}));
  };
  gate('logic_not', 'dn', ['d']); gate('logic_and', 'sx', ['d', 'en']); gate('logic_and', 'rx', ['dn', 'en']);
  gate('logic_nor', 'q', ['rx', 'qb']); gate('logic_nor', 'qb', ['sx', 'q']);
  return [...lines, '.nodeset V(q)=0 V(qb)=5 V(q_g)=0 V(qb_g)=5', '.tran 0.1u 100u', '.end', ''].join('\n');
}

test('(b) D latch: transparent while EN = 1 (Q follows D after 3·tpd), opaque while EN = 0 (D changes ignored)', () => {
  const r = run(dLatchText());
  assert.equal(r.converged, true);
  const q = crossings(r, 'q');
  // EN = 1 from 20.05 to 60.05 µs; D: 0 -> 1 at 30.05, 1 -> 0 at 40.05, 0 -> 1 at 50.05 (all while transparent); 1 -> 0 at 80.05 (opaque)
  assert.deepEqual(q.map((c) => c.up), [true, false, true]);
  // three gates in series: each adds tpd at 50 %, plus the finite slopes of the lag1 edges seen by the next smooth gate (≤ 5 % of tpd measured)
  near(q[0].t, 30.05e-6 + 3 * TPD, 0.05 * TPD, 'Q rises (AND, NOR Q̄, NOR Q)');
  near(q[1].t, 40.05e-6 + 3 * TPD, 0.05 * TPD, 'Q falls (NOT D, AND R, NOR Q)');
  near(q[2].t, 50.05e-6 + 3 * TPD, 0.05 * TPD, 'Q rises again');
  near(at(r, 'q', 15e-6), 0, 1e-3, 'opaque before EN (D = 0, Q = 0 from .nodeset)');
  near(at(r, 'q', 99e-6), HI, 1e-3, 'holds 1 after EN falls, D falling at 80 µs ignored');
  near(at(r, 'qb', 99e-6), 0, 1e-3, 'Q̄ complementary');
});

test('(c) master-slave D flip-flop: captures D at the rising clock edge, output stable in the rest of the period', () => {
  const r = run(DFF_TEXT);
  assert.equal(r.converged, true);
  // clock: rising edges (50 %) at 20.05, 60.05, 100.05, 140.05, 180.05, 220.05 µs; D: 1 from 30.05 to 110.05 µs and a pulse 135.05–145.05 µs
  const q = crossings(r, 'q'), qm = crossings(r, 'qm');
  // Q changes only after the edges at 60 µs (D = 1: slave AND, NOR Q̄, NOR Q -> 3·tpd) and 180 µs (D = 0: slave AND, NOR Q -> 2·tpd)
  assert.deepEqual(q.map((c) => c.up), [true, false]);
  near(q[0].t, 60.05e-6 + 3 * TPD, 0.05 * TPD, 'Q rises after the edge at 60 µs');
  near(q[1].t, 180.05e-6 + 2 * TPD, 0.05 * TPD, 'Q falls after the edge at 180 µs');
  // the D pulse that spans the edge at 140 µs is captured as 1 (Q stays 1); D falling at 145 µs (clock high) is not seen until 180 µs
  for (const [t, want] of [[10e-6, 0], [50e-6, 0], [90e-6, HI], [130e-6, HI], [150e-6, HI], [170e-6, HI], [200e-6, 0], [239e-6, 0]]) near(at(r, 'q', t), want, 1e-2, `Q(${t})`);
  // master: transparent while the clock is low (it follows D after NOT clock + AND + 2 NOR), holds while it is high
  assert.deepEqual(qm.map((c) => c.up), [true, false, true, false]);
  near(qm[0].t, 40.05e-6 + 4 * TPD, 0.05 * TPD, 'master takes D = 1 when the clock falls at 40 µs (NOT clock, AND, NOR, NOR)');
  near(qm[2].t, 135.05e-6 + 3 * TPD, 0.05 * TPD, 'master follows the D pulse while the clock is low');
});

/* ---------------- optional: ngspice-41 ---------------- */
function findNgspice() {
  for (const bin of [process.env.NGSPICE, 'ngspice'].filter(Boolean)) {
    const r = spawnSync(bin, ['-v'], {encoding: 'utf8', timeout: 10000});
    if (!r.error && /ngspice/i.test(`${r.stdout}${r.stderr}`)) return bin;
  }
  return null;
}
test('optional: SR latch and D flip-flop exported to ngspice: same final states and switching instants within 1–2 % of tpd (3 % after S = R)', (t) => {
  const ng = findNgspice();
  if (!ng) { t.skip('ngspice not found (set NGSPICE=/path/to/ngspice)'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'eevl-ng-latch-'));
  try {
    for (const [text, tran, nodes, tEnd] of [[SR_TEXT, 'tran 0.1u 100u', ['q', 'qb'], 99e-6], [DFF_TEXT, 'tran 0.1u 240u', ['q', 'qm'], 239e-6]]) {
      const body = text.split('\n').filter((l) => !/^\.(tran|end)\b/.test(l) && !/^\* @/.test(l));
      const tx = translateNetlist([...body, '.control', tran, 'set numdgt=15', `wrdata o.txt ${nodes.map((n) => `v(${n})`).join(' ')}`, '.endc', '.end'].join('\n'), 'ngspice');
      assert.equal(tx.ok, true, JSON.stringify(tx.diagnostics));
      writeFileSync(join(dir, 'c.cir'), tx.text, 'utf8');
      const out = spawnSync(ng, ['-b', 'c.cir'], {cwd: dir, encoding: 'utf8', timeout: 120000});
      const rows = readFileSync(join(dir, 'o.txt'), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
      assert.ok(rows.length > 100, (out.stdout + out.stderr).slice(-800));
      const ngr = {time: rows.map((x) => x[0]), nodeVoltages: Object.fromEntries(nodes.map((n, k) => [n, rows.map((x) => x[1 + 2 * k])]))};
      const ev = run(text);
      for (const n of nodes) {
        const a = crossings(ev, n), b = crossings(ngr, n);
        assert.deepEqual(b.map((c) => c.up), a.map((c) => c.up), n);
        // 1 % of tpd (SR) or 2 % (flip-flop: chains of up to 4 gates, measured 1.1 %); the race after the S = R = 1 release (Q̄, 4th crossing) depends on residuals of e^(−10 µs/τ): 3 % (measured 1.7 %)
        a.forEach((c, i) => near(b[i].t, c.t, (text === SR_TEXT && n === 'qb' && i === 3 ? 0.03 : text === SR_TEXT ? 0.01 : 0.02) * TPD, `${n} crossing ${i}`));
        if (process.env.EEVL_REPORT) console.log(n, a.map((c, i) => ((b[i].t - c.t) / TPD).toFixed(4)).join(' '));
        near(at(ngr, n, tEnd), at(ev, n, tEnd), 1e-2, `${n} final`);
      }
      rmSync(join(dir, 'o.txt'));
    }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
