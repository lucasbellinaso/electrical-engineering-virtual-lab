/**
 * Carga e gerador de potência constante em CA (docs/FASTSIM-PLANO-MELHORIAS.md, Item 3, seções 3.4, 3.7 e 3.9): potências solicitadas (formas `pq`, `pf`,
 * `ponly`, `qonly`), saturação no domínio das potências (prioridades P, Q e FP, com `Slim` e `Imax`) e correntes de referência. Funções puras; as
 * transformadas de Clarke/Park são as de `transforms.js` (as mesmas dos blocos `abc2dq`, `dq2abc`).
 *
 * Convenção passiva: P > 0 absorve, Q > 0 absorve (indutivo). Os valores digitados são magnitudes ≥ 0; o sentido vem de `pdir` e `qdir`
 * (σ = +1 absorver, −1 fornecer); com referência externa o sinal da entrada inverte o sentido configurado.
 * @module fastsim/cpl-ac
 */
import { clarke, iclarke, parkAxes, dqToAlphaBeta, alphaBetaToDq } from './transforms.js';
import { applyZip } from './zip.js';
import { isLateral, loadWye, phaseSet } from '../editor/phase-sets.js?v=1.1.183';

/** Fator de potência mínimo aceito (evita tan φ → ∞). */
export const FP_MIN = 0.01;
export const PQ_MODES = Object.freeze(['pq', 'pf', 'ponly', 'qonly']);

/**
 * Potências efetivas (convenção passiva) a partir das referências.
 * @param {{pqmode:string, sigmaP:number, sigmaQ:number}} cfg
 * @param {{P?:number, Q?:number, FP?:number}} ref  P, Q e FP como digitados (≥ 0) ou lidos do pino (qualquer sinal)
 * @returns {[number, number]} [P, Q]
 */
export function requestedPowers(cfg, ref) {
  const { pqmode, sigmaP, sigmaQ } = cfg;
  if (pqmode === 'qonly') return [0, sigmaQ * (ref.Q ?? 0)];
  const P = sigmaP * (ref.P ?? 0);
  if (pqmode === 'ponly') return [P, 0];
  if (pqmode === 'pf') {
    const raw = ref.FP ?? 1, fp = Math.min(1, Math.max(FP_MIN, Math.abs(raw))), tan = Math.sqrt(1 - fp * fp) / fp;
    return [P, sigmaQ * (raw < 0 ? -1 : 1) * Math.abs(P) * tan];
  }
  return [P, sigmaQ * (ref.Q ?? 0)];
}

const clip = (x, m) => Math.min(m, Math.max(-m, x));

/**
 * Saturação no domínio das potências (seção 3.9): limita (P, Q) ao disco de raio Smax conforme a prioridade ('P', 'Q' ou 'FP').
 * @returns {[number, number]} [P_lim, Q_lim]
 */
export function saturatePowers(P, Q, Smax, priority = 'P') {
  if (!(Smax >= 0)) return [P, Q];
  if (priority === 'FP') { const s = Math.hypot(P, Q); return s > Smax ? [P * Smax / s, Q * Smax / s] : [P, Q]; }
  if (priority === 'Q') { const Ql = clip(Q, Smax); return [clip(P, Math.sqrt(Math.max(0, Smax * Smax - Ql * Ql))), Ql]; }
  const Pl = clip(P, Smax);
  return [Pl, clip(Q, Math.sqrt(Math.max(0, Smax * Smax - Pl * Pl)))];
}

/** Prioridade efetiva: `auto` = P em pq e FP em pf; ponly e qonly têm um só eixo. */
export const effectivePriority = (priority, pqmode) => (priority === 'P' || priority === 'Q' || priority === 'FP' ? priority : pqmode === 'pf' ? 'FP' : 'P');

const dqScratch = new Float64Array(2), abScratch = new Float64Array(3), iabc = new Float64Array(3), alScratch = new Float64Array(3);

/**
 * Limite físico da corrente, válido em qualquer formulação e com qualquer erro angular: |I| ≤ Ilim = min(Imax, 2·Slim/(n·V̂)), com V̂ a MAGNITUDE real da tensão
 * (pico de fase; n = 3 no trifásico, S = (3/2)·V̂·I, e n = 1 no monofásico, S = (1/2)·V̂·I). Escala o vetor (a, b) preservando a direção (e, portanto, o fator de potência).
 * @returns {{a:number, b:number, clipped:boolean}}
 */
