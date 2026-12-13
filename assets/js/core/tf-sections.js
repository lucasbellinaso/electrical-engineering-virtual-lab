/**
 * Função de transferência por seções de 1ª e 2ª ordem (formas zpk e paralela), sem passar por polinômios de grau alto.
 *
 * Por que: expandir ∏(s − pᵢ) em coeficientes perde precisão rapidamente com o grau (os coeficientes crescem como o fatorial e
 * as raízes ficam muito sensíveis a eles). Aqui cada seção tem grau ≤ 2, de coeficientes bem condicionados, e as seções são combinadas
 * em espaço de estados: cascata (zpk) ou soma (paralela). A realização combinada serve a `s` (contínuo) e a `z` (discreto) igualmente,
 * pois só usa os coeficientes da seção.
 *
 * Raízes e resíduos: `z`, `p` e `r` aceitam vetores reais ou complexos, como saem do Scripts (`roots`, `residue`, `tf2zpk`): cada elemento é um
 * número ou um par [re, im]; as raízes complexas têm de vir em pares conjugados (validado por `groupConjugates`) e são agrupadas em seções de 2ª
 * ordem. Forma alternativa e mais antiga: pares só na metade superior em linhas [re im] de `zc`, `pc`, `rc` (cada linha vale re ± j·im).
 * Forma paralela contínua: H(s) = Σ rᵢ/(s − pᵢ) + Σ (cⱼ + j dⱼ)/(s − aⱼ − j bⱼ) + conj + d (como `residue`);
 * discreta: H(z) = Σ rᵢ/(1 − pᵢ z⁻¹) + … + d (como `residuez`). Os resíduos complexos são as linhas [re im] de `rc`, alinhadas a `pc`.
 * @module core/tf-sections
 */

const EPS = 1e-12;
const arr = (v) => Array.from(v ?? []);
/** Matriz n×2 (achatada por linhas ou lista de pares) -> [[re, im], ...]; erro se o comprimento for ímpar. */
export function pairRows(v, name) {
  const a = arr(v);
  if (a.length && Array.isArray(a[0])) return a.map((r) => [Number(r[0]), Number(r[1])]);
  if (a.length % 2) throw new RangeError(`${name}: use uma linha [re im] por par complexo (n×2)`);
  const out = [];
  for (let i = 0; i < a.length; i += 2) out.push([a[i], a[i + 1]]);
  return out;
}
const finite = (xs, name) => { for (const x of xs.flat(Infinity)) if (!Number.isFinite(x)) throw new RangeError(`${name} contém valor não finito`); };
const quad = (a, b) => [1, -2 * a, a * a + b * b];

const TOL_EXACT = 1e-8, TOL_PASTED = 1e-3;
const asC = (v) => (Array.isArray(v) ? [Number(v[0]), Number(v[1] ?? 0)] : [Number(v), 0]);
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/**
 * Agrupa uma lista de raízes (números ou [re, im]) em reais e pares conjugados: {real: x[], pairs: [[re, im>0, i, j]]}. Dentro de `TOL_EXACT` (relativo)
 * o par é aceito em silêncio; até `TOL_PASTED` (dados colados com poucos dígitos) é aceito com aviso e a raiz é simetrizada; além disso o sistema
 * não é real e dá RangeError. Uma parte imaginária desprezível (≤ TOL_EXACT) vira raiz real.
 * @param {(number|number[])[]} vals @param {string} name @param {(m:string)=>void} [warn]
 */
