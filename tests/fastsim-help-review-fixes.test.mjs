// Erros de código achados ao escrever a ajuda do Fast Sim (PR #484, seção «Divergências achadas no código»). Cada teste reproduz um item
// da lista (falhava antes da correção) e confere o comportamento corrigido contra uma referência independente (fórmula analítica,
// o mesmo circuito escrito de outra forma ou a regra documentada), não contra a saída do próprio módulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { analysisCode } from '../assets/js/ui/analysis-snippets.js';
import * as SP from '../assets/js/core/spectrum.js';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput } from '../assets/js/script/runtime/io.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-helpfix-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, simulation = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1, dt: 1e-3, ...simulation } });
const run = (m) => runModel(m, {}, { loader });
const text = (body, sim = 'tStop=1, dt=0.01') => { const p = parseModelText(`model m\nnetlist\n${body}\nend\nsimulation ${sim}\nend\n`, { lang: 'en' }); assert.ok(p.ok, JSON.stringify(p.errors)); return p; };
const last = (v) => v[v.length - 1];
const locales = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));

/* ---------------- dmethod no modelo de texto (dtf, dss, dintegrator) ---------------- */

test('dtf com dmethod no texto: num/den são do modelo contínuo, discretizado por Ts (degrau de 1/(s+1) por zoh = 1 − e^{−t} nos instantes de amostra)', async () => {
  const p = text("  K = constant(y=u, value=1)\n  D = dtf(u=u, y=y, num=[1], den=[1 1], Ts=0.1, dmethod='zoh')\n  P = probe(u=y, name='y')");
  const r = await run(p.model);
  assert.ok(Math.abs(last(r.signals.y) - (1 - Math.exp(-1))) < 1e-9, `y(1) = ${last(r.signals.y)}`);   // antes: 0 (dmethod perdido, 1/(z+1) em z)
});

test('dss com dmethod no texto: A, B, C, D contínuos discretizados por Ts', async () => {
  const p = text("  K = constant(y=u, value=1)\n  D = dss(u=u, y=y, A=-1, B=1, C=1, D=0, Ts=0.1, dmethod='zoh')\n  P = probe(u=y, name='y')");
  const r = await run(p.model);
  assert.ok(Math.abs(last(r.signals.y) - (1 - Math.exp(-1))) < 1e-9, `y(1) = ${last(r.signals.y)}`);
});

test('dintegrator, dtf e dss com dmethod chegam ao motor com dmethod (e sem ele continuam em z)', () => {
  const p = text("  K = constant(y=u, value=1)\n  I = dintegrator(u=u, y=a, Ts=0.1, dmethod='tustin')\n  D = dtf(u=u, y=b, num=[1], den=[1 1], Ts=0.1, dmethod='prewarp', wc=3)\n  S = dss(u=u, y=c, A=-1, B=1, C=1, D=0, Ts=0.1)");
  const comps = Object.fromEntries(toNetlist(p.model, createFastsimRegistry()).components.map((c) => [c.id, c]));
  assert.equal(comps.I.params.dmethod, 'tustin');
  assert.equal(comps.D.params.dmethod, 'prewarp');
  assert.equal(String(comps.D.params.wc), '3');
  assert.equal(comps.S.params.dmethod, undefined);
});

/* ---------------- gearbox: pino q no texto ---------------- */