export function limitCurrent(a, b, Vhat, Imax, Slim, n) {
  const lim = Slim > 0 && Vhat > 0 ? Math.min(Imax, 2 * Slim / (n * Vhat)) : Imax, mag = Math.hypot(a, b);
  return mag > lim ? { a: a * lim / mag, b: b * lim / mag, clipped: true } : { a, b, clipped: false };
}

/**
 * Regularização contínua em subtensão e saturação no domínio das potências, COMUNS ao monofásico (n = 1, S = V̂·I/2) e ao trifásico (n = 3, S = 3·V·I/2).
 * `Vref` é a amplitude usada pelo modelo (monofásico: V̂; trifásico alinhado: v_d⁺ = max(v_d, 0); exato: |v|), `Vef = max(Vref, Vmin)`.
 * Abaixo de `Vmin` as potências pedidas caem com (Vref/Vef)², o que dá corrente 2·P·Vref/Vef² (linear em Vref, nula com Vref = 0, contínua em Vmin e sem 0/0 com
 * Vmin = 0). Depois saturam no disco S ≤ min(Slim, k·Vref·Imax), com a MESMA amplitude Vref que gera a corrente: assim |I| ≤ Imax e S ≤ Slim valem pela amplitude usada.
 * Distingue as potências **pedidas** (P, Q), as **regularizadas** (Preg, Qreg), as **limitadas** (Pl, Ql: depois da saturação) e, em regime e sem erro angular, as
 * **realizadas** (iguais às limitadas; com erro angular δ ver `cplAc1Realized` e os campos Pr, Qr do trifásico).
 * @returns {{Pl:number, Ql:number, Preg:number, Qreg:number, Smax:number, saturated:boolean, regularized:boolean}}
 */
export function regulatedPowers({ P, Q, Vref, Vmin = 0, Imax, Slim, priority = 'P', n = 1 }) {
  if (!(Vref > 0) || !Number.isFinite(Vref)) return { Pl: 0, Ql: 0, Preg: 0, Qreg: 0, Smax: 0, saturated: P !== 0 || Q !== 0, regularized: true };
  const Vef = Math.max(Vref, Vmin), g = (Vref / Vef) ** 2, Preg = P * g, Qreg = Q * g;
  const SI = (n === 3 ? 1.5 : 0.5) * Vref * Imax, Smax = Slim > 0 ? Math.min(Slim, SI) : SI;
  const [Pl, Ql] = saturatePowers(Preg, Qreg, Smax, priority);
  return { Pl, Ql, Preg, Qreg, Smax, saturated: Pl !== Preg || Ql !== Qreg, regularized: g < 1 };
}

/**
 * Correntes de linha de referência (amplitude invariante) de um carga/gerador trifásico a três fios, a partir das tensões de linha vab e vbc.
 * @param {object} o
 * @param {number} o.vab @param {number} o.vbc @param {number} o.theta ângulo externo (rad), eixo d em θ a partir da fase a
 * @param {number} o.P @param {number} o.Q potências efetivas pedidas (passiva) antes da regularização e da saturação
 * @param {number} o.Imax pico por fase (A) @param {number} [o.Slim] VA (omitido/≤0: sem limite) @param {number} [o.Vmin] piso de tensão de pico (V)
 * @param {'aligned'|'exact'} [o.pqform] @param {'P'|'Q'|'FP'} [o.priority]
 * Formulação alinhada: i_d = 2·P/(3·v_d), i_q = −2·Q/(3·v_d) com a regularização de `regulatedPowers` (Vref = v_d⁺: v_d ≤ 0 → corrente nula, sem inverter o sentido).
 * Exata: i_dq = 2/(3|v|²)·[[v_d, v_q], [v_q, −v_d]]·(P, Q) (Vref = |v|). Sempre vale, no fim, o limite físico `limitCurrent` com a magnitude real da tensão.
 * @param {Float64Array} out  recebe [ia, ib, ic]
 * @returns {{vd:number, vq:number, Vhat:number, Preq:number, Qreq:number, P:number, Q:number, Pr:number, Qr:number, Smax:number, limited:boolean}}
 *   `Preq`, `Qreq` pedidas; `P`, `Q` limitadas (regularização + saturação); `Pr`, `Qr` realizadas pelas correntes finais com a tensão medida (1,5·(vd·id + vq·iq), 1,5·(vq·id − vd·iq))
 */
