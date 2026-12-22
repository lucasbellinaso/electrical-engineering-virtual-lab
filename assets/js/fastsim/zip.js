/**
 * Modelo ZIP de carga (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 11, etapa Z1): potência ativa e reativa como composição de impedância constante (Z),
 * corrente constante (I) e potência constante (P) da tensão normalizada v = V/V0:
 *   P = P0·(zp·v² + ip·v + pp),   Q = Q0·(zq·v² + iq·v + pq),   zp + ip + pp = 1,  zq + iq + pq = 1.
 * P e Q compõem-se de forma independente. Funções puras, sem estado; o núcleo `cpl_ac1_core` / `cpl_ac3_core` multiplica as potências pedidas por estes fatores antes
 * da regularização e da saturação (cpl-ac.js).
 * @module fastsim/zip
 */
export const LOAD_MODELS = Object.freeze(['constant-power', 'zip']);

/** Fator polinomial de uma parcela: zi·v² + ii·v + (1 − zi − ii). */
export const zipFactor = (z, i, v) => z * v * v + i * v + (1 - z - i);

/**
 * Potências de um ZIP à tensão normalizada v.
 * @param {{P0:number, Q0:number, zp?:number, ip?:number, zq?:number, iq?:number}} o
 * @returns {{P:number, Q:number}}
 */
export function zipPowers({ P0, Q0, zp = 0, ip = 0, zq = 0, iq = 0 }, v) {
  return { P: P0 * zipFactor(zp, ip, v), Q: Q0 * zipFactor(zq, iq, v) };
}

/**
 * Lê e valida os parâmetros ZIP de um componente (`loadModel`, `V0`, `zp`, `ip`, `zq`, `iq`; `pp` e `pq` são o que falta para 1).
 * @returns {null | {V0:number, zp:number, ip:number, zq:number, iq:number}} null = potência constante (modelo atual)
 */
export function zipConfig(p, id = '') {
  const model = p.loadModel ?? 'constant-power';
  if (!LOAD_MODELS.includes(model)) throw new Error(`fastsim: ${id}: loadModel inválido '${model}' (constant-power | zip)`);
  if (model === 'constant-power') return null;
  const num = (name, d) => { const x = Number(p[name] ?? d); if (!Number.isFinite(x)) throw new Error(`fastsim: ${id}: ${name} inválido`); return x; };
  const V0 = num('V0', 0);
  if (!(V0 > 0)) throw new Error(`fastsim: ${id}: V0 inválido (tensão de referência do ZIP, > 0)`);
  const c = { V0, zp: num('zp', 0), ip: num('ip', 0), zq: num('zq', 0), iq: num('iq', 0) };
  for (const [a, b, n] of [['zp', 'ip', 'P'], ['zq', 'iq', 'Q']]) {
    if (c[a] < 0 || c[b] < 0 || c[a] + c[b] > 1 + 1e-12) throw new Error(`fastsim: ${id}: coeficientes ZIP de ${n} inválidos (${a}, ${b} ≥ 0 e ${a} + ${b} ≤ 1; o resto é potência constante)`);
  }
  return c;
}

/** Potências pedidas (P, Q) escaladas pelo ZIP na amplitude de pico de fase `Vhat` (sem ZIP: inalteradas). */
export function applyZip(zip, P, Q, Vhat) {
  if (!zip) return [P, Q];
  const v = Vhat / zip.V0;
  return [P * zipFactor(zip.zp, zip.ip, v), Q * zipFactor(zip.zq, zip.iq, v)];
}
