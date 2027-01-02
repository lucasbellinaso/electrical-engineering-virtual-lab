/**
 * Multi-stage integration of the `integrator` blocks over the signal loop (docs/FAST-SIM.md section 14): `heun` (predictor-corrector),
 * `rk4` and `rosenbrock` (ROS2, linearly implicit). All integrators that use such a rule are advanced TOGETHER: the derivative function
 * F(t, x) = inputs of those integrators is evaluated by re-running the blocks of the loop (the blocks that lie on a path from an integrator
 * output back to an integrator input) at the stage states; every other block, the sampled blocks (Ts > 0), the networks and the sensors keep
 * their value of the step (zero-order hold). Blocks whose output is not a pure function of their inputs and states are not re-run
 * (STAGE_UNSAFE); a `script` with Ts = 0 is called once per evaluation, so it must not keep `persistent` state if it sits in the loop.
 * @module fastsim/multistage
 */
import { BLOCKS, DOMAIN_TS, integratorGate, integratorLimits, limitBy } from './blocks.js';

/** Types whose `output` has side effects (latches, events, internal state): never re-run inside a step. */
const STAGE_UNSAFE = new Set(['timer', 'sample_hold', 'edge_detect', 'counter', 'fsm', 'pwm', 'deadtime', 'compare', 'relay', 'gatedelay', 'backlash', 'rate_limiter', 'dynamic_saturation', 'zoh', 'sampler', 'delay', 'delayn', 'quantizer_s', 'circbuf', 'dtf', 'dss', 'dfilter', 'probe', 'to_file']);
const GAMMA = 1 + 1 / Math.SQRT2;   // ROS2 (Verwer): L-stable, order 2