export function cplAc3Currents({ vab, vbc, theta, P: P0, Q: Q0, Imax, Slim, Vmin = 0, pqform = 'aligned', priority = 'P', zip = null }, out) {
  const va = (2 * vab + vbc) / 3, vb = (vbc - vab) / 3, vc = -va - vb;
  abScratch[0] = va; abScratch[1] = vb; abScratch[2] = vc;
  clarke(abScratch, alScratch, false);
  const [d, q] = parkAxes({ refaxis: 'd', qaxis: 'lead' }, theta);
  alphaBetaToDq(alScratch[0], alScratch[1], d, q, dqScratch);
  const vd = dqScratch[0], vq = dqScratch[1], exact = pqform === 'exact', Vhat = Math.hypot(vd, vq);
  const [P, Q] = applyZip(zip, P0, Q0, Vhat);   // ZIP (zip.js): as potências pedidas seguem a tensão de pico de fase
  const Vref = exact ? Vhat : Math.max(vd, 0), r = regulatedPowers({ P, Q, Vref, Vmin, Imax, Slim, priority, n: 3 });
  let id = 0, iq = 0;
  if (Vref > 0) {
    if (exact) { const k = 2 / (3 * Vref * Vref); id = k * (vd * r.Pl + vq * r.Ql); iq = k * (vq * r.Pl - vd * r.Ql); }
    else { id = 2 * r.Pl / (3 * vd); iq = -2 * r.Ql / (3 * vd); }
  }
  const lim = limitCurrent(id, iq, Vhat, Imax, Slim, 3);
  dqToAlphaBeta(lim.a, lim.b, d, q, dqScratch);
  iclarke(dqScratch[0], dqScratch[1], 0, iabc, false);
  out[0] = iabc[0]; out[1] = iabc[1]; out[2] = iabc[2];
  return { vd, vq, Vhat, Preq: P, Qreq: Q, P: r.Pl, Q: r.Ql, Pr: 1.5 * (vd * lim.a + vq * lim.b), Qr: 1.5 * (vq * lim.a - vd * lim.b), Smax: r.Smax, limited: r.saturated || lim.clipped };
}

/**
 * Corrente de referência de um carga/gerador monofásico. Com v = V̂·cosθ, a corrente que mantém a potência ativa MÉDIA P e a reativa Q é
 *   i = Id*·cosθ − Iq*·sinθ,  Id* = 2P/V̂,  Iq* = −2Q/V̂  (convenção de Park do FastSim: eixo d em θ, q adiantado de 90°),
 * escrita aqui como i = Ip·cosθ + Iq·sinθ com Ip = Id* e Iq = −Iq* = +2Q/V̂ (o multiplicador do seno tem sinal oposto ao Iq de Park). A potência instantânea
 * é p = P + P·cos2θ + Q·sin2θ: oscilação natural de 2f e amplitude √(P²+Q²) (não é eliminada). Regularização e saturação: `regulatedPowers` (n = 1);
 * limite físico final `limitCurrent` (n = 1). A passagem instantânea da tensão por zero não desliga a corrente (só V̂ = 0 a zera).
 * @param {{Vhat:number, theta:number, P:number, Q:number, Imax:number, Slim?:number, Vmin?:number, priority?:string}} o  `Vhat` = amplitude de pico da tensão
 * @returns {{i:number, Ip:number, Iq:number, Preq:number, Qreq:number, P:number, Q:number, Smax:number, limited:boolean, regularized:boolean}}  P, Q = limitadas
 */
export function cplAc1Current({ Vhat, theta, P: P0, Q: Q0, Imax, Slim, Vmin = 0, priority = 'P', zip = null }) {
  const V = Number.isFinite(Vhat) && Vhat > 0 ? Vhat : 0, [P, Q] = applyZip(zip, P0, Q0, V), r = regulatedPowers({ P, Q, Vref: V, Vmin, Imax, Slim, priority, n: 1 });
  const lim = V > 0 ? limitCurrent(2 * r.Pl / V, 2 * r.Ql / V, V, Imax, Slim, 1) : { a: 0, b: 0, clipped: false };
  return { i: lim.a * Math.cos(theta) + lim.b * Math.sin(theta), Ip: lim.a, Iq: lim.b, Preq: P, Qreq: Q, P: r.Pl, Q: r.Ql, Smax: r.Smax, limited: r.saturated || lim.clipped, regularized: r.regularized };
}

/**
 * Potências MÉDIAS realizadas em regime por um monofásico cuja corrente (Ip, Iq) foi calculada com a amplitude V̂ e que está ligado a uma tensão de amplitude `Vtrue`
 * com erro angular δ (v = Vtrue·cos(θ+δ)): P = (Vtrue/2)(Ip·cosδ − Iq·sinδ), Q = (Vtrue/2)(Ip·sinδ + Iq·cosδ). Com Vtrue = V̂ e δ = 0 igual às limitadas.
 */