test('gearbox divisor e planetário no texto: o pino q é aceito, simula e o texto impresso volta igual', async () => {
  const body = (topo) => `  K = constant(y=u, value=1)\n  T = shaft_torque(p=a, u=u, gain=1)\n  J1 = inertia(p=a, J=0.1)\n  G = gearbox(p=a, n=b, q=c, ${topo})\n  J2 = inertia(p=b, J=0.1)\n  J3 = inertia(p=c, J=0.1)\n  W1 = speed_meter(p=a, w=w1)\n  W3 = speed_meter(p=c, w=w3)\n  P1 = probe(u=w1, name='w1')\n  P3 = probe(u=w3, name='w3')`;
  const split = text(body("angle='split', ratio=2, ratio2=4"), 'tStop=0.1, dt=1e-4');
  const r = await run(split.model);
  // divisor: w_p = 2·w_n e w_p = 4·w_q; energia: T·w_p = d/dt (½ J1 w_p² + ½ J2 (w_p/2)² + ½ J3 (w_p/4)²) -> dw_p/dt = T / (J1 + J2/4 + J3/16)
  // (aceleração pela inclinação entre duas amostras, para não depender do atraso de um passo mecânico do torque de entrada)
  const w1 = r.signals.w1, w3 = r.signals.w3, tt = r.t, i0 = Math.floor(w1.length / 2), i1 = w1.length - 1;
  const acc = (w1[i1] - w1[i0]) / (tt[i1] - tt[i0]), ref = 1 / (0.1 + 0.1 / 4 + 0.1 / 16);
  assert.ok(Math.abs(acc - ref) < 1e-6 * ref, `dw_p/dt ${acc} vs ${ref}`);
  assert.ok(Math.abs(w3[i1] - w1[i1] / 4) < 1e-9, `w_q ${w3[i1]} vs w_p/4 ${w1[i1] / 4}`);
  const again = parseModelText(printModelText(split.model), { lang: 'en' });
  assert.ok(again.ok, JSON.stringify(again.errors));
  assert.deepEqual(again.model.netlist.components.find((c) => c.id === 'G').ports, { p: 'a', n: 'b', q: 'c' });
  assert.ok(text(body("angle='planetary', rho=2")).ok);
});

/* ---------------- wfsm: valores padrão coerentes ---------------- */

