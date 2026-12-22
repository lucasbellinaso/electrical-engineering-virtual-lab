/** Unbalanced three-phase AC load flow (current-injection Newton) with per-phase
 * ZIP loads in grounded, impedance-grounded or isolated wye, or in delta.
 * Canonical three-phase pu, loads positive when absorbing (passive convention).
 * See docs/SEP-THREE-PHASE-FLOW.md. */
import * as c from '../core/complex.js';
import { fsolve } from '../core/solvers.js';
import { buildThreePhaseYbus, solveThreePhaseNetwork, transformPhasor, transformPhaseMatrix } from './three-phase.js';

const z = () => c.make(), SQRT3 = Math.sqrt(3);
export const LOAD_CONNECTIONS = Object.freeze(['Y', 'delta']);
/** Terminals of each single-phase load: [from, to]; null is the neutral. */
const BRANCHES = Object.freeze({ Y: [[0, null], [1, null], [2, null]], delta: [[0, 1], [1, 2], [2, 0]] });

function reals(a, name) {
  if (!Array.isArray(a) || a.length !== 3 || a.some((x) => !Number.isFinite(x))) throw new TypeError('Expected three finite values: ' + name);
  return a.slice();
}
/** One [z, i, p] for the three phases or one per phase. */
function fractions(a, name) {
  const rows = Array.isArray(a) && a.length === 3 && a.every(Array.isArray) ? a : [a, a, a];
  return rows.map((f) => {
    if (!Array.isArray(f) || f.length !== 3 || f.some((x) => !Number.isFinite(x) || x < 0) || Math.abs(f[0] + f[1] + f[2] - 1) > 1e-12)
      throw new RangeError('Invalid ZIP fractions: ' + name);
    return f.slice();
  });
}
function normalizeLoad(load, bus, k) {
  const name = load?.id ?? `${bus}.load${k + 1}`;
  if (!load || typeof load !== 'object' || typeof name !== 'string' || !name.length) throw new TypeError('Invalid load at bus: ' + bus);
  if (!LOAD_CONNECTIONS.includes(load.conn)) throw new RangeError('Invalid load connection (Y | delta): ' + name);
  const p = reals(load.p, name + '.p'), q = reals(load.q, name + '.q');
  const zip = load.zip === undefined ? null : { p: fractions(load.zip?.p, name + '.zip.p'), q: fractions(load.zip?.q, name + '.zip.q') };
  const v0 = load.v0 ?? 1;
  if (!Number.isFinite(v0) || v0 <= 0) throw new RangeError('Invalid load reference voltage: ' + name);
  // zn: neutral impedance to the reference; omitted or 0 = solidly grounded, null = isolated neutral
  let zn = null;
  if (load.conn === 'delta') { if (load.zn !== undefined) throw new RangeError('Neutral impedance only applies to a Y load: ' + name); }
  else if (load.zn === null) zn = null;
  else {
    zn = load.zn === undefined ? z() : load.zn;
    if (!Number.isFinite(zn?.re) || !Number.isFinite(zn?.im)) throw new TypeError('Invalid neutral impedance: ' + name);
  }
  // The neutral voltage of an isolated Y of pure constant power is not determined by its equations (singular already when balanced)
  if (load.conn === 'Y' && zn === null && [0, 1, 2].some((j) => (p[j] !== 0 && (zip?.p[j][2] ?? 1) === 1) || (q[j] !== 0 && (zip?.q[j][2] ?? 1) === 1)))
    throw new RangeError('An isolated-neutral Y load needs a constant-impedance or constant-current share in P and Q; use delta or ground the neutral: ' + name);
  return { id: name, bus, conn: load.conn, p, q, zip, v0, zn, active: p.some((x) => x !== 0) || q.some((x) => x !== 0) };
}
/** Below this fraction of the nominal voltage a branch is de-energized: a constant-current or constant-power share has no defined current there. */
const ZERO_VOLTAGE = 1e-10;
/** Current absorbed at voltage v by a branch with P + jQ = m·v·conj(i) and the ZIP law on u = |v|/vn (`zip` = {p:[z,i,p], q:[z,i,p]} or null), and its real 2x2
 * Jacobian d(ire, iim)/d(vre, vim). i = (P - jQ)/(m·conj(v)) = (a - jb)v with a = P/(m|v|²), b = Q/(m|v|²). Each ZIP share is taken
 * separately: the constant impedance one is linear in v (also at v = 0). A de-energized branch with another share throws `ZERO_BRANCH_VOLTAGE`. */
