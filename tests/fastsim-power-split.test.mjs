// Bloco power_split (separador de potências, PS) do Fast Sim: IEEE 1459 (padrão), Fryze e Budeanu contra valores analíticos e core/power-measure.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { powerMeasures } from '../assets/js/core/power-measure.js';
import { powerSplitOutputs } from '../assets/js/fastsim/measure-pins.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsps-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const sig = (r, k) => Array.from(r.signals[k]);
const at = (t, y, tq) => { let i = t.length - 1; while (i > 0 && t[i] > tq + 1e-12) i--; return y[i]; };
const DEG = Math.PI / 180;

// v = 311·sen(ωt) + 40·sen(3ωt + 20°); i = 10·sen(ωt − 30°) + 4·sen(3ωt − 50°) + 2·sen(5ωt)
const V1 = 311 / Math.SQRT2, V3 = 40 / Math.SQRT2, I1 = 10 / Math.SQRT2, I3 = 4 / Math.SQRT2, I5 = 2 / Math.SQRT2;
const comps = (f) => [
  C('SV1', 'sine', { y: 'v1' }, { amp: 311, f, phase: 0, offset: 0 }), C('SV3', 'sine', { y: 'v3' }, { amp: 40, f: 3 * f, phase: 20, offset: 0 }),
  C('SVS', 'sum', { u1: 'v1', u2: 'v3', y: 'v' }, { signs: '++' }),
  C('SI1', 'sine', { y: 'i1' }, { amp: 10, f, phase: -30, offset: 0 }), C('SI3', 'sine', { y: 'i3' }, { amp: 4, f: 3 * f, phase: -50, offset: 0 }),
  C('SI5', 'sine', { y: 'i5' }, { amp: 2, f: 5 * f, phase: 0, offset: 0 }), C('SIS', 'sum', { u1: 'i1', u2: 'i3', u3: 'i5', y: 'i' }, { signs: '+++' }),
  C('PV', 'probe', { u: 'v' }, { name: 'v' }), C('PI', 'probe', { u: 'i' }, { name: 'i' }),
];
async function run(meter, f = 60, tStop = 0.45) {
  return runModel({ format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [...comps(f), C('PS', 'power_split', { v: 'v', i: 'i' }, { input: 'signals', f1: f, ...meter })] },
    simulation: { tStop, dt: 1e-5, decimation: 1 } }, {}, { loader });
}

test('lista de saídas por teoria e pinos padrão', () => {
  assert.deepEqual(powerSplitOutputs({}), ['P1', 'Q1', 'S1', 'PH', 'SN', 'DI', 'DV', 'DH', 'FP', 'cosphi']);
  assert.deepEqual(powerSplitOutputs({ method: 'fryze' }), ['P', 'N', 'FP']);
  assert.deepEqual(powerSplitOutputs({ method: 'budeanu' }), ['P', 'Q', 'D', 'FP']);
  assert.equal(powerSplitOutputs({ method: 'budeanu' }, true).includes('Q1'), false);
});

test('IEEE 1459 por valores analíticos (tensão e corrente com 3º e 5º harmônicos) e identidade S² = P1² + Q1² + PH² + DH² + DI² + DV² a 1e-5', async () => {
  const r = await run({ show_P: true, show_S: true, show_N: true });
  const t = Array.from(r.t), q = 0.2 + 5e-5, g = (k) => at(t, sig(r, 'PS_' + k), q);
  const phi1 = 30 * DEG, P1 = V1 * I1 * Math.cos(phi1), Q1 = V1 * I1 * Math.sin(phi1), S1 = V1 * I1;
  const PH = V3 * I3 * Math.cos((20 + 50) * DEG), VH = V3, IH = Math.hypot(I3, I5);
  const DI = V1 * IH, DV = VH * I1, SH = VH * IH, DH = Math.sqrt(SH * SH - PH * PH);
  const P = P1 + PH, S = Math.hypot(V1, VH) * Math.hypot(I1, IH);
  const tol = 1e-5;
  for (const [k, ref] of Object.entries({ P1, Q1, S1, PH, DI, DV, DH, P, S })) assert.ok(Math.abs(g(k) - ref) <= tol * Math.max(S, 1), `${k}: ${g(k)} vs ${ref}`);
  assert.ok(Math.abs(g('FP') - P / S) < tol && Math.abs(g('cosphi') - Math.cos(phi1)) < tol);
  assert.ok(g('FP') < g('cosphi'), 'distorção: FP < cos φ');
  const sum = g('P1') ** 2 + g('Q1') ** 2 + g('PH') ** 2 + g('DH') ** 2 + g('DI') ** 2 + g('DV') ** 2;
  assert.ok(Math.abs(sum - g('S') ** 2) <= tol * g('S') ** 2, `fechamento ${sum} vs ${g('S') ** 2}`);
  assert.ok(Math.abs(g('SN') ** 2 - (g('S') ** 2 - g('S1') ** 2)) <= tol * g('S') ** 2, 'SN² = S² − S1²');
  assert.ok(Math.abs(g('N') ** 2 - (g('S') ** 2 - g('P') ** 2)) <= tol * g('S') ** 2, 'N² = S² − P²');
});