test('wfsm com os valores padrão do editor: κ² = 1,5·Maf²/(Ls·Lf) < 1 e a máquina simula (gerador em vazio: fem de pico ≈ Maf·if·ωe)', async () => {
  const d = Object.fromEntries(Object.entries(getSpec('wfsm').params).map(([k, s]) => [k, s.default]));
  const kappa2 = 1.5 * Number(d.Maf) ** 2 / (Number(d.Ls) * Number(d.Lf));
  assert.ok(kappa2 < 1, `κ² = ${kappa2}`);
  const we = 2 * Math.PI * 60, Vf = 25, ifd = Vf / Number(d.Rf);
  const r = await run(model([
    C('F', 'vdc', { p: 'f', n: '0' }, { V: Vf }),
    C('M', 'wfsm', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh', theta: 'th', f: 'f', fn: '0' }, { ...d, J: 1e6, w0: we / Number(d.p) }),
    ...['a', 'b', 'c'].map((x) => C('R' + x, 'resistor', { p: 'n' + x, n: '0' }, { R: 1e6 })),
    C('VM', 'voltmeter', { p: 'na', n: '0', v: 'va' }), C('P', 'probe', { u: 'va' }, { name: 'va' })], { tStop: 2, dt: 5e-5, decimation: 4 }));
  const va = r.signals.va, n = va.length, tail = Array.from(va.slice(Math.floor(n * 0.9)));
  const peak = Math.max(...tail.map(Math.abs)), ref = Number(d.Maf) * ifd * we;
  assert.ok(Math.abs(peak - ref) / ref < 0.02, `fem de pico ${peak} vs ${ref}`);   // constante de tempo do campo Lf/Rf = 0,15 s: regime em 2 s
});

/* ---------------- bearing / friction com B = 0 ---------------- */

test('bearing e friction com B = 0 valem como sem atrito (eixo livre: ω = T·t/J); B < 0 é recusado com mensagem clara', async () => {
  for (const type of ['bearing', 'friction']) {
    const comps = (B) => [C('K', 'constant', { y: 'u' }, { value: 1 }), C('T', 'shaft_torque', { p: 'a', u: 'u' }, { gain: 1 }), C('J', 'inertia', { p: 'a' }, { J: 0.5 }),
      C('F', type, { p: 'a', n: 'b' }, { B }), C('S', 'speed_meter', { p: 'a', w: 'w' }), C('P', 'probe', { u: 'w' }, { name: 'w' })];
    const r = await run(model(comps(0)));
    assert.ok(Math.abs(last(r.signals.w) - 2) < 1e-9, `${type}: ω(1) = ${last(r.signals.w)}`);
    await assert.rejects(() => run(model(comps(-1))), /atrito B deve ser >= 0/);
  }
});

/* ---------------- datatype: round ---------------- */

test('datatype com round no texto (antes recusado): floor, ceil, trunc e round aplicados a int', async () => {
  const want = { round: -3, floor: -3, ceil: -2, trunc: -2 };
  for (const [mode, ref] of Object.entries(want)) {
    const p = text(`  K = constant(y=u, value=-2.7)\n  D = datatype(u=u, y=y, to='int', round='${mode}')\n  P = probe(u=y, name='y')`, 'tStop=0.01, dt=0.01');
    const r = await run(p.model);
    assert.equal(last(r.signals.y), ref, mode);
  }
  assert.deepEqual(getSpec('datatype').params.round.when, { to: ['int'] });
});

/* ---------------- script: contagem de pinos ---------------- */

test('script no texto sem nin/nout: a contagem sai dos pinos numerados (u1, u2 / y1, y2), como o bloco do editor, que nasce com 2 e 2', () => {
  const p = text("  S = script(u1=a, u2=b, y1=c, y2=d, fn='f')");
  assert.deepEqual(p.model.netlist.components[0].params, { nin: '2', nout: '2', fn: 'f' });
  assert.deepEqual(text("  S = script(u1=a, y1=c, fn='f')").model.netlist.components[0].params, { fn: 'f' });   // um de cada: nada muda
  const bad = parseModelText("model m\nnetlist\n  S = script(u1=a, u2=b, nin=1, fn='f')\nend\nend\n", { lang: 'en' });
  assert.equal(bad.ok, false);   // contagem explícita continua valendo
  assert.equal(bad.errors[0].code, 'unknownArg');
});

/* ---------------- harmonic_meter: f1 nominal com f1pin ---------------- */

test('harmonic_meter com f1pin: a frequência nominal se escreve f1nom e o texto impresso volta ao mesmo modelo', () => {
  const p = text("  K = sine(y=u, amp=1, f=50)\n  F = constant(y=fr, value=50)\n  HM1 = harmonic_meter(u=u, f1=fr, f1pin=1, f1nom=50, thd=d)");
  const hm = p.model.netlist.components.find((c) => c.id === 'HM1');
  assert.equal(hm.ports.f1, 'fr');
  assert.equal(hm.params.f1, '50');
  const printed = printModelText(p.model);
  assert.match(printed, /HM1 = harmonic_meter\([^)]*f1nom=50/);
  const again = parseModelText(printed, { lang: 'en' });   // antes: «Argument 'f1' ... is given twice»
  assert.ok(again.ok, JSON.stringify(again.errors));
  assert.deepEqual(again.model.netlist.components.find((c) => c.id === 'HM1').params, hm.params);
  // sem f1pin, f1= continua sendo o parâmetro (textos antigos)
  assert.equal(text("  K = sine(y=u, amp=1, f=50)\n  HM1 = harmonic_meter(u=u, f1=50, thd=d)").model.netlist.components[1].params.f1, '50');
  for (const lang of Object.keys(locales)) assert.match(locales[lang]['param.harmonic_meter.show_f1out'], /f1out/);
});

/* ---------------- NaN nos blocos lógicos ---------------- */

test('NaN é falso em not, logic, sigswitch (~=0) e datatype para bool', async () => {
  const r = await run(model([
    C('N', 'constant', { y: 'nan' }, { value: 'NaN' }), C('O', 'constant', { y: 'one' }, { value: 1 }), C('Z', 'constant', { y: 'zero' }, { value: 0 }),
    C('NOT', 'not', { u: 'nan', y: 'ynot' }),
    C('OR', 'logic', { u1: 'nan', u2: 'zero', y: 'yor' }, { op: 'or', n: 2 }),
    C('SW', 'sigswitch', { u1: 'one', ctrl: 'nan', u3: 'zero', y: 'ysw' }, { criterion: '~=0' }),
    C('DT', 'datatype', { u: 'nan', y: 'ydt' }, { to: 'bool' }),
    ...['ynot', 'yor', 'ysw', 'ydt'].map((s) => C('P' + s, 'probe', { u: s }, { name: s }))], { tStop: 0.01, dt: 0.01 }));
  assert.equal(last(r.signals.ynot), 1);   // not(falso)
  assert.equal(last(r.signals.yor), 0);    // antes: 1 (NaN ≠ 0 era verdadeiro no logic)
  assert.equal(last(r.signals.ysw), 0);    // antes: u1 (NaN ≠ 0)
  assert.equal(last(r.signals.ydt), 0);    // antes: 1
});

/* ---------------- limiar do comando da chave com atraso ---------------- */

test('Switch: comando de exatamente 0,5 não liga a chave, com ou sem tdOn (mesma regra g > 0,5)', async () => {
  const mk = (extra) => model([
    C('V1', 'vdc', { p: 'a', n: '0' }, { V: 10 }), C('S', 'switch', { p: 'a', n: 'b', g: 'g' }, { Ron: 1e-3, Roff: 1e7, ...extra }),
    C('R', 'resistor', { p: 'b', n: '0' }, { R: 1 }), C('G', 'constant', { y: 'g' }, { value: 0.5 }),
    C('VM', 'voltmeter', { p: 'b', n: '0', v: 'v' }), C('P', 'probe', { u: 'v' }, { name: 'v' }), C('G0', 'ground', { p: '0' })],
  { tStop: 2e-3, dt: 1e-5, decimation: 1 });
  const plain = await run(mk({})), delayed = await run(mk({ tdOn: 0.5e-3, tdOff: 0.3e-3 }));
  assert.ok(last(plain.signals.v) < 1e-3, `sem atraso ${last(plain.signals.v)}`);
  assert.ok(last(delayed.signals.v) < 1e-3, `com atraso ${last(delayed.signals.v)}`);   // antes: ≈ 10 (o atraso usava g >= 0,5)
});

/* ---------------- heat_source: potência média no passo térmico ---------------- */

test('heat_source no acoplamento explícito recebe a média de u no passo térmico (como a seção 1 descreve), igual ao preditivo', async () => {
  const mk = (coupling) => model([
    C('U', 'sine', { y: 'u' }, { amp: 1, f: 1000, phase: 90, offset: 1 }),   // média 1 W; nos passos térmicos (múltiplos de 10 ms) vale 2
    C('Q', 'heat_source', { p: 'a', n: '0', u: 'u' }, { gain: 1 }), C('R', 'thermal_resistor', { p: 'a', n: '0' }, { R: 1 }),
    C('Ct', 'thermal_capacitor', { p: 'a' }, { C: 0.01, T0: 0 }), C('S', 'temp_sensor', { p: 'a', T: 'T' }), C('P', 'probe', { u: 'T' }, { name: 'T' })],
  { tStop: 0.5, dt: 1e-5, thermalDecimation: 1000, decimation: 100, ...(coupling ? { physicalCoupling: coupling } : {}) });
  const explicit = await run(mk()), predictive = await run(mk('predictive'));
  assert.ok(Math.abs(last(explicit.signals.T) - 1) < 1e-3, `explícito: ${last(explicit.signals.T)} (antes ≈ 2)`);   // regime: P_média · R
  assert.ok(Math.abs(last(predictive.signals.T) - 1) < 1e-3, `preditivo: ${last(predictive.signals.T)}`);
});

/* ---------------- Análises do script final ---------------- */

const rt = Object.freeze({ ...runtime, ...support });
function figuresOf(source) {
  runtime.resetFigures();
  const r = translate(source, { mode: 'fast', validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  return import(`data:text/javascript,${encodeURIComponent(r.code)}`).then((mod) => {
    mod.main(rt, Object.create(null), { env: Object.create(null), decls: Object.create(null), write() {}, display() {}, publish() {}, format: 'short', lang: 'pt-BR' });
    takeOutput();
    const specs = runtime.snapshotFigures();
    runtime.takeFigureOps();
    return specs;
  });
}

test('Análises: FFT e THD inseridas em sequência ficam em figuras separadas', async () => {
  const tx = (k) => k;
  const src = ['t = linspace(0, 0.2, 4001); x = sin(2*pi*60*t) + 0.1*sin(2*pi*300*t);',
    ...analysisCode('fft', { signal: 'x', time: 't' }, tx), ...analysisCode('thd', { signal: 'x', time: 't', f1: 60 }, tx)].join('\n');
  const specs = await figuresOf(src);
  assert.equal(Object.keys(specs).length, 2);   // antes: 1 (a THD apagava a FFT)
});

test('Medidas na janela: com a frequência, «A partir de» continua pulando o transitório', () => {
  const tx = (k) => k;
  const line = analysisCode('measures', { signal: 'vo', time: 't', tstart: 0.1, f: 60 }, tx)[1];
  assert.equal(line, "[vo_rms, vo_avg, vo_pp] = winstats(t, vo, 'tstart', 0.1, 'f', 60);");
  // o núcleo, com tstart e f: só períodos inteiros dentro de [tstart, fim]; o transitório (degrau 10 antes de 0,1 s) fica de fora
  const n = 30001, t = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { t[i] = i * 1e-5; x[i] = (t[i] < 0.1 ? 10 : 0) + Math.sin(2 * Math.PI * 60 * t[i]); }
  const m = SP.windowMeasures(t, x, { tstart: 0.1, f: 60 });
  assert.ok(m.t0 >= 0.1 && Math.abs(m.mean) < 1e-3 && Math.abs(m.rms - Math.SQRT1_2) < 1e-3, JSON.stringify(m));
});

test('FFT com mais amostras que o limite: a mensagem fala do sinal, não de nfft', () => {
  const n = 2 * SP.MAX_POINTS + 10, x = new Float64Array(n);
  assert.throws(() => SP.amplitudeSpectrum(Array.from(x), 1e6), (e) => /tem \d+ amostras/.test(e.message) && /'tstart'/.test(e.message) && !/nfft/.test(e.message));
});

test('sigfreq por cruzamentos acerta a fundamental com ondulação rápida de 30 %', () => {
  const n = 200001, t = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { t[i] = i * 1e-6; x[i] = Math.sin(2 * Math.PI * 60 * t[i]) + 0.3 * Math.sin(2 * Math.PI * 5000 * t[i]); }
  const r = SP.signalFrequency(t, x);
  assert.ok(Math.abs(r.f - 60) < 0.1, `f = ${r.f}`);   // antes: ≈ 751 Hz (cruzamentos da ondulação)
});

/* ---------------- rótulos que descreviam outra coisa ---------------- */

test('Rótulos: janela automática dos medidores (10 ciclos de f1) e n da amostragem (segmentos, n + 1 pontos)', () => {
  assert.deepEqual(SP.measurementWindow(400), { cycles: 10, seconds: 10 / 400, integer: true });   // 25 ms, não 200 ms
  for (const lang of Object.keys(locales)) {
    for (const m of ['rms_mean', 'power_meter', 'power_split', 'harmonic_meter']) assert.match(locales[lang][`param.${m}.window`], /10 (ciclos|cycles) (de|of) f1/, `${lang} ${m}`);
    for (const t of ['nl_resistor', 'sat_inductor', 'nl_capacitor']) assert.match(locales[lang][`param.${t}.n`], /n \+ 1/, `${lang} ${t}`);
  }
});
