// Modos que nenhum teste simulava (docs/validation/COBERTURA-MODOS.md), lote de dispositivos, pelo caminho completo do motor (modelo → compilação →
// simulação) e contra oráculos que não vêm do motor: solução do circuito escrita à mão, a regra documentada dos periféricos aplicada aqui e a álgebra de
// potências da carga de potência constante:
// - diode thermal = label; igbt thermal = label e none; igbt level = ideal;
// - sat_inductor mode = table e fn; nl_capacitor mode = fn;
// - sim_dsp prog = blackbox, adcRule = floor, dacRule = floor, pwmReload = peak, both e immediate, pwmQuant = carrier e none;
// - cpl_ac1 pqmode = pf e qonly, extQ, extFP, priority = P e FP; cpl_ac3 phases = C e priority = FP.
// Com EEVL_LOG_ERR=1 cada teste imprime os erros medidos que fundamentam as tolerâncias.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-modos-disp-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, sim, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...sim }, ...extra });
const run = (components, sim, extra) => runModel(model(components, sim, extra), {}, { loader });
const probe = (n) => C('P_' + n, 'probe', { u: n }, { name: n });
const last = (a) => a[a.length - 1];
const near = (got, exp, tol, msg) => assert.ok(Math.abs(got - exp) <= tol, `${msg}: ${got} != ${exp} (tol ${tol})`);
const LOG = process.env.EEVL_LOG_ERR ? (...a) => console.log(...a) : () => {};

// --- térmica do diodo e do IGBT: rótulo (label) e sem dinâmica (none) ------------------------------------------------------
// docs/FAST-SIM.md seção 8: `thermal = label` liga a junção à rede térmica chamada `thermalNet` (como um rótulo); `none` ignora o pino j.
// Rede térmica de referência: a junção aquece por Rth_jc até a rede nomeada 'hs'; de 'hs' o calor passa por um medidor de potência térmica
// (heat_meter, q de p para n) e por Rhs até o ambiente Ta. Em regime: q = P, T(hs) = Ta + Rhs·P e Tj = T(hs) + Rth_jc·P.
const Ta = 25, Rhs = 1.5;
const heatPath = () => [C('HM', 'heat_meter', { p: 'hs', n: 'hx', q: 'q' }), C('RH', 'thermal_resistor', { p: 'hx', n: 'amb' }, { R: Rhs }),
  C('AMB', 'ambient', { p: 'amb' }, { T: Ta }), C('TS', 'temp_sensor', { p: 'hs', T: 'ths' }), probe('q'), probe('ths')];
const thermalSim = { tStop: 0.05, dt: 1e-4, thermalDecimation: 10 };

test('diodo thermal = label: queda e corrente do circuito resistivo à mão; a perda Vf·i + Ron·i² chega à rede nomeada (q, T(hs), Tj); none não aquece', async () => {
  // V = 10 V → diodo (Vf 0,7 V, Ron 10 mΩ) → R = 10 Ω: i = (V − Vf)/(R + Ron); P = Vf·i + Ron·i² (docs/FAST-SIM.md, "Diodo com térmica").
  const V = 10, R = 10, Vf = 0.7, Ron = 0.01, Rjc = 2;
  const circ = (dp) => [C('V', 'vdc', { p: 'a', n: '0' }, { V }), C('R', 'resistor', { p: 'b', n: '0' }, { R }), C('G0', 'ground', { p: '0' }),
    C('D', 'diode', { a: 'a', k: 'b' }, { Ron, Roff: 1e7, Vf, Err: 0, Vref: 100, Iref: 10, Rth_jc: Rjc, Cth_j: 2e-4, Tj0: Ta, measureP: true, measureTj: true, ...dp }),
    C('VM', 'voltmeter', { p: 'b', n: '0', v: 'vb' }), probe('vb'), ...heatPath()];
  const i = (V - Vf) / (R + Ron), P = Vf * i + Ron * i * i;
  const lab = await run(circ({ thermal: 'label', thermalNet: 'hs' }), thermalSim);
  LOG('diodo label', last(lab.signals.vb) - R * i, last(lab.signals.q) - P, last(lab.signals.ths) - (Ta + Rhs * P), last(lab.signals['D.Tj']) - (Ta + (Rhs + Rjc) * P));
  // rede resistiva com o diodo conduzindo e rede térmica em regime (τ = Cth_j·(Rjc + Rhs) = 0,7 ms, 70 τ simulados): só ponto flutuante.
  // Erros observados: 0 V, 3e-14 W, 4e-14 °C e 1e-13 °C; tolerância 1e-12 (poucas dezenas de ulps dos valores envolvidos)
  near(last(lab.signals.vb), R * i, 1e-12, 'v(b)');
  near(last(lab.signals.q), P, 1e-12, 'calor na rede hs');
  near(last(lab.signals.ths), Ta + Rhs * P, 1e-12, 'T(hs)');
  near(last(lab.signals['D.Tj']), Ta + (Rhs + Rjc) * P, 1e-12, 'Tj');
  near(last(lab.signals['D.Ploss']), P, 1e-12, 'Ploss');
  // controle negativo: o mesmo nome com thermal = none (padrão do diodo) não liga a junção; o circuito elétrico é o mesmo
  const none = await run(circ({ thermal: 'none', thermalNet: 'hs' }), thermalSim);
  near(last(none.signals.q), 0, 1e-12, 'none: sem calor');
  near(last(none.signals.ths), Ta, 1e-12, 'none: T(hs) = Ta');
  assert.equal(none.signals['D.Tj'], undefined, 'none: sem junção simulada');
  near(last(none.signals.vb), R * i, 1e-12, 'none: mesma queda');
});

