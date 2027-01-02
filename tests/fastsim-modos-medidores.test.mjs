// Modos dos blocos de medidas que nenhum teste simulava (docs/validation/COBERTURA-MODOS.md), contra valores escritos aqui a partir das
// definições de docs/FAST-SIM.md ("Medidas elétricas" e "Período de amostragem dos blocos de medidas"), pelo caminho completo do motor:
// - harmonic_meter com hmaxList = 33 e 40 (contínuo e discreto): módulos, fases relativas, THD-F até hmax, eficaz e CC de um sinal sintetizado;
// - power_meter com Q de Budeanu e de Fryze, energia em kWh e domínio discreto; power_split discreto (IEEE 1459 e Budeanu);
// - rms_mean discreto (janela e passa-baixa) e pll discreta (frequência e ângulo travados numa senoide trifásica conhecida).
//
// Oráculo. Os sinais são somas de senoides com frequência, amplitude e fase escolhidas aqui, e o período de amostragem divide o período da
// fundamental em N partes exatas (N ≥ 4·(hmax + 1), para a FFT coerente de core/spectrum.js usar as próprias amostras, sem reamostrar). Então:
// - a FFT de N amostras por ciclo é exata para harmônicos h < N/2: módulos, fases, P1, Q1, S1, Q de Budeanu e THD-F saem das amplitudes escritas aqui;
// - eficazes, P e energia são integrais no tempo com o sinal LINEAR ENTRE AS AMOSTRAS (docs: "integrais trapezoidais", "v e i lineares entre as
//   amostras"; no discreto, "as mesmas contas sobre as amostras"). A integral de um ciclo de x·y, com x e y retas entre amostras de senoides do
//   harmônico h, é (Xp·Yp/2)·cos(φ)·g(h), com g(h) = (2 + cos(2πh/N))/3 (soma de h/6·(2x_k·y_k + x_k·y_{k+1} + x_{k+1}·y_k + 2x_{k+1}·y_{k+1})
//   sobre o ciclo; termos de harmônicos diferentes somam zero em ciclos inteiros). O fator g é calculado aqui, não tirado do motor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-modos-med-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const model = (components, sim) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...sim } });
const run = (components, sim, onLog) => runModel(model(components, sim), {}, { loader, onLog });
const probe = (n) => C('P_' + n, 'probe', { u: n }, { name: n });
const rel = (got, exp) => Math.abs(got - exp) / Math.max(1e-12, Math.abs(exp));
const close = (got, exp, tol, msg) => assert.ok(Math.abs(got - exp) <= tol * Math.max(1, Math.abs(exp)), `${msg}: ${got} != ${exp} (tol ${tol})`);
const absClose = (got, exp, tol, msg) => assert.ok(Math.abs(got - exp) <= tol, `${msg}: ${got} != ${exp} (tol abs ${tol})`);
const wrapRad = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const wrapDeg = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
// instantes gravados de um sinal (o discreto tem vetor de tempo próprio) e valor segurado no instante tq (última amostra com t <= tq)
const timesOf = (r, name) => Array.from(r.times?.[name] ?? r.t);
const at = (t, y, tq) => { let i = t.length - 1; while (i > 0 && t[i] > tq + 1e-12) i--; return y[i]; };
// fator da integral de um ciclo com o sinal linear entre amostras, N amostras por ciclo do harmônico 1 (ver o cabeçalho)
const g = (h, N) => (2 + Math.cos((2 * Math.PI * h) / N)) / 3;
// Tolerâncias: com N amostras exatas por ciclo o único erro é o arredondamento de ponto flutuante (FFT, somas e as senoides das fontes).
// Cada uma fica ~10x acima do maior erro medido (entre parênteses) nesta máquina.
const TOL_HM = 1e-12;       // relativa: mag, CC, rms1, THD-F e eficaz do harmonic_meter (6e-14)
const TOL_HM_ZERO = 5e-13;  // absoluta, mesma unidade de u: mag de harmônicos ausentes (3e-14)
const TOL_FASE = 2e-10;     // graus: fase relativa, que soma h·φ1 e cresce com h (1,4e-11 no 37º)
const TOL_PM = 3e-14;       // relativa: P, Q, S, FP, cos φ, Vrms, Irms do power_meter (2,6e-15)
const TOL_E = 2e-11;        // relativa à energia esperada: em kWh o erro vem do arredondamento de E0 = 0,25 kWh somado a ~1e-5 kWh (2e-12)
const TOL_PS = 3e-14;       // relativa à potência aparente S: saídas do power_split; DV, DI e DH vêm de diferenças de quadrados (3,4e-15)
const TOL_RMS = 2e-14;      // relativa: média e eficaz do rms_mean em janela (2e-15)
const TOL_LP = 5e-15;       // relativa: rms_mean passa-baixa (4e-16)
const TOL_PLL_F = 1e-11;    // Hz (7,6e-13)
const TOL_PLL_TH = 1e-12;   // rad (6e-14)
const TOL_PLL_V = 5e-14;    // relativa: amp e vd (5e-15)
const TOL_PLL_VQ = 1e-10;   // absoluta (V), vq com amplitude 300 (7,9e-12)
const TOL_ALIAS_F = 5e-10;  // Hz: com 6061 Hz os argumentos dos senos das fontes são 100 vezes maiores (3e-11)
const TOL_ALIAS_TH = 2e-11; // rad (1,5e-12)

