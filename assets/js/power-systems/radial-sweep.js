/**
 * Backward/forward sweep for radial networks (docs/SEP-RADIAL-SWEEP.md). The unknowns are grouped in blocks (one per bus). The backward sweep goes from the ends of the feeder to the source
 * and replaces what is behind each bus by its Norton equivalent (admittance and current); the forward sweep goes back computing the voltages. Carrying the admittance, and not only the current as
 * in the textbook form, is what lets delta windings, isolated neutrals and grounded elements downstream of them be solved without special cases.
 * The equivalents of the linear part do not change, so they are computed once; each iteration sweeps only the currents.
 */
import * as c from '../core/complex.js';
import { cinv, cmmul, csub } from '../core/cmatrix.js';

/**
 * Prepares the sweep of the admittance matrix `Y`. `blocks`: positions of `Y` of each bus (a partition); `roots`: blocks where the feeders start (each part of the network without a root starts at its first block).
 * Returns `solve(b)` for Y·x = b. Throws if a bus has a singular equivalent.
 */
export function radialSweep(Y, blocks, roots = []) {
  const n = blocks.length, S = Array.from({ length: n }, () => new Map()), owner = new Map();
  blocks.forEach((list, k) => list.forEach((i) => owner.set(i, k)));
  const some = new Set();
  Y.forEach((row, i) => row.forEach((y, j) => { if (y.re !== 0 || y.im !== 0) some.add(owner.get(i) * n + owner.get(j)); }));
  const part = (p, q) => blocks[p].map((i) => blocks[q].map((j) => Y[i][j]));
  for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) if (p === q || some.has(p * n + q) || some.has(q * n + p)) S[p].set(q, part(p, q));
  const order = [], seen = new Set();
  for (const start of [...roots, ...blocks.keys()]) {
    if (seen.has(start)) continue;
    seen.add(start); const queue = [start];
    for (const at of queue) { order.push(at); for (const next of S[at].keys()) if (!seen.has(next)) { seen.add(next); queue.push(next); } }
  }
  const back = order.slice().reverse(), steps = new Map(), done = new Set();
  for (const k of back) {
    done.add(k);
    const inverse = cinv(S[k].get(k)), up = [...S[k].keys()].filter((q) => !done.has(q)), gain = new Map(up.map((q) => [q, cmmul(inverse, S[k].get(q))]));
    for (const p of up) for (const q of up) {   // the part behind k seen from the buses ahead of it
      const seenFrom = cmmul(S[p].get(k), gain.get(q)), now = S[p].get(q) ?? blocks[p].map(() => blocks[q].map(() => c.make()));
      S[p].set(q, csub(now, seenFrom));
    }
    steps.set(k, { inverse, up, gain, lift: new Map(up.map((p) => [p, S[p].get(k)])) });
  }
  const less = (a, M, x) => a.map((v, i) => M[i].reduce((s, m, j) => c.sub(s, c.mul(m, x[j])), v)), times = (M, x) => M.map((r) => r.reduce((s, m, j) => c.add(s, c.mul(m, x[j])), c.make()));
  return {
    solve(b) {
      const r = blocks.map((list) => list.map((i) => b[i])), x = new Array(b.length), local = new Array(n);
      for (const k of back) { const { inverse, up, lift } = steps.get(k); local[k] = times(inverse, r[k]); for (const p of up) r[p] = less(r[p], lift.get(p), local[k]); }
      for (const k of order) { const { up, gain } = steps.get(k); for (const q of up) local[k] = less(local[k], gain.get(q), local[q]); blocks[k].forEach((i, j) => { x[i] = local[k][j]; }); }
      return x;
    },
  };
}

/**
 * Repeats the sweep, each time with the load currents of the last voltages: V ← V − Y⁻¹·f(V), where `mismatch(V)` is the current missing at each unknown.
 * `measure(V, f)` is the residual to compare with `tolerance`. Returns `{V, history, converged, reason}`.
 */
export function sweepIterations({ sweep, V, mismatch, measure, tolerance, maxIter }) {
  let f = mismatch(V);
  const history = [measure(V, f)];
  for (let k = 0; k < maxIter && history.at(-1) > tolerance; k++) {
    V = V.map(((d) => (v, i) => c.sub(v, d[i]))(sweep.solve(f)));
    f = mismatch(V); history.push(measure(V, f));
    if (!Number.isFinite(history.at(-1))) return { V, history, converged: false, reason: 'nonfinite residual' };
  }
  const converged = history.at(-1) <= tolerance;
  return { V, history, converged, reason: converged ? '' : 'iteration limit' };
}
/** Smallest residual the rounding of the admittances allows. */
export const roundingFloor = (Y) => 64 * 2 ** -52 * Y.reduce((m, r) => Math.max(m, r.reduce((s, y) => s + c.abs(y), 0)), 1);