test('IGBT thermal = label e none: canal Ron na rede, perda I·(Vce0 + rce·I) na rede nomeada; none ignora o pino j e não aquece', async () => {
  // Fonte de corrente I em coletor–emissor, porta ligada: v_ce = I·Ron (a rede usa Ron no canal; Vce0 e rce só nas perdas, docs/FAST-SIM.md seção 8).
  const I = 20, Ron = 0.01, Vce0 = 1, rce = 8e-3, Rjc = 0.5;
  const circ = (qp, qports = {}) => [C('I1', 'idc', { p: '0', n: 'n1' }, { I }), C('G', 'constant', { y: 'g' }, { value: 1 }), C('G0', 'ground', { p: '0' }),
    C('Q', 'igbt', { c: 'n1', e: '0', g: 'g', ...qports }, { Ron, Roff: 1e7, Vce0, rce, Vf: 1, rf: 5e-3, Eon: 0, Eoff: 0, Err: 0, Vref: 1, Iref: 1, Rth_jc: Rjc, Cth_j: 2e-4, Tj0: Ta, measureP: true, measureTj: true, ...qp }),
    C('VM', 'voltmeter', { p: 'n1', n: '0', v: 'v' }), probe('v'), ...heatPath()];
  const P = I * (Vce0 + rce * I);
  const lab = await run(circ({ thermal: 'label', thermalNet: 'hs' }), thermalSim);
  LOG('igbt label', last(lab.signals.v) - I * Ron, last(lab.signals.q) - P, last(lab.signals['Q.Tj']) - (Ta + (Rhs + Rjc) * P));
  // v_ce: a Roff do diodo antiparalelo em paralelo com o canal tira I·Ron²/Roff = 2e-10 V (observado 2e-10); térmica em regime (τ = 0,4 ms,
  // 125 τ simulados): observado 2e-14 W e 3e-14 °C, tolerância 1e-12
  near(last(lab.signals.v), I * Ron, 2e-9, 'v_ce');
  near(last(lab.signals.q), P, 1e-12, 'calor na rede hs');
  near(last(lab.signals.ths), Ta + Rhs * P, 1e-12, 'T(hs)');
  near(last(lab.signals['Q.Tj']), Ta + (Rhs + Rjc) * P, 1e-12, 'Tj');
  // o rótulo é o mesmo que ligar o pino j à rede hs
  const pin = await run(circ({ thermal: 'pin' }, { j: 'hs' }), thermalSim);
  assert.deepEqual(Array.from(lab.signals['Q.Tj']), Array.from(pin.signals['Q.Tj']));
  // none com o pino j ligado a hs: a junção não é simulada e nenhum calor chega a hs (controle negativo do caminho térmico); a parte elétrica é a mesma
  const none = await run(circ({ thermal: 'none' }, { j: 'hs' }), thermalSim);
  assert.equal(none.signals['Q.Tj'], undefined);
  assert.equal(none.signals['Q.Ploss'], undefined);
  near(last(none.signals.q), 0, 1e-12, 'none: sem calor');
  near(last(none.signals.ths), Ta, 1e-12, 'none: T(hs) = Ta');
  near(last(none.signals.v), I * Ron, 2e-9, 'none: v_ce');
});

test('IGBT level = ideal: chave ideal (sem Vce0, Vf, rce, rf) contra o divisor resistivo à mão nos três estados; sem perdas', async () => {
  // docs/FAST-SIM.md (tabela de dispositivos): `ideal` = nível 1, sem quedas nem energias, "como o diode". Fonte ±10 V → R = 10 Ω → IGBT.
  // Porta ligada e v > 0: i = V/R; porta desligada e v > 0: bloqueia (i ≈ 0); v < 0: o diodo antiparalelo ideal conduz i = V/R (sem Vf).
  // A Ron e a Roff internas do nível ideal (não documentadas numericamente) ficam dentro da tolerância: i = V/(R + Ron) com Ron ≪ R.
  const R = 10;
  const circ = (V, gate, qp) => [C('V', 'vdc', { p: 'a', n: '0' }, { V }), C('R', 'resistor', { p: 'a', n: 'c' }, { R }), C('G0', 'ground', { p: '0' }),
    C('G', 'constant', { y: 'g' }, { value: gate }), C('Q', 'igbt', { c: 'c', e: '0', g: 'g', j: 'tj' }, { Ron: 0.05, Roff: 1e5, Vce0: 1.2, rce: 0.02, Vf: 1.5, rf: 0.02, Eon: 1e-3, Eoff: 1e-3, Err: 1e-3, Vref: 100, Iref: 10, Rth_jc: 1, Cth_j: 1e-3, Tj0: Ta, measureP: true, measureTj: true, ...qp }),
    C('AMB', 'ambient', { p: 'tj' }, { T: Ta }),
    C('VM', 'voltmeter', { p: 'c', n: '0', v: 'vce' }), probe('vce')];
  // corrente do ramo R pela queda medida: i_R = (V − v_ce)/R
  const iR = async (V, gate, qp) => { const r = await run(circ(V, gate, qp), { tStop: 2e-3, dt: 1e-4 }); return { i: (V - last(r.signals.vce)) / R, v: last(r.signals.vce), r }; };
  const on = await iR(10, 1, { level: 'ideal' }), off = await iR(10, 0, { level: 'ideal' }), rev = await iR(-10, 0, { level: 'ideal' }), revOn = await iR(-10, 1, { level: 'ideal' });
  LOG('igbt ideal', on.v, off.i, rev.v, revOn.v);   // observado: v_ce ≈ ±1e-6 V (i ≈ ±1 A pela Ron interna), i desligado ≈ 1e-8 A
  // tolerâncias 10× acima: 1e-6 A na corrente, 1e-5 V na queda
  near(on.i, 1, 1e-6, 'ligado: i = V/R');
  near(on.v, 0, 1e-5, 'ligado: sem Vce0');
  near(off.i, 0, 1e-7, 'desligado: bloqueia');   // fuga V/Roff interna ≈ 1e-8 A (observado)
  near(rev.i, -1, 1e-6, 'reverso (diodo): i = V/R, sem Vf');
  near(rev.v, 0, 1e-5, 'reverso: sem Vf');
  near(revOn.i, -1, 1e-6, 'reverso com a porta ligada');
  // sem perdas: Ploss = 0 e a junção fica na temperatura do ambiente
  for (const x of [on, off, rev]) { assert.ok(x.r.signals['Q.Ploss'].every((p) => p === 0), 'Ploss = 0'); near(last(x.r.signals['Q.Tj']), Ta, 1e-9, 'Tj = Ta'); }
  // controle negativo: o nível basic com os mesmos parâmetros mostra a queda Vf no reverso e Ron·i no direto
  const bOn = await iR(10, 1, {}), bRev = await iR(-10, 0, {});
  LOG('igbt basic', bRev.i + (10 - 1.5) / (R + 0.05), bOn.v);
  near(bRev.i, -(10 - 1.5) / (R + 0.05), 1e-12, 'basic reverso: (V − Vf)/(R + Ron)');   // observado 2e-16 A
  assert.ok(bOn.v > 0.04 && Math.abs(bRev.v) > 1.4, `basic tem quedas: ${bOn.v}, ${bRev.v}`);
});

