// Medidas de potência e energia de tensão e corrente amostradas (núcleo compartilhado, sem dependência de interface).
// Usado pela função pq do EEVL Scripts (script/runtime/fn-analysis.js) e reaproveitável pelos medidores do Fast Sim.
// Módulo ESM puro; erros de validação são RangeError/TypeError. Fundamentos (didáticos; a IEEE 1459 e a IEC 61000-4-7/-30 são
// referências, sem declaração de conformidade):
//
//  - v(t) e i(t) são lineares por partes entre as amostras (como em windowMeasures): as integrais de v·i, v² e i² são EXATAS para
//    esse modelo (por segmento, ∫ v·i = h·(2 v0 i0 + v0 i1 + v1 i0 + 2 v1 i1)/6), valem para passo variável e dão P exata em ciclos inteiros.
//  - Convenção de carga: P > 0 quando a energia vai da fonte (v) para a carga (i entrando pelo terminal positivo de v).
//    φ1 = ângulo de V1 menos o de I1 (corrente atrasada ⇒ φ1 > 0, Q1 > 0, carga indutiva).
//  - Janela padrão 200 ms: 10 ciclos em 50 Hz e 12 em 60 Hz (spectrum.js, measurementWindow); em outras frequências, 10 ciclos.
//  - S = Vrms·Irms (total); P = média de v·i (total); FP = P/S (fator de potência verdadeiro, usa totais);
//    cos φ = P1/S1 (fator de deslocamento, só da fundamental). São duas saídas distintas; só coincidem em senoide pura.
//  - Q (a saída "Q") depende do método: ieee1459 → Q1 (com sinal, da fundamental; padrão); budeanu → Q_B = Σ V_h I_h sen φ_h;
//    fryze → N = √(S² − P²) (sem sinal). Em corrente contínua (mode 'dc') Q = 0.
//  - IEEE 1459-2010: S² = S1² + SN²; S1² = P1² + Q1²; SN² = DI² + DV² + SH²; SH² = PH² + DH²; P = P1 + PH;
//    DI = V1·IH, DV = VH·I1, SH = VH·IH, com VH² = Vrms² − V1² (inclui DC, harmônicos e o que passar de hmax).
//    Identidade de fechamento: S² = P1² + Q1² + PH² + DH² + DI² + DV² (e S² = P² + N²).
//  - Fryze: i = i_a + i_q, i_a = (P/Vrms²)·v (parcela ativa); Irms² = Ia² + Iq², N = Vrms·Iq.
//  - Budeanu: P = Σ V_h I_h cos φ_h (inclui DC), Q_B = Σ V_h I_h sen φ_h, D_B = √(S² − P² − Q_B²).
//  - Energia: E = ∫ v·i dt integrada passo a passo, independente da janela; E+ = ∫ p⁺ dt (consumida), E− = ∫ p⁻ dt (devolvida,
//    em módulo), E = E0 + E+ − E−. Saída em J, Wh ou kWh.

import { checkSignal, interpAt, measurementWindow, periodWindow, harmonics, MAX_HARMONICS } from './spectrum.js';

export const METHODS = Object.freeze(['ieee1459', 'fryze', 'budeanu']);
export const ENERGY_UNITS = Object.freeze({ J: 1, Wh: 1 / 3600, kWh: 1 / 3.6e6 });
const SQRT1_2 = Math.SQRT1_2;
const RAD2DEG = 180 / Math.PI;

const wrapPi = (a) => { const r = a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); return r <= -Math.PI ? r + 2 * Math.PI : r; };

function checkPair(t, v, i) {
  checkSignal(t, v);
  checkSignal(t, i);
}

/** Pontos de uma janela [a, b]: as amostras internas mais as extremidades interpoladas. */
function gridWindow(t, v, i, a, b) {
  const ts = [a]; const vs = [interpAt(t, v, a)]; const is = [interpAt(t, i, a)];
  for (let k = 0; k < t.length; k++) if (t[k] > a && t[k] < b) { ts.push(t[k]); vs.push(v[k]); is.push(i[k]); }
  ts.push(b); vs.push(interpAt(t, v, b)); is.push(interpAt(t, i, b));
  return { ts, vs, is };
}