export function groupConjugates(vals, name, warn) {
  const R = arr(vals).map(asC);
  finite([R], name);
  const used = new Array(R.length).fill(false), real = [], pairs = [];
  R.forEach((c, i) => {
    if (used[i]) return;
    const sc = 1 + Math.hypot(...c);
    if (Math.abs(c[1]) <= TOL_EXACT * sc) { used[i] = true; real.push(c[0]); return; }
    let j = -1, bd = Infinity;
    R.forEach((q, l) => { if (l !== i && !used[l]) { const d = near(q, [c[0], -c[1]]); if (d < bd) { bd = d; j = l; } } });
    if (j < 0 || bd > TOL_PASTED * sc) throw new RangeError(`${name}: a raiz ${c[0]}${c[1] < 0 ? '-' : '+'}${Math.abs(c[1])}j não tem a conjugada: o sistema não é real`);
    if (bd > TOL_EXACT * sc) warn?.(`${name}: ${c[0]}${c[1] < 0 ? '-' : '+'}${Math.abs(c[1])}j e a sua conjugada diferem ${(bd / sc).toExponential(1)} (relativo): dados com poucos dígitos? Os pares foram simetrizados`);
    used[i] = used[j] = true;
    const a = (c[0] + R[j][0]) / 2, b = (Math.abs(c[1]) + Math.abs(R[j][1])) / 2;
    pairs.push([a, b, c[1] > 0 ? i : j, c[1] > 0 ? j : i]);   // índices: [membro de im > 0, membro de im < 0]
  });
  return { real, pairs };
}

/** Normaliza `{z, zc, p, pc, k}` com z, p reais ou complexos para reais + pares [re, im>0] (somados aos de zc, pc). */
export function normalizeZpk(spec, warn) {
  const zg = groupConjugates(spec.z, 'z', warn), pg = groupConjugates(spec.p, 'p', warn);
  return { z: zg.real, zc: [...zg.pairs.map(([a, b]) => [a, b]), ...pairRows(spec.zc, 'zc')], p: pg.real, pc: [...pg.pairs.map(([a, b]) => [a, b]), ...pairRows(spec.pc, 'pc')], k: spec.k };
}

/**
 * Normaliza `{r, rc, p, pc, d}`: `r` alinhado a `p` (mesmo comprimento; cada resíduo é o do polo de mesma posição). Polo complexo: o resíduo do
 * conjugado tem de ser o conjugado do resíduo (mesma tolerância e aviso de `groupConjugates`); polo real: resíduo real.
 */
export function normalizeParallel(spec, warn) {
  const P = arr(spec.p).map(asC), Rr = arr(spec.r).map(asC);
  if (P.length !== Rr.length) throw new RangeError(`paralela: r tem ${Rr.length} elementos e p tem ${P.length}`);
  const pg = groupConjugates(P, 'p', warn);
  const real = [], realR = [];
  P.forEach((c, i) => { if (Math.abs(c[1]) <= TOL_EXACT * (1 + Math.hypot(...c))) { real.push(c[0]); realR.push(i); } });
  const rReal = realR.map((i) => {
    const r = Rr[i];
    if (Math.abs(r[1]) > TOL_PASTED * (1 + Math.hypot(...r))) throw new RangeError(`paralela: o polo real ${P[i][0]} tem resíduo complexo (${r[0]}${r[1] < 0 ? '-' : '+'}${Math.abs(r[1])}j): o sistema não é real`);
    if (Math.abs(r[1]) > TOL_EXACT * (1 + Math.hypot(...r))) warn?.(`paralela: resíduo do polo ${P[i][0]} com parte imaginária pequena (${r[1]}): ignorada`);
    return r[0];
  });
  const pcOut = [], rcOut = [];
  for (const [a, b, iu, il] of pg.pairs) {
    const ru = Rr[iu], rl = Rr[il], d = near(ru, [rl[0], -rl[1]]), sc = 1 + Math.hypot(...ru);
    if (d > TOL_PASTED * sc) throw new RangeError(`paralela: os resíduos dos polos ${a}±${b}j não são conjugados: o sistema não é real`);
    if (d > TOL_EXACT * sc) warn?.(`paralela: resíduos dos polos ${a}±${b}j diferem ${(d / sc).toExponential(1)} (relativo) da conjugação: dados com poucos dígitos? Simetrizados`);
    pcOut.push([a, b]); rcOut.push([(ru[0] + rl[0]) / 2, (ru[1] - rl[1]) / 2]);
  }
  return { r: rReal, rc: [...rcOut, ...pairRows(spec.rc, 'rc')], p: real, pc: [...pcOut, ...pairRows(spec.pc, 'pc')], d: spec.d };
}