// --- indutor saturável (tabela e função) e capacitor não linear (função) --------------------------------------------------------
// docs/FAST-SIM.md, "Elementos não lineares": a curva é uma tabela PWL (x estritamente crescente); `mode: 'table'` usa os pontos escritos,
// `mode: 'fn'` amostra a função de scripts.functions em n segmentos uniformes de `range` (n + 1 pontos) na compilação. NL: estado i, v = dλ/dt;
// NC: estado v, i = dq/dt. Oráculo: a excitação conhecida integrada aqui (λ = V·t sob tensão constante; q = I·t sob corrente constante)
// levada pela curva inversa escrita no teste. Dentro de um segmento a relação é linear e o estado varia linearmente no tempo; o único erro
// documentado é o do instante de troca de segmento, "quantizado em dt·max(tauQuant, 1/64)" (mesma seção): a cada fronteira cruzada o estado
// segue a inclinação antiga (ou a nova) por até um quantum dt/64, o que desloca o estado de no máximo (dt/64)·|excitação|·|1/s_k − 1/s_{k+1}|
// (s = inclinação da tabela: L_k no indutor, C_k no capacitor). A tolerância é a soma desse limite sobre as fronteiras cruzadas; as
// excitações foram escolhidas para que as fronteiras não caiam na grade de dt (na grade o erro observado é um quantum inteiro, o pior caso).
/** Inversa de uma curva PWL crescente y(x) (com extrapolação pela inclinação do segmento extremo). */
const invPwl = (xs, ys, y) => {
  let k = 0; while (k < xs.length - 2 && y > ys[k + 1]) k++;
  return xs[k] + (y - ys[k]) * (xs[k + 1] - xs[k]) / (ys[k + 1] - ys[k]);
};
/** Limite do erro de quantização do instante de troca: soma de (dt/64)·|u|·|1/s_{j−1} − 1/s_j| sobre as fronteiras y_j entre 0 e yEnd. */
const crossBound = (xs, ys, yEnd, u, dt) => {
  let b = 0;
  for (let j = 1; j < xs.length - 1; j++) if ((ys[j] - 0) * (ys[j] - yEnd) < 0) {
    const s0 = (ys[j] - ys[j - 1]) / (xs[j] - xs[j - 1]), s1 = (ys[j + 1] - ys[j]) / (xs[j + 1] - xs[j]);
    b += dt / 64 * Math.abs(u) * Math.abs(1 / s0 - 1 / s1);
  }
  return b;
};
/** Bisseção de uma função crescente (oráculo da curva suave, independente da tabela). */
const bisect = (f, y, lo, hi) => { for (let k = 0; k < 200; k++) { const m = (lo + hi) / 2; if (f(m) < y) lo = m; else hi = m; } return (lo + hi) / 2; };
const grid = (lo, hi, n) => Array.from({ length: n + 1 }, (_, k) => (k === n ? hi : lo + (hi - lo) * k / n));
const DTN = 1e-4;
const inductorDrive = (V, lp, tStop, scripts) => run([C('V', 'vdc', { p: 'a', n: '0' }, { V }), C('AM', 'ammeter', { p: 'a', n: 'b', i: 'i' }), C('L', 'sat_inductor', { p: 'b', n: '0' }, lp),
  C('G0', 'ground', { p: '0' }), probe('i')], { tStop, dt: DTN }, scripts ? { scripts } : {});
const maxErr = (r, sig, ref) => { let e = 0; for (let k = 0; k < r.t.length; k++) e = Math.max(e, Math.abs(r.signals[sig][k] - ref(r.t[k]))); return e; };

test('sat_inductor mode = table: sob tensão constante, λ = V·t atravessa os segmentos e i(t) = tabela invertida, dentro do limite de quantização da troca', async () => {
  // tabela assimétrica de 5 segmentos; λ(i = 0) = 0, então λ(t) = V·t com i0 = 0; ±0,9731 V por 180 ms chega ao último segmento de cada lado
  const xs = [-15, -4, -1, 2, 8, 30], ys = [-0.2, -0.08, -0.02, 0.04, 0.1, 0.2], tStop = 0.18;
  for (const V of [0.9731, -0.9731]) {
    const r = await inductorDrive(V, { mode: 'table', i: `[${xs.join(' ')}]`, lambda: `[${ys.join(' ')}]`, i0: 0 }, tStop);
    const e = maxErr(r, 'i', (t) => invPwl(xs, ys, V * t)), b = crossBound(xs, ys, V * tStop, V, DTN);
    LOG('sat table', V, e, b);
    assert.ok(e <= b, `V = ${V}: erro máximo ${e} A > limite ${b} A`);   // observado 2,5e-5 e 2,2e-5 A contra limites 2,6e-4 e 6,3e-5 A
    assert.ok(Math.abs(invPwl(xs, ys, V * tStop)) > (V > 0 ? 8 : 4), 'a excitação chega ao último segmento');
  }
  // controle negativo: a mesma excitação no modo simple (Lunsat = 10 mH, Isat = 5 A por padrão) não segue a tabela
  const s = await inductorDrive(0.9731, { mode: 'simple', i: `[${xs.join(' ')}]`, lambda: `[${ys.join(' ')}]`, i0: 0 }, tStop);
  assert.ok(Math.abs(last(s.signals.i) - invPwl(xs, ys, 0.9731 * tStop)) > 1, 'simple ignora a tabela');
});

test('sat_inductor mode = fn: a função de scripts.functions amostrada em n segmentos de range; i(t) = inversa da PWL amostrada aqui e da curva suave', async () => {
  // λ(i) = 0,05·atan(i/2) + 0,004·i (crescente, satura), range [−20 20], n = 80 ⇒ passo 0,5 A; ±0,9731 V por 140 ms ⇒ |λ| ≤ 0,136 Wb, i ≈ ±16 A
  const f = (i) => 0.05 * Math.atan(i / 2) + 0.004 * i, n = 80, lo = -20, hi = 20, tStop = 0.14;
  const xs = grid(lo, hi, n), ys = xs.map(f);
  const scripts = { init: '', functions: 'function y = curva(x)\n y = 0.05*atan(x/2) + 0.004*x;\nend', post: '' };
  for (const V of [0.9731, -0.9731]) {
    const r = await inductorDrive(V, { mode: 'fn', fn: 'curva', range: `[${lo} ${hi}]`, n, i0: 0 }, tStop, scripts);
    const ePwl = maxErr(r, 'i', (t) => invPwl(xs, ys, V * t)), b = crossBound(xs, ys, V * tStop, V, DTN);
    const eSmooth = maxErr(r, 'i', (t) => bisect(f, V * t, lo, hi));
    LOG('sat fn', V, ePwl, b, eSmooth);
    assert.ok(ePwl <= b, `V = ${V}: contra a PWL amostrada ${ePwl} A > limite ${b} A`);   // observado 2,1e-5 A contra limite 2,9e-4 A
    // contra a curva suave: erro de interpolação linear da amostragem (passo 0,5 A; observado 1,2e-2 A)
    assert.ok(eSmooth <= 0.1, `V = ${V}: contra a curva suave ${eSmooth} A`);
    assert.ok(Math.abs(last(r.signals.i)) > 10, 'chega à região saturada');
  }
  // controle negativo: com n = 4 a PWL grossa se afasta da curva suave muito além da tolerância acima
  const g = await inductorDrive(0.9731, { mode: 'fn', fn: 'curva', range: `[${lo} ${hi}]`, n: 4, i0: 0 }, tStop, scripts);
  assert.ok(maxErr(g, 'i', (t) => bisect(f, 0.9731 * t, lo, hi)) > 1, 'n = 4 não reproduz a curva');
});

