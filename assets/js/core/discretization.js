// Conversões de modelos TF/SS. Não altera a API c2d(A,B,T) do core/control.js.
// ZOH reutiliza c2d/d2c; Tustin é a realização já usada pelo EEVL Scripts.
// Euler direto: s=(z-1)/T. Prewarp: s=alpha*(z-1)/(z+1), alpha=w/tan(w*T/2).
// Matched (SISO): z=exp(s*T), zeros no infinito em -1 exceto um, ganho em DC
// (limite de baixa frequência quando há integradores/zeros na origem).
import { c2d, d2c, tf2ss, ss2tf } from './control.js';
import { tf, ss } from './models.js';
import { tf2zpk, zpk2tf } from './analysis.js';
import { eye, mmul, madd, mscale, msolve } from './matrix.js';
import { mul, div } from './complex.js';

const METHODS = ['zoh', 'tustin', 'bilinear', 'prewarp', 'matched', 'euler', 'impulse'];
const ORIGIN_TOL = 1e-10;

/** Valida também argumentos opcionais: frequência só existe em prewarp, 0<w<pi/T. */
export function conversionMethod(method = 'zoh', w, T) {
  if (!METHODS.includes(method)) throw new RangeError('Método de conversão inválido.');
  if (!(typeof T === 'number' && Number.isFinite(T) && T > 0)) throw new RangeError('Ts deve ser positivo e finito.');
  if (method === 'prewarp') {
    if (!(typeof w === 'number' && Number.isFinite(w) && w > 0 && w < Math.PI / T)) {
      throw new RangeError('Prewarp exige frequência finita em rad/s entre 0 e pi/Ts.');
    }
  } else if (w !== undefined) throw new RangeError('A frequência adicional só é aceita com prewarp.');
  return method === 'bilinear' ? 'tustin' : method;
}

function model(sys) {
  if (!sys || typeof sys !== 'object') throw new TypeError('Modelo deve ser TF ou SS.');
  return sys.A === undefined ? tf(sys.num, sys.den, sys.dt ?? 0)
    : ss(sys.A, sys.B, sys.C, sys.D, sys.dt ?? 0);
}

function asSS(s) {
  if (s.A !== undefined) return s;
  const c = tf2ss(s.num, s.den);
  return { A: c.A, B: c.B, C: c.C, D: [[c.D]] };
}

function asTF(s) {
  if (s.A === undefined) return s;
  if (s.D.length !== 1 || s.D[0].length !== 1) throw new RangeError('Matched exige sistema SISO.');
  return s.A.length ? ss2tf(s.A, s.B, s.C, s.D) : { num: [s.D[0][0]], den: [1] };
}

function result(c, isTF, T) {
  if (!isTF) return ss(c.A, c.B, c.C, c.D, T);
  const t = c.A.length ? ss2tf(c.A, c.B, c.C, c.D) : { num: [c.D[0][0]], den: [1] };
  return tf(t.num, t.den, T);
}

function matchedResult(t, isTF, T) {
  return isTF ? tf(t.num, t.den, T) : result(asSS(t), false, T);
}

const warpStep = (T, w) => {
  const x = w * T / 2;
  return T * (x === 0 ? 1 : Math.tan(x) / x);
};

// Coeficiente de (x-x0)^r na expansão local de k*prod(x-z)/prod(x-p).
// Fatores na origem são removidos antes do produto, evitando 0/0 em integradores.
function lowFrequency(z, p, k, x0) {
  let r = 0;
  let v = { re: k, im: 0 };
  for (const [roots, sign] of [[z, 1], [p, -1]]) for (const [re, im] of roots) {
    const delta = { re: x0 - re, im: -im };
    if (Math.hypot(delta.re, delta.im) < ORIGIN_TOL) r += sign;
    else v = sign > 0 ? mul(v, delta) : div(v, delta);
  }
  return { r, v };
}

