// Etapa C5 (docs/evlm/PLANO-REPRESENTACAO-UNIFILAR-SEP.md, seção 7, `equivalent_grid`): rede equivalente de Thévenin a partir do nível de curto-circuito. Módulo puro, sem DOM nem motor.
//
// Entradas: tensão nominal de LINHA `Vn` (V RMS), potência de curto-circuito trifásica `Scc` (VA), relação X/R de sequência positiva `xr` e a frequência `fn`. A sequência zero entra pela
// relação `z0z1` = |Z0|/|Z1| (padrão 1: rede "rígida" simétrica) e pela relação X/R própria `xr0` (padrão `xr`).
// Saída: Z1 e Z0 (R, X, L), o par (próprio, mútua) por fase para os indutores acoplados do EMT (Zs = (Z0 + 2 Z1)/3 e Zm = (Z0 − Z1)/3, ambos complexos, os mesmos da matriz de
// impedâncias de fase de uma rede transposta) e as correntes de falta de referência.

export class GridError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'GridError'; this.code = code; this.details = details; }
}
const need = (name, v, {allowZero = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || (allowZero ? v < 0 : v <= 0)) throw new GridError('grid-invalid-input', `${name} deve ser um número finito ${allowZero ? '≥ 0' : '> 0'} (valor: ${v}).`, {name, value: v});
  return v;
};
const polar = (mag, xr) => { const r = mag / Math.sqrt(1 + xr * xr); return {R: r, X: xr * r}; };

/**
 * Impedâncias da rede equivalente. `Z1 = Vn²/Scc` em módulo, com R = |Z| / √(1 + (X/R)²) e X = (X/R)·R. `L = X/ω`.
 * @returns {{Z1:{R:number,X:number,L:number}, Z0:{R:number,X:number,L:number}, self:{R:number,X:number,L:number}, mutual:{R:number,X:number,L:number}, Isc3:number, VphPeak:number}}
 */
export function gridImpedances({Vn, Scc, xr, fn, z0z1 = 1, xr0 = xr}) {
  need('Vn', Vn); need('Scc', Scc); need('xr', xr, {allowZero: true}); need('fn', fn); need('z0z1', z0z1); need('xr0', xr0, {allowZero: true});
  const w = 2 * Math.PI * fn, z1 = Vn * Vn / Scc;
  const Z1 = polar(z1, xr), Z0 = polar(z0z1 * z1, xr0);
  const self = {R: (Z0.R + 2 * Z1.R) / 3, X: (Z0.X + 2 * Z1.X) / 3}, mutual = {R: (Z0.R - Z1.R) / 3, X: (Z0.X - Z1.X) / 3};
  const withL = (z) => ({...z, L: z.X / w});
  return {Z1: withL(Z1), Z0: withL(Z0), self: withL(self), mutual: withL(mutual), Isc3: Scc / (Math.sqrt(3) * Vn), VphPeak: Vn * Math.sqrt(2 / 3)};
}

/** Módulo das correntes de falta (A RMS) numa barra sem pré-falta além da tensão nominal, por sequências: trifásica, fase–fase, fase–terra e fase–fase–terra (corrente de terra). */
export function faultCurrents(g, Vn) {
  need('Vn', Vn);
  const Vf = Vn / Math.sqrt(3), z1 = Math.hypot(g.Z1.R, g.Z1.X), cabs = (re, im) => Math.hypot(re, im);
  const z0 = {R: g.Z0.R, X: g.Z0.X};
  const sum = {R: 2 * g.Z1.R + z0.R, X: 2 * g.Z1.X + z0.X};
  // fase–fase–terra: I0 = −Vf·Z2 / (Z1 Z2 + Z1 Z0 + Z2 Z0), com Z2 = Z1; a corrente de terra é 3·I0
  const mul = (a, b) => ({R: a.R * b.R - a.X * b.X, X: a.R * b.X + a.X * b.R});
  const add = (a, b) => ({R: a.R + b.R, X: a.X + b.X});
  const dbl = mul(g.Z1, g.Z1), den = add(dbl, mul({R: 2 * g.Z1.R, X: 2 * g.Z1.X}, z0));
  const den2 = cabs(den.R, den.X);
  return {three: Vf / z1, lineLine: Math.sqrt(3) * Vf / (2 * z1), lineGround: 3 * Vf / cabs(sum.R, sum.X), doubleLineGroundEarth: 3 * Vf * z1 / den2};
}