const F1 = 60, NS = 240, TS = 1 / (F1 * NS), DT = TS / 3, NC = NS * 3;   // discreto: 240 amostras por ciclo; contínuo: passo TS/3, 720 por ciclo
const CYC = 2, W = CYC / F1;                                              // janela de 2 ciclos (1/30 s)
// soma de senos: [{ h, amp (pico), ph (graus, seno) }] → blocos sine + sum no sinal `y`
const sines = (y, parts, dc = 0) => {
  const names = parts.map((_, k) => `${y}${k}`);
  const comps = parts.map((p, k) => C(`S_${y}${k}`, 'sine', { y: names[k] }, { amp: p.amp, f: p.h * F1, phase: p.ph, offset: k === 0 ? dc : 0 }));
  const ports = Object.fromEntries(names.map((n, k) => [`u${k + 1}`, n]));
  return [...comps, C(`SU_${y}`, 'sum', { ...ports, y }, { signs: '+'.repeat(parts.length) })];
};
// fase "absoluta" de um seno na convenção de cosseno da FFT (sen(x + α) = cos(x + α − 90°))
const cosPhase = (p) => p.ph - 90;

// --- harmonic_meter: hmaxList = 33 e 40, contínuo e discreto -----------------------------------------------------------
// u = 1,5 + 100·sen(ωt) + 10·sen(3ωt + 30°) + 5·sen(5ωt − 20°) + 4·sen(37ωt + 50°) + 3·cos(NS·ωt)
// O 37º fica fora com hmax = 33 e dentro com 40. A última parcela tem a frequência de amostragem do discreto: amostrada a cada TS ela vale
// sempre 3 (vira CC); no contínuo (720 pontos por ciclo) é o harmônico 240, acima de hmax, e não entra na CC.
const HM_DC = 1.5, HM = [{ h: 1, amp: 100, ph: 0 }, { h: 3, amp: 10, ph: 30 }, { h: 5, amp: 5, ph: -20 }, { h: 37, amp: 4, ph: 50 }];
const HM_ALIAS = { h: NS, amp: 3, ph: 90 };

