/** Balanced positive-sequence AC load flow in pu. Net generation minus load
 * at a bus is positive. See docs/SEP-LOAD-FLOW.md. */
import { buildYbus, solvePhasorNetwork } from './phasor-network.js';
import { fsolve } from '../core/solvers.js';
import * as c from '../core/complex.js';
import { radialSweep, roundingFloor, sweepIterations } from './radial-sweep.js';

const finite = (x, name) => {
  if (!Number.isFinite(x)) throw new RangeError('Invalid ' + name);
  return x;
};
function voltage(x, name) {
  if (!x || !Number.isFinite(x.re) || !Number.isFinite(x.im) || !Number.isFinite(c.abs(x)) || c.abs(x) === 0)
    throw new RangeError('Invalid voltage: ' + name);
  return c.make(x.re, x.im);
}
const maxAbs = a => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/** Bus power from Ybus and rectangular voltage. */
function powers(Y, V) {
  return Y.map((row, i) => {
    let re = 0, im = 0;
    row.forEach((y, j) => {
      re += y.re * V[j].re - y.im * V[j].im;
      im += y.re * V[j].im + y.im * V[j].re;
    });
    const { re: r, im: t } = V[i];
    return { ir: re, ii: im, p: r * re + t * im, q: t * re - r * im };
  });
}
/** Verify references and return each bus's normalized slack phasor (that of the first slack of the island). */
function islandReferences(ids, stamps, b, multiple) {
  const a = ids.map(() => []);
  for (const { f, t } of stamps) { a[f].push(t); a[t].push(f); }
  const seen = new Set(), references = new Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    if (seen.has(i)) continue;
    const q = [i]; seen.add(i);
    for (let j = 0; j < q.length; j++) for (const k of a[q[j]]) {
      if (!seen.has(k)) { seen.add(k); q.push(k); }
    }
    const slacks = q.filter(k => b[k].type === 'slack');
    if (multiple ? slacks.length < 1 : slacks.length !== 1)
      throw new RangeError((multiple ? 'At least' : 'Exactly') + ' one slack bus required in island: ' + q.map(k => ids[k]).join(', '));
    const v = b[slacks[0]].initial, mag = c.abs(v);
    const direction = c.make(v.re / mag, v.im / mag);
    for (const k of q) references[k] = direction;
  }
  return references;
}
function fractions(a, name) {
  if (!Array.isArray(a) || a.length !== 3 || a.some(x=>!Number.isFinite(x)||x<0) ||
      Math.abs(a.reduce((s,x)=>s+x,0)-1)>1e-12) throw new RangeError('Invalid ZIP fractions: '+name);
  return a.slice();
}
/** ZIP law p, q at voltage magnitude m, and its derivatives with m; `law(m)` replaces it (a machine). */
function zipPower({p,q,zip,v0=1,law}, m) {
  if (law) return law(m);
  if (!zip) return { p,q,dp:0,dq:0 };
  const [zp,ip,pp]=zip.p, [zq,iq,pq]=zip.q, u=m/v0;
  return { p:p*(zp*u*u+ip*u+pp), q:q*(zq*u*u+iq*u+pq), dp:p*(2*zp*u+ip)/v0, dq:q*(2*zq*u+iq)/v0 };
}
/** Net injection of a bus: its own p, q minus the loads connected to it (positive absorbs). */
function demand(b, v) {
  const m = Math.hypot(v.re,v.im), d = zipPower(b, m);
  for (const l of b.loads) { const x=zipPower(l,m); d.p-=x.p; d.q-=x.q; d.dp-=x.dp; d.dq-=x.dq; }
  return d;
}
function loadSpec(l, bus, k) {
  if (!l || typeof l !== 'object') throw new TypeError('Invalid load at bus: ' + bus);
  const id = l.id ?? `${bus}.load${k+1}`, v0 = l.v0 ?? 1;
  if (typeof id !== 'string' || !id.length) throw new TypeError('Invalid load at bus: ' + bus);
  if (!Number.isFinite(v0) || v0 <= 0) throw new RangeError('Invalid load reference voltage: ' + id);
  if (l.law !== undefined && typeof l.law !== 'function') throw new TypeError('Invalid load law: ' + id);
  return { id, p:finite(l.p, id + '.p'), q:finite(l.q, id + '.q'), v0, law:l.law,
    zip: l.zip === undefined ? null : {p:fractions(l.zip?.p,id+'.zip.p'),q:fractions(l.zip?.q,id+'.zip.q')} };
}
function specs(bus) {
  if (bus.loads !== undefined && !Array.isArray(bus.loads)) throw new TypeError('Invalid loads at bus: ' + bus.id);
  const b = { ...bus, loads: (bus.loads ?? []).map((l,k) => loadSpec(l, bus.id, k)) };
  if (!['slack', 'pq', 'pv'].includes(b.type)) throw new RangeError('Unknown bus type: ' + b.id);
  if (b.zip !== undefined && b.type !== 'pq') throw new RangeError('ZIP only supported on PQ buses: '+b.id);
  if (b.type === 'slack') return { ...b, initial: voltage(b.voltage, b.id) };
  const p = finite(b.p, b.id + '.p');
  if (b.type === 'pq') return { ...b, p, q: finite(b.q, b.id + '.q'),
    zip: b.zip === undefined ? null : {p:fractions(b.zip?.p,b.id+'.zip.p'),q:fractions(b.zip?.q,b.id+'.zip.q')},
    initial: b.initial == null ? null : voltage(b.initial, b.id) };
  const vm = finite(b.vm, b.id + '.vm');
  if (vm <= 0) throw new RangeError('Nonpositive PV magnitude: ' + b.id);
  const qMin = b.qMin === undefined ? -Infinity : finite(b.qMin, b.id + '.qMin');
  const qMax = b.qMax === undefined ? Infinity : finite(b.qMax, b.id + '.qMax');
  if (qMin > qMax) throw new RangeError('Reversed Q limits: ' + b.id);
  const initial = b.initial == null ? null : voltage(b.initial, b.id);
  return { ...b, p, vm, qMin, qMax, initial, originalType: 'pv' };
}
function problem(Y, b, free, base) {
  const pack = V => free.flatMap(i => [V[i].re, V[i].im]);
  const unpack = x => {
    const V = base.slice();
    free.forEach((i,k) => { V[i] = { re:x[2*k], im:x[2*k+1] }; });
    return V;
  };
  const mismatch = V => {
    const ps = powers(Y, V);
    return free.flatMap(i => {
      const d=demand(b[i],V[i]);
      return [ps[i].p-d.p,b[i].type==='pv' ? V[i].re**2+V[i].im**2-b[i].vm**2 : ps[i].q-d.q];
    });
  };
  const jacobian = x => {
    const V = unpack(x), ps = powers(Y, V), rows = [];
    for (const i of free) {
      const { re:r, im:t } = V[i], { ir, ii } = ps[i], dp = [], dq = [];
      const dm=demand(b[i],V[i]), m=Math.hypot(r,t), dr=m>0?r/m:0, dt=m>0?t/m:0;
      for (const j of free) {
        const { re:g, im:h } = Y[i][j], d = i === j ? 1 : 0;
        dp.push(d*(ir-dm.dp*dr) + r*g + t*h, d*(ii-dm.dp*dt) - r*h + t*g);
        if (b[i].type === 'pv') dq.push(2*d*r,2*d*t);
        else dq.push(d*(-ii-dm.dq*dr) + t*g - r*h, d*(ir-dm.dq*dt) - t*h - r*g);
      }
      rows.push(dp,dq);
    }
    return rows;
  };
  return { pack, unpack, mismatch, jacobian };
}
function gs(Y, b, free, initial, opts, mismatch) {
  const V = initial.slice(), history = [maxAbs(mismatch(V))];
  for (let k = 0; k < opts.maxIter && history.at(-1) > opts.tolerance; k++) {
    for (const i of free) {
      const v = V[i], y = Y[i][i];
      if (c.abs(y) === 0 || c.abs(v) < 1e-12) return { V, history, converged:false, reason:'singular GS update' };
      let sum = c.make();
      for (let j = 0; j < V.length; j++) if (j !== i) sum = c.add(sum,c.mul(Y[i][j],V[j]));
      const d=demand(b[i],v);
      const q = b[i].type === 'pv' ? c.mul(v,c.conj(c.add(sum,c.mul(y,v)))).im : d.q;
      const raw = c.div(c.sub(c.conj(c.div(c.make(d.p,q),v)),sum),y);
      let next = c.add(v,c.scale(c.sub(raw,v),opts.accel));
      if (b[i].type === 'pv') {
        if (c.abs(next) < 1e-12) return { V, history, converged:false, reason:'zero PV update' };
        next = c.scale(next,b[i].vm/c.abs(next));
      }
      V[i] = next;
    }
    history.push(maxAbs(mismatch(V)));
    if (!Number.isFinite(history.at(-1))) return { V, history, converged:false, reason:'nonfinite residual' };
  }
  return { V, history, converged:history.at(-1)<=opts.tolerance, reason:'iteration limit' };
}