/* Seção = {num: coeficientes (grau do den + 1, potências decrescentes), den: [1, ...]}. */
const polyOf = (group) => {
  // group: lista de raízes {kind:'real', x} ou {kind:'pair', a, b}; grau total 0, 1 ou 2
  if (!group.length) return [1];
  if (group.length === 1) return group[0].kind === 'real' ? [1, -group[0].x] : quad(group[0].a, group[0].b);
  const [u, v] = group;   // dois reais
  return [1, -(u.x + v.x), u.x * v.x];
};
const orderOf = (group) => group.reduce((n, r) => n + (r.kind === 'pair' ? 2 : 1), 0);
const dist = (r, q) => {
  const pts = (x) => (x.kind === 'real' ? [[x.x, 0]] : [[x.a, x.b], [x.a, -x.b]]);
  let best = Infinity;
  for (const [a, b] of pts(r)) for (const [c, d] of pts(q)) best = Math.min(best, Math.hypot(a - c, b - d));
  return best;
};

/**
 * Seções da forma zpk: H = k ∏(s − zᵢ)/∏(s − pⱼ). Cada polo real é uma seção de 1ª ordem e cada par complexo uma de 2ª ordem; cada zero (ou
 * par) vai para a seção cujo polo está mais perto, respeitando o grau (zeros ≤ polos em cada seção). Se um par complexo de zeros não couber em
 * nenhuma seção de 2ª ordem, duas seções reais de 1ª ordem próximas são fundidas numa de 2ª.
 * @returns {{sections: {num:number[], den:number[]}[], k:number}}
 */
export function zpkSections({ z = [], zc = [], p = [], pc = [], k = 1 }) {
  const zr = arr(z), pr = arr(p), zp = pairRows(zc, 'zc'), pp = pairRows(pc, 'pc');
  finite([zr, pr, zp, pp, [k]], 'zpk');
  if (!pr.length && !pp.length) throw new RangeError('zpk precisa de ao menos um polo (para só um ganho use o bloco ganho)');
  if (pp.some(([, b]) => b <= 0) || zp.some(([, b]) => b <= 0)) throw new RangeError('pares complexos: informe a parte imaginária positiva (a linha [re im] vale re ± j·im)');
  if (zr.length + 2 * zp.length > pr.length + 2 * pp.length) throw new RangeError('função imprópria: mais zeros que polos');
  const secs = [...pr.map((x) => ({ poles: [{ kind: 'real', x }], zeros: [] })), ...pp.map(([a, b]) => ({ poles: [{ kind: 'pair', a, b }], zeros: [] }))];
  const free = (s) => orderOf(s.poles) - orderOf(s.zeros);
  const near = (zr0, cand) => cand.reduce((best, s) => { const d = Math.min(...s.poles.map((q) => dist(zr0, q))); return d < best.d ? { d, s } : best; }, { d: Infinity, s: null }).s;
  for (const [a, b] of zp.slice().sort((u, v) => Math.hypot(...v) - Math.hypot(...u))) {
    const zz = { kind: 'pair', a, b };
    let s = near(zz, secs.filter((q) => free(q) >= 2));
    if (!s) {   // funde as duas seções de 1ª ordem livres mais próximas
      const one = secs.filter((q) => orderOf(q.poles) === 1 && free(q) === 1);
      let best = null;
      for (let i = 0; i < one.length; i++) for (let j = i + 1; j < one.length; j++) {
        const d = dist(one[i].poles[0], one[j].poles[0]);
        if (!best || d < best.d) best = { d, i, j };
      }
      if (!best) throw new RangeError('zeros complexos sem seção de 2ª ordem livre: acrescente polos ou separe os zeros');
      const A = one[best.i], B = one[best.j];
      A.poles = [...A.poles, ...B.poles]; secs.splice(secs.indexOf(B), 1);
      s = A;
    }
    s.zeros.push(zz);
  }
  for (const x of zr.slice().sort((u, v) => Math.abs(v) - Math.abs(u))) {
    const zz = { kind: 'real', x }, s = near(zz, secs.filter((q) => free(q) >= 1));
    if (!s) throw new RangeError('função imprópria: zeros demais para as seções de polos');
    s.zeros.push(zz);
  }
  const sections = secs.map((s) => {
    const den = polyOf(s.poles), num = polyOf(s.zeros), n = den.length - 1;
    return { den, num: [...Array(n + 1 - num.length).fill(0), ...num] };
  });
  return { sections, k: Number(k) };
}

