/** Unbalanced AC load flow on single-phase nodes (current-injection Newton). Unlike three-phase-flow.js, a node is one conductor, so delta windings, neutrals and
 * ungrounded parts need no 3x3 approximation. SI in, SI out; per unit only inside. See docs/SEP-FLOW-CANVAS.md.
 *
 * `nodalThevenin` gives the impedance seen from groups of nodes of the same network without loads (short circuit, docs/SEP-SHORT-CIRCUIT.md).
 *
 * network: `{Sbase, nodes, fixed, elements, loads}`
 *  - nodes `[{id, V}]`: V = nominal RMS voltage to the reference (scale only). The reference is `null` wherever a node id is expected.
 *  - fixed `Map(id -> complex)`: ideal voltages.
 *  - elements `[{id, nodes, Y, J?, links}]`: current INTO the element at its nodes, I = Y·V − J; `links` = groups of positions in `nodes` with a galvanic path between them.
 *  - loads `[{id, nodes, parts:[{t, u, m, P, Q, vn, zip?, law?}]}]`: each part sees v = Σ t·V and absorbs i, the node k receives u·i, and P + jQ = m·v·conj(i) with the ZIP law on |v|/vn.
 *    `law(v)` replaces it: `{i, J}`, the current and its real 2x2 Jacobian (a machine); P and Q are then only the start.
 */
import * as c from '../core/complex.js';
import { csolve, czeros } from '../core/cmatrix.js';
import { fsolve } from '../core/solvers.js';
import { radialSweep, roundingFloor, sweepIterations } from './radial-sweep.js';
import { zipCurrent } from './three-phase-flow.js';

/** Current of a part of a load at voltage v and its Jacobian. */
const partCurrent = (p, v, name, branch) => (p.law ? p.law(v) : zipCurrent(p, v, name, branch));
const zero = () => c.make(), EPS = 2 ** -52;
/** Above this voltage (pu) the linear solution is that of a singular network. */
const RUNAWAY = 1e3;
/** Relative rounding of the sum of the currents of a source whose nodes it joins itself (a Norton equivalent): its own currents cancel, whatever their size. */
const ROUNDING = 1e-12;
/** The same for an independent current, which comes from the state of an earlier solution: its tolerance. */
const UNBALANCE = 1e-4;

/** Groups of nodes without a galvanic path to the reference: their common voltage is undefined. */
function floatingGroups(nodes, elements, loads) {
  const parent = new Map([[null, null], ...nodes.map((n) => [n.id, n.id])]), find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
  const join = (list) => { for (const x of list.slice(1)) { const a = find(list[0]), b = find(x); if (a !== b) { if (a === null) parent.set(b, a); else parent.set(a, b); } } };
  for (const e of elements) for (const g of e.links) join(g.map((k) => e.nodes[k]));
  for (const l of loads) join(l.nodes);
  const groups = new Map();
  for (const n of nodes) { const r = find(n.id); if (r !== null) groups.set(r, [...(groups.get(r) ?? []), n.id]); }
  return [...groups.values()];
}

/** Whether the sources push into an ungrounded group a net current (A), which has no way back. Each source is weighed against its own currents, so that a large balanced one does not hide a small one. */
function pushesInto(group, elements) {
  const inside = new Set(group);
  let net = zero(), slack = 0;
  for (const e of elements) {
    if (!e.J) continue;
    const at = e.nodes.map((_, k) => k).filter((k) => inside.has(e.nodes[k]) && c.abs(e.J[k]) > 0), size = at.reduce((s, k) => s + c.abs(e.J[k]), 0), own = at.reduce((s, k) => c.add(s, e.J[k]), zero());
    if (c.abs(own) <= ROUNDING * size) continue;
    net = c.add(net, own); slack += size * (e.links.some((g) => at.every((k) => g.includes(k))) ? ROUNDING : UNBALANCE);
  }
  return c.abs(net) > slack;
}

