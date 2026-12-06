// Function Registry do Script Studio: funções elementares elemento a elemento (trigonométricas, hiperbólicas, logaritmos, arredondamento, rem, hypot, nthroot) e variantes complex*.
// Módulo ESM puro. Formato das entradas e utilitários em fnlib.js; ver o comentário inicial de registry.js.
//
// Divergências deliberadas em relação ao Octave 8.4 / MATLAB (numeração própria deste módulo):
//  1. Real por padrão (seção 6.1): asin/acos (|x| > 1), acosh (x < 1), atanh (|x| > 1), log10 e log2 (x < 0)
//     com argumento real fora do domínio dão `domainError` com sugestão da variante complex*, em vez de complexo.
//     log10(0) = log2(0) = -Inf é permitido. Entrada complexa dá saída complexa (nunca volta a real).
//  2. Ramos de corte: asin e acos de real x > 1 (ou complexo com parte imaginária zero) seguem o MATLAB
//     (o Octave também): asin(2) = 1.5708 - 1.3170i e acos(2) = 0 + 1.3170i (conjugado do resultado "C99").
//     Nos demais casos vale a continuidade de C99/Kahan com zero com sinal: acos(-2) = 3.1416 - 1.3170i,
//     atanh(2) = 0.5493 + 1.5708i, acosh(0) = 0 + 1.5708i, acosh(-2) = 1.3170 + 3.1416i; o sinal do zero
//     imaginário (+0 ou -0) escolhe o lado do corte (atanh(complex(2,-0)) tem parte imaginária -1.5708).
//     O ajuste de MATLAB vale para parte imaginária zero de qualquer sinal (como no Octave).
//  3. Núcleos complexos: asin/acos/acosh seguem as fórmulas de Kahan (raízes de 1±z e z±1, asinh e atan2),
//     atanh usa log1p, tan/tanh evitam cosh² e sinh/cosh de argumento grande. Limites: com |z| acima de
//     ~1e150 asin/acos/acosh podem estourar (a entrada de atanh é tratada à parte) e sinh/cosh/tan perdem
//     precisão relativa só além do que o double representa. Não há tratamento fino de Inf/NaN em tan/sinh/cosh
//     (resultado NaN onde o C99 daria um infinito com sinal).
//  4. rem(x,y): resto com o sinal do dividendo, exato (fmod). rem(x,0) = NaN, rem(x,±Inf) = x, rem(±Inf,y) = NaN.
//     Como o mod do registro e o MATLAB, se y não é inteiro e x/y é inteiro dentro de eps o resultado é 0
//     (rem(0.3,0.1) = 0). Só reais (complexo é badArgument). O zero devolvido é sempre +0.
//  5. atan2 só aceita reais (complexo é badArgument), como o MATLAB. hypot aceita complexos e usa o módulo de
//     cada argumento (o MATLAB só aceita reais); o resultado é sempre real.
//  6. nthroot(x,n): só reais; x negativo exige n inteiro ímpar (senão domainError); n = 0 é badArgument;
//     n negativo dá 1/nthroot(x,|n|); n inteiro positivo recebe um passo de correção de Newton, de modo que
//     nthroot(27,3) = 3 e nthroot(-8,3) = -2 exatamente. n deve ser escalar ou ter forma compatível (broadcasting).
//  7. [f,e] = log2(x): mantissa f com |f| em [0.5,1) e expoente inteiro e, x = f·2^e; log2(0) dá f = 0, e = 0
//     e Inf/NaN dão f = x, e = 0. Só real (complexo com duas saídas é badArgument).
//  8. sign(-0) e sign(NaN): sign(-0) = -0 (igual a 0) e sign(NaN) = NaN. sign complexo é z/abs(z), 0 em 0.
//     fix(-0.5) devolve -0 (indistinguível de 0 na exibição).
//  9. Texto vira códigos de caractere (tan('a') = tan(97)); lógicos viram double.

import {
  numeric, build, bad, unary, domain, zip, entry, csqrt, clog, EPS,
} from './fnlib.js';

