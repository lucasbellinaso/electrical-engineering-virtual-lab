import { c2d, tf2ss } from '../../../assets/js/core/control.js';
import { charpoly, eye, mscale } from '../../../assets/js/core/matrix.js';
import { ptrim } from '../../../assets/js/core/polynomial.js';

export const DEFAULT_PARAMETERS = Object.freeze({
  pn: Object.freeze([0, 0, 1e7]),
  pd: Object.freeze([1, 100, 1e7]),
  mn: Object.freeze([0, 0, 1e7]),
  md: Object.freeze([1, 1000, 1e7]),
  theta: Object.freeze([0, 0, 0, 0]),
  sgn: 1,
  law: 'Gradient',
  g: 200,
  p0: 1000,
  F: -10000,
  q: 10000,
  norm: 'z',
  sig: 'Off',
  M: 5,
  s0: 0.1,
  ts: 0.0001,
  T: 0.1,
  ref: 'sine',
  freq: 60,
  amp: 311,
  phase: 0,
});

class ModelError extends RangeError {
  constructor(code, details = {}, options) {
    super(code, options);
    this.code = code;
    this.details = details;
  }
}

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const matVec = (matrix, vector) => matrix.map(row => dot(row, vector));
const isVector = value => Array.isArray(value) && value.length > 0
  && Array.from(value).every(Number.isFinite);

function validate(parameters) {
  for (const [id, value] of Object.entries(DEFAULT_PARAMETERS)) {
    if (typeof value === 'number' && !Number.isFinite(parameters[id])) {
      throw new ModelError('invalidParameter', { id });
    }
  }
  const { T, ts, M, sgn, law, norm, sig, ref } = parameters;
  const N = Math.round(T / ts);
  if (T <= 0 || ts <= 0 || N < 5 || N > 500000) {
    throw new ModelError('invalidTimes');
  }
  for (const id of ['g', 'p0', 's0', 'freq', 'amp']) {
    if (parameters[id] < 0) throw new ModelError('invalidParameter', { id });
  }
  if (M <= 0 || !Number.isFinite(2 * M)) throw new ModelError('invalidParameter', { id: 'M' });
  const choices = [
    ['sgn', sgn, [1, -1]],
    ['law', law, ['Gradient', 'LS']],
    ['norm', norm, ['w', 'z', 'G', 'P', '1']],
    ['sig', sig, ['Off', 'Original', 'Linear transition']],
    ['ref', ref, ['sine', 'step', 'square']],
  ];
  for (const [id, value, options] of choices) {
    if (!options.includes(value)) throw new ModelError('invalidParameter', { id });
  }
  if ((norm === 'G' && law !== 'Gradient') || (norm === 'P' && law !== 'LS')) {
    throw new ModelError('invalidNormalizer');
  }
  return N;
}

function discretize(num, den, ts, id, maxOrder) {
  if (!isVector(num) || !isVector(den)) throw new ModelError('invalidTransfer', { id, maxOrder });
  num = ptrim(num);
  den = ptrim(den);
  const n = den.length - 1;
  if (n < 1 || n > maxOrder || num.length >= den.length) {
    throw new ModelError('invalidTransfer', { id, maxOrder });
  }
  try {
    const { A, B, C } = tf2ss(num, den);
    const { Ad, Bd } = c2d(A, B, ts);
    const a = charpoly(Ad);
    // Markov parameters retain small gains without a characteristic-polynomial subtraction.
    const h = [0];
    let x = Bd.map(([value]) => value);
    for (let k = 1; k <= n; k++) {
      h.push(dot(C[0], x));
      if (k < n) x = matVec(Ad, x);
    }
    // Include the zero feedthrough coefficient and index by delay, z^(-k).
    const b = h.map((value, k) => value + a.slice(1, k + 1)
      .reduce((sum, coefficient, j) => sum + coefficient * h[k - j - 1], 0));
    if (![...a, ...b].every(Number.isFinite)) throw new RangeError('Nonfinite coefficients');
    return { a, b, n };
  } catch (cause) {
    throw new ModelError('discretization', { id }, { cause });
  }
}

function filter(output, input, k, { a, b, n }) {
  let value = 0;
  for (let j = 1; j <= n; j++) value -= a[j] * (output[k - j] ?? 0);
  for (let j = 0; j <= n; j++) value += b[j] * (input[k - j] ?? 0);
  return value;
}

function sigmaValue(mode, norm, threshold, gain) {
  if (mode === 'Off') return 0;
  if (mode === 'Original') return norm > threshold ? gain : 0;
  return gain * Math.max(0, Math.min(1, norm / threshold - 1));
}