/** Nodal matrix and sources in per unit (base of each node: its nominal voltage and Sbase), with the ungrounded groups referenced; `pos[i]` = position of node i among the free ones, −1 if its voltage is fixed. */
function assemble({ Sbase, nodes, fixed = new Map(), elements, loads = [] }, trios = []) {
  const n = nodes.length, index = new Map(nodes.map((x, i) => [x.id, i]));
  if (index.size !== n || !(Sbase > 0) || nodes.some((x) => !(x.V > 0))) throw new RangeError('Invalid nodal network');
  const at = (id) => { if (id === null) return -1; const i = index.get(id); if (i === undefined) throw new RangeError('Unknown node: ' + id); return i; };
  const Vn = nodes.map((x) => x.V), Y = czeros(n, n), J = new Array(n).fill(null).map(zero);
  const stamp = (i, j, y) => { if (i >= 0 && j >= 0) Y[i][j] = c.add(Y[i][j], c.scale(y, Vn[i] * Vn[j] / Sbase)); };
  for (const e of elements) e.nodes.forEach((a, p) => {
    const i = at(a);
    e.nodes.forEach((b, q) => stamp(i, at(b), e.Y[p][q]));
    if (i >= 0 && e.J) J[i] = c.add(J[i], c.scale(e.J[p], Vn[i] / Sbase));
  });
  // An ungrounded group gets one reference: the mean of a set of nodes held at zero. The law of currents makes its current exactly zero, so no result changes, unless the sources push into the group a current without a return (`stranded`): then there is no solution.
  const held = (id) => fixed.has(id);
  const floating = new Set();
  let stranded = false;
  for (const group of floatingGroups(nodes, elements, loads)) {
    if (group.some(held)) continue;
    for (const id of group) floating.add(id);
    const trio = trios.find((t) => t.every((x) => group.includes(x))) ?? [group[0]], g = c.make(1 / trio.length);
    if (pushesInto(group, elements)) stranded = true;
    for (const a of trio) for (const b of trio) Y[at(a)][at(b)] = c.add(Y[at(a)][at(b)], g);
  }
  const free = nodes.map((_, i) => i).filter((i) => !held(nodes[i].id)), pos = new Array(n).fill(-1); free.forEach((i, k) => { pos[i] = k; });
  return { at, held, Vn, Y, J, free, pos, floating, stranded };
}

/**
 * Thévenin impedance (Ω) of a network without loads seen from each group of nodes: `Z[i][j]` = voltage to the reference at node i of the group per ampere injected at its node j, with the sources at zero.
 * `floating`: the group has no galvanic path to the reference, so only currents that add up to zero have a meaning. Returns null for a singular network.
 */
export function nodalThevenin(network, groups, options = {}) {
  const { at, Vn, Y, free, pos, floating } = assemble(network, options.trios), columns = groups.flat().map(at), rhs = free.map((i) => columns.map((j) => c.make(i === j ? Vn[j] / network.Sbase : 0)));
  let x = [];
  if (free.length) { try { x = csolve(free.map((i) => free.map((j) => Y[i][j])), rhs); } catch { return null; } }
  let first = 0;
  return groups.map((group) => {
    const start = first; first += group.length;
    return { floating: group.some((id) => floating.has(id)), Z: group.map((id) => group.map((_, k) => (pos[at(id)] < 0 ? zero() : c.scale(x[pos[at(id)]][start + k], Vn[at(id)])))) };
  });
}