const LN2 = Math.LN2;
const LOG10E = Math.LOG10E;
const LOG2E = Math.LOG2E;
const HALF_PI = Math.PI / 2;

const t1 = { re: 0, im: 0 }; // temporários dos núcleos (nunca vazam)
const t2 = { re: 0, im: 0 };

// ---- sinh/cosh estáveis para |a| grande ---------------------------------------------------------

/** sinh(a) sem estouro prematuro (Math.sinh estoura em ~710.47; aqui só estoura onde o resultado já não cabe). */
const sinhS = (a) => (Math.abs(a) > 709 ? Math.sign(a) * Math.exp(Math.abs(a) - LN2) : Math.sinh(a));
const coshS = (a) => (Math.abs(a) > 709 ? Math.exp(Math.abs(a) - LN2) : Math.cosh(a));

// ---- núcleos complexos --------------------------------------------------------------------------

function csinh(a, b, out) {
  const s = Math.sin(b), c = Math.cos(b);
  out.re = c === 0 ? 0 * Math.sign(a) : sinhS(a) * c;
  out.im = s === 0 ? s * Math.sign(coshS(a)) : coshS(a) * s;
}

function ccosh(a, b, out) {
  const s = Math.sin(b), c = Math.cos(b);
  out.re = c === 0 ? 0 : coshS(a) * c;
  out.im = s === 0 ? s * Math.sign(a) : sinhS(a) * s;
}

function ctan(a, b, out) {
  if (b === Infinity || b === -Infinity) { out.re = 0; out.im = b > 0 ? 1 : -1; return; }
  if (!Number.isFinite(a) || Number.isNaN(b)) { out.re = NaN; out.im = NaN; return; }
  // tan(x+iy) = [t(1-th²) + i·th(1+t²)] / (1 + t²th²), t = tan x, th = tanh y; 1-th² = 1/cosh²y.
  const t = Math.tan(a);
  const th = Math.tanh(b);
  const ch = coshS(b);
  const sech2 = 1 / (ch * ch);
  const t2sq = t * t;
  const den = 1 + t2sq * th * th;
  out.re = (t * sech2) / den;
  out.im = (th * (1 + t2sq)) / den;
}

function ctanh(a, b, out) {
  // tanh(a+ib) = -i·tan(-b + i·a)
  ctan(-b, a, t1);
  out.re = t1.im;
  out.im = -t1.re;
}

/** asin "C99" (Kahan): contínua conforme o sinal do zero imaginário; sem o ajuste do MATLAB para x > 1. */
function casinCore(x, y, out) {
  csqrt(1 - x, -y, t1);
  csqrt(1 + x, y, t2);
  const d = t1.re * t2.re - t1.im * t2.im; // Re(√(1-z)·√(1+z)) >= 0
  out.re = Math.atan2(x, d);
  out.im = Math.asinh(t1.re * t2.im - t1.im * t2.re);
}

function cacosCore(x, y, out) {
  csqrt(1 - x, -y, t1);
  csqrt(1 + x, y, t2);
  out.re = 2 * Math.atan2(t1.re, t2.re);
  out.im = Math.asinh(t2.re * t1.im - t2.im * t1.re);
}

function casin(x, y, out) {
  casinCore(x, y, out);
  if (y === 0 && x > 1) out.im = -Math.abs(out.im); // convenção do MATLAB para y = +0 e y = -0 (conjugado do C99 em +0)
}

function cacos(x, y, out) {
  cacosCore(x, y, out);
  if (y === 0 && x > 1) out.im = Math.abs(out.im);
}

function casinh(a, b, out) {
  // asinh(z) = -i·asin(i·z), com i·z = (-b, a)
  casinCore(-b, a, out);
  const p = out.re;
  out.re = out.im;
  out.im = -p;
}

function cacosh(x, y, out) {
  // Kahan: acosh z = asinh(Re(conj(√(z-1))·√(z+1))) + 2i·atan2(Im √(z-1), Re √(z+1))
  csqrt(x - 1, y, t1);
  csqrt(x + 1, y, t2);
  out.re = Math.asinh(t1.re * t2.re + t1.im * t2.im);
  out.im = 2 * Math.atan2(t1.im, t2.re);
}