function matched(s, T, inverse) {
  const t = asTF(s);
  if (t.num.length > t.den.length) throw new RangeError('Matched exige sistema próprio.');
  const { z, p, k } = tf2zpk(t.num, t.den);
  if (k === 0) return { num: [0], den: [1] };
  const map = ([re, im]) => {
    if (inverse) {
      // Logaritmo principal: não escolhe arbitrariamente uma realização real
      // de raízes no eixo real não positivo (nem tenta recuperar atrasos).
      if (Math.hypot(re, im) === 0 || (re <= 0 && Math.abs(im) < ORIGIN_TOL)) {
        throw new RangeError('Matched inverso não aceita polos ou zeros reais não positivos.');
      }
      return [Math.log(Math.hypot(re, im)) / T, Math.atan2(im, re) / T];
    }
    const a = Math.exp(re * T);
    if (!Number.isFinite(a) || a === 0) throw new RangeError('Matched produziu polos ou zeros fora do intervalo numérico.');
    return [a * Math.cos(im * T), a * Math.sin(im * T)];
  };
  const pm = p.map(map);
  // Zeros em -1 representam zeros no infinito na conversão matched inversa.
  const zm = (inverse ? z.filter(([re, im]) => Math.hypot(re + 1, im) >= ORIGIN_TOL) : z).map(map);
  if (!inverse) for (let i = 0; i < p.length - z.length - 1; i++) zm.push([-1, 0]);
  const a = lowFrequency(z, p, k, inverse ? 1 : 0);
  const b = lowFrequency(zm, pm, 1, inverse ? 0 : 1);
  if (a.r !== b.r) throw new RangeError('Matched perdeu a multiplicidade em DC (aliasing ou condicionamento).');
  const ratio = div(a.v, b.v);
  const gain = ratio.re * T ** (inverse ? a.r : -a.r);
  if (!Number.isFinite(gain) || Math.abs(ratio.im) > 1e-8 * Math.max(1, Math.abs(ratio.re))) {
    throw new RangeError('Matched não produziu ganho real finito.');
  }
  return zpk2tf(zm, pm, gain);
}

/** Modelo contínuo TF/SS -> discreto, preservando a representação; matched só SISO. */
function c2dRational(sys, T, method = 'zoh', w) {
  method = conversionMethod(method, w, T);
  const s = model(sys);
  if (s.dt > 0) throw new RangeError('O modelo deve ser contínuo.');
  const isTF = s.A === undefined;
  if (method === 'matched') return matchedResult(matched(s, T, false), isTF, T);
  const c = asSS(s);
  const { A, B, C, D } = c;
  const n = A.length;
  if (method === 'impulse') {
    if (D.some(row => row.some(value => value !== 0))) throw new RangeError('Impulse exige sistema estritamente próprio (D = 0).');
    if (n === 0) return result(c, isTF, T);
    const { Ad } = c2d(A, B, T);
    return result({ A: Ad, B: mscale(mmul(Ad, B), T), C, D: mscale(mmul(C, B), T) }, isTF, T);
  }
  if (n === 0) return result(c, isTF, T);
  if (method === 'zoh') {
    const { Ad, Bd } = c2d(A, B, T);
    return result({ A: Ad, B: Bd, C, D }, isTF, T);
  }
  if (method === 'euler') return result({ A: madd(eye(n), mscale(A, T)), B: mscale(B, T), C, D }, isTF, T);
  const h = method === 'prewarp' ? warpStep(T, w) : T;
  const half = mscale(A, h / 2);
  let P;
  try { P = msolve(madd(eye(n), half, -1), eye(n)); }
  catch (e) {
    if (e?.code === 'SINGULAR_MATRIX') throw new RangeError('I - A·h/2 singular: Tustin/prewarp não se aplica.');
    throw e;
  }
  const PB = mmul(P, B);
  return result({ A: mmul(madd(eye(n), half), P), B: mscale(PB, h), C: mmul(C, P), D: madd(D, mscale(mmul(C, PB), h / 2)) }, isTF, T);
}

/** Inversa por logaritmo principal em zoh/matched; Euler/Tustin/prewarp algébricos. */
function d2cRational(sys, method = 'zoh', w) {
  const s = model(sys);
  const T = s.dt;
  method = conversionMethod(method, w, T);
  if (method === 'impulse') throw new RangeError('Impulse só é suportado na conversão contínua para discreta.');
  const isTF = s.A === undefined;
  if (method === 'matched') return matchedResult(matched(s, T, true), isTF, 0);
  const c = asSS(s);
  const { A, B, C, D } = c;
  if (!A.length) return result(c, isTF, 0);
  if (method === 'euler') return result({ A: mscale(madd(A, eye(A.length), -1), 1 / T), B: mscale(B, 1 / T), C, D }, isTF, 0);
  const h = method === 'prewarp' ? warpStep(T, w) : T;
  return result(d2c({ ...c, dt: h }, method === 'prewarp' ? 'tustin' : method), isTF, 0);
}