export function cplAc1Realized({ Ip, Iq }, Vtrue, delta = 0) {
  return { P: 0.5 * Vtrue * (Ip * Math.cos(delta) - Iq * Math.sin(delta)), Q: 0.5 * Vtrue * (Ip * Math.sin(delta) + Iq * Math.cos(delta)) };
}

/** Frequência efetiva da janela do estimador: a lida do pino `f` se for finita e estiver numa faixa plausível (0,2 a 5 vezes a nominal); senão a nominal. */
export function effectiveFrequency(fNominal, fInput) {
  return Number.isFinite(fInput) && fInput >= 0.2 * fNominal && fInput <= 5 * fNominal ? fInput : fNominal;
}

/**
 * Estimador de amplitude de pico da tensão monofásica com θ externo (opção «interna»): V̂ = (2/W)·√((∫v·cosθ dt)² + (∫v·sinθ dt)²) sobre a janela W = 1/(2f) de MEIO
 * ciclo (anula o termo de 2ω); insensível ao erro angular δ. A duração física da janela independe de dt: guarda-se a integral acumulada F(t) = ∫v·cosθ, ∫v·sinθ em
 * instantes de fronteira espaçados de W/`buckets` (memória limitada a `8·buckets` pontos, nunca proporcional a 1/dt) e a janela é F(t) − F(t − W), com interpolação
 * linear dentro do intervalo. Custo O(1) por amostra, também quando f varia continuamente (o ponteiro de busca só avança). Até a janela encher (`ready` falso) V̂ = 0.
 * `cycles` = 1 (carga com ângulo próprio): janela de um ciclo inteiro, que anula também a componente contínua e todas as harmônicas inteiras, nas duas sequências; a de meio ciclo só anula as que ficam em ordem par no eixo θ.
 * Requer dt ≤ 1/(8f) (senão o estimador não resolve o semiciclo): lança um erro explícito.
 */
export class AmpWindow {
  constructor(dt, fNominal, buckets = 64, cycles = 0.5) {
    if (!(dt > 0) || !(fNominal > 0)) throw new Error('AmpWindow: dt e f devem ser > 0');
    if (dt > 1 / (8 * fNominal)) throw new Error(`o passo dt = ${dt} s não resolve a janela de meio ciclo do estimador de amplitude (f = ${fNominal} Hz): use dt ≤ ${1 / (8 * fNominal)} s`);
    this.cycles = cycles; this.dt = dt; this.fNominal = fNominal; this.M = buckets; this.rejectedF = 0; this.wasReady = false; this.shortWindow = false; this.cap = 8 * buckets;
    this.T = new Float64Array(this.cap); this.Fc = new Float64Array(this.cap); this.Fs = new Float64Array(this.cap);
    this.n = 1; this.first = 0;   // pontos guardados: números absolutos first … first+n−1 (ciclo no anel)
    this.t = 0; this.fc = 0; this.fs = 0; this.nextT = 0; this.lo = 0;
    this.Vhat = 0; this.delta = 0; this.ready = false; this.truncated = false;
  }
  /** O passo resolve o semiciclo de frequência `f`? (dt ≤ 1/(8f)) */
  resolves(f) { return this.dt <= 1 / (8 * f); }
  /** Acrescenta a amostra (v, θ), que vale para o intervalo (t, t + dt], e recalcula V̂; `f` = frequência efetiva (Hz). */
  push(v, theta, f) { return this.add(v * Math.cos(theta), v * Math.sin(theta), f); }
  /** Trifásico: o vetor (α, β) da tensão no eixo θ; `Vhat` e `delta` ficam os da sequência positiva. */
  pushVector(al, be, theta, f) { const c = Math.cos(theta), s = Math.sin(theta); return this.add(0.5 * (al * c + be * s), 0.5 * (al * s - be * c), f); }
  add(xc, xs, f) {
    // frequência efetiva que o passo não resolve (dt > 1/(8f)): mantém a nominal e registra a última rejeitada (`rejectedF`) para o diagnóstico
    if (!this.resolves(f)) { this.rejectedF = f; f = this.fNominal; }
    const dt = this.dt, W = this.cycles / f;
    this.t += dt; this.fc += xc * dt; this.fs += xs * dt;
    if (this.t >= this.nextT - 1e-12 * dt) {   // fronteira: guarda (t, F)
      const j = (this.first + this.n) % this.cap;
      this.T[j] = this.t; this.Fc[j] = this.fc; this.Fs[j] = this.fs;
      if (this.n < this.cap) this.n++; else { this.first = (this.first + 1) % this.cap; if (this.lo > 0) this.lo--; }
      this.nextT = this.t + W / this.M;
    }
    const tw = this.t - W;
    this.ready = tw >= 0;
    if (!this.ready) { this.shortWindow = this.wasReady; this.Vhat = 0; return 0; }   // janela ainda insuficiente (partida) ou, se já estava pronta, depois de uma mudança abrupta de f
    this.wasReady = true;
    // ponteiro lo: maior ponto guardado com T ≤ tw (em índices relativos a `first`)
    const at = (k) => (this.first + k) % this.cap;
    if (tw < this.T[at(0)] - 1e-12 * dt) { this.truncated = true; this.lo = 0; }
    else {
      this.lo = Math.min(this.lo, this.n - 2);
      while (this.lo > 0 && this.T[at(this.lo)] > tw) this.lo--;
      while (this.lo < this.n - 2 && this.T[at(this.lo + 1)] <= tw) this.lo++;
    }
    const k0 = at(this.lo), k1 = at(this.lo + 1), span = this.T[k1] - this.T[k0], u = span > 0 ? Math.min(1, Math.max(0, (tw - this.T[k0]) / span)) : 0;
    const wc = this.fc - (this.Fc[k0] + u * (this.Fc[k1] - this.Fc[k0])), ws = this.fs - (this.Fs[k0] + u * (this.Fs[k1] - this.Fs[k0]));
    this.Vhat = 2 * Math.hypot(wc, ws) / W;
    this.delta = Math.atan2(-ws, wc);   // v = V̂·cos(θ + δ)
    return this.Vhat;
  }
}

