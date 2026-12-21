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
 * Correntes de linha de referência (amplitude invariante) de um carga/gerador trifásico a três fios, a partir das tensões de linha vab e vbc.
 * @param {object} o
 * @param {number} o.vab @param {number} o.vbc @param {number} o.theta ângulo externo (rad), eixo d em θ a partir da fase a
 * @param {number} o.P @param {number} o.Q potências efetivas (passiva) antes da saturação
 * @param {number} o.Imax pico por fase (A) @param {number} [o.Slim] VA (omitido/≤0: sem limite) @param {number} [o.Vmin] piso de tensão de pico (V)
 * @param {'aligned'|'exact'} [o.pqform] @param {'P'|'Q'|'FP'} [o.priority]
 * Formulação alinhada: i_d = 2·P/(3·v_d,ef), i_q = −2·Q/(3·v_d,ef) com v_d,ef = max(v_d, Vmin) e v_d ≤ 0 → corrente nula (sem projeção da tensão no eixo d não há
 * como entregar potência; não inverte o sentido). Sempre vale, no fim, o limite físico `limitCurrent` com a magnitude real da tensão.
 * @param {Float64Array} out  recebe [ia, ib, ic]
 * @returns {{vd:number, vq:number, Vhat:number, P:number, Q:number, Smax:number, limited:boolean}}  P e Q realizados (após a saturação)
 */
export function cplAc3Currents({ vab, vbc, theta, P, Q, Imax, Slim, Vmin = 0, pqform = 'aligned', priority = 'P' }, out) {
  const va = (2 * vab + vbc) / 3, vb = (vbc - vab) / 3, vc = -va - vb;
  abScratch[0] = va; abScratch[1] = vb; abScratch[2] = vc;
  clarke(abScratch, alScratch, false);
  const [d, q] = parkAxes({ refaxis: 'd', qaxis: 'lead' }, theta);
  alphaBetaToDq(alScratch[0], alScratch[1], d, q, dqScratch);
  const vd = dqScratch[0], vq = dqScratch[1], exact = pqform === 'exact', Vhat = Math.hypot(vd, vq);
  const v2 = exact ? Math.max(vd * vd + vq * vq, Vmin * Vmin) : 0, Vef = exact ? Math.sqrt(v2) : Math.max(vd, Vmin);
  const SI = 1.5 * Vef * Imax, Smax = Slim > 0 ? Math.min(Slim, SI) : SI;
  const [Pl, Ql] = Vef > 0 ? saturatePowers(P, Q, Smax, priority) : [0, 0];
  let id = 0, iq = 0;
  if (Vef > 0) {
    if (exact) { const k = 2 / (3 * v2); id = k * (vd * Pl + vq * Ql); iq = k * (vq * Pl - vd * Ql); }
    else { const k = 2 * Math.max(vd, 0) / (3 * Vef * Vef); id = k * Pl; iq = -k * Ql; }   // = 2P/(3vd) acima do piso Vmin; linear em vd abaixo dele (zero com tensão nula ou negativa)
  }
  const lim = limitCurrent(id, iq, Vhat, Imax, Slim, 3);
  dqToAlphaBeta(lim.a, lim.b, d, q, dqScratch);
  iclarke(dqScratch[0], dqScratch[1], 0, iabc, false);
  out[0] = iabc[0]; out[1] = iabc[1]; out[2] = iabc[2];
  return { vd, vq, Vhat, P: Pl, Q: Ql, Smax, limited: Pl !== P || Ql !== Q || lim.clipped };
}

/**
 * Corrente de referência de um carga/gerador monofásico: i = Ip·cosθ + Iq·sinθ (base {cosθ, sinθ}; Q > 0 indutivo atrasa), Ip = 2·P/V̂ef, Iq = 2·Q/V̂ef,
 * V̂ef = max(V̂, Vmin), saturação no domínio das potências com Smax = min(Slim, V̂ef·Imax/2) e, no fim, o mesmo limite físico `limitCurrent` (n = 1).
 * @param {{Vhat:number, theta:number, P:number, Q:number, Imax:number, Slim?:number, Vmin?:number, priority?:string}} o  `Vhat` = amplitude de pico da tensão
 * @returns {{i:number, Ip:number, Iq:number, P:number, Q:number, Smax:number, limited:boolean}}
 */
export function cplAc1Current({ Vhat, theta, P, Q, Imax, Slim, Vmin = 0, priority = 'P' }) {
  const Vef = Math.max(Number.isFinite(Vhat) ? Vhat : 0, Vmin), SI = 0.5 * Vef * Imax, Smax = Slim > 0 ? Math.min(Slim, SI) : SI;
  if (!(Vef > 0)) return { i: 0, Ip: 0, Iq: 0, P: 0, Q: 0, Smax: 0, limited: P !== 0 || Q !== 0 };
  const [Pl, Ql] = saturatePowers(P, Q, Smax, priority), lim = limitCurrent(2 * Pl / Vef, 2 * Ql / Vef, Vhat, Imax, Slim, 1);
  return { i: lim.a * Math.cos(theta) + lim.b * Math.sin(theta), Ip: lim.a, Iq: lim.b, P: Pl, Q: Ql, Smax, limited: Pl !== P || Ql !== Q || lim.clipped };
}

/** Frequência efetiva da janela do estimador: a lida do pino `f` se for finita e estiver numa faixa plausível (0,2 a 5 vezes a nominal); senão a nominal. */
export function effectiveFrequency(fNominal, fInput) {
  return Number.isFinite(fInput) && fInput >= 0.2 * fNominal && fInput <= 5 * fNominal ? fInput : fNominal;
}

