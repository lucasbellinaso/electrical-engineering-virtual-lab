const timeSlack = (a, b) => 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));

function addMoment(sum, correction, i, value) {
  if (!Number.isFinite(value)) throw new RangeError('fastsim: integral da análise por período fora do intervalo numérico');
  const corrected = value - correction[i];
  const next = sum[i] + corrected;
  if (!Number.isFinite(next)) throw new RangeError('fastsim: integral da análise por período fora do intervalo numérico');
  correction[i] = (next - sum[i]) - corrected;
  sum[i] = next;
}

/**
 * Accumulate the moments of named scalar signals over [start + n·period, start + (n+1)·period], in seconds.
 * Feed consecutive accepted intervals. Each pair of endpoint vectors describes a linear approximation of the
 * signal over that interval. At a discontinuity, supply the left limit in one interval and the right limit
 * in the next. A constant pair describes an exactly held value, such as a Boolean gate between edges.
 *
 * For a clipped interval of length h with endpoint values a and b, the moments of the linear approximation
 * are h(a+b)/2 and h(a²+ab+b²)/3. Integral units are signal·s and signal²·s, respectively. Mean and RMS
 * have the signal's units. The result contains complete windows only. Exceeding maxWindows throws.
 */
export function createPeriodAccumulator({ period, signals, start = 0, maxWindows = 10000 } = {}) {
  if (!(Number.isFinite(period) && period > 0)) throw new RangeError('fastsim: período da análise deve ser positivo e finito');
  if (!(Number.isFinite(start) && start >= 0 && Number.isFinite(start + period) && start + period > start)) {
    throw new RangeError('fastsim: início da análise por período inválido');
  }
  if (!(Number.isSafeInteger(maxWindows) && maxWindows > 0)) throw new RangeError('fastsim: limite de janelas deve ser um inteiro positivo');
  if (!Array.isArray(signals) || !signals.length || new Set(signals).size !== signals.length
      || Array.from(signals).some(name => typeof name !== 'string' || !name.trim())) {
    throw new TypeError('fastsim: a análise por período requer nomes de sinais únicos e não vazios');
  }
  const names = signals.slice(), width = names.length;
  const integral = new Float64Array(width), integralSquared = new Float64Array(width);
  const correction = new Float64Array(width), correctionSquared = new Float64Array(width);
  const windowStarts = [], windowEnds = [];
  const results = names.map(() => ({ integral: [], integralSquared: [], mean: [], rms: [] }));
  let lastEnd, windowStart = start, windowEnd = start + period;

  function closeWindow() {
    const duration = windowEnd - windowStart;
    windowStarts.push(windowStart);
    windowEnds.push(windowEnd);
    for (let i = 0; i < width; i++) {
      const row = results[i];
      row.integral.push(integral[i]);
      row.integralSquared.push(integralSquared[i]);
      row.mean.push(integral[i] / duration);
      row.rms.push(Math.sqrt(integralSquared[i] / duration));
    }
    integral.fill(0);
    integralSquared.fill(0);
    correction.fill(0);
    correctionSquared.fill(0);
    windowStart = windowEnd;
    windowEnd = start + (windowStarts.length + 1) * period;
  }

  function add(t0, t1, y0, y1) {
    accumulate(t0, t1, y0, y1, 0);
  }

  // A positive local duration can disappear when added to the absolute
  // simulation time. Keep its moments without advancing the clock by a
  // fictitious ulp. Explicit equal endpoints in add() remain invalid.
  function addDuration(t0, duration, y0, y1) {
    const t1 = t0 + duration;
    accumulate(t0, t1, y0, y1, t1 === t0 && duration > 0 ? duration : 0);
  }

  function moment(i, d, u, v) {
    addMoment(integral, correction, i, d * (u / 2 + v / 2));
    const scale = Math.sqrt(d) / Math.sqrt(3), su = scale * u, sv = scale * v;
    addMoment(integralSquared, correctionSquared, i, su * su + su * sv + sv * sv);
  }

  function accumulate(t0, t1, y0, y1, tiny) {
    if (!(Number.isFinite(t0) && Number.isFinite(t1) && t0 >= 0 && (t1 > t0 || tiny > 0))) throw new RangeError('fastsim: intervalo da análise por período inválido');
    if (lastEnd === undefined ? t0 - start > timeSlack(t0, start) : Math.abs(t0 - lastEnd) > timeSlack(t0, lastEnd)) {
      throw new RangeError('fastsim: a análise por período requer intervalos consecutivos que cubram o início da primeira janela');
    }
    if (y0?.length !== width || y1?.length !== width) throw new RangeError('fastsim: largura de intervalo da análise por período inválida');
    for (let i = 0; i < width; i++) {
      if (!Number.isFinite(y0[i]) || !Number.isFinite(y1[i])) throw new RangeError('fastsim: a análise por período requer valores finitos');
    }
    if (tiny > 0) {
      if (t0 >= windowStart && windowStarts.length < maxWindows) {
        for (let i = 0; i < width; i++) moment(i, tiny, y0[i], y1[i]);
      }
      return;
    }
    if (lastEnd !== undefined && t1 <= lastEnd) return;
    let a = Math.max(windowStart, lastEnd ?? start);
    lastEnd = t1;
    if (t1 <= a) return;

    const h = t1 - t0;
    while (a < t1) {
      if (!(windowEnd > windowStart)) throw new RangeError('fastsim: fronteira da janela por período fora da resolução numérica');
      // Different clock expressions can reach the same boundary a few ulps apart.
      const closes = t1 >= windowEnd || windowEnd - t1 <= Math.min(period * 1e-8, timeSlack(t1, windowEnd));
      if (windowStarts.length === maxWindows) {
        if (closes) throw new RangeError(`fastsim: a análise por período excede o limite de ${maxWindows} janelas`);
        return;
      }
      const b = closes ? windowEnd : t1;
      const fa = Math.max(0, (a - t0) / h), fb = Math.max(0, Math.min(1, (b - t0) / h));
      const d = b - a;
      for (let i = 0; i < width; i++) {
        const u = (1 - fa) * y0[i] + fa * y1[i], v = (1 - fb) * y0[i] + fb * y1[i];
        moment(i, d, u, v);
      }
      if (closes) closeWindow();
      a = b;
    }
  }

  function result() {
    const rows = names.map((name, i) => [name, Object.fromEntries(
      Object.entries(results[i]).map(([stat, values]) => [stat, Float64Array.from(values)]),
    )]);
    return {
      period, start, windowStarts: Float64Array.from(windowStarts), windowEnds: Float64Array.from(windowEnds),
      signals: Object.fromEntries(rows),
    };
  }

  return { add, addDuration, result };
}
