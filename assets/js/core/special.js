/** Real special functions, Gaussian probabilities, gamma/beta functions and combinatorics (pure ESM, no dependencies). */

/** Complementary error function, rational Chebyshev approximation of Cody (1969). */
export function erfc(x) {
  if (typeof x !== 'number' || Number.isNaN(x)) throw new TypeError('x deve ser um número.');
  if (x === Infinity) return 0;
  if (x === -Infinity) return 2;
  if (x < 0) return 2 - erfc(-x);
  if (x === 0) return 1;
  if (x > 27) return 0;
  if (x < 0.46875) {
    const a = [3.1611237438705656e0,1.13864154151050156e2,3.77485237685302021e2,3.20937758913846947e3,1.85777706184603153e-1];
    const b = [2.36012909523441209e1,2.44024637934444173e2,1.28261652607737228e3,2.84423683343917062e3];
    const y=x*x, xnum=(((a[4]*y+a[0])*y+a[1])*y+a[2])*y+a[3], xden=(((y+b[0])*y+b[1])*y+b[2])*y+b[3];
    return 1-(x*xnum)/xden;
  }
  if (x <= 4) {
    const c=[5.64188496988670089e-1,8.88314979438837594e0,6.61191906371416295e1,2.98635138197400131e2,8.81952221241769090e2,1.71204761263407058e3,2.05107837782607147e3,1.23033935479799725e3,2.15311535474403846e-8];
    const d=[1.57449261107098347e1,1.17693950891312499e2,5.37181101862009858e2,1.62138957456669019e3,3.29079923573345963e3,4.36261909014324716e3,3.43936767414372164e3,1.23033935480374942e3];
    let xnum=c[8]*x, xden=x;
    for(let i=0;i<7;i++){xnum=(xnum+c[i])*x;xden=(xden+d[i])*x;}
    const res=(xnum+c[7])/(xden+d[7]), ysq=Math.trunc(x*16)/16, del=(x-ysq)*(x+ysq);
    return Math.exp(-ysq*ysq)*Math.exp(-del)*res;
  }
  const p=[3.05326634961232344e-1,3.60344899949804439e-1,1.25781726111229246e-1,1.60837851487422766e-2,6.58749161529837803e-4,1.63153871373020978e-2];
  const q=[2.56852019228982232e0,1.87295284992346047e0,5.27905102951428412e-1,6.05183413124413191e-2,2.33520497626869185e-3];
  const y=1/(x*x); let xnum=p[5]*y, xden=y;
  for(let i=0;i<4;i++){xnum=(xnum+p[i])*y;xden=(xden+q[i])*y;}
  const res=(y*(xnum+p[4]))/(xden+q[4]), corr=(1/Math.sqrt(Math.PI)-res)/x;
  const ysq=Math.trunc(x*16)/16, del=(x-ysq)*(x+ysq);
  return Math.exp(-ysq*ysq)*Math.exp(-del)*corr;
}

/** Error function for real x. */
export function erf(x) {
  if (typeof x !== 'number' || Number.isNaN(x)) throw new TypeError('x deve ser um número.');
  if(Object.is(x,-0))return -0;
  if(Math.abs(x)<0.5){let term=x,sum=x;for(let n=0;n<100;n++){term*=-(x*x)*(2*n+1)/((n+1)*(2*n+3));sum+=term;if(Math.abs(term)<=Number.EPSILON*Math.abs(sum))break;}return 2*sum/Math.sqrt(Math.PI);}
  if (x < 0) return erfc(-x)-1;
  return 1-erfc(x);
}

/** Gaussian Q-function: probability that a standard normal variable exceeds x. */
export function qfunc(x) {
  if (typeof x !== 'number' || Number.isNaN(x)) throw new TypeError('x deve ser um número.');
  return 0.5*erfc(x/Math.SQRT2);
}

/** Standard normal cumulative distribution function. */
export function ndtr(x) {
  if (typeof x !== 'number' || Number.isNaN(x)) throw new TypeError('x deve ser um número.');
  return 0.5*erfc(-x/Math.SQRT2);
}