/** `options.method`: 'newton-raphson' (default) or 'sweep' (radial-sweep.js), with the buses of `options.trios` as blocks and `options.roots` (node ids) as the start of the feeders. */
export function solveNodalFlow(network, options = {}) {
  const { Sbase, nodes, fixed = new Map(), elements, loads = [] } = network, tolerance = options.tolerance ?? 1e-9, sweeping = options.method === 'sweep', maxIter = options.maxIter ?? (sweeping ? 200 : 50);
  const { at, held, Vn, Y, J, free, pos, stranded } = assemble(network, options.trios);
  if (stranded) return { converged: false, singular: true, reason: 'no return path', iterations: 0, residual: null };
  const V0 = nodes.map((x, i) => (held(x.id) ? c.scale(fixed.get(x.id), 1 / Vn[i]) : zero()));
  /** Visits every part of every load: `f(load, part, idx, v, branch)` with idx = matrix index of each node, v = voltage of the part and branch = its position in the load. */
  const eachPart = (V, f) => { for (const l of loads) { const idx = l.nodes.map(at); l.parts.forEach((p, branch) => {
    const v = p.t.reduce((s, t, k) => (idx[k] < 0 ? s : c.add(s, c.mul(t, c.scale(V[idx[k]], Vn[idx[k]])))), zero());
    f(l, p, idx, v, branch);
  }); } };
  /* start of Newton (the sweep has its own): the loads as the admittance that takes their power at nominal voltage and the generation as its current at the voltages this gives. As an admittance, generation can cancel that of the network or lead to the wrong root; it is one only where nothing else fixes the voltages. */
  if (free.length && !sweeping) {
    const stamp = (takes) => {
      const A = Y.map((r) => r.slice());
      eachPart(V0, (l, p, idx) => { if (!takes(p)) return; const y = c.make(p.P / (p.m * p.vn * p.vn), -p.Q / (p.m * p.vn * p.vn)); idx.forEach((i, a) => idx.forEach((j, b) => { if (i >= 0 && j >= 0) A[i][j] = c.add(A[i][j], c.scale(c.mul(c.mul(p.u[a], y), p.t[b]), Vn[i] * Vn[j] / Sbase)); })); });
      return A;
    };
    const solve = (A, I) => {
      const rhs = free.map((i) => [V0.reduce((s, v, j) => (pos[j] < 0 ? c.sub(s, c.mul(A[i][j], v)) : s), I[i])]);
      try { const x = csolve(free.map((i) => free.map((j) => A[i][j])), rhs), V = V0.slice(); free.forEach((i, k) => { V[i] = x[k][0]; }); return free.every((i) => c.abs(V[i]) < RUNAWAY) ? V : null; } catch { return null; }
    };
    const generates = (p) => p.P < 0, A = stamp((p) => !generates(p));
    let V = solve(A, J);
    if (V && loads.some((l) => l.parts.some(generates))) {
      const I = J.slice();
      eachPart(V, (l, p, idx, v) => {
        if (!generates(p) || c.abs(v) < 1e-3 * p.vn) return;
        const i = c.conj(c.div(c.make(p.P / p.m, p.Q / p.m), v));
        idx.forEach((a, k) => { if (a >= 0) I[a] = c.sub(I[a], c.scale(c.mul(p.u[k], i), Vn[a] / Sbase)); });
      });
      V = solve(A, I);
    }
    V ??= solve(stamp(() => true), J);
    if (!V) return { converged: false, singular: true, reason: 'singular network', iterations: 0, residual: null };
    free.forEach((i) => { V0[i] = V[i]; });
  }
  const unpack = (x) => { const V = V0.slice(); free.forEach((i, k) => { V[i] = c.make(x[2 * k], x[2 * k + 1]); }); return V; };
  const residual = (x) => {
    const V = unpack(x), F = new Array(2 * free.length);
    free.forEach((i, k) => { let re = -J[i].re, im = -J[i].im; Y[i].forEach((y, j) => { re += y.re * V[j].re - y.im * V[j].im; im += y.re * V[j].im + y.im * V[j].re; }); F[2 * k] = re; F[2 * k + 1] = im; });
    eachPart(V, (l, p, idx, v, branch) => { const { i } = partCurrent(p, v, l.id, branch); idx.forEach((a, k) => { if (a >= 0 && pos[a] >= 0) { const w = c.scale(c.mul(p.u[k], i), Vn[a] / Sbase); F[2 * pos[a]] += w.re; F[2 * pos[a] + 1] += w.im; } }); });
    return F;
  };
  const jacobian = (x) => {
    const V = unpack(x), M = Array.from({ length: 2 * free.length }, () => new Array(2 * free.length).fill(0));
    free.forEach((i, r) => free.forEach((j, k) => { const y = Y[i][j]; M[2 * r][2 * k] = y.re; M[2 * r][2 * k + 1] = -y.im; M[2 * r + 1][2 * k] = y.im; M[2 * r + 1][2 * k + 1] = y.re; }));
    const real = (z, s) => [[z.re * s, -z.im * s], [z.im * s, z.re * s]], mul = (a, b) => a.map((r) => [0, 1].map((k) => r[0] * b[0][k] + r[1] * b[1][k]));
    eachPart(V, (l, p, idx, v, branch) => {
      const D = partCurrent(p, v, l.id, branch).J;
      idx.forEach((a, ka) => { if (a < 0 || pos[a] < 0) return; const L = mul(real(p.u[ka], Vn[a] / Sbase), D);
        idx.forEach((b, kb) => { if (b < 0 || pos[b] < 0) return; const G = mul(L, real(p.t[kb], Vn[b])); for (let r = 0; r < 2; r++) for (let k = 0; k < 2; k++) M[2 * pos[a] + r][2 * pos[b] + k] += G[r][k]; }); });
    });
    return M;
  };
  // the residual cannot fall below the rounding of the largest admittance
  const floor = 64 * EPS * Math.max(1, ...free.map((i) => Y[i].reduce((s, y) => s + c.abs(y), 0)));
  let r = { x: free.flatMap((i) => [V0[i].re, V0[i].im]), exitflag: 1, output: { history: [0], message: '' } };
  try { if (sweeping && free.length) r = sweepFlow(); else if (free.length) r = fsolve(residual, r.x, { jacobian, tolFun: Math.max(tolerance, floor), maxIter, lineSearch: options.lineSearch ?? true }); else eachPart(V0, (l, p, idx, v, branch) => partCurrent(p, v, l.id, branch)); }
  catch (e) { if (e.code !== 'ZERO_BRANCH_VOLTAGE') throw e; return { converged: false, reason: e.message, iterations: 0, residual: null }; }
  if (r.exitflag === 2 && r.output.history.at(-1) <= 16 * floor) r.exitflag = 1;   // the voltages no longer change and the residual is the rounding of the linear solution
  return finish(r);
  /** The same equations by sweeps, from the voltages without load. */
  function sweepFlow() {
    // a node that only loads touch (the isolated neutral of a load) has no admittance in the network: there the load gives the linear part of its current, nominal y·(z + i/2), and the rest is swept as current
    const M = Y.map((row) => row.slice()), wired = new Set(elements.flatMap((e) => e.nodes));
    eachPart(V0, (l, p, idx) => {
      if (l.nodes.every((id) => id === null || wired.has(id))) return;
      const k = 1 / (p.m * p.vn * p.vn), share = (f) => (f ? f[0] + f[1] / 2 : 0), y = c.make(k * p.P * share(p.zip?.p), -k * p.Q * share(p.zip?.q));
      idx.forEach((i, a) => idx.forEach((j, b) => { if (i >= 0 && j >= 0) M[i][j] = c.add(M[i][j], c.scale(c.mul(c.mul(p.u[a], y), p.t[b]), Vn[i] * Vn[j] / Sbase)); }));
    });
    const G = free.map((i) => free.map((j) => M[i][j])), taken = new Set(), blocks = [];
    for (const list of [...(options.trios ?? []), ...nodes.map((x) => [x.id])]) { const own = list.map((id) => pos[at(id)]).filter((k) => k >= 0 && !taken.has(k)); if (own.length) { own.forEach((k) => taken.add(k)); blocks.push(own); } }
    const roots = (options.roots ?? []).map((id) => blocks.findIndex((b) => b.includes(pos[at(id)]))).filter((k) => k >= 0), pair = (F) => free.map((_, k) => c.make(F[2 * k], F[2 * k + 1]));
    let sweep;
    try { sweep = radialSweep(G, blocks, roots); } catch { return { exitflag: 0, singular: true, output: { history: [], message: 'singular network' } }; }
    const flat = (V) => V.flatMap((v) => [v.re, v.im]), start = sweep.solve(free.map((i) => V0.reduce((s, v, j) => (pos[j] < 0 ? c.sub(s, c.mul(M[i][j], v)) : s), J[i])));
    if (!start.every((v) => c.abs(v) < RUNAWAY)) return { exitflag: 0, singular: true, output: { history: [], message: 'singular network' } };
    const s = sweepIterations({ sweep, V: start, mismatch: (V) => pair(residual(flat(V))), measure: (_, f) => Math.max(...f.map((z) => Math.max(Math.abs(z.re), Math.abs(z.im)))), tolerance: Math.max(tolerance, roundingFloor(G)), maxIter });
    return { x: flat(s.V), exitflag: s.converged ? 1 : 0, output: { history: s.history, message: s.reason } };
  }
  function finish(r) {
    const out = { converged: r.exitflag === 1, reason: r.exitflag === 1 ? '' : r.output.message, iterations: Math.max(0, r.output.history.length - 1), residual: r.output.history.at(-1) ?? null };
    if (!out.converged) return r.singular ? { ...out, singular: true } : out;
    const V = unpack(r.x), voltage = new Map(nodes.map((x, i) => [x.id, c.scale(V[i], Vn[i])])), volt = (id) => (id === null ? zero() : voltage.get(id)), net = new Map(nodes.map((x) => [x.id, zero()]));
    const drain = (list, currents) => list.forEach((id, k) => { if (id !== null) net.set(id, c.add(net.get(id), currents[k])); });
    const currents = new Map();
    for (const e of elements) { const i = e.nodes.map((_, p) => e.nodes.reduce((s, b, q) => c.add(s, c.mul(e.Y[p][q], volt(b))), e.J ? c.scale(e.J[p], -1) : zero())); currents.set(e.id, i); drain(e.nodes, i); }
    const parts = new Map(loads.map((l) => [l.id, []]));
    eachPart(V, (l, p, idx, v, branch) => { parts.get(l.id).push({ v, ...partCurrent(p, v, l.id, branch) }); });
    for (const l of loads) { const i = l.nodes.map((_, k) => l.parts.reduce((s, p, j) => c.add(s, c.mul(p.u[k], parts.get(l.id)[j].i)), zero())); currents.set(l.id, i); drain(l.nodes, i); }
    /** `fixedCurrent`: what each ideal voltage delivers to the network at its node. */
    return { ...out, voltage, currents, parts, fixedCurrent: new Map([...fixed.keys()].map((id) => [id, net.get(id)])) };
  }
}