/** Correntes das três fontes em triângulo (a→b, b→c, c→a) que produzem as correntes de linha ia, ib, ic (soma nula). */
export function deltaCurrents(i, out) {
  out[0] = (i[0] - i[1]) / 3; out[1] = (i[1] - i[2]) / 3; out[2] = (i[2] - i[0]) / 3;
}

const on = (v) => v === true || v === 'true';
/** Pinos das referências P, Q e FP (caixas «Controle externo» ligadas e usadas pela forma `pqmode`). */
function refInputs(p) {
  const mode = PQ_MODES.includes(p.pqmode) ? p.pqmode : 'pq';
  return [...(mode !== 'qonly' && on(p.extP) ? ['P'] : []), ...(mode === 'pq' || mode === 'qonly' ? (on(p.extQ) ? ['Q'] : []) : []), ...(mode === 'pf' && on(p.extFP) ? ['FP'] : [])];
}
/**
 * `angle` = int no `cpl_ac3`: sem o pino `theta`. O núcleo acha o fasor da própria tensão na janela de um ciclo (`AmpWindow`: `Vhat` e `delta`), contra um eixo que gira em `f`. No trifásico a janela
 * anula a sequência negativa e a corrente é de sequência positiva, como no fluxo da Região SEP; nas cargas por fase, cada uma usa a tensão do seu ramo.
 *
 * A potência constante só vale para a fundamental. Fora dela (harmônicas, ressonâncias da linha, transitórios) a carga é a resistência de mesma potência aparente na tensão nominal `Vn` (`dampingConductance`),
 * posta no circuito como resistor; a fonte de corrente desconta a parcela fundamental dele. Sem isso a potência constante, que tem resistência incremental negativa, excita as ressonâncias de uma linha pouco amortecida.
 */
