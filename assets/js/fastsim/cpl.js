/**
 * Carga e gerador de potência constante em CC (docs/FASTSIM-PLANO-MELHORIAS.md, Item 3, seções 3.5 e 3.6): características i(v) por sentido
 * (tabela linear por partes para o resistor não linear `NR` da rede), partida do gerador e estabilidade local. Funções puras, sem dependência
 * de blocos nem do editor.
 *
 * Convenção passiva: i entra pelo terminal `p`, v = v_p − v_n com sinal, p_abs = v·i. P > 0 absorve (carga); P < 0 fornece (gerador).
 * @module fastsim/cpl
 */

/** Tolerância relativa padrão da aproximação linear por partes de P/v (razão entre vértices consecutivos r = 1 + √(8·tol)). */
export const CPL_TOL = 2e-5;
/** Fração de Vmax/Imax usada como resistência série R_cv do modo de tensão constante (regulação de Vmax com erro ≤ esta fração de Vmax). */
export const CPL_RCV_FRACTION = 1e-3;
/** Alcance da tabela acima da tensão de transição (múltiplos de V_trans); além dele a corrente permanece constante. */
const REACH = 1e3;
/** Piso de V_z como fração de V_trans (a região linear da carga nunca tem largura nula, mesmo com Vmin = 0). */
const VZ_FLOOR = 1e-3;
/** Alcance mínimo da tabela, em múltiplos de Vmax: potências pequenas (V_trans ≈ 0) continuam P/v até esta tensão. */
const REACH_VMAX = 1e3;

const fin = (v, name) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`cpl: ${name} inválido`); return v; };
const pos = (v, name) => { if (!(fin(v, name) > 0)) throw new Error(`cpl: ${name} deve ser > 0`); return v; };

/** Vértices geométricos de a até b (inclusive), razão ≤ r. */
function geometric(a, b, r) {
  const n = Math.max(1, Math.ceil(Math.log(b / a) / Math.log(r))), q = (b / a) ** (1 / n), out = [a];
  for (let k = 1; k < n; k++) out.push(a * q ** k);
  out.push(b);
  return out;
}

/** Tabela (x estritamente crescente) a partir de pares; descarta vértices repetidos. */
function table(pairs) {
  const x = [], y = [];
  for (const [vx, vy] of pairs) { if (x.length && !(vx > x[x.length - 1] + 1e-12 * Math.max(1, Math.abs(vx)))) continue; x.push(vx); y.push(vy); }
  return { x: Float64Array.from(x), y: Float64Array.from(y) };
}

/**
 * Parâmetros derivados e avisos de configuração (seções 3.5.1 e 3.14, questão 15): só aviso, nunca erro.
 * @param {{P:number, Imax:number, Vmax:number, Vmin?:number}} p  `P` em módulo
 * @returns {{Vtrans:number, Vz:number, Pmax:number, warnings:string[]}}
 */
export function cplDerived({ P, Imax, Vmax, Vmin = 0 }) {
  const Pa = Math.abs(fin(P, 'P')); pos(Imax, 'Imax'); pos(Vmax, 'Vmax');
  const Vtrans = Pa / Imax, warnings = [];
  const Vz = Math.max(Math.min(Math.max(Vmin, 0), Vtrans), VZ_FLOOR * Vtrans);   // piso relativo: Vmin = 0 não pode colapsar a região linear (vértices coincidentes)
  if (Vmin > Vtrans && Pa > 0) warnings.push('vmin');
  if (Vtrans >= Vmax && Pa > 0) warnings.push('power-unreachable');
  return { Vtrans, Vz, Pmax: Imax * Vmax, warnings };
}

/** Tabela odd da carga (seção 3.5.1) para a potência `Pa` > 0: i = clip(Pa·v/max(v², Vz²), ±Imax), limitada acima de `vhi`. */
function loadHalf(Pa, Imax, Vz, Vtrans, tol, vhi) {
  const v1 = Imax * Vz * Vz / Pa;                       // fim da região linear (i = Imax)
  const r = 1 + Math.sqrt(8 * tol);
  const pts = [[0, 0], [v1, Imax], [Vtrans, Imax]];
  for (const v of geometric(Vtrans, vhi, r).slice(1)) pts.push([v, Pa / v]);
  pts.push([vhi * 10, Pa / vhi]);                       // cauda de inclinação nula (nunca troca de sinal)
  return pts;
}

/**
 * Característica i(v) (corrente absorvida em `p`) de uma carga ou de um gerador de potência constante em CC.
 * @param {object} o
 * @param {number} o.P potência com sinal da convenção passiva (> 0 carga, < 0 gerador, 0 inativo)
 * @param {number} o.Imax corrente máxima (A, > 0) @param {number} o.Vmax tensão do modo CV do gerador (V, > 0) @param {number} [o.Vmin] piso de regularização (V)
 * @param {'block'|'cc'} [o.vneg] gerador com v < 0 (padrão 'block') @param {'cc'|'soft'} [o.startup] partida do gerador (padrão 'cc')
 * @param {number} [o.tol] tolerância relativa da aproximação linear por partes @param {number} [o.rcv] resistência série do modo CV (Ω)
 * @returns {{x:Float64Array, y:Float64Array, Vtrans:number, Vz:number, Rcv:number, warnings:string[]}}
 */