test('nl_capacitor mode = fn: sob corrente constante, q = I·t e v(t) = inversa da PWL amostrada aqui e da curva suave', async () => {
  // q(v) = 1 µF·(v + 0,01·v³), range [−30 30], n = 120 ⇒ passo 0,5 V; I = ±0,9731 mA por 20 ms ⇒ |q| ≤ 19,5 µC (|v| ≈ 10 V)
  const f = (v) => 1e-6 * (v + 0.01 * v ** 3), n = 120, lo = -30, hi = 30, tStop = 0.02, dt = 1e-5;
  const xs = grid(lo, hi, n), ys = xs.map(f);
  const scripts = { init: '', functions: 'function q = carga(v)\n q = 1e-6*(v + 0.01*v^3);\nend', post: '' };
  for (const I of [0.9731e-3, -0.9731e-3]) {
    const r = await run([C('I1', 'idc', { p: '0', n: 'a' }, { I }), C('CN', 'nl_capacitor', { p: 'a', n: '0' }, { mode: 'fn', fn: 'carga', range: `[${lo} ${hi}]`, n, v0: 0, rser: 0 }),
      C('G0', 'ground', { p: '0' }), C('VM', 'voltmeter', { p: 'a', n: '0', v: 'v' }), probe('v')], { tStop, dt }, { scripts });
    const ePwl = maxErr(r, 'v', (t) => invPwl(xs, ys, I * t)), b = crossBound(xs, ys, I * tStop, I, dt);
    const eSmooth = maxErr(r, 'v', (t) => bisect(f, I * t, lo, hi));
    LOG('nlc fn', I, ePwl, b, eSmooth, last(r.signals.v));
    assert.ok(ePwl <= b, `I = ${I}: contra a PWL amostrada ${ePwl} V > limite ${b} V`);   // observado 4,7e-6 V contra limite 1,1e-4 V
    assert.ok(eSmooth <= 0.05, `I = ${I}: contra a curva suave ${eSmooth} V`);   // interpolação linear com passo 0,5 V (observado 5,4e-3 V)
  }
});

// --- DSP simulado: arredondamento do ADC e do DAC, recarga e quantização do PWM, programa BlackBox ------------------------------
// docs/C-CONTROLLER-ABI.md, "DSP simulado": L = 2^N níveis em [min, max], código 0 ↔ min, código 2^N − 1 ↔ max, lsb = (max − min)/(2^N − 1),
// fora da faixa satura; `round` leva x = (v − min)/lsb ao código mais próximo e `floor` ao código de baixo. Com `prog = none` cada
// código do ADC vai ao canal do DAC de mesmo número (ou, nos dois lados em volts, a tensão); o DAC é a mesma conversão no sentido inverso.
// A saída discreta é gravada uma vez por interrupção (r.times.<sinal>): a amostra m é o valor do DAC depois do disparo em m·Ts.
const dspBase = { Ts: 1e-4, prog: 'none', tConv: 0, tComp: 0, slowRatio: 0, nin: 1, nout: 1, inNames: '', outNames: '', parNames: '', args: '', adcGain: 1, adcOffset: 0, dacGain: 1, dacOffset: 0 };
/** Código do conversor pela regra documentada (escrita aqui): x = (v − min)/lsb, round ou floor, saturado em [0, 2^N − 1]. */
const codeOf = (v, bits, lo, hi, rule) => { const top = 2 ** bits - 1, x = (v - lo) * top / (hi - lo), c = rule === 'floor' ? Math.floor(x) : Math.round(x); return Math.min(top, Math.max(0, c)); };
const voltsOf = (c, bits, lo, hi) => lo + c * (hi - lo) / (2 ** bits - 1);
// rampa u(t) = 0,05 + 1000·t: a cada disparo (Ts = 0,1 ms) x = u/lsb cai em ,25 ou ,75 de um código, longe das fronteiras de arredondamento
const rampIn = () => [C('RP', 'ramp', { y: 'r' }, { slope: 1000, t0: 0 }), C('K0', 'constant', { y: 'k0' }, { value: 0.05 }), C('SU', 'sum', { u1: 'r', u2: 'k0', y: 'u' }, { signs: '++' })];
const uRamp = (t) => 0.05 + 1000 * t;

test('sim_dsp adcRule = floor: código = ⌊(v − min)/lsb⌋ saturado, a cada disparo, contra a regra aplicada à rampa; round como controle', async () => {
  // ADC e DAC de 4 bits em [0, 3] (lsb 0,2 V), DAC em códigos: a saída é lsb·código do ADC. Rampa de 0,05 a 4,05 V: passa do fim da faixa (satura em 3 V).
  for (const adcRule of ['floor', 'round']) {
    const r = await run([...rampIn(), C('D', 'sim_dsp', { u1: 'u', y1: 'o' }, { ...dspBase, adcBits: 4, adcMin: 0, adcMax: 3, adcRule, adcPhys: 0, dacBits: 4, dacMin: 0, dacMax: 3, dacRule: 'round', dacPhys: 0 }), probe('o')],
      { tStop: 4e-3, dt: 1e-5 });
    const o = r.signals.o, tt = r.times.o;
    assert.equal(o.length, 41, 'uma amostra por disparo');
    let e = 0, diff = 0;
    for (let m = 0; m < o.length; m++) {
      const want = voltsOf(codeOf(uRamp(tt[m]), 4, 0, 3, adcRule), 4, 0, 3);
      e = Math.max(e, Math.abs(o[m] - want));
      if (Math.abs(want - voltsOf(codeOf(uRamp(tt[m]), 4, 0, 3, adcRule === 'floor' ? 'round' : 'floor'), 4, 0, 3)) > 0.1) diff++;
    }
    LOG('adc', adcRule, e, diff);
    assert.ok(e <= 5e-15, `${adcRule}: erro ${e} V`);   // só ponto flutuante de lo + c·lsb (observado 4e-16)
    assert.ok(diff >= 10, 'a rampa distingue floor de round em vários disparos');
    assert.equal(last(o), 3, 'satura no último código');
  }
});

test('sim_dsp dacRule = floor: o valor em volts vai ao código de baixo do DAC, contra a regra aplicada à saída do ADC; round como controle', async () => {
  // ADC de 16 bits em volts (adcPhys = 1) em [0, 5]: o programa vê x = lsb_A·round(u/lsb_A). Sem programa, volts seguem para o DAC em volts (dacPhys = 1),
  // de 3 bits em [0, 1,4] (lsb 0,2 V): saída = 0,2·⌊x/0,2⌋ (floor) ou 0,2·round(x/0,2), saturada em 1,4 V.
  for (const dacRule of ['floor', 'round']) {
    const r = await run([...rampIn(), C('D', 'sim_dsp', { u1: 'u', y1: 'o' }, { ...dspBase, adcBits: 16, adcMin: 0, adcMax: 5, adcRule: 'round', adcPhys: 1, dacBits: 3, dacMin: 0, dacMax: 1.4, dacRule, dacPhys: 1 }), probe('o')],
      { tStop: 2e-3, dt: 1e-5 });
    const o = r.signals.o, tt = r.times.o;
    let e = 0, diff = 0;
    for (let m = 0; m < o.length; m++) {
      const x = voltsOf(codeOf(uRamp(tt[m]), 16, 0, 5, 'round'), 16, 0, 5), want = voltsOf(codeOf(x, 3, 0, 1.4, dacRule), 3, 0, 1.4);
      e = Math.max(e, Math.abs(o[m] - want));
      if (Math.abs(want - voltsOf(codeOf(x, 3, 0, 1.4, dacRule === 'floor' ? 'round' : 'floor'), 3, 0, 1.4)) > 0.1) diff++;
    }
    LOG('dac', dacRule, e, diff);
    assert.ok(e <= 5e-15, `${dacRule}: erro ${e} V`);   // observado 2e-16
    assert.ok(diff >= 5, 'a rampa distingue floor de round em vários disparos');
  }
});

