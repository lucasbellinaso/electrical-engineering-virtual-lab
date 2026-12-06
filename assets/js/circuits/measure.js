// `.meas` measurements on analysis results (pure; no DOM). A subset of the ngspice/LTspice cards, one signal per measure:
//   .meas <tran|dc|ac> <name> <MAX|MIN|PP|AVG|RMS|INTEG> <signal> [FROM=x] [TO=y]
//   .meas <tran|dc|ac> <name> FIND <signal> AT=<x>
//   .meas <tran|dc|ac> <name> WHEN <signal>=<value> [RISE=n | FALL=n | CROSS=n]
//   .meas <tran|dc|ac> <name> TRIG <signal> VAL=<v> [RISE=n|FALL=n|CROSS=n] [TD=t] TARG <signal> VAL=<v> [RISE=n|FALL=n|CROSS=n]
// Signals: v(node), v(a,b) (difference), i(source) for tran/dc; vdb(node), vm(node), vp(node) (degrees) and v(node) (= vm) for ac.
// The x axis is time (tran), the swept source value (dc) or frequency (ac). Numbers take SPICE suffixes. Not supported (reported, never
// guessed): arithmetic between signals, `.meas ... PARAM=expr`, `.meas op`.
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';

export const MEASURE_KINDS = Object.freeze(['tran', 'dc', 'ac']);
const FUNCS = ['MAX', 'MIN', 'PP', 'AVG', 'RMS', 'INTEG'];
const num = (s) => { const v = parseNumber(String(s)); if (!Number.isFinite(v)) throw new Error('not finite'); return v; };

/** Parse the tokens of one `.meas` card -> {analysis, name, ...} or throws {code, message}. */
export function parseMeasure(tokens) {
  const bad = (message, code = 'meas-syntax') => { throw {code, message}; };
  const t = tokens.slice(1);
  if (t.length < 3) bad('Expected .meas <tran|dc|ac> <name> <FUNC|FIND|WHEN|TRIG> ...');
  const analysis = t[0].toLowerCase();
  if (!MEASURE_KINDS.includes(analysis)) bad(`.meas ${t[0]}: use tran, dc or ac.`, 'meas-kind');
  const name = t[1];
  if (!/^[A-Za-z_][\w.$]*$/.test(name)) bad(`Invalid measure name "${name}".`, 'meas-name');
  const rest = t.slice(2), head = rest[0].toUpperCase();
  const kv = (list) => {
    const o = {};
    for (const w of list) {
      const m = /^(\w+)=(.+)$/.exec(w);
      if (!m) bad(`Unexpected "${w}" in .meas ${name}.`);
      try { o[m[1].toLowerCase()] = m[1].toUpperCase() === 'RISE' || m[1].toUpperCase() === 'FALL' || m[1].toUpperCase() === 'CROSS' ? Math.round(num(m[2])) : num(m[2]); }
      catch { bad(`Invalid number in "${w}".`, 'meas-number'); }
    }
    return o;
  };
  const edge = (o) => {
    const e = ['rise', 'fall', 'cross'].filter((k) => k in o);
    if (e.length > 1) bad('Use only one of RISE, FALL, CROSS.');
    const k = e[0] ?? 'cross', n = o[k] ?? 1;
    if (!(n >= 1)) bad(`${k.toUpperCase()} must be >= 1.`);
    return {dir: k === 'rise' ? 1 : k === 'fall' ? -1 : 0, n};
  };
  if (FUNCS.includes(head)) {
    if (rest.length < 2) bad(`.meas ${name}: missing signal.`);
    const o = kv(rest.slice(2));
    for (const k of Object.keys(o)) if (k !== 'from' && k !== 'to') bad(`.meas ${name}: only FROM and TO go with ${head}.`);
    return {analysis, name, op: head, signal: rest[1], from: o.from, to: o.to};
  }
  if (head === 'FIND') {
    if (rest.length !== 3 || !/^AT=/i.test(rest[2])) bad(`.meas ${name}: expected FIND <signal> AT=<x>.`);
    return {analysis, name, op: 'FIND', signal: rest[1], at: kv([rest[2]]).at};
  }
  if (head === 'WHEN') {
    const m = /^(.+?)=(.+)$/.exec(rest[1] ?? '');
    if (!m) bad(`.meas ${name}: expected WHEN <signal>=<value>.`);
    let value; try { value = num(m[2]); } catch { bad(`Invalid number "${m[2]}".`, 'meas-number'); }
    return {analysis, name, op: 'WHEN', signal: m[1], value, ...edge(kv(rest.slice(2)))};
  }
  if (head === 'TRIG') {
    const ti = rest.findIndex((w) => w.toUpperCase() === 'TARG');
    if (ti < 0) bad(`.meas ${name}: TRIG needs a TARG part.`);
    const part = (list, label) => {
      if (list.length < 2) bad(`.meas ${name}: ${label} needs a signal.`);
      const o = kv(list.slice(1));
      if (!('val' in o)) bad(`.meas ${name}: ${label} needs VAL=<v>.`);
      for (const k of Object.keys(o)) if (!['val', 'rise', 'fall', 'cross', 'td'].includes(k)) bad(`.meas ${name}: ${label} does not take ${k.toUpperCase()}.`);
      return {signal: list[0], value: o.val, td: o.td ?? 0, ...edge(o)};
    };
    return {analysis, name, op: 'TRIG', trig: part(rest.slice(1, ti), 'TRIG'), targ: part(rest.slice(ti + 1), 'TARG')};
  }
  return bad(`.meas ${name}: unknown function "${rest[0]}" (MAX MIN PP AVG RMS INTEG FIND WHEN TRIG).`, 'meas-func');
}