export function zipCurrent({ P: P0, Q: Q0, vn, m: scale = 1, zip = null }, v, name, branch = 0) {
  if (P0 === 0 && Q0 === 0) return { i: z(), J: [[0, 0], [0, 0]] };
  const m = Math.hypot(v.re, v.im), [zp, ip, pp] = zip?.p ?? [0, 0, 1], [zq, iq, pq] = zip?.q ?? [0, 0, 1], P = P0 / scale, Q = Q0 / scale;
  // [a, b] of the constant impedance share, and coefficients of 1/|v| (current) and 1/|v|² (power)
  const gz = P * zp / (vn * vn), bz = Q * zq / (vn * vn), ci = [P * ip / vn, Q * iq / vn], cp = [P * pp, Q * pq];
  let a = gz, b = bz, da = 0, db = 0, mr = 0, mi = 0;
  if ([...ci, ...cp].some((x) => x !== 0)) {
    if (m <= ZERO_VOLTAGE * vn) throw Object.assign(new RangeError(`Zero voltage on phase branch ${branch + 1} of load ${name}: its constant-current or constant-power share is undefined`), { code: 'ZERO_BRANCH_VOLTAGE', load: name, branch });
    a += ci[0] / m + cp[0] / (m * m); b += ci[1] / m + cp[1] / (m * m);
    da = -ci[0] / (m * m) - 2 * cp[0] / (m * m * m); db = -ci[1] / (m * m) - 2 * cp[1] / (m * m * m);
    mr = v.re / m; mi = v.im / m;
  }
  const kr = da * v.re + db * v.im, ki = da * v.im - db * v.re;
  return { i: c.make(a * v.re + b * v.im, a * v.im - b * v.re), J: [[a + kr * mr, b + kr * mi], [-b + ki * mr, a + ki * mi]] };
}
/** Current of branch j of a normalized load (phase pu; S = v·conj(i)/3 on the three-phase base) and its Jacobian. */
export function phaseLoadCurrent(load, j, v) {
  return zipCurrent({ P: load.p[j], Q: load.q[j], m: 1 / 3, vn: load.v0 * (load.conn === 'delta' ? SQRT3 : 1), zip: load.zip && { p: load.zip.p[j], q: load.zip.q[j] } }, v, load.id, j);
}

/**
 * Solve a three-phase load flow. `network` is that of `solveThreePhaseNetwork`; each bus is `{id, type:'slack', voltage:[3]}` or
 * `{id, type:'pq', loads:[{id?, conn, p:[3], q:[3], zip?, v0?, zn?}]}`. Matrices and slack voltages use `representation`; loads are
 * always per phase: a, b, c in Y and ab, bc, ca in delta.
 */
