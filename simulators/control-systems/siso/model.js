// SISO Design App — modelo específico do aplicativo (sem DOM).
// Funções numéricas gerais vêm de assets/js/core/; aqui ficam o parser de campos,
// a montagem da malha do SISO, a simulação por passo fixo e a planta processada.
// Extraído do app.html original (Control Systems/SisoApp - projeto de controladores.html)
// sem alteração de equações; regressão em tests/siso-model.test.mjs.
import { ptrim as corePtrim, pmul, padd, pscale, pdeg, roots } from '../../../assets/js/core/polynomial.js';
import { zeros as zeros2, mmul, madd, charpoly } from '../../../assets/js/core/matrix.js';
import { tf2ss, c2d, pade } from '../../../assets/js/core/control.js';

// O SISO sempre aparou coeficientes líderes relativos a 1e-14 (o core usa 0 por padrão).
export const ptrim = (p, rel = 1e-14) => corePtrim(p, rel);

/* ------------------------- formatação ------------------------- */
export function fmt(x, d = 4) {
  if (x === Infinity) return '∞';
  if (x === -Infinity) return '−∞';
  if (!isFinite(x)) return '—';
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (a >= 1e5 || a < 1e-3) return x.toExponential(d - 1).replace('e+', 'e');
  return String(parseFloat(x.toPrecision(d)));
}
export const fmtN = (x) => String(parseFloat(x.toPrecision(8)));   // para código
export function fmtC(z) {
  if (Math.abs(z[1]) < 1e-12) return fmt(z[0]);
  return `${fmt(z[0])} ${z[1] < 0 ? '−' : '+'} j${fmt(Math.abs(z[1]))}`;
}

export function closedLoopSS(Gc, Gp, Gf) {
  const c = tf2ss(Gc.num, Gc.den), p = tf2ss(Gp.num, Gp.den), f = tf2ss(Gf.num, Gf.den);
  const N = c.n + p.n + f.n, oc = 0, op = c.n, of = c.n + p.n;
  const lc = () => ({ x: new Array(N).fill(0), w: [0, 0, 0, 0] });
  const comb = (terms) => { const r = lc(); for (const [k, s] of terms) { for (let i = 0; i < N; i++) r.x[i] += k * s.x[i]; for (let i = 0; i < 4; i++) r.w[i] += k * s.w[i]; } return r; };
  const stateOut = (blk, off) => { const r = lc(); for (let j = 0; j < blk.n; j++) r.x[off + j] = blk.C[0][j]; return r; };
  const inp = (k) => { const r = lc(); r.w[k] = 1; return r; };
  const Dc = c.D, Dp = p.D, Df = f.D, den = 1 + Df * Dp * Dc;
  if (Math.abs(den) < 1e-12) throw new Error('Laço algébrico mal-posto (1 + Dc·Dp·Df = 0).');
  const Cc = stateOut(c, oc), Cp = stateOut(p, op), Cf = stateOut(f, of);
  const yf = comb([[1 / den, Cf], [Df / den, Cp], [Df * Dp / den, Cc], [Df * Dp * Dc / den, inp(0)], [Df * Dp / den, inp(1)], [Df / den, inp(2)], [Df / den, inp(3)]]);
  const e = comb([[1, inp(0)], [-1, yf]]);
  const uc = comb([[1, Cc], [Dc, e]]);
  const u = comb([[1, uc], [1, inp(1)]]);
  const y = comb([[1, Cp], [Dp, u], [1, inp(2)]]);
  const ym = comb([[1, y], [1, inp(3)]]);
  const A = zeros2(N, N), B = zeros2(N, 4);
  const fill = (blk, off, sig) => {
    for (let i = 0; i < blk.n; i++) {
      for (let j = 0; j < blk.n; j++) A[off + i][off + j] += blk.A[i][j];
      const bi = blk.B[i][0];
      for (let j = 0; j < N; j++) A[off + i][j] += bi * sig.x[j];
      for (let j = 0; j < 4; j++) B[off + i][j] += bi * sig.w[j];
    }
  };
  fill(c, oc, e); fill(p, op, u); fill(f, of, ym);
  return { A, B, C: [y.x, uc.x], D: [y.w, uc.w], n: N };
}
// Simula x[k+1] = Ad x + Bd u ; saídas C x + D u.  U: array de colunas (cada uma Float64Array)
export function simulate(sys, U, dt, discrete) {
  const n = sys.n, K = U[0].length, m = U.length, p = sys.C.length;
  let Ad, Bd;
  if (discrete) { Ad = sys.A; Bd = sys.B; } else ({ Ad, Bd } = c2d(sys.A, sys.B, dt));
  const Y = Array.from({ length: p }, () => new Float64Array(K));
  let x = new Float64Array(n), xn = new Float64Array(n);
  const uk = new Float64Array(m);
  for (let k = 0; k < K; k++) {
    for (let j = 0; j < m; j++) uk[j] = U[j][k];
    for (let o = 0; o < p; o++) {
      let s = 0; const Co = sys.C[o], Do = sys.D[o];
      for (let i = 0; i < n; i++) s += Co[i] * x[i];
      for (let j = 0; j < m; j++) s += Do[j] * uk[j];
      Y[o][k] = s;
    }
    for (let i = 0; i < n; i++) {
      let s = 0; const Ai = Ad[i], Bi = Bd[i];
      for (let j = 0; j < n; j++) s += Ai[j] * x[j];
      for (let j = 0; j < m; j++) s += Bi[j] * uk[j];
      xn[i] = s;
    }
    [x, xn] = [xn, x];
    if (!isFinite(x[0]) && n > 0) { for (let o = 0; o < p; o++) Y[o].fill(NaN, k + 1); break; }
  }
  return Y;
}