/* ----- signals ----- */
const pick = (obj, name) => { if (!obj) return undefined; if (name in obj) return obj[name]; const k = Object.keys(obj).find((x) => x.toLowerCase() === name.toLowerCase()); return k === undefined ? undefined : obj[k]; };
/** {x, y} arrays of `signal` in an analysis result. `data`: {x, nodeVoltages, branchCurrents} (tran/dc) or {frequencies, magnitudeDb, phaseDeg} (ac). Throws {code}. */
export function signalSeries(analysis, data, signal) {
  const m = /^(v|i|vdb|vm|vp)\(([^()]+)\)$/i.exec(signal.trim());
  if (!m) throw {code: 'meas-signal', message: `Unsupported signal "${signal}" (v(n), v(a,b), i(src), vdb(n), vm(n), vp(n)).`};
  const fn = m[1].toLowerCase(), args = m[2].split(',').map((s) => s.trim());
  const missing = (n) => ({code: 'meas-signal', message: `Signal ${signal}: "${n}" is not in the results.`});
  if (analysis === 'ac') {
    if (fn === 'i') throw {code: 'meas-signal', message: `Signal ${signal}: currents are not measured in AC.`};
    const one = (n) => {
      const db = pick(data.magnitudeDb, n), ph = pick(data.phaseDeg, n);
      if (!db) throw missing(n);
      return fn === 'vdb' ? Array.from(db) : fn === 'vp' ? Array.from(ph) : Array.from(db, (d) => 10 ** (d / 20));
    };
    if (args.length > 1) throw {code: 'meas-signal', message: `Signal ${signal}: use one node in AC.`};
    return {x: Array.from(data.frequencies), y: one(args[0])};
  }
  if (fn === 'vdb' || fn === 'vm' || fn === 'vp') throw {code: 'meas-signal', message: `Signal ${signal} is for AC only.`};
  const x = Array.from(data.x);
  if (fn === 'i') {
    const y = pick(data.branchCurrents, args[0]);
    if (!y) throw missing(args[0]);
    return {x, y: Array.from(y)};
  }
  const v = (n) => (n === '0' ? new Float64Array(x.length) : pick(data.nodeVoltages, n));
  const a = v(args[0]);
  if (!a) throw missing(args[0]);
  if (args.length === 1) return {x, y: Array.from(a)};
  const b = v(args[1]);
  if (!b) throw missing(args[1]);
  return {x, y: Array.from(a, (p, k) => p - b[k])};
}