/**
 * Estimador de amplitude de pico da tensão monofásica com θ externo (opção «interna»): V̂ = 2·√(⟨v·cosθ⟩² + ⟨v·sinθ⟩²), médias de MEIO ciclo (N = round(1/(2·f·dt))
 * amostras, que anulam o termo de 2ω). Insensível ao erro angular δ (usa as duas projeções). Até a janela encher, `ready` é falso e V̂ = 0 (corrente zero).
 */
export class AmpWindow {
  constructor(dt, fNominal, maxN = 1 << 20) {
    this.dt = dt; this.fNominal = fNominal; this.maxN = maxN;
    this.cap = Math.min(maxN, Math.max(2, Math.round(1 / (2 * 0.2 * fNominal * dt)) + 2));   // cobre a menor frequência aceita
    this.c = new Float64Array(this.cap); this.s = new Float64Array(this.cap);
    this.head = 0; this.count = 0; this.sc = 0; this.ss = 0; this.N = this.windowFor(fNominal); this.Vhat = 0; this.ready = false;
  }
  windowFor(f) { return Math.min(this.cap - 1, Math.max(2, Math.round(1 / (2 * f * this.dt)))); }
  /** Acrescenta a amostra (v, θ) e recalcula V̂; `f` = frequência efetiva (Hz). */
  push(v, theta, f) {
    const N = this.windowFor(f), cap = this.cap;
    this.c[this.head] = v * Math.cos(theta); this.s[this.head] = v * Math.sin(theta);
    this.head = (this.head + 1) % cap; if (this.count < cap) this.count++;
    if (N !== this.N) { this.N = N; this.sc = 0; this.ss = 0; const n = Math.min(N, this.count); for (let k = 1; k <= n; k++) { const j = (this.head - k + cap) % cap; this.sc += this.c[j]; this.ss += this.s[j]; } }
    else {
      const n = this.count; this.sc += this.c[(this.head - 1 + cap) % cap]; this.ss += this.s[(this.head - 1 + cap) % cap];
      if (n > N) { const j = (this.head - 1 - N + 2 * cap) % cap; this.sc -= this.c[j]; this.ss -= this.s[j]; }
    }
    this.ready = this.count >= N;
    const m = Math.min(N, this.count);
    this.Vhat = this.ready ? 2 * Math.hypot(this.sc / m, this.ss / m) : 0;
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
/** Pinos de sinal de entrada do trifásico, de cima para baixo: `theta`, `P` (extP), `Q` (extQ), `FP` (extFP); os que a forma não usa não existem. */
export function cplAc3Inputs(p) { return ['theta', ...refInputs(p)]; }
/**
 * Pinos de sinal de entrada do monofásico: `theta`, `amp` (ampsrc = ext), `f` (extF, só com ampsrc = internal, que é onde a frequência é usada), depois P, Q, FP.
 * @param {object} p  parâmetros (`ampsrc`, `extF`, `pqmode`, `extP`, `extQ`, `extFP`)
 */
export function cplAc1Inputs(p) {
  const src = ['internal', 'ext', 'nominal'].includes(p.ampsrc) ? p.ampsrc : 'internal';
  return ['theta', ...(src === 'ext' ? ['amp'] : []), ...(src === 'internal' && on(p.extF) ? ['f'] : []), ...refInputs(p)];
}

/** Nome sem caracteres inválidos para ids internos. */
const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');

/**
 * Expansão do `cpl_ac3` e do `cpl_ac1` antes de compilar (como `expandPowerMeters`). Trifásico: dois voltímetros de linha (vab, vbc), o bloco `cpl_ac3_core` e três fontes de
 * corrente controladas em triângulo. Monofásico: um voltímetro (a, an), o bloco `cpl_ac1_core` e uma fonte de corrente controlada. A corrente responde um passo depois,
 * como toda fonte controlada (`icontrolled`, ganho 1).
 * @param {{components:object[], nets?:object[]}} flat
 * @returns {object|null} modelo achatado expandido, ou null se não há `cpl_ac3` nem `cpl_ac1`
 */
export function expandCplAc(flat) {
  if (!flat.components.some((c) => c.type === 'cpl_ac3' || c.type === 'cpl_ac1')) return null;
  const used = new Set(flat.components.map((c) => c.id)), extra = [];
  const add = (comp) => { if (!used.has(comp.id)) { used.add(comp.id); extra.push(comp); } };
  const comps = flat.components.map((c) => {
    if (c.type !== 'cpl_ac3' && c.type !== 'cpl_ac1') return c;
    const tag = safe(c.id), net = (n) => `__cpl_${tag}_${n}`, three = c.type === 'cpl_ac3';
    if ((three ? ['a', 'b', 'c'] : ['a', 'an']).some((k) => c.ports[k] === undefined)) return c;   // a validação aponta a porta não conectada
    const params = { ...(c.params ?? {}) };
    if (params.Slim === '' || params.Slim === undefined) params.Slim = '0';   // vazio = sem limite de potência aparente (0 no bloco)
    const inputs = three ? cplAc3Inputs(c.params ?? {}) : cplAc1Inputs(c.params ?? {});
    if (three) {
      add({ id: `__cplvm_${tag}_ab`, type: 'voltmeter', params: {}, ports: { p: c.ports.a, n: c.ports.b, v: net('vab') } });
      add({ id: `__cplvm_${tag}_bc`, type: 'voltmeter', params: {}, ports: { p: c.ports.b, n: c.ports.c, v: net('vbc') } });
    } else add({ id: `__cplvm_${tag}`, type: 'voltmeter', params: {}, ports: { p: c.ports.a, n: c.ports.an, v: net('v') } });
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