// PWM por contador (docs/C-CONTROLLER-ABI.md, "PWM do DSP simulado"; comentários de dsp-pwm.js): portadora triangular de período Tc = 1/pwmFreq,
// em dois meios períodos S = Tc/2 (subida a partir do vale, contagem 0 → N; descida a partir do pico, N → 0). Saída alta enquanto a contagem
// < CMP na subida e ≤ CMP na descida (pulso centrado no vale); CMP ≥ N é 100 %, CMP ≤ 0 é 0 %. O programa escreve o registrador sombra a cada
// interrupção; o valor passa ao ativo na recarga: `valley` (início da subida), `peak` (início da descida), `both` (os dois) ou `immediate`
// (na própria escrita, com efeito no mesmo instante). No mesmo instante a recarga vem antes da escrita. O valor escrito é quantizado por
// `pwmQuant`: `signal` arredonda para uma contagem, `carrier` leva à contagem seguinte (a portadora em degraus o encontra na próxima contagem),
// `none` compara o valor real. Sem programa, o canal usa a fração de fundo de escala do ADC: v = código/(2^N − 1)·pwmCounts.
const PW = { f: 1000, N: 50 }, PS = 0.5 / PW.f, PDT = 1e-6;
const pwmModel = (extra, trigOffset, slope = 409.5) => [C('RP', 'ramp', { y: 'r' }, { slope, t0: 0 }), C('K0', 'constant', { y: 'k0' }, { value: 0.2 }), C('SU', 'sum', { u1: 'r', u2: 'k0', y: 'u' }, { signs: '++' }),
  C('D', 'sim_dsp', { u1: 'u', g1: 'g', gn1: 'gn' }, { ...dspBase, Ts: 1 / PW.f, npwm: 1, adcBits: 12, adcMin: 0, adcMax: 4.095, adcRule: 'round', adcPhys: 0, pwmFreq: PW.f, pwmCounts: PW.N, pwmType: 'triangle', pwmPhys: 0,
    adcTrigger: 'offset', trigOffset, ...extra }), probe('g')];
const pwmU = (t, slope = 409.5) => 0.2 + slope * t;   // rampa: cerca de 5 contagens por período (409,5 V/s), um valor novo a cada escrita
/** Tempo alto esperado em cada meio período, pelas regras acima aplicadas às escritas em m·Ts + trigOffset. */
function pwmOracle({ reload, quant, trigOffset, halves, slope }) {
  const q = (v) => Math.min(PW.N, Math.max(0, quant === 'signal' ? Math.round(v) : quant === 'carrier' ? Math.ceil(v - 1e-9) : v));
  const writes = Array.from({ length: halves }, (_, m) => { const tw = m / PW.f + trigOffset; return { tw, v: q(codeOf(pwmU(tw, slope), 12, 0, 4.095, 'round') / 4095 * PW.N) }; });
  const high = (ss, up, cmp, a, b) => {   // tempo alto de [a, b) dentro do meio período que começa em ss
    if (cmp >= PW.N) return b - a; if (cmp <= 0) return 0;
    const tc = ss + (up ? cmp / PW.N : (PW.N - cmp) / PW.N) * PS;
    return up ? Math.max(0, Math.min(b, tc) - a) : Math.max(0, b - Math.max(a, tc));
  };
  let shadow = 0, active = 0, w = 0; const out = [];
  for (let n = 0; n < halves; n++) {
    const ss = n * PS, up = n % 2 === 0, end = ss + PS;
    while (w < writes.length && writes[w].tw < ss - 1e-12) { shadow = writes[w++].v; }
    if (reload === 'both' || (reload === 'valley' && up) || (reload === 'peak' && !up)) active = shadow;   // a recarga antes da escrita do mesmo instante
    let a = ss, h = 0;
    while (w < writes.length && writes[w].tw < end - 1e-12) {
      shadow = writes[w].v;
      if (reload === 'immediate') { h += high(ss, up, active, a, writes[w].tw); a = writes[w].tw; active = shadow; }
      w++;
    }
    out.push(h + high(ss, up, active, a, end));
  }
  return out;
}
/** Tempo alto medido em cada meio período: amostras g = 1 (a amostra em t vale o nível logo depois de t) vezes dt. */
const pwmMeasured = (r, halves) => { const out = Array(halves).fill(0); for (let k = 0; k < r.t.length; k++) { const n = Math.floor(r.t[k] / PS + 1e-9); if (n < halves) out[n] += r.signals.g[k] * PDT; } return out; };

test('sim_dsp pwmReload = peak, both e immediate: o registrador ativo muda no instante documentado; tempo alto de cada meio período contra a regra aplicada à mão', async () => {
  // escritas no meio da subida (Ts/4) e no meio da descida (3Ts/4): peak e both diferem de valley num caso e coincidem no outro; immediate corta o meio período
  const halves = 16;
  for (const trigOffset of [0.25e-3, 0.75e-3]) for (const reload of ['peak', 'both', 'immediate', 'valley']) {
    const r = await run(pwmModel({ pwmReload: reload, pwmQuant: 'signal' }, trigOffset), { tStop: halves * PS, dt: PDT });
    const got = pwmMeasured(r, halves), want = pwmOracle({ reload, quant: 'signal', trigOffset, halves });
    const e = Math.max(...got.map((g, n) => Math.abs(g - want[n])));
    LOG('reload', trigOffset, reload, e / PDT, got.map((x) => Math.round(x / PDT)).join(' '));
    assert.ok(e <= 0.5 * PDT, `${reload} @ ${trigOffset}: erro ${e} s; medido ${got.map((x) => Math.round(x / PDT))} esperado ${want.map((x) => Math.round(x / PDT))}`);   // contagens inteiras: bordas na grade de 1 µs (erro observado 0)
    if (reload !== 'valley') {   // controle negativo: a regra de valley não descreve este modo (ao menos onde ele difere)
      const wv = pwmOracle({ reload: 'valley', quant: 'signal', trigOffset, halves }), dv = Math.max(...got.map((g, n) => Math.abs(g - wv[n])));
      if (!(reload === 'both' && trigOffset === 0.75e-3)) assert.ok(dv >= 20 * PDT, `${reload} @ ${trigOffset} deveria diferir de valley (${dv} s)`);
    }
  }
});