/** Backward/forward sweep from the voltages without load (docs/SEP-RADIAL-SWEEP.md). */
function bfs(Y, b, free, initial, opts, mismatch) {
  const G = free.map(i => free.map(j => Y[i][j])), at = new Map(free.map((i,k) => [i,k]));
  const near = b.flatMap((x,i) => x.type === 'slack' ? free.filter(j => c.abs(Y[i][j]) > 0).map(j => at.get(j)) : []);
  const full = v => { const V = initial.slice(); free.forEach((i,k) => { V[i] = v[k]; }); return V; };
  const current = (v,loaded) => { const V = full(v); return free.map(i => {
    const sum = V.reduce((s,x,j) => c.add(s,c.mul(Y[i][j],x)),c.make());
    if (!loaded) return sum;
    const d = demand(b[i],V[i]);
    return c.sub(sum,c.conj(c.div(c.make(d.p,d.q),V[i])));
  }); };
  const sweep = radialSweep(G,free.map((_,k) => [k]),near), zero = free.map(() => c.make());
  const r = sweepIterations({ sweep, V:sweep.solve(current(zero,false).map(x => c.scale(x,-1))), mismatch:v => current(v,true),
    measure:v => maxAbs(mismatch(full(v))), tolerance:Math.max(opts.tolerance,roundingFloor(G)), maxIter:opts.maxIter });
  return { ...r, V:full(r.V) };
}
/** Radial: as many joined pairs of buses as a tree has, without parallel branches. */
function requireRadial(stamps, n) {
  const parent = Array.from({ length:n },(_,i) => i), find = i => { while (parent[i] !== i) i = parent[i]; return i; };
  for (const { f, t } of stamps) {
    const p = find(f), q = find(t);
    if (p === q) throw new RangeError('The sweep needs a radial network');
    parent[p] = q;
  }
}