/* ------------------------- parser de polinômios ------------------------- */
// Parâmetros (planta paramétrica): `params` é um mapa nome → valor numérico. Um identificador só vira
// parâmetro se estiver no mapa; os demais textos seguem as regras originais (s, z, pi, números), de modo que
// expressões sem parâmetros têm exatamente o resultado anterior.
export const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
export const RESERVED_NAMES = ['s', 'z', 'pi'];
export function parsePoly(text, params = null) {
  const t = String(text).trim();
  if (t === '') throw new Error('campo vazio');
  if (/^[\s\[\],;0-9eE.+\-]*$/.test(t)) {
    const parts = t.replace(/[\[\]]/g, ' ').split(/[\s,;]+/).filter(Boolean);
    const nums = parts.map(Number);
    if (nums.length && nums.every(v => isFinite(v))) return nums;
  }
  return parseExpr(t, params);
}
/** Valor de uma expressão constante (sem s ou z), por exemplo o atraso; aceita parâmetros. */
export function constValue(text, params = null) {
  if (typeof text === 'number') return text;
  const p = ptrim(parsePoly(text, params));
  if (p.length !== 1) throw new Error('a expressão não pode conter s ou z');
  return p[0];
}
export function parseExpr(src, params = null) {
  const toks = [];
  const re = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|(pi)|([sz])|(\*\*|[-+*/^()]))/y;
  const idRe = /\s*([A-Za-z_][A-Za-z0-9_]*)/y;
  let pos = 0;
  while (pos < src.length) {
    if (params) {
      idRe.lastIndex = pos;
      const id = idRe.exec(src);
      if (id && id.index === pos && Object.prototype.hasOwnProperty.call(params, id[1])) {
        toks.push({ t: 'n', v: params[id[1]] }); pos = idRe.lastIndex; continue;
      }
    }
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m || m.index !== pos) {
      if (/\s/.test(src.slice(pos))) { if (src.slice(pos).trim() === '') break; }
      idRe.lastIndex = pos;
      const id = idRe.exec(src);
      if (id && id.index === pos) throw new Error(`parâmetro "${id[1]}" não definido (separe parâmetros de s com * ou espaço, como L*s)`);
      throw new Error(`símbolo inválido perto de "${src.slice(pos, pos + 6)}"`);
    }
    if (m[1]) toks.push({ t: 'n', v: parseFloat(m[1]) });
    else if (m[2]) toks.push({ t: 'n', v: Math.PI });
    else if (m[3]) toks.push({ t: 'v' });
    else toks.push({ t: m[4] === '**' ? '^' : m[4] });
    pos = re.lastIndex;
  }
  let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  const isConst = (p) => ptrim(p).length === 1;
  function expr() {
    let v = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) { const op = next().t; const w = term(); v = padd(v, op === '+' ? w : pscale(w, -1)); }
    return v;
  }
  function term() {
    let v = unary();
    for (;;) {
      const p = peek();
      if (!p) break;
      if (p.t === '*') { next(); v = pmul(v, unary()); }
      else if (p.t === '/') { next(); const w = unary(); if (!isConst(w)) throw new Error('divisão só por constantes (use os campos Num/Den)'); v = pscale(v, 1 / ptrim(w)[0]); }
      else if (p.t === 'n' || p.t === 'v' || p.t === '(') v = pmul(v, unary());
      else break;
    }
    return v;
  }
  function unary() {
    const p = peek();
    if (p && p.t === '-') { next(); return pscale(unary(), -1); }
    if (p && p.t === '+') { next(); return unary(); }
    return power();
  }
  function power() {
    const b = atom();
    if (peek() && peek().t === '^') {
      next();
      const e = unary();
      if (!isConst(e)) throw new Error('expoente deve ser constante');
      const k = ptrim(e)[0];
      if (!(Number.isInteger(k) && k >= 0)) throw new Error('expoente deve ser inteiro ≥ 0');
      let r = [1]; for (let j = 0; j < k; j++) r = pmul(r, b);
      return r;
    }
    return b;
  }
  function atom() {
    const p = next();
    if (!p) throw new Error('expressão incompleta');
    if (p.t === 'n') return [p.v];
    if (p.t === 'v') return [1, 0];
    if (p.t === '(') { const v = expr(); if (!peek() || next().t !== ')') throw new Error('falta ")"'); return v; }
    throw new Error(`"${p.t}" inesperado`);
  }
  const v = expr();
  if (i < toks.length) throw new Error('sobrou texto no fim da expressão');
  return ptrim(v);
}
export function parseComplex(str) {
  const s = str.replace(/\s/g, '').replace(/i/g, 'j');
  if (s === '') return null;
  if (!s.endsWith('j')) { const v = Number(s); return isFinite(v) ? [v, 0] : null; }
  const body = s.slice(0, -1);
  let k = -1;
  for (let j = body.length - 1; j > 0; j--) if ((body[j] === '+' || body[j] === '-') && !/[eE]/.test(body[j - 1])) { k = j; break; }
  const reS = k > 0 ? body.slice(0, k) : '0';
  let imS = k > 0 ? body.slice(k) : body;
  if (imS === '' || imS === '+') imS = '1'; else if (imS === '-') imS = '-1';
  const re = Number(reS), im = Number(imS);
  return isFinite(re) && isFinite(im) ? [re, im] : null;
}
export function parseList(str, complex) {
  const s = String(str).trim();
  if (s === '') return [];
  const parts = /[,;]/.test(s) ? s.split(/[,;]/) : s.split(/\s+/);
  return parts.map(p => complex ? parseComplex(p) : (p.trim() === '' ? NaN : Number(p)));
}