/** P(a < Z <= b), evaluated with tail probabilities to reduce cancellation. */
export function normalInterval(a,b) {
  if(typeof a!=='number'||typeof b!=='number'||Number.isNaN(a)||Number.isNaN(b)) throw new TypeError('a e b devem ser números.');
  if(a>=b)return 0;
  if(a>=0)return qfunc(a)-qfunc(b);
  if(b<=0)return qfunc(-b)-qfunc(-a);
  return ndtr(b)-ndtr(a);
}

/** Inverse standard normal CDF (Acklam rational approximation + Halley correction). */
export function ndtri(p) {
  if(typeof p!=='number'||Number.isNaN(p))throw new TypeError('p deve ser um número.');
  if(p<0||p>1)throw new RangeError('p deve estar no intervalo [0,1].');
  if(p===0)return -Infinity;if(p===1)return Infinity;if(p===0.5)return 0;
  const a=[-3.969683028665376e1,2.209460984245205e2,-2.759285104469687e2,1.383577518672690e2,-3.066479806614716e1,2.506628277459239];
  const b=[-5.447609879822406e1,1.615858368580409e2,-1.556989798598866e2,6.680131188771972e1,-1.328068155288572e1];
  const c=[-7.784894002430293e-3,-3.223964580411365e-1,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783];
  const d=[7.784695709041462e-3,3.224671290700398e-1,2.445134137142996,3.754408661907416];
  const plow=0.02425,phigh=1-plow;let x;
  if(p<plow){const q=Math.sqrt(-2*Math.log(p));x=(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);}
  else if(p>phigh){const q=Math.sqrt(-2*Math.log1p(-p));x=-(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1);}
  else {const q=p-0.5,r=q*q;x=(((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);}
  const density=Math.exp(-0.5*x*x)/Math.sqrt(2*Math.PI);
  if(density>0){const err=x>=0?(1-p)-qfunc(x):ndtr(x)-p;const u=err/density;x-=u/(1+0.5*x*u);}
  return x;
}

// ---- inverse error functions -------------------------------------------------------------------

const SQRT_PI = Math.sqrt(Math.PI);

/**
 * Halley refinement of x for g(x) = f(x) - target, where f is erf (sign = +1) or erfc (sign = -1).
 * f'(x) = sign·(2/√π)·exp(-x²) and f'' = -2x f', so Halley's step is x ← x - g/(f' + x·g).
 */
function refineErf(x, target, useErfc) {
  for (let i = 0; i < 4; i++) {
    const fx = useErfc ? erfc(x) : erf(x);
    const g = fx - target;
    if (g === 0 || !Number.isFinite(g)) break;
    const d = (useErfc ? -2 : 2) / SQRT_PI * Math.exp(-x * x);
    if (d === 0) break;
    const step = g / (d + x * g);
    if (!Number.isFinite(step)) break;
    x -= step;
    if (Math.abs(step) <= 1e-16 * Math.abs(x)) break;
  }
  return x;
}

/**
 * Inverse complementary error function: x such that erfc(x) = c, for c in [0, 2].
 * erfcinv(0) = Infinity, erfcinv(2) = -Infinity, erfcinv(1) = 0; c outside [0, 2] and NaN give NaN.
 * Initial value from ndtri (erfc(x) = 2·Q(x√2)), then Halley iterations on erfc, which keeps the relative
 * precision for tiny c (the upper tail) and, by the symmetry erfcinv(c) = -erfcinv(2 - c) (2 - c is exact for
 * c in [1, 2]), for c close to 2.
 */
export function erfcinv(c) {
  if (typeof c !== 'number') throw new TypeError('c deve ser um número.');
  if (Number.isNaN(c) || c < 0 || c > 2) return NaN;
  if (c === 0) return Infinity;
  if (c === 2) return -Infinity;
  if (c === 1) return 0;
  if (c > 1) return -erfcinv(2 - c);
  let x = c / 2 > 0 ? -ndtri(c / 2) / Math.SQRT2 : NaN;
  if (!Number.isFinite(x)) { // c/2 underflowed: asymptotic erfc(x) ≈ exp(-x²)/(x√π), solved by fixed-point iteration
    x = Math.sqrt(-Math.log(c));
    for (let i = 0; i < 6; i++) x = Math.sqrt(-Math.log(c * SQRT_PI * x));
    return x;
  }
  return refineErf(x, c, true);
}

/**
 * Inverse error function: x such that erf(x) = y, for y in [-1, 1]. erfinv(±1) = ±Infinity; |y| > 1 and NaN give
 * NaN. For |y| > 0.5 it uses erfcinv(1 - |y|) (the subtraction is exact); otherwise Halley iterations on erf
 * starting from the Taylor series (tiny y) or from ndtri.
 */
export function erfinv(y) {
  if (typeof y !== 'number') throw new TypeError('y deve ser um número.');
  if (Number.isNaN(y) || y < -1 || y > 1) return NaN;
  if (y === 0) return y;
  const a = Math.abs(y);
  if (a === 1) return y > 0 ? Infinity : -Infinity;
  const sign = y < 0 ? -1 : 1;
  if (a > 0.5) return sign * erfcinv(1 - a);
  const x0 = a < 1e-4 ? (SQRT_PI / 2) * a * (1 + Math.PI * a * a / 12) : ndtri((1 + a) / 2) / Math.SQRT2;
  return sign * refineErf(x0, a, false);
}

// ---- gamma, beta and combinatorics -------------------------------------------------------------

const LN_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
let FACT_TABLE = null; // FACT_TABLE[n] = n! correctly rounded, n = 0..170 (BigInt product, exact before rounding)
function factorialTable() {
  if (FACT_TABLE) return FACT_TABLE;
  FACT_TABLE = new Float64Array(171);
  let f = 1n;
  for (let n = 0; n <= 170; n++) {
    if (n > 0) f *= BigInt(n);
    FACT_TABLE[n] = Number(f);
  }
  return FACT_TABLE;
}

/** Stirling series correction, valid for z >= 10: 1/(12z) - 1/(360z³) + ... (Bernoulli numbers up to B16). */
function stirlingSeries(z) {
  const w = 1 / (z * z);
  return (1 / 12 - w * (1 / 360 - w * (1 / 1260 - w * (1 / 1680 - w * (1 / 1188 - w * (691 / 360360 - w * (1 / 156 - w * 3617 / 122400))))))) / z;
}

/**
 * ln|Γ(x)| for real x (the "log-gamma" of C/Octave, not the principal branch). gammaln(1) = gammaln(2) = 0;
 * poles (0, -1, -2, ...) and ±Infinity give Infinity; NaN gives NaN. Stirling series for x ≥ 10, ln of gamma(x)
 * (recurrence from x ≥ 10) below it, and the reflection formula for x < 0. Absolute error about 1e-15 (the relative
 * error grows only near the zeros x = 1 and x = 2, where the value tends to 0).
 */
export function gammaln(x) {
  if (typeof x !== 'number') throw new TypeError('x deve ser um número.');
  if (Number.isNaN(x)) return NaN;
  if (x === Infinity || x === -Infinity) return Infinity;
  if (x === 1 || x === 2) return 0;
  if (x <= 0 && Number.isInteger(x)) return Infinity;
  if (x < 0) { // ln|Γ(x)| = ln(π/|sin πx|) - ln Γ(1-x); fmod by 2 is exact
    const s = Math.abs(Math.sin(Math.PI * (x % 2)));
    return Math.log(Math.PI / s) - gammaln(1 - x);
  }
  if (x >= 10) return (x - 0.5) * Math.log(x) - x + LN_SQRT_2PI + stirlingSeries(x);
  return Math.log(gamma(x)); // 0 < x < 10: Γ is accurate to a few ulps there, so the logarithm loses nothing
}

/**
 * Γ(x) for real x. Positive integers up to 171 come from an exactly rounded table (so gamma(n+1) = factorial(n));
 * x > 171.6243769563027 gives Infinity; x = ±0 gives ±Infinity; the other poles (negative integers) give Infinity
 * (the convention of MATLAB and Octave; C's tgamma gives NaN); -Infinity and NaN give NaN. Non-integers use
 * Γ(z) = √(2π/z)·(z^(z/2)·e^(-z/2))²·exp(series(z)) for z ≥ 10, the recurrence for smaller x and the reflection
 * formula for x < 0. Relative error: about 1e-15 or less (a few ulps).
 */
export function gamma(x) {
  if (typeof x !== 'number') throw new TypeError('x deve ser um número.');
  if (Number.isNaN(x) || x === -Infinity) return NaN;
  if (x === Infinity) return Infinity;
  if (x === 0) return Object.is(x, -0) ? -Infinity : Infinity;
  if (Number.isInteger(x)) return x < 0 ? Infinity : x <= 171 ? factorialTable()[x - 1] : Infinity;
  if (x > 171.62437695630272) return Infinity;
  if (x < 0) { // Γ(x) = π / (sin(πx) Γ(1-x))
    const s = Math.sin(Math.PI * (x % 2));
    return Math.PI / (s * gamma(1 - x));
  }
  if (x < 1e-300) return 1 / x;
  // Γ(x) = Γ(z)/(x(x+1)...(x+n-1)) with z = x + n ≥ 10. The sum x + n rounds (at 10 the spacing is 1.8e-15, and Γ's
  // relative sensitivity is ψ(z) ≈ 2.3), so the exact rounding error of the sum is fed back: Γ(z + zerr) ≈ Γ(z)(1 + zerr·ψ(z)).
  const n = x < 10 ? Math.ceil(10 - x) : 0;
  let prod = 1;
  for (let k = 0; k < n; k++) prod *= x + k;
  const z = x + n;
  const zerr = x - (z - n);
  const p = Math.pow(z, z / 2) * Math.exp(-z / 2);
  const psi = Math.log(z) - 0.5 / z - 1 / (12 * z * z);
  return ((Math.sqrt(2 * Math.PI / z) * p) * p * Math.exp(stirlingSeries(z)) * (1 + zerr * psi)) / prod;
}

/** ln B(z, w) = ln Γ(z) + ln Γ(w) - ln Γ(z+w), for z, w ≥ 0 (negative or NaN arguments give NaN; B(0, w) = Infinity). */
export function betaln(z, w) {
  if (typeof z !== 'number' || typeof w !== 'number') throw new TypeError('z e w devem ser números.');
  if (Number.isNaN(z) || Number.isNaN(w) || z < 0 || w < 0) return NaN;
  if (z === 0 || w === 0) return Infinity;
  return gammaln(z) + gammaln(w) - gammaln(z + w);
}

/** Beta function B(z, w) = Γ(z)Γ(w)/Γ(z+w), for z, w ≥ 0 (negative or NaN arguments give NaN; B(0, w) = B(z, 0) = Infinity). */
export function beta(z, w) {
  if (typeof z !== 'number' || typeof w !== 'number') throw new TypeError('z e w devem ser números.');
  if (Number.isNaN(z) || Number.isNaN(w) || z < 0 || w < 0) return NaN;
  if (z === 0 || w === 0) return Infinity;
  if (z + w <= 170) return gamma(z) * gamma(w) / gamma(z + w);
  return Math.exp(betaln(z, w));
}

/** n! for integer n ≥ 0 (correctly rounded up to 170!; 171! and above give Infinity; Infinity gives Infinity); anything else gives NaN. */
export function factorial(n) {
  if (typeof n !== 'number') throw new TypeError('n deve ser um número.');
  if (n === Infinity) return Infinity;
  if (!Number.isInteger(n) || n < 0) return NaN;
  return n <= 170 ? factorialTable()[n] : Infinity;
}

/**
 * Binomial coefficient C(n, k) for integers 0 ≤ k ≤ n (otherwise NaN). Exact BigInt arithmetic, then correctly
 * rounded to double (so it is exact up to 2^53); results above the double range give Infinity. The loop has at
 * most 600 steps: a larger min(k, n-k) already exceeds the double range.
 */
export function nchoosek(n, k) {
  if (typeof n !== 'number' || typeof k !== 'number') throw new TypeError('n e k devem ser números.');
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) return NaN;
  const kk = Math.min(k, n - k);
  if (kk === 0) return 1;
  // min(k, n-k) > 600 implies C(n, kk) ≥ C(2kk, kk) ≥ 4^kk/(2kk+1) > e^820, beyond the double range.
  if (kk > 600) return Infinity;
  let r = 1n;
  const bn = BigInt(n);
  const bk = BigInt(kk);
  for (let i = 1n; i <= bk; i++) r = (r * (bn - bk + i)) / i;
  return Number(r);
}