/** Integrais exatas (v, i lineares por partes) de v·i, v² e i² em [a, b]. */
function integrals(t, v, i, a, b) {
  const g = gridWindow(t, v, i, a, b);
  let vi = 0; let vv = 0; let ii = 0;
  for (let k = 1; k < g.ts.length; k++) {
    const h = g.ts[k] - g.ts[k - 1]; const v0 = g.vs[k - 1]; const v1 = g.vs[k]; const i0 = g.is[k - 1]; const i1 = g.is[k];
    vi += (h * (2 * v0 * i0 + v0 * i1 + v1 * i0 + 2 * v1 * i1)) / 6;
    vv += (h * (v0 * v0 + v0 * v1 + v1 * v1)) / 3;
    ii += (h * (i0 * i0 + i0 * i1 + i1 * i1)) / 3;
  }
  return { vi, vv, ii, T: b - a };
}

/**
 * Valores de potência de v e i numa janela.
 * opts: f1 (Hz; obrigatório em mode 'ac'), mode ('ac' padrão | 'dc'), method (METHODS; padrão 'ieee1459'), hmax (padrão 50),
 * cycles | seconds (janela; padrão 200 ms em 50/60 Hz, ver measurementWindow), tend (fim da janela; padrão fim do sinal).
 * Em mode 'dc' a janela é `seconds` (padrão: todo o sinal) terminando em tend, sem harmônicos.
 * Devolve { P, Q, S, FP, cosphi, P1, Q1, S1, N, Vrms, Irms, V1, I1, phi1 (graus), thdv, thdi (%), method, window, ieee1459, fryze, budeanu, warnings }.
 */
export function powerMeasures(t, v, i, opts = {}) {
  const { f1, mode = 'ac', method = 'ieee1459', hmax = 50 } = opts;
  checkPair(t, v, i);
  if (!METHODS.includes(method)) throw new RangeError(`método '${method}' desconhecido (use ${METHODS.join(', ')}).`);
  if (mode !== 'ac' && mode !== 'dc') throw new RangeError("mode deve ser 'ac' ou 'dc'.");
  const hi = Math.min(opts.tend ?? t[t.length - 1], t[t.length - 1]);
  const warnings = [];
  let a; let b = hi; let win = null;
  if (mode === 'dc') {
    a = opts.seconds === undefined ? Math.max(opts.tstart ?? t[0], t[0]) : hi - opts.seconds;
    if (opts.seconds !== undefined && !(opts.seconds > 0)) throw new RangeError('a janela em segundos deve ser positiva.');
    if (a < t[0] - 1e-12) throw new RangeError('o sinal é mais curto que a janela pedida.');
    a = Math.max(a, t[0]);
  } else {
    if (!Number.isInteger(hmax) || hmax < 1 || hmax > MAX_HARMONICS) throw new RangeError(`hmax deve ser um inteiro de 1 a ${MAX_HARMONICS}.`);
    win = measurementWindow(f1, { cycles: opts.cycles, seconds: opts.seconds });
    if (!win.integer) throw new RangeError(`a janela de ${win.seconds} s não contém número inteiro de ciclos de ${f1} Hz; use 'cycles'.`);
    const w = periodWindow(t, f1, { tend: hi, periods: win.cycles });
    a = w.start; b = w.end;
  }
  if (!(a < b)) throw new RangeError('a janela de tempo é vazia.');

  const I = integrals(t, v, i, a, b);
  const P = I.vi / I.T; const Vrms = Math.sqrt(I.vv / I.T); const Irms = Math.sqrt(I.ii / I.T);
  const S = Vrms * Irms;
  const N = Math.sqrt(Math.max(0, S * S - P * P));
  const FP = S > 0 ? P / S : NaN;
  const base = { P, S, FP, N, Vrms, Irms, f1: mode === 'ac' ? f1 : NaN, method, window: win ? { ...win, start: a, end: b } : { start: a, end: b, seconds: b - a }, warnings };

  if (mode === 'dc') {
    return { ...base, Q: 0, cosphi: FP, P1: P, Q1: 0, S1: S, V1: Vrms, I1: Irms, phi1: 0, thdv: 0, thdi: 0,
      ieee1459: null, fryze: fryze(P, Vrms, Irms), budeanu: null };
  }

  let maxdt = 0;
  for (let k = 1; k < t.length; k++) maxdt = Math.max(maxdt, t[k] - t[k - 1]);
  if (maxdt > 1 / (2 * hmax * f1)) warnings.push({ code: 'undersampled', message: `passo máximo de ${maxdt} s é maior que 1/(2·hmax·f1) = ${1 / (2 * hmax * f1)} s: harmônicos altos ficam sem resolução (aliasing).` });

  const hv = harmonics(t, v, f1, hmax, { tstart: a, tend: b, periods: win.cycles });
  const hc = harmonics(t, i, f1, hmax, { tstart: a, tend: b, periods: win.cycles });
  const Vh = hv.A.map((x) => x * SQRT1_2); const Ih = hc.A.map((x) => x * SQRT1_2);
  const phi = hv.phaseAbs.map((p, k) => wrapPi(p - hc.phaseAbs[k]));
  const V1 = Vh[0]; const I1 = Ih[0]; const phi1 = phi[0];
  const S1 = V1 * I1; const P1 = S1 * Math.cos(phi1); const Q1 = S1 * Math.sin(phi1);
  const cosphi = S1 > 0 ? P1 / S1 : NaN;
  const VH = Math.sqrt(Math.max(0, Vrms * Vrms - V1 * V1)); const IH = Math.sqrt(Math.max(0, Irms * Irms - I1 * I1));
  const SN = Math.sqrt(Math.max(0, S * S - S1 * S1));
  const DI = V1 * IH; const DV = VH * I1; const SH = VH * IH; const PH = P - P1;
  const DH = Math.sqrt(Math.max(0, SH * SH - PH * PH));
  let QB = 0; let PB = hv.dc * hc.dc;
  for (let k = 0; k < hmax; k++) { QB += Vh[k] * Ih[k] * Math.sin(phi[k]); PB += Vh[k] * Ih[k] * Math.cos(phi[k]); }
  const DB = Math.sqrt(Math.max(0, S * S - P * P - QB * QB));
  const Q = method === 'ieee1459' ? Q1 : method === 'budeanu' ? QB : N;
  return { ...base, Q, cosphi, P1, Q1, S1, V1, I1, phi1: phi1 * RAD2DEG,
    thdv: V1 > 0 ? (100 * Math.sqrt(Vh.slice(1).reduce((s, x) => s + x * x, 0))) / V1 : NaN,
    thdi: I1 > 0 ? (100 * Math.sqrt(Ih.slice(1).reduce((s, x) => s + x * x, 0))) / I1 : NaN,
    ieee1459: { P1, Q1, S1, SN, PH, DI, DV, DH, SH, VH, IH, N },
    fryze: fryze(P, Vrms, Irms),
    budeanu: { P: PB, Q: QB, D: DB } };
}