/* ------------------------- planta ------------------------- */
export function computePlant(s, params = null) {
  const discrete = s.domain !== 'c';
  const Ts = discrete ? Number(s.Ts) : 0;
  if (discrete && !(Ts > 0)) throw new Error('Ts deve ser > 0.');
  let num = parsePoly(s.num, params), den = parsePoly(s.den, params);
  if (ptrim(den).length === 1 && ptrim(den)[0] === 0) throw new Error('Denominador da planta é zero.');
  if (ptrim(num).length === 1 && ptrim(num)[0] === 0) throw new Error('Numerador da planta é zero.');
  if (pdeg(num) > pdeg(den)) throw new Error('G_p deve ser própria (grau do numerador ≤ grau do denominador).');
  num = ptrim(num); den = ptrim(den);
  // Atraso: número ou expressão constante (com parâmetros); vazio ou não numérico vale 0, como antes.
  let delay = Number(s.delay);
  if (!Number.isFinite(delay) && typeof s.delay === 'string' && s.delay.trim() !== '' && params) delay = constValue(s.delay, params);
  delay = Math.max(0, delay || 0);
  let warn = '';
  const out = { discrete, Ts, delay: 0, padeOrder: 0 };
  if (s.domain === 'c') {
    out.num = num; out.den = den; out.delay = delay;
    if (delay > 0) {
      const N = Math.min(8, Math.max(1, Math.round(Number(s.pade) || 4)));
      const pd = pade(delay, N);
      out.padeOrder = N;
      out.numR = pmul(num, pd.num); out.denR = pmul(den, pd.den);
      out.padeZeros = roots(pd.num); out.padePoles = roots(pd.den);
    } else { out.numR = num; out.denR = den; out.padeZeros = []; out.padePoles = []; }
  } else {
    let nz = num, dz = den;
    if (s.domain === 'zoh') {
      const ss = tf2ss(num, den);
      if (ss.n === 0) { nz = [ss.D]; dz = [1]; }
      else {
        const { Ad, Bd } = c2d(ss.A, ss.B, Ts);
        const cpA = charpoly(Ad);
        const ABC = madd(Ad, mmul(Bd, ss.C), -1);
        const cpL = charpoly(ABC);
        nz = padd(padd(cpL, pscale(cpA, -1)), pscale(cpA, ss.D));
        const mx = Math.max(...nz.map(Math.abs));
        nz = nz.map(v => Math.abs(v) < 1e-10 * mx ? 0 : v);
        nz = ptrim(nz); dz = cpA;
      }
    }
    const d = Math.round(delay / Ts);
    if (delay > 0 && Math.abs(d * Ts - delay) > 1e-9 * Math.max(1, delay)) warn = `Atraso arredondado para ${d}·Ts = ${fmt(d * Ts)} s.`;
    if (d > 0) dz = pmul(dz, [1].concat(new Array(d).fill(0)));
    out.num = nz; out.den = dz; out.numR = nz; out.denR = dz; out.padeZeros = []; out.padePoles = [];
  }
  out.zeros = roots(out.num); out.poles = roots(out.den);
  // Gf
  let fn = parsePoly(s.fnum, params), fd = parsePoly(s.fden, params);
  if (ptrim(fd).length === 1 && ptrim(fd)[0] === 0) throw new Error('Denominador de G_f é zero.');
  if (pdeg(fn) > pdeg(fd)) throw new Error('G_f deve ser própria.');
  out.fnum = ptrim(fn); out.fden = ptrim(fd);
  out.fzeros = roots(out.fnum); out.fpoles = roots(out.fden);
  out.warn = warn;
  out.v = discrete ? 'z' : 's';
  return out;
}


/* ------------------------- controlador ------------------------- */
export function factorPoly(type, w, zeta, discrete, Ts) {
  if (!discrete) {
    if (type === 'integrator' || type === 'differentiator') return [1, 0];
    if (type === 'real pole' || type === 'real zero') return [1 / w, 1];
    if (type === 'complex pole' || type === 'complex zero') return [1 / (w * w), 2 * zeta / w, 1];
  } else {
    if (type === 'integrator' || type === 'differentiator') return [1 / Ts, -1 / Ts];
    if (type === 'unit delay') return [1, 0];
    if (type === 'real pole' || type === 'real zero') { const pz = Math.exp(-w * Ts); return [1 / (1 - pz), -pz / (1 - pz)]; }
    if (type === 'complex pole' || type === 'complex zero') {
      const a1 = -2 * Math.exp(-zeta * w * Ts) * Math.cos(w * Math.sqrt(1 - zeta * zeta) * Ts), a2 = Math.exp(-2 * zeta * w * Ts), c = 1 + a1 + a2;
      return [1 / c, a1 / c, a2 / c];
    }
  }
  return [1];
}