test('sim_dsp pwmQuant = carrier e none: contagem seguinte e comparação real do valor escrito, contra a regra à mão; signal como controle', async () => {
  // rampa de 287 V/s: cerca de 3,5 contagens por período, com partes fracionárias variadas (abaixo e acima de 0,5)
  const halves = 16, trigOffset = 0.25e-3, slope = 287;
  const res = {};
  for (const quant of ['carrier', 'none', 'signal']) {
    const r = await run(pwmModel({ pwmReload: 'valley', pwmQuant: quant }, trigOffset, slope), { tStop: halves * PS, dt: PDT });
    const got = pwmMeasured(r, halves), want = pwmOracle({ reload: 'valley', quant, trigOffset, halves, slope });
    const e = Math.max(...got.map((g, n) => Math.abs(g - want[n])));
    LOG('quant', quant, e / PDT, got.map((x) => Math.round(x / PDT)).join(' '));
    // carrier e signal: contagens inteiras, bordas na grade (observado 0); none: borda fora da grade, a amostragem de 1 µs erra menos de uma amostra
    assert.ok(e <= (quant === 'none' ? 1 : 0.5) * PDT, `${quant}: erro ${e} s`);
    res[quant] = got;
  }
  // o valor escrito tem parte fracionária: as três quantizações dão tempos altos diferentes na maioria dos meios períodos
  const dif = (a, b) => res[a].filter((x, n) => Math.abs(x - res[b][n]) > 1.5 * PDT).length;
  assert.ok(dif('carrier', 'signal') >= 4 && dif('none', 'signal') >= 6 && dif('none', 'carrier') >= 6, `${dif('carrier', 'signal')} ${dif('none', 'signal')} ${dif('none', 'carrier')}`);
});

test('sim_dsp prog = blackbox: módulo .wasm compilado aqui (compilador C local) roda a cada disparo entre o ADC e o DAC; sequência contra a recorrência à mão', async () => {
  // O programa acumula os códigos: acc += x; y = acc/4 + 3 (em códigos; o DAC arredonda e limita ao seu fundo de escala). docs/C-CONTROLLER-ABI.md:
  // `blackbox` executa um módulo já compilado no contrato, com os pinos do descritor do módulo.
  const { readFile } = await import('node:fs/promises');
  const { compileWithWcc } = await import('../assets/js/c-compiler/compile-core.js');
  const { cFunctionJob, stringifyCFiles } = await import('../assets/js/fastsim/c-function.js');
  const { describeController } = await import('../assets/js/fastsim/c-controller.js');
  const { blackBoxParamsOf } = await import('../assets/js/fastsim/blackbox.js');
  const { bytesToBase64 } = await import('../assets/js/fastsim/simple-c.js');
  const wasmBytes = await readFile(new URL('../assets/vendor/wcc/1/cc.wasm', import.meta.url));
  const sysroot = JSON.parse(await readFile(new URL('../assets/vendor/wcc/1/sysroot.json', import.meta.url)));
  const SRC = '#include "eevl.h"\nstatic double acc;\nvoid eevl_init(void) { acc = 0; }\nvoid eevl_step_fast(void) { acc += adc; dac = acc / 4.0 + 3.0; }\n';
  const built = await compileWithWcc(cFunctionJob({ Ts: 1e-4, slowRatio: 0, nin: 1, nout: 1, inNames: 'adc', outNames: 'dac', parNames: '', args: '', cMain: 'main.c', cFiles: stringifyCFiles({ 'main.c': SRC }) }), { wasmBytes, sysroot });
  assert.equal(built.exitCode, 0, built.stderr);
  const bb = { ...blackBoxParamsOf(describeController(built.wasm)), cWasm: bytesToBase64(built.wasm) };
  // ADC de 8 bits em [0, 255] (lsb 1 V): código = round(u); DAC de 8 bits em [0, 25,5] (lsb 0,1 V) em códigos (dacPhys = 0: o programa escreve
  // códigos, arredondados e limitados ao DAC): saída = 0,1·min(255, round(acc/4 + 3))
  const r = await run([...rampIn(), C('D', 'sim_dsp', { u1: 'u', y1: 'o' }, { ...dspBase, prog: 'blackbox', ...bb, adcBits: 8, adcMin: 0, adcMax: 255, adcRule: 'round', adcPhys: 0, dacBits: 8, dacMin: 0, dacMax: 25.5, dacRule: 'round', dacPhys: 0 }), probe('o')],
    { tStop: 3e-3, dt: 1e-5 });
  // rampa 0,05 + 1000·t em volts: em m·Ts vale 0,05 + 0,1·m, código round(·) = 0 até m = 4, 1 de m = 5 a 14, …
  const o = r.signals.o, tt = r.times.o;
  let acc = 0, e = 0; const want = [];
  for (let m = 0; m < o.length; m++) { acc += codeOf(uRamp(tt[m]), 8, 0, 255, 'round'); want.push(voltsOf(Math.min(255, Math.max(0, Math.round(acc / 4 + 3))), 8, 0, 25.5)); e = Math.max(e, Math.abs(o[m] - want[m])); }
  LOG('blackbox', e, Array.from(o).slice(0, 12), want.slice(0, 12));
  assert.ok(e <= 5e-15, `erro ${e} V`);   // só ponto flutuante de lo + c·lsb (observado 2e-16)
  assert.ok(new Set(want).size >= 5, 'a sequência muda ao longo da simulação');
  // controle negativo: prog = none (o código do ADC direto ao DAC) dá outra sequência
  const n = await run([...rampIn(), C('D', 'sim_dsp', { u1: 'u', y1: 'o' }, { ...dspBase, prog: 'none', adcBits: 8, adcMin: 0, adcMax: 255, dacBits: 8, dacMin: 0, dacMax: 25.5 }), probe('o')], { tStop: 3e-3, dt: 1e-5 });
  assert.ok(Math.max(...Array.from(n.signals.o, (x, m) => Math.abs(x - want[m]))) > 0.5, 'none não é o programa');
});