/** Decomposição de Fryze: corrente ativa (P/Vrms), corrente não ativa e N = Vrms·Iq. */
function fryze(P, Vrms, Irms) {
  const Ia = Vrms > 0 ? Math.abs(P) / Vrms : 0;
  const Iq = Math.sqrt(Math.max(0, Irms * Irms - Ia * Ia));
  return { Ia, Iq, N: Vrms * Iq };
}

/**
 * Medidas em janelas consecutivas SEM sobreposição, a partir de t[0] (ou opts.t0), como o medidor do Fast Sim: uma leitura por janela,
 * a janela parcial final é descartada. Janela: cycles | seconds (padrão: measurementWindow(f1)); em mode 'dc', seconds (padrão 0,2 s).
 * Simulação mais curta que a janela não é erro: devolve zero leituras e um aviso { code: 'shortSimulation' }.
 * Devolve { t (fim de cada janela), results (powerMeasures de cada janela), windowSeconds, warnings }.
 */
export function powerSeries(t, v, i, opts = {}) {
  checkPair(t, v, i);
  const { f1, mode = 'ac' } = opts;
  const win = mode === 'dc' ? { seconds: opts.seconds ?? 0.2 } : measurementWindow(f1, { cycles: opts.cycles, seconds: opts.seconds });
  if (!(win.seconds > 0)) throw new RangeError('a janela deve ser positiva.');
  const t0 = opts.t0 ?? t[0];
  const n = Math.floor((t[t.length - 1] - t0) / win.seconds + 1e-9);
  const warnings = [];
  if (n < 1) warnings.push({ code: 'shortSimulation', message: `a simulação (${(t[t.length - 1] - t0).toPrecision(4)} s) é mais curta que a janela de ${win.seconds.toPrecision(4)} s: nenhuma leitura. Simule por mais tempo ou reduza a janela.` });
  const tt = []; const results = [];
  for (let k = 1; k <= n; k++) {
    const end = Math.min(t0 + k * win.seconds, t[t.length - 1]);
    const r = powerMeasures(t, v, i, { ...opts, tend: end, seconds: mode === 'dc' ? win.seconds : undefined, cycles: mode === 'dc' ? undefined : win.cycles });
    if (k === 1) warnings.push(...r.warnings);
    tt.push(end); results.push(r);
  }
  return { t: tt, results, windowSeconds: win.seconds, warnings };
}