export const internalAngle = (p) => p?.angle === 'int';
/** Parâmetros do `cpl_ac3` com a tensão de referência do ZIP: com `angle` = int ela é a nominal de linha `Vn` (RMS), aqui em pico de fase. */
export const cplAc3Params = (p = {}) => (internalAngle(p) ? { ...p, V0: Number(p.Vn ?? 13800) * Math.sqrt(2 / 3) } : p);
/** `Vn` do ângulo próprio: finita e positiva; sem ela não há amortecimento nem referência do ZIP. */
function checkRated(c) {
  const Vn = Number(c.params?.Vn ?? 13800);
  if (internalAngle(c.params) && !(Vn > 0 && Number.isFinite(Vn))) throw new Error(`fastsim: ${c.id}: Vn (${c.params.Vn}) deve ser uma tensão de linha finita e maior que zero`);
}
/** Condutância (S) entre a fase e o ponto comum que absorve |P + jQ| com a tensão de pico `V` (n = 3: trifásica; 1: um ramo); 0 = sem amortecimento. */
export function dampingConductance(p, V, n) {
  const mode = PQ_MODES.includes(p.pqmode) ? p.pqmode : 'pq', x = (k) => Math.abs(Number(p[k] ?? 0)) || 0, P = mode === 'qonly' ? 0 : x('P'), Q = mode === 'pq' || mode === 'qonly' ? x('Q') : 0;
  const S = mode === 'pf' ? P / Math.max(FP_MIN, x('FP') || 1) : Math.hypot(P, Q), G = 2 * S / (n * V * V);
  return Number.isFinite(G) && G > 0 ? G : 0;
}
/** Pinos de sinal de entrada do trifásico, de cima para baixo: `theta` (só com `angle` = ext), `P` (extP), `Q` (extQ), `FP` (extFP); os que a forma não usa não existem. */
export function cplAc3Inputs(p) { return [...(internalAngle(p) ? [] : ['theta']), ...(cplAc3Split(p) ? [] : refInputs(p))]; }   // com uma carga por fase não há controles externos de P, Q e FP: nem pinos
/** O `cpl_ac3` é formado por cargas monofásicas? Sim em estrela (conn = 'Y'), no triângulo por fase (`perphase`) e num ramal (`phases` com uma ou duas fases); o triângulo sem `perphase` é o núcleo trifásico em dq. */
export const cplAc3Split = (p) => p.conn === 'Y' || on(p.perphase) || isLateral(p);
/** Cargas monofásicas presentes de um `cpl_ac3` formado por elas: `[sufixo, k, terminal de saída]` com k = fase de entrada e saída 'n' ou a outra fase. Em estrela, uma por fase; em triângulo, as que têm as duas fases. */
export function loadBranches(p) {
  const set = phaseSet(p), has = (k) => set.includes('ABC'[k]);
  return [0, 1, 2].filter((k) => has(k) && (loadWye(p) || has((k + 1) % 3))).map((k) => ['abc'[k], k, loadWye(p) ? 'n' : 'abc'[(k + 1) % 3]]);
}
/**
 * Pinos de sinal de entrada do monofásico: `theta`, `amp` (ampsrc = ext), `f` (extF, só com ampsrc = internal, que é onde a frequência é usada), depois P, Q, FP.
 * @param {object} p  parâmetros (`ampsrc`, `extF`, `pqmode`, `extP`, `extQ`, `extFP`)
 */
export function cplAc1Inputs(p) {
  const src = ['internal', 'ext', 'nominal'].includes(p.ampsrc) ? p.ampsrc : 'internal';
  return [...(internalAngle(p) ? [] : ['theta']), ...(src === 'ext' ? ['amp'] : []), ...(src === 'internal' && on(p.extF) ? ['f'] : []), ...refInputs(p)];
}

const RAD = Math.PI / 180, SQRT3 = Math.sqrt(3);
/**
 * Cargas monofásicas do `cpl_ac3` por ligação: sufixo, terminais, avanço do ângulo da tensão do ramo em relação à fase a (sequência positiva) e relação entre a tensão
 * do ramo e a de fase. Em triângulo, v_ab adianta 30° de v_a, v_bc atrasa 90° e v_ca adianta 150°, com amplitude √3 vezes a de fase.
 */
const SPLIT = Object.freeze({
  Y: { ratio: 1, branches: [['a', 'a', 'n', 0], ['b', 'b', 'n', -120 * RAD], ['c', 'c', 'n', 120 * RAD]] },
  delta: { ratio: SQRT3, branches: [['a', 'a', 'b', 30 * RAD], ['b', 'b', 'c', -90 * RAD], ['c', 'c', 'a', 150 * RAD]] },
});
/**
 * `cpl_ac3` com uma carga por fase (Etapa Z2, docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, R4): três cargas monofásicas, entre cada fase e o neutro `n` (conn = 'Y') ou entre
 * fases (triângulo com `perphase`: ab, bc e ca), cada uma um `cpl_ac1_core` com o seu voltímetro, o seu ângulo e a sua fonte de corrente controlada. Sem `perphase` (só em Y),
 * P e Q totais dividem-se pelas cargas presentes (3, ou menos num ramal: `loadBranches`); com `perphase`, `Pa/Pb/Pc` e `Qa/Qb/Qc` são as potências das três cargas (em triângulo, ab, bc e ca). `Slim` divide-se do mesmo modo e o ZIP vale em
 * cada carga. `V0`, `Vmin` e `Imax` são sempre grandezas de fase (tensão fase–neutro e corrente de linha, de pico): em triângulo o ramo recebe √3·V0, √3·Vmin e Imax/√3, de
 * modo que trocar a ligação de uma carga equilibrada não muda a potência nem os limites. Não há controles externos de P, Q e FP. Devolve null: o componente é substituído.
 */
