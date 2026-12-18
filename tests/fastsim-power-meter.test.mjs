// Bloco power_meter (medidor de potência, WM) do Fast Sim contra os valores analíticos e o núcleo core/power-measure.js.
// Entrada por sinais (v, i) e elétrica (4 pinos, expandida em amperímetro + voltímetro), modos CA e CC, energia e janela.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { powerMeasures, energy } from '../assets/js/core/power-measure.js';
import { powerMeterOutputs } from '../assets/js/fastsim/measure-pins.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fspm-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const sig = (r, k) => Array.from(r.signals[k]);
const at = (t, y, tq) => { let i = t.length - 1; while (i > 0 && t[i] > tq + 1e-12) i--; return y[i]; };
const relErr = (a, b) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-12);

// v = Vp·sen(ωt), i = Ip·sen(ωt − φ) por sinais; devolve o resultado do runner.
async function runSignals({ f = 60, Vp = 311, Ip = 10, phi = 0, meter = {}, tStop = 0.45, dt = 1e-5, extra = [] } = {}) {
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [
      C('SV', 'sine', { y: 'v' }, { amp: Vp, f, phase: 0, offset: 0 }),
      C('SI', 'sine', { y: 'i' }, { amp: Ip, f, phase: (-phi * 180) / Math.PI, offset: 0 }),
      C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', f1: f, ...meter }),
      ...extra,
    ] },
    simulation: { tStop, dt, decimation: 1 },
  };
  return runModel(model, {}, { loader });
}

test('as saídas do modo CA e CC: lista e padrões de pino', () => {
  assert.deepEqual(powerMeterOutputs({}), ['P', 'Q', 'S', 'FP', 'cosphi', 'E']);
  assert.deepEqual(powerMeterOutputs({ mode: 'dc' }), ['P', 'E']);
  assert.deepEqual(powerMeterOutputs({ mode: 'dc', show_Vmean: true, show_E: false }), ['P', 'Vmean']);
  assert.deepEqual(powerMeterOutputs({ show_Vrms: true }, false), ['P', 'Q', 'S', 'FP', 'cosphi', 'E', 'Vrms']);
  assert.equal(powerMeterOutputs({ mode: 'dc' }, true).includes('Q'), false);   // em CC não existe Q
});

for (const phiDeg of [0, 30, 60, 90]) {
  test(`senoide 60 Hz, φ = ${phiDeg}°: P, Q, S, FP e cos φ batem com a fórmula (tolerância 1e-5)`, async () => {
    const phi = (phiDeg * Math.PI) / 180;
    const r = await runSignals({ phi });
    const t = Array.from(r.t), S = (311 * 10) / 2;
    const q = 0.2 + 5e-5;   // logo depois da primeira janela completa
    assert.ok(Math.abs(at(t, sig(r, 'WM_P'), q) - S * Math.cos(phi)) < 1e-5 * S, `P ${at(t, sig(r, 'WM_P'), q)}`);
    assert.ok(Math.abs(at(t, sig(r, 'WM_Q'), q) - S * Math.sin(phi)) < 1e-5 * S, `Q ${at(t, sig(r, 'WM_Q'), q)}`);
    assert.ok(Math.abs(at(t, sig(r, 'WM_S'), q) - S) < 1e-5 * S, `S ${at(t, sig(r, 'WM_S'), q)}`);
    assert.ok(Math.abs(at(t, sig(r, 'WM_FP'), q) - Math.cos(phi)) < 1e-5, 'FP');
    assert.ok(Math.abs(at(t, sig(r, 'WM_cosphi'), q) - Math.cos(phi)) < 1e-5, 'cosphi');
    assert.ok(relErr(at(t, sig(r, 'WM_Vrms'), q), 311 / Math.SQRT2) < 1e-5 && relErr(at(t, sig(r, 'WM_Irms'), q), 10 / Math.SQRT2) < 1e-5, 'Vrms/Irms');
  });
}

test('50 Hz: a janela também tem 200 ms (10 ciclos) e a leitura aparece após 0,2 s; antes dela as saídas valem 0', async () => {
  const r = await runSignals({ f: 50, phi: Math.PI / 6 });
  const t = Array.from(r.t), P = sig(r, 'WM_P');
  assert.equal(at(t, P, 0.19), 0);
  assert.ok(Math.abs(at(t, P, 0.2 + 5e-5) - (311 * 10 / 2) * Math.cos(Math.PI / 6)) < 0.02);
});