/** Integral exata em s ∈ [0, 1] de p(s) = (v0 + dv·s)(i0 + di·s), separada em parte positiva e negativa (módulo), vezes h.
 *  Exportada para os medidores que acumulam a energia passo a passo (Fast Sim): devolve { pos, neg } em J (v em V, i em A, h em s). */
export function splitIntegral(h, v0, i0, v1, i1) {
  const dv = v1 - v0; const di = i1 - i0;
  const A = dv * di; const B = v0 * di + dv * i0; const C = v0 * i0;
  const p = (s) => (A * s + B) * s + C;
  const cuts = [0];
  if (A !== 0) {
    const disc = B * B - 4 * A * C;
    if (disc > 0) {
      const sq = Math.sqrt(disc); const q = -0.5 * (B + Math.sign(B || 1) * sq);
      for (const r of [q / A, C / q]) if (Number.isFinite(r) && r > 0 && r < 1) cuts.push(r);
    }
  } else if (B !== 0) { const r = -C / B; if (r > 0 && r < 1) cuts.push(r); }
  cuts.push(1);
  cuts.sort((x, y) => x - y);
  let pos = 0; let neg = 0;
  for (let k = 1; k < cuts.length; k++) {
    const s0 = cuts[k - 1]; const s1 = cuts[k];
    const val = ((s1 - s0) / 6) * (p(s0) + 4 * p((s0 + s1) / 2) + p(s1)) * h;
    if (val >= 0) pos += val; else neg -= val;
  }
  return { pos, neg };
}

/**
 * Energia ativa integrada passo a passo (independente da janela). opts: unit ('Wh' padrão | 'J' | 'kWh'), E0 (energia inicial, na unidade
 * escolhida; padrão 0), continuous (padrão false) e seconds (janela de amostragem da saída; padrão 0,2 s, a partir de t[0]).
 * Saída contínua: um valor por amostra de t; senão, um valor no fim de cada janela completa (a final parcial é descartada).
 * Devolve { t, E, Ep, Em, final: { E, Ep, Em }, unit } com E = E0 + Ep − Em; Ep (consumida) e Em (devolvida, em módulo) acumulam de 0.
 */
export function energy(t, v, i, opts = {}) {
  checkPair(t, v, i);
  const { unit = 'Wh', E0 = 0, continuous = false, seconds = 0.2 } = opts;
  if (!Object.prototype.hasOwnProperty.call(ENERGY_UNITS, unit)) throw new RangeError(`unidade '${unit}' desconhecida (use ${Object.keys(ENERGY_UNITS).join(', ')}).`);
  if (!Number.isFinite(E0)) throw new RangeError('E0 deve ser finito.');
  if (!(seconds > 0)) throw new RangeError('a janela deve ser positiva.');
  const u = ENERGY_UNITS[unit];
  const n = t.length;
  const cp = new Array(n); const cn = new Array(n);
  cp[0] = 0; cn[0] = 0;
  for (let k = 1; k < n; k++) {
    const s = splitIntegral(t[k] - t[k - 1], v[k - 1], i[k - 1], v[k], i[k]);
    cp[k] = cp[k - 1] + s.pos; cn[k] = cn[k - 1] + s.neg;
  }
  const out = (ep, em) => ({ E: E0 + (ep - em) * u, Ep: ep * u, Em: em * u });
  const finalV = out(cp[n - 1], cn[n - 1]);
  const tt = []; const E = []; const Ep = []; const Em = [];
  const push = (time, ep, em) => { const o = out(ep, em); tt.push(time); E.push(o.E); Ep.push(o.Ep); Em.push(o.Em); };
  if (continuous) {
    for (let k = 0; k < n; k++) push(t[k], cp[k], cn[k]);
  } else {
    const m = Math.floor((t[n - 1] - t[0]) / seconds + 1e-9);
    let k = 0;
    for (let w = 1; w <= m; w++) {
      const tq = Math.min(t[0] + w * seconds, t[n - 1]);
      while (k < n - 2 && t[k + 1] <= tq) k++;
      const sp = splitIntegral(tq - t[k], v[k], i[k], interpAt(t, v, tq), interpAt(t, i, tq));
      push(tq, cp[k] + sp.pos, cn[k] + sp.neg);
    }
  }
  return { t: tt, E, Ep, Em, final: finalV, unit };
}