function catanh(x, y, out) {
  if (x < 0) {
    // atanh é ímpar (também nos cortes, com zero com sinal): calcular com Re z ≥ 0 evita o cancelamento de
    // log1p(4x/d) perto de x = -1, onde 4x/d ≈ -1.
    catanh(-x, -y, out);
    out.re = -out.re; out.im = -out.im;
    return;
  }
  const h = Math.hypot(x, y);
  if (h > 1e150 && Number.isFinite(h)) {
    out.re = (x / h) / h;
    out.im = y < 0 || Object.is(y, -0) ? -HALF_PI : HALF_PI;
    return;
  }
  const d = (1 - x) * (1 - x) + y * y;
  out.re = 0.25 * Math.log1p((4 * x) / d);
  out.im = 0.5 * Math.atan2(2 * y, (1 - x) * (1 + x) - y * y);
}

/** log numa base: parte real = log_b|z| (exata em potências quando |z| está longe de 1). */
function clogBase(a, b, out, scale, direct) {
  const h = Math.hypot(a, b);
  if (h > 0.7 && h < 1.4) { clog(a, b, out); out.re *= scale; } else out.re = direct(h);
  out.im = Math.atan2(b, a) * scale;
}

const clog10 = (a, b, out) => clogBase(a, b, out, LOG10E, Math.log10);
const clog2 = (a, b, out) => clogBase(a, b, out, LOG2E, Math.log2);

// ---- núcleos reais ------------------------------------------------------------------------------

const outside = (x, lo, hi) => x < lo || x > hi;
const asinReal = (x, idx) => (outside(x, -1, 1) ? domain('asin de valor com módulo maior que 1', 'complexasin(x)')(x, idx) : Math.asin(x));
const acosReal = (x, idx) => (outside(x, -1, 1) ? domain('acos de valor com módulo maior que 1', 'complexacos(x)')(x, idx) : Math.acos(x));
const acoshReal = (x, idx) => (x < 1 ? domain('acosh de valor menor que 1', 'complexacosh(x)')(x, idx) : Math.acosh(x));
const atanhReal = (x, idx) => (outside(x, -1, 1) ? domain('atanh de valor com módulo maior que 1', 'complexatanh(x)')(x, idx) : Math.atanh(x));
const log10Real = (x, idx) => (x < 0 ? domain('Logaritmo de número negativo', 'complexlog10(x)')(x, idx) : Math.log10(x));
const log2Real = (x, idx) => (x < 0 ? domain('Logaritmo de número negativo', 'complexlog2(x)')(x, idx) : Math.log2(x));

const csign = (a, b, out) => {
  const h = Math.hypot(a, b);
  if (h === 0) { out.re = 0; out.im = 0; } else { out.re = a / h; out.im = b / h; }
};

const SPECS = {
  tan: { real: Math.tan, cplx: ctan },
  asin: { real: asinReal, cplx: casin },
  acos: { real: acosReal, cplx: cacos },
  atan: { real: Math.atan, cplx: (a, b, out) => { // atan(z) = -i·atanh(i·z)
    catanh(-b, a, out);
    const p = out.re;
    out.re = out.im;
    out.im = -p;
  } },
  sinh: { real: Math.sinh, cplx: csinh },
  cosh: { real: Math.cosh, cplx: ccosh },
  tanh: { real: Math.tanh, cplx: ctanh },
  asinh: { real: Math.asinh, cplx: casinh },
  acosh: { real: acoshReal, cplx: cacosh },
  atanh: { real: atanhReal, cplx: catanh },
  log10: { real: log10Real, cplx: clog10 },
  log2: { real: log2Real, cplx: clog2 },
  complexasin: { forceComplex: true, cplx: casin },
  complexacos: { forceComplex: true, cplx: cacos },
  complexacosh: { forceComplex: true, cplx: cacosh },
  complexatanh: { forceComplex: true, cplx: catanh },
  complexlog10: { forceComplex: true, cplx: clog10 },
  complexlog2: { forceComplex: true, cplx: clog2 },
  floor: { real: Math.floor, cplx: (a, b, out) => { out.re = Math.floor(a); out.im = Math.floor(b); } },
  ceil: { real: Math.ceil, cplx: (a, b, out) => { out.re = Math.ceil(a); out.im = Math.ceil(b); } },
  fix: { real: Math.trunc, cplx: (a, b, out) => { out.re = Math.trunc(a); out.im = Math.trunc(b); } },
  sign: { real: Math.sign, cplx: csign },
};

