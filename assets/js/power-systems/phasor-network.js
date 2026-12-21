/** Pure balanced positive-sequence RMS network, canonical per-unit quantities.
 * Current injection is positive INTO the network at a bus. Branch currents
 * are positive INTO the branch from their respective terminal. See docs/SEP-PHASOR.md.
 */
import * as c from '../core/complex.js';
import { czeros, csolve } from '../core/cmatrix.js';

const zero = () => c.make(0, 0);
const one = () => c.make(1, 0);
function complex(z, name) {
  if (!z || !Number.isFinite(z.re) || !Number.isFinite(z.im)) throw new TypeError('Invalid complex ' + name);
  return c.make(z.re, z.im);
}
function id(x, name) {
  if (typeof x !== 'string' || !x.length) throw new TypeError('Invalid ' + name);
  return x;
}
/** A series impedance z, total shunt admittance yShunt, and complex off-nominal
 * tap a on the from side (internal voltage Vfrom/a). All quantities in pu.
 */
export function branchAdmittance({ z, yShunt = zero(), tap = one() }) {
  const y = c.div(one(), complex(z, 'z'));
  const a = complex(tap, 'tap');
  const yh = c.scale(complex(yShunt, 'yShunt'), 0.5);
  const yy = c.add(y, yh);
  return {
    ff: c.div(c.div(yy, a), c.conj(a)),
    ft: c.div(c.scale(y, -1), c.conj(a)),
    tf: c.div(c.scale(y, -1), a),
    tt: yy
  };
}

/** Build a dense Ybus and terminal stamps; does not mutate input.
 * Buses: [{id, shunt?}]. Branches: [{id, from, to, z, yShunt?, tap?, enabled?}].
 * An open branch is excluded, including its shunt. Explicit bus shunts remain.
 */
export function buildYbus({ buses, branches }) {
  if (!Array.isArray(buses) || !buses.length || !Array.isArray(branches)) throw new TypeError('Invalid network');
  const index = new Map();
  const ids = buses.map((b, i) => {
    const key = id(b.id, 'bus id');
    if (index.has(key)) throw new RangeError('Duplicate bus: ' + key);
    index.set(key, i);
    return key;
  });
  const Y = czeros(ids.length, ids.length);
  const add = (i, j, value) => { Y[i][j] = c.add(Y[i][j], value); };
  buses.forEach((b, i) => add(i, i, complex(b.shunt ?? zero(), 'bus shunt')));
  const seen = new Set(), stamps = [];
  for (const b of branches) {
    const key = id(b.id, 'branch id');
    if (seen.has(key)) throw new RangeError('Duplicate branch: ' + key);
    seen.add(key);
    const f = index.get(b.from), t = index.get(b.to);
    if (f === undefined || t === undefined || f === t) throw new RangeError('Invalid branch terminals: ' + key);
    if (b.enabled !== undefined && typeof b.enabled !== 'boolean') throw new TypeError('Invalid enabled: ' + key);
    const stamp = branchAdmittance(b);
    if (b.enabled === false) continue;
    add(f, f, stamp.ff); add(f, t, stamp.ft); add(t, f, stamp.tf); add(t, t, stamp.tt);
    stamps.push({ id: key, f, t, ...stamp });
  }
  return { ids, index, Y, stamps };
}

/** Solve YV = I with fixed complex bus voltages and other bus injections.
 * Fixed voltages establish the energized islands; multiple fixed voltages
 * are allowed, and every connected island must have at least one.
 * This is a linear current-injection solve, NOT AC power flow (PQ/PV).
 */
export function solvePhasorNetwork(network, { voltages, injections = new Map(), solverOptions } = {}) {
  if (!(voltages instanceof Map) || !(injections instanceof Map)) throw new TypeError('Expected voltage and injection Maps');
  const { ids, index, Y, stamps } = buildYbus(network);
  for (const key of [...voltages.keys(), ...injections.keys()]) {
    if (!index.has(key)) throw new RangeError('Unknown bus: ' + key);
  }
  const n = ids.length, V = ids.map(k => voltages.has(k) ? complex(voltages.get(k), 'voltage ' + k) : null);
  const I = ids.map(k => injections.has(k) ? complex(injections.get(k), 'injection ' + k) : zero());
  const known = [], free = [], adj = Array.from({ length: n }, () => []);
  V.forEach((v, i) => (v === null ? free : known).push(i));
  for (const { f, t } of stamps) { adj[f].push(t); adj[t].push(f); }
  const reached = new Set(known), queue = known.slice();
  for (let i = 0; i < queue.length; i++) {
    for (const j of adj[queue[i]]) if (!reached.has(j)) { reached.add(j); queue.push(j); }
  }
  if (reached.size !== n) throw new RangeError('Island without fixed voltage: ' + ids.filter((_, i) => !reached.has(i)).join(', '));
  if (free.length) {
    const A = free.map(i => free.map(j => Y[i][j]));
    const rhs = free.map(i => [known.reduce((r, j) => c.sub(r, c.mul(Y[i][j], V[j])), I[i])]);
    const x = csolve(A, rhs, solverOptions);
    free.forEach((i, k) => { V[i] = x[k][0]; });
  }
  const netInjection = Y.map(row => row.reduce((sum, y, j) => c.add(sum, c.mul(y, V[j])), zero()));
  const residual = free.reduce((max, i) => Math.max(max, c.abs(c.sub(netInjection[i], I[i]))), 0);
  const power = (v, i) => c.mul(v, c.conj(i));
  return {
    buses: ids.map((key, i) => ({
      id: key, voltage: V[i], netInjection: netInjection[i],
      referenceInjection: voltages.has(key) ? c.sub(netInjection[i], I[i]) : null,
      power: power(V[i], netInjection[i])
    })),
    branches: stamps.map(({ id, f, t, ff, ft, tf, tt }) => {
      const fromCurrent = c.add(c.mul(ff, V[f]), c.mul(ft, V[t]));
      const toCurrent = c.add(c.mul(tf, V[f]), c.mul(tt, V[t]));
      const fromPower = power(V[f], fromCurrent), toPower = power(V[t], toCurrent);
      return { id, fromCurrent, toCurrent, fromPower, toPower, loss: c.add(fromPower, toPower) };
    }),
    residual
  };
}