export function cplDcCurve({ P, Imax, Vmax, Vmin = 0, vneg = 'block', startup = 'cc', tol = CPL_TOL, rcv }) {
  fin(P, 'P'); pos(Imax, 'Imax'); pos(Vmax, 'Vmax'); pos(tol, 'tol');
  const Pa = Math.abs(P), d = cplDerived({ P, Imax, Vmax, Vmin });
  const { Vtrans, Vz } = d, Rcv = rcv ?? CPL_RCV_FRACTION * Vmax / Imax;
  if (Pa === 0) return { x: Float64Array.of(-1, 0, 1), y: Float64Array.of(0, 0, 0), Vtrans, Vz, Rcv, warnings: d.warnings };
  if (P > 0) {
    const vhi = Math.max(REACH * Vtrans, REACH_VMAX * Vmax), half = loadHalf(Pa, Imax, Vz, Vtrans, tol, vhi);
    const neg = half.slice(1).reverse().map(([v, i]) => [-v, -i]);
    return { ...table([...neg, ...half]), Vtrans, Vz, Rcv, warnings: d.warnings };
  }
  // gerador: corrente absorvida i ≤ 0 em operação normal; modo CV: parede de inclinação 1/Rcv em Vmax
  const iV = Math.min(Imax, Pa / Vmax), wall = [[Vmax, -iV], [Vmax + Rcv * iV, 0], [Vmax + Rcv * iV + Vmax, 0]];
  const cutoff = (REACH * Math.max(Vmax, Vtrans));
  const eps = 1e-3 * Math.min(Vmax, Math.max(Vtrans, Vz, 1e-3 * Vmax));   // rampa de bloqueio → condução em v = 0
  // v < 0: `vneg` decide sempre (também com startup = soft): bloqueia ou conduz −Imax
  const negSide = (iAt0) => (vneg === 'cc' ? [[-cutoff, -Imax], [-eps, -Imax], [0, iAt0]] : [[-cutoff, 0], [-eps, 0], [0, iAt0]]);
  if (startup === 'soft') {
    // v ≥ 0: característica ímpar da carga de mesma potência, com sinal trocado (i(0) = 0: não energiza um barramento descarregado)
    const half = loadHalf(Pa, Imax, Vz, Vtrans, tol, Math.max(Vmax, Vtrans));
    const upto = half.filter(([v]) => v > 0 && v < Vmax);
    const pos0 = [...upto.map(([v, i]) => [v, -i]), [Vmax, -iV], ...wall.slice(1)];
    return { ...table([...negSide(0), ...pos0]), Vtrans, Vz, Rcv, warnings: d.warnings };
  }
  const pts = [...negSide(-Imax)];
  if (Vtrans < Vmax) {
    pts.push([Vtrans, -Imax]);
    for (const v of geometric(Vtrans, Vmax, 1 + Math.sqrt(8 * tol)).slice(1, -1)) pts.push([v, -Pa / v]);
  } else pts.push([Vmax, -Imax]);
  pts.push(...(Vtrans < Vmax ? wall : [[Vmax + Rcv * Imax, 0], [Vmax + Rcv * Imax + Vmax, 0]]));
  return { ...table(pts), Vtrans, Vz, Rcv, warnings: d.warnings };
}

/** Corrente absorvida da característica (interpolação linear; extremos extrapolados como no `NR`). */
export function cplCurrent(curve, v) {
  const { x, y } = curve, n = x.length;
  let k = 0;
  while (k < n - 2 && v > x[k + 1]) k++;
  return y[k] + (y[k + 1] - y[k]) * (v - x[k]) / (x[k + 1] - x[k]);
}

/**
 * Energização de um capacitor ideal C, inicialmente descarregado, por um gerador (seção 3.5.2): instantes de transição CC→CP e CP→CV e tensão v(t).
 * @param {{C:number, Pg:number, Imax:number, Vmax:number}} o
 */
export function generatorStartup({ C, Pg, Imax, Vmax }) {
  pos(C, 'C'); pos(Pg, 'Pg'); pos(Imax, 'Imax'); pos(Vmax, 'Vmax');
  const Vtrans = Pg / Imax;
  if (Vtrans >= Vmax) { const tV = C * Vmax / Imax; return { Vtrans, ttr: tV, tV, v: (t) => (t < tV ? Imax * t / C : Vmax) }; }
  const ttr = C * Vtrans / Imax, tV = ttr + C * (Vmax * Vmax - Vtrans * Vtrans) / (2 * Pg);
  return { Vtrans, ttr, tV, v: (t) => (t <= ttr ? Imax * t / C : t < tV ? Math.sqrt(Vtrans * Vtrans + 2 * Pg * (t - ttr) / C) : Vmax) };
}

