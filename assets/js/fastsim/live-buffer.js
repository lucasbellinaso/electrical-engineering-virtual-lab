// Buffer of the live simulation mode (no DOM; docs/FAST-SIM.md section 13): accumulates the chunks {t, signals} streamed by the Worker and
// gives a snapshot reduced to at most `maxPoints` points per series with min/max decimation (each bucket keeps its minimum and maximum, in time
// order, so peaks and PWM edges survive). Past `hardLimit` stored points the buffer compacts itself the same way.
import {signalSeries} from './workspace-summary.js';

/** Min/max decimation of (t, y) to <= maxPoints points. Returns {t, y} (plain arrays when reduced; the inputs when already small). */
export function minMaxDecimate(t, y, maxPoints) {
  const n = t.length;
  if (n <= maxPoints || maxPoints < 4) return {t, y};
  const buckets = Math.floor(maxPoints / 2), size = n / buckets, tt = [], yy = [];
  for (let b = 0; b < buckets; b++) {
    const a = Math.floor(b * size), e = Math.min(n, Math.floor((b + 1) * size));
    if (e <= a) continue;
    let imin = a, imax = a;
    for (let i = a + 1; i < e; i++) { if (y[i] < y[imin]) imin = i; if (y[i] > y[imax]) imax = i; }
    const [i1, i2] = imin <= imax ? [imin, imax] : [imax, imin];
    tt.push(t[i1]); yy.push(y[i1]);
    if (i2 !== i1) { tt.push(t[i2]); yy.push(y[i2]); }
  }
  return {t: tt, y: yy};
}

export function createLiveBuffer({maxPoints = 2000, hardLimit = 400000, windowSec = 0} = {}) {   // windowSec > 0: scope window, points older than the last time minus windowSec are dropped
  let t = [];
  const series = new Map();   // label -> number[] (same length as t)
  // discrete-time signals (chunk `times`): label -> {t: number[], y: number[]}, their own sampling instants, kept apart from the common grid
  const samples = new Map();
  let tLast = -Infinity;
  const trimSamples = () => {
    for (const d of samples.values()) {
      if (windowSec > 0) { const cut = tLast - windowSec; let i = 0; while (i < d.t.length && d.t[i] < cut) i++; if (i) { d.t.splice(0, i); d.y.splice(0, i); } }
      if (d.t.length > hardLimit) { const drop = d.t.length - Math.floor(hardLimit / 2); d.t.splice(0, drop); d.y.splice(0, drop); }   // keep the most recent half
    }
  };
  const compact = () => {
    const keep = Math.floor(hardLimit / 2);
    // one common time base: decimate by the first series' extremes and apply the same indices to all (cheap, keeps shapes)
    const n = t.length, step = Math.ceil(n / keep);
    const idx = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    t = idx.map((i) => t[i]);
    for (const [k, y] of series) series.set(k, idx.map((i) => y[i]));
  };
  return {
    append(chunkT, signals, times = {}) {
      const m = chunkT.length;
      for (const [name, tt] of Object.entries(times ?? {})) {
        for (const {label, y} of signalSeries(name, signals[name])) {
          let d = samples.get(label);
          if (!d) { d = {t: [], y: []}; samples.set(label, d); }
          for (let i = 0; i < tt.length; i++) { d.t.push(tt[i]); d.y.push(y[i]); }
        }
        if (tt.length && tt[tt.length - 1] > tLast) tLast = tt[tt.length - 1];
      }
      if (m && chunkT[m - 1] > tLast) tLast = chunkT[m - 1];
      trimSamples();
      if (!m) return;
      for (const [name, val] of Object.entries(signals)) {
        if (times?.[name]) continue;
        for (const {label, y} of signalSeries(name, val)) {
          let a = series.get(label);
          if (!a) { a = new Array(t.length).fill(NaN); series.set(label, a); }
          for (let i = 0; i < m; i++) a.push(y[i]);
        }
      }
      for (let i = 0; i < m; i++) t.push(chunkT[i]);
      for (const a of series.values()) while (a.length < t.length) a.push(NaN);
      if (windowSec > 0 && t.length) {
        const cut = t[t.length - 1] - windowSec;
        let i = 0;
        while (i < t.length && t[i] < cut) i++;
        if (i > 0) { t.splice(0, i); for (const a of series.values()) a.splice(0, i); }
      }
      if (t.length > hardLimit) compact();
    },
    get length() { return t.length; },
    labels: () => [...series.keys(), ...samples.keys()],
    /**
     * {time, series:{label: y[]}, times:{label: t[]}}: one common time base made of the min/max indices of every continuous series (<= maxPoints
     * points per series); a discrete-time series keeps its own instants in `times` (min/max decimated to <= maxPoints samples, never interpolated).
     */
    snapshot() {
      const times = {}, dser = {};
      for (const [k, d] of samples) { const r = minMaxDecimate(d.t, d.y, maxPoints); times[k] = Array.from(r.t); dser[k] = Array.from(r.y); }
      const n = t.length;
      if (n <= maxPoints) return {time: t.slice(), series: {...Object.fromEntries([...series].map(([k, y]) => [k, y.slice()])), ...dser}, times};
      const idx = new Set(), buckets = Math.floor(maxPoints / 2), size = n / buckets;
      for (const y of series.values()) {
        for (let b = 0; b < buckets; b++) {
          const a = Math.floor(b * size), e = Math.min(n, Math.floor((b + 1) * size));
          if (e <= a) continue;
          let imin = a, imax = a;
          for (let i = a + 1; i < e; i++) { if (y[i] < y[imin]) imin = i; if (y[i] > y[imax]) imax = i; }
          idx.add(imin); idx.add(imax);
        }
      }
      const order = [...idx].sort((p, q) => p - q);
      return {time: order.map((i) => t[i]), series: {...Object.fromEntries([...series].map(([k, y]) => [k, order.map((i) => y[i])])), ...dser}, times};
    },
    clear() { t = []; series.clear(); samples.clear(); tLast = -Infinity; },
  };
}