function expandSplit(c, tag, net, add) {
  checkRated(c);
  const p = cplAc3Params(c.params), wye = loadWye(p), perphase = on(p.perphase), ports = c.ports, there = loadBranches(p), { ratio } = wye ? SPLIT.Y : SPLIT.delta, branches = (wye ? SPLIT.Y : SPLIT.delta).branches.filter(([k]) => there.some(([t]) => t === k));
  if (!branches.length) throw new Error(`fastsim: ${c.id}: phases inválido (${p.phases})`);
  const what = isLateral(p) ? 'a carga de um ramal (phases)' : wye ? 'a ligação em estrela (conn = Y)' : 'o triângulo por fase (perphase)', back = isLateral(p) ? 'volte a phases = ABC' : wye ? 'volte a conn = delta' : 'desligue perphase';
  if (refInputs(p).length) throw new Error(`fastsim: ${c.id}: ${what} não aceita controle externo de ${refInputs(p).join(', ')}; ${back}, desligue ${refInputs(p).map((x) => 'ext' + x).join(', ')} e troque de novo (as ligações do componente ficam como estão)`);
  if (branches.some(([, from, to]) => ports[from] === undefined || ports[to] === undefined)) return c;   // a validação aponta a porta não conectada
  const num = (name) => { const x = Number(p[name] ?? 0); if (!Number.isFinite(x)) throw new Error(`fastsim: ${c.id}: ${name} inválido para ${what} (use um número)`); return x; };
  const slim = p.Slim === '' || p.Slim === undefined ? 0 : num('Slim') / branches.length;
  const scaled = wye ? {} : { Vmin: num('Vmin') * ratio, Imax: num('Imax') / ratio, ...(p.V0 === undefined ? {} : { V0: num('V0') * ratio }) };
  branches.forEach(([k, from, to, off]) => {
    const t = `${tag}_${k}`, th = internalAngle(p) ? undefined : off === 0 ? ports.theta : net(`theta_${k}`);
    if (off !== 0 && !internalAngle(p)) {
      add({ id: `__cplth_${t}`, type: 'constant', params: { value: off }, ports: { y: net(`off_${k}`) } });
      add({ id: `__cplts_${t}`, type: 'sum', params: { signs: '++' }, ports: { u1: ports.theta, u2: net(`off_${k}`), y: th } });
    }
    add({ id: `__cplvm_${t}`, type: 'voltmeter', params: {}, ports: { p: ports[from], n: ports[to], v: net(`v_${k}`) }, recordAs: `${c.id}.v${k}` });
    const params = { ...p, ...scaled, Slim: String(slim), P: perphase ? num('P' + k) : num('P') / branches.length, Q: perphase ? num('Q' + k) : num('Q') / branches.length, ampsrc: 'internal', extP: false, extQ: false, extFP: false, extF: false };
    for (const x of ['conn', 'perphase', 'Pa', 'Pb', 'Pc', 'Qa', 'Qb', 'Qc', 'pqform', 'view', 'Vn', 'phases']) delete params[x];
    const G = internalAngle(p) ? dampingConductance(params, Number(params.V0), 1) : 0;
    if (G > 0) { params.Gd = G; add({ id: `__cplgd_${t}`, type: 'resistor', params: { R: 1 / G }, ports: { p: ports[from], n: ports[to] } }); }
    add({ id: `__cplcore_${t}`, type: 'cpl_ac1_core', params, ports: { v: net(`v_${k}`), ...(th === undefined ? {} : { theta: th }), i: net(`i_${k}`) } });
    add({ id: `__cplis_${t}`, type: 'icontrolled', params: { gain: 1 }, ports: { p: ports[from], n: ports[to], u: net(`i_${k}`) } });
  });
  return null;
}

/** Nome sem caracteres inválidos para ids internos. */
const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');