const elementary = (name) => (args) => [unary(name, args[0], SPECS[name])];

// ---- log2 com duas saídas -----------------------------------------------------------------------

function frexp(x) {
  if (x === 0 || !Number.isFinite(x)) return [x, 0];
  let v = x;
  let adj = 0;
  if (Math.abs(v) < 2.2250738585072014e-308) { v *= 2 ** 54; adj = -54; }
  let e = Math.floor(Math.log2(Math.abs(v))) + 1;
  let f = v * 2 ** -e;
  while (Math.abs(f) >= 1) { f /= 2; e++; }
  while (Math.abs(f) < 0.5) { f *= 2; e--; }
  return [f, e + adj];
}

function log2Fn(args, nargout) {
  if (nargout < 2) return [unary('log2', args[0], SPECS.log2)];
  const M = numeric(args[0], 'log2');
  if (M.im) return bad('log2', '[f,e] = log2(x) só é definida para argumentos reais.');
  const n = M.rows * M.cols;
  const f = new Float64Array(n);
  const e = new Float64Array(n);
  for (let k = 0; k < n; k++) { const r = frexp(M.re[k]); f[k] = r[0]; e[k] = r[1]; }
  return [build(M.rows, M.cols, f), build(M.rows, M.cols, e)];
}

// ---- duas entradas ------------------------------------------------------------------------------

function remScalar(x, y) {
  if (Number.isNaN(x) || Number.isNaN(y) || y === 0 || !Number.isFinite(x)) return NaN;
  if (!Number.isFinite(y)) return x;
  if (!Number.isInteger(y)) {
    const q = x / y;
    const nq = Math.round(q);
    if (nq !== 0 && Math.abs((q - nq) / nq) < EPS) return 0;
  }
  const r = x % y;
  return r === 0 ? 0 : r;
}

function real2(name, kernel) {
  return (args) => {
    const [a, b] = args;
    if (typeof a === 'number' && typeof b === 'number') return [kernel(a, b)];
    const A = numeric(a, name);
    const B = numeric(b, name);
    if (A.im || B.im) return bad(name, 'não é definida para argumentos complexos.');
    return [zip(A, B, name, false, (ka, kb, k, out) => { out.re[k] = kernel(A.re[ka], B.re[kb]); })];
  };
}

// idivide: divisão inteira exata de inteiros (double com valores inteiros). Usa o resto de `%` (exato em JS) para não
// perder precisão perto de 2^53: (a - r) / b é o quociente truncado, sempre representável.
const IDIVIDE_OPTS = ['fix', 'floor', 'ceil', 'round'];

function idivideScalar(a, b, opt) {
  if (!Number.isInteger(a) || !Number.isInteger(b)) {
    return bad('idivide', 'os dois argumentos devem ser números inteiros (sem NaN, Inf nem frações).');
  }
  if (b === 0) return bad('idivide', 'divisão por zero (o quociente inteiro não existe; não há saturação como nos tipos inteiros do MATLAB).');
  const r = a % b;
  const q = (a - r) / b; // fix
  let out = q;
  if (r !== 0) {
    const neg = (a < 0) !== (b < 0); // quociente exato negativo
    if (opt === 'floor') out = neg ? q - 1 : q;
    else if (opt === 'ceil') out = neg ? q : q + 1;
    else if (opt === 'round' && 2 * Math.abs(r) >= Math.abs(b)) out = neg ? q - 1 : q + 1;
  }
  return out === 0 ? 0 : out;
}