/**
 * Seções da forma paralela (`domain` 's' = residue, 'z' = residuez): uma por polo real e uma por par complexo conjugado. Polos repetidos
 * (ou polos em z = 0 no discreto) não são suportados: use a forma zpk.
 * @returns {{sections: {num:number[], den:number[]}[], d:number}}
 */
export function parallelSections({ r = [], p = [], rc = [], pc = [], d = 0 }, domain = 's') {
  const rr = arr(r), pr = arr(p), rcm = pairRows(rc, 'rc'), pp = pairRows(pc, 'pc');
  finite([rr, pr, rcm, pp, [d]], 'paralela');
  if (rr.length !== pr.length) throw new RangeError(`paralela: r tem ${rr.length} elementos e p tem ${pr.length}`);
  if (rcm.length !== pp.length) throw new RangeError(`paralela: rc tem ${rcm.length} linhas e pc tem ${pp.length}`);
  if (!pr.length && !pp.length) throw new RangeError('paralela precisa de ao menos um polo');
  if (pp.some(([, b]) => b <= 0)) throw new RangeError('pares complexos: informe a parte imaginária positiva (a linha [re im] vale re ± j·im)');
  const all = [...pr.map((x) => [x, 0]), ...pp];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    if (Math.hypot(all[i][0] - all[j][0], all[i][1] - all[j][1]) <= 1e-9 * Math.max(1, Math.hypot(...all[i]))) throw new RangeError('polos repetidos não são suportados na forma paralela: use a forma zpk');
    if (all[i][1] > 0 && Math.hypot(all[i][0] - all[j][0], all[i][1] + all[j][1]) <= 1e-9) throw new RangeError('polos repetidos não são suportados na forma paralela: use a forma zpk');
  }
  const disc = domain === 'z';
  if (disc && all.some(([a, b]) => Math.hypot(a, b) < EPS)) throw new RangeError('residuez: polo em z = 0 não é suportado (use zpk)');
  const sections = [];
  pr.forEach((pole_, i) => sections.push({ den: [1, -pole_], num: disc ? [rr[i], 0] : [0, rr[i]] }));
  pp.forEach(([a, b], i) => {
    const [c, e] = rcm[i], n1 = 2 * c, n0 = -2 * c * a - 2 * e * b;
    sections.push({ den: quad(a, b), num: disc ? [n1, n0, 0] : [0, n1, n0] });
  });
  return { sections, d: Number(d) };
}

