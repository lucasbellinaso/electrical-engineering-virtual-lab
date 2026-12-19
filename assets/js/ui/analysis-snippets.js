// Code generator of the "Análises" list of the final (post) script of Fast Sim and EEVL Spice. Pure: no DOM; the text of the comments
// and of the printed labels comes from `tx(key, params)` (the page translator), so the inserted code follows the interface language.
// Every analysis becomes a few lines of EEVL Scripts that call the functions of the registry (fftplot, thd, winstats, sigfreq), so the
// person can edit them afterwards; see docs/SCRIPT-RUNTIME.md and the help of each function. The analyses that draw (FFT, THD) open a new figure
// first (`figure;`), so that a second analysis inserted from the menu does not replace the plot of the first one.

export const ANALYSES = Object.freeze(['fft', 'thd', 'measures', 'freq']);
export const WINDOWS = Object.freeze(['rect', 'hann', 'hamming', 'blackman']);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isId = (s) => typeof s === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);

/** Number as written in a script (JS prints 1e-7 and 0.01 in forms the language accepts). */
export const num = (v) => String(v);

/** Name-value options of the call: only the given (finite) values are written. */
function opts(pairs) {
  return pairs.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `, '${k}', ${typeof v === 'string' ? `'${v}'` : num(v)}`).join('');
}

/**
 * Lines of code of an analysis. `p`: {signal (script identifier), time (identifier of the time vector, 't'), ...fields of the form}.
 * Throws an Error with `.field` and `.code` ('signal', 'f1', 'number') when a required value is missing.
 */
export function analysisCode(kind, p, tx) {
  const bad = (field, code) => Object.assign(new Error(code), {field, code});
  if (!ANALYSES.includes(kind)) throw bad('kind', 'kind');
  if (!isId(p.signal)) throw bad('signal', 'signal');
  const time = isId(p.time) ? p.time : 't', s = p.signal;
  for (const k of ['tstart', 'fmax', 'f', 'f1', 'nharm']) if (p[k] !== undefined && p[k] !== null && p[k] !== '' && !isNum(p[k])) throw bad(k, 'number');
  const tstart = isNum(p.tstart) ? p.tstart : undefined;
  if (kind === 'fft') {
    const win = WINDOWS.includes(p.window) ? p.window : 'rect';
    const o = opts([['window', win === 'rect' ? undefined : win], ['tstart', tstart], ['fmax', isNum(p.fmax) ? p.fmax : undefined], ['scale', p.fscale === 'log' ? 'log' : undefined]]);
    return [`% ${tx('analysis.cFft', {sig: s})}`, 'figure;', `fftplot(${time}, ${s}${o});`];
  }
  if (kind === 'thd') {
    if (!isNum(p.f1) || !(p.f1 > 0)) throw bad('f1', 'f1');
    const n = isNum(p.nharm) && Number.isInteger(p.nharm) && p.nharm >= 2 ? p.nharm : 10;
    return [`% ${tx('analysis.cThd', {sig: s})}`, 'figure;', `thd(${time}, ${s}, ${num(p.f1)}, ${n}${opts([['tstart', tstart]])});`];
  }
  if (kind === 'measures') {
    const f = isNum(p.f) && p.f > 0 ? p.f : undefined;
    const o = opts([['tstart', tstart], ['f', f]]);   // with f, whole periods inside [tstart, end] (periodWindow), so tstart still skips the transient
    return [
      `% ${tx('analysis.cMeasures', {sig: s})}`,
      `[${s}_rms, ${s}_avg, ${s}_pp] = winstats(${time}, ${s}${o});`,
      `fprintf('${tx('analysis.fmtMeasures', {sig: s})}\\n', ${s}_rms, ${s}_avg, ${s}_pp, 100*${s}_pp/abs(${s}_avg));`,
    ];
  }
  const method = p.method === 'fft' ? 'fft' : undefined;
  return [
    `% ${tx('analysis.cFreq', {sig: s})}`,
    `[${s}_f, ${s}_T] = sigfreq(${time}, ${s}${opts([['tstart', tstart], ['method', method]])});`,
    `fprintf('${tx('analysis.fmtFreq', {sig: s})}\\n', ${s}_f, ${s}_T);`,
  ];
}