/** Solve AC power flow. Exactly one slack per connected island (at least one with
 * `multipleReferences`: several ideal sources in the same island). PQ/PV values
 * are net bus injections, before the `loads` of the bus (positive absorbs). PV Q limits use monotone PV->PQ switching and reject
 * a final active limit inconsistent with the intended voltage regulation. */
export function solveLoadFlow(network, options = {}) {
  const { Y, ids, stamps } = buildYbus(network);
  const b = network.buses.map(specs);
  if (new Set(b.flatMap(x => x.loads.map(l => l.id))).size !== b.reduce((n,x) => n + x.loads.length, 0)) throw new RangeError('Duplicate load');
  const references = islandReferences(ids,stamps,b,options.multipleReferences === true);
  const method = options.method ?? 'newton-raphson', tolerance = options.tolerance ?? 1e-9;
  const maxIter = options.maxIter ?? ({ 'gauss-seidel':1000, sweep:200 }[method] ?? 50);
  const accel = options.accel ?? 1;
  if (!['newton-raphson','gauss-seidel','sweep'].includes(method) || !Number.isFinite(tolerance) || tolerance <= 0 ||
      !Number.isInteger(maxIter) || maxIter < 1 || !Number.isFinite(accel) || accel <= 0 || accel >= 2)
    throw new RangeError('Invalid load flow options');
  const opts = { tolerance,maxIter,accel };
  if (method === 'sweep') {
    requireRadial(stamps,ids.length);
    if (b.some(x => x.type === 'pv')) throw new RangeError('The sweep does not support PV buses');
  }
  const free = b.map((x,i) => x.type === 'slack' ? -1 : i).filter(i => i >= 0);
  // A flat start is relative to each island's slack, not absolute zero.
  // Explicit initial phasors (including PV magnitude) are never rotated or normalized.
  let V = b.map((x,i) => x.initial ?? c.scale(references[i], x.type === 'pv' ? x.vm : 1));
  const passes = [], limits = [];
  let converged = false, reason = '';
  for (let pass = 0; pass <= free.length; pass++) {
    const p = problem(Y,b,free,V);
    let result;
    if (!free.length) result = { V, history:[0], converged:true };
    else if (method !== 'newton-raphson') {
      try { result = (method === 'sweep' ? bfs : gs)(Y,b,free,V,opts,p.mismatch); }
      catch (e) { result = { V, history:[maxAbs(p.mismatch(V))], converged:false, reason:e.message }; }
    } else {
      const r = fsolve(x => p.mismatch(p.unpack(x)),p.pack(V),{
        jacobian:p.jacobian,tolFun:tolerance,maxIter,lineSearch: options.lineSearch ?? true
      });
      result = { V:p.unpack(r.x), history:r.output.history, converged:r.exitflag === 1, reason:r.output.message };
    }
    V = result.V;
    passes.push({ iterations:result.history.length-1, residual:result.history.at(-1), history:result.history });
    if (!result.converged) { reason = result.reason; break; }
    const ps = powers(Y,V);
    let changed = false;
    for (const i of free) if (b[i].type === 'pv') {
      const q = ps[i].q - demand({ p:0,q:0,loads:b[i].loads },V[i]).q;   // the limits are of the source: the loads of the bus are apart
      const bound = q > b[i].qMax + tolerance ? 'max' : q < b[i].qMin - tolerance ? 'min' : null;
      if (bound) {
        b[i] = { ...b[i], type:'pq', q:bound === 'max' ? b[i].qMax : b[i].qMin, bound };
        limits.push({ id:ids[i], bound, q:b[i].q }); changed = true;
      }
    }
    if (changed) continue;
    converged = true;
    for (const i of free) if (b[i].bound) {
      const vm = c.abs(V[i]), target = b[i].vm;
      if (b[i].bound === 'max' ? vm > target+tolerance : vm < target-tolerance) {
        converged = false; reason = 'Inconsistent active Q limit at ' + ids[i]; break;
      }
    }
    if (converged && free.some(i => c.abs(V[i]) < 1e-10)) { converged = false; reason = 'Zero-voltage solution'; }
    break;
  }
  // Report the physical candidate without claiming convergence. All known
  // voltages call the shared branch evaluation; no second nonlinear solve.
  const state = solvePhasorNetwork(network,{ voltages:new Map(ids.map((id,i)=>[id,V[i]])) });
  // A small residual alone cannot distinguish a high- from low-voltage root.
  // Heuristic screening threshold, not a grid-code limit or stability certificate.
  const threshold = 0.8;
  const warnings = converged ? state.buses.flatMap(({ id, voltage }) => {
    const vm = c.abs(voltage);
    return vm < threshold ? [{ code:'LOW_VOLTAGE', id, vm, threshold }] : [];
  }) : [];
  return { converged, reason: converged ? '' : reason, method, passes, limits, warnings,
    residual:passes.at(-1).residual,
    buses:state.buses.map(({ referenceInjection, ...x },i)=>({...x,type:b[i].type, specifiedType:network.buses[i].type})),
    loads:b.flatMap((x,i) => x.loads.map(l => { const d = zipPower(l,c.abs(V[i])); return { id:l.id, bus:ids[i], power:c.make(d.p,d.q) }; })),
    branches:state.branches };
}