function idivideFn(args) {
  let opt = 'fix';
  if (args.length === 3) {
    if (typeof args[2] !== 'string' || !IDIVIDE_OPTS.includes(args[2])) {
      return bad('idivide', "a opção deve ser 'fix', 'floor', 'ceil' ou 'round'.");
    }
    opt = args[2];
  }
  const [a, b] = args;
  if (typeof a === 'number' && typeof b === 'number') return [idivideScalar(a, b, opt)];
  const A = numeric(a, 'idivide');
  const B = numeric(b, 'idivide');
  if (A.im || B.im) return bad('idivide', 'não é definida para argumentos complexos.');
  return [zip(A, B, 'idivide', false, (ka, kb, k, out) => { out.re[k] = idivideScalar(A.re[ka], B.re[kb], opt); })];
}

function hypotFn(args) {
  const [a, b] = args;
  if (typeof a === 'number' && typeof b === 'number') return [Math.hypot(a, b)];
  const A = numeric(a, 'hypot');
  const B = numeric(b, 'hypot');
  const ma = (k) => (A.im ? Math.hypot(A.re[k], A.im[k]) : A.re[k]);
  const mb = (k) => (B.im ? Math.hypot(B.re[k], B.im[k]) : B.re[k]);
  return [zip(A, B, 'hypot', false, (ka, kb, k, out) => { out.re[k] = Math.hypot(ma(ka), mb(kb)); })];
}

function nthrootScalar(x, n, idx) {
  if (Number.isNaN(x) || Number.isNaN(n)) return NaN;
  if (n === 0) return bad('nthroot', 'o índice n não pode ser zero.');
  const oddInt = Number.isInteger(n) && Math.abs(n % 2) === 1;
  if (x < 0 && !oddInt) {
    return domain('Raiz de índice par ou não inteiro de número negativo', 'complexpower(x, 1/n)')(x, idx);
  }
  const m = Math.abs(n);
  const ax = Math.abs(x);
  let y = Math.pow(ax, 1 / m);
  if (Number.isInteger(m) && Number.isFinite(y) && y !== 0 && m > 1) {
    const d = Math.pow(y, m - 1);
    const c = (ax / d - y) / m;
    if (Number.isFinite(c)) y += c;
  }
  if (x < 0) y = -y;
  return n < 0 ? 1 / y : y;
}

function nthroot(args) {
  const [a, b] = args;
  if (typeof a === 'number' && typeof b === 'number') return [nthrootScalar(a, b, 0)];
  const A = numeric(a, 'nthroot');
  const B = numeric(b, 'nthroot');
  if (A.im || B.im) return bad('nthroot', 'não é definida para argumentos complexos.');
  const single = A.rows * A.cols === 1 && B.rows * B.cols === 1;
  return [zip(A, B, 'nthroot', false, (ka, kb, k, out) => { out.re[k] = nthrootScalar(A.re[ka], B.re[kb], single ? 0 : k + 1); })];
}

// ---- tabela -------------------------------------------------------------------------------------

const E = [];
const add = (e) => E.push(entry(e));
const mk = (name, extra) => add({ name, fn: elementary(name), ...extra });