/* ------------------------- configuração (arquivo, link e API) ------------------------- */
// Formato da configuração: o mesmo objeto do link "#c=" (funit, plant, ctrl, req, dist).
// Frequências dos fatores do controlador (w) em rad/s; tempos em s; ganho em dB com sinal.
export const SISO_APPLICATION = 'siso-design';
export const FACTOR_TYPES = ['integrator', 'real pole', 'complex pole', 'differentiator', 'real zero', 'complex zero', 'unit delay'];
export const DIST_TYPE_KEYS = ['steps', 'sine', 'square', 'triangle', 'PWL', 'P-PWL', 'noise'];
export const DIST_INPUTS = ['r', 'du', 'dy', 'dm'];
const MAX_ROWS = 64;
export const FAMILY_MODES = ['none', 'vertices', 'grid', 'montecarlo'];
export const MAX_FAMILY = 200;     // plantas na família (custo das respostas no navegador)
export const MAX_PARAMS = 12;
export const DEFAULT_PARAMS = Object.freeze({ rows: [], family: { mode: 'vertices', n: 3, count: 50, seed: 1 } });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const numLike = (v) => fin(v) || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
const optNum = (v) => v === '' || v === null || v === undefined || numLike(v);
const field = (v) => (typeof v === 'string' || fin(v)) ? String(v) : null;

function fail(msg) { throw new TypeError(msg); }

/** Valida e devolve uma cópia limpa de uma configuração completa; lança TypeError com o motivo. */
export function normalizeConfig(d) {
  if (!isObj(d)) fail('configuração deve ser um objeto');
  for (const k of ['plant', 'ctrl', 'req', 'dist']) if (!isObj(d[k])) fail(`seção "${k}" ausente`);
  const funit = d.funit ?? 'Hz';
  if (funit !== 'Hz' && funit !== 'rad') fail('funit deve ser "Hz" ou "rad"');
  const p = d.plant;
  if (!['c', 'zoh', 'd'].includes(p.domain)) fail('plant.domain deve ser "c", "zoh" ou "d"');
  const plant = { domain: p.domain };
  for (const k of ['num', 'den', 'fnum', 'fden']) {
    const v = field(p[k] ?? ((k === 'fnum' || k === 'fden') ? '1' : undefined));
    if (v === null || v.length > 2000) fail(`plant.${k} deve ser texto ou número`);
    plant[k] = v;
  }
  for (const [k, def] of [['Ts', 0.1], ['pade', 4]]) {
    const v = p[k] ?? def;
    if (!numLike(v)) fail(`plant.${k} deve ser numérico`);
    plant[k] = v;
  }
  {   // atraso: número ou expressão constante com parâmetros
    const v = field(p.delay ?? 0);
    if (v === null || v.length > 2000) fail('plant.delay deve ser número ou expressão');
    plant.delay = typeof p.delay === 'number' ? p.delay : v;
  }
  const c = d.ctrl;
  for (const k of ['kdb', 'kmin', 'kmax']) if (!fin(c[k] ?? (k === 'kdb' ? 0 : k === 'kmin' ? -80 : 80))) fail(`ctrl.${k} deve ser número finito`);
  const sign = c.sign ?? 1;
  if (sign !== 1 && sign !== -1) fail('ctrl.sign deve ser 1 ou −1');
  if (!Array.isArray(c.rows ?? []) || (c.rows ?? []).length > MAX_ROWS) fail(`ctrl.rows deve ser uma lista com até ${MAX_ROWS} fatores`);
  const rows = (c.rows ?? []).map((r, i) => {
    if (!isObj(r) || !FACTOR_TYPES.includes(r.type)) fail(`ctrl.rows[${i}].type inválido (use ${FACTOR_TYPES.join(', ')})`);
    const w = r.w ?? 1, zeta = r.zeta ?? 0.707;
    if (!fin(w) || !(w > 0)) fail(`ctrl.rows[${i}].w deve ser > 0 (rad/s)`);
    if (!fin(zeta) || zeta < 0 || zeta >= 1) fail(`ctrl.rows[${i}].zeta deve estar em [0, 1)`);
    return { en: r.en !== false, type: r.type, w, zeta };
  });
  const ctrl = { kdb: c.kdb ?? 0, sign, kmin: c.kmin ?? -80, kmax: c.kmax ?? 80, rows };
  const q = d.req, req = {};
  for (const k of ['os', 'tr', 'ts', 'tstep']) { const v = q[k] ?? ''; if (!optNum(v)) fail(`req.${k} deve ser numérico ou vazio`); req[k] = v; }
  const s = d.dist;
  if (!numLike(s.T ?? 20) || !numLike(s.dt ?? 0.001)) fail('dist.T e dist.dt devem ser numéricos');
  if (!Array.isArray(s.rows ?? []) || (s.rows ?? []).length > MAX_ROWS) fail(`dist.rows deve ser uma lista com até ${MAX_ROWS} sinais`);
  const drows = (s.rows ?? []).map((r, i) => {
    if (!isObj(r) || !DIST_INPUTS.includes(r.input)) fail(`dist.rows[${i}].input deve ser ${DIST_INPUTS.join(', ')}`);
    if (!DIST_TYPE_KEYS.includes(r.type)) fail(`dist.rows[${i}].type inválido (use ${DIST_TYPE_KEYS.join(', ')})`);
    const f = r.f ?? 1;
    if (!fin(f)) fail(`dist.rows[${i}].f deve ser número`);
    const out = { en: r.en !== false, input: r.input, type: r.type, f };
    for (const k of ['t', 'a', 'rate']) { const v = field(r[k] ?? ''); if (v === null || v.length > 20000) fail(`dist.rows[${i}].${k} deve ser texto`); out[k] = v; }
    return out;
  });
  return { funit, plant, ctrl, req, dist: { T: Number(s.T ?? 20), dt: Number(s.dt ?? 0.001), rows: drows }, params: normalizeParams(d.params) };
}