// --- carga de potência constante CA: formas pf e qonly, referências externas de Q e FP, prioridade P e FP na saturação ------------------
// docs/FASTSIM-PLANO-MELHORIAS.md §3.4.1 (formas) e §3.9 (saturação), docs/FAST-SIM.md (cpl_ac1, cpl_ac3). Convenção passiva; `pf`: P = σP·P_ref e
// Q = σQ·|P|·tanφ, tanφ = √(1 − FP²)/FP, com |FP| limitado a [0,01, 1] e, no pino, o sinal de FP invertendo o sentido de qdir; `qonly`: P = 0,
// Q = σQ·Q_ref (no pino, qualquer sinal). Saturação no disco S ≤ Smax = min(Slim, V̂·Imax/2) (monofásico; trifásico 1,5·V̂·Imax), prioridade P:
// P_lim = clip(P, ±Smax), Q_lim = clip(Q, ±√(Smax² − P_lim²)); prioridade FP: (P, Q)·Smax/S se S > Smax. Fonte ideal (sem impedância), então a
// tensão nos terminais é a da fonte, V̂ conhecido. A corrente de uma fonte controlada responde um passo depois (docs/FAST-SIM.md, cpl_ac3: "erro
// de fase ω·dt"): equivale a um erro de sincronismo δ = ω·dt, com P_real = P·cosδ − Q·senδ e Q_real = Q·cosδ + P·senδ (FAST-SIM.md, cpl_ac1),
// que o oráculo aplica. Medição: médias de v·i e de i·V̂·sen θ (v = V̂·cos θ escrita em forma fechada) nos três últimos ciclos.
const CF = 50, CW = 2 * Math.PI * CF, CDT = 1e-5, CCYC = Math.round(1 / CF / CDT), CV = 180, DELTA = CW * CDT;
const rot = ([P, Q]) => [P * Math.cos(DELTA) - Q * Math.sin(DELTA), Q * Math.cos(DELTA) + P * Math.sin(DELTA)];
const tanPhi = (fp) => { const x = Math.min(1, Math.max(0.01, Math.abs(fp))); return Math.sqrt(1 - x * x) / x; };
const clipS = (x, m) => Math.min(m, Math.max(-m, x));
const satP = (P, Q, S) => { const Pl = clipS(P, S); return [Pl, clipS(Q, Math.sqrt(Math.max(0, S * S - Pl * Pl)))]; };
const satFP = (P, Q, S) => { const s = Math.hypot(P, Q); return s > S ? [P * S / s, Q * S / s] : [P, Q]; };
async function cpl1(cp, { ports = {}, extra = [] } = {}) {
  const r = await run([C('VS', 'vsine', { p: 's', n: '0' }, { Vpk: CV, f: CF, phase: 90 }), C('G0', 'ground', { p: '0' }), C('AM', 'ammeter', { p: 's', n: 't', i: 'i' }),
    C('TH', 'ramp', { y: 'th' }, { slope: CW, t0: 0 }), C('CP1', 'cpl_ac1', { a: 't', an: '0', theta: 'th', ...ports }, { f: CF, Vmin: 10, Imax: 100, ...cp }), probe('i'), ...extra],
  { tStop: 0.1, dt: CDT });
  const i = r.signals.i, t = r.t, n = t.length; let P = 0, Q = 0, Ipk = 0;
  for (let k = n - 3 * CCYC; k < n; k++) { P += CV * Math.cos(CW * t[k]) * i[k]; Q += CV * Math.sin(CW * t[k]) * i[k]; Ipk = Math.max(Ipk, Math.abs(i[k])); }
  return { P: P / (3 * CCYC), Q: Q / (3 * CCYC), Ipk };
}
/** Confere P e Q medidos contra as potências limitadas do oráculo, giradas pelo atraso de um passo; tolerância relativa a S. */
const checkPQ = (m, PQ, tol, msg) => {
  const [P, Q] = rot(PQ), S = Math.max(1, Math.hypot(...PQ));
  LOG('cpl', msg, (m.P - P) / S, (m.Q - Q) / S);
  near(m.P, P, tol * S, `${msg} P`); near(m.Q, Q, tol * S, `${msg} Q`);
};
// erro residual observado depois da correção de δ: ≤ 1,2e-4·S (estimativa de amplitude de meio ciclo e amostragem da média); tolerância 1e-3·S
const CTOL = 1e-3;

test('cpl_ac1 pqmode = pf (FP constante e no pino, extFP) e qonly (Q constante e no pino, extQ): P e Q realizados contra a álgebra das formas', async () => {
  for (const [qdir, s] of [['ind', 1], ['cap', -1]]) {
    checkPQ(await cpl1({ pqmode: 'pf', P: 1000, FP: 0.8, qdir }), [1000, s * 1000 * tanPhi(0.8)], CTOL, `pf FP 0,8 ${qdir}`);
    checkPQ(await cpl1({ pqmode: 'qonly', Q: 800, qdir }), [0, s * 800], CTOL, `qonly ${qdir}`);
  }
  // gerador em pf: P < 0 e o sentido de Q continua o de qdir (Q = σQ·|P|·tanφ)
  checkPQ(await cpl1({ pqmode: 'pf', pdir: 'gen', P: 900, FP: 0.6, qdir: 'ind' }), [-900, 900 * tanPhi(0.6)], CTOL, 'pf gerador');
  // FP no pino: magnitude limitada a [0,01, 1]; o sinal inverte o sentido configurado de Q
  for (const fp of [0.6, -0.6, 1.5]) {
    const m = await cpl1({ pqmode: 'pf', P: 1000, FP: 0.9, extFP: true }, { ports: { FP: 'fp' }, extra: [C('KF', 'constant', { y: 'fp' }, { value: fp })] });
    checkPQ(m, [1000, Math.sign(fp) * 1000 * tanPhi(fp)], CTOL, `extFP ${fp}`);
  }
  // Q no pino (qonly e pq): qualquer sinal, multiplicado por σQ
  for (const [pqmode, qdir, qin] of [['qonly', 'ind', -500], ['qonly', 'cap', 700], ['pq', 'ind', -400]]) {
    const m = await cpl1({ pqmode, P: 600, Q: 123, qdir, extQ: true }, { ports: { Q: 'qq' }, extra: [C('KQ', 'constant', { y: 'qq' }, { value: qin })] });
    checkPQ(m, [pqmode === 'qonly' ? 0 : 600, (qdir === 'ind' ? 1 : -1) * qin], CTOL, `extQ ${pqmode} ${qdir} ${qin}`);
  }
  // controle negativo: o efeito do atraso de um passo (P·sen δ ≈ 3 var) é 2,5× a tolerância; sem ele no oráculo o teste falharia
  const m = await cpl1({ pqmode: 'pf', P: 1000, FP: 0.8 });
  assert.ok(Math.abs(m.Q - 750) > 2 * CTOL * 1250, `sem δ: ${m.Q}`);
});

test('cpl_ac1 priority = P e FP (e Q, auto como controle): saturação no disco Smax = V̂·Imax/2 contra as fórmulas da §3.9', async () => {
  // V̂ = 180 V, Imax = 25 A ⇒ Smax = 2250 VA; pedido P = Q = 1800 (S = 2546 VA): P preserva P e corta Q; FP escala os dois; Q preserva Q
  const Smax = CV * 25 / 2, P = 1800, Q = 1800;
  const want = { P: satP(P, Q, Smax), FP: satFP(P, Q, Smax), Q: satP(Q, P, Smax).reverse(), auto: satP(P, Q, Smax) };
  assert.ok(Math.hypot(want.P[0] - want.FP[0], want.P[1] - want.FP[1]) > 50 * CTOL * Smax, 'as prioridades dão pontos distintos (o teste as separa)');
  for (const priority of ['P', 'FP', 'Q', 'auto']) {
    const m = await cpl1({ pqmode: 'pq', P, Q, Imax: 25, priority });
    checkPQ(m, want[priority], CTOL, `pq prioridade ${priority}`);
    near(m.Ipk, 25, 1e-5, `pq ${priority}: corrente no limite`);   // |I| = 2·Smax/V̂ = Imax; pico amostrado a 2000 pontos por ciclo (observado ≤ 1,4e-6 A abaixo)
  }
  // em pf: prioridade P (não é o padrão de pf) corta Q e muda o FP realizado; FP (o padrão de pf) o preserva
  const Pf = 2000, Qf = 2000 * tanPhi(0.7);
  checkPQ(await cpl1({ pqmode: 'pf', P: Pf, FP: 0.7, Imax: 25, priority: 'P' }), satP(Pf, Qf, Smax), CTOL, 'pf prioridade P');
  checkPQ(await cpl1({ pqmode: 'pf', P: Pf, FP: 0.7, Imax: 25, priority: 'FP' }), satFP(Pf, Qf, Smax), CTOL, 'pf prioridade FP');
  // Slim mais restritivo que Imax entra no mesmo disco: Smax = min(Slim, V̂·Imax/2)
  checkPQ(await cpl1({ pqmode: 'pq', P, Q, Imax: 25, Slim: 1500, priority: 'FP' }), satFP(P, Q, 1500), CTOL, 'Slim prioridade FP');
});