mk('tan', { doc: 'Tangente (radianos).', example: 'tan(pi/4)' });
mk('asin', { retClass: 'realToReal', doc: 'Arco seno. Real com |x| > 1 é erro (use complexasin); complexo dá complexo.', example: 'asin(1)' });
mk('acos', { retClass: 'realToReal', doc: 'Arco cosseno. Real com |x| > 1 é erro (use complexacos); complexo dá complexo.', example: 'acos(0)' });
mk('atan', { doc: 'Arco tangente, em (-π/2, π/2).', example: 'atan(1)' });
add({
  name: 'atan2', fn: real2('atan2', Math.atan2), minIn: 2, maxIn: 2, onComplex: 'error',
  doc: 'Arco tangente de quatro quadrantes atan2(Y, X), em [-π, π], com broadcasting. Só reais.', example: 'atan2(1, -1)',
});
mk('sinh', { doc: 'Seno hiperbólico.', example: 'sinh(1)' });
mk('cosh', { doc: 'Cosseno hiperbólico.', example: 'cosh(1)' });
mk('tanh', { doc: 'Tangente hiperbólica.', example: 'tanh(1)' });
mk('asinh', { doc: 'Arco seno hiperbólico.', example: 'asinh(1)' });
mk('acosh', { retClass: 'realToReal', doc: 'Arco cosseno hiperbólico. Real menor que 1 é erro (use complexacosh).', example: 'acosh(2)' });
mk('atanh', { retClass: 'realToReal', doc: 'Arco tangente hiperbólica. Real com |x| > 1 é erro (use complexatanh); atanh(1) = Inf.', example: 'atanh(0.5)' });
mk('log10', { retClass: 'realToReal', doc: 'Logaritmo decimal. Real negativo é erro (use complexlog10); log10(0) = -Inf.', example: 'log10(1000)' });
add({
  name: 'log2', fn: log2Fn, maxOut: 2, retClass: 'realToReal',
  doc: 'Logaritmo na base 2. Real negativo é erro (use complexlog2). [f,e] = log2(x) dá x = f·2^e com |f| em [0.5, 1).',
  example: '[f, e] = log2(8)',
});
mk('complexasin', { retClass: 'complexVariant', onComplex: 'complex', doc: 'Arco seno com resultado sempre complexo (asin de 2 dá 1.5708 - 1.3170i).', example: 'complexasin(2)' });
mk('complexacos', { retClass: 'complexVariant', onComplex: 'complex', doc: 'Arco cosseno com resultado sempre complexo.', example: 'complexacos(2)' });
mk('complexacosh', { retClass: 'complexVariant', onComplex: 'complex', doc: 'Arco cosseno hiperbólico com resultado sempre complexo.', example: 'complexacosh(0)' });
mk('complexatanh', { retClass: 'complexVariant', onComplex: 'complex', doc: 'Arco tangente hiperbólica com resultado sempre complexo.', example: 'complexatanh(2)' });
mk('complexlog10', { retClass: 'complexVariant', onComplex: 'complex', doc: 'Logaritmo decimal com resultado sempre complexo.', example: 'complexlog10(-100)' });
mk('complexlog2', { retClass: 'complexVariant', onComplex: 'complex', doc: 'Logaritmo na base 2 com resultado sempre complexo.', example: 'complexlog2(-8)' });
mk('floor', { doc: 'Arredonda em direção a -Inf (complexo: parte real e imaginária separadamente).', example: 'floor(-2.5)' });
mk('ceil', { doc: 'Arredonda em direção a +Inf (complexo: parte real e imaginária separadamente).', example: 'ceil(-2.5)' });
mk('fix', { doc: 'Arredonda em direção a zero (complexo: parte real e imaginária separadamente).', example: 'fix(-2.5)' });
mk('sign', { doc: 'Sinal: -1, 0 ou 1; para complexo, z./abs(z) (0 em 0).', example: 'sign(-3)' });
add({
  name: 'rem', fn: real2('rem', remScalar), minIn: 2, maxIn: 2, onComplex: 'error',
  doc: 'Resto da divisão com o sinal do dividendo; rem(x, 0) = NaN. Compare mod (sinal do divisor).', example: 'rem(-7, 3)',
});
add({
  name: 'idivide', fn: idivideFn, minIn: 2, maxIn: 3, onComplex: 'error',
  doc: "Divisão inteira de inteiros: idivide(a, b, opt), opt = 'fix' (padrão, para zero), 'floor', 'ceil' ou 'round' (metades se afastam de zero), com broadcasting. a e b devem ser inteiros; b = 0 é erro.",
  example: "idivide(7, 2, 'floor')",
});
add({
  name: 'hypot', fn: hypotFn, minIn: 2, maxIn: 2, onComplex: 'real',
  doc: 'Hipotenusa sqrt(a^2 + b^2) sem estouro intermediário; complexos entram pelo módulo. Sempre real.', example: 'hypot(3, 4)',
});
add({
  name: 'nthroot', fn: nthroot, minIn: 2, maxIn: 2, retClass: 'realToReal', onComplex: 'error',
  doc: 'Raiz n-ésima real. x negativo exige n inteiro ímpar (nthroot(-8, 3) = -2); senão é erro.', example: 'nthroot(27, 3)',
});

export const ENTRIES = E;
