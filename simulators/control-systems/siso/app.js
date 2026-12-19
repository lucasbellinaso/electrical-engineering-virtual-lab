'use strict';
import { padd, pscale, plead, pprod, roots, matchRoots } from '../../../assets/js/core/polynomial.js';
import { tf2ss, makeFR, margins } from '../../../assets/js/core/control.js';
import { logspace } from '../../../assets/js/core/numeric.js';
import { ptrim, fmt, fmtN, fmtC, closedLoopSS, simulate, parseList, computePlant, factorPoly,
  SISO_APPLICATION, FACTOR_TYPES, DIST_TYPE_KEYS, DIST_INPUTS, normalizeConfig, validateConfig, mergeConfig,
  serializeConfig, encodeConfigHash, decodeConfigHash, errorConstants, eevlScriptsCode, parsePoly, pidParallel,
  DEFAULT_PARAMS, normalizeParams, nominalValues, constValue, familySamples, FAMILY_MODES, PARAM_NAME, RESERVED_NAMES } from './model.js?v=2.0.0';
import { createProjectControls } from '../../../assets/js/project-controls.js';
import { putScriptsHandoff } from '../../../assets/js/scripts-handoff.js';
import { messages as LEGACY_MESSAGES } from '../../../assets/js/legacy-locales/siso.js';
/* =====================================================================
   SISO Design App (JavaScript) — conversão do PythonSisoDesignApp
   Interface e fluxo do aplicativo. Funções numéricas gerais vêm de
   assets/js/core/ (polinômios, raízes, espaço de estados, resposta em
   frequência, margens); o modelo específico do SISO está em model.js.
   ===================================================================== */

// Cores dos gráficos por tema (claro/escuro do EEVL: data-theme no <html>). Os objetos são mutados no lugar por
// applyThemeColors(), para que todo o código de desenho continue lendo COLORS, AX, FAM_LINE e TH.
const PALETTES = {
  light: { T: '#257de0', Gp: '#f47230', Gc: '#00b894', cl: '#6a4ce2', ref: '#7a7a7a', dm: '#6a4ce2', dy: '#00b894', du: '#f47230',
    bg: '#ffffff', text: '#191919', axis: '#555555', grid: '#ececec', zero: '#cfcfcf', line: '#bdbdbd', guide: '#bbbbbb',
    guide2: '#999999', strong: '#191919', note: '#444444', annBg: 'rgba(255,255,255,0.85)', shade: 'rgba(0,0,0,0.06)',
    shade2: 'rgba(0,0,0,0.09)', unit: '#888888', ok: '#0a7d24', bad: '#c62828', markerEdge: '#ffffff',
    fam: 'rgba(37,125,224,0.28)', famPole: 'rgba(106,76,226,0.35)' },
  dark: { T: '#5aa7f0', Gp: '#ff8a4c', Gc: '#2fd3ad', cl: '#a08bff', ref: '#9aa7b0', dm: '#a08bff', dy: '#2fd3ad', du: '#ff8a4c',
    bg: '#15232d', text: '#e6eef3', axis: '#a9bac6', grid: '#243642', zero: '#3a5060', line: '#4a6070', guide: '#5b7181',
    guide2: '#7b909e', strong: '#e6eef3', note: '#c9d6df', annBg: 'rgba(21,35,45,0.88)', shade: 'rgba(255,255,255,0.07)',
    shade2: 'rgba(255,255,255,0.10)', unit: '#7b909e', ok: '#4cc777', bad: '#ff6b6b', markerEdge: '#15232d',
    fam: 'rgba(90,167,240,0.35)', famPole: 'rgba(160,139,255,0.45)' },
};
const isDark = () => document.documentElement.dataset.theme === 'dark';
const TH = {};
const COLORS = {};
const TWO_PI = 2 * Math.PI, R2D = 180 / Math.PI;

function sup(k) { return k > 1 ? `<sup>${k}</sup>` : ''; }

function polyStr(p, v, html = true) {
  p = ptrim(p);
  const n = p.length - 1;
  let s = '';
  p.forEach((c, i) => {
    const k = n - i;
    if (c === 0 && n > 0) return;
    const neg = c < 0, a = Math.abs(c);
    let coef = (a === 1 && k > 0) ? '' : fmt(a);
    let term = k === 0 ? fmt(a) : `${coef}${coef ? ' ' : ''}${v}${html ? sup(k) : (k > 1 ? '^' + k : '')}`;
    if (s === '') s = (neg ? '−' : '') + term;
    else s += (neg ? ' − ' : ' + ') + term;
  });
  return s || '0';
}

/* ------------------------- LaTeX (KaTeX local) ------------------------- */
// As fórmulas são escritas primeiro em HTML simples (funciona sem KaTeX) e trocadas pela versão KaTeX
// quando o módulo local carrega. A matemática é a mesma; só muda a apresentação.
function texNum(x) {
  const t = fmt(x);
  if (t === '∞') return '\\infty';
  const m = /^(-?[\d.]+)e(-?\d+)$/.exec(t);
  return m ? `${m[1]}\\cdot 10^{${m[2]}}` : t;
}
function polyTex(p, v) {
  p = ptrim(p);
  const n = p.length - 1;
  let s = '';
  p.forEach((c, i) => {
    const k = n - i;
    if (c === 0 && n > 0) return;
    const neg = c < 0, a = Math.abs(c);
    const coef = (a === 1 && k > 0) ? '' : texNum(a);
    const term = k === 0 ? texNum(a) : `${coef}${coef ? '\\,' : ''}${v}${k > 1 ? `^{${k}}` : ''}`;
    if (s === '') s = (neg ? '-' : '') + term;
    else s += (neg ? ' - ' : ' + ') + term;
  });
  return s || '0';
}
const fracTex = (n, d) => `\\dfrac{${n}}{${d}}`;
const delayTex = (tau) => (tau > 0 ? `\\,e^{-${texNum(tau)}\\,s}` : '');

let katexLib = null;
const texTargets = new Map();   // id → LaTeX pendente (renderizado quando o KaTeX carregar)
function setTex(id, latex, html) {
  const el = document.getElementById(id);
  if (!el) return;
  texTargets.set(id, latex);
  if (katexLib) {
    try { katexLib.render(latex, el, { throwOnError: false, displayMode: false, output: 'htmlAndMathml' }); return; } catch { /* volta ao HTML */ }
  }
  el.innerHTML = html;
}
import('../../../assets/vendor/katex/katex.mjs').then((m) => {
  katexLib = m.default;
  for (const [id, latex] of texTargets) {
    const el = document.getElementById(id);
    if (el) try { katexLib.render(latex, el, { throwOnError: false, displayMode: false, output: 'htmlAndMathml' }); } catch { /* mantém o HTML */ }
  }
}).catch(() => { /* sem KaTeX: fica o HTML simples */ });

/* ------------------------- estado da aplicação ------------------------- */
const PZ_TYPES = {
  'integrator':     { label: 'Integrador',       pole: true,  ord: 1, f: false, z: false },
  'real pole':      { label: 'Polo real',        pole: true,  ord: 1, f: true,  z: false },
  'complex pole':   { label: 'Polos complexos',  pole: true,  ord: 2, f: true,  z: true },
  'differentiator': { label: 'Derivador',        pole: false, ord: 1, f: false, z: false },
  'real zero':      { label: 'Zero real',        pole: false, ord: 1, f: true,  z: false },
  'complex zero':   { label: 'Zeros complexos',  pole: false, ord: 2, f: true,  z: true },
  'unit delay':     { label: 'Atraso z⁻¹',       pole: true,  ord: 1, f: false, z: false, discreteOnly: true },
};
const DIST_TYPES = {
  'steps':    { label: 'degraus',  f: false, rate: true,  t: '0, 1', a: '1, 0.9', desc: 'A amplitude muda nos instantes dados.' },
  'sine':     { label: 'senoide',  f: true,  rate: true,  t: '0',    a: '1',      desc: 'Envoltória definida nos instantes dados; amplitude pode ser complexa (a+bj).' },
  'square':   { label: 'quadrada', f: true,  rate: true,  t: '0',    a: '1',      desc: 'Onda quadrada; amplitude muda nos instantes dados.' },
  'triangle': { label: 'triangular', f: true, rate: true, t: '0',    a: '1',      desc: 'Onda triangular; amplitude muda nos instantes dados.' },
  'PWL':      { label: 'PWL',      f: false, rate: false, t: '0, 1, 2', a: '0, 1, 1', desc: 'Linear por partes entre os pontos (tempo, amplitude).' },
  'P-PWL':    { label: 'PWL periódica', f: false, rate: false, t: '0, 0.5, 1', a: '0, 1, 0', desc: 'PWL periódica; período = último tempo.' },
  'noise':    { label: 'ruído',    f: true,  rate: true,  t: '0',    a: '0.05',   desc: 'Ruído gaussiano: amplitude = desvio padrão; Freq = banda do filtro passa-baixas de 1ª ordem.' },
};
// Exemplos completos (menu "Exemplos" do topo): planta, controlador, requisitos e, quando houver, parâmetros.
// Os campos omitidos usam a configuração inicial. Abrir por link: app.html?example=<id>.
const EXAMPLES = [
  { id: 'second-order-pi', name: 'Segunda ordem com PI', desc: '1/(s² + s + 1), zero do PI no polo dominante',
    plant: { domain: 'c', num: '1', den: 's^2 + s + 1' }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 1 }], kdb: 0 } },
  { id: 'dc-motor-lead', name: 'Motor CC (posição) com avanço de fase', desc: '1/(s(0,5s + 1)), zero em 2 rad/s e polo em 20 rad/s',
    plant: { domain: 'c', num: '1', den: 's(0.5s + 1)' }, ctrl: { rows: [{ type: 'real zero', w: 2 }, { type: 'real pole', w: 20 }], kdb: 20 } },
  { id: 'three-poles-pi', name: 'Três polos com PI', desc: '1/(s + 1)³ com ganho reduzido',
    plant: { domain: 'c', num: '1', den: '(s + 1)^3' }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 0.5 }], kdb: -6 } },
  { id: 'nonminimum-phase', name: 'Fase não mínima com PI', desc: '(1 − s)/((s + 1)(s + 2)): limite de banda pelo zero no semiplano direito',
    plant: { domain: 'c', num: '1 - s', den: '(s + 1)(s + 2)' }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 1 }], kdb: -6 } },
  { id: 'unstable-pi', name: 'Planta instável estabilizada por PI', desc: '1/(s − 1): com ganho suficiente, o PI estabiliza a planta',
    plant: { domain: 'c', num: '1', den: 's - 1' }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 0.5 }], kdb: 12 } },
  { id: 'delay-pi', name: 'Planta com atraso e PI', desc: 'e^(−0,5s)/(s + 1): margem de fase limitada pelo atraso',
    plant: { domain: 'c', num: '1', den: 's + 1', delay: 0.5 }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 1 }], kdb: -3 } },
  { id: 'buck-pid', name: 'Conversor buck (LC) com PID', desc: '48/(LCs² + (L/R)s + 1): zeros complexos na ressonância',
    plant: { domain: 'c', num: '48', den: '1e-3*100e-6 s^2 + 1e-3/10 s + 1' },
    ctrl: { rows: [{ type: 'integrator' }, { type: 'complex zero', w: 3162, zeta: 0.5 }, { type: 'real pole', w: 30000 }], kdb: -6 } },
  { id: 'buck-parametric', name: 'Buck paramétrico com variações', desc: 'Vin/(L·C s² + (L/R) s + 1): família de 16 plantas (vértices)',
    plant: { domain: 'c', num: 'Vin', den: 'L*C s^2 + L/R s + 1' },
    params: [ { name: 'L', nom: 1e-3, min: 0.8e-3, max: 1.2e-3 }, { name: 'C', nom: 100e-6, min: 80e-6, max: 120e-6 },
              { name: 'R', nom: 10, min: 5, max: 20 }, { name: 'Vin', nom: 48, min: 40, max: 56 } ],
    ctrl: { rows: [{ type: 'integrator' }, { type: 'complex zero', w: 3162, zeta: 0.5 }, { type: 'real pole', w: 30000 }], kdb: -6 } },
  { id: 'zoh-pi', name: 'Planta amostrada (ZOH) com PI discreto', desc: '1/(s + 1) com Ts = 0,1 s',
    plant: { domain: 'zoh', num: '1', den: 's + 1', Ts: 0.1 }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 1 }], kdb: 0 } },
  { id: 'discrete-pi', name: 'Planta discreta com PI', desc: '0,1/(z − 0,9), Ts = 0,1 s, zero sobre o polo da planta',
    plant: { domain: 'd', num: '0.1', den: 'z - 0.9', Ts: 0.1 }, ctrl: { rows: [{ type: 'integrator' }, { type: 'real zero', w: 1.0536 }], kdb: 0 } },
];

const state = {
  funit: 'Hz',
  plant: { domain: 'c', Ts: 0.1, num: '1', den: 's^2 + s + 1', delay: 0, pade: 4, fnum: '1', fden: '1' },
  ctrl: { kdb: 0, sign: 1, kmin: -80, kmax: 80, rows: [ { en: true, type: 'integrator', w: 1, zeta: 0.707 }, { en: true, type: 'real zero', w: 1, zeta: 0.707 } ] },
  req: { os: 10, tr: '', ts: '', tstep: '' },
  dist: { T: 20, dt: 0.001, rows: [
    { en: true, input: 'r', type: 'steps', f: 1, t: '0', a: '1', rate: '' },
    { en: true, input: 'du', type: 'steps', f: 1, t: '0, 10', a: '0, 0.5', rate: '' },
  ] },
  params: structuredClone(DEFAULT_PARAMS),   // parâmetros variáveis e família de plantas (planta paramétrica)
};
let P = null;     // planta processada (valores nominais dos parâmetros)
let FAMP = null;  // família de plantas: { plants: [{v, P}], invalid, err }
let CS = null;    // forma do controlador (sem K)
let LOC = null;   // lugar das raízes em cache
let lastGood = { P: null, CS: null };

function factorTex(type, w, zeta, discrete, Ts) {
  if (!discrete) {
    if (type === 'integrator' || type === 'differentiator') return 's';
    if (type === 'real pole' || type === 'real zero') return `\\left(\\dfrac{s}{${texNum(w)}} + 1\\right)`;
    return `\\left(\\dfrac{s^{2}}{${texNum(w * w)}}${zeta > 0 ? ` + ${texNum(2 * zeta / w)}\\,s` : ''} + 1\\right)`;
  }
  return `\\left(${polyTex(factorPoly(type, w, zeta, true, Ts), 'z')}\\right)`;
}
function factorStr(type, w, zeta, discrete, Ts) {
  if (!discrete) {
    if (type === 'integrator' || type === 'differentiator') return 's';
    if (type === 'real pole' || type === 'real zero') return `(s/${fmt(w)} + 1)`;
    return `(s²/${fmt(w * w)}${zeta > 0 ? ` + ${fmt(2 * zeta / w)} s` : ''} + 1)`;
  }
  return `(${polyStr(factorPoly(type, w, zeta, true, Ts), 'z')})`;
}
function computeController() {
  const discrete = P.discrete, Ts = P.Ts;
  const nyq = discrete ? Math.PI / Ts : Infinity;
  let numF = [], denF = [], zeros = [], poles = [], numS = [], denS = [], numT = [], denT = [], order = 0;
  const poleRow = [], zeroRow = [];   // linha da tabela de cada raiz (arraste nos gráficos)
  const bad = new Set();
  let err = '';
  state.ctrl.rows.forEach((r, idx) => {
    if (!r.en) return;
    const T = PZ_TYPES[r.type];
    if (!T) return;
    if (T.discreteOnly && !discrete) { bad.add(idx); err = 'Atraso z⁻¹ só existe no domínio discreto.'; return; }
    if (T.f && !(r.w > 0)) { bad.add(idx); err = 'Frequência deve ser > 0.'; return; }
    if (T.f && discrete && r.w >= nyq) { bad.add(idx); err = `Frequência deve ser menor que a de Nyquist (${fmtFreq(nyq)}).`; return; }
    if (T.z && !(r.zeta >= 0 && r.zeta < 1)) { bad.add(idx); err = 'ζ deve estar entre 0 e 0,999.'; return; }
    const f = factorPoly(r.type, r.w, r.zeta, discrete, Ts);
    const rts = roots(f);
    const str = factorStr(r.type, r.w, r.zeta, discrete, Ts), tex = factorTex(r.type, r.w, r.zeta, discrete, Ts);
    if (T.pole) { denF.push(f); poles.push(...rts); rts.forEach(() => poleRow.push(idx)); denS.push(str); denT.push(tex); order += T.ord; }
    else { numF.push(f); zeros.push(...rts); rts.forEach(() => zeroRow.push(idx)); numS.push(str); numT.push(tex); order -= T.ord; }
  });
  if (order < 0) {
    err = 'G_c imprópria: há mais zeros que polos. Acrescente polos antes dos zeros.';
    state.ctrl.rows.forEach((r, i) => { if (r.en && !PZ_TYPES[r.type].pole) bad.add(i); });
  }
  return { num: pprod(numF), den: pprod(denF), zeros, poles, poleRow, zeroRow, numS, denS, numT, denT, err, bad };
}
function Kval() { return state.ctrl.sign * Math.pow(10, state.ctrl.kdb / 20); }