/** Parâmetros variáveis e família de plantas; ausentes, os padrões (sem parâmetros). */
export function normalizeParams(pp) {
  if (pp === undefined) return structuredClone(DEFAULT_PARAMS);
  if (!isObj(pp)) fail('seção "params" deve ser um objeto');
  const rowsIn = pp.rows ?? [];
  if (!Array.isArray(rowsIn) || rowsIn.length > MAX_PARAMS) fail(`params.rows deve ser uma lista com até ${MAX_PARAMS} parâmetros`);
  const seen = new Set();
  const rows = rowsIn.map((r, i) => {
    if (!isObj(r) || typeof r.name !== 'string' || !PARAM_NAME.test(r.name) || RESERVED_NAMES.includes(r.name)) fail(`params.rows[${i}].name inválido (letras, números e _, começando por letra; não use s, z ou pi)`);
    if (seen.has(r.name)) fail(`params.rows[${i}].name repetido: ${r.name}`);
    seen.add(r.name);
    for (const k of ['nom', 'min', 'max']) if (!fin(r[k])) fail(`params.rows[${i}].${k} deve ser número finito`);
    if (!(r.min <= r.nom && r.nom <= r.max)) fail(`params.rows[${i}]: deve valer mínimo ≤ nominal ≤ máximo`);
    return { name: r.name, nom: r.nom, min: r.min, max: r.max };
  });
  const f = pp.family ?? {}, def = DEFAULT_PARAMS.family;
  if (!isObj(f)) fail('params.family deve ser um objeto');
  const family = { mode: f.mode ?? def.mode, n: f.n ?? def.n, count: f.count ?? def.count, seed: f.seed ?? def.seed };
  if (!FAMILY_MODES.includes(family.mode)) fail(`params.family.mode deve ser ${FAMILY_MODES.join(', ')}`);
  if (!Number.isInteger(family.n) || family.n < 2 || family.n > 10) fail('params.family.n deve ser inteiro de 2 a 10');
  if (!Number.isInteger(family.count) || family.count < 1 || family.count > MAX_FAMILY) fail(`params.family.count deve ser inteiro de 1 a ${MAX_FAMILY}`);
  if (!Number.isInteger(family.seed) || family.seed < 0 || family.seed > 2147483647) fail('params.family.seed deve ser inteiro ≥ 0');
  return { rows, family };
}

/** Valores nominais: nome → valor. */
export const nominalValues = (rows) => Object.fromEntries(rows.map((r) => [r.name, r.nom]));

// Gerador pseudoaleatório reprodutível (mulberry32) para o Monte Carlo.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Família de plantas: lista de mapas nome → valor. Só os parâmetros com máximo > mínimo variam; os demais
 * ficam no nominal. 'vertices': todas as 2^k combinações de mínimo e máximo; 'grid': n valores igualmente
 * espaçados por parâmetro (n^k plantas); 'montecarlo': count sorteios uniformes com a semente dada.
 * Sem parâmetros variando, ou com 'none', a família é vazia. Acima de MAX_FAMILY plantas: erro.
 */
export function familySamples(rows, family) {
  const vary = rows.filter((r) => r.max > r.min);
  if (family.mode === 'none' || !vary.length) return [];
  const base = nominalValues(rows);
  const make = (vals) => { const m = { ...base }; vary.forEach((r, i) => { m[r.name] = vals[i]; }); return m; };
  if (family.mode === 'montecarlo') {
    const rnd = mulberry32(family.seed);
    return Array.from({ length: family.count }, () => make(vary.map((r) => r.min + (r.max - r.min) * rnd())));
  }
  const levels = family.mode === 'vertices'
    ? vary.map((r) => [r.min, r.max])
    : vary.map((r) => Array.from({ length: family.n }, (_, i) => r.min + (r.max - r.min) * i / (family.n - 1)));
  const total = levels.reduce((n, l) => n * l.length, 1);
  if (total > MAX_FAMILY) throw new RangeError(`a família teria ${total} plantas (máximo ${MAX_FAMILY}); reduza parâmetros ou pontos, ou use Monte Carlo`);
  const out = [];
  const idx = new Array(levels.length).fill(0);
  for (let k = 0; k < total; k++) {
    out.push(make(levels.map((l, i) => l[idx[i]])));
    for (let i = levels.length - 1; i >= 0; i--) { if (++idx[i] < levels[i].length) break; idx[i] = 0; }
  }
  return out;
}
export function validateConfig(d) { try { normalizeConfig(d); return true; } catch { return false; } }

/** Mescla seções parciais (como o link sempre fez) sobre uma configuração completa e valida. */
export function mergeConfig(base, patch) {
  if (!isObj(patch)) fail('configuração deve ser um objeto');
  const out = structuredClone(base);
  if (patch.funit !== undefined) out.funit = patch.funit;
  for (const k of ['plant', 'ctrl', 'req', 'dist', 'params']) if (patch[k] !== undefined) {
    if (!isObj(patch[k])) fail(`seção "${k}" deve ser um objeto`);
    const pk = structuredClone(patch[k]);
    if (k === 'params' && isObj(pk.family)) pk.family = { ...out.params.family, ...pk.family };   // família parcial
    Object.assign(out[k], pk);
  }
  return normalizeConfig(out);
}

/** Configuração para salvar: cópia sem campos internos (por exemplo, _err das linhas). */
export function serializeConfig(state) {
  return normalizeConfig({ funit: state.funit, plant: state.plant, ctrl: state.ctrl, req: state.req, dist: state.dist, params: state.params });
}