/* ------------------------- atraso de entrada ------------------------- */
// sys.inputDelay (opcional, comum a todas as entradas): contínuo em segundos; discreto em número inteiro de
// amostras. c2d: τ = d·T + f. Com f = 0 (τ múltiplo de T, tolerância relativa 1e-9) o atraso vira d amostras
// em qualquer método. Com 0 < f < T só 'zoh' é exato (modificação do ZOH, Franklin–Powell): a entrada
// atrasada de d amostras w[k] = u[k−d] satisfaz x[k+1] = Φx[k] + Γ1·w[k−1] + Γ0·w[k], y[k] = Cx[k] + D·w[k−1],
// com Φ = e^{AT}, Γ0 = ∫₀^{T−f} e^{As}ds·B, Γ1 = e^{A(T−f)}∫₀^{f} e^{As}ds·B; o estado aumentado
// [x; w[k−1]] dá A' = [Φ Γ1; 0 0], B' = [Γ0; I], C' = [C D], D' = 0, com atraso inteiro d.
// d2c: d amostras viram d·T segundos em qualquer método (a parte racional segue o método).

function delayOf(sys) {
  const d = sys.inputDelay;
  if (d === undefined || d === 0) return 0;
  if (typeof d !== 'number' || !Number.isFinite(d) || d < 0) throw new RangeError('inputDelay deve ser finito e ≥ 0.');
  return d;
}
const rational = (sys) => { const { inputDelay, ...rest } = sys; return rest; };

/** Contínuo → discreto, com atraso de entrada opcional (ver acima). */
export function c2dModel(sys, T, method = 'zoh', w) {
  const tau = delayOf(sys);
  const r = c2dRational(rational(sys), T, method, w);
  if (tau === 0) return r;
  const ratio = tau / T, d = Math.round(ratio);
  if (Math.abs(ratio - d) <= 1e-9 * Math.max(1, ratio)) return { ...r, inputDelay: d };
  if (conversionMethod(method, w, T) !== 'zoh') throw new RangeError("Atraso que não é múltiplo de Ts só é suportado com o método 'zoh'.");
  const dI = Math.floor(ratio), f = tau - dI * T;
  const s = model(rational(sys));
  const c = asSS(s);
  const { A, B, C, D } = c;
  const n = A.length, m = D[0].length, p = D.length;
  let Phi = [], G0 = [], G1 = [];
  if (n > 0) {
    const a = c2d(A, B, T - f), b = c2d(A, B, f), full = c2d(A, B, T);
    Phi = full.Ad; G0 = a.Bd; G1 = mmul(a.Ad, b.Bd);
  }
  const N = n + m;
  const Aa = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => (i < n ? (j < n ? Phi[i][j] : G1[i][j - n]) : 0)));
  const Ba = Array.from({ length: N }, (_, i) => Array.from({ length: m }, (_, j) => (i < n ? G0[i][j] : (i - n === j ? 1 : 0))));
  const Da = Array.from({ length: p }, () => new Array(m).fill(0));
  const Ca = Array.from({ length: p }, (_, i) => (n === 0 ? D[i].slice() : [...C[i], ...D[i]]));
  const out = result({ A: Aa, B: Ba, C: Ca, D: Da }, s.A === undefined, T);
  // O polo do estado aumentado está exatamente em z = 0; ss2tf deixa um resíduo de arredondamento no coeficiente final.
  if (out.den) {
    const mx = Math.max(...out.den.map(Math.abs));
    const den = out.den.map((v) => (Math.abs(v) <= 1e-14 * mx ? 0 : v));
    return { ...tf(out.num, den, T), inputDelay: dI };
  }
  return { ...out, inputDelay: dI };
}

/** Discreto → contínuo; d amostras de atraso viram d·Ts segundos. */
export function d2cModel(sys, method = 'zoh', w) {
  const d = delayOf(sys);
  const r = d2cRational(rational(sys), method, w);
  if (d === 0) return r;
  if (!Number.isInteger(d)) throw new RangeError('inputDelay discreto deve ser um número inteiro de amostras.');
  return { ...r, inputDelay: d * sys.dt };
}

/** Reamostragem via modelo contínuo intermediário com o MESMO método nas duas etapas. */
export function d2dModel(sys, T, method = 'zoh', w) {
  const s = model(sys);
  conversionMethod(method, w, s.dt);
  conversionMethod(method, w, T);
  if (method === 'impulse') throw new RangeError('Impulse só é suportado na conversão contínua para discreta.');
  const d = delayOf(sys);
  if (s.dt === T) return d ? { ...s, inputDelay: d } : s;
  return c2dModel(d2cModel(d ? { ...s, inputDelay: d } : s, method, w), T, method, w);
}