/**
 * Estabilidade local de uma fonte V_s com R_s e L em série, capacitor C em paralelo e carga de potência constante P > 0 na região CP (seção 3.5.3).
 * Equilíbrios V± = (V_s ± √(V_s² − 4 R_s P))/2; Jacobiana [[−R_s/L, −1/L], [1/C, P/(C V²)]]; estável ⇔ L P/(C V²) < R_s < V²/P.
 * @returns {{exists:boolean, equilibria:{V:number, trace:number, det:number, eigenvalues:{re:number, im:number}[], stable:boolean}[]}}
 */
export function cplStability({ Vs, Rs, L, C, P }) {
  pos(Rs, 'Rs'); pos(L, 'L'); pos(C, 'C'); pos(P, 'P'); fin(Vs, 'Vs');
  const disc = Vs * Vs - 4 * Rs * P;
  if (disc < 0) return { exists: false, equilibria: [] };
  const roots = disc === 0 ? [Vs / 2] : [(Vs + Math.sqrt(disc)) / 2, (Vs - Math.sqrt(disc)) / 2];
  return {
    exists: true,
    equilibria: roots.map((V) => {
      const trace = -Rs / L + P / (C * V * V), det = (1 - Rs * P / (V * V)) / (L * C), h = trace / 2, q = h * h - det;
      const eigenvalues = q >= 0 ? [{ re: h + Math.sqrt(q), im: 0 }, { re: h - Math.sqrt(q), im: 0 }] : [{ re: h, im: Math.sqrt(-q) }, { re: h, im: -Math.sqrt(-q) }];
      return { V, trace, det, eigenvalues, stable: trace < 0 && det > 0 };
    }),
  };
}

/** Reamostra a tabela `curve` nos vértices `xs` (crescentes), por varredura de dois ponteiros. */
function resample(curve, xs) {
  const { x, y } = curve, n = x.length, out = new Float64Array(xs.length);
  let k = 0;
  for (let j = 0; j < xs.length; j++) {
    const v = xs[j];
    while (k < n - 2 && v > x[k + 1]) k++;
    out[j] = y[k] + (y[k + 1] - y[k]) * (v - x[k]) / (x[k + 1] - x[k]);
  }
  return out;
}

/** Largura relativa dos intervalos de quantização da potência de referência externa (0,1 %). */
export const CPL_P_BIN = 1.001;

/**
 * Banco de curvas para a potência de referência EXTERNA (pino `P`): os vértices x são fixos (grade geométrica de Vmax·1e-3 a Vmax·100, nos dois sentidos,
 * mais 0 e a parede do CV) e a corrente absorvida y depende da potência quantizada em intervalos relativos de 0,1 %. Aproxima os joelhos de CC↔CP pela grade
 * (a tabela de uma potência constante usa vértices exatos: `cplDcCurve`).
 * @param {{Imax:number, Vmax:number, Vmin?:number, vneg?:string, startup?:string, tol?:number}} o
 * @returns {{x:Float64Array, binOf:(P:number)=>number, powerOfBin:(bin:number)=>number, curveOfBin:(bin:number)=>Float64Array, size:()=>number}}
 */
export function cplDcBank({ Imax, Vmax, Vmin = 0, vneg = 'block', startup = 'cc', tol = CPL_TOL, maxCurves = 64 }) {
  pos(Imax, 'Imax'); pos(Vmax, 'Vmax');
  const lo = Vmax * 1e-3, hi = Vmax * 100, r = 1.02, g = geometric(lo, hi, r);
  const eps = 1e-3 * Math.min(Vmax, 1e-3 * Vmax), wall = Vmax + CPL_RCV_FRACTION * Vmax;
  const sorted = [...g.map((v) => -v).reverse(), -eps, 0, ...g, Vmax, wall].sort((a, b) => a - b);   // ordenar ANTES de eliminar repetidos: Vmax e a parede ficam na grade
  const xs = sorted.filter((v, k, a) => k === 0 || v > a[k - 1] + 1e-12 * Math.max(1, Math.abs(v)));
  const x = Float64Array.from(xs), Pref = 1e-6 * Imax * Vmax, ln = Math.log(CPL_P_BIN);
  const cache = new Map();
  const powerOfBin = (b) => (b === 0 ? 0 : Math.sign(b) * Pref * CPL_P_BIN ** (Math.abs(b) - 1));
  return {
    x,
    binOf: (P) => (!Number.isFinite(P) || Math.abs(P) < Pref ? 0 : Math.sign(P) * (1 + Math.round(Math.log(Math.abs(P) / Pref) / ln))),
    powerOfBin,
    curveOfBin(bin) {
      if (cache.has(bin)) { const c = cache.get(bin); cache.delete(bin); cache.set(bin, c); return c; }
      const P = powerOfBin(bin), iV = Math.min(Imax, Math.abs(P) / Vmax) || Imax;
      const t = cplDcCurve({ P, Imax, Vmax, Vmin, vneg, startup, tol: Math.max(tol, 1e-3), rcv: CPL_RCV_FRACTION * Vmax / iV });
      const y = resample(t, x);
      cache.set(bin, y);
      if (cache.size > maxCurves) cache.delete(cache.keys().next().value);
      return y;
    },
    size: () => cache.size,
  };
}