const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function encodeConfigHash(cfg) { return 'c=' + b64url(JSON.stringify(cfg)); }
export function decodeConfigHash(hash) {
  const m = String(hash).match(/c=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  let s = m[1].replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  return JSON.parse(decodeURIComponent(escape(atob(s))));
}

/* ------------------------- erro em regime permanente ------------------------- */
// Tipo do sistema e constantes de erro estático de L = Gc·K·Gp·Gf (num/den em ordem decrescente).
// Contínuo: N = polos em s = 0 (coeficientes finais nulos, contagem exata); K_N = lim s^N·L(s).
// Discreto: N = polos em z = 1 (deflação por z − 1 enquanto |p(1)| ≤ 1e-9·Σ|p_i|);
// K_N = lim ((z − 1)/Ts)^N·L(z). O atraso contínuo vale 1 em s = 0 e não altera as constantes.
// Erro e = r − y_m: degrau 1/(1 + Kp), rampa 1/Kv, parábola 1/Ka; só têm sentido com malha fechada estável.
function originMultiplicity(p, discrete) {
  let q = ptrim(p), k = 0;
  if (!discrete) { while (q.length > 1 && q[q.length - 1] === 0) { q = q.slice(0, -1); k++; } return { k, q }; }
  for (;;) {
    if (q.length < 2) return { k, q };
    const scale = q.reduce((s, c) => s + Math.abs(c), 0), at1 = q.reduce((s, c) => s + c, 0);
    if (!(Math.abs(at1) <= 1e-9 * scale)) return { k, q };
    const out = [q[0]];   // divisão sintética por (z − 1)
    for (let i = 1; i < q.length - 1; i++) out.push(q[i] + out[i - 1]);
    q = out; k++;
  }
}
export function errorConstants(num, den, discrete, Ts) {
  const n = originMultiplicity(num, discrete), d = originMultiplicity(den, discrete);
  const at = (q) => discrete ? q.reduce((s, c) => s + c, 0) : q[q.length - 1];
  const type = Math.max(0, d.k - n.k);
  const KN = d.k < n.k ? 0 : at(n.q) / at(d.q) / (discrete ? Math.pow(Ts, type) : 1);
  const kp = type === 0 ? KN : Infinity, kv = type === 0 ? 0 : type === 1 ? KN : Infinity, ka = type < 2 ? 0 : type === 2 ? KN : Infinity;
  return { type, kp, kv, ka, step: 1 / (1 + kp), ramp: 1 / kv, parabola: 1 / ka };
}

/* ------------------------- forma paralela (PID) ------------------------- */
// Separa G_c (com o ganho K) em termos proporcional, integral e derivativo com filtro, quando a estrutura permite:
//   contínuo: G_c(s) = Kp + Ki/s + Kd·s/(Tf·s + 1);
//   discreto: G_c(z) = Kp + Ki·Ts/(z − 1) + Kd/(Tf + Ts/(z − 1))  (integral e derivada por Euler progressivo,
//             como pid(Kp, Ki, Kd, Tf, Ts) do MATLAB com os padrões ForwardEuler).
// Método: frações parciais exatas de G_c = N/D com D mônico de grau ≤ 2 e polos simples. Termo direto c0;
// resíduo r = N(p)/D'(p) em cada polo. Integrador (s = 0 ou z = 1): Ki = r (contínuo) ou r/Ts (discreto).
// Polo real de filtro p: contínuo Tf = −1/p (exige p < 0) e Kd = −r·Tf²; discreto Tf = Ts/(1 − p)
// (exige −1 < p < 1) e Kd = Tf·r/(p − 1). Kp = c0 − Kd/Tf (sem filtro: Kp = c0).
// Não é PID: imprópria, mais de dois polos, dois integradores, polo complexo ou polo de filtro instável.
const PID_TOL = 1e-9;
function pevalC(p, z) { let re = 0, im = 0; for (const c of p) { const r = re * z[0] - im * z[1] + c; im = re * z[1] + im * z[0]; re = r; } return [re, im]; }
export function pidParallel(numIn, denIn, discrete = false, Ts = 0) {
  const num = ptrim(numIn), den = ptrim(denIn);
  const dn = den.length - 1, nn = num.length - 1;
  if (num.length === 1 && num[0] === 0) return { ok: false, reason: 'zero' };
  if (nn > dn) return { ok: false, reason: 'improper' };
  if (dn > 2) return { ok: false, reason: 'order', order: dn };
  const D = den.map((v) => v / den[0]), N = num.map((v) => v / den[0]);
  const Np = new Array(dn + 1 - N.length).fill(0).concat(N);
  const c0 = Np[0];
  const poles = dn ? roots(D) : [];
  const atInt = (q) => (discrete ? Math.hypot(q[0] - 1, q[1]) : Math.hypot(q[0], q[1])) < PID_TOL;
  const ints = poles.filter(atInt), others = poles.filter((q) => !atInt(q));
  if (ints.length > 1) return { ok: false, reason: 'integrators' };
  if (others.some((q) => Math.abs(q[1]) > PID_TOL)) return { ok: false, reason: 'complex' };
  if (dn === 2 && others.length === 2) return { ok: false, reason: 'poles' };
  if (dn === 2 && Math.abs(others[0][0] - (discrete ? 1 : 0)) < 1e-6) return { ok: false, reason: 'integrators' };
  const dD = D.slice(0, -1).map((v, i) => v * (dn - i));
  const residue = (q) => { const n = pevalC(Np, q), d = pevalC(dD, q); return n[0] / d[0]; };
  const out = { ok: true, discrete, Ts: discrete ? Ts : 0, Kp: c0, Ki: 0, Kd: 0, Tf: 0, hasI: ints.length === 1, hasD: others.length === 1 };
  if (out.hasI) out.Ki = discrete ? residue(ints[0]) / Ts : residue(ints[0]);
  if (out.hasD) {
    const q = [others[0][0], 0], r = residue(q), p0 = q[0];
    if (discrete ? !(p0 > -1 && p0 < 1) : !(p0 < 0)) return { ok: false, reason: 'filterPole', pole: p0 };
    out.Tf = discrete ? Ts / (1 - p0) : -1 / p0;
    out.Kd = discrete ? out.Tf * r / (p0 - 1) : -r * out.Tf * out.Tf;
    out.Kp = c0 - out.Kd / out.Tf;
  }
  out.kind = 'P' + (out.hasI ? 'I' : '') + (out.hasD ? 'D' : '');
  return out;
}
/** Reconstrói {num, den} da forma paralela (para conferência). */
export function pidToTf(g) {
  const terms = [{ num: [g.Kp], den: [1] }];
  if (g.hasI) terms.push(g.discrete ? { num: [g.Ki * g.Ts], den: [1, -1] } : { num: [g.Ki], den: [1, 0] });
  if (g.hasD) terms.push(g.discrete ? { num: [g.Kd, -g.Kd], den: [g.Tf, g.Ts - g.Tf] } : { num: [g.Kd, 0], den: [g.Tf, 1] });
  return terms.reduce((a, t) => ({ num: padd(pmul(a.num, t.den), pmul(t.num, a.den)), den: pmul(a.den, t.den) }));
}

/* ------------------------- código para o EEVL Scripts ------------------------- */
// Reproduz no EEVL Scripts a planta, o sensor e o controlador projetado (com K), a malha aberta
// T = Gc·Gp·Gf e a malha fechada r → y. Coeficientes em ordem decrescente, com 8 algarismos.
// Controlador: pela forma paralela PID (o.pid, de pidParallel) quando existe; senão, tf com os coeficientes.
// Atraso: a planta recebe 'InputDelay' (exato no EEVL Scripts em margin, bode, step da malha aberta e c2d).
// Contínuo: MF usa a mesma aproximação de Padé do lugar das raízes e das simulações do app, para os números
// conferirem com o app (o EEVL Scripts também aceita feedback com o atraso exato). Discreto: o atraso é um número
// inteiro de amostras (o app arredonda delay/Ts) e entra exatamente também na malha fechada. Com 'zoh', a
// planta contínua com o atraso arredondado é discretizada por c2d no próprio EEVL Scripts.
// Família (o.family): {names, values[k][j], plants[k] = {num, den, fnum, fden, delay, delaySamples}} com a planta
// de cada amostra (contínua em 'zoh'); gera um laço com margens, degrau e Bode de todas no mesmo gráfico e o pior caso.
export function eevlScriptsCode(o) {
  const arr = (p) => '[' + ptrim(p).map(fmtN).join(' ') + ']';
  const disc = o.domain !== 'c', tsA = disc ? ', Ts' : '';
  const contDelay = !disc && o.delay > 0, dS = disc ? o.delaySamples || 0 : 0;
  let c = '% Gerado pelo SISO Design App (EEVL) para o EEVL Scripts\n';
  if (disc) c += `Ts = ${fmtN(o.Ts)};   % período de amostragem (s)\n`;
  const g = o.pid && o.pid.ok ? o.pid : null;
  if (g) {
    c += `% Controlador na forma paralela (${g.kind}), com o ganho K = ${fmtN(o.K)} incluído\n`;
    c += `Kp = ${fmtN(g.Kp)};` + (g.hasI ? ` Ki = ${fmtN(g.Ki)};` : '') + (g.hasD ? ` Kd = ${fmtN(g.Kd)}; Tf = ${fmtN(g.Tf)};` : '') + '\n';
    if (!g.hasI && !g.hasD) c += `Gc = tf(Kp, 1${tsA});\n`;
    else if (disc) {
      c += "z = tf('z', Ts);\n";
      c += `Gc = Kp${g.hasI ? ' + Ki*Ts/(z - 1)' : ''}${g.hasD ? ' + Kd*(z - 1)/(Tf*(z - 1) + Ts)' : ''};   % Euler progressivo, como pid(Kp, Ki, Kd, Tf, Ts)\n`;
    } else {
      c += "s = tf('s');\n";
      c += `Gc = Kp${g.hasI ? ' + Ki/s' : ''}${g.hasD ? ' + Kd*s/(Tf*s + 1)' : ''};\n`;
    }
    c += `% o mesmo que Gc = tf(${arr(o.gc.num)}, ${arr(o.gc.den)}${tsA})\n`;
  } else {
    c += `Gc = tf(${arr(o.gc.num)}, ${arr(o.gc.den)}${tsA});   % controlador, com o ganho K = ${fmtN(o.K)}\n`;
  }
  const plantLine = (num, den, delay, dSamp) => {   // delay e dSamp em texto ('0' = sem atraso)
    if (o.domain === 'c') return delay !== '0' ? `tf(${num}, ${den}, 'InputDelay', ${delay})` : `tf(${num}, ${den})`;
    if (o.domain === 'zoh') return dSamp !== '0' ? `c2d(tf(${num}, ${den}, 'InputDelay', ${dSamp}*Ts), Ts)` : `c2d(tf(${num}, ${den}), Ts)`;
    return dSamp !== '0' ? `tf(${num}, ${den}, Ts, 'InputDelay', ${dSamp})` : `tf(${num}, ${den}, Ts)`;
  };
  const note = o.domain === 'c' ? (contDelay ? `planta com atraso exato de ${fmtN(o.delay)} s` : 'planta')
    : o.domain === 'zoh' ? (dS > 0 ? `planta contínua com atraso de ${dS} amostra(s), discretizada com ZOH` : 'planta contínua discretizada com ZOH')
      : (dS > 0 ? `planta com atraso de ${dS} amostra(s)` : 'planta');
  c += `Gp = ${plantLine(arr(o.plant.num), arr(o.plant.den), fmtN(o.delay), String(dS))};   % ${note}${o.family ? ' (valores nominais)' : ''}\n`;
  c += `Gf = tf(${arr(o.sensor.num)}, ${arr(o.sensor.den)}${tsA});   % sensor / filtro de medição\n`;
  c += 'T = Gc*Gp*Gf;              % malha aberta (com o atraso exato)\n';
  if (contDelay) {
    c += `% Malha fechada com a aproximação de Padé de ordem ${o.padeOrder}, como nas simulações do app\n`;
    c += `% (o EEVL Scripts também aceita o atraso exato: feedback(Gc*Gp, Gf))\n`;
    c += `MF = feedback(Gc*pade(Gp, ${o.padeOrder}), Gf);  % malha fechada, r -> y\n`;
  } else c += 'MF = feedback(Gc*Gp, Gf);  % malha fechada, r -> y\n';
  c += '[Gm, Pm, Wcg, Wcp] = margin(T)   % Gm absoluta (em dB: 20*log10(Gm)); frequências em rad/s\n';
  c += 'p = pole(MF)\n';
  c += 'S = stepinfo(MF)   % definições do stepinfo (subida 10–90%), diferentes das métricas do app\n';
  if (!o.family) { c += 'step(MF)\n'; return c; }
  c += familyCode(o, arr, plantLine);
  return c;
}
function familyCode(o, arr, plantLine) {
  const F = o.family, n = F.plants.length, disc = o.domain !== 'c', tsA = disc ? ', Ts' : '';
  const pad = (rows) => { const L = Math.max(...rows.map((r) => ptrim(r).length)); return rows.map((r) => new Array(L - ptrim(r).length).fill(0).concat(ptrim(r))); };
  const mat = (rows) => '[' + rows.map((r) => r.map(fmtN).join(' ')).join('; ') + ']';
  const same = (key) => F.plants.every((p) => JSON.stringify(ptrim(p[key])) === JSON.stringify(ptrim(F.plants[0][key])));
  const sensorVaries = !(same('fnum') && same('fden'));
  const delays = F.plants.map((p) => (disc ? p.delaySamples || 0 : p.delay || 0));
  const anyDelay = delays.some((d) => d > 0);
  let c = `\n% ---- Família de plantas: ${n} planta(s) (${F.label}), uma por linha ----\n`;
  c += `% Colunas de PAR: ${F.names.join(', ')}\n`;
  c += `PAR = ${mat(F.values)};\n`;
  c += `NUM = ${mat(pad(F.plants.map((p) => p.num)))};   % zeros à esquerda completam o grau\n`;
  c += `DEN = ${mat(pad(F.plants.map((p) => p.den)))};\n`;
  if (anyDelay) c += `ATRASO = [${delays.map(fmtN).join(' ')}];   % ${disc ? 'amostras' : 's'}\n`;
  if (sensorVaries) {
    c += `NUMF = ${mat(pad(F.plants.map((p) => p.fnum)))};\n`;
    c += `DENF = ${mat(pad(F.plants.map((p) => p.fden)))};\n`;
  }
  c += `Pmf = zeros(${n}, 1); Gmf = zeros(${n}, 1);\n`;
  c += 'figure(1); step(MF); hold on       % degrau: nominal e família\n';
  c += 'figure(2); bode(T); hold on        % Bode da malha aberta: nominal e família\n';
  c += `for k = 1:${n}\n`;
  const dk = anyDelay ? 'ATRASO(k)' : '0';
  c += `  Gk = ${plantLine('NUM(k,:)', 'DEN(k,:)', dk, dk)};\n`;
  c += sensorVaries ? `  Gfk = tf(NUMF(k,:), DENF(k,:)${tsA});\n` : '  Gfk = Gf;\n';
  c += '  Tk = Gc*Gk*Gfk;\n';
  c += '  [a, b] = margin(Tk); Gmf(k) = a; Pmf(k) = b;\n';
  c += !disc && anyDelay ? `  MFk = feedback(Gc*pade(Gk, ${o.padeOrder}), Gfk);\n` : '  MFk = feedback(Gc*Gk, Gfk);\n';
  c += '  figure(1); step(MFk);\n';
  c += '  figure(2); bode(Tk);\n';
  c += 'end\n';
  c += '[PmMin, iPm] = min(Pmf)   % margem de fase mínima da família (graus) e a planta em que ocorre\n';
  c += 'PAR(iPm, :)\n';
  c += '[GmMin, iGm] = min(Gmf)   % margem de ganho mínima (absoluta; em dB: 20*log10(GmMin))\n';
  c += 'PAR(iGm, :)\n';
  return c;
}
