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

const dqScratch = new Float64Array(2), abScratch = new Float64Array(3), iabc = new Float64Array(3);

/**
 * Correntes de linha de referência (amplitude invariante) de um carga/gerador trifásico a três fios, a partir das tensões de linha vab e vbc.
 * @param {object} o
 * @param {number} o.vab @param {number} o.vbc @param {number} o.theta ângulo externo (rad), eixo d em θ a partir da fase a
 * @param {number} o.P @param {number} o.Q potências efetivas (passiva) antes da saturação
 * @param {number} o.Imax pico por fase (A) @param {number} [o.Slim] VA (omitido/≤0: sem limite) @param {number} [o.Vmin] piso de tensão de pico (V)
 * @param {'aligned'|'exact'} [o.pqform] @param {'P'|'Q'|'FP'} [o.priority]
 * @param {Float64Array} out  recebe [ia, ib, ic]
 * @returns {{vd:number, vq:number, P:number, Q:number, Smax:number, limited:boolean}}  P e Q realizados (após a saturação)
 */
export function cplAc3Currents({ vab, vbc, theta, P, Q, Imax, Slim, Vmin = 0, pqform = 'aligned', priority = 'P' }, out) {
  const va = (2 * vab + vbc) / 3, vb = (vbc - vab) / 3, vc = -va - vb;
  abScratch[0] = va; abScratch[1] = vb; abScratch[2] = vc;
  const al = new Float64Array(3);
  clarke(abScratch, al, false);
  const [d, q] = parkAxes({ refaxis: 'd', qaxis: 'lead' }, theta);
  alphaBetaToDq(al[0], al[1], d, q, dqScratch);
  const vd = dqScratch[0], vq = dqScratch[1], exact = pqform === 'exact';
  const v2 = exact ? Math.max(vd * vd + vq * vq, Vmin * Vmin) : 0, Vef = exact ? Math.sqrt(v2) : Math.max(vd, Vmin);
  const SI = 1.5 * Vef * Imax, Smax = Slim > 0 ? Math.min(Slim, SI) : SI;
  const [Pl, Ql] = Vef > 0 ? saturatePowers(P, Q, Smax, priority) : [0, 0];
  let id = 0, iq = 0;
  if (Vef > 0) {
    if (exact) { const k = 2 / (3 * v2); id = k * (vd * Pl + vq * Ql); iq = k * (vq * Pl - vd * Ql); }
    else { const k = 2 * vd / (3 * Vef * Vef); id = k * Pl; iq = -k * Ql; }   // = 2P/(3vd) acima do piso Vmin; linear em vd abaixo dele (zero com tensão nula)
  }
  dqToAlphaBeta(id, iq, d, q, dqScratch);
  iclarke(dqScratch[0], dqScratch[1], 0, iabc, false);
  out[0] = iabc[0]; out[1] = iabc[1]; out[2] = iabc[2];
  return { vd, vq, P: Pl, Q: Ql, Smax, limited: Pl !== P || Ql !== Q };
}

/** Correntes das três fontes em triângulo (a→b, b→c, c→a) que produzem as correntes de linha ia, ib, ic (soma nula). */
export function deltaCurrents(i, out) {
  out[0] = (i[0] - i[1]) / 3; out[1] = (i[1] - i[2]) / 3; out[2] = (i[2] - i[0]) / 3;
}

/**
 * Pinos de sinal de entrada do bloco do trifásico, de cima para baixo: `theta`, `P` (extP), `Q` (extQ), `FP` (extFP); os que a forma não usa não existem.
 * @param {object} p  parâmetros (`pqmode`, `extP`, `extQ`, `extFP`)
 */
export function cplAc3Inputs(p) {
  const mode = PQ_MODES.includes(p.pqmode) ? p.pqmode : 'pq', on = (v) => v === true || v === 'true';
  return ['theta', ...(mode !== 'qonly' && on(p.extP) ? ['P'] : []), ...(mode === 'pq' || mode === 'qonly' ? (on(p.extQ) ? ['Q'] : []) : []), ...(mode === 'pf' && on(p.extFP) ? ['FP'] : [])];
}

/** Nome sem caracteres inválidos para ids internos. */
const safe = (id) => String(id).replace(/[^A-Za-z0-9_]/g, '_');

/**
 * Expansão do `cpl_ac3` antes de compilar (como `expandPowerMeters`): dois voltímetros de linha (vab, vbc), o bloco `cpl_ac3_core` (as correntes de
 * referência) e três fontes de corrente controladas em triângulo (`icontrolled`, ganho 1). A corrente responde um passo depois, como toda fonte controlada.
 * @param {{components:object[], nets?:object[]}} flat
 * @returns {object|null} modelo achatado expandido, ou null se não há `cpl_ac3`
 */
export function expandCplAc(flat) {
  if (!flat.components.some((c) => c.type === 'cpl_ac3')) return null;
  const used = new Set(flat.components.map((c) => c.id)), extra = [];
  const add = (comp) => { if (!used.has(comp.id)) { used.add(comp.id); extra.push(comp); } };
  const comps = flat.components.map((c) => {
    if (c.type !== 'cpl_ac3') return c;
    const tag = safe(c.id), net = (n) => `__cpl_${tag}_${n}`;
    if (['a', 'b', 'c'].some((k) => c.ports[k] === undefined)) return c;   // a validação aponta a porta não conectada
    add({ id: `__cplvm_${tag}_ab`, type: 'voltmeter', params: {}, ports: { p: c.ports.a, n: c.ports.b, v: net('vab') } });
    add({ id: `__cplvm_${tag}_bc`, type: 'voltmeter', params: {}, ports: { p: c.ports.b, n: c.ports.c, v: net('vbc') } });
    const ports = { vab: net('vab'), vbc: net('vbc'), iab: net('iab'), ibc: net('ibc'), ica: net('ica') };
    for (const k of cplAc3Inputs(c.params ?? {})) if (c.ports[k] !== undefined) ports[k] = c.ports[k];
    const params = { ...(c.params ?? {}) };
    if (params.Slim === '' || params.Slim === undefined) params.Slim = '0';   // vazio = sem limite de potência aparente (0 no bloco)
    add({ id: `__cplcore_${tag}`, type: 'cpl_ac3_core', params, ports });
    [['ab', 'a', 'b'], ['bc', 'b', 'c'], ['ca', 'c', 'a']].forEach(([k, p, n]) => add({ id: `__cplis_${tag}_${k}`, type: 'icontrolled', params: { gain: 1 }, ports: { p: c.ports[p], n: c.ports[n], u: net('i' + k) } }));
    return null;
  }).filter(Boolean);
  const all = [...comps, ...extra], nets = [...(flat.nets ?? [])], known = new Set(nets.map((n) => n.id));
  for (const c of all) for (const n of Object.values(c.ports)) if (!known.has(n)) { known.add(n); nets.push({ id: n, ports: [] }); }
  return { ...flat, components: all, nets };
}