function squaredNormalizer(mode, omega, zeta, gamma, P) {
  switch (mode) {
    case 'w': return 1 + dot(omega, omega);
    case 'z': return 1 + dot(zeta, zeta);
    case 'G': return 1 + gamma * dot(zeta, zeta);
    case 'P': return 1 + dot(zeta, matVec(P, zeta));
    default: return 1;
  }
}

/**
 * MRAC Design by Rodrigo Varella Tambara. One fixed step per sample.
 * Keeps the original indexing, including its leading zero timestamps.
 */
export function simulateMRAC(parameters = DEFAULT_PARAMETERS) {
  const N = validate(parameters);
  const { pn, pd, mn, md, ts, F, q, g, p0, M, s0, sgn, freq, amp, phase, law, norm, sig, ref } = parameters;
  const plant = discretize(pn, pd, ts, 'plant', 3);
  const model = discretize(mn, md, ts, 'model', 2);
  const first = plant.n + 1;
  const count = F === 0 && q === 0 ? 2 : 4;
  if (!isVector(parameters.theta) || parameters.theta.length !== count) {
    throw new ModelError('invalidTheta', { count });
  }

  let theta = parameters.theta.slice();
  let P = mscale(eye(count), p0);
  const leastSquares = law === 'LS';
  const gradientGain = mscale(eye(count), g);
  const phaseRadians = phase * Math.PI / 180;
  let previousZeta = Array(count).fill(0);
  let previousM2 = 1;
  let sigma = 0;

  const array = () => new Float64Array(N);
  const [time, r, y, ym, u, e, augmentedError, w1, w2, v, m, thetaNorm, threshold, doubleThreshold]
    = Array.from({ length: 14 }, array);
  const gains = Array.from({ length: 4 }, array);
  const covariance = Array.from({ length: 4 }, array);
  const filteredInputs = Array.from({ length: 4 }, array);
  const regressor = [w1, w2, y, r];
  const initialGains = count === 4 ? theta : [0, 0, ...theta];
  gains.forEach((values, i) => values.fill(initialGains[i], 0, first));
  m.fill(1);
  threshold.fill(M);
  doubleThreshold.fill(2 * M);

  for (let k = first; k < N; k++) {
    time[k] = (k - first) * ts;
    const angle = 2 * Math.PI * (k + 1) * ts * freq + phaseRadians;
    const sine = Math.sin(angle);
    r[k] = ref === 'step' ? amp : ref === 'sine' ? amp * sine : amp * (sine >= 0 ? 1 : -1);

    ym[k] = filter(ym, r, k, model);
    w1[k] = (1 + F * ts) * w1[k - 1] + ts * q * u[k - 1];
    w2[k] = (1 + F * ts) * w2[k - 1] + ts * q * y[k - 1];
    y[k] = filter(y, u, k, plant);
    filteredInputs.forEach((values, i) => { values[k] = filter(values, regressor[i], k, model); });
    const zeta = filteredInputs.slice(4 - count).map(values => values[k]);

    const gain = leastSquares ? P : gradientGain;
    const gainZeta = matVec(gain, previousZeta);
    const gainTheta = matVec(gain, theta);
    theta = theta.map((value, i) => value - ts * sigma * gainTheta[i]
      - sgn * ts * gainZeta[i] * augmentedError[k - 1] / previousM2);
    if (leastSquares) {
      P = P.map((row, i) => row.map((value, j) => value - ts * gainZeta[i] * gainZeta[j] / previousM2));
      for (let i = 0; i < count; i++) covariance[i][k] = P[i][i];
    }

    const controllerGains = count === 4 ? theta : [0, 0, ...theta];
    gains.forEach((values, i) => { values[k] = controllerGains[i]; });
    thetaNorm[k] = Math.hypot(...theta);
    sigma = sigmaValue(sig, thetaNorm[k], M, s0);
    const omega = regressor.map(values => values[k]);
    u[k] = dot(controllerGains, omega);
    e[k] = y[k] - ym[k];
    v[k] = filter(v, u, k, model);
    augmentedError[k] = e[k] + dot(theta, zeta) - v[k];

    const M2 = squaredNormalizer(norm, omega, zeta, g, P);
    const covarianceFinite = !leastSquares || P.every(row => row.every(Number.isFinite));
    if (!(M2 > 0) || !covarianceFinite || ![
      time[k], r[k], ...omega, ...zeta, M2, u[k], e[k], augmentedError[k], thetaNorm[k],
    ].every(Number.isFinite)) {
      throw new ModelError('divergence', { time: time[k] });
    }
    m[k] = Math.sqrt(M2);
    previousM2 = M2;
    previousZeta = zeta;
  }

  return {
    time, r, ts, N, plant, model,
    series: [
      gains, [y, ym], [e], [u], covariance, [w1, w2], [thetaNorm, threshold, doubleThreshold],
      [m], [augmentedError],
    ],
  };
}