test('harmonic_meter, hmaxList 33 e 40, contínuo e discreto: largura hmax + 1, mag, fase relativa, THD-F até hmax, CC e eficaz contra o sinal sintetizado', async () => {
  for (const hmaxList of ['33', '40']) for (const domain of ['continuous', 'discrete']) {
    const hmax = Number(hmaxList), disc = domain === 'discrete', N = disc ? NS : NC;
    const r = await run([...sines('u', [...HM, HM_ALIAS], HM_DC),
      C('HM', 'harmonic_meter', { u: 'u' }, { f1: F1, cycles: CYC, hmaxList, domain, Ts: TS, show_rms: true, show_rms1: true, show_dc: true })], { tStop: 3.5 * W, dt: DT });
    const tag = `hmax ${hmax} ${domain}`;
    assert.equal(!!r.times.HM_thd, disc, `${tag}: só o discreto grava com vetor de tempo próprio`);
    assert.equal(r.signals.HM_mag.length, hmax + 1, `${tag}: largura de mag`);
    assert.equal(r.signals.HM_fase.length, hmax + 1, `${tag}: largura de fase`);
    const t = timesOf(r, 'HM_thd');
    for (const tq of [W + 2 * TS, 2 * W + 2 * TS, 3 * W + 2 * TS]) {   // depois de cada janela completa (a leitura aparece uma amostra depois do fim)
      const k = t.findIndex((x) => x >= tq - 1e-12);
      const mag = (h) => r.signals.HM_mag[h][k], fase = (h) => r.signals.HM_fase[h][k];
      // FFT exata das amostras (N ≥ 4·(hmax + 1) pontos por ciclo, sem reamostrar): só arredondamento
      for (const p of HM) {
        if (p.h > hmax) continue;
        close(mag(p.h), p.amp / Math.SQRT2, TOL_HM, `${tag} mag[${p.h}]`);
        const want = wrapDeg(cosPhase(p) - p.h * cosPhase(HM[0]));   // fase relativa à fundamental: φh − h·φ1
        absClose(wrapDeg(fase(p.h) - want), 0, TOL_FASE, `${tag} fase[${p.h}] = ${fase(p.h)}, esperado ${want}`);
      }
      for (const h of [2, 4, 6, 33]) absClose(mag(h), 0, TOL_HM_ZERO, `${tag} mag[${h}] (ausente)`);
      assert.equal(fase(1), 0);
      const dc = HM_DC + (disc ? HM_ALIAS.amp : 0);                  // no discreto a parcela na frequência de amostragem é CC
      close(mag(0), dc, TOL_HM, `${tag} mag[0]`);
      close(r.signals.HM_dc[k], dc, TOL_HM, `${tag} dc`);
      close(r.signals.HM_rms1[k], 100 / Math.SQRT2, TOL_HM, `${tag} rms1`);
      const inc = HM.filter((p) => p.h >= 2 && p.h <= hmax), thdf = (100 * Math.hypot(...inc.map((p) => p.amp))) / 100;
      close(r.signals.HM_thd[k], thdf, TOL_HM, `${tag} THD-F`);
      // controle negativo: com hmax = 33 o 37º não entra no THD-F (incluí-lo muda o valor em ~6 %)
      if (hmax === 33) assert.ok(rel(r.signals.HM_thd[k], Math.hypot(10, 5, 4)) > 0.05, `${tag}: o 37º entrou no THD-F`);
      // eficaz total da janela: integral do quadrado com o sinal linear entre amostras (fator g, ver o cabeçalho)
      const ms = dc * dc + [...HM, ...(disc ? [] : [HM_ALIAS])].reduce((s, p) => s + (p.amp * p.amp / 2) * g(p.h, N), 0);
      close(r.signals.HM_rms[k], Math.sqrt(ms), TOL_HM, `${tag} rms`);
    }
  }
});