/** Realização controlável de uma seção: {A, B, C, D} (matrizes de arrays); vale em s (x' = Ax + Bu) e em z (x⁺ = Ax + Bu). */
export function sectionSS({ num, den }) {
  const n = den.length - 1;
  if (n === 1) return { A: [[-den[1]]], B: [[1]], C: [[num[1] - num[0] * den[1]]], D: [[num[0]]] };
  const [b2, b1, b0] = num, [, a1, a0] = den;
  return { A: [[0, 1], [-a0, -a1]], B: [[0], [1]], C: [[b0 - b2 * a0, b1 - b2 * a1]], D: [[b2]] };
}
const zeros = (r, c) => Array.from({ length: r }, () => new Array(c).fill(0));
const mul = (X, Y) => X.map((row) => Y[0].map((_, j) => row.reduce((s, v, k) => s + v * Y[k][j], 0)));
/** Cascata G2·G1 (G1 primeiro): A = [[A1, 0], [B2C1, A2]], B = [B1; B2D1], C = [D2C1, C2], D = D2D1. */
function cascade(G1, G2) {
  const n1 = G1.A.length, n2 = G2.A.length, n = n1 + n2, A = zeros(n, n), B2C1 = mul(G2.B, G1.C), B2D1 = mul(G2.B, G1.D), D2C1 = mul(G2.D, G1.C);
  for (let i = 0; i < n1; i++) for (let j = 0; j < n1; j++) A[i][j] = G1.A[i][j];
  for (let i = 0; i < n2; i++) { for (let j = 0; j < n1; j++) A[n1 + i][j] = B2C1[i][j]; for (let j = 0; j < n2; j++) A[n1 + i][n1 + j] = G2.A[i][j]; }
  return { A, B: [...G1.B.map((r) => [...r]), ...B2D1.map((r) => [...r])], C: [D2C1[0].concat(G2.C[0])], D: mul(G2.D, G1.D) };
}
/** Soma G1 + G2 (blocos diagonais). */
function parallel(G1, G2) {
  const n1 = G1.A.length, n2 = G2.A.length, A = zeros(n1 + n2, n1 + n2);
  for (let i = 0; i < n1; i++) for (let j = 0; j < n1; j++) A[i][j] = G1.A[i][j];
  for (let i = 0; i < n2; i++) for (let j = 0; j < n2; j++) A[n1 + i][n1 + j] = G2.A[i][j];
  return { A, B: [...G1.B, ...G2.B], C: [G1.C[0].concat(G2.C[0])], D: [[G1.D[0][0] + G2.D[0][0]]] };
}
/** Espaço de estados SISO da forma zpk (cascata de seções, ganho k na saída). Sem expandir polinômios. `z`, `p` podem ser complexos (pares conjugados). */
export function zpkToSS(spec, warn) {
  const { sections, k } = zpkSections(normalizeZpk(spec, warn));
  const G = sections.map(sectionSS).reduce(cascade);
  return { A: G.A, B: G.B, C: [G.C[0].map((v) => v * k)], D: [[G.D[0][0] * k]] };
}
/** Espaço de estados SISO da forma paralela (soma das seções + termo direto d). */
export function parallelToSS(spec, domain = 's', warn) {
  const { sections, d } = parallelSections(normalizeParallel(spec, warn), domain);
  const G = sections.map(sectionSS).reduce(parallel);
  return { A: G.A, B: G.B, C: G.C, D: [[G.D[0][0] + d]] };
}

/* ------------------------------ conversões entre layouts (só quando seguras) ------------------------------ */

const cadd = (a, b) => [a[0] + b[0], a[1] + b[1]];
const csub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a, b) => { const m = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / m, (a[1] * b[0] - a[0] * b[1]) / m]; };

/** Raízes complexas [re, im] (todas) -> {real: x[], pairs: [[re, im>0]]}; null se não vierem em pares conjugados. */
export function splitRoots(rs, tol = 1e-9) {
  const real = [], upper = [], lower = [];
  for (const [a, b] of rs) {
    const sc = 1 + Math.hypot(a, b);
    if (Math.abs(b) <= tol * sc) real.push(a); else if (b > 0) upper.push([a, b]); else lower.push([a, b]);
  }
  if (upper.length !== lower.length) return null;
  const used = new Array(lower.length).fill(false);
  for (const [a, b] of upper) {
    let j = -1, bd = Infinity;
    lower.forEach(([c, d], i) => { if (!used[i]) { const e = Math.hypot(a - c, b + d); if (e < bd) { bd = e; j = i; } } });
    if (j < 0 || bd > 1e-6 * (1 + Math.hypot(a, b))) return null;
    used[j] = true;
  }
  return { real, pairs: upper };
}

/**
 * Polinomial -> zpk com `roots`; só se for seguro: grau ≤ `maxDegree` e os coeficientes recompostos das raízes reproduzem os originais
 * (erro relativo ≤ `tol`). Devolve {ok:true, z, zc, p, pc, k} ou {ok:false, reason}.
 */
