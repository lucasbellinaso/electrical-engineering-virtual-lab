// HVDC, fatia 3 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 12.1): balanço de potência em REGIME PERMANENTE de uma estação conversora VSC (dois níveis ou MMC). Módulo puro, sem DOM,
// sem editor e sem motor: o contrato mínimo do nível "regime permanente" do plano (P e Q no lado CA, tensão e corrente CC, perdas e limites). Nada é habilitado na paleta por este módulo.
//
// Convenção de sinais (a do plano): potências positivas ENTRANDO na estação. Do lado CA, P_ca > 0 é retificação; do lado CC, P_cc > 0 é a potência que a rede CC entrega à estação (inversão).
// Balanço (regime permanente, sem variação de energia armazenada):  P_ca + P_cc = P_perdas,  com P_perdas ≥ 0.
// Perdas: P_perdas = a + b·I + c·I²  (W), com I = |S| / (√3·V_ca) a corrente de linha eficaz do conversor (A), V_ca a tensão de linha eficaz (V), S = P_ca + jQ_ca. Os coeficientes
// a (W), b (V) e c (Ω) são DADOS do equipamento, nunca inferidos. Q_ca é livre dentro do limite |S| ≤ S_max (capacidade aparente), sem mais restrições de capability.
// A corrente CC entrando na estação é I_cc = P_cc / V_cc (V_cc = tensão entre os terminais CC declarados; mesma convenção de potência: total ou por polo, como em dc-bases.js).
// Não modelado aqui (e portanto não habilitado): LCC (consumo de reativo ligado a P e ao ângulo de disparo), controle, dinâmica de energia (dE/dt), chaveamento, perdas dependentes da tensão CC.

export const STATION_TECHNOLOGIES = Object.freeze(['vsc-2l', 'mmc']);
const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const positive = (x) => finite(x) && x > 0;
const SQRT3 = Math.sqrt(3);

function check({technology, Vac, Smax, loss}) {
  if (technology === 'lcc') return {ok: false, code: 'station-technology-unsupported', technology};
  if (!STATION_TECHNOLOGIES.includes(technology)) return {ok: false, code: 'station-technology-invalid', technology};
  if (!positive(Vac)) return {ok: false, code: 'station-voltage-invalid'};
  if (!positive(Smax)) return {ok: false, code: 'station-capacity-invalid'};
  const {a, b, c} = loss ?? {};
  if (![a, b, c].every((x) => finite(x) && x >= 0)) return {ok: false, code: 'station-loss-invalid'};
  return {ok: true};
}
/** Rendimento: potência que sai ÷ potência que entra, só quando há transferência entre os lados (sinais opostos); se os dois lados alimentam as perdas, ou não há potência de entrada, é `null`. */
function efficiencyOf(Pac, Pdc) {
  if (Pac > 0 && Pdc <= 0) return -Pdc / Pac + 0;
  if (Pac < 0 && Pdc > 0) return -Pac / Pdc;
  return null;
}

/** Perdas (W) e corrente de linha (A) para P_ca e Q_ca dados. */
function losses({Pac, Qac, Vac, loss}) {
  const S = Math.hypot(Pac, Qac), I = S / (SQRT3 * Vac);
  return {S, I, Ploss: loss.a + loss.b * I + loss.c * I * I};
}

/**
 * Balanço a partir do lado CA: dados P_ca e Q_ca (entrando), devolve as perdas, a potência CC que entra na estação (P_cc = P_perdas − P_ca) e a corrente CC se `Vdc` é dado.
 * `limit`: `true` se |S| > S_max (o ponto de operação excede a capacidade; o resultado continua calculado).
 * @returns {{ok:true, Pac, Qac, S, Iac, Ploss, Pdc, Idc?:number, limit:boolean, efficiency:number|null} | {ok:false, code:string}}
 */
export function stationFromAc({technology, Pac, Qac = 0, Vac, Smax, loss, Vdc} = {}) {
  const v = check({technology, Vac, Smax, loss});
  if (!v.ok) return v;
  if (!finite(Pac) || !finite(Qac)) return {ok: false, code: 'station-power-invalid'};
  if (Vdc !== undefined && !positive(Vdc)) return {ok: false, code: 'station-dc-voltage-invalid'};
  const {S, I, Ploss} = losses({Pac, Qac, Vac, loss}), Pdc = Ploss - Pac;
  const out = {ok: true, Pac, Qac, S, Iac: I, Ploss, Pdc, limit: S > Smax * (1 + 1e-12), efficiency: efficiencyOf(Pac, Pdc)};
  if (Vdc !== undefined) out.Idc = Pdc / Vdc;
  return out;
}

/**
 * Balanço a partir do lado CC: dado P_cc (entrando) e Q_ca, resolve P_ca tal que P_ca + P_cc = P_perdas(P_ca, Q_ca). As perdas dependem de |S| e portanto de P_ca: resolve-se por bissecção
 * (f(P_ca) = P_ca + P_cc − P_perdas é crescente quando dP_perdas/dP_ca < 1, o que vale para coeficientes realistas; do contrário devolve `station-balance-unsolvable`).
 * @returns {{ok:true, ...} (como `stationFromAc`) | {ok:false, code:string}}
 */
export function stationFromDc({technology, Pdc, Qac = 0, Vac, Smax, loss, Vdc} = {}) {
  const v = check({technology, Vac, Smax, loss});
  if (!v.ok) return v;
  if (!finite(Pdc) || !finite(Qac)) return {ok: false, code: 'station-power-invalid'};
  const f = (P) => P + Pdc - losses({Pac: P, Qac, Vac, loss}).Ploss;
  let lo = -Math.abs(Pdc) - Smax - 1, hi = Math.abs(Pdc) + Smax + 1;
  hi += loss.a + loss.b * 1e3 + 1; lo -= loss.a + 1;
  // aumenta o intervalo até f mudar de sinal (as perdas podem exceder |P| em operação com Q grande)
  for (let k = 0; k < 60 && !(f(lo) < 0 && f(hi) > 0); k++) { lo *= 2; hi *= 2; }
  if (!(f(lo) < 0 && f(hi) > 0)) return {ok: false, code: 'station-balance-unsolvable'};
  for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; (f(mid) < 0 ? (lo = mid) : (hi = mid)); if (hi - lo <= 1e-12 * Math.max(1, Math.abs(hi))) break; }
  const r = stationFromAc({technology, Pac: (lo + hi) / 2, Qac, Vac, Smax, loss, Vdc});
  return r.ok && Math.abs(r.Pdc - Pdc) > 1e-6 * Math.max(1, Math.abs(Pdc), r.Ploss) ? {ok: false, code: 'station-balance-unsolvable'} : r;
}