test('harmonic_meter discreto: gravado nos instantes k·Ts, leitura segura entre eles e trocada só uma amostra depois do fim de cada janela; 0 antes da primeira', async () => {
  const r = await run([...sines('u', HM, HM_DC), C('HM', 'harmonic_meter', { u: 'u' }, { f1: F1, cycles: CYC, hmaxList: '40', domain: 'discrete', Ts: TS })], { tStop: 3.5 * W, dt: DT });
  const t = timesOf(r, 'HM_thd'), y = r.signals.HM_thd, M = Math.round(W / TS);
  assert.ok(r.times.HM_thd, 'sinal discreto com vetor de tempo próprio');
  for (let i = 1; i < t.length; i++) close(t[i] - t[i - 1], TS, 1e-9, 'passo dos instantes gravados');
  const changes = [];
  for (let i = 1; i < y.length; i++) if (y[i] !== y[i - 1]) changes.push(Math.round(t[i] / TS));
  // em regime as janelas seguintes dão o mesmo valor (a menos de arredondamento): toda troca cai numa fronteira, e a primeira é a da 1ª janela
  assert.equal(changes[0], M + 1, 'primeira leitura uma amostra depois do fim da primeira janela');
  for (const k of changes) assert.ok([M + 1, 2 * M + 1, 3 * M + 1].includes(k), `troca fora de uma fronteira de janela: amostra ${k}`);
  assert.equal(at(t, y, W), 0, 'antes da primeira janela completa a saída vale 0');
  // troca de valor a cada janela: um sinal com amplitude em rampa dá THD diferente em cada janela
  const r2 = await run([...sines('a', [{ h: 1, amp: 100, ph: 0 }]), C('R', 'ramp', { y: 'rr' }, { slope: 300 }),
    C('S3', 'sine', { y: 's3' }, { amp: 1, f: 3 * F1, phase: 0 }), C('PR', 'product', { u1: 'rr', u2: 's3', y: 'b' }, {}),
    C('SU', 'sum', { u1: 'a', u2: 'b', y: 'u' }, { signs: '++' }), C('HM', 'harmonic_meter', { u: 'u' }, { f1: F1, cycles: CYC, hmaxList: '33', domain: 'discrete', Ts: TS })], { tStop: 3.5 * W, dt: DT });
  const t2 = timesOf(r2, 'HM_thd'), y2 = r2.signals.HM_thd, ch2 = [];
  for (let i = 1; i < y2.length; i++) if (y2[i] !== y2[i - 1]) ch2.push(Math.round(t2[i] / TS));
  assert.deepEqual(ch2, [M + 1, 2 * M + 1, 3 * M + 1], 'uma troca por janela, uma amostra depois do fim dela');
});

// --- power_meter e power_split ----------------------------------------------------------------------------------------
// v = 300·sen(ωt) + 30·sen(3ωt + 40°) + 15·sen(5ωt − 10°); i = 10·sen(ωt − 35°) + 3·sen(3ωt − 60°) + 2·sen(7ωt + 25°)
// φh = ângulo de Vh − ângulo de Ih (carga: P > 0): φ1 = 35°, φ3 = 100° (o 5º só na tensão e o 7º só na corrente não dão potência).
const PV = [{ h: 1, amp: 300, ph: 0 }, { h: 3, amp: 30, ph: 40 }, { h: 5, amp: 15, ph: -10 }];
const PI_ = [{ h: 1, amp: 10, ph: -35 }, { h: 3, amp: 3, ph: -60 }, { h: 7, amp: 2, ph: 25 }];
const RAD = Math.PI / 180;
// grandezas esperadas, pelas definições, para N amostras por ciclo (FFT exata; integrais com o fator g)
function powerRef(N) {
  const ms = (parts) => parts.reduce((s, p) => s + (p.amp * p.amp / 2) * g(p.h, N), 0);
  const Vrms = Math.sqrt(ms(PV)), Irms = Math.sqrt(ms(PI_)), S = Vrms * Irms;
  let P = 0, PB = 0, QB = 0;
  for (const v of PV) {
    const i = PI_.find((x) => x.h === v.h);
    if (!i) continue;
    const Sh = (v.amp * i.amp) / 2, phi = (v.ph - i.ph) * RAD;
    P += Sh * Math.cos(phi) * g(v.h, N); PB += Sh * Math.cos(phi); QB += Sh * Math.sin(phi);
  }
  const V1 = PV[0].amp / Math.SQRT2, I1 = PI_[0].amp / Math.SQRT2, phi1 = (PV[0].ph - PI_[0].ph) * RAD;
  const S1 = V1 * I1, P1 = S1 * Math.cos(phi1), Q1 = S1 * Math.sin(phi1);
  const VH = Math.sqrt(Vrms ** 2 - V1 ** 2), IH = Math.sqrt(Irms ** 2 - I1 ** 2), PH = P - P1;
  return { Vrms, Irms, S, P, PB, QB, D: Math.sqrt(S * S - P * P - QB * QB), N: Math.sqrt(S * S - P * P), FP: P / S, cosphi: Math.cos(phi1),
    P1, Q1, S1, PH, SN: Math.sqrt(S * S - S1 * S1), DI: V1 * IH, DV: VH * I1, DH: Math.sqrt((VH * IH) ** 2 - PH ** 2) };
}
const powerSrc = () => [...sines('v', PV), ...sines('i', PI_)];