export function polyToZpk(num, den, { maxDegree = 10, tol = 1e-8 } = {}, tf2zpk, zpk2tf) {
  const n = arr(num), d = arr(den);
  if (d.length - 1 > maxDegree) return { ok: false, reason: `grau ${d.length - 1} > ${maxDegree}: as raízes de um polinômio de grau alto são mal condicionadas` };
  if (n.length > d.length) return { ok: false, reason: 'função imprópria' };
  let r;
  try { r = tf2zpk(n, d); } catch (e) { return { ok: false, reason: e.message }; }
  const sz = splitRoots(r.z), sp = splitRoots(r.p);
  if (!sz || !sp) return { ok: false, reason: 'raízes não vieram em pares conjugados' };
  try {
    const back = zpk2tf(r.z, r.p, r.k), lead = d[0];
    const ref = [n.map((v) => v / lead), d.map((v) => v / lead)], got = [back.num, back.den];
    for (let q = 0; q < 2; q++) {
      const a = ref[q], g = got[q].length < a.length ? [...Array(a.length - got[q].length).fill(0), ...got[q]] : got[q];
      const sc = Math.max(1, ...a.map(Math.abs));
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - (g[i] ?? 0)) > tol * sc) return { ok: false, reason: 'as raízes não reproduzem os coeficientes (mal condicionado)' };
    }
  } catch (e) { return { ok: false, reason: e.message }; }
  const list = (g) => [...g.real.map((x) => [x, 0]), ...g.pairs.flatMap(([a, b]) => [[a, b], [a, -b]])];
  return { ok: true, z: list(sz), p: list(sp), k: r.k };   // z, p: [re, im] (reais e pares conjugados, nesta ordem)
}

/**
 * zpk -> paralela (`domain` 's' ou 'z') só se segura: polos distintos e separados (distância ≥ `sep`·|polo| máx) e resíduos de módulo ≤ `maxRes`.
 * rᵢ = k ∏(pᵢ − zⱼ)/∏ₗ≠ᵢ(pᵢ − pₗ) (contínuo); no discreto, resíduo de r/(1 − p z⁻¹): dividido por pᵢ, e d = k[m = n] − Σ rᵢ.
 */
export function zpkToParallel({ z = [], zc = [], p = [], pc = [], k = 1 }, domain = 's', { sep = 1e-3, maxRes = 1e8 } = {}) {
  const Z = [...arr(z).map(asC), ...pairRows(zc, 'zc').flatMap(([a, b]) => [[a, b], [a, -b]])];
  const P = [...arr(p).map(asC), ...pairRows(pc, 'pc').flatMap(([a, b]) => [[a, b], [a, -b]])];
  if (Z.length > P.length) return { ok: false, reason: 'função imprópria' };
  if (!P.length) return { ok: false, reason: 'sem polos' };
  const scale = Math.max(...P.map((q) => Math.hypot(...q)), 1e-300);
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (Math.hypot(...csub(P[i], P[j])) < sep * scale) return { ok: false, reason: 'polos repetidos ou muito próximos: resíduos mal condicionados' };
  const disc = domain === 'z';
  const res = P.map((pi, i) => {
    let num = [k, 0], den = [1, 0];
    for (const zj of Z) num = cmul(num, csub(pi, zj));
    P.forEach((pl, l) => { if (l !== i) den = cmul(den, csub(pi, pl)); });
    if (disc) { if (Math.hypot(...pi) < EPS) return null; den = cmul(den, pi); }
    return cdiv(num, den);
  });
  if (res.some((q) => !q || !Number.isFinite(q[0]) || Math.hypot(...q) > maxRes)) return { ok: false, reason: 'resíduos fora da faixa (mal condicionado)' };
  const d = disc ? (Z.length === P.length ? k : 0) - res.reduce((s0, q) => s0 + q[0], 0) : (Z.length === P.length ? k : 0);
  return { ok: true, p: P, r: res, d };   // r alinhado a p (complexos [re, im]; os conjugados aparecem em polos conjugados)
}
