// Bases de uma zona CC (plano 12.1 de docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md): funções puras, sem fatores trifásicos.
// A zona declara os terminais da tensão-base e se a potência-base é total ou por polo; para o MESMO par de terminais e a MESMA convenção de potência,
//   I_b = P_b / V_b   e   Z_b = V_b^2 / P_b.
// Convenções diferentes dão bases diferentes: I_b coincide (a mesma corrente de polo) mas Z_b não; a pu de uma impedância só vale com a convenção declarada.
// Sem unidade implícita: tensão em V, potência em W, corrente em A, impedância em ohm. L e C ficam em SI até haver bases dinâmicas próprias do CC.

export const DC_VOLTAGE_TERMINALS = Object.freeze(['pole-pole', 'pole-ground', 'pole-return']);
export const DC_POWER_SCOPES = Object.freeze(['total', 'per-pole']);
const finitePositive = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;

/**
 * Bases de uma zona CC. `{V, P, terminals, scope}`: V em volts entre os `terminals` declarados; P em watts, `total` ou `per-pole`.
 * @returns {{ok:true, Vb:number, Pb:number, Ib:number, Zb:number, terminals:string, scope:string} | {ok:false, code:string}}
 */
export function dcBases({V, P, terminals, scope} = {}) {
  if (!finitePositive(V)) return {ok: false, code: 'dc-base-voltage-invalid'};
  if (!finitePositive(P)) return {ok: false, code: 'dc-base-power-invalid'};
  if (!DC_VOLTAGE_TERMINALS.includes(terminals)) return {ok: false, code: 'dc-base-terminals-invalid'};
  if (!DC_POWER_SCOPES.includes(scope)) return {ok: false, code: 'dc-base-scope-invalid'};
  const Ib = P / V, Zb = V / Ib;   // V/Ib evita o produto intermediário V*V, que estoura para tensões e potências muito grandes
  if (!Number.isFinite(Ib) || !Number.isFinite(Zb) || Ib <= 0 || Zb <= 0) return {ok: false, code: 'dc-base-out-of-range'};
  return {ok: true, Vb: V, Pb: P, Ib, Zb, terminals, scope};
}

/**
 * As duas convenções equivalentes de um bipolo simétrico de ±`Vpole` e `Ptotal`: entre polos com potência total, e polo–terra com potência por polo.
 * Mesma corrente de polo (`Ib` igual) e `Zb` diferente (a convenção polo–polo tem o dobro): quem declara pu deve declarar a convenção.
 */
export function symmetricBipoleBases({Vpole, Ptotal} = {}) {
  if (!finitePositive(Vpole)) return {ok: false, code: 'dc-base-voltage-invalid'};
  if (!finitePositive(Ptotal)) return {ok: false, code: 'dc-base-power-invalid'};
  const poleToPole = dcBases({V: 2 * Vpole, P: Ptotal, terminals: 'pole-pole', scope: 'total'}), poleToGround = dcBases({V: Vpole, P: Ptotal / 2, terminals: 'pole-ground', scope: 'per-pole'});
  if (!poleToPole.ok) return poleToPole;
  if (!poleToGround.ok) return poleToGround;
  return {ok: true, poleToPole, poleToGround};
}