// trifásico: fonte vsine3 ideal (va = V̂·cos θ, vb e vc atrasadas e adiantadas de 120°), θ = ωt externo. P e Q totais = Σ das fases (v_k·i_k e
// i_k·V̂·sen(θ − φ_k)), com as correntes de linha medidas por amperímetros entre a fonte e a carga.
const C3V = 311.13, C3PH = [0, -2 * Math.PI / 3, 2 * Math.PI / 3], C3VLL = C3V * Math.sqrt(3) / Math.SQRT2;
async function cpl3(cp, { ports } = {}) {
  const r = await run([C('VS', 'vsine3', { a: 'sa', b: 'sb', c: 'sc', n: '0' }, { Vll: C3VLL, f: CF, phase: 90 }), C('G0', 'ground', { p: '0' }), C('TH', 'ramp', { y: 'th' }, { slope: CW, t0: 0 }),
    ...['a', 'b', 'c'].map((k) => C('AM' + k, 'ammeter', { p: 's' + k, n: 't' + k, i: 'i' + k })), ...['a', 'b', 'c'].map((k) => probe('i' + k)),
    C('CP3', 'cpl_ac3', { theta: 'th', ...(ports ?? { a: 'ta', b: 'tb', c: 'tc' }) }, { f: CF, Vmin: 10, Imax: 100, ...cp })],
  { tStop: 0.1, dt: CDT });
  const t = r.t, n = t.length; let P = 0, Q = 0; const Ik = {};
  ['a', 'b', 'c'].forEach((k, j) => {
    let pk = 0; const i = r.signals['i' + k];
    for (let s = n - 3 * CCYC; s < n; s++) { P += C3V * Math.cos(CW * t[s] + C3PH[j]) * i[s]; Q += C3V * Math.sin(CW * t[s] + C3PH[j]) * i[s]; pk = Math.max(pk, Math.abs(i[s])); }
    Ik[k] = pk;
  });
  return { P: P / (3 * CCYC), Q: Q / (3 * CCYC), Ik };
}

test('cpl_ac3 priority = FP: saturação radial no disco Smax = 1,5·V̂·Imax (alinhada), P e Q totais contra a §3.9; P e auto como controle', async () => {
  // V̂ = 311,13 V (fase, pico), Imax = 10 A ⇒ Smax = 4667 VA; pedido P = 5000 W, Q = 3000 var (S = 5831 VA)
  // Equilibrado e alinhado, sem estimador de amplitude (vd é a projeção instantânea): depois da correção de δ o erro observado é ~7e-15·S,
  // só ponto flutuante; tolerância 1e-13·S
  const Smax = 1.5 * C3V * 10, P = 5000, Q = 3000;
  assert.ok(Math.hypot(satP(P, Q, Smax)[0] - satFP(P, Q, Smax)[0], satP(P, Q, Smax)[1] - satFP(P, Q, Smax)[1]) > 100, 'P e FP dão pontos distintos');
  for (const [priority, want] of [['FP', satFP(P, Q, Smax)], ['P', satP(P, Q, Smax)], ['auto', satP(P, Q, Smax)]]) {
    const m = await cpl3({ pqmode: 'pq', P, Q, Imax: 10, priority });
    checkPQ(m, want, 1e-13, `trifásico prioridade ${priority}`);
    for (const k of ['a', 'b', 'c']) near(m.Ik[k], 10, 5e-5, `${priority}: corrente de linha ${k} no limite`);   // pico amostrado (observado ≤ 6,2e-6 A abaixo)
  }
  // em pf o padrão (auto) já é FP: o mesmo ponto com priority escrito ou não
  const Qf = 5000 * tanPhi(0.8);
  checkPQ(await cpl3({ pqmode: 'pf', P, FP: 0.8, Imax: 10, priority: 'FP' }), satFP(P, Qf, Smax), 1e-13, 'trifásico pf FP');
});

test('cpl_ac3 phases = C: uma carga monofásica fase C–neutro com P e Q totais, ângulo θ + 120°; fases A e B sem corrente; B ligada ao fio C como controle', async () => {
  // docs/SEP-LATERALS.md §2: com phases ≠ ABC são cargas monofásicas, uma por fase em Y, com P e Q totais (aqui uma só carga leva tudo)
  const ports = { c: 'tc', n: '0' };
  for (const [pqmode, cp, want] of [['pq', { P: 1200, Q: 500 }, [1200, 500]], ['pf', { P: 900, FP: 0.6, qdir: 'cap' }, [900, -900 * tanPhi(0.6)]]]) {
    const m = await cpl3({ phases: 'C', pqmode, ...cp }, { ports });
    checkPQ(m, want, CTOL, `phases C ${pqmode}`);
    near(m.Ik.a, 0, 1e-12, 'fase a sem corrente'); near(m.Ik.b, 0, 1e-12, 'fase b sem corrente');   // exatamente 0 (observado)
    // pico da corrente da fase c = 2·S/V̂, com V̂ da estimativa de meio ciclo e o pico amostrado (observado ≤ 1,7e-3 A em 9,6 A)
    near(m.Ik.c, 2 * Math.hypot(...want) / C3V, 1e-2, 'pico da corrente da fase c = 2·S/V̂');
  }
  // controle negativo: phases = B ligada ao condutor c usa θ − 120° contra uma tensão em θ + 120° (δ = 240°): P e Q realizados giram de 240°
  const wrong = await cpl3({ phases: 'B', pqmode: 'pq', P: 1200, Q: 500 }, { ports: { b: 'tc', n: '0' } });
  assert.ok(Math.abs(wrong.P - 1200) > 500, `B no fio C não entrega P: ${wrong.P}`);
  const d = 4 * Math.PI / 3, [Pw, Qw] = [1200 * Math.cos(d) - 500 * Math.sin(d), 500 * Math.cos(d) + 1200 * Math.sin(d)];
  near(wrong.P, rot([Pw, Qw])[0], CTOL * 1300, 'B no fio C: P girado de 240°'); near(wrong.Q, rot([Pw, Qw])[1], CTOL * 1300, 'B no fio C: Q girado de 240°');
});