/* ------------------------- resposta em frequência ------------------------- */
// Fase calculada como soma de ângulos dos fatores → contínua, sem "unwrap".
function charFreq(r, discrete, Ts) {
  if (!discrete) return Math.hypot(r[0], r[1]);
  const m = Math.hypot(r[0], r[1]);
  if (m < 1e-12) return NaN;
  return Math.hypot(Math.log(m), Math.atan2(r[1], r[0])) / Ts;
}

/* ------------------------- lugar das raízes ------------------------- */
function computeLocus() {
  const N0 = pprod([CS.num, P.numR, P.fnum]).map(v => v * state.ctrl.sign);
  const D0 = pprod([CS.den, P.denR, P.fden]);
  const Kmin = Math.pow(10, Math.min(state.ctrl.kmin, state.ctrl.kmax) / 20), Kmax = Math.pow(10, Math.max(state.ctrl.kmin, state.ctrl.kmax) / 20);
  const ol = roots(D0).concat(roots(N0));
  let scale = 0; for (const r of ol) scale = Math.max(scale, Math.hypot(r[0], r[1]));
  if (P.discrete) scale = Math.max(scale, 1);
  if (!(scale > 0)) scale = 1;
  const delta = 0.01 * scale;
  const xs = [], ys = [], ks = [];
  let total = 0;
  const push = (K, R) => { for (const r of R) { xs.push(r[0]); ys.push(r[1]); ks.push(20 * Math.log10(K)); } total += R.length; };
  const solve = (K, init) => matchRoots(init, roots(padd(D0, pscale(N0, K)), init));
  const maxDisp = (A, B) => { let m = 0; for (let i = 0; i < A.length; i++) m = Math.max(m, Math.hypot(A[i][0] - B[i][0], A[i][1] - B[i][1])); return m; };
  function seg(K0, R0, K1, R1, depth) {
    if (depth < 6 && total < 60000 && R0.length === R1.length && maxDisp(R0, R1) > delta) {
      const Km = Math.sqrt(K0 * K1), Rm = solve(Km, R0);
      seg(K0, R0, Km, Rm, depth + 1); seg(Km, Rm, K1, R1, depth + 1);
    } else push(K1, R1);
  }
  const nK = 400;
  let Kp = Kmin, Rp = solve(Kmin, null);
  push(Kp, Rp);
  for (let i = 1; i <= nK; i++) {
    const K = Kmin * Math.pow(Kmax / Kmin, i / nK);
    const R = solve(K, Rp);
    seg(Kp, Rp, K, R, 0);
    Kp = K; Rp = R;
  }
  return { xs, ys, ks, N0, D0 };
}

/* ------------------------- sinais de distúrbio ------------------------- */
function randn() { let u = 0, v = 0; while (u === 0) u = Math.random(); while (v === 0) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TWO_PI * v); }
function genSignal(row, t, dt) {
  const cfg = DIST_TYPES[row.type];
  const T = parseList(row.t, false);
  const A = parseList(row.a, row.type === 'sine');
  if (!T.length) throw new Error('informe os tempos');
  if (T.length !== A.length) throw new Error('tempos e amplitudes com quantidades diferentes');
  if (T.some(v => !isFinite(v)) || A.some(v => v === null || (Array.isArray(v) ? false : !isFinite(v)))) throw new Error('valor inválido');
  for (let i = 1; i < T.length; i++) if (!(T[i] > T[i - 1])) throw new Error('tempos devem ser crescentes');
  if (T[0] < 0) throw new Error('tempos devem ser ≥ 0');
  const Ac = A.map(a => Array.isArray(a) ? a : [a, 0]);
  if (T[0] !== 0) { T.unshift(0); Ac.unshift([0, 0]); }
  const n = t.length, out = new Float64Array(n);
  const f = Number(row.f) || 0;
  if (row.type === 'PWL' || row.type === 'P-PWL') {
    const per = T[T.length - 1];
    if (row.type === 'P-PWL' && !(per > 0)) throw new Error('período (último tempo) deve ser > 0');
    let q = 0;
    for (let k = 0; k < n; k++) {
      let tk = t[k];
      if (row.type === 'P-PWL') { tk = tk % per; if (k === 0 || tk < (t[k - 1] % per)) q = 0; }
      while (q + 1 < T.length && tk >= T[q + 1]) q++;
      if (q + 1 < T.length) { const a = Ac[q][0], b = Ac[q + 1][0]; out[k] = a + (b - a) * (tk - T[q]) / (T[q + 1] - T[q]); }
      else out[k] = Ac[Ac.length - 1][0];
    }
    return out;
  }
  const rateV = Number(row.rate);
  const rate = (row.rate === '' || row.rate === undefined || !(rateV > 0) || rateV >= 1e9) ? Infinity : rateV;
  let q = 0, cr = Ac[0][0], ci = Ac[0][1];
  let noise = null;
  if (row.type === 'noise') {
    noise = new Float64Array(n);
    for (let k = 0; k < n; k++) noise[k] = randn();
    if (f > 0 && f < 0.5 / dt) {
      const wT = TWO_PI * f * dt, a0 = 1 + 2 / wT, a1 = 1 - 2 / wT;
      let yp = 0, xp = 0;
      for (let k = 0; k < n; k++) { const x = noise[k]; const y = (x + xp - a1 * yp) / a0; noise[k] = y; xp = x; yp = y; }
      let m = 0, s2 = 0; for (let k = 0; k < n; k++) m += noise[k]; m /= n;
      for (let k = 0; k < n; k++) s2 += (noise[k] - m) ** 2;
      const sd = Math.sqrt(s2 / n) || 1; for (let k = 0; k < n; k++) noise[k] /= sd;
    }
  }
  for (let k = 0; k < n; k++) {
    const tk = t[k];
    while (q + 1 < T.length && tk >= T[q + 1]) q++;
    const [tr, ti] = Ac[q];
    if (rate === Infinity) { cr = tr; ci = ti; }
    else { const dr = tr - cr, di = ti - ci, m = Math.hypot(dr, di), st = rate * dt; if (m <= st) { cr = tr; ci = ti; } else { cr += dr * st / m; ci += di * st / m; } }
    switch (row.type) {
      case 'steps': out[k] = cr; break;
      case 'sine': { const w = TWO_PI * f; out[k] = cr * Math.sin(w * tk) - ci * Math.cos(w * tk); break; }
      case 'square': { const ph = (f * tk) % 1; out[k] = cr * (ph < 0.5 ? 1 : -1); break; }
      case 'triangle': { const ph = (f * tk) % 1; out[k] = cr * (1 - 4 * Math.abs(ph - 0.5)); break; }
      case 'noise': out[k] = cr * noise[k]; break;
    }
  }
  return out;
}

/* ------------------------- unidades de frequência ------------------------- */
const fu = () => state.funit === 'Hz' ? 1 / TWO_PI : 1;           // rad/s → unidade exibida
const fuLabel = () => state.funit === 'Hz' ? 'Hz' : 'rad/s';
const fmtFreq = (w) => `${fmt(w * fu())} ${fuLabel()}`;

/* ------------------------- cálculo principal ------------------------- */
let R = {};   // últimos resultados
function analyze() {
  const K = Kval(), discrete = P.discrete, Ts = P.Ts;
  const Lzeros = CS.zeros.concat(P.zeros, P.fzeros);
  const Lpoles = CS.poles.concat(P.poles, P.fpoles);
  const kL = K * plead(CS.num) * plead(P.num) * plead(P.fnum) / (plead(CS.den) * plead(P.den) * plead(P.fden));
  const frT = makeFR(Lzeros, Lpoles, kL, discrete, Ts, P.delay);
  const frG = makeFR(P.zeros, P.poles, plead(P.num) / plead(P.den), discrete, Ts, P.delay);
  const frC = makeFR(CS.zeros, CS.poles, K * plead(CS.num) / plead(CS.den), discrete, Ts, 0);
  // faixa de frequências
  let cf = Lzeros.concat(Lpoles).map(r => charFreq(r, discrete, Ts)).filter(w => isFinite(w) && w > 1e-9);
  if (P.delay > 0) cf.push(1 / P.delay);
  if (!cf.length) cf = [1];
  const wNy = discrete ? Math.PI / Ts : Infinity;
  let wlo = 0.05 * Math.min(...cf), whi = discrete ? 0.9999 * wNy : 20 * Math.max(...cf);
  if (discrete) wlo = Math.min(wlo, whi / 1000);
  const mg = margins(frT, wlo / 1000, discrete ? whi : whi * 1000);
  for (const w of [mg.pm.w, mg.gm.w]) if (isFinite(w)) { wlo = Math.min(wlo, w / 10); if (!discrete) whi = Math.max(whi, w * 10); }
  const ws = logspace(Math.log10(wlo), Math.log10(whi), 1200);
  const bode = { w: ws, T: ws.map(frT), G: ws.map(frG), C: ws.map(frC) };
  // polos de malha fechada
  const Nc = pscale(CS.num, K);
  const cl = roots(padd(pprod([CS.den, P.denR, P.fden]), pprod([Nc, P.numR, P.fnum])));
  const unstable = cl.filter(p => discrete ? Math.hypot(p[0], p[1]) > 1 + 1e-9 : p[0] > 1e-9);
  const marginal = cl.filter(p => discrete ? Math.abs(Math.hypot(p[0], p[1]) - 1) <= 1e-9 : Math.abs(p[0]) <= 1e-9);
  // simulação
  const Gc = { num: Nc, den: CS.den }, Gp = { num: P.numR, den: P.denR }, Gf = { num: P.fnum, den: P.fden };
  const sys = closedLoopSS(Gc, Gp, Gf);
  // tempo final automático
  let tf = Number(state.req.tstep) > 0 ? Number(state.req.tstep) : autoTime(cl, discrete, Ts);
  let wfast = 0;
  if (!discrete) for (const p of cl) wfast = Math.max(wfast, Math.hypot(p[0], p[1]));
  const step = stepResponse(sys, Gp, tf, discrete, Ts, wfast);
  const dist = distResponse(sys, discrete, Ts);
  const ec = errorConstants(pprod([Nc, P.num, P.fnum]), pprod([CS.den, P.den, P.fden]), discrete, Ts);
  const mRange = [wlo / 1000, discrete ? whi : whi * 1000];
  R = { K, frT, bode, mg, cl, unstable, marginal, step, dist, Lzeros, Lpoles, wNy, ec, mRange };
  R.family = analyzeFamily();
}

/* ------------------------- família de plantas (planta paramétrica) ------------------------- */
// Cada planta da família usa o mesmo controlador (com K) e as mesmas grades do nominal: frequências do Bode,
// faixa das margens, tempo final do degrau e sinais da simulação com distúrbios. O degrau da família usa até
// 4001 pontos; a simulação com distúrbios da família só roda se (pontos × plantas) ≤ 4·10⁶.
function buildFamily(prm) {
  const out = { plants: [], invalid: 0, err: '' };
  let samples = [];
  try { samples = familySamples(prm.rows, prm.family); } catch (e) { out.err = e.message; return out; }
  for (const v of samples) {
    try { out.plants.push({ v, P: computePlant(state.plant, v) }); } catch { out.invalid++; }
  }
  return out;
}
const isUnstable = (p, d) => (d ? Math.hypot(p[0], p[1]) > 1 + 1e-9 : p[0] > 1e-9);
const isMarginal = (p, d) => (d ? Math.abs(Math.hypot(p[0], p[1]) - 1) <= 1e-9 : Math.abs(p[0]) <= 1e-9);
/** Índice do menor valor finito (−1 se nenhum). */
function argMin(a) { let k = -1; a.forEach((x, i) => { if (Number.isFinite(x) && (k < 0 || x < a[k])) k = i; }); return k; }
function analyzeFamily() {
  if (!FAMP || (!FAMP.plants.length && !FAMP.invalid)) return null;
  const K = R.K, Nc = pscale(CS.num, K), ws = R.bode.w, tf = R.step.tf;
  const dist = R.dist.ok && R.dist.t.length * FAMP.plants.length <= 4e6 ? R.dist : null;
  const trq = Number(state.req.tr);
  const members = FAMP.plants.map(({ v, P: Pm }) => {
    const d = Pm.discrete, Ts = Pm.Ts;
    const Lz = CS.zeros.concat(Pm.zeros, Pm.fzeros), Lp = CS.poles.concat(Pm.poles, Pm.fpoles);
    const kL = K * plead(CS.num) * plead(Pm.num) * plead(Pm.fnum) / (plead(CS.den) * plead(Pm.den) * plead(Pm.fden));
    const frT = makeFR(Lz, Lp, kL, d, Ts, Pm.delay);
    const mg = margins(frT, R.mRange[0], R.mRange[1]);
    const cl = roots(padd(pprod([CS.den, Pm.denR, Pm.fden]), pprod([Nc, Pm.numR, Pm.fnum])));
    const stable = !cl.some((p) => isUnstable(p, d) || isMarginal(p, d));
    const m = { v, mg, cl, stable, bode: ws.map(frT), step: null, dist: null, riseOk: undefined };
    if (stable) {
      const Gp = { num: Pm.numR, den: Pm.denR };
      const sys = closedLoopSS({ num: Nc, den: CS.den }, Gp, { num: Pm.fnum, den: Pm.fden });
      let wfast = 0;
      if (!d) for (const p of cl) wfast = Math.max(wfast, Math.hypot(p[0], p[1]));
      m.step = stepResponse(sys, Gp, tf, d, Ts, wfast, 4001);
      if (trq > 0) { m.riseOk = true; for (let k = 0; k < m.step.t.length; k++) if (m.step.t[k] >= trq && m.step.y[k] < 0.9) { m.riseOk = false; break; } }
      if (dist) { const [y, u] = simulate(sys, [dist.r, dist.du, dist.dy, dist.dm], dist.t[1] - dist.t[0], d); m.dist = { y, u }; }
    }
    return m;
  });
  const st = members.filter((m) => m.stable);
  const minOf = (arr) => (arr.length ? Math.min(...arr) : Infinity), maxOf = (arr) => (arr.length ? Math.max(...arr) : NaN);
  const worst = {
    pm: minOf(members.map((m) => m.mg.pm.pm).filter(Number.isFinite)),
    gm: minOf(members.map((m) => m.mg.gm.gm).filter(Number.isFinite)),
    pmAt: argMin(members.map((m) => m.mg.pm.pm)),
    gmAt: argMin(members.map((m) => m.mg.gm.gm)),
    os: maxOf(st.map((m) => m.step.os)),
    t90: st.some((m) => !Number.isFinite(m.step.t90)) ? Infinity : maxOf(st.map((m) => m.step.t90)),
    ts: st.some((m) => !(m.step.tsl < m.step.tf)) ? Infinity : maxOf(st.map((m) => m.step.tsl)),
    riseOk: trq > 0 ? st.every((m) => m.riseOk) : undefined,
  };
  return { members, count: members.length, invalid: FAMP.invalid, unstable: members.length - st.length, worst, distShown: !!dist };
}
function autoTime(cl, discrete, Ts) {
  let sig = [];
  for (const p of cl) {
    let s = p;
    if (discrete) { const m = Math.hypot(p[0], p[1]); if (m < 1e-12) continue; s = [Math.log(m) / Ts, Math.atan2(p[1], p[0]) / Ts]; }
    const a = Math.abs(s[0]);
    if (a > 1e-9) sig.push(a);
    else if (Math.abs(s[1]) > 1e-9) sig.push(TWO_PI / (10 * Math.abs(s[1])) * 5);
  }
  let tf = sig.length ? 6 / Math.min(...sig) : 10;
  const unst = cl.some(p => discrete ? Math.hypot(p[0], p[1]) > 1 : p[0] > 0);
  if (unst && sig.length) tf = Math.min(tf, 8 / Math.max(...sig.filter(x => x > 0)));
  const ts = Number(state.req.ts);
  if (ts > 0 && ts * 1.5 > tf && ts * 1.5 < 20 * tf) tf = ts * 1.5;
  if (discrete) tf = Math.max(tf, 20 * Ts);
  return Math.min(Math.max(tf, 1e-6), 1e5);
}
function stepResponse(sys, Gp, tf, discrete, Ts, wfast = 0, kMax = 40001) {
  let dt, K;
  if (discrete) { dt = Ts; K = Math.min(Math.ceil(tf / Ts) + 1, 20000); }
  else { K = Math.min(kMax, Math.max(Math.min(2001, kMax), Math.ceil(tf * wfast / 0.3) + 1)); dt = tf / (K - 1); }
  const t = new Float64Array(K); for (let k = 0; k < K; k++) t[k] = k * dt;
  const one = new Float64Array(K).fill(1), zero = new Float64Array(K);
  const [y, u] = simulate(sys, [one, zero, zero, zero], dt, discrete);
  const gp = tf2ss(Gp.num, Gp.den);
  const [yol] = simulate({ A: gp.A, B: gp.B, C: gp.C, D: [[gp.D]], n: gp.n }, [one], dt, discrete);
  // métricas (referência r = 1)
  let ymax = -Infinity, t90 = NaN, tsl = 0;
  for (let k = 0; k < K; k++) {
    if (y[k] > ymax) ymax = y[k];
    if (isNaN(t90) && y[k] >= 0.9) t90 = t[k];
    if (y[k] < 0.98 || y[k] > 1.02) tsl = k + 1 < K ? t[k + 1] : Infinity;
  }
  const os = Math.max(0, ymax - 1) * 100;
  const yfin = y[K - 1];
  return { t, y, u, yol, os, t90, tsl, yfin, tf, discrete };
}
function distResponse(sys, discrete, Ts) {
  const T = Number(state.dist.T), dt = discrete ? Ts : Number(state.dist.dt);
  const out = { ok: false, msg: '' };
  if (!(T > 0) || !(dt > 0)) { out.msg = 'Tempo total e passo devem ser > 0.'; return out; }
  const K = Math.floor(T / dt) + 1;
  if (K > 400000) { out.msg = `Pontos demais (${K}). Aumente o passo ou reduza o tempo total.`; return out; }
  const t = new Float64Array(K); for (let k = 0; k < K; k++) t[k] = k * dt;
  const sig = { r: new Float64Array(K), du: new Float64Array(K), dy: new Float64Array(K), dm: new Float64Array(K) };
  const errs = [];
  state.dist.rows.forEach((row, i) => {
    row._err = '';
    if (!row.en) return;
    try { const v = genSignal(row, t, dt); const s = sig[row.input]; for (let k = 0; k < K; k++) s[k] += v[k]; }
    catch (e) { row._err = e.message; errs.push(`linha ${i + 1}: ${e.message}`); }
  });
  const [y, u] = simulate(sys, [sig.r, sig.du, sig.dy, sig.dm], dt, discrete);
  return { ok: true, t, y, u, ...sig, msg: errs.join(' · '), discrete };
}

