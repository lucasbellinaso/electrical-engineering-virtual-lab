// Sweep analyses of the FastSim, the counterparts of the circuit editor's DC sweep and AC analysis (no DOM; shared by the Worker and the tests).
// Both run the same model many times through `run(model, params, extra)` (a bound runModel): the model is nonlinear and sampled, so every point is a
// simulation and the results are what the simulation settles to, not a linearization of the equations.
//   DC sweep: a `parameters` entry goes from `start` to `stop` in `points` steps; each point runs `tStop` and records the last value of each output.
//   AC: a sine of amplitude `amp` is added to the signal of a block output ("Componente.porta") at each frequency (log spaced); the gain to each
//   output is the phasor of the output at that frequency (DFT over whole periods after `settle` periods) divided by `amp`.

const lin = (a, b, n) => Array.from({ length: n }, (_, i) => (n === 1 ? a : a + (b - a) * i / (n - 1)));
const logspace = (a, b, n) => lin(Math.log10(a), Math.log10(b), n).map((x) => 10 ** x);
/** Series of an output name from a runModel result as a plain array (first column of a vector signal). */
const seriesOf = (res, name) => {
  const v = res.signals[name];
  if (v === undefined) throw new Error(`fastsim: sinal '${name}' não existe (use o nome de uma sonda ou de um bloco probe)`);
  return Array.isArray(v) ? v[0] : v;
};

export function checkSweep(kind, s) {
  const err = [];
  if (!(s.out?.length)) err.push('out');
  if (kind === 'dc') {
    if (!s.param) err.push('param');
    if (![s.start, s.stop].every(Number.isFinite)) err.push('range');
    if (!(s.points >= 1 && Number.isInteger(s.points) && s.points <= 2000)) err.push('points');
  } else {
    if (!s.input) err.push('input');
    if (!(s.amp > 0)) err.push('amp');
    if (!(s.fstart > 0 && s.fstop >= s.fstart)) err.push('freq');
    if (!(s.points >= 1 && Number.isInteger(s.points) && s.points <= 500)) err.push('points');
  }
  return err;
}

/** The sweeps run the model many times and only read its final values: the period analyses asked on the meters and switches are turned off (a copy). */
const ANALYSIS_KEYS = ['analysisMean', 'analysisRms', 'analysisIntegral', 'analysisIntegral2', 'analysisSwitch'];
// só desliga as chaves que o componente tem: escrever uma chave que o tipo não aceita (ex.: analysisSwitch num amperímetro) faz a validação recusar o modelo
const stripList = (list) => list?.map((c) => (c.params && ANALYSIS_KEYS.some((k) => c.params[k]) ? { ...c, params: { ...c.params, ...Object.fromEntries(ANALYSIS_KEYS.filter((k) => k in c.params).map((k) => [k, false])) } } : c));
const stripDoc = (d) => ({ ...d, ...(d?.netlist?.components ? { netlist: { ...d.netlist, components: stripList(d.netlist.components) } } : {}), ...(d?.diagram?.components ? { diagram: { ...d.diagram, components: stripList(d.diagram.components) } } : {}) });
export function withoutPeriodAnalyses(model) {
  const m = stripDoc(model);
  if (model?.submodels) m.submodels = Object.fromEntries(Object.entries(model.submodels).map(([k, v]) => [k, stripDoc(v)]));
  return m;
}

export async function runDcSweep(model, spec, { run, onProgress, onLog } = {}) {
  const bad = checkSweep('dc', spec);
  if (bad.length) throw new Error(`fastsim: DC sweep inválido (${bad.join(', ')})`);
  const x = lin(spec.start, spec.stop, spec.points), series = Object.fromEntries(spec.out.map((n) => [n, []]));
  for (let i = 0; i < x.length; i++) {
    const r = await run(withoutPeriodAnalyses(model), { [spec.param]: x[i] });
    for (const n of spec.out) { const y = seriesOf(r, n); series[n].push(y[y.length - 1]); }
    onProgress?.((i + 1) / x.length);
  }
  onLog?.(`DC: ${x.length} pontos de ${spec.param} = ${x[0]} a ${x[x.length - 1]}`);
  return { x, series };
}

export async function runAcSweep(model, spec, { run, onProgress, onLog } = {}) {
  const bad = checkSweep('ac', spec);
  if (bad.length) throw new Error(`fastsim: AC inválido (${bad.join(', ')})`);
  const sim = model.simulation ?? {}, dt = sim.dt ?? 1e-6, dec = Math.max(1, (sim.decimation ?? 10) | 0), dtOut = dt * dec;
  const settle = spec.settle ?? 5, meas = spec.measure ?? 5, MAX_STEPS = 3e6;
  const f = logspace(spec.fstart, spec.fstop, spec.points);
  const magnitudeDb = Object.fromEntries(spec.out.map((n) => [n, []])), phaseDeg = Object.fromEntries(spec.out.map((n) => [n, []])), freqs = [];
  for (let i = 0; i < f.length; i++) {
    const T = 1 / f[i], tStop = (settle + meas) * T;
    if (T / dtOut < 8) { onLog?.(`AC: ${f[i]} Hz pulado (menos de 8 amostras por período; reduza a decimação ou o passo)`); continue; }
    if (tStop / dt > MAX_STEPS) { onLog?.(`AC: ${f[i]} Hz pulado (${Math.round(tStop / dt)} passos; aumente a frequência inicial ou reduza os períodos)`); continue; }
    const r = await run({ ...withoutPeriodAnalyses(model), simulation: { ...sim, tStop } }, {}, { inject: { ref: spec.input, amp: spec.amp, f: f[i] } });
    const w = 2 * Math.PI * f[i], t0 = tStop - meas * T - 1e-12;
    freqs.push(f[i]);
    for (const n of spec.out) {
      const y = seriesOf(r, n), t = r.times?.[n] ?? r.t;   // a discrete-time output has its own sampling instants
      let re = 0, im = 0, cnt = 0;
      for (let k = 0; k < t.length; k++) { if (t[k] < t0 || t[k] >= tStop - 1e-12) continue; re += y[k] * Math.cos(w * t[k]); im -= y[k] * Math.sin(w * t[k]); cnt++; }
      re *= 2 / cnt; im *= 2 / cnt;                       // c = 2/N sum y e^{-jwt}; for y = A sin(wt+phi) the phasor A e^{j phi} is j*c
      const gr = -im / spec.amp, gi = re / spec.amp;
      magnitudeDb[n].push(20 * Math.log10(Math.hypot(gr, gi) || 1e-300));
      let ph = Math.atan2(gi, gr) * 180 / Math.PI;
      const prev = phaseDeg[n];
      if (prev.length) while (ph - prev[prev.length - 1] > 180) ph -= 360;
      if (prev.length) while (ph - prev[prev.length - 1] < -180) ph += 360;
      phaseDeg[n].push(ph);
    }
    onProgress?.((i + 1) / f.length);
  }
  return { frequencies: freqs, nodes: [...spec.out], magnitudeDb, phaseDeg };
}