/* ----- numeric kernels ----- */
function window({x, y}, from, to) {   // samples inside [from, to] with interpolated end points
  const lo = from ?? x[0], hi = to ?? x[x.length - 1];
  if (!(lo < hi) && !(lo === hi)) throw {code: 'meas-window', message: 'FROM must be below TO.'};
  if (lo < x[0] - 1e-300 || hi > x[x.length - 1] + 1e-300) throw {code: 'meas-window', message: 'FROM/TO are outside the simulated range.'};
  const at = (t) => interpolate(x, y, t), X = [lo], Y = [at(lo)];
  for (let i = 0; i < x.length; i++) if (x[i] > lo && x[i] < hi) { X.push(x[i]); Y.push(y[i]); }
  if (hi > lo) { X.push(hi); Y.push(at(hi)); }
  return {x: X, y: Y};
}
export function interpolate(x, y, t) {
  if (t <= x[0]) return y[0];
  if (t >= x[x.length - 1]) return y[x.length - 1];
  let lo = 0, hi = x.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (x[mid] <= t) lo = mid; else hi = mid; }
  const f = (t - x[lo]) / (x[hi] - x[lo]);
  return y[lo] + f * (y[hi] - y[lo]);
}
const trapz = (X, Y, g = (a, b) => (a + b) / 2) => { let s = 0; for (let i = 1; i < X.length; i++) s += (X[i] - X[i - 1]) * g(Y[i - 1], Y[i]); return s; };
/** k-th crossing of `level` (dir: 1 rising, -1 falling, 0 either) after x >= from; returns the interpolated x or null. */
export function crossing({x, y}, level, dir, n, from = -Infinity) {
  let found = 0;
  for (let i = 1; i < x.length; i++) {
    if (x[i] < from) continue;
    const a = y[i - 1] - level, b = y[i] - level;
    const up = a < 0 && b >= 0, down = a > 0 && b <= 0;
    if (!((dir >= 0 && up) || (dir <= 0 && down))) continue;
    const xc = b === a ? x[i] : x[i - 1] + (x[i] - x[i - 1]) * (0 - a) / (b - a);
    if (xc < from) continue;
    if (++found === n) return xc;
  }
  return null;
}

/** Evaluate parsed measures: [{name, analysis, value, error?}] (a failed measure has value null and a code). `data` as in signalSeries. */
export function evaluateMeasures(measures, kind, data) {
  return measures.map((m) => {
    const out = {name: m.name, analysis: m.analysis, value: null};
    try {
      if (m.analysis !== kind) throw {code: 'meas-kind', message: `.meas ${m.analysis} ${m.name} does not belong to the ${kind} analysis.`};
      if (m.op === 'TRIG') {
        const a = signalSeries(kind, data, m.trig.signal), b = signalSeries(kind, data, m.targ.signal);
        const t0 = crossing(a, m.trig.value, m.trig.dir, m.trig.n, m.trig.td);
        if (t0 === null) throw {code: 'meas-no-crossing', message: `${m.name}: TRIG never happens.`};
        const t1 = crossing(b, m.targ.value, m.targ.dir, m.targ.n, t0);
        if (t1 === null) throw {code: 'meas-no-crossing', message: `${m.name}: TARG never happens after TRIG.`};
        out.value = t1 - t0;
      } else {
        const s = signalSeries(kind, data, m.signal);
        if (m.op === 'FIND') {
          if (m.at < s.x[0] || m.at > s.x[s.x.length - 1]) throw {code: 'meas-window', message: `${m.name}: AT is outside the simulated range.`};
          out.value = interpolate(s.x, s.y, m.at);
        } else if (m.op === 'WHEN') {
          const t = crossing(s, m.value, m.dir, m.n);
          if (t === null) throw {code: 'meas-no-crossing', message: `${m.name}: the signal never crosses ${m.value}.`};
          out.value = t;
        } else {
          const w = window(s, m.from, m.to), span = w.x[w.x.length - 1] - w.x[0];
          if (m.op === 'MAX') out.value = Math.max(...w.y);
          else if (m.op === 'MIN') out.value = Math.min(...w.y);
          else if (m.op === 'PP') out.value = Math.max(...w.y) - Math.min(...w.y);
          else if (m.op === 'INTEG') out.value = trapz(w.x, w.y);
          else if (!(span > 0)) throw {code: 'meas-window', message: `${m.name}: empty FROM/TO window.`};
          else if (m.op === 'AVG') out.value = trapz(w.x, w.y) / span;
          else out.value = Math.sqrt(trapz(w.x, w.y, (a, b) => (a * a + a * b + b * b) / 3) / span);
        }
      }
    } catch (e) {
      if (!e?.code) throw e;
      out.error = e.code; out.message = e.message;
    }
    return out;
  });
}