export function solveThreePhaseFlow(network, options = {}) {
  const { buses, branches, representation = 'abc' } = network;
  const tolerance = options.tolerance ?? 1e-9, maxIter = options.maxIter ?? 50;
  if (options.method !== undefined && options.method !== 'newton-raphson') throw new RangeError('Three-phase load flow only supports newton-raphson');
  if (!Number.isFinite(tolerance) || tolerance <= 0 || !Number.isInteger(maxIter) || maxIter < 1) throw new RangeError('Invalid load flow options');
  if (!Array.isArray(buses) || !Array.isArray(branches)) throw new TypeError('Invalid three-phase network');
  const toAbc = (m) => (m === undefined ? undefined : transformPhaseMatrix(m, representation, 'abc'));
  const abc = { representation: 'abc', buses: buses.map((b) => ({ id: b.id, ...(b.shunt === undefined ? {} : { shunt: toAbc(b.shunt) }) })),
    branches: branches.map((b) => ({ ...b, z: toAbc(b.z), ...(b.yShunt === undefined ? {} : { yShunt: toAbc(b.yShunt) }), ...(b.tap === undefined ? {} : { tap: toAbc(b.tap) }) })) };
  const fixed = new Map(), loads = [];
  for (const b of buses) {
    if (b.type === 'slack') fixed.set(b.id, transformPhasor(b.voltage, representation, 'abc'));
    else if (b.type !== 'pq') throw new RangeError('Three-phase load flow supports slack and pq buses only: ' + b.id);
    if (b.loads !== undefined && !Array.isArray(b.loads)) throw new TypeError('Invalid loads at bus: ' + b.id);
    (b.loads ?? []).forEach((l, k) => loads.push(normalizeLoad(l, b.id, k)));
  }
  if (new Set(loads.map((l) => l.id)).size !== loads.length) throw new RangeError('Duplicate load');
  const { Y, ids } = buildThreePhaseYbus(abc), index = new Map(ids.map((id, i) => [id, i]));
  // no-load solution: a start that already carries the transformer phase shifts (and checks that every island has a reference)
  const start = solveThreePhaseNetwork(abc, { voltages: fixed });
  const V0 = start.buses.flatMap((b) => b.voltage), at = new Array(V0.length).fill(-1), free = [];
  ids.forEach((id, i) => { if (!fixed.has(id)) for (let k = 0; k < 3; k++) { at[3 * i + k] = free.length; free.push(3 * i + k); } });
  // each neutral that is not solidly grounded is one more node
  let size = free.length;
  for (const l of loads) l.neutral = l.conn === 'Y' && l.active && (l.zn === null || c.abs(l.zn) > 0) ? size++ : -1;
  const unpack = (x) => { const V = V0.slice(); free.forEach((n, k) => { V[n] = c.make(x[2 * k], x[2 * k + 1]); }); return V; };
  const each = (x, V, f) => {
    for (const l of loads) if (l.active) {
      const vn = l.neutral < 0 ? z() : c.make(x[2 * l.neutral], x[2 * l.neutral + 1]), base = 3 * index.get(l.bus);
      BRANCHES[l.conn].forEach(([p, q], j) => {
        const v = c.sub(V[base + p], q === null ? vn : V[base + q]);
        f(l, j, v, at[base + p], q === null ? l.neutral : at[base + q], vn);
      });
    }
  };
  const residual = (x) => {
    const V = unpack(x), F = new Array(2 * size).fill(0);
    free.forEach((n, k) => { let re = 0, im = 0; Y[n].forEach((y, j) => { re += y.re * V[j].re - y.im * V[j].im; im += y.re * V[j].im + y.im * V[j].re; }); F[2 * k] = re; F[2 * k + 1] = im; });
    each(x, V, (l, j, v, p, q) => {
      const { i } = phaseLoadCurrent(l, j, v);
      if (p >= 0) { F[2 * p] += i.re; F[2 * p + 1] += i.im; }
      if (q >= 0) { F[2 * q] -= i.re; F[2 * q + 1] -= i.im; }
    });
    for (const l of loads) if (l.neutral >= 0 && l.zn !== null) { const i = c.div(c.make(x[2 * l.neutral], x[2 * l.neutral + 1]), l.zn); F[2 * l.neutral] += i.re; F[2 * l.neutral + 1] += i.im; }
    return F;
  };
  const add = (J, r, k, g, h, sign = 1) => { J[2 * r][2 * k] += sign * g; J[2 * r][2 * k + 1] -= sign * h; J[2 * r + 1][2 * k] += sign * h; J[2 * r + 1][2 * k + 1] += sign * g; };
  const jacobian = (x) => {
    const V = unpack(x), J = Array.from({ length: 2 * size }, () => new Array(2 * size).fill(0));
    free.forEach((n, r) => free.forEach((m, k) => add(J, r, k, Y[n][m].re, Y[n][m].im)));
    each(x, V, (l, j, v, p, q) => {
      const D = phaseLoadCurrent(l, j, v).J;
      for (const [r, sr] of [[p, 1], [q, -1]]) if (r >= 0) for (const [k, sk] of [[p, 1], [q, -1]]) if (k >= 0)
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) J[2 * r + a][2 * k + b] += sr * sk * D[a][b];
    });
    for (const l of loads) if (l.neutral >= 0 && l.zn !== null) { const y = c.div(c.make(1), l.zn); add(J, l.neutral, l.neutral, y.re, y.im); }
    return J;
  };
  const x0 = [...free.flatMap((n) => [V0[n].re, V0[n].im]), ...new Array(2 * (size - free.length)).fill(0)];
  const orDead = (f, dead) => { try { return f(); } catch (e) { if (e.code !== 'ZERO_BRANCH_VOLTAGE') throw e; return dead(e); } };
  // a de-energized branch with a constant-current or constant-power share stops the solution with its reason; what is reported then is the no-load state
  const r = orDead(() => {
    if (size) return fsolve(residual, x0, { jacobian, tolFun: tolerance, maxIter, lineSearch: options.lineSearch ?? true });
    each([], V0, (l, j, v) => phaseLoadCurrent(l, j, v));
    return { x: [], exitflag: 1, output: { history: [0], message: '' } };
  }, (e) => ({ x: x0, exitflag: -1, output: { history: [], message: e.message } }));
  const V = unpack(r.x), out = (v) => transformPhasor(v, 'abc', representation);
  // every voltage is known now: the shared evaluation gives branch currents, powers and losses
  const state = solveThreePhaseNetwork({ ...network, buses: network.buses.map(({ id, shunt }) => ({ id, ...(shunt === undefined ? {} : { shunt }) })), representation },
    { voltages: new Map(ids.map((id, i) => [id, out(V.slice(3 * i, 3 * i + 3))])) });
  const results = new Map(loads.map((l) => [l.id, { id: l.id, bus: l.bus, conn: l.conn, voltage: [z(), z(), z()], current: [z(), z(), z()], power: [z(), z(), z()], lineCurrent: [z(), z(), z()], neutralVoltage: l.conn === 'Y' ? z() : null, neutralCurrent: l.conn === 'Y' ? z() : null }]));
  each(r.x, V, (l, j, v, p, q, vn) => {
    const o = results.get(l.id), { i } = orDead(() => phaseLoadCurrent(l, j, v), () => ({ i: z() })), [from, to] = BRANCHES[l.conn][j];
    o.voltage[j] = v; o.current[j] = i; o.power[j] = c.scale(c.mul(v, c.conj(i)), 1 / 3);
    o.lineCurrent[from] = c.add(o.lineCurrent[from], i);
    if (to === null) { o.neutralVoltage = vn; o.neutralCurrent = c.add(o.neutralCurrent, i); } else o.lineCurrent[to] = c.sub(o.lineCurrent[to], i);
  });
  let converged = r.exitflag === 1, reason = converged ? '' : r.output.message;
  if (converged && V.some((v) => c.abs(v) < 1e-10)) { converged = false; reason = 'Zero-voltage solution'; }
  const threshold = 0.8, warnings = [], busResults = state.buses.map(({ referenceInjection, ...b }, i) => {
    const v = V.slice(3 * i, 3 * i + 3), [, v1, v2] = transformPhasor(v, 'abc', '012'), vm = Math.min(...v.map(c.abs));
    if (converged && vm < threshold) warnings.push({ code: 'LOW_VOLTAGE', id: b.id, vm, threshold });
    return { ...b, type: buses[i].type, unbalance: c.abs(v1) > 0 ? c.abs(v2) / c.abs(v1) : null };
  });
  return { converged, reason, method: 'newton-raphson', representation, iterations: Math.max(0, r.output.history.length - 1), history: r.output.history, residual: r.output.history.at(-1) ?? null,
    warnings, buses: busResults, branches: state.branches, loads: [...results.values()] };
}