/* ------------------------- gráficos ------------------------- */
const PCFG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d'] };
const AX = { tickfont: { size: 11 }, title: { font: { size: 12 } } };
const baseLayout = (title) => ({
  title: { text: title, font: { size: 14 }, x: 0.01, xanchor: 'left' },
  margin: { l: 58, r: 14, t: 34, b: 95 }, paper_bgcolor: TH.bg, plot_bgcolor: TH.bg,
  font: { family: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: TH.text },
  legend: { orientation: 'h', y: -0.2, yanchor: 'top', x: 0, font: { size: 11 } }, hovermode: 'closest',
});
function decimate(arrs, maxPts = 5000) {
  const n = arrs[0].length; if (n <= maxPts) return arrs.map(a => Array.from(a));
  const st = Math.ceil(n / maxPts), idx = [];
  for (let i = 0; i < n; i += st) idx.push(i);
  if (idx[idx.length - 1] !== n - 1) idx.push(n - 1);
  return arrs.map(a => idx.map(i => a[i]));
}
function pzMarkers(list, fr, f) {
  const pts = list.map(r => charFreq(r, P.discrete, P.Ts)).filter(w => isFinite(w) && w > 1e-9).map(w => P.discrete ? Math.min(w, 0.9999 * Math.PI / P.Ts) : w);
  const ws = [...new Set(pts.map(w => w.toPrecision(10)))].map(Number);
  return { x: ws.map(w => w * f), mag: ws.map(w => fr(w).db), ph: ws.map(w => fr(w).ph) };
}
// Curvas da família num único traço por eixo, separadas por null (leve para o Plotly).
const FAM_LINE = { width: 1 };
function applyThemeColors() {
  const p = PALETTES[isDark() ? 'dark' : 'light'];
  Object.assign(TH, p);
  for (const k of ['T', 'Gp', 'Gc', 'cl', 'ref', 'dm', 'dy', 'du']) COLORS[k] = p[k];
  Object.assign(AX, { gridcolor: p.grid, zerolinecolor: p.zero, linecolor: p.line });
  AX.tickfont.color = p.axis; AX.title.font.color = p.axis;
  FAM_LINE.color = p.fam;
}
applyThemeColors();
// Troca de tema pela barra do EEVL (ou pelo sistema, no modo Auto): novas cores e gráficos redesenhados.
new MutationObserver(() => { applyThemeColors(); if (P && CS) run(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
function joinCurves(xs, ys) {
  const X = [], Y = [];
  xs.forEach((x, i) => { for (let k = 0; k < x.length; k++) { X.push(x[k]); Y.push(ys[i][k]); } X.push(null); Y.push(null); });
  return { x: X, y: Y };
}
function plotBode() {
  const f = fu(), b = R.bode, x = b.w.map(w => w * f);
  const tr = [];
  if (R.family && R.family.count) {
    const ms = R.family.members, mag = joinCurves(ms.map(() => x), ms.map((m) => m.bode.map((v) => v.db))), ph = joinCurves(ms.map(() => x), ms.map((m) => m.bode.map((v) => v.ph)));
    tr.push({ ...mag, name: 'T (família)', legendgroup: 'F', type: 'scatter', mode: 'lines', line: FAM_LINE, xaxis: 'x', yaxis: 'y', hoverinfo: 'skip' });
    tr.push({ ...ph, name: 'T (família)', legendgroup: 'F', showlegend: false, type: 'scatter', mode: 'lines', line: FAM_LINE, xaxis: 'x2', yaxis: 'y2', hoverinfo: 'skip' });
  }
  const curve = (data, key, name, color, dash, vis, group) => {
    tr.push({ x, y: data.map(v => v.db), name, legendgroup: group, type: 'scatter', mode: 'lines', line: { color, width: 2, dash }, visible: vis, xaxis: 'x', yaxis: 'y', hovertemplate: `${name}<br>f = %{x:.4g} ${fuLabel()}<br>|·| = %{y:.2f} dB<extra></extra>` });
    tr.push({ x, y: data.map(v => v.ph), name, legendgroup: group, showlegend: false, type: 'scatter', mode: 'lines', line: { color, width: 2, dash }, visible: vis, xaxis: 'x2', yaxis: 'y2', hovertemplate: `${name}<br>f = %{x:.4g} ${fuLabel()}<br>∠ = %{y:.1f}°<extra></extra>` });
  };
  curve(b.T, 'T', 'T (malha aberta)', COLORS.T, 'solid', true, 'T');
  curve(b.G, 'G', 'Gp (planta)', COLORS.Gp, 'dash', true, 'G');
  curve(b.C, 'C', 'Gc (controlador)', COLORS.Gc, 'dot', 'legendonly', 'C');
  const mk = (list, sym, color, name, group) => {
    const m = pzMarkers(list, R.frT, f);
    const common = { type: 'scatter', mode: 'markers', legendgroup: group, marker: { symbol: sym, size: 10, color, line: { color, width: 2 } } };
    tr.push({ ...common, x: m.x, y: m.mag, name, xaxis: 'x', yaxis: 'y', hovertemplate: `${name}<br>f = %{x:.4g} ${fuLabel()}<extra></extra>` });
    tr.push({ ...common, x: m.x, y: m.ph, name, showlegend: false, xaxis: 'x2', yaxis: 'y2', hovertemplate: `${name}<br>f = %{x:.4g} ${fuLabel()}<extra></extra>` });
  };
  mk(P.poles.concat(P.padePoles), 'x-thin-open', COLORS.Gp, 'polos Gp', 'pG');
  mk(P.zeros.concat(P.padeZeros), 'circle-open', COLORS.Gp, 'zeros Gp', 'zG');
  mk(CS.poles, 'x-thin-open', COLORS.Gc, 'polos Gc', 'pC');
  mk(CS.zeros, 'circle-open', COLORS.Gc, 'zeros Gc', 'zC');
  const shapes = [], ann = [];
  const vline = (w, color, dash) => { for (const [xr, yr] of [['x', 'y domain'], ['x2', 'y2 domain']]) shapes.push({ type: 'line', xref: xr, yref: yr, x0: w * f, x1: w * f, y0: 0, y1: 1, line: { color, width: 1, dash } }); };
  if (isFinite(R.mg.pm.w)) vline(R.mg.pm.w, TH.axis, 'dot');
  if (isFinite(R.mg.gm.w)) vline(R.mg.gm.w, TH.guide2, 'dot');
  if (P.discrete) vline(Math.PI / P.Ts, TH.strong, 'dash');
  shapes.push({ type: 'line', xref: 'x domain', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 0, line: { color: TH.guide, width: 1 } });
  const allPh = b.T.map(v => v.ph).concat(b.G.map(v => v.ph)).filter(isFinite);
  const phMin = Math.min(...allPh), phMax = Math.max(...allPh);
  for (let lv = -180 - 360 * 3; lv <= 540; lv += 360) if (lv >= phMin - 30 && lv <= phMax + 30) shapes.push({ type: 'line', xref: 'x2 domain', yref: 'y2', x0: 0, x1: 1, y0: lv, y1: lv, line: { color: TH.guide, width: 1 } });
  const pmTxt = isFinite(R.mg.pm.pm) ? `MF = ${R.mg.pm.pm.toFixed(1)}° em ${fmtFreq(R.mg.pm.w)}` : 'MF = ∞';
  const gmTxt = isFinite(R.mg.gm.gm) ? `MG = ${R.mg.gm.gm.toFixed(1)} dB em ${fmtFreq(R.mg.gm.w)}` : 'MG = ∞';
  ann.push({ xref: 'x2 domain', yref: 'y2 domain', x: 0.01, y: 0.02, xanchor: 'left', yanchor: 'bottom', text: `${pmTxt}<br>${gmTxt}`, showarrow: false, align: 'left', font: { size: 11 }, bgcolor: TH.annBg });
  if (P.discrete) ann.push({ xref: 'x', yref: 'y domain', x: Math.log10(Math.PI / P.Ts * f), y: 1, text: 'Nyquist', showarrow: false, xanchor: 'right', yanchor: 'top', font: { size: 10, color: TH.axis } });
  const allMag = b.T.map(v => v.db).concat(b.G.map(v => v.db)).filter(isFinite);
  let mlo = Math.min(...allMag), mhi = Math.max(...allMag);
  mlo = Math.max(mlo, mhi - 200);
  const pad = Math.max(5, 0.05 * (mhi - mlo));
  const span = phMax - phMin;
  const dtick = span > 720 ? 180 : span > 300 ? 90 : 45;
  const lay = {
    ...baseLayout('Diagrama de Bode'),
    xaxis: { ...AX, type: 'log', anchor: 'y', showticklabels: false, exponentformat: 'power' },
    xaxis2: { ...AX, type: 'log', anchor: 'y2', matches: 'x', title: { ...AX.title, text: `frequência (${fuLabel()})` }, exponentformat: 'power' },
    yaxis: { ...AX, domain: [0.54, 1], title: { ...AX.title, text: 'magnitude (dB)' }, range: FROZEN.bode ? FROZEN.bode.y : [mlo - pad, mhi + pad] },
    yaxis2: { ...AX, domain: [0, 0.46], title: { ...AX.title, text: 'fase (°)' }, tick0: 0, dtick },
    shapes, annotations: ann, legend: { orientation: 'h', y: -0.08, yanchor: 'top', x: 0, font: { size: 11 } }, margin: { l: 58, r: 14, t: 34, b: 95 },
  };
  if (FROZEN.bode) { lay.xaxis.range = FROZEN.bode.x; lay.xaxis.autorange = false; lay.yaxis2.range = FROZEN.bode.y2; }
  Plotly.react('plotBode', tr, lay, PCFG);
}
function plotRL() {
  const tr = [], shapes = [], ann = [];
  const d = P.discrete;
  // região de instabilidade
  if (!d) shapes.push({ type: 'rect', xref: 'x', yref: 'paper', x0: 0, x1: 1e9, y0: 0, y1: 1, fillcolor: TH.shade, line: { width: 0 }, layer: 'below' });
  else {
    // quadrado externo num sentido e círculo unitário no sentido oposto → "furo" no círculo
    let path = 'M -1e3,-1e3 L 1e3,-1e3 L 1e3,1e3 L -1e3,1e3 Z M 1,0';
    for (let i = 1; i <= 120; i++) { const th = -TWO_PI * i / 120; path += ` L ${Math.cos(th).toFixed(5)},${Math.sin(th).toFixed(5)}`; }
    path += ' Z';
    shapes.push({ type: 'path', path, xref: 'x', yref: 'y', fillcolor: TH.shade, line: { width: 0 }, layer: 'below' });
    shapes.push({ type: 'circle', xref: 'x', yref: 'y', x0: -1, x1: 1, y0: -1, y1: 1, line: { color: TH.unit, width: 1 }, layer: 'below' });
  }
  // região desejada a partir dos requisitos
  const os = Number(state.req.os), ts = Number(state.req.ts);
  if (os > 0 && os < 100) {
    const L = Math.log(os / 100), z = -L / Math.sqrt(Math.PI * Math.PI + L * L);
    if (!d) {
      const Rr = 1e4;
      for (const sg of [1, -1]) shapes.push({ type: 'line', xref: 'x', yref: 'y', x0: 0, y0: 0, x1: -Rr * z, y1: sg * Rr * Math.sqrt(1 - z * z), line: { color: COLORS.cl, width: 1, dash: 'dash' } });
    } else {
      const xs = [], ys = [];
      for (let i = 0; i <= 100; i++) { const b = Math.PI * i / 100; const sr = -z / Math.sqrt(1 - z * z) * b; const m = Math.exp(sr); xs.push(m * Math.cos(b)); ys.push(m * Math.sin(b)); }
      tr.push({ x: xs.concat(xs.slice().reverse()), y: ys.concat(ys.slice().reverse().map(v => -v)), type: 'scatter', mode: 'lines', line: { color: COLORS.cl, width: 1, dash: 'dash' }, name: `ζ = ${z.toFixed(3)}`, hoverinfo: 'skip', showlegend: false });
    }
    ann.push({ xref: 'paper', yref: 'paper', x: 0.01, y: 0.99, xanchor: 'left', yanchor: 'top', text: `ζ<sub>mín</sub> = ${z.toFixed(3)}${ts > 0 ? `, σ<sub>mín</sub> = ${fmt(4 / ts)}` : ''}`, showarrow: false, font: { size: 11, color: TH.note }, bgcolor: TH.annBg });
  }
  if (ts > 0) {
    if (!d) shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: -4 / ts, x1: -4 / ts, y0: 0, y1: 1, line: { color: COLORS.cl, width: 1, dash: 'dash' } });
    else { const r = Math.exp(-4 * P.Ts / ts); shapes.push({ type: 'circle', xref: 'x', yref: 'y', x0: -r, x1: r, y0: -r, y1: r, line: { color: COLORS.cl, width: 1, dash: 'dash' } }); }
  }
  if (R.family && R.family.count) {
    const pts = R.family.members.flatMap((m) => m.cl);
    tr.push({ x: pts.map((p) => p[0]), y: pts.map((p) => p[1]), type: 'scatter', mode: 'markers', name: 'polos MF (família)', marker: { size: 5, color: TH.famPole }, hovertemplate: 'σ = %{x:.4g}<br>ω = %{y:.4g}<extra>família</extra>' });
  }
  let lx = LOC.xs, ly = LOC.ys, lk = LOC.ks;
  if (!HAS_WEBGL && lx.length > 8000) { const st = Math.ceil(lx.length / 8000); const keep = (a) => a.filter((_, i) => i % st === 0); lx = keep(lx); ly = keep(ly); lk = keep(lk); }
  tr.push({ x: lx, y: ly, customdata: lk, type: HAS_WEBGL ? 'scattergl' : 'scatter', mode: 'markers', marker: { size: 3, color: COLORS.T }, name: 'lugar das raízes', hovertemplate: 'σ = %{x:.4g}<br>ω = %{y:.4g}<br>K = %{customdata:.1f} dB<extra></extra>' });
  const pz = (list, sym, color, name) => tr.push({ x: list.map(r => r[0]), y: list.map(r => r[1]), type: 'scatter', mode: 'markers', name, marker: { symbol: sym, size: 11, color, line: { color, width: 2 } }, hovertemplate: `${name}<br>%{x:.4g} + j%{y:.4g}<extra></extra>` });
  pz(P.poles.concat(P.padePoles, P.fpoles), 'x-thin-open', COLORS.Gp, 'polos Gp·Gf');
  pz(P.zeros.concat(P.padeZeros, P.fzeros), 'circle-open', COLORS.Gp, 'zeros Gp·Gf');
  pz(CS.poles, 'x-thin-open', COLORS.Gc, 'polos Gc');
  pz(CS.zeros, 'circle-open', COLORS.Gc, 'zeros Gc');
  const clInfo = R.cl.map(p => clDesc(p));
  tr.push({ x: R.cl.map(p => p[0]), y: R.cl.map(p => p[1]), text: clInfo, type: 'scatter', mode: 'markers', name: 'polos MF (K atual)', marker: { symbol: 'square', size: 9, color: COLORS.cl, line: { color: TH.markerEdge, width: 1.5 } }, hovertemplate: '%{text}<extra>polo MF</extra>' });
  // faixa dos eixos
  const ref = P.poles.concat(P.zeros, P.fpoles, P.fzeros, CS.poles, CS.zeros);
  let rmax = 0; for (const r of ref) rmax = Math.max(rmax, Math.hypot(r[0], r[1]));
  const lim = Math.max(rmax, d ? 1 : 1e-3) * 10;
  const pts = ref.concat(R.cl.filter(p => Math.hypot(p[0], p[1]) <= lim));
  let xr, yr;
  if (d) {
    let m = 1.25; for (const p of pts) m = Math.max(m, Math.abs(p[0]) * 1.1, Math.abs(p[1]) * 1.1);
    m = Math.min(m, 4); xr = [-m, m]; yr = [-m, m];
  } else {
    let x0 = Math.min(0, ...pts.map(p => p[0])), x1 = Math.max(0, ...pts.map(p => p[0])), y1 = Math.max(0, ...pts.map(p => Math.abs(p[1])));
    if (ts > 0) x0 = Math.min(x0, -4 / ts);
    const spn = Math.max(x1 - x0, 2 * y1, 1e-6);
    const padd_ = 0.25 * spn;
    xr = [x0 - padd_, x1 + padd_]; const yy = Math.max(y1 + padd_, (xr[1] - xr[0]) * 0.35); yr = [-yy, yy];
  }
  const stable = R.unstable.length === 0 && R.marginal.length === 0;
  const stTxt = R.unstable.length ? 'Malha fechada INSTÁVEL' : (R.marginal.length ? 'Malha fechada marginalmente estável' : 'Malha fechada estável');
  ann.push({ xref: 'paper', yref: 'paper', x: 0.99, y: 0.99, xanchor: 'right', yanchor: 'top', text: (stable ? '✓ ' : '✗ ') + stTxt + (P.padeOrder ? ' (Padé)' : ''), showarrow: false, font: { size: 11, color: stable ? TH.ok : TH.bad }, bgcolor: TH.annBg });
  const lay = {
    ...baseLayout('Lugar das raízes'),
    xaxis: { ...AX, range: xr, title: { ...AX.title, text: 'real' } },
    yaxis: { ...AX, range: yr, title: { ...AX.title, text: 'imaginário' }, scaleanchor: 'x', scaleratio: 1 },
    shapes, annotations: ann, legend: { orientation: 'h', y: -0.2, yanchor: 'top', x: 0, font: { size: 11 } }, margin: { l: 58, r: 14, t: 34, b: 95 },
  };
  if (FROZEN.rl) { lay.xaxis.range = FROZEN.rl.x; lay.yaxis.range = FROZEN.rl.y; }
  Plotly.react('plotRL', tr, lay, PCFG);
}
function clDesc(p) {
  let s = p;
  if (P.discrete) { const m = Math.hypot(p[0], p[1]); s = m > 0 ? [Math.log(m) / P.Ts, Math.atan2(p[1], p[0]) / P.Ts] : [-Infinity, 0]; }
  const wn = Math.hypot(s[0], s[1]), z = wn > 0 ? -s[0] / wn : NaN;
  return `${fmtC(p)}<br>ζ = ${isFinite(z) ? z.toFixed(3) : '—'}, ω<sub>n</sub> = ${fmt(wn)} rad/s`;
}
function respLayout(title, yTitle1, yTitle2, xmax, yr1) {
  return {
    ...baseLayout(title),
    xaxis: { ...AX, anchor: 'y', showticklabels: false, range: [0, xmax] },
    xaxis2: { ...AX, anchor: 'y2', matches: 'x', title: { ...AX.title, text: 'tempo (s)' } },
    yaxis: { ...AX, domain: [0.38, 1], title: { ...AX.title, text: yTitle1 }, range: yr1 },
    yaxis2: { ...AX, domain: [0, 0.3], title: { ...AX.title, text: yTitle2 } },
    hovermode: 'x unified',
  };
}
function yRange(arrs, lo0, hi0) {
  let lo = lo0, hi = hi0;
  for (const a of arrs) for (const v of a) { if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  const p = 0.05 * (hi - lo || 1);
  return [lo - p, hi + p];
}
function plotStep() {
  const s = R.step, shape = s.discrete ? 'hv' : 'linear';
  const [t, y, u, yol] = decimate([s.t, s.y, s.u, s.yol]);
  const ln = (yv, name, color, dash, ax, vis = true) => ({ x: t, y: yv, name, type: 'scatter', mode: 'lines', line: { color, width: 2, dash, shape }, xaxis: ax === 2 ? 'x2' : 'x', yaxis: ax === 2 ? 'y2' : 'y', visible: vis, hovertemplate: '%{y:.4g}' });
  const tr = [];
  if (R.family && R.family.count) {
    const ms = R.family.members.filter((m) => m.step);
    const parts = ms.map((m) => decimate([m.step.t, m.step.y], 600));
    tr.push({ ...joinCurves(parts.map((q) => q[0]), parts.map((q) => q[1])), name: 'y (família)', type: 'scatter', mode: 'lines', line: { ...FAM_LINE, shape }, xaxis: 'x', yaxis: 'y', hoverinfo: 'skip' });
  }
  tr.push(
    ln(y, 'y (malha fechada)', COLORS.T, 'solid', 1),
    ln(yol, 'y (malha aberta, Gp)', COLORS.Gp, 'dash', 1, 'legendonly'),
    ln(u, 'u (esforço de controle)', COLORS.T, 'solid', 2),
  );
  const os = Number(state.req.os), trq = Number(state.req.tr), tsq = Number(state.req.ts);
  const top = os > 0 ? 1 + os / 100 : 1e9;
  const shapes = [];
  const rect = (x0, x1, y0, y1) => shapes.push({ type: 'rect', xref: 'x', yref: 'y', x0, x1, y0, y1, fillcolor: TH.shade2, line: { width: 0 }, layer: 'below' });
  if (os > 0) rect(0, 1e9, top, 1e9);
  if (trq > 0) rect(trq, 1e9, -1e9, 0.9);
  if (tsq > 0) { rect(tsq, 1e9, 0.9, 0.98); rect(tsq, 1e9, 1.02, top); }
  shapes.push({ type: 'line', xref: 'x domain', yref: 'y', x0: 0, x1: 1, y0: 1, y1: 1, line: { color: TH.guide2, width: 1, dash: 'dot' } });
  const yr = yRange([s.y], -0.05, Math.max(1.15, os > 0 ? top + 0.05 : 1.15));
  const lay = respLayout('Resposta ao degrau (r = 1)', 'y', 'u', s.tf, yr);
  lay.shapes = shapes;
  Plotly.react('plotStep', tr, lay, PCFG);
}
function plotDist() {
  const d = R.dist;
  if (!d.ok) { Plotly.react('plotDist', [], { ...baseLayout('Simulação com distúrbios — ' + d.msg) }, PCFG); return; }
  const shape = d.discrete ? 'hv' : 'linear';
  const [t, y, u, r, du, dy, dm] = decimate([d.t, d.y, d.u, d.r, d.du, d.dy, d.dm]);
  const used = (k) => state.dist.rows.some(row => row.en && row.input === k);
  const ln = (yv, name, color, dash, ax, vis = true) => ({ x: t, y: yv, name, type: 'scatter', mode: 'lines', line: { color, width: dash === 'solid' ? 2 : 1.5, dash, shape }, xaxis: ax === 2 ? 'x2' : 'x', yaxis: ax === 2 ? 'y2' : 'y', visible: vis, hovertemplate: '%{y:.4g}' });
  const tr = [];
  if (R.family && R.family.distShown) {
    const ms = R.family.members.filter((m) => m.dist);
    const parts = ms.map((m) => decimate([d.t, m.dist.y], 1500));
    tr.push({ ...joinCurves(parts.map((q) => q[0]), parts.map((q) => q[1])), name: 'y (família)', type: 'scatter', mode: 'lines', line: { ...FAM_LINE, shape }, xaxis: 'x', yaxis: 'y', hoverinfo: 'skip' });
  }
  tr.push(
    ln(y, 'y', COLORS.T, 'solid', 1),
    ln(r, 'r', COLORS.ref, 'dash', 1, used('r') ? true : 'legendonly'),
    ln(dy, 'd_y', COLORS.dy, 'dash', 1, used('dy') ? true : 'legendonly'),
    ln(dm, 'd_m', COLORS.dm, 'dash', 1, used('dm') ? true : 'legendonly'),
    ln(u, 'u_c (controlador)', COLORS.T, 'solid', 2),
    ln(du, 'd_u', COLORS.du, 'dash', 2, used('du') ? true : 'legendonly'),
  );
  const lay = respLayout('Simulação com referência e distúrbios', 'y, r, d_y, d_m', 'u_c, d_u', d.t[d.t.length - 1], yRange([d.y, d.r], 0, 0));
  Plotly.react('plotDist', tr, lay, PCFG);
}

/* ------------------------- métricas e textos ------------------------- */
function metric(lbl, val, okState) {
  const cls = okState === undefined ? '' : okState === 'warn' ? 'warn' : (okState ? 'ok' : 'bad');
  const st = okState === undefined || okState === 'warn' ? '' : `<span class="st">${okState ? '✓' : '✗'}</span>`;
  // title: texto completo, já que rótulos e linhas extras podem ser cortados com reticências.
  const tip = `${lbl}: ${String(val).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}`.replace(/"/g, '&quot;');
  return `<div class="metric ${cls}" title="${tip}"><span class="lbl">${lbl}</span><b>${val}</b>${st}</div>`;
}
function renderMetrics() {
  const s = R.step, os = Number(state.req.os), trq = Number(state.req.tr), tsq = Number(state.req.ts);
  const stable = R.unstable.length === 0 && R.marginal.length === 0;
  const F = R.family, W = F && F.worst;
  // Com família: o valor nominal e, abaixo, o pior caso; o ✓ exige que todas as plantas atendam.
  const worstTxt = (txt) => (F ? ` <small class="worst">pior: ${txt}</small>` : '');
  const allStable = stable && (!F || F.unstable === 0);
  let h = '';
  h += metric('Malha fechada', (stable ? 'estável' : (R.unstable.length ? 'instável' : 'marginal')) +
    (F ? ` <small class="worst">família: ${F.unstable} de ${F.count} instáve${F.unstable === 1 ? 'l' : 'is'}</small>` : ''), allStable);
  // Com família, a margem mínima vai na segunda linha do cartão (a Resultados mostra onde ocorre).
  const minTxt = (txt) => (F ? ` <small class="worst">mínima: ${txt}</small>` : '');
  h += metric('Margem de fase', (isFinite(R.mg.pm.pm) ? `${R.mg.pm.pm.toFixed(1)}°` : '∞') + minTxt(isFinite(W?.pm) ? `${W.pm.toFixed(1)}°` : '∞'));
  h += metric('Margem de ganho', (isFinite(R.mg.gm.gm) ? `${R.mg.gm.gm.toFixed(1)} dB` : '∞') + minTxt(isFinite(W?.gm) ? `${W.gm.toFixed(1)} dB` : '∞'));
  h += metric('Freq. de cruzamento', isFinite(R.mg.pm.w) ? fmtFreq(R.mg.pm.w) : '—');
  const ec = R.ec;
  // Só o tipo: Kp/Kv/Ka saíram da faixa (pedido do autor: teóricos demais para a visão rápida); continuam na Resultados.
  h += metric('Tipo do sistema', String(ec.type));
  // Mesmo conjunto de cartões com a malha estável ou não ("—" quando não há degrau): a faixa de métricas não muda
  // de tamanho ao mexer no ganho e os gráficos não pulam.
  if (!stable) for (const lbl of ['Sobressinal', 'Subida até 90%', 'Acomodação (2%)', 'Erro em regime (degrau)']) h += metric(lbl, '—');
  if (stable) {
    const famOk = (ok, wOk) => (ok === undefined ? undefined : ok && (!F || (F.unstable === 0 && wOk)));
    h += metric('Sobressinal', `${s.os.toFixed(1)} %` + worstTxt(W && isFinite(W.os) ? `${W.os.toFixed(1)} %` : '—'), famOk(os > 0 ? s.os <= os : undefined, W && W.os <= os));
    let riseOk;
    if (trq > 0) { riseOk = true; for (let k = 0; k < s.t.length; k++) if (s.t[k] >= trq && s.y[k] < 0.9) { riseOk = false; break; } }
    h += metric('Subida até 90%', (isFinite(s.t90) ? `${fmt(s.t90)} s` : '—') + worstTxt(W && isFinite(W.t90) ? `${fmt(W.t90)} s` : '—'), famOk(riseOk, W && W.riseOk));
    const tsv = s.tsl === 0 ? 0 : s.tsl;
    h += metric('Acomodação (2%)', (isFinite(tsv) && tsv < s.tf ? `${fmt(tsv)} s` : `> ${fmt(s.tf)} s`) + worstTxt(W && isFinite(W.ts) ? `${fmt(W.ts)} s` : `> ${fmt(s.tf)} s`),
      famOk(tsq > 0 ? (isFinite(tsv) && tsv <= tsq) : undefined, W && W.ts <= tsq));
    // Lido no fim da simulação: só é o regime permanente se a resposta já acomodou.
    const settled = isFinite(tsv) && tsv < s.tf;
    h += metric('Erro em regime (degrau)', settled ? fmt(1 - s.yfin, 3) : `${fmt(1 - s.yfin, 3)} <small>não acomodou</small>`, settled ? undefined : 'warn');
  }
  document.getElementById('metrics').innerHTML = h;
}
/** Atraso da planta em segundos, com os valores nominais dos parâmetros (o campo aceita expressão). */
function delayValue() {
  const v = Number(state.plant.delay);
  if (Number.isFinite(v)) return Math.max(0, v);
  try { return Math.max(0, constValue(state.plant.delay, nominalValues(state.params.rows))); } catch { return 0; }
}
function frac(n, d) { return `<span class="frac"><span>${n}</span><span>${d}</span></span>`; }
function renderTexts() {
  const v = P.v, K = Kval();
  const Kstr = `${K < 0 ? '−' : ''}${fmt(Math.abs(K))}`;
  const gcHtml = `G<sub>c</sub>(${v}) = ${Kstr} · ${frac(CS.numS.join(' ') || '1', CS.denS.join(' ') || '1')}`;
  const numT = (CS.numT || []).join(''), denT = (CS.denT || []).join('');
  const ctrlTex = `G_c(${v}) = ${K < 0 ? '-' : ''}${texNum(Math.abs(K))}${numT || denT ? `\\cdot ${fracTex(numT || '1', denT || '1')}` : ''}`;
  setTex('ctrlTF', ctrlTex, gcHtml);
  const numK = pscale(CS.num, K);
  setTex('infoGc', `G_c(${v}) = ${fracTex(polyTex(numK, v), polyTex(CS.den, v))}`, `G<sub>c</sub>(${v}) = ${frac(polyStr(numK, v), polyStr(CS.den, v))}`);
  const kz = plead(numK) / plead(CS.den);
  document.getElementById('infoGcZpk').innerHTML =
    `zeros: ${CS.zeros.length ? CS.zeros.map(fmtC).join(', ') : '—'}<br>polos: ${CS.poles.length ? CS.poles.map(fmtC).join(', ') : '—'}<br>ganho k (forma zpk): ${fmt(kz)}`;
  const Tn = pprod([numK, P.num, P.fnum]), Td = pprod([CS.den, P.den, P.fden]);
  setTex('infoT', `T(${v}) = ${fracTex(polyTex(Tn, v), polyTex(Td, v))}${delayTex(P.delay)}`,
    `T(${v}) = ${frac(polyStr(Tn, v), polyStr(Td, v))}${P.delay > 0 ? ` · e<sup>−${fmt(P.delay)}s</sup>` : ''}`);
  document.getElementById('infoCL').innerHTML = R.cl.map(p => clDesc(p).replace('<br>', ' → ')).join('<br>') || '—';
  const ec = R.ec, stableCL = R.unstable.length === 0 && R.marginal.length === 0;
  document.getElementById('infoErr').innerHTML =
    `<b>Tipo do sistema</b>: N = ${ec.type} &nbsp; K<sub>p</sub> = ${fmt(ec.kp)} &nbsp; K<sub>v</sub> = ${fmt(ec.kv)} &nbsp; K<sub>a</sub> = ${fmt(ec.ka)}<br>` +
    (stableCL ? `<b>Erro ao degrau</b>: ${fmt(ec.step)} &nbsp; <b>Erro à rampa</b>: ${fmt(ec.ramp)} &nbsp; <b>Erro à parábola</b>: ${fmt(ec.parabola)}`
              : `<b>Malha fechada instável</b>`);
  renderPid(numK);
  renderFamilyMargins();
  let code = '';
  try { code = scriptsCode(numK, K); } catch (e) { code = `% Código indisponível: ${e.message}`; }
  document.getElementById('codeS').textContent = code;
}
/** Planta para o código: contínua em 'zoh'; em 'd', sem o fator z^−d (o atraso vai em 'InputDelay'). */
function codePlant(v) {
  const sp = state.plant;
  const P1 = computePlant(sp, v);
  const raw = sp.domain === 'c' ? { num: P1.num, den: P1.den } : { num: parsePoly(sp.num, v), den: parsePoly(sp.den, v) };
  let delay = Number(sp.delay);
  if (!Number.isFinite(delay)) { try { delay = constValue(sp.delay, v); } catch { delay = 0; } }
  delay = Math.max(0, delay || 0);
  return { ...raw, fnum: P1.fnum, fden: P1.fden, delay: P1.discrete ? 0 : delay, delaySamples: P1.discrete ? Math.round(delay / P1.Ts) : 0 };
}
const FAMILY_TEXT = { vertices: 'vértices', grid: 'grade', montecarlo: 'Monte Carlo' };
function scriptsCode(numK, K) {
  const sp = state.plant, nom = nominalValues(state.params.rows), cp = codePlant(nom);
  let family = null;
  if (FAMP && FAMP.plants.length) {
    const vary = state.params.rows.filter((r) => r.max > r.min).map((r) => r.name);
    family = { names: vary, label: FAMILY_TEXT[state.params.family.mode] || state.params.family.mode,
      values: FAMP.plants.map(({ v }) => vary.map((nm) => v[nm])), plants: FAMP.plants.map(({ v }) => codePlant(v)) };
  }
  return eevlScriptsCode({
    domain: sp.domain, Ts: P.Ts, K, gc: { num: numK, den: CS.den }, plant: { num: cp.num, den: cp.den }, sensor: { num: P.fnum, den: P.fden },
    delay: cp.delay, padeOrder: P.padeOrder, delaySamples: cp.delaySamples,
    pid: pidParallel(numK, CS.den, P.discrete, P.Ts), family,
  });
}
const PID_REASON = {
  zero: 'G_c é nula.',
  improper: 'G_c é imprópria.',
  order: 'G_c tem mais de dois polos; um PID tem no máximo o integrador e o polo do filtro da derivada.',
  integrators: 'G_c tem mais de um integrador; um PID tem no máximo um.',
  complex: 'G_c tem polos complexos; o polo do filtro da derivada de um PID é real.',
  poles: 'G_c tem dois polos sem integrador; um PID tem no máximo o integrador e um polo de filtro.',
  filterPole: 'o polo que faria o papel do filtro da derivada é instável (Tf seria negativo).',
};
function renderPid(numK) {
  const g = pidParallel(numK, CS.den, P.discrete, P.Ts), v = P.v;
  const note = document.getElementById('infoPidNote');
  if (!g.ok) {
    setTex('infoPid', '\\text{—}', '—');
    note.innerHTML = `<span>Sem forma PID:</span> <span>${PID_REASON[g.reason] || g.reason}</span>`;
    return;
  }
  const n = (x) => texNum(x);
  let form, vals;
  if (P.discrete) {
    form = `G_c(z) = K_p${g.hasI ? ' + K_i\\,\\dfrac{T_s}{z-1}' : ''}${g.hasD ? ' + \\dfrac{K_d}{T_f + \\dfrac{T_s}{z-1}}' : ''}`;
  } else {
    form = `G_c(s) = K_p${g.hasI ? ' + \\dfrac{K_i}{s}' : ''}${g.hasD ? ' + \\dfrac{K_d\\,s}{T_f\\,s + 1}' : ''}`;
  }
  vals = `K_p = ${n(g.Kp)}${g.hasI ? `,\\; K_i = ${n(g.Ki)}` : ''}${g.hasD ? `\\\\ K_d = ${n(g.Kd)},\\; T_f = ${n(g.Tf)}` : ''}`;   // derivada na linha de baixo
  const html = `${g.kind}: K<sub>p</sub> = ${fmt(g.Kp)}${g.hasI ? `, K<sub>i</sub> = ${fmt(g.Ki)}` : ''}${g.hasD ? `, K<sub>d</sub> = ${fmt(g.Kd)}, T<sub>f</sub> = ${fmt(g.Tf)}` : ''}`;
  setTex('infoPid', `\\begin{gathered}${form}\\\\[4pt] ${vals}\\end{gathered}`, html);
  const t = [`Controlador ${g.kind}, com o ganho K incluído.`];
  if (g.hasI && g.hasD && g.Kp > 0) t.push(`Forma padrão: Ti = Kp/Ki = ${fmt(g.Kp / g.Ki)} s, Td = Kd/Kp = ${fmt(g.Kd / g.Kp)} s.`);
  if (P.discrete && (g.hasI || g.hasD)) t.push('Integral e derivada por Euler progressivo, como pid(Kp, Ki, Kd, Tf, Ts) do MATLAB.');
  if (g.hasD && g.Kd < 0) t.push('Kd negativo: o termo com filtro atua como atraso de fase.');
  note.innerHTML = t.map((x) => `<span>${x}</span>`).join(' ');
}
function renderFamilyMargins() {
  const F = R.family, box = document.getElementById('famMargins');
  box.hidden = !F || !F.count;
  if (box.hidden) return;
  const W = F.worst, at = (i) => (i >= 0 ? ` <small>(${paramsText(F.members[i].v)})</small>` : '');
  document.getElementById('infoFam').innerHTML =
    `<b>Margem de fase mínima</b>: ${isFinite(W.pm) ? `${W.pm.toFixed(1)}°` : '∞'}${at(W.pmAt)}<br>` +
    `<b>Margem de ganho mínima</b>: ${isFinite(W.gm) ? `${W.gm.toFixed(1)} dB` : '∞'}${at(W.gmAt)}<br>` +
    `<span>${F.count} planta(s); nominal: MF = ${isFinite(R.mg.pm.pm) ? `${R.mg.pm.pm.toFixed(1)}°` : '∞'}, MG = ${isFinite(R.mg.gm.gm) ? `${R.mg.gm.gm.toFixed(1)} dB` : '∞'}</span>`;
}
/** Valores dos parâmetros que variam, em texto: "L = 1e-3, C = 1e-4". */
function paramsText(v) {
  return state.params.rows.filter((r) => r.max > r.min).map((r) => `${r.name} = ${fmt(v[r.name])}`).join(', ');
}
function renderPlantInfo() {
  const v = P.v;
  let h = `G<sub>p</sub>(${v}) = ${frac(polyStr(P.num, v), polyStr(P.den, v))}`;
  if (P.delay > 0) h += ` · e<sup>−${fmt(P.delay)}s</sup>`;
  if (!(P.fnum.length === 1 && P.fden.length === 1 && P.fnum[0] === P.fden[0])) h += `&nbsp;&nbsp;&nbsp; G<sub>f</sub>(${v}) = ${frac(polyStr(P.fnum, v), polyStr(P.fden, v))}`;
  let tex = `G_p(${v}) = ${fracTex(polyTex(P.num, v), polyTex(P.den, v))}${delayTex(P.delay)}`;
  if (!(P.fnum.length === 1 && P.fden.length === 1 && P.fnum[0] === P.fden[0])) tex += `\\qquad G_f(${v}) = ${fracTex(polyTex(P.fnum, v), polyTex(P.fden, v))}`;
  setTex('plantTF', tex, h);
  document.getElementById('plantPZ').innerHTML =
    `polos: ${P.poles.length ? P.poles.map(fmtC).join(', ') : '—'}<br>zeros: ${P.zeros.length ? P.zeros.map(fmtC).join(', ') : '—'}` +
    (P.discrete ? `<br>Nyquist: ${fmtFreq(Math.PI / P.Ts)}` : '');
}

/* ------------------------- UI: controlador ------------------------- */
function freqSliderRange() {
  let cf = P.poles.concat(P.zeros).map(r => charFreq(r, P.discrete, P.Ts)).filter(w => isFinite(w) && w > 1e-9).map(w => w * fu());
  if (!cf.length) cf = [1 * fu()];
  let lo = Math.floor(Math.log10(Math.min(...cf))) - 2, hi = Math.ceil(Math.log10(Math.max(...cf))) + 2;
  if (P.discrete) hi = Math.log10(0.999 * Math.PI / P.Ts * fu());
  if (lo >= hi) lo = hi - 3;
  return [lo, hi];
}
function renderRows() {
  if (!P) return;   // EEVL: P é null até o primeiro cálculo da planta; evita TypeError em P.poles
  const box = document.getElementById('pzlist');
  box.innerHTML = '';
  const [lo, hi] = freqSliderRange();
  state.ctrl.rows.forEach((r, i) => {
    const T = PZ_TYPES[r.type];
    const div = document.createElement('div');
    div.className = 'pzrow' + (CS && CS.bad.has(i) ? ' bad' : '');
    const opts = Object.entries(PZ_TYPES).filter(([k, v]) => !v.discreteOnly || P.discrete || k === r.type).map(([k, v]) => `<option value="${k}" ${k === r.type ? 'selected' : ''}>${v.label}</option>`).join('');
    const fval = r.w * fu();
    div.innerHTML = `
      <div class="line1">
        <input type="checkbox" class="en" ${r.en ? 'checked' : ''} title="Habilitar">
        <select class="ty">${opts}</select>
        <label>f <input type="number" class="fq" step="any" min="0" value="${+fval.toPrecision(6)}" ${T.f ? '' : 'disabled'}></label>
        <label>ζ <input type="number" class="ze" step="0.01" min="0" max="0.999" value="${r.zeta}" style="width:64px" ${T.z ? '' : 'disabled'}></label>
        <button class="rm" title="Remover">✕</button>
      </div>
      <div class="line2" ${T.f ? '' : 'style="display:none"'}>
        <span>${fuLabel()}</span>
        <input type="range" class="fs" min="${lo}" max="${hi}" step="${(hi - lo) / 1000}" value="${Math.log10(fval)}">
      </div>`;
    const q = (c) => div.querySelector(c);
    q('.en').addEventListener('change', e => { r.en = e.target.checked; ctrlChanged(); });
    q('.ty').addEventListener('change', e => { r.type = e.target.value; ctrlChanged(true); });
    q('.fq').addEventListener('input', e => { const v = Number(e.target.value); if (v > 0) { r.w = v / fu(); q('.fs').value = Math.log10(v); ctrlChanged(); } });
    q('.fs').addEventListener('input', e => { const v = Math.pow(10, Number(e.target.value)); r.w = v / fu(); q('.fq').value = +v.toPrecision(4); ctrlChanged(); });
    q('.ze').addEventListener('input', e => { const v = Number(e.target.value); if (v >= 0 && v < 1) { r.zeta = v; ctrlChanged(); } });
    q('.rm').addEventListener('click', () => { state.ctrl.rows.splice(i, 1); ctrlChanged(true); });
    box.appendChild(div);
  });
}
function markBadRows() {
  document.querySelectorAll('#pzlist .pzrow').forEach((d, i) => d.classList.toggle('bad', CS.bad.has(i)));
}
function syncGainUI() {
  const c = state.ctrl;
  const sl = document.getElementById('kslider');
  sl.min = Math.min(c.kmin, c.kmax); sl.max = Math.max(c.kmin, c.kmax); sl.value = c.kdb;
  document.getElementById('kdb').value = +c.kdb.toFixed(2);
  document.getElementById('klin').value = +(c.sign * Math.pow(10, c.kdb / 20)).toPrecision(5);
  document.getElementById('ksign').textContent = `sinal: ${c.sign > 0 ? '+' : '−'}`;
  document.getElementById('kmin').value = c.kmin; document.getElementById('kmax').value = c.kmax;
}

/* ------------------------- UI: distúrbios ------------------------- */
function renderDistRows() {
  const tb = document.getElementById('distRows');
  tb.innerHTML = '';
  const discrete = P && P.discrete;
  document.getElementById('fdDt').style.display = discrete ? 'none' : '';
  state.dist.rows.forEach((r, i) => {
    const cfg = DIST_TYPES[r.type];
    const tr1 = document.createElement('tr'), tr2 = document.createElement('tr');
    tr1.innerHTML = `
      <td><input type="checkbox" class="en" ${r.en ? 'checked' : ''}></td>
      <td><select class="in">${['r', 'du', 'dy', 'dm'].map(k => `<option ${k === r.input ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
      <td><select class="ty">${Object.entries(DIST_TYPES).map(([k, v]) => `<option value="${k}" ${k === r.type ? 'selected' : ''}>${v.label}</option>`).join('')}</select></td>
      <td><input type="number" class="f" step="any" min="0" value="${r.f}" ${cfg.f ? '' : 'disabled'}></td>
      <td><input type="text" class="t" value="${r.t}"></td>
      <td><input type="text" class="a" value="${r.a}"></td>
      <td><input type="text" class="rate" value="${r.rate}" placeholder="∞" ${cfg.rate ? '' : 'disabled'} style="width:52px"></td>
      <td><button class="rm" title="Remover">✕</button></td>`;
    tr2.innerHTML = `<td></td><td colspan="7" class="distdesc">${r._err ? `<span style="color:var(--bad)">⚠ ${r._err}</span>` : cfg.desc}</td>`;
    const q = (c) => tr1.querySelector(c);
    q('.en').addEventListener('change', e => { r.en = e.target.checked; distChanged(); });
    q('.in').addEventListener('change', e => { r.input = e.target.value; distChanged(); });
    q('.ty').addEventListener('change', e => { r.type = e.target.value; const c = DIST_TYPES[r.type]; r.t = c.t; r.a = c.a; distChanged(true); });
    q('.f').addEventListener('change', e => { r.f = Number(e.target.value); distChanged(); });
    q('.t').addEventListener('change', e => { r.t = e.target.value; distChanged(); });
    q('.a').addEventListener('change', e => { r.a = e.target.value; distChanged(); });
    q('.rate').addEventListener('change', e => { r.rate = e.target.value; distChanged(); });
    q('.rm').addEventListener('click', () => { state.dist.rows.splice(i, 1); distChanged(true); });
    tb.appendChild(tr1); tb.appendChild(tr2);
  });
}

/* ------------------------- exemplos, Nyquist/Nichols, painel ajustável ------------------------- */
function loadExample(ex) {
  const base = structuredClone(DEFAULT_CONFIG);
  const cfg = mergeConfig(base, {
    plant: { ...base.plant, delay: 0, Ts: 0.1, fnum: '1', fden: '1', ...ex.plant },
    ctrl: { ...base.ctrl, sign: 1, ...ex.ctrl },
    req: { ...base.req, ...(ex.req || {}) },
    params: { rows: ex.params || [] },
  });
  applyConfig(cfg);
}
function bindExamplesUI() {
  const btn = document.getElementById('btnExamples'), menu = document.getElementById('exMenu');
  menu.innerHTML = EXAMPLES.map((ex, i) => `<button role="menuitem" data-i="${i}">${esc(ex.name)}<small>${esc(ex.desc)}</small></button>`).join('');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', () => { const open = menu.hidden; menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) menu.querySelector('button')?.focus(); });
  menu.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (!b) return; close(); loadExample(EXAMPLES[Number(b.dataset.i)]); });
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button')], k = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { close(); btn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(k + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(k - 1 + items.length) % items.length].focus(); }
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.exwrap')) close(); });
}
/** ?example=<id> abre um exemplo (links compartilháveis, como no EEVL Scripts). */
function exampleFromQuery() {
  const id = new URLSearchParams(location.search).get('example');
  const ex = id && EXAMPLES.find((x) => x.id === id);
  if (ex) loadExample(ex);
}

let nyqOpen = false;
function bindNyquistUI() {
  const btn = document.getElementById('btnNyq');
  btn.addEventListener('click', () => {
    nyqOpen = !nyqOpen;
    btn.setAttribute('aria-pressed', String(nyqOpen));
    btn.textContent = nyqOpen ? 'Fechar Nyquist e Nichols' : 'Abrir Nyquist e Nichols';
    document.getElementById('cardNyq').hidden = !nyqOpen;
    if (nyqOpen) { plotNyquist(); document.getElementById('cardNyq').scrollIntoView({ block: 'nearest' }); }
  });
}
// Nyquist: T(jω) (ou T(e^{jωTs}) até Nyquist) na grade do Bode, ω > 0 contínuo e o ramo espelhado (ω < 0)
// tracejado; ponto crítico −1. Nichols: fase (°) × módulo (dB) com o ponto (−180°, 0 dB). Família em traço fino.
function plotNyquist() {
  if (!nyqOpen || !R.bode) return;
  const f = fu();
  const toC = (v) => { const m = Math.pow(10, v.db / 20), a = v.ph * Math.PI / 180; return [m * Math.cos(a), m * Math.sin(a)]; };
  const T = R.bode.T.map(toC);
  const finite = T.filter(([x, y]) => isFinite(x) && isFinite(y));
  // faixa: até 1,5× o maior módulo entre os pontos com |T| ≤ 20, no mínimo 2 (o ponto −1 sempre visível)
  const mags = finite.map(([x, y]) => Math.hypot(x, y)).filter((m) => m <= 20);
  const Rr = Math.min(20, Math.max(2, 1.5 * (mags.length ? Math.max(...mags) : 1)));
  const tr = [];
  if (R.family && R.family.count) {
    const ms = R.family.members.map((m) => m.bode.map(toC));
    tr.push({ ...joinCurves(ms.map((c) => c.map((p) => p[0])), ms.map((c) => c.map((p) => p[1]))), type: 'scatter', mode: 'lines', name: 'T (família)', line: FAM_LINE, hoverinfo: 'skip' });
  }
  const fx = R.bode.w.map((w) => w * f);
  tr.push({ x: T.map((p) => p[0]), y: T.map((p) => p[1]), customdata: fx, type: 'scatter', mode: 'lines', name: 'T, ω > 0', line: { color: COLORS.T, width: 2 }, hovertemplate: `Re = %{x:.4g}<br>Im = %{y:.4g}<br>f = %{customdata:.4g} ${fuLabel()}<extra></extra>` });
  tr.push({ x: T.map((p) => p[0]), y: T.map((p) => -p[1]), type: 'scatter', mode: 'lines', name: 'T, ω < 0', line: { color: COLORS.T, width: 1, dash: 'dash' }, hoverinfo: 'skip' });
  tr.push({ x: [-1], y: [0], type: 'scatter', mode: 'markers', name: 'ponto crítico −1', marker: { symbol: 'x', size: 11, color: TH.bad }, hovertemplate: '−1<extra></extra>' });
  const circ = Array.from({ length: 121 }, (_, i) => 2 * Math.PI * i / 120);
  const lay = {
    ...baseLayout('Diagrama de Nyquist (malha aberta T)'),
    xaxis: { ...AX, range: [-Rr, Rr], title: { ...AX.title, text: 'real' }, zeroline: true },
    yaxis: { ...AX, range: [-Rr, Rr], title: { ...AX.title, text: 'imaginário' }, scaleanchor: 'x', scaleratio: 1, zeroline: true },
    shapes: [{ type: 'path', path: 'M ' + circ.map((a) => `${Math.cos(a).toFixed(4)},${Math.sin(a).toFixed(4)}`).join(' L ') + ' Z', xref: 'x', yref: 'y', line: { color: TH.guide, width: 1, dash: 'dot' } }],
  };
  Plotly.react('plotNyq', tr, lay, PCFG);
  const ntr = [];
  if (R.family && R.family.count) {
    const ms = R.family.members;
    ntr.push({ ...joinCurves(ms.map((m) => m.bode.map((v) => v.ph)), ms.map((m) => m.bode.map((v) => v.db))), type: 'scatter', mode: 'lines', name: 'T (família)', line: FAM_LINE, hoverinfo: 'skip' });
  }
  ntr.push({ x: R.bode.T.map((v) => v.ph), y: R.bode.T.map((v) => v.db), customdata: fx, type: 'scatter', mode: 'lines', name: 'T', line: { color: COLORS.T, width: 2 }, hovertemplate: `fase = %{x:.4g}°<br>módulo = %{y:.4g} dB<br>f = %{customdata:.4g} ${fuLabel()}<extra></extra>` });
  const phs = R.bode.T.map((v) => v.ph).filter(isFinite), dbs = R.bode.T.map((v) => v.db).filter(isFinite);
  const crit = [];
  for (let lv = -180 - 360 * 4; lv <= 540; lv += 360) if (lv >= Math.min(...phs) - 90 && lv <= Math.max(...phs) + 90) crit.push(lv);
  ntr.push({ x: crit, y: crit.map(() => 0), type: 'scatter', mode: 'markers', name: 'ponto crítico (−180°, 0 dB)', marker: { symbol: 'x', size: 11, color: TH.bad }, hovertemplate: '%{x}°, 0 dB<extra></extra>' });
  const dlo = Math.max(Math.min(...dbs), Math.max(...dbs) - 160);
  Plotly.react('plotNic', ntr, {
    ...baseLayout('Diagrama de Nichols (malha aberta T)'),
    xaxis: { ...AX, title: { ...AX.title, text: 'fase (°)' }, dtick: 45 },
    yaxis: { ...AX, title: { ...AX.title, text: 'módulo (dB)' }, range: [dlo - 5, Math.max(...dbs) + 5] },
  }, PCFG);
}

const ASIDE_KEY = 'eevl-siso-aside-width';
function setAsideWidth(px) {
  const w = Math.round(Math.min(Math.max(px, 300), Math.max(320, window.innerWidth * 0.7)));
  document.querySelector('main').style.setProperty('--aside-w', w + 'px');
  return w;
}
function resizePlots() { for (const id of ['plotBode', 'plotRL', 'plotStep', 'plotDist', 'plotNyq', 'plotNic']) { const gd = document.getElementById(id); if (gd && gd.data) Plotly.Plots.resize(gd); } }
function bindSplitter() {
  const sp = document.getElementById('splitter'), aside = document.querySelector('aside');
  try { const v = Number(localStorage.getItem(ASIDE_KEY)); if (v > 0) setAsideWidth(v); } catch { /* armazenamento indisponível */ }
  const save = (w) => { try { localStorage.setItem(ASIDE_KEY, String(w)); } catch { /* sem armazenamento */ } };
  let raf2 = 0;
  sp.addEventListener('pointerdown', (e) => {
    e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('active');
    const x0 = e.clientX, w0 = aside.getBoundingClientRect().width;
    const move = (ev) => { setAsideWidth(w0 + ev.clientX - x0); if (!raf2) raf2 = requestAnimationFrame(() => { raf2 = 0; resizePlots(); }); };
    const up = () => { sp.classList.remove('active'); sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); save(Math.round(aside.getBoundingClientRect().width)); resizePlots(); };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up);
  });
  sp.addEventListener('keydown', (e) => {   // teclado: setas mudam a largura em 20 px
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const w = setAsideWidth(aside.getBoundingClientRect().width + (e.key === 'ArrowRight' ? 20 : -20));
    save(w); resizePlots();
  });
}
// Sem WebGL (por exemplo, aceleração de hardware desligada no navegador), o lugar das raízes usa SVG
// com no máximo 8000 pontos, em vez de 'scattergl', que mostraria "WebGL is not supported".
const HAS_WEBGL = (() => { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch { return false; } })();

/* ------------------------- interação direta nos gráficos ------------------------- */
// Lugar das raízes: arrastar um polo ou zero do controlador muda a linha correspondente da tabela (real: ω;
// complexo: ωn e ζ; integrador, derivador e z⁻¹ ficam fixos); clicar perto do lugar escolhe o K daquele
// ponto. Bode: arrastar horizontalmente um polo ou zero do controlador muda ω (ζ mantido); arrastar a curva
// de módulo de T verticalmente muda o ganho K. Durante o arraste os eixos ficam fixos. Coordenadas pela
// conversão de pixels do Plotly (eixos lineares: valor; log: log10 do valor).
const FROZEN = { rl: null, bode: null };
const HIT = 12, CLICK_TOL = 4, LOCUS_HIT = 25;
let drag = null;
function pointerData(gd, ev, xName = 'xaxis', yName = 'yaxis') {
  const L = gd._fullLayout, xa = L && L[xName], ya = L && L[yName];
  if (!xa || !ya) return null;
  const r = gd.getBoundingClientRect(), px = ev.clientX - r.left - xa._offset, py = ev.clientY - r.top - ya._offset;
  return { xa, ya, px, py, x: xa.p2l(px), y: ya.p2l(py), inside: px >= 0 && px <= xa._length && py >= 0 && py <= ya._length };
}
/** Raízes arrastáveis do controlador: {root, row, pole}. */
function draggableRoots() {
  const out = [];
  CS.poles.forEach((r, i) => { const row = state.ctrl.rows[CS.poleRow?.[i]]; if (row && PZ_TYPES[row.type].f) out.push({ root: r, rowIdx: CS.poleRow[i] }); });
  CS.zeros.forEach((r, i) => { const row = state.ctrl.rows[CS.zeroRow?.[i]]; if (row && PZ_TYPES[row.type].f) out.push({ root: r, rowIdx: CS.zeroRow[i] }); });
  return out;
}
/** Novo ω (e ζ) de uma linha a partir de uma raiz no plano s ou z. */
function rowFromRoot(row, x, y) {
  const T = PZ_TYPES[row.type], d = P.discrete, Ts = P.Ts, nyq = d ? 0.999 * Math.PI / Ts : Infinity;
  let sr = x, si = y;
  if (d) { const m = Math.hypot(x, y); if (!(m > 1e-9)) return; sr = Math.log(m) / Ts; si = Math.atan2(Math.abs(y), x) / Ts; }
  if (T.z) {
    const wn = Math.hypot(sr, si); if (!(wn > 0)) return;
    row.w = Math.min(wn, nyq); row.zeta = Math.min(0.999, Math.max(0, -sr / wn));
  } else row.w = Math.min(Math.max(-sr, 1e-9), nyq);
}
function nearest(list, dist) { let best = null, bd = Infinity; list.forEach((it, i) => { const dd = dist(it, i); if (dd < bd) { bd = dd; best = it; } }); return { best, d: bd }; }
function endDrag() {
  if (!drag) return;
  drag = null; FROZEN.rl = null; FROZEN.bode = null;
  renderRows(); syncGainUI(); schedule(LV_CTRL);
}
function bindPlotInteraction() {
  const rl = document.getElementById('plotRL'), bd = document.getElementById('plotBode');
  rl.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !CS || !LOC) return;
    const q = pointerData(rl, ev); if (!q || !q.inside) return;
    const { best, d } = nearest(draggableRoots(), (it) => Math.hypot(q.xa.l2p(it.root[0]) - q.px, q.ya.l2p(it.root[1]) - q.py));
    if (best && d <= HIT) {
      ev.preventDefault(); ev.stopPropagation(); rl.setPointerCapture(ev.pointerId);
      FROZEN.rl = { x: rl._fullLayout.xaxis.range.slice(), y: rl._fullLayout.yaxis.range.slice() };
      drag = { kind: 'rl', rowIdx: best.rowIdx, conj: best.root[1] < 0 };
    } else drag = { kind: 'rlclick', x0: ev.clientX, y0: ev.clientY };
  }, true);
  rl.addEventListener('pointermove', (ev) => {
    if (drag && drag.kind === 'rl') {
      const q = pointerData(rl, ev); if (!q) return;
      rowFromRoot(state.ctrl.rows[drag.rowIdx], q.x, drag.conj ? -q.y : q.y);
      ctrlChanged();
    } else if (!drag && CS) {
      const q = pointerData(rl, ev), layer = rl.querySelector('.nsewdrag');
      if (!q || !layer) return;
      const { d } = nearest(draggableRoots(), (it) => Math.hypot(q.xa.l2p(it.root[0]) - q.px, q.ya.l2p(it.root[1]) - q.py));
      layer.style.cursor = q.inside && d <= HIT ? 'grab' : '';
    }
  });
  rl.addEventListener('pointerup', (ev) => {
    if (drag && drag.kind === 'rlclick' && Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) <= CLICK_TOL) {
      drag = null;
      const q = pointerData(rl, ev);
      if (q && q.inside && LOC.xs.length) {
        let bi = -1, bd2 = Infinity;
        for (let i = 0; i < LOC.xs.length; i++) { const dd = Math.hypot(q.xa.l2p(LOC.xs[i]) - q.px, q.ya.l2p(LOC.ys[i]) - q.py); if (dd < bd2) { bd2 = dd; bi = i; } }
        if (bi >= 0 && bd2 <= LOCUS_HIT && isFinite(LOC.ks[bi])) setGainDb(LOC.ks[bi]);
      }
      return;
    }
    if (drag && drag.kind === 'rlclick') { drag = null; return; }
    if (drag && drag.kind === 'rl') endDrag();
  });
  rl.addEventListener('pointercancel', () => { if (drag && drag.kind === 'rlclick') drag = null; else endDrag(); });

  // Bode: marcadores dos fatores do controlador e curva de módulo de T
  const bodeHits = (q, q2) => {
    const f = fu(), hits = [];
    state.ctrl.rows.forEach((row, i) => {
      if (!row.en || !PZ_TYPES[row.type].f || CS.bad.has(i)) return;
      const v = R.frT(row.w), lx = Math.log10(row.w * f);
      hits.push({ i, d: Math.min(Math.hypot(q.xa.l2p(lx) - q.px, q.ya.l2p(v.db) - q.py), Math.hypot(q2.xa.l2p(lx) - q2.px, q2.ya.l2p(v.ph) - q2.py)) });
    });
    return hits.sort((a, b) => a.d - b.d)[0];
  };
  bd.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || !CS || !R.frT) return;
    const q = pointerData(bd, ev), q2 = pointerData(bd, ev, 'xaxis2', 'yaxis2'); if (!q || !q2) return;
    if (!q.inside && !q2.inside) return;
    const h = bodeHits(q, q2);
    const freeze = () => { FROZEN.bode = { x: bd._fullLayout.xaxis.range.slice(), y: bd._fullLayout.yaxis.range.slice(), y2: bd._fullLayout.yaxis2.range.slice() }; };
    if (h && h.d <= HIT) {
      ev.preventDefault(); ev.stopPropagation(); bd.setPointerCapture(ev.pointerId); freeze();
      drag = { kind: 'bodepz', rowIdx: h.i };
      return;
    }
    if (q.inside) {   // perto da curva de módulo de T: arrastar muda o ganho
      const w = Math.pow(10, q.x) / fu(), db = R.frT(w).db;
      if (Math.abs(q.ya.l2p(db) - q.py) <= HIT) {
        ev.preventDefault(); ev.stopPropagation(); bd.setPointerCapture(ev.pointerId); freeze();
        drag = { kind: 'gain', y0: q.y, kdb0: state.ctrl.kdb };
      }
    }
  }, true);
  bd.addEventListener('pointermove', (ev) => {
    if (drag && drag.kind === 'bodepz') {
      const q = pointerData(bd, ev); if (!q) return;
      const row = state.ctrl.rows[drag.rowIdx], nyq = P.discrete ? 0.999 * Math.PI / P.Ts : Infinity;
      row.w = Math.min(Math.max(Math.pow(10, q.x) / fu(), 1e-12), nyq);
      ctrlChanged();
    } else if (drag && drag.kind === 'gain') {
      const q = pointerData(bd, ev); if (!q) return;
      setGainDb(drag.kdb0 + (q.y - drag.y0), false);
    } else if (!drag && CS && R.frT) {
      const q = pointerData(bd, ev), q2 = pointerData(bd, ev, 'xaxis2', 'yaxis2');
      const layers = bd.querySelectorAll('.nsewdrag'); if (!q || !q2 || !layers.length) return;
      const h = bodeHits(q, q2);
      let cur = '';
      if (h && h.d <= HIT) cur = 'ew-resize';
      else if (q.inside) { const db = R.frT(Math.pow(10, q.x) / fu()).db; if (Math.abs(q.ya.l2p(db) - q.py) <= HIT) cur = 'ns-resize'; }
      layers.forEach((l) => { l.style.cursor = cur; });
    }
  });
  const bodeEnd = () => { if (drag && (drag.kind === 'bodepz' || drag.kind === 'gain')) endDrag(); };
  bd.addEventListener('pointerup', bodeEnd);
  bd.addEventListener('pointercancel', bodeEnd);
}
/** Ganho em dB (sinal mantido), ampliando a faixa do controle deslizante se preciso. */
function setGainDb(kdb, sync = true) {
  const c = state.ctrl;
  c.kdb = +kdb.toFixed(4);
  if (c.kdb < Math.min(c.kmin, c.kmax)) c.kmin = Math.floor(c.kdb / 10) * 10;
  if (c.kdb > Math.max(c.kmin, c.kmax)) c.kmax = Math.ceil(c.kdb / 10) * 10;
  if (sync) syncGainUI(); else document.getElementById('kdb').value = +c.kdb.toFixed(2);
  schedule(LV_GAIN);
}

/* ------------------------- ciclo de atualização ------------------------- */
let pending = 0, raf = 0;
let projects = null;   // controles de arquivo (setupProjects)
const LV_GAIN = 1, LV_CTRL = 2, LV_PLANT = 3;
function schedule(level) { pending = Math.max(pending, level); if (!raf) raf = requestAnimationFrame(run); projects?.changed(); }
const lastMsgs = { plantMsg: '', ctrlMsg: '', distMsg: '', banner: '' };   // lidos pela API
function setMsg(id, text, cls = 'error') { lastMsgs[id] = text; const el = document.getElementById(id); el.textContent = text; el.className = 'msg ' + (text ? cls : ''); }
function banner(text) { lastMsgs.banner = text; const b = document.getElementById('banner'); b.style.display = text ? 'block' : 'none'; b.textContent = text; }
function flush(level = LV_PLANT) { if (raf) { cancelAnimationFrame(raf); raf = 0; } pending = Math.max(pending, level); run(); }
function run() {
  raf = 0;
  const lvl = pending; pending = 0;
  try {
    if (lvl >= LV_PLANT) {
      try {
        let prm;
        try { prm = normalizeParams(state.params); lastGood.prm = prm; setMsg('paramMsg', ''); }
        catch (e) { prm = lastGood.prm || structuredClone(DEFAULT_PARAMS); setMsg('paramMsg', 'Parâmetros: ' + e.message); }
        P = computePlant(state.plant, nominalValues(prm.rows)); lastGood.P = P;
        FAMP = buildFamily(prm);
        if (FAMP.err) setMsg('paramMsg', 'Família: ' + FAMP.err);
        renderFamInfo();
        setMsg('plantMsg', P.warn, 'warn');
        document.querySelectorAll('#tab-plant input, #tab-plant select').forEach(el => el.classList.remove('err'));
      } catch (e) {
        setMsg('plantMsg', 'Erro na planta: ' + e.message);
        P = lastGood.P;
        if (!P) { banner('Defina uma planta válida.'); return; }
      }
      renderPlantInfo();
      renderRows();
      renderDistRows();
    }
    if (lvl >= LV_CTRL) {
      const cs = computeController();
      if (cs.err) {
        setMsg('ctrlMsg', cs.err);
        CS = lastGood.CS && lastGood.CS.discrete === P.discrete && lastGood.CS.Ts === P.Ts ? lastGood.CS : null;
        if (!CS) { CS = { num: [1], den: [1], zeros: [], poles: [], numS: [], denS: [], numT: [], denT: [], bad: cs.bad, discrete: P.discrete, Ts: P.Ts }; }
        CS = { ...CS, bad: cs.bad };
      } else {
        setMsg('ctrlMsg', '');
        CS = { ...cs, discrete: P.discrete, Ts: P.Ts }; lastGood.CS = CS;
      }
      markBadRows();
      LOC = computeLocus();
    }
    analyze();
    banner('');
    renderTexts(); renderMetrics();
    plotBode(); plotRL(); plotStep(); plotDist(); plotNyquist();
    setMsg('distMsg', R.dist.msg);
    if (lvl >= LV_CTRL) {
      document.querySelectorAll('#distRows .distdesc').forEach((td, i) => {
        const r = state.dist.rows[i]; if (!r) return;
        td.innerHTML = r._err ? `<span style="color:var(--bad)">⚠ ${r._err}</span>` : DIST_TYPES[r.type].desc;
      });
    }
  } catch (e) {
    console.error(e);
    banner('Erro no cálculo: ' + e.message);
  }
}
function ctrlChanged(rerender = false) { if (rerender) { renderRows(); } schedule(LV_CTRL); }
function distChanged(rerender = false) { if (rerender) renderDistRows(); schedule(LV_CTRL); }
function gainChanged() { syncGainUI(); schedule(LV_GAIN); }

/* ------------------------- ligação dos controles ------------------------- */
function bindPlantUI() {
  const s = state.plant;
  const map = { domain: 'domain', Ts: 'Ts', pnum: 'num', pden: 'den', pdelay: 'delay', pade: 'pade', fnum: 'fnum', fden: 'fden' };
  for (const [id, key] of Object.entries(map)) {
    const el = document.getElementById(id);
    el.value = s[key];
    el.addEventListener('change', () => { s[key] = el.value; updatePlantVis(); schedule(LV_PLANT); });
  }
  updatePlantVis();
}
/* ------------------------- UI: parâmetros variáveis ------------------------- */
const TRASH = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.8 9.5h6.4L12 4M6.7 6.5v5M9.3 6.5v5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function paramChanged(rerender = false) { if (rerender) renderParams(); schedule(LV_PLANT); }
function renderParams() {
  const tb = document.getElementById('paramRows');
  tb.innerHTML = '';
  document.getElementById('paramTable').style.display = state.params.rows.length ? '' : 'none';
  state.params.rows.forEach((r, i) => {
    const tr1 = document.createElement('tr'), tr2 = document.createElement('tr');
    tr1.innerHTML = `<td><input type="text" class="nm" value="${esc(r.name)}" aria-label="Nome do parâmetro"></td>
      <td><input type="number" class="nom" step="any" value="${r.nom}" aria-label="Valor nominal"></td>
      <td><input type="number" class="mn" step="any" value="${r.min}" aria-label="Mínimo"></td>
      <td><input type="number" class="mx" step="any" value="${r.max}" aria-label="Máximo"></td>
      <td><button class="rm" title="Excluir parâmetro" aria-label="Excluir parâmetro">${TRASH}</button></td>`;
    tr2.className = 'slider';
    const span = r.max - r.min;
    tr2.innerHTML = `<td colspan="5"><input type="range" class="sl" min="${r.min}" max="${r.max}" step="${span > 0 ? span / 1000 : 'any'}" value="${r.nom}" ${span > 0 ? '' : 'disabled'} aria-label="Valor nominal de ${esc(r.name)}"></td>`;
    const q = (c) => tr1.querySelector(c), num = (el) => { const v = Number(el.value); return el.value.trim() !== '' && Number.isFinite(v) ? v : null; };
    q('.nm').addEventListener('change', (e) => { r.name = e.target.value.trim(); paramChanged(true); });
    q('.nom').addEventListener('change', (e) => { const v = num(e.target); if (v !== null) { r.nom = v; paramChanged(true); } });
    q('.mn').addEventListener('change', (e) => { const v = num(e.target); if (v !== null) { r.min = v; paramChanged(true); } });
    q('.mx').addEventListener('change', (e) => { const v = num(e.target); if (v !== null) { r.max = v; paramChanged(true); } });
    q('.rm').addEventListener('click', () => { state.params.rows.splice(i, 1); paramChanged(true); });
    tr2.querySelector('.sl').addEventListener('input', (e) => { r.nom = +Number(e.target.value).toPrecision(8); q('.nom').value = r.nom; schedule(LV_PLANT); });
    tb.appendChild(tr1); tb.appendChild(tr2);
  });
}
function syncFamilyUI() {
  const f = state.params.family;
  document.getElementById('famMode').value = f.mode;
  document.getElementById('famN').value = f.n;
  document.getElementById('famCount').value = f.count;
  document.getElementById('famSeed').value = f.seed;
  document.getElementById('famGrid').style.display = f.mode === 'grid' ? '' : 'none';
  document.getElementById('famMC').style.display = f.mode === 'montecarlo' ? '' : 'none';
}
function renderFamInfo() {
  const el = document.getElementById('famInfo');
  if (!FAMP || (!FAMP.plants.length && !FAMP.invalid)) { el.textContent = ''; return; }
  el.textContent = `Família: ${FAMP.plants.length} planta(s)` + (FAMP.invalid ? ` · ${FAMP.invalid} com erro (excluídas)` : '');
}
function bindParamsUI() {
  document.getElementById('addParam').addEventListener('click', () => {
    const names = new Set(state.params.rows.map((r) => r.name));
    let k = state.params.rows.length + 1; while (names.has(`p${k}`)) k++;
    state.params.rows.push({ name: `p${k}`, nom: 1, min: 0.8, max: 1.2 });
    paramChanged(true);
  });
  document.getElementById('famMode').addEventListener('change', (e) => { state.params.family.mode = e.target.value; syncFamilyUI(); schedule(LV_PLANT); });
  for (const [id, key] of [['famN', 'n'], ['famCount', 'count'], ['famSeed', 'seed']]) {
    document.getElementById(id).addEventListener('change', (e) => { const v = Number(e.target.value); if (Number.isInteger(v)) { state.params.family[key] = v; schedule(LV_PLANT); } });
  }
  renderParams(); syncFamilyUI();
}

function updatePlantVis() {
  const d = state.plant.domain;
  document.getElementById('fTs').style.display = d === 'c' ? 'none' : '';
  document.getElementById('fPade').style.display = d === 'c' ? '' : 'none';
  document.getElementById('gfhint').innerHTML = d === 'c' ? 'G<sub>f</sub>(s), mesmo domínio do controlador.' : 'G<sub>f</sub>(z) em tempo discreto (mesmo domínio do controlador).';
}
function bindCtrlUI() {
  const c = state.ctrl;
  document.getElementById('kslider').addEventListener('input', e => { c.kdb = Number(e.target.value); gainChanged(); });
  document.getElementById('kdb').addEventListener('change', e => { const v = Number(e.target.value); if (isFinite(v)) { c.kdb = v; if (v < c.kmin) c.kmin = Math.floor(v / 10) * 10; if (v > c.kmax) c.kmax = Math.ceil(v / 10) * 10; gainChanged(); schedule(LV_CTRL); } });
  document.getElementById('klin').addEventListener('change', e => { const v = Number(e.target.value); if (v !== 0 && isFinite(v)) { c.sign = v < 0 ? -1 : 1; c.kdb = 20 * Math.log10(Math.abs(v)); if (c.kdb < c.kmin) c.kmin = Math.floor(c.kdb / 10) * 10; if (c.kdb > c.kmax) c.kmax = Math.ceil(c.kdb / 10) * 10; syncGainUI(); schedule(LV_CTRL); } });
  document.getElementById('ksign').addEventListener('click', () => { c.sign *= -1; syncGainUI(); schedule(LV_CTRL); });
  for (const id of ['kmin', 'kmax']) document.getElementById(id).addEventListener('change', e => { const v = Number(e.target.value); if (isFinite(v)) { c[id] = v; c.kdb = Math.min(Math.max(c.kdb, Math.min(c.kmin, c.kmax)), Math.max(c.kmin, c.kmax)); syncGainUI(); schedule(LV_CTRL); } });
  document.getElementById('addPZ').addEventListener('click', () => {
    const w = P ? (() => { const cf = P.poles.map(r => charFreq(r, P.discrete, P.Ts)).filter(x => isFinite(x) && x > 1e-9); return cf.length ? Math.min(...cf) : 1; })() : 1;
    c.rows.push({ en: true, type: 'real pole', w: P && P.discrete ? Math.min(w, 0.1 * Math.PI / P.Ts) : w, zeta: 0.707 });
    ctrlChanged(true);
  });
  document.getElementById('resetC').addEventListener('click', () => { c.rows = []; c.kdb = 0; c.sign = 1; syncGainUI(); ctrlChanged(true); });
  syncGainUI();
}
function bindReqUI() {
  const map = { reqOS: 'os', reqTr: 'tr', reqTs: 'ts', tStep: 'tstep' };
  for (const [id, key] of Object.entries(map)) {
    const el = document.getElementById(id); el.value = state.req[key];
    el.addEventListener('input', () => { state.req[key] = el.value; schedule(LV_GAIN); });
  }
}
function bindDistUI() {
  const T = document.getElementById('dT'), dt = document.getElementById('dDt');
  T.value = state.dist.T; dt.value = state.dist.dt;
  T.addEventListener('change', () => { state.dist.T = Number(T.value); schedule(LV_GAIN); });
  dt.addEventListener('change', () => { state.dist.dt = Number(dt.value); schedule(LV_GAIN); });
  document.getElementById('addDist').addEventListener('click', () => { state.dist.rows.push({ en: true, input: 'dy', type: 'steps', f: 1, t: '0, 1', a: '0, 0.1', rate: '' }); distChanged(true); });
  document.getElementById('dAuto').addEventListener('click', () => {
    if (!R.step) return;
    const tf = R.step.tf, Tn = +(3 * tf).toPrecision(2);
    state.dist.T = Tn; T.value = Tn;
    if (!P.discrete) { state.dist.dt = +(Tn / 10000).toPrecision(1); dt.value = state.dist.dt; }
    // reposiciona o degrau de distúrbio para a metade do tempo
    state.dist.rows.forEach(r => { if (r.type === 'steps' && r.input !== 'r') { const ts = parseList(r.t); if (ts.length === 2 && ts[0] === 0) r.t = `0, ${+(Tn / 2).toPrecision(3)}`; } });
    renderDistRows(); schedule(LV_GAIN);
  });
}
function bindGlobalUI() {
  document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  }));
  const fuSel = document.getElementById('funit');
  fuSel.value = state.funit;
  fuSel.addEventListener('change', () => { state.funit = fuSel.value; renderRows(); schedule(LV_PLANT); });
  document.getElementById('btnLink').addEventListener('click', async () => {
    let cfg;
    try { cfg = serializeConfig(state); } catch (e) { flash('btnLink', 'Configuração inválida'); return; }
    const url = location.href.split('#')[0] + '#' + encodeConfigHash(cfg);
    history.replaceState(null, '', url);
    try { await navigator.clipboard.writeText(url); flash('btnLink', 'Link copiado!'); } catch { prompt('Copie o link:', url); }
  });
  const copy = (id, btn) => document.getElementById(btn).addEventListener('click', async () => { try { await navigator.clipboard.writeText(document.getElementById(id).textContent); flash(btn, 'Copiado!'); } catch {} });
  copy('codeS', 'copyS');
  // Abre o EEVL Scripts em outra aba com o código num arquivo novo (passagem por localStorage, mesma origem).
  document.getElementById('openS').addEventListener('click', () => {
    let id;
    try { id = putScriptsHandoff(window.localStorage, { name: 'projeto_SISO', text: document.getElementById('codeS').textContent, source: 'siso-design' }); }
    catch { flash('openS', 'Não foi possível'); return; }
    const url = new URL(`../../../experiments/scripts/index.html?import=${id}`, location.href).href;
    window.open(url, '_blank', 'noopener');   // com noopener, window.open devolve null mesmo quando abre
  });
}
function flash(id, txt) { const b = document.getElementById(id), o = b.textContent; b.textContent = txt; setTimeout(() => b.textContent = o, 1500); }
function loadFromHash() {
  try {
    const d = decodeConfigHash(location.hash);
    if (d) replaceConfig(mergeConfig(serializeConfig(state), d));
  } catch (e) { console.warn('Link inválido', e); }
}

/* ------------------------- configuração: aplicar, arquivo e API ------------------------- */
const PLANT_FIELDS = { domain: 'domain', Ts: 'Ts', pnum: 'num', pden: 'den', pdelay: 'delay', pade: 'pade', fnum: 'fnum', fden: 'fden' };
const REQ_FIELDS = { reqOS: 'os', reqTr: 'tr', reqTs: 'ts', tStep: 'tstep' };
const DEFAULT_CONFIG = serializeConfig(state);
// Substitui o conteúdo do estado mantendo os mesmos objetos (os controles guardam referências).
function replaceConfig(cfg) {
  state.funit = cfg.funit;
  for (const k of ['plant', 'ctrl', 'req', 'dist', 'params']) {
    for (const key of Object.keys(state[k])) delete state[k][key];
    Object.assign(state[k], structuredClone(cfg[k]));
  }
}
function refreshInputs() {
  for (const [id, key] of Object.entries(PLANT_FIELDS)) document.getElementById(id).value = state.plant[key];
  updatePlantVis();
  for (const [id, key] of Object.entries(REQ_FIELDS)) document.getElementById(id).value = state.req[key];
  document.getElementById('dT').value = state.dist.T; document.getElementById('dDt').value = state.dist.dt;
  document.getElementById('funit').value = state.funit;
  syncGainUI();
  renderParams(); syncFamilyUI();
}
function applyConfig(cfg) { replaceConfig(cfg); refreshInputs(); flush(LV_PLANT); }

// Textos dos controles de arquivo compartilhados (assets/js/project-controls.js). A sobreposição
// de idiomas do SISO traduz o DOM; o diálogo de confirmação é traduzido aqui.
const PROJECT_TEXT = {
  projectNew: 'Novo', projectOpen: 'Abrir', projectSave: 'Salvar', projectSaveAs: 'Salvar como',
  projectRecent: 'Arquivos recentes', projectOpenRecent: 'Abrir selecionado', projectRemoveRecent: 'Remover da lista',
  projectRecentPermission: 'Permissão não concedida. O arquivo não foi aberto.',
  projectRecentUnavailable: 'Arquivo indisponível ou movido. Abra-o novamente ou remova-o da lista.',
  projectRecentStorageError: 'Não foi possível acessar a lista de arquivos recentes.',
  projectUnsaved: 'Alterações não salvas.', projectSaved: 'Configuração salva.', projectDownloaded: 'Download da configuração iniciado.',
  projectOpened: 'Configuração aberta.', projectError: 'Não foi possível abrir ou salvar a configuração.',
  projectDiscard: 'Descartar as alterações não salvas?',
  projectRecovery: 'Há uma cópia local de uma sessão anterior. Deseja recuperá-la?', projectRecoverySelect: 'Cópia de sessão',
  projectRecoveryOlder: 'Cópia anterior', projectRecoveryInvalid: 'A cópia local não é válida ou é incompatível. Você pode descartá-la.',
  projectRestore: 'Recuperar sessão', projectDismiss: 'Descartar cópia',
  projectRecovered: 'Sessão recuperada; salve a configuração em arquivo para guardá-la.',
  projectStorageError: 'Não foi possível acessar a recuperação local. Você ainda pode salvar em arquivo.',
};
function projectText(key) {
  const pt = PROJECT_TEXT[key] ?? key, lang = document.documentElement.lang;
  if (key !== 'projectDiscard' || !lang || lang === 'pt-BR') return pt;
  return LEGACY_MESSAGES[pt]?.[lang === 'es' ? 1 : 0] ?? pt;
}
function setupProjects() {
  const snapshot = () => { try { return JSON.stringify(serializeConfig(state)); } catch { return 'invalid:' + JSON.stringify([state.plant, state.ctrl, state.req, state.dist]); } };
  try {
    projects = createProjectControls({
      container: document.getElementById('projectBox'), application: SISO_APPLICATION, filename: 'siso-design.json',
      read: () => serializeConfig(state), restore: (data) => applyConfig(normalizeConfig(data)), validate: validateConfig,
      snapshot, reset: () => applyConfig(DEFAULT_CONFIG), translate: projectText,
    });
    projects.root.querySelectorAll('[data-m]').forEach(el => { el.textContent = projectText(el.dataset.m); });
  } catch (e) { console.warn('Controles de arquivo indisponíveis', e); }
}

/* Resultados no formato da API (unidades SI: s, rad/s; ganhos lineares salvo indicação em dB). */
const finiteOrNull = (x) => (Number.isFinite(x) ? x : null);
function stepChecks(s) {
  const os = Number(state.req.os), trq = Number(state.req.tr), tsq = Number(state.req.ts);
  const tsv = s.tsl === 0 ? 0 : s.tsl, settled = Number.isFinite(tsv) && tsv < s.tf;
  let riseOk;
  if (trq > 0) { riseOk = true; for (let k = 0; k < s.t.length; k++) if (s.t[k] >= trq && s.y[k] < 0.9) { riseOk = false; break; } }
  return {
    settled, settlingTime: settled ? tsv : null,
    overshoot: os > 0 ? s.os <= os : null, riseTime: trq > 0 ? riseOk : null,
    settlingTimeOk: tsq > 0 ? (Number.isFinite(tsv) && tsv <= tsq) : null,
  };
}
function series(arrs, maxPoints) { return decimate(arrs, maxPoints).map(a => a.map(finiteOrNull)); }
function results(opts = {}) {
  const messages = { plant: lastMsgs.plantMsg, controller: lastMsgs.ctrlMsg, disturbances: lastMsgs.distMsg, error: lastMsgs.banner };
  if (!P || !CS || !R || !R.cl) return { ok: false, messages };
  const K = R.K, numK = pscale(CS.num, K), stable = R.unstable.length === 0 && R.marginal.length === 0;
  const tfOut = (num, den) => ({ num: ptrim(num), den: ptrim(den) });
  const out = {
    ok: !lastMsgs.banner && !lastMsgs.ctrlMsg && !lastMsgs.plantMsg.startsWith('Erro'),
    messages,
    domain: P.discrete ? 'discrete' : 'continuous', Ts: P.discrete ? P.Ts : null, delay: P.discrete ? null : P.delay,
    variable: P.v,
    gain: { linear: K, dB: state.ctrl.kdb, sign: state.ctrl.sign },
    plant: { ...tfOut(P.num, P.den), zeros: P.zeros, poles: P.poles },
    sensor: tfOut(P.fnum, P.fden),
    controller: { ...tfOut(numK, CS.den), zeros: CS.zeros, poles: CS.poles },
    openLoop: tfOut(pprod([numK, P.num, P.fnum]), pprod([CS.den, P.den, P.fden])),
    closedLoopPoles: R.cl,
    steadyState: { type: R.ec.type, kp: R.ec.kp, kv: R.ec.kv, ka: R.ec.ka, errors: stable ? { step: R.ec.step, ramp: R.ec.ramp, parabola: R.ec.parabola } : null },
    stability: stable ? 'stable' : (R.unstable.length ? 'unstable' : 'marginal'),
    margins: {
      phaseDeg: finiteOrNull(R.mg.pm.pm), gainCrossover: finiteOrNull(R.mg.pm.w),
      gainDb: finiteOrNull(R.mg.gm.gm), phaseCrossover: finiteOrNull(R.mg.gm.w),
    },
    step: null,
  };
  if (stable && R.step) {
    const s = R.step, c = stepChecks(s);
    out.step = {
      overshootPct: s.os, riseTime90: finiteOrNull(s.t90), settlingTime2pct: c.settlingTime, settled: c.settled,
      finalValue: s.yfin, steadyStateError: 1 - s.yfin, tFinal: s.tf,
      requirements: { overshoot: c.overshoot, riseTime: c.riseTime, settlingTime: c.settlingTimeOk },
    };
  }
  {
    const numK = pscale(CS.num, R.K), g = pidParallel(numK, CS.den, P.discrete, P.Ts);
    out.pid = g.ok ? { form: g.kind, Kp: g.Kp, Ki: g.Ki, Kd: g.Kd, Tf: g.Tf, discrete: g.discrete, Ts: g.Ts } : { form: null, reason: g.reason };
    try { out.scriptsCode = scriptsCode(numK, R.K); } catch { out.scriptsCode = null; }
  }
  if (R.family) {
    const F = R.family, W = F.worst;
    out.family = {
      count: F.count, invalid: F.invalid, unstable: F.unstable,
      worst: { phaseDeg: finiteOrNull(W.pm), gainDb: finiteOrNull(W.gm), phaseAt: W.pmAt, gainAt: W.gmAt, overshootPct: finiteOrNull(W.os), riseTime90: W.t90, settlingTime2pct: W.ts },
      members: F.members.map((m) => ({ values: m.v, stable: m.stable, phaseDeg: finiteOrNull(m.mg.pm.pm), gainDb: finiteOrNull(m.mg.gm.gm),
        overshootPct: m.step ? m.step.os : null, settlingTime2pct: m.step && m.step.tsl < m.step.tf ? m.step.tsl : null, closedLoopPoles: m.cl })),
    };
  }
  if (opts.series) {
    const n = Math.max(10, Math.min(20000, Number(opts.maxPoints) || 2000));
    if (R.step) { const [t, y, u] = series([R.step.t, R.step.y, R.step.u], n); out.stepResponse = { t, y, u }; }
    if (R.dist?.ok) { const [t, y, u, r, du, dy, dm] = series([R.dist.t, R.dist.y, R.dist.u, R.dist.r, R.dist.du, R.dist.dy, R.dist.dm], n); out.disturbanceResponse = { t, y, u, r, du, dy, dm }; }
  }
  return out;
}
function apiSet(patch) { applyConfig(mergeConfig(serializeConfig(state), patch)); return results(); }
// API do aplicativo (mesma origem): window.siso no app ou iframe.contentWindow.siso na página do EEVL.
// Contrato em docs/SISO.md#api. Chamadas inválidas lançam TypeError e não alteram o estado.
const api = Object.freeze({
  version: 1,
  factorTypes: Object.freeze([...FACTOR_TYPES]),
  disturbanceTypes: Object.freeze([...DIST_TYPE_KEYS]),
  disturbanceInputs: Object.freeze([...DIST_INPUTS]),
  getConfig: () => serializeConfig(state),
  setConfig: (patch) => apiSet(patch),
  loadConfig: (cfg) => { applyConfig(normalizeConfig(cfg)); return results(); },
  reset: () => { applyConfig(DEFAULT_CONFIG); return results(); },
  setPlant: (plant) => apiSet({ plant }),
  setController: (ctrl) => apiSet({ ctrl }),
  setGain(k) {
    if (!Number.isFinite(k) || k === 0) throw new TypeError('ganho deve ser número finito e não nulo');
    const kdb = 20 * Math.log10(Math.abs(k)), c = state.ctrl;
    return apiSet({ ctrl: { kdb, sign: k < 0 ? -1 : 1, kmin: Math.min(c.kmin, Math.floor(kdb / 10) * 10), kmax: Math.max(c.kmax, Math.ceil(kdb / 10) * 10) } });
  },
  addFactor: (factor) => apiSet({ ctrl: { rows: [...serializeConfig(state).ctrl.rows, factor] } }),
  removeFactor(index) {
    const rows = serializeConfig(state).ctrl.rows;
    if (!Number.isInteger(index) || index < 0 || index >= rows.length) throw new TypeError('índice de fator inválido');
    rows.splice(index, 1);
    return apiSet({ ctrl: { rows } });
  },
  setRequirements: (req) => apiSet({ req }),
  setDisturbances: (dist) => apiSet({ dist }),
  setParameters: (rows) => apiSet({ params: { rows } }),
  setFamily: (family) => apiSet({ params: { family } }),
  familyModes: Object.freeze([...FAMILY_MODES]),
  getResults: (opts) => results(opts),
});
window.siso = api;

/* ------------------------- início ------------------------- */
loadFromHash();
bindGlobalUI(); bindPlantUI(); bindParamsUI(); bindCtrlUI(); bindReqUI(); bindDistUI(); bindPlotInteraction();
bindExamplesUI(); bindNyquistUI(); bindSplitter();
exampleFromQuery();
setupProjects();
schedule(LV_PLANT);
