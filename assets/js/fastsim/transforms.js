/**
 * Transformadas de Clarke (abc <-> αβ0) e de Park (αβ <-> dq) do simulador rápido: funções puras, sem dependência de blocos,
 * compartilhadas pelos blocos `abc2ab`, `ab2abc`, `abc2dq`, `dq2abc`, `ab2dq`, `dq2ab` e por componentes que precisem delas.
 * `power`: invariância de potência (k = √(2/3)); caso contrário, de amplitude (k = 2/3). O eixo d está em θ medido a partir de α (fase a)
 * e o eixo q em θ ± 90° (`qaxis`); `refaxis = 'q'` coloca o eixo q em θ. A convenção do bloco está em docs/FAST-SIM.md.
 * @module fastsim/transforms
 */
const SQRT3 = Math.sqrt(3);

/** abc -> αβ0: escreve `out[0..2]` (α, β, sequência zero) a partir de `x = [a, b, c]`. */
export function clarke(x, out, power) {
  const [a, b, c] = x, k = power ? Math.sqrt(2 / 3) : 2 / 3;
  out[0] = k * (a - (b + c) / 2); out[1] = k * (SQRT3 / 2) * (b - c); out[2] = (a + b + c) * (power ? 1 / SQRT3 : 1 / 3);
}

/** αβ0 -> abc: escreve `y[0..2]` a partir de α, β e sequência zero `z`. */
export function iclarke(al, be, z, y, power) {
  const k = power ? Math.sqrt(2 / 3) : 1, z0 = power ? z / SQRT3 : z;
  y[0] = k * al + z0; y[1] = k * (-al / 2 + (SQRT3 / 2) * be) + z0; y[2] = k * (-al / 2 - (SQRT3 / 2) * be) + z0;
}

/** Ângulos dos eixos d e q medidos a partir de α, para o ângulo `th` e `p = {refaxis, qaxis}`. */
export function parkAxes(p, th) {
  const lead = p.qaxis === 'lag' ? -Math.PI / 2 : Math.PI / 2, d = p.refaxis === 'q' ? th - lead : th;
  return [d, d + lead];
}

/** dq -> αβ para os ângulos de eixo `d` e `q` (de `parkAxes`): `out[0] = α`, `out[1] = β`. */
export function dqToAlphaBeta(xd, xq, d, q, out) {
  out[0] = xd * Math.cos(d) + xq * Math.cos(q); out[1] = xd * Math.sin(d) + xq * Math.sin(q);
}

/** αβ -> dq para os ângulos de eixo `d` e `q` (de `parkAxes`): `out[0] = d`, `out[1] = q`. */
export function alphaBetaToDq(al, be, d, q, out) {
  out[0] = al * Math.cos(d) + be * Math.sin(d); out[1] = al * Math.cos(q) + be * Math.sin(q);
}