test('P e Q do bloco coincidem com powerMeasures sobre os mesmos sinais (distorção: 3º harmônico na corrente; IEEE 1459, 1e-6)', async () => {
  const f = 60, dt = 1e-5;
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [
      C('SV', 'sine', { y: 'v' }, { amp: 311, f, phase: 0, offset: 0 }),
      C('SI1', 'sine', { y: 'i1' }, { amp: 10, f, phase: -30, offset: 0 }),
      C('SI3', 'sine', { y: 'i3' }, { amp: 4, f: 3 * f, phase: -50, offset: 0 }),
      C('SUM', 'sum', { u1: 'i1', u2: 'i3', y: 'i' }, { signs: '++' }),
      C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', f1: f, show_Vrms: true, show_Irms: true }),
      C('PV', 'probe', { u: 'v' }, { name: 'v' }), C('PI', 'probe', { u: 'i' }, { name: 'i' }),
    ] },
    simulation: { tStop: 0.45, dt, decimation: 1 },
  };
  const r = await runModel(model, {}, { loader });
  const t = Array.from(r.t), ref = powerMeasures(t, sig(r, 'v'), sig(r, 'i'), { f1: f, tend: 0.2 });
  const q = 0.2 + 5e-5;
  for (const [k, name] of [['P', 'WM_P'], ['Q', 'WM_Q'], ['S', 'WM_S'], ['FP', 'WM_FP'], ['cosphi', 'WM_cosphi'], ['Vrms', 'WM_Vrms'], ['Irms', 'WM_Irms']]) {
    assert.ok(relErr(at(t, sig(r, name), q), ref[k]) < 1e-6, `${k}: ${at(t, sig(r, name), q)} vs ${ref[k]}`);
  }
  assert.ok(ref.FP < ref.cosphi, 'com corrente distorcida FP < cos φ');
});

test('modo CC: P = V·I, médias de v e i, e sem Q, S, FP nem cos φ', async () => {
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [
      C('SV', 'constant', { y: 'v' }, { value: 12 }), C('SI', 'constant', { y: 'i' }, { value: 2.5 }),
      C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', mode: 'dc', show_Vmean: true, show_Imean: true }),
    ] },
    simulation: { tStop: 0.5, dt: 1e-4, decimation: 1 },
  };
  const r = await runModel(model, {}, { loader });
  const t = Array.from(r.t), q = 0.2 + 5e-4;
  assert.ok(Math.abs(at(t, sig(r, 'WM_P'), q) - 30) < 1e-9);
  assert.ok(Math.abs(at(t, sig(r, 'WM_Vmean'), q) - 12) < 1e-9 && Math.abs(at(t, sig(r, 'WM_Imean'), q) - 2.5) < 1e-9);
  for (const k of ['WM_Q', 'WM_S', 'WM_FP', 'WM_cosphi']) assert.equal(r.signals[k], undefined, k);
});