test('power_meter: Q de IEEE 1459, Budeanu e Fryze, contínuo e discreto, contra as definições (P, S, FP, cos φ, Vrms, Irms)', async () => {
  for (const domain of ['continuous', 'discrete']) {
    const N = domain === 'discrete' ? NS : NC, ref = powerRef(N);
    const want = { ieee1459: ref.Q1, budeanu: ref.QB, fryze: ref.N };
    for (const method of ['ieee1459', 'budeanu', 'fryze']) {
      const r = await run([...powerSrc(), C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', f1: F1, cycles: CYC, method, domain, Ts: TS, show_Vrms: true, show_Irms: true })],
        { tStop: 2.5 * W, dt: DT });
      const tag = `${method} ${domain}`, t = timesOf(r, 'WM_Q');
      assert.equal(!!r.times.WM_Q, domain === 'discrete', `${tag}: só o discreto grava com vetor de tempo próprio`);
      for (const tq of [W + 2 * TS, 2 * W + 2 * TS]) {
        const v = (n) => at(t, r.signals[`WM_${n}`], tq);
        // P1, Q1 e Budeanu pela FFT exata; P, S, Vrms, Irms e N de Fryze pelas integrais com o fator g
        close(v('Q'), want[method], TOL_PM, `${tag} Q`);
        close(v('P'), ref.P, TOL_PM, `${tag} P`);
        close(v('S'), ref.S, TOL_PM, `${tag} S`);
        close(v('FP'), ref.FP, TOL_PM, `${tag} FP`);
        close(v('cosphi'), ref.cosphi, TOL_PM, `${tag} cos φ`);
        close(v('Vrms'), ref.Vrms, TOL_PM, `${tag} Vrms`);
        close(v('Irms'), ref.Irms, TOL_PM, `${tag} Irms`);
      }
      assert.equal(at(t, r.signals.WM_Q, W - TS), 0, `${tag}: 0 antes da primeira janela`);
    }
    // controle negativo: as três definições de Q diferem bem mais que a tolerância neste sinal (3º harmônico com φ3 = 100°)
    assert.ok(rel(ref.QB, ref.Q1) > 0.01 && rel(ref.N, ref.Q1) > 0.01 && rel(ref.N, ref.QB) > 0.01, JSON.stringify(want));
  }
});

test('power_meter: energia em kWh (E0 na mesma unidade) e em Wh, amostrada no fim de cada janela: E0 + P·t/3,6e6 e P·t/3600, contínuo e discreto', async () => {
  for (const domain of ['continuous', 'discrete']) {
    const P = powerRef(domain === 'discrete' ? NS : NC).P;
    for (const [unit, k, E0] of [['kWh', 1 / 3.6e6, 0.25], ['Wh', 1 / 3600, 0]]) {
      const r = await run([...powerSrc(), C('WM', 'power_meter', { v: 'v', i: 'i' }, { input: 'signals', f1: F1, cycles: CYC, unit, E0, domain, Ts: TS, show_Ep: true })],
        { tStop: 3.5 * W, dt: DT });
      const t = timesOf(r, 'WM_E'), tag = `${unit} ${domain}`;
      assert.equal(at(t, r.signals.WM_E, W - TS), E0, `${tag}: E0 antes da primeira janela`);
      for (const m of [1, 2, 3]) {
        const tq = m * W + 2 * TS;
        // ∫p dt em ciclos inteiros = P·t (P com o fator g das integrais lineares entre amostras)
        close(at(t, r.signals.WM_E, tq) - E0, P * m * W * k, TOL_E * P * m * W * k, `${tag} E em ${m} janela(s)`);
        assert.ok(at(t, r.signals.WM_Ep, tq) >= at(t, r.signals.WM_E, tq) - E0 - 1e-15, `${tag}: Ep ≥ E líquida`);
      }
      // controle negativo: a mesma energia em J daria um número 3,6e6 (kWh) ou 3600 (Wh) vezes maior
      assert.ok(Math.abs(at(t, r.signals.WM_E, 3 * W + 2 * TS) - E0 - P * 3 * W) > 0.5 * P * 3 * W, `${tag}: parece estar em J`);
    }
  }
});

test('power_split discreto: IEEE 1459 (P1, Q1, S1, PH, SN, DI, DV, DH, FP, cos φ) e Budeanu (P, Q, D) contra as definições', async () => {
  const ref = powerRef(NS);
  const r = await run([...powerSrc(),
    C('PS', 'power_split', { v: 'v', i: 'i' }, { input: 'signals', f1: F1, cycles: CYC, domain: 'discrete', Ts: TS }),
    C('PB', 'power_split', { v: 'v', i: 'i' }, { input: 'signals', f1: F1, cycles: CYC, method: 'budeanu', domain: 'discrete', Ts: TS })], { tStop: 2.5 * W, dt: DT });
  assert.ok(r.times.PS_P1 && r.times.PB_D, 'saídas discretas, com vetor de tempo próprio');
  for (const tq of [W + 2 * TS, 2 * W + 2 * TS]) {
    const v = (n) => at(timesOf(r, n), r.signals[n], tq);
    // VH e IH saem de Vrms² − V1² (com o fator g em Vrms): DV, DI e DH medidos contra as mesmas definições
    for (const k of ['P1', 'Q1', 'S1', 'PH', 'SN', 'DI', 'DV', 'DH']) absClose(v(`PS_${k}`), ref[k], TOL_PS * ref.S, `PS ${k}`);
    close(v('PS_FP'), ref.FP, TOL_PS, 'FP');
    close(v('PS_cosphi'), ref.cosphi, TOL_PS, 'cos φ');
    close(v('PB_P'), ref.P, TOL_PS, 'Budeanu P');
    close(v('PB_Q'), ref.QB, TOL_PS, 'Budeanu Q');
    absClose(v('PB_D'), ref.D, TOL_PS * ref.S, 'Budeanu D');
    // identidade da IEEE 1459 fechada com as saídas do bloco: S² = P1² + Q1² + PH² + DH² + DI² + DV²
    const S2 = ['P1', 'Q1', 'PH', 'DH', 'DI', 'DV'].reduce((s, k) => s + v(`PS_${k}`) ** 2, 0);
    close(Math.sqrt(S2), ref.S, TOL_PS, 'S pela soma da IEEE 1459');
  }
  // controle negativo: o Q de Budeanu soma o 3º harmônico e não é o Q1 da fundamental
  assert.ok(rel(ref.QB, ref.Q1) > 0.01);
});

// --- rms_mean discreto ------------------------------------------------------------------------------------------------
test('rms_mean discreto, janela: média e eficaz de 2,5 + 10·sen(ωt) + 2·sen(3ωt + 45°) nas amostras; parcela na frequência de amostragem vira CC só no discreto', async () => {
  const parts = [{ h: 1, amp: 10, ph: 0 }, { h: 3, amp: 2, ph: 45 }], DCv = 2.5, alias = { h: NS, amp: 1.5, ph: 90 };   // 1,5·cos(NS·ωt)
  for (const domain of ['discrete', 'continuous']) {
    const disc = domain === 'discrete', N = disc ? NS : NC;
    const r = await run([...sines('u', [...parts, alias], DCv), C('M', 'rms_mean', { u: 'u', rms: 'r', mean: 'm' }, { method: 'window', f1: F1, window: W, domain, Ts: TS }), probe('r'), probe('m')],
      { tStop: 2.5 * W, dt: DT });
    const tr = timesOf(r, 'r'), tm = timesOf(r, 'm'), dc = DCv + (disc ? alias.amp : 0);
    const ms = dc * dc + [...parts, ...(disc ? [] : [alias])].reduce((s, p) => s + (p.amp * p.amp / 2) * g(p.h, N), 0);
    for (const tq of [W + 2 * TS, 2 * W + 2 * TS]) {
      // média exata (senoides somam zero em ciclos inteiros); eficaz com o fator g
      close(at(tm, r.signals.m, tq), dc, TOL_RMS, `${domain} média`);
      close(at(tr, r.signals.r, tq), Math.sqrt(ms), TOL_RMS, `${domain} eficaz`);
    }
    if (disc) {
      assert.ok(r.times.r && r.times.m, 'saídas discretas, com vetor de tempo próprio');
      for (let i = 1; i < tr.length; i++) close(tr[i] - tr[i - 1], TS, 1e-9, 'passo dos instantes gravados');
    }
  }
});

test('rms_mean discreto, passa-baixa de 1ª ordem: degrau de 4 dá média 4·(1 − e^(−t/τ)) e eficaz 4·√(1 − e^(−t/τ)) nos instantes k·Ts, seguros entre eles', async () => {
  const c = 4, tau = 2e-3, Ts = 1e-4, dt = Ts / 4;
  const r = await run([C('K', 'constant', { y: 'u' }, { value: c }), C('M', 'rms_mean', { u: 'u', rms: 'r', mean: 'm' }, { method: 'lowpass', tau, order: 1, domain: 'discrete', Ts }), probe('r'), probe('m')],
    { tStop: 0.01, dt });
  const t = timesOf(r, 'm'), tr = timesOf(r, 'r');
  assert.ok(r.times.m, 'saída discreta');
  for (let i = 0; i < t.length; i++) {
    if (i > 0) close(t[i] - t[i - 1], Ts, 1e-9, 'passo dos instantes gravados');
    // o filtro discretizado com a = e^(−Ts/τ) tem a resposta ao degrau do contínuo exatamente nos instantes de amostra; a leitura de k·Ts
    // usa as amostras até (k − 1)·Ts (sem passagem direta) e a primeira amostra (t = 0) só guarda o valor: y(k·Ts) = c·(1 − e^(−(k−1)·Ts/τ))
    const k = Math.round(t[i] / Ts), x = 1 - Math.exp(-Math.max(0, k - 1) * Ts / tau);
    close(r.signals.m[i], c * x, TOL_LP, `média em ${t[i]}`);
    close(at(tr, r.signals.r, t[i]), c * Math.sqrt(x), TOL_LP, `eficaz em ${t[i]}`);
  }
  // controle negativo: sem o atraso de uma amostra (saída com passagem direta) a curva ficaria deslocada bem além da tolerância
  const k = 10; assert.ok(Math.abs(at(t, r.signals.m, k * Ts) - c * (1 - Math.exp(-k * Ts / tau))) > 1e-3);
});

// --- pll discreta ------------------------------------------------------------------------------------------------------
// abc equilibrado de sequência positiva, va = 300·cos(2π·fin·t + 0,3): a convenção (docs) dá θ = 2π·fin·t + 0,3. Ts = 1/6000 s (100 por ciclo de 60 Hz).
const pllSrc = (fin) => [...[0, 1, 2].map((k) => C('S' + k, 'sine', { y: 'x' + k }, { amp: 300, f: fin, phase: (0.3 + Math.PI / 2 - (2 * Math.PI * k) / 3) / RAD })),
  C('MX', 'mux', { u1: 'x0', u2: 'x1', u3: 'x2', y: 'abc' }, { n: 3 })];
const pll = (domain, Ts) => C('PLL', 'pll', { abc: 'abc', theta: 'th', f: 'f', vd: 'vd', vq: 'vq', amp: 'amp', locked: 'lk' },
  { fases: '3', f1: 60, domain, Ts, show_vd: true, show_vq: true, show_amp: true, show_locked: true });
const pllProbes = ['th', 'f', 'vd', 'vq', 'amp', 'lk'].map(probe);

test('pll discreta (SRF): trava em 61 Hz com f1 = 60, θ = 2π·61·t + 0,3 em cada instante k·Ts, amp = vd = 300, vq = 0, travada; gravada a cada Ts', async () => {
  const Ts = 1 / 6000;
  const r = await run([...pllSrc(61), pll('discrete', Ts), ...pllProbes], { tStop: 0.5, dt: Ts / 4 });
  const t = timesOf(r, 'th');
  assert.ok(r.times.th && r.times.f, 'saídas discretas');
  assert.equal(t.length, Math.round(0.5 / Ts) + 1);
  for (let i = 1; i < t.length; i++) close(t[i] - t[i - 1], Ts, 1e-9, 'passo dos instantes gravados');
  for (let i = 0; i < t.length; i++) {
    if (t[i] < 0.4) continue;   // depois do transitório de aquisição (fnat = 20 Hz, ζ = 0,707: ~0,1 s)
    // em regime o SRF discreto é exato (Clarke e Park algébricos; θ(k+1) = θ(k) + ω·Ts): só arredondamento
    absClose(r.signals.f[i], 61, TOL_PLL_F, `PLL f em ${t[i]}`);
    absClose(wrapRad(r.signals.th[i] - (2 * Math.PI * 61 * t[i] + 0.3)), 0, TOL_PLL_TH, `PLL θ em ${t[i]}`);
    close(at(timesOf(r, 'amp'), r.signals.amp, t[i]), 300, TOL_PLL_V, 'PLL amp');
    close(at(timesOf(r, 'vd'), r.signals.vd, t[i]), 300, TOL_PLL_V, 'PLL vd');
    absClose(at(timesOf(r, 'vq'), r.signals.vq, t[i]), 0, TOL_PLL_VQ, 'PLL vq');
    assert.equal(at(timesOf(r, 'lk'), r.signals.lk, t[i]), 1, 'travada');
  }
});

test('pll discreta lê só nos instantes k·Ts: 6061 Hz amostrado a 6 kHz é 61 Hz e trava; a contínua não trava (controle negativo)', async () => {
  const Ts = 1 / 6000, fin = 6000 + 61;
  const rd = await run([...pllSrc(fin), pll('discrete', Ts), ...pllProbes], { tStop: 0.5, dt: Ts / 4 });
  const td = timesOf(rd, 'th'), i = td.length - 1;
  absClose(rd.signals.f[i], 61, TOL_ALIAS_F, 'alias f');
  absClose(wrapRad(rd.signals.th[i] - (2 * Math.PI * 61 * td[i] + 0.3)), 0, TOL_ALIAS_TH, 'alias θ');
  assert.equal(rd.signals.lk[i], 1);
  const rc = await run([...pllSrc(fin), pll('continuous', Ts), ...pllProbes], { tStop: 0.5, dt: Ts / 4 });
  const j = rc.t.length - 1;
  assert.equal(rc.signals.lk[j], 0, 'contínua: não trava fora da faixa');
  assert.ok(Math.abs(rc.signals.f[j] - 61) > 5, `contínua: f = ${rc.signals.f[j]} (satura na faixa de ±20 %)`);
});