/**
 * Expansão do `cpl_ac3` e do `cpl_ac1` antes de compilar (como `expandPowerMeters`). Trifásico: dois voltímetros de linha (vab, vbc), o bloco `cpl_ac3_core` e três fontes de
 * corrente controladas em triângulo. Monofásico: um voltímetro (a, an), o bloco `cpl_ac1_core` e uma fonte de corrente controlada. A corrente responde um passo depois,
 * como toda fonte controlada (`icontrolled`, ganho 1).
 * @param {{components:object[], nets?:object[]}} flat
 * @param {{params?:Record<string,Record<string,any>>}} [resolved]  valores avaliados dos parâmetros escritos como expressão (compileModel)
 * @returns {object|null} modelo achatado expandido, ou null se não há `cpl_ac3` nem `cpl_ac1`
 */
export function expandCplAc(flat, resolved = {}) {
  if (!flat.components.some((c) => c.type === 'cpl_ac3' || c.type === 'cpl_ac1')) return null;
  const used = new Set(flat.components.map((c) => c.id)), extra = [];
  const add = (comp) => { if (!used.has(comp.id)) { used.add(comp.id); extra.push(comp); } };
  const comps = flat.components.map((c0) => {
    if (c0.type !== 'cpl_ac3' && c0.type !== 'cpl_ac1') return c0;
    const c = { ...c0, params: { ...c0.params, ...resolved.params?.[c0.id] } };   // the shares per phase and the damping need numbers
    const tag = safe(c.id), net = (n) => `__cpl_${tag}_${n}`, three = c.type === 'cpl_ac3';
    if (three && cplAc3Split(c.params ?? {})) return expandSplit(c, tag, net, add);   // uma carga por fase: estrela com neutro ou triângulo por fase (Etapa Z2)
    if ((three ? ['a', 'b', 'c'] : ['a', 'an']).some((k) => c.ports[k] === undefined)) return c;   // a validação aponta a porta não conectada
    if (three) checkRated(c);
    const params = { ...(three ? cplAc3Params(c.params) : c.params ?? {}) };
    if (params.Slim === '' || params.Slim === undefined) params.Slim = '0';   // vazio = sem limite de potência aparente (0 no bloco)
    const G = three && internalAngle(params) ? dampingConductance(params, Number(params.V0), 3) : 0;
    if (G > 0) { params.Gd = G; for (const [k, p, n] of [['ab', 'a', 'b'], ['bc', 'b', 'c'], ['ca', 'c', 'a']]) add({ id: `__cplgd_${tag}_${k}`, type: 'resistor', params: { R: 3 / G }, ports: { p: c.ports[p], n: c.ports[n] } }); }
    delete params.Vn;
    const inputs = three ? cplAc3Inputs(c.params ?? {}) : cplAc1Inputs(c.params ?? {});
    if (three) {
      add({ id: `__cplvm_${tag}_ab`, type: 'voltmeter', params: {}, ports: { p: c.ports.a, n: c.ports.b, v: net('vab') }, recordAs: `${c.id}.vab` });
      add({ id: `__cplvm_${tag}_bc`, type: 'voltmeter', params: {}, ports: { p: c.ports.b, n: c.ports.c, v: net('vbc') }, recordAs: `${c.id}.vbc` });
    } else add({ id: `__cplvm_${tag}`, type: 'voltmeter', params: {}, ports: { p: c.ports.a, n: c.ports.an, v: net('v') }, recordAs: `${c.id}.v` });
    const ports = three ? { vab: net('vab'), vbc: net('vbc'), iab: net('iab'), ibc: net('ibc'), ica: net('ica') } : { v: net('v'), i: net('i') };
    for (const k of inputs) if (c.ports[k] !== undefined) ports[k] = c.ports[k];
    add({ id: `__cplcore_${tag}`, type: three ? 'cpl_ac3_core' : 'cpl_ac1_core', params, ports });
    if (three) [['ab', 'a', 'b'], ['bc', 'b', 'c'], ['ca', 'c', 'a']].forEach(([k, p, n]) => add({ id: `__cplis_${tag}_${k}`, type: 'icontrolled', params: { gain: 1 }, ports: { p: c.ports[p], n: c.ports[n], u: net('i' + k) } }));
    else add({ id: `__cplis_${tag}`, type: 'icontrolled', params: { gain: 1 }, ports: { p: c.ports.a, n: c.ports.an, u: net('i') } });
    return null;
  }).filter(Boolean);
  const all = [...comps, ...extra], nets = [...(flat.nets ?? [])], known = new Set(nets.map((n) => n.id));
  for (const c of all) for (const n of Object.values(c.ports)) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  return { ...flat, components: all, nets };
}