test('energia: potência constante de 100 W durante 36 s dá 1 Wh (e 3600 J), independente da janela', async () => {
  const mk = (meter) => ({
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [C('SV', 'constant', { y: 'v' }, { value: 10 }), C('SI', 'constant', { y: 'i' }, { value: 10 }),
      C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', mode: 'dc', econt: true, ...meter })] },
    simulation: { tStop: 36, dt: 0.01, decimation: 100 },
  });
  for (const w of [0.1, 0.2, 1]) {
    const r = await runModel(mk({ window: w }), {}, { loader });
    const E = sig(r, 'WM_E'), tt = Array.from(r.t), n = E.length - 1;
    assert.ok(Math.abs(E[n] - (100 * tt[n]) / 3600) <= (100 * 0.01) / 3600 + 1e-9,   // a saída reflete as amostras até o passo anterior
       `janela ${w}: ${E[n]} em t = ${tt[n]}`);
    assert.ok(Math.abs(tt[n] - 36) < 1.01, 'a simulação chega ao fim');
  }
  const r = await runModel(mk({ unit: 'J' }), {}, { loader });
  assert.ok(Math.abs(sig(r, 'WM_E').at(-1) - 100 * r.t.at(-1)) <= 100 * 0.01 + 1e-6);
});

test('energia com sinal: E+ consumida, E− devolvida (módulo) e E = E0 + E+ − E− batem com core energy()', async () => {
  const f = 60, dt = 1e-5;
  const r = await runSignals({ f, phi: Math.PI / 3, meter: { econt: true, unit: 'J', E0: 5, show_Ep: true, show_Em: true }, tStop: 0.25, dt });
  const t = Array.from(r.t);
  const vv = t.map((x) => 311 * Math.sin(2 * Math.PI * f * x)), ii = t.map((x) => 10 * Math.sin(2 * Math.PI * f * x - Math.PI / 3));
  const ref = energy(t, vv, ii, { unit: 'J', E0: 5, continuous: true });
  const n = t.length - 1;
  assert.ok(Math.abs(sig(r, 'WM_E')[n] - ref.E[n]) < 1e-3, `E ${sig(r, 'WM_E')[n]} vs ${ref.E[n]}`);
  assert.ok(Math.abs(sig(r, 'WM_Ep')[n] - ref.Ep[n]) < 1e-3 && Math.abs(sig(r, 'WM_Em')[n] - ref.Em[n]) < 1e-3, 'Ep, Em');
  assert.ok(sig(r, 'WM_Em')[n] > 0, 'φ = 60° devolve energia a cada ciclo');
});

test('simulação mais curta que a janela: nenhuma leitura (saídas em 0) e aviso, sem erro', async () => {
  const logs = [];
  const model = { format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: [
    C('SV', 'sine', { y: 'v' }, { amp: 311, f: 60, phase: 0, offset: 0 }), C('SI', 'sine', { y: 'i' }, { amp: 10, f: 60, phase: 0, offset: 0 }),
    C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', f1: 60 })] }, simulation: { tStop: 0.1, dt: 1e-5, decimation: 1 } };
  const r = await runModel(model, {}, { loader, onLog: (l) => logs.push(String(l)) });
  assert.ok(sig(r, 'WM_P').every((x) => x === 0));
  assert.ok(logs.some((l) => /mais curta que a janela/.test(l)), logs.join('|'));
});

test('versão elétrica: carga resistiva de 10 Ω em 220 V rms dá P = 4840 W, Q = 0 e FP = 1; os pinos são ip, in, vp e vn', async () => {
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [
      C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 220 * Math.SQRT2, f: 60, phase: 0, offset: 0 }),
      C('WM', 'power_meter', { ip: 'a', in: 'b', vp: 'b', vn: '0', P: 'p' }, { f1: 60 }),
      C('R', 'resistor', { p: 'b', n: '0' }, { R: 10 }),
    ] },
    simulation: { tStop: 0.45, dt: 1e-5, decimation: 1 },
  };
  const r = await runModel(model, {}, { loader });
  const t = Array.from(r.t), q = 0.2 + 5e-5;
  assert.ok(relErr(at(t, sig(r, 'WM_P'), q), 4840) < 1e-5, `P ${at(t, sig(r, 'WM_P'), q)}`);
  assert.ok(Math.abs(at(t, sig(r, 'WM_Q'), q)) < 1e-2 && Math.abs(at(t, sig(r, 'WM_FP'), q) - 1) < 1e-5);
  assert.ok(sig(r, 'WM_E').at(-1) > 0, 'energia acumulada');
});

test('versão elétrica com pino sem ligação é erro de validação (porta não conectada)', async () => {
  const model = {
    format: 'eevl-fastsim-model', version: 1, name: 't',
    netlist: { components: [C('Vs', 'vsine', { p: 'a', n: '0' }, { Vpk: 10, f: 60, phase: 0, offset: 0 }), C('WM', 'power_meter', { ip: 'a', in: 'b', vp: 'b' }, {}), C('R', 'resistor', { p: 'b', n: '0' }, { R: 1 })] },
    simulation: { tStop: 0.01, dt: 1e-5 },
  };
  await assert.rejects(() => runModel(model, {}, { loader }), /vn|conectad/);
});

test('texto do modelo: power_meter elétrico e por sinais (portas decididas por input/mode/show_*), ida e volta, e a simulação roda', async () => {
  const { parseModelText, printModelText } = await import('../assets/js/fastsim/text-model.js');
  const text = `model t
netlist
  Vs = vsine(p=a, n=0, Vpk=311, f=60)
  WM1 = power_meter(ip=a, in=b, vp=b, vn=0, P=p, f1=60)
  R = resistor(p=b, n=0, R=10)
end
simulation tStop=0.45, dt=1e-5, decimation=1
end`;
  const r = parseModelText(text, { lang: 'en' });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const wm = r.model.netlist.components.find((c) => c.id === 'WM1');
  assert.deepEqual(Object.keys(wm.ports).sort(), ['P', 'in', 'ip', 'vn', 'vp']);
  const again = parseModelText(printModelText(r.model), { lang: 'en' });
  assert.ok(again.ok, JSON.stringify(again.errors));
  const res = await runModel(r.model, {}, { loader });
  const t = Array.from(res.t);
  assert.ok(relErr(at(t, sig(res, 'WM1_P'), 0.2 + 5e-5), 311 * 311 / 2 / 10) < 1e-5);
  const s = parseModelText(`model t
netlist
  Sv = sine(y=v, amp=311, f=60)
  Si = sine(y=i, amp=10, f=60)
  WM1 = power_meter(input='signals', mode='dc', v=v, i=i, P=p, E=e)
end
simulation tStop=0.3, dt=1e-4, decimation=1
end`, { lang: 'en' });
  assert.ok(s.ok, JSON.stringify(s.errors));
});