test('PH = 0 quando só a corrente tem harmônicos (tensão senoidal pura)', async () => {
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [
    C('SV', 'sine', { y: 'v' }, { amp: 311, f: 60, phase: 0, offset: 0 }), C('SI1', 'sine', { y: 'i1' }, { amp: 10, f: 60, phase: -20, offset: 0 }),
    C('SI3', 'sine', { y: 'i3' }, { amp: 5, f: 180, phase: 0, offset: 0 }), C('SIS', 'sum', { u1: 'i1', u2: 'i3', y: 'i' }, { signs: '++' }),
    C('PS', 'power_split', { v: 'v', i: 'i' }, { input: 'signals', show_DV: true }) ] }, simulation: { tStop: 0.3, dt: 1e-5, decimation: 1 } }, {}, { loader });
  const t = Array.from(r.t), q = 0.2 + 5e-5;
  // DV = VH·I1 com VH = √(Vrms² − V1²): o cancelamento sob a raiz deixa ~1e-4 da potência aparente
  assert.ok(Math.abs(at(t, sig(r, 'PS_PH'), q)) < 1e-4 && Math.abs(at(t, sig(r, 'PS_DV'), q)) < 1e-3 * 2200, `PH ${at(t, sig(r, 'PS_PH'), q)} DV ${at(t, sig(r, 'PS_DV'), q)}`);
});

test('Fryze: N, Ia e Iq batem com powerMeasures (1e-6) e a parcela ativa reproduz P', async () => {
  const r = await run({ method: 'fryze', show_Ia: true, show_Iq: true });
  const t = Array.from(r.t), q = 0.2 + 5e-5, ref = powerMeasures(t, sig(r, 'v'), sig(r, 'i'), { f1: 60, tend: 0.2 });
  const g = (k) => at(t, sig(r, 'PS_' + k), q), rel = (a, b) => Math.abs(a - b) / Math.abs(b);
  assert.ok(rel(g('N'), ref.fryze.N) < 1e-6 && rel(g('Ia'), ref.fryze.Ia) < 1e-6 && rel(g('Iq'), ref.fryze.Iq) < 1e-6);
  assert.ok(Math.abs(g('Ia') * ref.Vrms - ref.P) < 1e-6 * ref.S, 'Vrms·Ia = P');
  assert.ok(Math.abs(g('P') - ref.P) < 1e-6 * ref.S);
});

test('Budeanu: P, Q_B e D_B batem com powerMeasures (1e-6) e S² = P² + Q² + D²', async () => {
  const r = await run({ method: 'budeanu' });
  const t = Array.from(r.t), q = 0.2 + 5e-5, ref = powerMeasures(t, sig(r, 'v'), sig(r, 'i'), { f1: 60, tend: 0.2 });
  const g = (k) => at(t, sig(r, 'PS_' + k), q);
  assert.ok(Math.abs(g('Q') - ref.budeanu.Q) < 1e-6 * ref.S && Math.abs(g('D') - ref.budeanu.D) < 1e-6 * ref.S && Math.abs(g('P') - ref.P) < 1e-6 * ref.S);
  assert.ok(Math.abs(g('P') ** 2 + g('Q') ** 2 + g('D') ** 2 - g('S') ** 2) < 1e-5 * g('S') ** 2);
});

test('50 Hz: janela de 200 ms (10 ciclos); simulação curta dá aviso e saídas em 0', async () => {
  const logs = [];
  const r = await runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [...comps(50), C('PS', 'power_split', { v: 'v', i: 'i' }, { input: 'signals', f1: 50 })] },
    simulation: { tStop: 0.1, dt: 1e-5, decimation: 1 } }, {}, { loader, onLog: (l) => logs.push(String(l)) });
  assert.ok(sig(r, 'PS_P1').every((x) => x === 0));
  assert.ok(logs.some((l) => /mais curta que a janela/.test(l)));
});

test('versão elétrica: R de 10 Ω em 220 V rms dá P1 = 4840 W, Q1 = 0 e DI = DV = 0; texto do modelo roda', async () => {
  const { parseModelText } = await import('../assets/js/fastsim/text-model.js');
  const parsed = parseModelText(`model t
netlist
  Vs = vsine(p=a, n=0, Vpk=311.126983722, f=60)
  PS1 = power_split(ip=a, in=b, vp=b, vn=0, P1=p1, Q1=q1, DI=di, f1=60)
  R = resistor(p=b, n=0, R=10)
end
simulation tStop=0.45, dt=1e-5, decimation=1
end`, { lang: 'en' });
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  const r = await runModel(parsed.model, {}, { loader });
  const t = Array.from(r.t), q = 0.2 + 5e-5;
  assert.ok(Math.abs(at(t, sig(r, 'PS1_P1'), q) - 4840) < 0.05);
  assert.ok(Math.abs(at(t, sig(r, 'PS1_Q1'), q)) < 1e-2 && Math.abs(at(t, sig(r, 'PS1_DI'), q)) < 1e-3 * 4840, `Q1 ${at(t, sig(r, 'PS1_Q1'), q)} DI ${at(t, sig(r, 'PS1_DI'), q)}`);
});