/** Solves A x = b (dense, partial pivoting); A is n*n row-major and is overwritten. */
function solve(A, b, n) {
  for (let c = 0; c < n; c++) {
    let p = c, m = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > m) { m = v; p = r; } }
    if (!(m > 0)) throw new Error('fastsim: integrator rosenbrock: matriz (I - γ·dt·J) singular');
    if (p !== c) { for (let j = 0; j < n; j++) { const t = A[c * n + j]; A[c * n + j] = A[p * n + j]; A[p * n + j] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    for (let r = c + 1; r < n; r++) {
      const f = A[r * n + c] / A[c * n + c];
      if (f !== 0) { for (let j = c; j < n; j++) A[r * n + j] -= f * A[c * n + j]; b[r] -= f * b[c]; }
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) { let v = b[r]; for (let j = r + 1; j < n; j++) v -= A[r * n + j] * x[j]; x[r] = v / A[r * n + r]; }
  return x;
}

/** @returns {{step:Function, info:object}|null} null when no integrator uses a multi-stage rule. */
export function createMultiStage(plan, inst, c, log = () => {}) {
  const G = inst.filter((b) => (b.type === 'integrator' || b.type === 'nlss') && b.state.ms);   // nlss (contínuo): ẋ = f(x,u,t) via BLOCKS.nlss.deriv; integrators have the priority in choosing the method
  if (!G.length) return null;
  const method = (G.find((b) => b.type === 'integrator') ?? G[0]).state.ms;
  if (G.some((b) => b.state.ms !== method)) log(`aviso: integradores/blocos nlss com métodos diferentes; todos usam ${method}`);
  /* the loop: blocks on a path from a group output to a group input, through re-runnable blocks only */
  const okBlock = (b) => !STAGE_UNSAFE.has(b.type) && (DOMAIN_TS.has(b.type) || !(Number(b.pb.params?.Ts ?? 0) > 0)) && BLOCKS[b.type].sampleTime(b.pb.params) === 0;
  const inG = new Set(G);
  const consumers = new Map(), driver = new Map();
  inst.forEach((b) => { b.pb.inSig.forEach((s) => { (consumers.get(s) ?? consumers.set(s, []).get(s)).push(b); }); b.pb.outSig.forEach((s) => driver.set(s, b)); });
  const fwd = new Set(), bwd = new Set();
  const walkF = (b) => { for (const s of b.pb.outSig) for (const n of consumers.get(s) ?? []) if (!fwd.has(n) && !inG.has(n) && okBlock(n)) { fwd.add(n); walkF(n); } };
  const walkB = (b) => { for (const s of b.pb.inSig) { const n = driver.get(s); if (n && !bwd.has(n) && !inG.has(n) && okBlock(n)) { bwd.add(n); walkB(n); } } };
  for (const g of G) { walkF(g); walkB(g); }
  const L = inst.filter((b) => fwd.has(b) && bwd.has(b));
  const touched = [...new Set([...G, ...L].flatMap((b) => b.outs))];
  const saved = touched.map((a) => new Float64Array(a.length));
  /* state vector layout */
  const widths = G.map((g) => g.state.x.length), n = widths.reduce((a, b) => a + b, 0);
  const off = []; { let o = 0; for (const w of widths) { off.push(o); o += w; } }
  const getX = (x) => { G.forEach((g, i) => x.set(g.state.x, off[i])); };
  const setX = (x) => { G.forEach((g, i) => { for (let j = 0; j < widths[i]; j++) g.state.x[j] = x[off[i] + j]; }); };
  const readF = (f) => { G.forEach((g, i) => { if (g.type === 'nlss') { g.B.deriv(g.state, g.ins, c.t, f, off[i]); return; } const u = g.ins[0], paused = !g.state.ext && integratorGate(g.ins, g.state.wrap) !== 0; for (let j = 0; j < widths[i]; j++) f[off[i] + j] = paused ? 0 : g.state.gain * u[u.length === 1 ? 0 : j]; }); };   // pausa e reset: derivada nula (o reset recoloca x0 no update)
  const x0 = new Float64Array(n), xs = new Float64Array(n), f1 = new Float64Array(n), f2 = new Float64Array(n), f3 = new Float64Array(n), f4 = new Float64Array(n), xn = new Float64Array(n);
  let evals = 0, stageStart = 0;
  /** F(t0 + tau, x) into f (the signals are left at the stage values; step() restores them). */
  const F = (x, tau, f) => {
    setX(x); c.t = stageStart + tau; c.stage = true; evals++;
    for (const g of G) g.B.output(g.state, g.ins, g.outs, c);
    for (const b of L) b.B.output(b.state, b.ins, b.outs, c);
    c.stage = false;
    readF(f);
  };
  const axpy = (out, a, y, k) => { for (let i = 0; i < n; i++) out[i] = a[i] + y * k[i]; };
  function step() {
    const h = c.dt, t0 = c.t;
    stageStart = t0;
    touched.forEach((a, i) => saved[i].set(a));
    getX(x0); readF(f1);
    if (method === 'euler') {
      for (let i = 0; i < n; i++) xn[i] = x0[i] + h * f1[i];
    } else if (method === 'heun') {
      axpy(xs, x0, h, f1); F(xs, h, f2);
      for (let i = 0; i < n; i++) xn[i] = x0[i] + 0.5 * h * (f1[i] + f2[i]);
    } else if (method === 'rk4') {
      axpy(xs, x0, h / 2, f1); F(xs, h / 2, f2);
      axpy(xs, x0, h / 2, f2); F(xs, h / 2, f3);
      axpy(xs, x0, h, f3); F(xs, h, f4);
      for (let i = 0; i < n; i++) xn[i] = x0[i] + h / 6 * (f1[i] + 2 * f2[i] + 2 * f3[i] + f4[i]);
    } else {   // rosenbrock (ROS2): (I - γhJ) k1 = f(x); (I - γhJ) k2 = f(x + h k1) - 2 k1; x+ = x + 1.5 h k1 + 0.5 h k2
      const J = new Float64Array(n * n), fj = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const d = 1e-7 * Math.max(1, Math.abs(x0[j]));
        xs.set(x0); xs[j] += d; F(xs, 0, fj);
        for (let i = 0; i < n; i++) J[i * n + j] = (fj[i] - f1[i]) / d;
      }
      const W = () => { const m = new Float64Array(n * n); for (let i = 0; i < n * n; i++) m[i] = -GAMMA * h * J[i]; for (let i = 0; i < n; i++) m[i * n + i] += 1; return m; };
      const k1 = solve(W(), Float64Array.from(f1), n);
      axpy(xs, x0, h, k1); F(xs, h, f2);
      const r2 = new Float64Array(n); for (let i = 0; i < n; i++) r2[i] = f2[i] - 2 * k1[i];
      const k2 = solve(W(), r2, n);
      for (let i = 0; i < n; i++) xn[i] = x0[i] + 1.5 * h * k1[i] + 0.5 * h * k2[i];
    }
    G.forEach((g, i) => {
      const st = g.state;
      if (g.type === 'nlss') { for (let j = 0; j < widths[i]; j++) st.x[j] = xn[off[i] + j]; return; }
      for (let j = 0; j < widths[i]; j++) {
        const [lo, hi] = integratorLimits(st, g.ins);
        st.x[j] = limitBy(st, xn[off[i] + j], lo[lo.length === 1 ? 0 : j], hi[hi.length === 1 ? 0 : j]);
      }
    });
    touched.forEach((a, i) => a.set(saved[i]));
    c.t = t0;
  }
  return { step, info: { method, n, loopBlocks: L.map((b) => b.pb.id), get evaluations() { return evals; } } };
}
