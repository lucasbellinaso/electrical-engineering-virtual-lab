// Matrizes por km de uma linha aérea a partir dos condutores e do solo (docs/SEP-MRT.md, seção 2): `input` = geometry da linha. Módulo puro, sem DOM nem motor.
//
// Impedância: Carson com o primeiro termo da série (Carson–Clem), o usual em redes de distribuição. Com D_e = 658,87·√(ρ/f) m, a profundidade do condutor de retorno equivalente:
//   Z_ii = R_c + π²·f·10⁻⁴ + jω·2·10⁻⁴·ln(D_e/RMG)      Z_ij = π²·f·10⁻⁴ + jω·2·10⁻⁴·ln(D_e/D_ij)      (Ω/km)
// O retorno pela terra está em todos os termos: um condutor só (MRT) usa Z_ii, e a soma das correntes das fases é a corrente do solo.
// Capacitância: coeficientes de potencial com as imagens num solo condutor, P_ii = ln(2h_i/r_i)/(2πε0) e P_ij = ln(S_ij/D_ij)/(2πε0); C = P⁻¹ (em editor/line-parameters.js).
// R e L valem na frequência `fg`: num transitório rápido o solo real tem R maior e L menor.

const EPS0 = 8.8541878128e-12;
/** Constante de D_e: 2·e^(½−γ)/√(2π·μ0), com γ a constante de Euler. */
const DE = 2 * Math.exp(0.5 - 0.57721566490153286) / Math.sqrt(2 * Math.PI * 4e-7 * Math.PI);
/** Profundidade do retorno pela terra (m): resistividade `rho` (Ω·m), frequência `f` (Hz). */
export const earthReturnDepth = (rho, f) => DE * Math.sqrt(rho / f);
/** Resistência do retorno pela terra (Ω/km), a mesma em todos os termos: 0,0592 em 60 Hz. */
export const earthReturnResistance = (f) => Math.PI ** 2 * f * 1e-4;

/**
 * @param {{x:number,h:number,R?:number,gmr?:number,r?:number}[]} wires posição horizontal e altura média (m), resistência (Ω/km), raio médio geométrico e raio (m) de cada condutor
 * @param {{rho:number,f:number,shunt?:boolean}} opt
 * @returns {{R:number[][],L:number[][],P:number[][]|null}} Ω/km, H/km e, com `shunt`, coeficientes de potencial em km/F
 */
export function overheadMatrices(wires, {rho, f, shunt = false}) {
  const De = earthReturnDepth(rho, f), Rg = earthReturnResistance(f), all = (fn) => wires.map((a, i) => wires.map((b, j) => fn(a, b, i === j)));
  const D = (a, b) => Math.hypot(a.x - b.x, a.h - b.h), S = (a, b) => Math.hypot(a.x - b.x, a.h + b.h);
  return {
    R: all((a, b, own) => (own ? a.R : 0) + Rg),
    L: all((a, b, own) => 2e-4 * Math.log(De / (own ? a.gmr : D(a, b)))),
    P: shunt ? all((a, b, own) => Math.log(own ? 2 * a.h / a.r : S(a, b) / D(a, b)) / (2 * Math.PI * EPS0 * 1e3)) : null,
  };
}
