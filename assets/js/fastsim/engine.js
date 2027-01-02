/**
 * Laço de simulação multitaxa (docs/FAST-SIM.md, seções 1 e 5).
 *
 * Por passo elétrico k (t = k·dt): (1) saídas dos blocos em ordem topológica; (2) registro (a cada `decimation`); (3) entradas das redes
 * (fontes no ponto médio t+dt/2, estados das chaves a partir dos sinais de porta) e atualização dos estados discretos dos blocos;
 * (4) passo exato da rede elétrica, sensores, fluxo/torque do motor, perdas dos IGBTs; (5) a cada `mechDecimation` passos, rede mecânica
 * com o torque médio; (6) a cada `thermalDecimation`, rede térmica com a potência média. Sensores devolvem o valor no fim do último passo
 * da sua rede (atraso de um passo da rede para os blocos).
 * @module fastsim/engine
 */
import { gateBlock, commitTriggers } from './enable-gate.js';
import { minSamplingPeriod } from './min-ts.js';
import {traceTimerCuts, timerAdvance} from './timer.js';
import { BLOCKS, WIDGET_SINKS, sigLength, sineFactor, sampleRate, latchNext, pairEdge, outputPair } from './blocks.js';
import { solveAugmented } from '../core/matrix.js';
import { recordingStride } from '../core/recording.js';
import { createMultiStage } from './multistage.js';
import { createPeriodAccumulator } from './period-analysis.js';
import { conductionLoss, switchingEnergy, thermalParams, THERMAL_BIN } from './devices.js';
import { steadyStart } from './steady-start.js';
import { tapDriver } from './voltage-regulator.js';

/** A block can be re-evaluated off the main clock only if it is stateless and not sampled (a discrete LUT is pure but only changes at its ticks). */
const isPure = (b) => !!b.B.pure && !(b.B.sampleTime?.(b.pb.params) > 0);

/** Evaluate time sources through stateless paths only. Everything else, including
 * sampled controls, stays at the value already computed on the main clock. */
function sourceSchedule(plan, inst, sigs, c, predictive, owned) {
  const {elec, mech, therm} = plan, dt = c.dt;
  const slow = predictive ? [...(mech?.inputs ?? []), ...(therm?.inputs ?? [])] : [];
  const inputs = elec?.inputs ?? [];
  const needed = new Set([...inputs, ...slow].filter(s => s.kind === 'sig').map(s => s.sig));
  const path = [], timed = new Set(), cuts = new Map(), boundaries = new Set();
  const pass = new Set(['gain', 'sum', 'product', 'saturation', 'mux', 'demux']);
  for (let j = inst.length - 1; j >= 0; j--) {
    const b = inst[j], {inSig, outSig} = b.pb;
    if (owned?.(b) || !isPure(b) || !outSig.some(i => needed.has(i)) || outSig.some(i => plan.signals[i].rate)) continue;
    if (!b.B.start && !pass.has(b.type)) continue;
    path.push(b);
    for (const i of inSig) needed.add(i);
  }
  function add(time) {
    if (!(time > 0)) return;
    const k = Math.floor(time / dt), tau = time - k * dt;
    const eps = 8 * Number.EPSILON * Math.max(time, dt);
    if (tau <= eps || dt - tau <= eps) { boundaries.add(Math.round(time / dt)); return; }
    if (!cuts.has(k)) cuts.set(k, new Set());
    cuts.get(k).add(tau);
  }
  const shadow = sigs.slice(), stages = [];
  // Physical measurements are sampled on their own clocks. Their predicted
  // values must also reach time-dependent paths evaluated inside a step.
  const slowSignals = predictive ? [...(mech?.sensors ?? []), ...(therm?.sensors ?? [])].map(s => s.sig) : [];
  for (const i of slowSignals) shadow[i] = new Float64Array(sigs[i].length);
  let physical;
  for (const b of path.reverse()) {
    const isTimed = !!b.B.start || b.pb.inSig.some(i => timed.has(i));
    if (b.B.start) add(b.B.start(b.state));
    for (const i of b.pb.outSig) { if (isTimed) timed.add(i); shadow[i] = new Float64Array(sigs[i].length); }
    stages.push({ b, ins: b.pb.inSig.map(i => shadow[i]), outs: b.pb.outSig.map(i => shadow[i]) });
  }
  const drives = [];
  inputs.forEach((s, i) => {
    if (s.kind === 'sine') add(s.startTime);
    if (s.kind === 'sine' || (s.kind === 'sig' && timed.has(s.sig))) drives.push({s, i});
  });
  const averages = new Map();
  for (const s of slow) if (s.kind === 'sig' && timed.has(s.sig)) averages.set(s.sig, 0);
  if (!drives.length && !averages.size) return null;
  for (const [k, times] of cuts) cuts.set(k, [...times].sort((a, b) => a - b));
  const at = { dry: true, dt };
  function evaluate(tau, left) {
    at.t = c.t + tau; at.k = c.k; at.left = left;
    if (physical) for (const i of slowSignals) shadow[i][0] = physical.value(i, at.t);
    for (const {b, ins, outs} of stages) b.B.output(b.state, ins, outs, at);
  }
  return {
    cuts, boundaries, averages, electrical: drives.length > 0, driveIdx: drives.map(d => d.i),
    setPhysical(p) { physical = p; },
    sample(u, tau, left) {
      evaluate(tau, left);
      for (const {s, i} of drives) u[i] = s.kind === 'sine'
        ? s.off + s.amp * sineFactor(s, at.t, left) : shadow[s.sig][0];
    },
    prepareSlow() {
      if (!averages.size) return;
      for (const i of averages.keys()) averages.set(i, 0);
      const times = c.cuts;
      let a = 0;
      for (let j = 0; j <= (times?.length ?? 0); j++) {
        const b = times?.[j] ?? c.dt;
        evaluate((a + b) / 2, false);
        for (const i of averages.keys()) averages.set(i, averages.get(i) + shadow[i][0] * ((b - a) / c.dt));
        a = b;
      }
    },
  };
}

// Causal, bounded extrapolation from the last two updates of a slow network.
// The first interval is held, and the horizon never exceeds one network step.
function trajectory(period) {
  let value = 0, slope = 0, time = 0;
  return {
    init(v) { value = v; slope = 0; time = 0; },
    update(v, t) { slope = (v - value) / (t - time); value = v; time = t; },
    at(t) { return value + slope * Math.max(0, Math.min(period, t - time)); },
  };
}

/** Predict only the signal paths feeding physical sources. Sampled and discontinuous
 * outputs alias the current value. Never run scripts or advance a block twice. */
function physicalInputs(plan, inst, sigs, c, sources, trajectories) {
  const {elec, mech, therm} = plan;
  const inputs = net => (net?.inputs ?? []).filter(s => s.kind === 'sig');
  const needed = new Set([...inputs(elec), ...inputs(mech), ...inputs(therm)].map(s => s.sig));
  const smooth = new Set(['sine', 'ramp', 'gain', 'sum', 'product', 'saturation', 'mux', 'demux']);
  const start = sigs.slice(), next = sigs.slice(), history = [], chain = [];
  for (const i of trajectories.keys()) { start[i] = new Float64Array(sigs[i].length); next[i] = new Float64Array(sigs[i].length); }
  for (let k = inst.length - 1; k >= 0; k--) {
    const b = inst[k], {inSig, outSig} = b.pb;
    if (!outSig.some(i => needed.has(i)) || outSig.some(i => plan.signals[i].rate)) continue;
    if (b.B.extrap) {
      for (const i of outSig) history.push({i, prev: new Float64Array(sigs[i].length)});
    } else if (isPure(b) && smooth.has(b.type)) {
      chain.push(b);
      for (const i of inSig) needed.add(i);
    } else continue;
    for (const i of outSig) { start[i] = new Float64Array(sigs[i].length); next[i] = new Float64Array(sigs[i].length); }
  }
  const stages = chain.reverse().map(b => ({b, ins0: b.pb.inSig.map(i => start[i]), outs0: b.pb.outSig.map(i => start[i]), ins: b.pb.inSig.map(i => next[i]), outs: b.pb.outSig.map(i => next[i])}));
  const baseDt = c.dt, end = {dt: c.dt, dry: true}, begin = {dt: c.dt, dry: true};
  const mean = i => (start[i][0] + next[i][0]) / 2;
  // Separate accumulators even when both clocks consume the same signal.
  const slow = [...inputs(mech), ...inputs(therm)].map(s => ({s, sum: 0}));
  const averages = new Map(slow.map(a => [a.s, a]));
  return {
    next, mean, value: (i, t) => trajectories.get(i)?.at(t) ?? sigs[i][0],
    prepare() {
      end.dt = c.dt; end.t = c.t + c.dt;
      end.k = c.k + 1;
      begin.dt = c.dt; begin.t = c.t; begin.k = c.k;
      for (const [i, tr] of trajectories) { start[i][0] = tr.at(c.t); next[i][0] = tr.at(end.t); }
      for (const {i, prev} of history) {
        const cur = sigs[i];
        for (let j = 0; j < cur.length; j++) {
          start[i][j] = cur[j];
          next[i][j] = c.k ? (c.variable ? cur[j] + (cur[j] - prev[j]) * (c.dt / c.prevDt) : 2 * cur[j] - prev[j]) : cur[j];
          prev[j] = cur[j];
        }
      }
      for (const {b, ins0, outs0, ins, outs} of stages) {
        b.B.output(b.state, ins0, outs0, begin);
        b.B.output(b.state, ins, outs, end);
      }
      sources?.prepareSlow();
      for (const a of slow) a.sum += (sources?.averages.get(a.s.sig) ?? mean(a.s.sig)) * (c.dt / baseDt);
    },
    take(s, count) {
      const a = averages.get(s), value = a.sum / count;
      a.sum = 0;
      return value;
    },
  };
}

// Deadlines come from the integer sample index, never from repeated addition.
// Only times indistinguishable at this scale share a boundary.
const timeSlack = (a, b) => 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
const sameTime = (a, b) => Math.abs(a - b) <= timeSlack(a, b);
const clockKey = ({Ts, offset}) => Ts + ',' + (offset || 0);
/** A block with its own sample period inside a triggered subsystem (C8c): the trigger is its clock (enable-gate.js), not the scheduler's. */
const viaTrigger = (b) => !!b.gate?.some((g) => g.kind === 'trigger') && !!sampleRate(b.type, b.params);
function digitalClocks(blocks, dt, force = false) {
  const clocks = new Map(), owners = new Map();
  let variable = false;
  const aligned = t => sameTime(t, Math.round(t / dt) * dt);
  for (const b of blocks) {
    const rate = sampleRate(b.type, b.params);
    if (!rate || viaTrigger(b)) continue;
    const {Ts, offset} = rate;
    if (!aligned(Ts) || !aligned(offset)) variable = true;
    const key = clockKey(rate);
    if (!clocks.has(key)) clocks.set(key, {Ts, offset, index: 0, next: offset, due: offset === 0});
    owners.set(b, clocks.get(key));
  }
  if (!variable && !force) return null; // keep the integer-grid path unless another event can cut it
  const list = [...clocks.values()];
  return {
    clocks, owners,
    advance(t, end) {
      let next = end;
      for (const clock of list) {
        clock.due = sameTime(t, clock.next);
        if (clock.due) {
          clock.next = clock.offset + (++clock.index) * clock.Ts;
          if (!(clock.next > t + timeSlack(t, clock.next))) throw new Error('fastsim: resolução numérica insuficiente para o período de amostragem');
        }
        if (clock.next < next && !sameTime(clock.next, next)) next = clock.next;
      }
      return next;
    },
  };
}

// Next representable periodic mark; no enumeration of the intervening cycles.
function nextTimerMark(t, origin, f, phase, marks) {
  const x = (t - origin) * f + phase;
  if (!Number.isFinite(x) || 1 / f <= timeSlack(t, t)) throw new Error('fastsim: resolução insuficiente da fonte temporal do Timer');
  const n = Math.floor(x);
  if (!Number.isSafeInteger(n + 2)) throw new Error('fastsim: fase temporal do Timer fora da faixa representável');
  let next = Infinity;
  for (let j = 0; j < 3; j++) for (const mark of marks) {
    const k = n+j;
    const at = origin + (k + mark - phase) / f;
    if (at > t + timeSlack(at, t) && at < next) next = at;
  }
  return next;
}
function timerSourceBoundary(b, t) {
  const s = b.state;
  if (b.type === 'step' || b.type === 'ramp') return s.t0;
  if (b.type === 'carrier') return nextTimerMark(t, 0, s.f, s.ph, s.marks);
  if (b.type === 'sine') {
    if (t < s.startTime - timeSlack(t, s.startTime)) return s.startTime;
    return s.w ? nextTimerMark(t, s.startTime, Math.abs(s.w) / (2 * Math.PI), Math.sign(s.w) * s.ph / (2 * Math.PI), [0.25, 0.75]) : Infinity;
  }
  if (b.type === 'pulse') {
    if (t < s.td - timeSlack(t, s.td)) return s.td;
    return s.pw > 0 && s.pw < s.per ? nextTimerMark(t, s.td, 1 / s.per, 0, [0, s.pw / s.per]) : Infinity;
  }
  return Infinity;
}
function idealTimerPulse(s, t, out) {
  let high = false;
  if (t >= s.td - timeSlack(t,s.td) && s.pw > 0) {
    if (s.pw >= s.per) high = true;
    else {
      const q = (t - s.td) / s.per, duty = s.pw / s.per;
      const eps = 8 * Number.EPSILON * Math.max(1, Math.abs(q));
      if (!Number.isFinite(q) || Math.min(duty, 1-duty) <= 2*eps)
        throw new Error('fastsim: resolução insuficiente do pulso ideal na agenda do Timer');
      let phase = q - Math.floor(q);
      if (1 - phase <= eps) phase = 0;
      high = phase < duty - eps;
    }
  }
  const v = high ? s.v2 : s.v1;
  for (let i = 0; i < out.length; i++) out[i] = v[v.length === 1 ? 0 : i];
}

// Predict only recognized temporal paths. The preview uses separate signal
// and state buffers. Both the Timer and PWM pair commit on the main agenda;
// a PWM owned by this planner is not also advanced by the electrical queue.
function timerCutPlanner(trace, inst, sigs) {
  if (!trace?.timers.size && !trace?.consumers.size) return null;
  const byId = new Map(inst.map(b => [b.pb.id, b]));
  const shadow = sigs.slice();
  for (const pb of trace.stages) for (const i of pb.outSig) shadow[i] = new Float64Array(sigs[i].length);
  const stages = trace.stages.map(pb => {
    const b = byId.get(pb.id), src = trace.edges.get(pb.id);
    const preview = pb.type === 'timer' ? {...b.state} : pb.type === 'pwm'
      ? {...b.state, raw: b.state.raw.slice(), tch: b.state.tch.slice()} : null;
    return {b, ins: pb.inSig.map(i => shadow[i]), outs: pb.outSig.map(i => shadow[i]), preview,
      src: src?.map(p => p ? byId.get(p.id) : null)};
  });
  const temporal = stages.filter(({b}) => ['ramp','carrier','sine','pulse','step'].includes(b.type));
  const dynamic = stages.some(({src}) => src?.some(Boolean));
  const at = {t: 0, k: 0, dt: 0, dry: true, left: false};
  const endpoint = {t: 0, k: 0, dt: 0, dry: true, left: true};
  const tmp = [new Float64Array(1)], overrides = new Map(), roots = new Map();
  const sourceAt = (b, t, left) => {
    endpoint.t = t; endpoint.left = left;
    b.B.output(b.state, [], tmp, endpoint);
    return tmp[0][0];
  };
  let pending = null;
  const choose = (end, next) => Number.isFinite(next) && next < end - timeSlack(next, end) ? next : end;
  const owners = new Set(stages.filter(({b,src}) => src || b.type === 'pulse').map(({b})=>b));
  const owned = b => owners.has(b);
  return {
    owns: owned,
    apply: owners.size ? (b,c) => {
      if (!overrides.has(b)) return false;
      const raw = overrides.get(b);
      if (b.type === 'pwm') outputPair(b.state, 0, raw, b.outs, c);
      else if (b.type === 'pulse') idealTimerPulse(b.state, c.t, b.outs[0]);
      else b.outs[0][0] = raw;
      return true;
    } : null,
    next(t, end) {
      if (pending === Infinity) return end;
      if (pending !== null && t < pending - timeSlack(t, pending)) return choose(end,pending);
      at.t = t;
      let next = Infinity;
      const offer = time => { if (Number.isFinite(time) && time > t + timeSlack(t, time) && time < next) next = time; };
      for (const {b} of temporal) offer(timerSourceBoundary(b,t));
      // The known sources have no slope change before this horizon. On
      // ramp/carrier segments the difference is affine; a direct sine
      // against a held value is monotone between successive extrema.
      const horizon = dynamic ? Math.min(end, next) : end;
      if (dynamic) offer(horizon);
      for (const {b, ins, outs, preview, src} of stages) {
        if (b.type === 'timer') {
          const state = Object.assign(preview, b.state);
          outs[0][0] = timerAdvance(state, t, ins[0][0]);
          offer(state.due);
        } else if (src) {
          const a0 = ins[0][0], b0 = ins[1][0], d0 = a0-b0;
          let limit = horizon;
          let a1 = src[0] ? sourceAt(src[0], limit, true) : a0;
          let b1 = src[1] ? sourceAt(src[1], limit, true) : b0;
          // A sinusoid against a linear ramp/carrier can have a stationary
          // difference even when the sinusoid itself is monotone. Cut at
          // that derivative zero before searching the next crossing.
          const sinIndex = src.findIndex(s => s?.type === 'sine');
          const sin = src[sinIndex]?.state;
          if (sin && t >= sin.startTime - timeSlack(t,sin.startTime) && sin.w && sin.amp[0] && limit > t) {
            const slope = (sinIndex === 0 ? b1-b0 : a1-a0)/(limit-t);
            const ratio = slope/(sin.amp[0]*sin.w);
            if (Math.abs(ratio) < 1) {
              const theta = Math.acos(ratio)/(2*Math.PI);
              const critical = nextTimerMark(t,sin.startTime,Math.abs(sin.w)/(2*Math.PI),Math.sign(sin.w)*sin.ph/(2*Math.PI),[theta,1-theta]);
              if (critical < limit - timeSlack(critical,limit)) {
                limit=critical; offer(limit);
                a1=src[0] ? sourceAt(src[0],limit,true) : a0;
                b1=src[1] ? sourceAt(src[1],limit,true) : b0;
              }
            }
          }
          const d1 = a1-b1;
          const cmp = b.type === 'pwm' ? (a,v) => a > v : b.state.f;
          // Use the right-hand logical limit at a localized crossing.
          // A constant equality retains the selected comparator convention.
          const hint = roots.get(b);
          roots.delete(b);
          // A previously located interior crossing may have a small
          // residual when evaluated again (especially sine at a tiny
          // following interval). Trust its right limit only if held
          // operands did not change at this same instant.
          const atRoot = hint && sameTime(t,hint.t) && (src[0] || a0 === hint.a) && (src[1] || b0 === hint.b);
          // A small nonzero difference can still have a representable
          // future crossing, even when the horizon value is much larger.
          const zero = atRoot || d0 === 0;
          let raw = +(zero && d1 !== 0 ? cmp(d1,0) : cmp(a0,b0));
          if (!zero && d1 !== 0 && Math.sign(d0) !== Math.sign(d1)) {
            let cut;
            if (src.some(s => s?.type === 'sine')) {
              let lo=t, hi=limit;
              // Near t=0 the time tolerance shrinks with the bracket;
              // a fixed 60 iterations need not resolve a tiny root.
              while (hi-lo>timeSlack(lo,hi)) {
                const mid=lo+(hi-lo)/2;
                if (mid === lo || mid === hi) break;
                const d=(src[0] ? sourceAt(src[0],mid,false) : a0)-(src[1] ? sourceAt(src[1],mid,false) : b0);
                if (Math.sign(d) === Math.sign(d0)) lo=mid; else hi=mid;
              }
              cut=hi;
            } else cut=t+(limit-t)*(d0/(d0-d1));
            // Only coalesce with the current accepted instant AFTER finding
            // the root, using the agenda's time resolution, not amplitude.
            if (sameTime(t,cut)) raw = +cmp(d1,0);
            else if (cut < limit - timeSlack(cut,limit)) { offer(cut); roots.set(b,{t:cut,a:a0,b:b0}); }
          }
          overrides.set(b,raw);
          if (b.type === 'pwm') {
            preview.raw.set(b.state.raw); preview.tch.set(b.state.tch);
            outputPair(preview,0,raw,outs,{t,dry:false});
            offer(preview.tch[0]+preview.td);
          } else outs[0][0]=raw;
        } else if (b.type === 'pulse') {
          idealTimerPulse(b.state,t,outs[0]); overrides.set(b,1);
        } else b.B.output(b.state, ins, outs, at);
      }
      pending = next;
      return choose(end,next);
    },
  };
}

function sampleCount(end, rate) {
  const {Ts, offset = 0} = rate;
  const n = Math.max(0, Math.floor((end - offset) / Ts) + 1);
  if (n && offset + (n - 1) * Ts > end + timeSlack(end, end)) return n - 1;
  return n + Number(sameTime(offset + n * Ts, end));
}

/** Limite de números gravados (amostras × larguras) por simulação, ~400 MB em Float64. */
export const MAX_RECORDED = 5e7;
/** Compute recording sizes without allocating the typed arrays. Discrete sample counts are
 * subsampled on their own clocks when recordInterval is positive. */
export function recordingLayout(records, { N, dt, decimation, recordInterval = 0, continuous = false, bufferRows = 2048, liveWant = new Set(), maxRecorded = MAX_RECORDED, scheduler = null } = {}) {
  if (recordInterval > 0) decimation = recordingStride(recordInterval, dt);
  const discRec = (r) => r.rate && (!continuous || r.names.some((n) => liveWant.has(n)));
  const groups = new Map(), drecs = [];
  for (const r of records) {
    if (!discRec(r)) continue;
    const n = Math.max(1, Math.round(r.rate.Ts / dt)), k0 = Math.round((r.rate.offset || 0) / dt), key = scheduler ? clockKey(r.rate) : `${n},${k0}`;
    let g = groups.get(key);
    if (!g) {
      const period = scheduler ? r.rate.Ts : n * dt;
      const stride = recordingStride(recordInterval, period);
      const samples = continuous ? 0 : scheduler ? sampleCount(N * dt, r.rate) : N >= k0 ? Math.floor((N - k0) / n) + 1 : 0;
      const len = continuous ? bufferRows : samples ? Math.floor((samples - 1) / stride) + 1 : 0;
      g = { n, k0, len, stride, sampleIndex: 0, clock: scheduler?.clocks.get(key), recs: [] };
      groups.set(key, g);
    }
    drecs.push({ r, g });
  }
  const gridRecords = records.filter((r) => !discRec(r) && !(continuous && r.rate));
  const nrec = continuous ? bufferRows : Math.floor(N / decimation) + 1;
  const width = (r) => r.dtype === 'complex' ? 2 * r.width : r.width;
  const recWidth = gridRecords.reduce((a, r) => a + width(r), 1);
  const discreteCount = drecs.reduce((a, d) => a + width(d.r) * d.g.len, 0) + [...groups.values()].reduce((a, g) => a + g.len, 0);
  const total = nrec * recWidth + discreteCount;
  if (!continuous && total > maxRecorded) {
    const gridBudget = maxRecorded - discreteCount;
    const hint = recordInterval > 0
      ? 'aumente simulation.recordInterval ou reduza os sinais gravados'
      : discreteCount >= maxRecorded
      ? 'reduza a duração ou a quantidade/largura dos sinais discretos gravados; decimation não reduz as amostras discretas (use simulation.recordInterval)'
      : `aumente simulation.decimation (sugestão ≥ ${Math.max(decimation, Math.ceil(N / Math.max(1, Math.floor(gridBudget / recWidth) - 1)))}) ou reduza os sinais gravados`;
    throw new Error(`fastsim: gravação de ${nrec} amostras × ${recWidth} valores${discreteCount ? ` + ${discreteCount} valores discretos` : ''} = ${total.toExponential(2)} excede o limite de ${maxRecorded.toExponential(0)} números; ${hint}`);
  }
  return { groups: [...groups.values()], drecs, gridRecords, nrec, recWidth, discreteCount, total, decimation };
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * @param {object} plan  saída de compileModel
 * @param {{scriptHost?:{call:Function}, onProgress?:(f:number)=>void, signal?:{aborted:boolean}, onLog?:(s:string)=>void,
 *   onChunk?:(c:{t:Float64Array, signals:Record<string, Float64Array|Float64Array[]>, times:Record<string, Float64Array>, final:boolean})=>void, chunkSignals?:string[], chunkMs?:number}} [opts]
 *   `onChunk` (modo ao vivo): a cada ~`chunkMs` ms de relógio recebe as amostras gravadas novas dos sinais reais `chunkSignals` (verificação a cada 256 passos); a última chamada tem `final: true`. Um sinal discreto vem só com as amostras novas e os seus instantes em `times[nome]`.
 *   `taps`: [(t, signals) => void], called at every effective step once the outputs are known, with the live arrays of the signals (only to read; instruments.js).
 * @returns {{t:Float64Array, signals:Record<string, Float64Array|Float64Array[]>, times:Record<string, Float64Array>, rates:Record<string, {Ts:number, offset:number}>, stats:object}}
 *   `signals` de sinais discretos (taxa {Ts, offset} em `rates`) guardam só as amostras, nos instantes `times[nome]`; os demais seguem `t`.
 */
export function simulate(plan, opts = {}) {
  const it = simulateSteps(plan, opts);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}

/**
 * The simulation as a generator: same loop as `simulate`, but with `yieldMs > 0` it yields {k, t} about every `yieldMs` ms of wall clock, so a driver (the Worker) can
 * process messages (pause, stop) or pace the run between slices; the return value is the result of `simulate`. `continuous: true` has no end time (N = infinity): only
 * the live chunks leave (`onChunk`), recording is a small buffer flushed when full, and the generator ends only when the driver stops calling `next()` or `signal` aborts.
 */
export function* simulateSteps(plan, opts = {}) {
  const steppers = [];
  try { return yield* runSteps(plan, opts, steppers); } finally { for (const s of steppers) s.dispose(); }   // fim, erro, interrupção ou `return()` do gerador
}
function* runSteps(plan, { scriptHost, onProgress, signal, onLog, onChunk, chunkSignals, chunkMs = 100, yieldMs = 0, continuous = false, bufferRows = 2048, analysisReservedNames = [], commands = null, taps = [] }, steppers) {
  const t0 = now();
  const { sim } = plan;
  const dt = sim.dt, baseStep = dt, N = continuous ? Infinity : Math.round(sim.tStop / dt);
  const recordInterval = sim.recordInterval ?? 0;
  const meterAnalyses = plan.analyses ?? [], switchAnalysis = plan.switchAnalysis ?? [];   // asked on the meters / switches themselves
  const analysisOn = meterAnalyses.length > 0 || switchAnalysis.length > 0;
  if (analysisOn && continuous) throw new Error('fastsim: análise por período não está disponível no modo contínuo');
  if (analysisOn && !plan.elec) throw new Error('fastsim: análise por período requer rede elétrica');
  let mechDec = Math.max(1, sim.mechDecimation | 0), thDec = Math.max(1, sim.thermalDecimation | 0);
  const log = (s) => { if (onLog) onLog(s); };
  const fmtT = (x) => (Number.isFinite(x) ? `${Number(x.toPrecision(4))} s` : 'inf');
  /** Recomendação multitaxa (docs/FAST-SIM.md seção 9): N máx. com dt·N ≤ τmin/20 (teto 10000); com `autoDecimation` o valor é adotado. */
  const tuneDecimation = (net, label, cur) => {
    const tc = net.timeConstants();
    const nmax = Number.isFinite(tc.tauMin) ? Math.min(10000, Math.max(1, Math.floor(tc.tauMin / 20 / dt * (1 + 1e-9)))) : 10000;
    log(`${label}: τmin=${fmtT(tc.tauMin)}, τmax=${fmtT(tc.tauMax)}, suggested decimation ≤ ${nmax} (current ${sim.autoDecimation ? nmax : cur})`);
    return sim.autoDecimation ? nmax : cur;
  };
  if (plan.mech) mechDec = tuneDecimation(plan.mech.net, 'mechanical', mechDec);
  if (plan.therm) thDec = tuneDecimation(plan.therm.net, 'thermal', thDec);
  const sigs = plan.signals.map((s) => new Float64Array(sigLength(s.width, s.dtype)));
  const timerTrace = sim.switchingEvents ? traceTimerCuts(plan.blocks) : null;
  const scheduler = sim.switchingEvents ? digitalClocks(plan.blocks, dt, !!(timerTrace?.timers.size || timerTrace?.consumers.size)) : null;
  const c = { t: 0, k: 0, dt, prevDt: dt, variable: !!scheduler, dry: false, inputs: new Map() };
  /* commands of the widgets (`commands`: {take(step, t), pending?()}): applied at a step boundary, only to `input` blocks; the log keeps the step and instant really used (not in a continuous run, which has no end and no result: the queue gives its commands, drainLog) */
  const inputIds = new Set(plan.blocks.filter((b) => BLOCKS[b.type]?.isInput).flatMap((b) => BLOCKS[b.type].channels(String(b.id))));
  const inputLog = []; let inputRefused = 0, drainInputs = true;

  /* blocos */
  const triggers = new Map();   // the trigger signals of the subsystems with `trigger` (enable-gate.js)
  const inst = plan.blocks.map((b) => {
    const B = BLOCKS[b.type];
    const ctx = { id: b.id, dt, tStop: continuous ? Infinity : sim.tStop, clock: viaTrigger(b) ? { due: false, trig: true } : scheduler?.owners.get(b), variable: !!scheduler, inW: b.inW, outW: b.outW, inT: b.inT, outT: b.outT, scriptHost, S0: b.S0, A: b.A, warn: (m) => log(`aviso: ${m}`) };
    const state = B.init(b.params, ctx), outs = b.outSig.map((i) => sigs[i]);
    // subsystem with enable (C8a): the same block type, held or reset while off (enable-gate.js)
    return { B: b.gate ? gateBlock(B, b, outs, sigs, (st) => Object.assign(st, B.init(b.params, ctx)), triggers) : B, state, ins: b.inSig.map((i) => sigs[i]), outs, type: b.type, pb: b };
  }).filter((b) => b.type !== 'probe' && b.type !== 'to_file' && !WIDGET_SINKS.has(b.type));
  const timerPlanner = timerCutPlanner(timerTrace, inst, sigs);
  const updaters = inst.filter((b) => b.B.update);
  const ms = createMultiStage(plan, inst, c, log);   // heun / rk4 / rosenbrock over the signal loop (null when no integrator asks for them)

  /* redes */
  const E = plan.elec, M = plan.mech, T = plan.therm;
  // Aim for 16 ticks across the shortest positive dead time or overlap, bounded by the three presets.
  let eventQuant = sim.eventQuant;
  if (sim.switchingEvents && sim.autoEventQuant) {
    let td = Infinity;
    for (const b of inst) if ((b.type === 'pwm' || b.type === 'deadtime') && b.state.td > 0) td = Math.min(td, b.state.td);
    eventQuant = 1 / ([64, 128, 256].find(n => 16 * dt <= n * td * (1 + 1e-12)) ?? 256);
  }
  const devices = sim.steadyStart && E ? E.net.probeDevices() : [];   // antes de stepper(), que fixa as saídas
  const diodeLocalization = sim.switchingEvents ? (sim.diodeLocalization ?? 'fast') : 'off';
  const st = {};
  let xe, ue, ye, yePrev, sw, xm, um, ym, xt, ut, yt;
  if (E) {
    st.e = E.net.stepper(dt, { cacheLimit: sim.cacheLimit, maxSwitchIter: sim.maxSwitchIter, tauQuant: eventQuant, eventCacheLimit: sim.eventCacheLimit, locateDiodes: diodeLocalization !== 'off', preciseDiodes: diodeLocalization === 'precise', binWidth: THERMAL_BIN }); steppers.push(st.e);
    xe = E.net.x0(); ue = new Float64Array(E.net.nu); ye = new Float64Array(E.net.ny); yePrev = new Float64Array(E.net.ny);
    sw = new Uint8Array(E.net.switchIds.length);
  }
  const dtm = mechDec * dt, dtt = thDec * dt;
  if (M) { st.m = M.net.stepper(dtm, { cacheLimit: sim.cacheLimit, maxSwitchIter: sim.maxSwitchIter }); steppers.push(st.m); xm = M.net.x0(); um = new Float64Array(M.net.nu); ym = new Float64Array(M.net.ny); }
  if (T) { st.t = T.net.stepper(dtt, { cacheLimit: sim.cacheLimit, maxSwitchIter: sim.maxSwitchIter }); steppers.push(st.t); xt = T.net.x0(); ut = new Float64Array(T.net.nu); yt = new Float64Array(T.net.ny); }
  const motors = E ? E.motors.map((m) => ({ m, st: m.motor.initialState(), i: new Array(m.motor.nph ?? 3).fill(0), te: 0 })) : [];
  const predictive = sim.physicalCoupling === 'predictive';
  const trajectories = new Map();
  if (predictive) {
    for (const s of M?.sensors ?? []) trajectories.set(s.sig, trajectory(dtm));
    for (const s of T?.sensors ?? []) trajectories.set(s.sig, trajectory(dtt));
    for (const mo of motors) mo.speed = trajectory(dtm);
  }
  const sources = sim.switchingEvents ? sourceSchedule(plan, inst, sigs, c, predictive, timerPlanner?.owns) : null;
  const sample = sources?.electrical ? (tau, left) => sources.sample(ue, tau, left) : null;
  const physical = predictive ? physicalInputs(plan, inst, sigs, c, sources, trajectories) : null;
  sources?.setPhysical(physical);
  /* Inputs that are known functions of time (sources, and the stateless paths that feed them) are piecewise linear inside a step, not a staircase:
   * with L/R or RC below dt a staircase makes R·(u − state) wrong by R·Δu/2 or more. With switching events the network measures the slope itself through `sample`;
   * without them the engine evaluates the same stateless path at the start, middle and end of the step. */
  const slopeSrc = E && !sources && !predictive ? sourceSchedule(plan, inst, sigs, c, predictive, timerPlanner?.owns) : null;
  const driveIdx = (sources ?? slopeSrc)?.driveIdx ?? [];
  const slopeIdx = driveIdx;
  if (E && slopeIdx.length) st.e.setSlopeInputs(slopeIdx);
  const slopeKeep = slopeSrc ? new Float64Array(ue.length) : null, slopeOk = slopeSrc ? new Uint8Array(ue.length) : null, slopeU0 = slopeSrc ? new Float64Array(ue.length) : null, slopeU1 = slopeSrc ? new Float64Array(ue.length) : null, slopeE = slopeSrc ? new Float64Array(ue.length) : null;
  const endpoint = sample || (slopeSrc && slopeIdx.length > 0) || E?.inputs.some(s => s.kind === 'sine' || (predictive && s.kind === 'sig' && physical.next[s.sig] !== sigs[s.sig]))
    ? new Float64Array(ye.length) : null;
  if (predictive) for (const mo of motors) mo.future = mo.m.motor.initialState();
  const igbts = E ? E.igbts.map((q) => ({ q, e: 0, gPrev: 0, p: q.p, P: 0, iEnd: 0, vEnd: 0 })) : [];
  /* realimentação térmica→elétrica (docs/FAST-SIM.md seção 8): parâmetros em função de Tj, atualizados só nos passos térmicos */
  const thermIg = igbts.filter((g) => g.q.th && g.q.tjSig !== undefined);
  const applyThermal = (time = null) => {
    for (const g of thermIg) {
      const temp = time === null ? sigs[g.q.tjSig][0] : physical.value(g.q.tjSig, time);
      const r = thermalParams(g.q.th, g.q.p, temp);
      g.p = r.p;   // perdas; o plano (g.q.p) guarda os valores nominais
      if (g.q.th.alphaR !== 0 || g.q.th.kVf !== 0) st.e.setDeviceBins(g.q.id, r.rBin, r.vBin);
    }
  };
  /* gerador fotovoltaico com entradas G e T (docs/FAST-SIM.md): a curva i(v) é a da faixa (G, T) do instante, calculada e guardada na primeira vez; vale o valor do início do passo */
  const pvs = E?.pvs ?? [];
  // voltage regulators (voltage-regulator.js): measure at the start of each step, then change the ratio of the ideal transformer of each phase and the recorded tap signals
  const regs = (E?.regs ?? []).map((r) => ({ ...r, driver: tapDriver(r.p, dt), v: new Float64Array(r.phases.length), i: new Float64Array(r.phases.length) }));
  const applyRegs = (t) => {
    for (const r of regs) {
      r.phases.forEach((q, k) => { r.v[k] = ye[q.vOut]; r.i[k] = -ye[q.iOut]; });
      const taps = r.driver.step(t, r.v, r.i);
      r.phases.forEach((q, k) => { sigs[q.tapSig][0] = taps[k]; if (r.p.auto) st.e.setRatio(q.xf, taps[k] - r.p.taps[r.p.phases[k]], r.p.ratio(taps[k])); });
    }
  };
  /* R, L and C with the value from a control signal (docs/FAST-SIM.md, "Valor por controle externo"): the value of the start of the step, like the PV curve; a change of L or C
   * rescales the state in place (conservation of flux and charge, network.setControlledValue) */
  const ctls = E?.ctls ?? [];
  const applyCtl = () => { for (let i = 0; i < ctls.length; i++) st.e.setControlledValue(ctls[i].id, sigs[ctls[i].sig][0], xe); };
  const applyPv = () => { for (let i = 0; i < pvs.length; i++) { const pv = pvs[i], b = pv.source.binOf(...pv.sigs.map((g) => sigs[g][0])); st.e.setNrCurve(pv.id, b, pv.source.curveOfBin(b)); } };
  let teAcc = 0, teCount = 0;

  // Keep the timestamp in the message too. The Worker relays errors as text.
  function electricalError(error) {
    if (error?.code === 'FASTSIM_CONVERGENCE' || error?.code === 'DIODE_REFINEMENT_FAILED' || error?.code === 'FASTSIM_CONTROL_VALUE') {
      error.time = c.t + (error.offset ?? 0);
      error.message += ' (t=' + Number(error.time.toPrecision(12)) + ' s, k=' + c.k + ')';
    }
    return error;
  }
  const evalSignals = () => { for (let i = 0; i < inst.length; i++) { const b = inst[i]; if (!timerPlanner?.apply?.(b,c)) b.B.output(b.state, b.ins, b.outs, c); } };
  const fillElec = (t, advance = false) => {
    const inp = E.inputs, tm = advance ? t + 0.5 * c.dt : t;
    for (let i = 0; i < inp.length; i++) {
      const s = inp[i];
      switch (s.kind) {
        case 'dc': ue[i] = s.value; break;
        case 'sine': ue[i] = s.amp * sineFactor(s, tm) + s.off; break;
        case 'sig': ue[i] = advance && predictive ? physical.mean(s.sig) : sigs[s.sig][0]; break;
        default: break;
      }
    }
    for (let k = 0; k < motors.length; k++) {
      const mo = motors[k], e = mo.m.motor.emf(mo.st, wmOf(k, advance), c.prevDt);
      for (let j = 0; j < e.length; j++) ue[mo.m.base + j] = e[j];
    }
    for (let k = 0; k < sw.length; k++) sw[k] = (sigs[E.swSig[k]][0] > 0.5) !== !!E.swInv?.[k] ? 1 : 0;
  };
  /**
   * Máquinas com campo externo ou polos salientes: a fem média do passo vem da lei de Faraday com as correntes do fim dele, h·e = N(θ₁)·i₁ + Λ(θ₁) − fluxo atual, em que i₁ é afim na fem (`predict`). Uma só solução para todas,
   * porque a fem de uma muda a corrente das outras. `flux` acumula h·e: se um diodo ou chave muda no passo, o desvio da previsão é corrigido no passo seguinte.
   */
  const coupled = motors.map((mo, k) => ({ mo, k, n: mo.m.motor.hasField ? 4 : 3, at: 0, flux: null, N: new Float64Array(16), L: new Float64Array(4) })).filter(({ mo }) => mo.m.motor.linkage);
  coupled.forEach((q, b) => { if (b) q.at = coupled[b - 1].at + coupled[b - 1].n; });   // posição da máquina no sistema
  const coupledOuts = coupled.flatMap(({ mo, n }) => mo.m.iOut.slice(0, n)), coupledIns = coupled.flatMap(({ mo, n }) => Array.from({ length: n }, (_, j) => mo.m.base + j));
  const nCoupled = coupledIns.length, cS = new Float64Array(nCoupled * (nCoupled + 1)), cE = new Float64Array(nCoupled), cOff = new Int32Array(nCoupled);   // [S | b] por linhas, solução e trabalho: usados a cada passo
  const coupledEmf = (states) => {
    const h = c.dt, n = nCoupled, w = n + 1;
    for (const q of coupled) {
      const { motor, iOut } = q.mo.m;
      if (!q.flux) { motor.linkage(q.mo.st.theta, q.N, q.L); q.flux = Float64Array.from({ length: q.n }, (_, i) => { let v = q.L[i]; for (let j = 0; j < q.n; j++) v += q.N[q.n * i + j] * ye[iOut[j]]; return v; }); }
      motor.linkage(q.mo.st.theta + motor.params.p * wmOf(q.k, true) * h, q.N, q.L);
    }
    for (let i = 0; i < n; i++) ue[coupledIns[i]] = 0;
    const { y, G } = st.e.predict(xe, ue, states, coupledOuts, coupledIns), part = h / baseStep;   // passo encurtado por um relógio: a resposta é proporcional ao tempo
    cS.fill(0);
    for (const q of coupled) for (let i = 0; i < q.n; i++) {
      let v = q.L[i] - q.flux[i];
      const row = (q.at + i) * w;
      for (let j = 0; j < q.n; j++) {
        const o = q.at + j, m = q.N[q.n * i + j], mp = m * part;
        v += m * (part === 1 ? y[o] : ye[coupledOuts[o]] + part * (y[o] - ye[coupledOuts[o]]));
        for (let k = 0; k < n; k++) cS[row + k] -= mp * G[o * n + k];
      }
      cS[row + q.at + i] += h; cS[row + n] = v;
    }
    solveAugmented(cS, n, cE, cOff);
    for (const q of coupled) for (let i = 0; i < q.n; i++) { const v = cE[q.at + i]; ue[coupledIns[q.at + i]] = v; q.flux[i] += h * v; }
  };
  /**
   * A fem é constante no passo: uma ressonância da rede com meio ciclo por passo troca de sinal junto com ela e pode crescer. Aviso, pelos modos de um passo com o rotor parado em 12 ângulos e as chaves na
   * posição inicial. O giro do rotor alarga a faixa em cerca de um ângulo elétrico por passo: perto dela, a menos de dois, também há aviso.
   */
  const warnCoupling = () => {
    const n = coupledIns.length, N = new Float64Array(n * n), at = 12;
    if (!n || E.net.nx > 150) return;
    const turn = dt * Math.max(...E.inputs.map((q) => (q.kind === 'sine' ? q.w : 0)), ...coupled.map((q) => Math.abs(q.mo.m.motor.params.p * wmOf(q.k))));
    for (let s = 0; s < at; s++) {
      N.fill(0);
      for (const q of coupled) { q.mo.m.motor.linkage(Math.PI * s / at, q.N, q.L); for (let i = 0; i < q.n; i++) for (let j = 0; j < q.n; j++) N[(q.at + i) * n + q.at + j] = q.N[q.n * i + j]; }
      const { radius, gap } = st.e.coupledModes(sw, coupledOuts, coupledIns, N, dt);
      if (radius > 1 + 1e-9 || gap <= 2 * turn) { log(`aviso: máquina ${coupled.map(({ mo }) => mo.m.id).join(', ')}: a rede tem uma ressonância perto de ${Number((0.5e-3 / dt).toPrecision(3))} kHz, metade da frequência do passo, e a simulação pode divergir; mude o dt (de preferência para menos)`); return; }
    }
  };
  const wmOf = (k, advance = false) => M ? (predictive && advance ? motors[k].speed.at(c.t + c.dt / 2) : ym[M.motors[k].wOut]) : 0;
  // Explicit coupling keeps the legacy sampling of unrelated inputs at the
  // base-grid instant. Only signals downstream of a Timer or a genuinely
  // off-grid clock use duration-weighted input on the slow physical clocks.
  // A graph walk (including delayed feedback) avoids a global cut flag.
  const eventSignals = new Set(), blockSignals = new Set(), downstream = new Map();
  if (!predictive && sim.switchingEvents && (M || T)) {
    const offGrid = (v) => !sameTime(v, Math.round(v / dt) * dt);
    for (const b of plan.blocks) {
      const rate = sampleRate(b.type, b.params);
      for (const i of b.inSig) {
        if (!downstream.has(i)) downstream.set(i, []);
        downstream.get(i).push(b);
      }
      for (const i of b.outSig) {
        blockSignals.add(i);
        if (b.type === 'timer' || timerTrace?.consumers.has(b.id) || (rate && !viaTrigger(b) && (offGrid(rate.Ts) || offGrid(rate.offset || 0)))) eventSignals.add(i);
      }
    }
    const queue = [...eventSignals];
    for (let k = 0; k < queue.length; k++) for (const b of downstream.get(queue[k]) ?? []) {
      for (const i of b.outSig) if (!eventSignals.has(i)) { eventSignals.add(i); queue.push(i); }
    }
  }
  const slowInputs = [...(M?.inputs ?? []), ...(T?.inputs ?? [])].filter(s => s.kind === 'sig');
  const gridSamples = new Map();
  if (!predictive && scheduler) for (const s of slowInputs) {
    // A block output is evaluated at grid start; a directly wired sensor
    // must still be read after its physical network has advanced.
    if (!eventSignals.has(s.sig) && blockSignals.has(s.sig)) gridSamples.set(s.sig, 0);
  }
  const legacyValue = i => gridSamples.get(i) ?? sigs[i][0];
  const mechAcc = M && !predictive && M.inputs.some(s => s.kind === 'sig' && eventSignals.has(s.sig)) ? new Float64Array(M.inputs.length) : null;
  const accumulateMech = (weight) => {
    for (let i = 0; i < M.inputs.length; i++) {
      const s = M.inputs[i];
      if (s.kind === 'sig' && eventSignals.has(s.sig)) mechAcc[i] += sigs[s.sig][0] * weight;
    }
  };
  const fillMech = (advance = false) => {
    for (let i = 0; i < M.inputs.length; i++) {
      const s = M.inputs[i];
      um[i] = s.kind === 'dc' ? s.value : s.kind === 'sig'
        ? (!advance ? sigs[s.sig][0] : predictive ? physical.take(s, mechDec) : eventSignals.has(s.sig) ? mechAcc[i] / mechDec : legacyValue(s.sig))
        : s.kind === 'motorTe' ? (teCount ? motors[s.m].teSum / teCount : 0) : 0;
    }
  };
  for (const mo of motors) mo.teSum = 0;
  // The denominator counts complete base intervals. Accumulate event-driven
  // inputs on every accepted subinterval, but all other heat inputs exactly
  // once per base interval, after the mechanical sensor update as before.
  const thAcc = T ? new Float64Array(T.inputs.length) : null;
  let thCount = 0;
  const accumulateTherm = (weight, events) => {
    for (let i = 0; i < T.inputs.length; i++) {
      const s = T.inputs[i];
      if (s.kind === 'sig' && eventSignals.has(s.sig) === events)
        thAcc[i] += events ? sigs[s.sig][0] * weight : legacyValue(s.sig);
    }
    if (!events) thCount++;
  };
  const fillTherm = (advance = false) => {
    for (let i = 0; i < T.inputs.length; i++) {
      const s = T.inputs[i];
      ut[i] = s.kind === 'dc' ? s.value : s.kind === 'sig' ? (advance && predictive ? physical.take(s, thDec) : advance && thCount ? thAcc[i] / thCount : sigs[s.sig][0]) : s.kind === 'ploss' ? igbts[s.q].P : 0;
    }
    if (advance) { thAcc?.fill(0); thCount = 0; }
  };
  const readSensors = (list, y) => { for (let i = 0; i < list.length; i++) sigs[list[i].sig][0] = y[list[i].out]; };

  /* eventos de comutação dentro do passo (simulation.switchingEvents): instantes exatos de pwm/compare propagados às chaves */
  const evMode = !!sim.switchingEvents && !!E && (!!scheduler || sw.length > 0 || !!sample || E.net.diodeIds.length > 0);
  let sourceEvents = 0;
  const evq = [];
  let evBlocks = [], fanBlocks = [], breakers = [], exts = [], nEvents = 0;
  const evSets = [], sampObj = [], evTimes = [];   // `evTimes`: instantes do passo em que a cadeia é avaliada
  const makeSet = () => {
    const sg = sigs.slice();   // alias dos sinais reais; saídas dos blocos puros ganham vetores próprios (valores em t+τ)
    for (const b of fanBlocks) for (const i of b.pb.outSig) sg[i] = new Float64Array(sigs[i].length);
    for (const e of exts) sg[e.i] = new Float64Array(sigs[e.i].length);
    return { ext: exts.map((e) => sg[e.i]), fan: fanBlocks.map((b) => ({ b, ins: b.pb.inSig.map((i) => sg[i]), outs: b.pb.outSig.map((i) => sg[i]) })), ev: evBlocks.map((b) => b.pb.inSig.map((i) => sg[i])), c: { t: 0, k: 0, dt: 0, dry: false, left: false } };
  };
  const emitters = [], transitions = [], directSteps = [], gates = [];
  if (evMode) {
    const drv = new Map();
    inst.forEach((b) => b.pb.outSig.forEach((sg, port) => drv.set(sg, { b, port })));
    /** Segue o sinal de porta de uma chave até o pwm/compare que o produz (através de not, logic, latch, mux, demux, datatype). `logic` e `latch` viram nós que combinam as origens das entradas. */
    const trace = (sg, e, inv, depth = 0) => {
      const d = drv.get(sg);
      if (!d || depth > 32) return null;
      const { b, port } = d, pb = b.pb;
      if (timerPlanner?.owns(b)) return null;
      switch (b.type) {
        case 'deadtime': case 'step': return { b, port, e, inv };
        case 'pwm': case 'compare': case 'sim_dsp': return b.B.events ? { b, port, e, inv } : null;
        case 'not': return trace(pb.inSig[0], e, !inv, depth + 1);
        case 'datatype': return pb.params.to === 'complex' ? null : trace(pb.inSig[0], e, inv, depth + 1);
        case 'logic': {
          // entradas sem instante próprio ficam com o valor do início do passo (`held`)
          const args = pb.inSig.map((i, n) => { const j = pb.inW[n] === 1 ? 0 : e; return trace(i, j, false, depth + 1) ?? { held: i, e: j, inv: false }; });
          return args.some((a) => a.gate !== undefined || a.b) ? { gate: b.state.op, args, e, inv } : null;
        }
        case 'latch': {
          if (pb.params.mode && pb.params.mode !== 'latch' || pb.params.domain === 'discrete') return null;   // flip-flop e latch discreto: bordas/ticks na grade
          const args = pb.inSig.map((i, n) => { const j = pb.inW[n] === 1 ? 0 : e; return trace(i, j, false, depth + 1) ?? { held: i, e: j, inv: false }; });
          return args.some((a) => a.gate !== undefined || a.b) ? { gate: 'latch', args, e, inv: inv !== (port === 1), state: b.state, q: 0, q0Sig: pb.outSig[0] } : null;
        }
        case 'demux': return trace(pb.inSig[0], port * pb.outW[0] + e, inv, depth + 1);
        case 'mux': { let off = 0; for (let k = 0; k < pb.inSig.length; k++) { const w = pb.inW[k]; if (e < off + w) return trace(pb.inSig[k], e - off, inv, depth + 1); off += w; } return null; }
        default: return null;
      }
    };
    const subscribe = (t, target) => {
      const m = (t.b.tg ??= new Map()), key = t.port * 1048576 + t.e;
      if (!m.has(key)) m.set(key, []);
      m.get(key).push(target);
    };
    /** Folhas de um `logic`: guardam os eventos do passo corrente em `queue`. */
    const addLeaves = (node, leaves, latches) => {
      if (node.gate === 'latch') latches.push(node);
      for (const a of node.args) {
        if (a.gate !== undefined) { addLeaves(a, leaves, latches); continue; }
        a.queue = []; a.value = 0; leaves.push(a);
        if (a.b && a.b.type !== 'step') { a.sig = a.b.pb.outSig[a.port]; subscribe(a, { leaf: a }); }
        else a.sig = a.b ? a.b.pb.outSig[a.port] : a.held;
      }
    };
    /** Valor de um nó com os valores atuais das folhas (mesma ordem de operações do bloco `logic`: and or xor nand nor). */
    const gateValue = (node) => {
      let v;
      if (node.gate === undefined) v = node.value;
      else if (node.gate === 'pass') return gateValue(node.args[0]);
      else if (node.gate === 'latch') v = node.q = latchNext(node.q, gateValue(node.args[0]), gateValue(node.args[1]), node.state.setWins);
      else {
        let all = 1, any = 0, par = 0;
        for (const a of node.args) { const x = gateValue(a); all &= x; any |= x; par ^= x; }
        v = [all, any, par, 1 - all, 1 - any][node.gate];
      }
      return node.inv ? 1 - v : v;
    };
    for (let k = 0; k < sw.length; k++) {
      const t = trace(E.swSig[k], 0, !!E.swInv?.[k]);
      if (!t) continue;
      if (t.gate !== undefined) { const leaves = [], latches = []; addLeaves(t, leaves, latches); gates.push({ k, node: t, leaves, latches, value: gateValue }); continue; }
      if (t.b.type === 'step') {
        const {t0, a, b} = t.b.state;
        const after = a[a.length === 1 ? 0 : t.e] > 0.5;
        if (after !== (b[b.length === 1 ? 0 : t.e] > 0.5)) directSteps.push({ t0, k, value: after !== t.inv });
        continue;
      }
      subscribe(t, { k, inv: t.inv });
    }
    const emitter = b => (port, elem, tau, v) => {
      const list = b.tg.get(port * 1048576 + elem);
      if (!list) return;
      nEvents++;
      for (const { k, inv, leaf } of list) {
        if (leaf) leaf.queue.push({ tau, value: v });
        else evq.push({ tau, switchIndex: k, newState: inv ? 1 - v : v });
      }
    };
    // Subscribe once per channel, even when both complementary outputs
    // drive several switches. Discover dependencies backwards, evaluate in
    // forward order before any downstream logic consumes the pair's edges.
    for (let j = inst.length - 1; j >= 0; j--) {
      const b = inst[j];
      if (b.type !== 'deadtime' || !b.tg) continue;
      const emit = emitter(b), sg = b.pb.inSig[0];
      for (let e = 0; e < b.state.raw.length; e++) {
        const input = trace(sg, e, false) ?? {held: sg, e};
        const node = {gate: 'pass', args: [input]}, leaves = [], latches = [];
        addLeaves(node, leaves, latches);
        gates.unshift({node, leaves, latches, value: gateValue, pair: b.state, emit, e});
      }
    }
    evBlocks = inst.filter((b) => b.tg && b.type !== 'deadtime');
    const need = new Set(), stack = [...evBlocks];
    while (stack.length) {
      const b = stack.pop();
      for (const sg of b.pb.inSig) { const d = drv.get(sg); if (d && isPure(d.b) && !timerPlanner?.owns(d.b) && !need.has(d.b)) { need.add(d.b); stack.push(d.b); } }
    }
    fanBlocks = inst.filter((b) => need.has(b));
    for (const b of fanBlocks) if (b.B.start && b.B.start(b.state) > 0) transitions.push(b.B.start(b.state));
    breakers = fanBlocks.filter((b) => b.B.breaks);
    // sinais de blocos com estado e dinâmica contínua (integrator, tf) que alimentam a cadeia: extrapolação linear (anterior, atual) em vez de ZOH
    const extSet = new Set();
    for (const b of [...fanBlocks, ...evBlocks]) for (const sg of b.pb.inSig) { const d = drv.get(sg); if (d && !isPure(d.b) && d.b.B.extrap) extSet.add(sg); }
    exts = [...extSet].map((i) => ({ i, prev: new Float64Array(sigs[i].length), has: false }));
    evBlocks.forEach((b) => {
      emitters.push(emitter(b));
      sampObj.push([{ tau: 0, ins: b.ins }]);
    });
  }
  /** Avalia antecipadamente os blocos puros em t+τ e chama `events` dos blocos de comutação; preenche `evq`. */
  const collectEvents = (t) => {
    const dt = c.dt;
    evq.length = 0;
    if (directSteps.length) for (const {t0, k, value} of directSteps) if (t0 > t && t0 <= t + dt) {
      evq.push({tau: t0 - t, switchIndex: k, newState: value});
      nEvents++;
    }
    // valores no início do passo, lidos antes dos eventos
    for (const g of gates) for (const n of g.latches) n.q = sigs[n.q0Sig][n.e] > 0.5 ? 1 : 0;
    for (const g of gates) for (const a of g.leaves) {
      a.value = sigs[a.sig][a.e] > 0.5 ? 1 : 0;
      a.queue.length = 0;
      const st0 = a.b?.type === 'step' ? a.b.state : null;
      if (st0 && st0.t0 > t && st0.t0 <= t + dt) a.queue.push({ tau: st0.t0 - t, value: st0.a[st0.a.length === 1 ? 0 : a.e] > 0.5 ? 1 : 0 });
    }
    if (!evBlocks.length) { combineGates(); return; }
    evTimes.length = 0;
    for (const b of breakers) { const br = b.B.breaks(b.state, t, dt); for (let i = 0; i < br.length; i++) evTimes.push(br[i]); }
    // Two samples at one instant bracket a jump. A comparator must not
    // interpolate a fictitious crossing between the jump and the previous tick.
    evTimes.push(dt);
    if (transitions.length) for (const start of transitions) {
      const tau = start - t, eps = 4 * Number.EPSILON * Math.abs(start);
      if (tau > eps && tau <= dt + eps) {
        if (tau < dt - eps) evTimes.push(tau, tau);
        else evTimes.push(dt);
      }
    }
    if (evTimes.length > 1) evTimes.sort((a, b) => a - b);
    for (let j = 1; j <= evTimes.length; j++) {
      const set = (evSets[j] ??= makeSet()), c2 = set.c;
      c2.t = t + evTimes[j - 1]; c2.k = c.k + 1; c2.dt = dt; c2.left = evTimes[j] === evTimes[j - 1];
      for (let q = 0; q < exts.length; q++) {   // x(t+τ) ≈ x_k + (x_k − x_{k−1})·τ/dt
        const e = exts[q], v = set.ext[q], cur = sigs[e.i], r = e.has ? evTimes[j - 1] / c.prevDt : 0;
        for (let n = 0; n < v.length; n++) v[n] = cur[n] + (cur[n] - e.prev[n]) * r;
      }
      for (const f of set.fan) f.b.B.output(f.b.state, f.ins, f.outs, c2);
    }
    for (let bi = 0; bi < evBlocks.length; bi++) {
      const arr = sampObj[bi];
      arr.length = evTimes.length + 1;
      for (let j = 1; j <= evTimes.length; j++) { const o = (arr[j] ??= { tau: 0, ins: null }); o.tau = evTimes[j - 1]; o.ins = evSets[j].ev[bi]; }
      evBlocks[bi].B.events(evBlocks[bi].state, arr, c, emitters[bi]);
    }
    combineGates();
    for (const e of exts) { e.prev.set(sigs[e.i]); e.has = true; }
  };
  /** Aplica em ordem os eventos das folhas de cada `logic`; só as mudanças da saída viram eventos da chave. */
  function combineGates() {
    for (const g of gates) {
      let list = null;
      for (const a of g.leaves) for (const ev of a.queue) (list ??= []).push({ a, tau: ev.tau, value: ev.value });
      if (!list) {
        if (g.pair) pairEdge(g.pair, g.e, c, g.emit, c.dt);
        continue;
      }
      list.sort((x, y) => x.tau - y.tau);
      let prev = g.value(g.node);
      for (let j = 0; j < list.length; j++) {
        list[j].a.value = list[j].value;
        if (j + 1 < list.length && list[j + 1].tau === list[j].tau) continue;
        const v = g.value(g.node);
        if (v === prev) continue;
        if (g.pair) pairEdge(g.pair, g.e, c, g.emit, list[j].tau, v);
        else evq.push({ tau: list[j].tau, switchIndex: g.k, newState: v });
        prev = v;
      }
      if (g.pair) pairEdge(g.pair, g.e, c, g.emit, c.dt);
      // o estado do bloco segue os eventos: um pulso de S ou R menor que o passo não se perde
      for (const n of g.latches) n.state.st[n.e] = n.q;
    }
  }
  /** Perdas por sub-intervalo (modo de eventos): condução pela regra do trapézio; energias de comutação nas transições de porta. */
  const lossHook = (h, y0, y1, swn) => {
    for (let g = 0; g < igbts.length; g++) {
      const q = igbts[g], qq = q.q, i0 = y0[qq.iOut], v0 = y0[qq.vOut], i1 = y1[qq.iOut], v1 = y1[qq.vOut], gt = swn[qq.gate];
      q.e += 0.5 * (conductionLoss(i0, q.p, !!gt) + conductionLoss(i1, q.p, !!gt)) * h;
      if (gt && !q.gPrev) { if (i0 > 0) q.e += switchingEnergy('on', q.vEnd, i0, q.p); }
      else if (!gt && q.gPrev) { if (q.iEnd > 0) q.e += switchingEnergy('off', v0, q.iEnd, q.p); }
      else if (q.iEnd < 0 && i1 > -1e-6 * q.p.Iref && !gt) q.e += switchingEnergy('rr', v1, q.iEnd, q.p);
      q.gPrev = gt; q.iEnd = i1; q.vEnd = v1;
    }
  };
  const integrateLoss = evMode || (predictive && igbts.length > 0);
  // Opt-in observer: only electrical sensors are evaluated at both one-sided limits
  // of each accepted subinterval. It never changes the integration or recording grid.
  let analysis = null, switchTraces = null, captureSwitches = null, wantSwitch = () => false;
  if (analysisOn) {
    const stop = N * dt;
    // one accumulator per distinct period (meters with the same period share it); only what each meter asked for is kept
    const byPeriod = new Map();
    for (const a of meterAnalyses) {
      const sensor = E.sensors.find(x => x.sig === a.sig);
      if (!sensor) continue;
      if (!byPeriod.has(a.period)) byPeriod.set(a.period, {period: a.period, entries: []});
      byPeriod.get(a.period).entries.push({name: a.name, out: sensor.out, fields: a.fields});
    }
    const groups = [...byPeriod.values()];
    for (const g of groups) {
      const period = g.period;
      let count = Math.floor(stop / period);
      const nextBoundary = (count + 1) * period;
      if (nextBoundary > stop && nextBoundary - stop <= Math.min(period * 1e-8, timeSlack(stop, nextBoundary))) count++;
      if (count > 10000) throw new RangeError('fastsim: análise excede 10000 períodos; aumente o período de análise ou reduza a duração');
      if (g.entries.length * count > 500000) throw new RangeError('fastsim: análise por período excede o limite de resultados; reduza a duração ou os medidores');
      g.keys = g.entries.map((_, i) => `s${i}`); g.values0 = new Float64Array(g.entries.length); g.values1 = new Float64Array(g.entries.length);
      g.accumulator = createPeriodAccumulator({period, signals: g.keys, maxWindows: 10000});
    }
    analysis = {groups};
    wantSwitch = (id) => switchAnalysis.some(f => id === f || (id.startsWith(f) && id[f.length] === '_'));   // component id (or one pole of it)
    switchTraces = E.net.switchIds.map(id => ({id, on: wantSwitch(id), t: [], v: [], last: -1}));
    let countEvents = 0;
    captureSwitches = (offset, states) => {
      for (let i = 0; i < states.length; i++) {
        const trace = switchTraces[i], value = states[i];
        if (!trace.on || value === trace.last) continue;
        const time = c.t + offset, n = trace.t.length;
        if (n && sameTime(time, trace.t[n - 1])) {
          if (n > 1 && trace.v[n - 2] === value) { trace.t.pop(); trace.v.pop(); countEvents--; }
          else trace.v[n - 1] = value;
          trace.last = value; continue;
        }
        if (++countEvents > 1000000) throw new RangeError('fastsim: análise excede 1000000 registros de chave; reduza a duração');
        trace.t.push(time); trace.v.push(value); trace.last = value;
      }
    };
    if (switchAnalysis.length) st.e.setSwitchHook(captureSwitches);
  }
  if (integrateLoss || analysis?.groups.length) st.e.setSubStepHook((h, y0, y1, switches, offset) => {
    if (integrateLoss) lossHook(h, y0, y1, switches);
    if (analysis) for (const g of analysis.groups) {
      for (let i = 0; i < g.entries.length; i++) {
        const out = g.entries[i].out;
        g.values0[i] = y0[out]; g.values1[i] = y1[out];
      }
      g.accumulator.addDuration(c.t + offset, h, g.values0, g.values1);
    }
  }, {allOutputs: !!analysis?.groups.length});

  /* inicialização: passada seca para entradas em t=0 e saídas iniciais das redes */
  c.dry = true; c.k = 0; c.t = 0;
  timerPlanner?.next(0, dt);
  evalSignals();
  c.dry = false;
  if (E) { fillElec(0); }
  // partida em regime: o que ela não consegue calcular é dito, e a simulação parte das condições iniciais dos componentes
  let steady = null;
  if (sim.steadyStart) {
    steady = steadyStart({ plan, sigs, inst, motors, sw, xe, xm, devices });
    log(steady.applied ? `partida em regime permanente: ${Number(steady.frequency.toPrecision(6))} Hz` : `aviso: partida em regime não aplicada: ${steady.reason}`);
    if (steady.applied && E) fillElec(0);
  }
  if (M) { fillMech(); st.m.output(xm, um, ym); readSensors(M.sensors, ym); for (let k = 0; k < motors.length; k++) sigs[motors[k].m.wmSig][0] = ym[M.motors[k].wOut]; }
  if (T) { fillTherm(); st.t.output(xt, ut, yt); readSensors(T.sensors, yt); }
  if (predictive) {
    for (const [i, tr] of trajectories) tr.init(sigs[i][0]);
    for (let k = 0; k < motors.length; k++) motors[k].speed.init(wmOf(k));
  }
  if (E) { for (const mo of motors) if (mo.m.thetaSig !== undefined) sigs[mo.m.thetaSig][0] = mo.m.motor.angle(mo.st); }
  applyThermal();
  applyPv();
  if (E) {
    fillElec(0);
    try {
      applyCtl();
      st.e.output(xe, ue, ye, sw);
      if (sample && E.net.diodeIds.length) st.e.resolveInputs(xe, ue, ye, 0);
    } catch (error) { throw electricalError(error); }
    readSensors(E.sensors, ye);
    if (captureSwitches) captureSwitches(0, sw);
    yePrev.set(ye);
    for (const q of igbts) { q.gPrev = sw[q.q.gate]; q.iEnd = ye[q.q.iOut]; q.vEnd = ye[q.q.vOut]; }
  }
  if (E && onLog) try { warnCoupling(); } catch { /* informativo */ }
  /* Current source driven by a signal that is not a known function of time (a controller, a sampled or stateful block) at a node with only R, L and current sources:
   * the source is a staircase, its jump is absorbed by L within L/R, and the voltage recorded at the end of each step is near zero instead of L·di/dt. Say so. */
  if (E && onLog) try {
    const all = E.elements ?? [], stair = new Set(slopeIdx), tc = E.net.timeConstants(sw);
    if (tc.tauMin < dt) {
      // an ammeter (a 0 V source) is a wire: its two nodes are one
      const zero = (x) => x.kind === 'V' && E.inputs[x.input]?.kind === 'dc' && E.inputs[x.input].value === 0, root = new Map();
      const find = (n) => { while (root.has(n) && root.get(n) !== n) n = root.get(n); return n; };
      for (const x of all) if (zero(x)) { const a = find(x.a), b = find(x.b); if (a !== b) root.set(a === '0' ? b : a, a === '0' ? a : b); }
      const NODE_STATE = new Set(['C', 'MC', 'NC', 'V', 'E', 'H', 'XF']);   // what gives the node a capacitance or fixes its voltage; switches, diodes and resistors do neither
      const els = all.filter((x) => !zero(x)), touching = (n) => els.filter((x) => find(x.a) === n || find(x.b) === n), bad = [];
      for (const e of els) {
        if (e.kind !== 'I' || E.inputs[e.input]?.kind !== 'sig' || stair.has(e.input)) continue;
        for (const n0 of [e.a, e.b]) { const n = find(n0); if (n !== '0' && !touching(n).some((x) => NODE_STATE.has(x.kind)) && touching(n).some((x) => x.kind === 'L')) bad.push(`${e.id} (nó ${n0})`); }
      }
      if (bad.length) log(`aviso: fonte de corrente comandada por sinal que não é função conhecida do tempo em nó sem capacitância nem tensão imposta, só com indutâncias e resistências: ${[...new Set(bad)].join(', ')}. A corrente é uma escada por passo e a tensão do nó, registrada no fim do passo, sai perto de zero em vez de L·di/dt (τmin = ${fmtT(tc.tauMin)} < dt = ${fmtT(dt)}). Ponha um capacitor no nó ou reduza o passo.`);
    }
  } catch { /* informativo */ }
  if (E && onLog) { try { const tc = E.net.timeConstants(sw); log(`electrical: τmin=${fmtT(tc.tauMin)}, τmax=${fmtT(tc.tauMax)} (initial topology), dt/τmin=${Number((dt / tc.tauMin).toPrecision(3))}`); } catch { /* informativo */ } }

  /* registro: sinais contínuos na grade comum (a cada `decimation` passos); sinais discretos (r.rate, ver model.js assignRates) só nos seus
     instantes de amostragem, com vetor de tempo próprio. recordInterval seleciona um subconjunto em cada grade. No modo contínuo (scope) só os sinais pedidos ao vivo são
     gravados, em buffers de `bufferRows` linhas esvaziados a cada envio (os discretos também só nas amostras). */
  const liveWant = new Set(onChunk ? chunkSignals ?? [] : []);
  const layout = recordingLayout(plan.records, { N, dt, scheduler, decimation: sim.decimation, recordInterval, continuous, bufferRows, liveWant });
  const {groups: dgroups, drecs, gridRecords, nrec, decimation: dec} = layout;
  const arrsOf = (r, n) => Array.from({ length: r.dtype === 'complex' ? 2 * r.width : r.width }, () => new Float64Array(n));
  for (const g of dgroups) { g.t = new Float64Array(g.len); g.i = 0; g.sent = 0; }
  for (const d of drecs) {
    d.arrs = arrsOf(d.r, d.g.len);
    d.g.recs.push(d);
  }
  const discRec = (r) => r.rate && (!continuous || r.names.some((n) => liveWant.has(n)));
  const tOut = new Float64Array(nrec);
  const recs = gridRecords.map((r) => ({ r, arrs: arrsOf(r, nrec) }));
  let nr = 0;
  /* modo ao vivo: fatias das amostras gravadas desde o último envio, só dos sinais pedidos (sem complexos) */
  let sent = 0, lastChunk = t0;
  const live = [];
  if (onChunk) {
    const want = liveWant;
    for (const { r, arrs } of recs) {
      if (r.dtype === 'complex') continue;
      const names = r.names.filter((n) => want.has(n));
      if (names.length) live.push({ names, arrs, scalar: r.width === 1 });
    }
    for (const { r, arrs, g } of drecs) {   // discretos: as amostras novas e os seus instantes (`times` do pedaço)
      if (r.dtype === 'complex') continue;
      const names = r.names.filter((n) => want.has(n));
      if (names.length) live.push({ names, arrs, scalar: r.width === 1, g });
    }
  }
  const flushChunk = (final) => {
    if (nr === sent && !final && dgroups.every((g) => g.i === g.sent)) return;
    const sg = {}, times = {};
    for (const { names, arrs, scalar, g } of live) {
      const a0 = g ? g.sent : sent, a1 = g ? g.i : nr;
      const val = scalar ? arrs[0].slice(a0, a1) : arrs.map((a) => a.slice(a0, a1));
      for (const n of names) { sg[n] = val; if (g) times[n] = g.t.slice(a0, a1); }
    }
    const tt = tOut.slice(sent, nr);
    sent = nr; lastChunk = now();
    for (const g of dgroups) g.sent = g.i;
    onChunk({ t: tt, signals: sg, times, final });
  };
  /** Modo contínuo: um buffer cheio é enviado e todos recomeçam do início (nada se acumula). */
  const wrap = () => { if (onChunk) flushChunk(false); nr = 0; sent = 0; for (const g of dgroups) { g.i = 0; g.sent = 0; } };

  const abortErr = () => Object.assign(new Error('simulação interrompida'), { code: 'FASTSIM_ABORTED' });
  const every = Number.isFinite(N) ? Math.max(1, Math.floor(N / 200)) : Infinity;
  let lastYield = now();
  let lastProg = -1;
  const baseDt = dt;
  let k = 0, grid = true, next = 0, clockCuts = 0, timerCuts = 0;
  for (let tick = 0; k <= N; tick++) {
    c.k = tick;
    c.onGrid = grid;   // the step starts on the nominal grid (not at a cut of the scheduler or of a timer): the only place a trigger is watched and committed
    c.t = grid ? k * baseDt : next;
    const end = (k + 1) * baseDt;
    c.prevDt = c.dt;
    const deadline = scheduler?.advance(c.t, end) ?? end;
    const timerDeadline = timerPlanner?.next(c.t, deadline) ?? deadline;
    next = k === N ? end : timerDeadline;
    const closesGrid = next === end;
    const dt = c.dt = grid && closesGrid ? baseDt : Math.min(baseDt, next - c.t);
    if (!closesGrid) { if (next < deadline) timerCuts++; else clockCuts++; }
    if (tick % 1024 === 0 && signal && signal.aborted) throw abortErr();
    if (yieldMs > 0 && (tick & 255) === 0 && now() - lastYield >= yieldMs) { yield { k, t: c.t }; lastYield = now(); drainInputs = true; }
    if (onProgress && k % every === 0 && k !== lastProg) { lastProg = k; onProgress(Number.isFinite(N) ? k / N : 0); }
    if (commands && (drainInputs || commands.pending?.())) {   // what arrived while the Worker was between slices; at most the edges the queue allows per step
      drainInputs = false;
      for (const e of commands.take(tick, c.t)) { if (inputIds.has(e.id)) { c.inputs.set(e.id, e.value); if (!continuous) inputLog.push({ ...e, step: tick, t: c.t }); } else inputRefused++; }   // `tick` counts every effective step (also the ones cut by a clock or an event); `k` only the grid: two edges in one `k` must stay two steps
    }
    evalSignals();
    if (grid) for (const i of gridSamples.keys()) gridSamples.set(i, sigs[i][0]);
    for (let i = 0; i < taps.length; i++) taps[i](c.t, sigs);   // the instruments look at every step, before any decimation; they only read
    if (onChunk && (tick & 255) === 0 && now() - lastChunk >= chunkMs) flushChunk(false);
    if (grid && k % dec === 0) {
      tOut[nr] = c.t;
      for (let i = 0; i < recs.length; i++) { const { r, arrs } = recs[i], s = sigs[r.sig]; for (let j = 0; j < arrs.length; j++) arrs[j][nr] = s[j]; }
      nr++;
      if (continuous && nr === nrec) wrap();   // scope mode: nothing accumulates
    }
    for (let q = 0; q < dgroups.length; q++) {   // amostras discretas: depois das saídas do passo, como a grade comum
      const g = dgroups[q];
      if (g.clock ? !g.clock.due : k < g.k0 || (k - g.k0) % g.n !== 0) continue;
      if (g.stride > 1 && g.sampleIndex++ % g.stride !== 0) continue;
      const i = g.i++;
      g.t[i] = c.t;
      for (const { r, arrs } of g.recs) { const sv = sigs[r.sig]; for (let j = 0; j < arrs.length; j++) arrs[j][i] = sv[j]; }
      if (continuous && g.i === g.len) wrap();
    }
    if (k === N) break;
    let cuts = sources?.cuts.get(k);
    let atJump = closesGrid && sources?.boundaries.has(k + 1);
    if (cuts && scheduler) {
      const origin = k * baseDt;
      if (cuts.some(tau => sameTime(origin + tau, next))) { atJump = true; sourceEvents++; }
      cuts = cuts.filter(tau => origin + tau > c.t + timeSlack(c.t, c.t) && origin + tau < next - timeSlack(next, next))
        .map(tau => origin + tau - c.t);
    }
    c.cuts = cuts;
    if (cuts) sourceEvents += cuts.length;
    if (physical) physical.prepare();
    if (ms) ms.step();   // before the other updates: it evaluates the loop at the stage states and restores the base-step signals
    for (let i = 0; i < updaters.length; i++) { const b = updaters[i]; b.B.update(b.state, b.ins, c); }
    if (triggers.size && grid) commitTriggers(triggers, sigs);   // the level of the trigger signals at the end of the step: the reference of the next edge
    if (E) {
      if (predictive && thermIg.length) applyThermal(c.t + dt / 2);
      applyPv();
      if (regs.length) applyRegs(c.t);
      try { applyCtl(); } catch (error) { throw electricalError(error); }
      fillElec(c.t, true);
      if (slopeSrc && slopeIdx.length && !evMode) {   // middle value and change over the step of the time-driven inputs
        slopeKeep.set(ue); slopeU0.set(ue); slopeU1.set(ue); slopeE.set(ue);
        slopeSrc.sample(slopeU0, 0, false); slopeSrc.sample(slopeU1, dt, true); slopeSrc.sample(slopeE, dt, false); slopeSrc.sample(ue, dt / 2, false);   // slope: left limit at the end; recorded value: the right one
        for (const i of driveIdx) if (!slopeIdx.includes(i)) ue[i] = slopeKeep[i];   // the other inputs stay as they were
        for (const i of slopeIdx) {
          const d = slopeU1[i] - slopeU0[i], k = 2 * (slopeU0[i] + slopeU1[i]) - 4 * ue[i];
          slopeOk[i] = st.e.smoothInput(slopeU0[i], d, k, ue[i]) ? 1 : 0;
          if (slopeOk[i]) { st.e.du[i] = d; st.e.dk[i] = k; } else { st.e.du[i] = 0; st.e.dk[i] = 0; ue[i] = slopeKeep[i]; }   // not smooth (an onset or jump inside the step): staircase as before
        }
      }
      if (predictive) for (let k = 0; k < motors.length; k++) {
        const mo = motors[k], {motor, iOut, base} = mo.m;
        for (let j = 0; j < iOut.length; j++) mo.i[j] = ye[iOut[j]];
        mo.startTorque = motor.torque(mo.st, mo.i);
        if (motor.predictEmf) {
          const next = motor.predictEmf(mo.st, mo.i, wmOf(k, true), dt, mo.future);
          for (let j = 0; j < next.length; j++) ue[base + j] = (ue[base + j] + next[j]) / 2;
        }
      }
      if (coupled.length) coupledEmf(evMode ? null : sw);
      yePrev.set(ye);
      try {
        if (evMode) {
          collectEvents(c.t);
          if (cuts && sample) for (const tau of cuts) evq.push({tau, source: true});
          st.e.stepEvents(xe, ue, sw, evq, ye, sample, dt);
        }
        else st.e.step(xe, ue, sw, ye);
      } catch (error) { throw electricalError(error); }
      // Direct feedthrough at the recording instant uses endpoint inputs, not interval averages.
      if (endpoint) {
        for (let i = 0; i < E.inputs.length; i++) {
          const s = E.inputs[i];
          if (!sample && s.kind === 'sine') ue[i] = s.amp * sineFactor(s, c.t + dt) + s.off;
          if (predictive && s.kind === 'sig') ue[i] = physical.next[s.sig][0];
        }
        if (slopeSrc && !evMode) for (const i of slopeIdx) if (slopeOk[i]) ue[i] = slopeE[i];
        if (sample) sample(dt, false);
        if (sample && atJump) {
          try { st.e.resolveInputs(xe, ue, endpoint, dt); } catch (error) { throw electricalError(error); }
        } else st.e.project(xe, ue, endpoint);
      }
      readSensors(E.sensors, endpoint ?? ye);
      // motores: torque e fluxo
      for (let m = 0; m < motors.length; m++) {
        const mo = motors[m], io = mo.m.iOut;
        if (predictive && !mo.m.motor.lateTorque) {
          for (let j = 0; j < io.length; j++) mo.i[j] = (mo.i[j] + ye[io[j]]) / 2;
          mo.m.motor.stepFlux(mo.st, mo.i, wmOf(m, true), dt);
        }
        for (let j = 0; j < io.length; j++) mo.i[j] = ye[io[j]];
        const late = mo.m.motor.lateTorque;   // PMSM: torque com o ângulo do fim do passo, consistente com as correntes do fim do passo
        if (late) mo.m.motor.stepFlux(mo.st, mo.i, wmOf(m, true), dt);
        const te = mo.m.motor.torque(mo.st, mo.i);
        mo.teSum += (predictive ? (mo.startTorque + te) / 2 : te) * (dt / baseDt); sigs[mo.m.teSig][0] = te;
        if (mo.m.pfeOut) { let pf = 0; for (const o of mo.m.pfeOut) pf += ye[o] * ye[o]; sigs[mo.m.pfeSig][0] = pf / mo.m.iron.Rc; }   // perdas no ferro: Σ v_G²/Rc
        if (!late && !predictive) mo.m.motor.stepFlux(mo.st, mo.i, wmOf(m), dt);
        if (mo.m.thetaSig !== undefined) sigs[mo.m.thetaSig][0] = mo.m.motor.angle(mo.st);
      }
      teCount += dt / baseDt;
      // perdas dos IGBTs (modo de eventos: acumuladas por sub-intervalo em lossHook)
      if (!integrateLoss) for (let g = 0; g < igbts.length; g++) {
        const q = igbts[g], i = ye[q.q.iOut], v = ye[q.q.vOut], ip = yePrev[q.q.iOut], vp = yePrev[q.q.vOut], gt = sw[q.q.gate];
        q.e += conductionLoss(i, q.p, !!gt) * dt;
        if (gt && !q.gPrev) { if (i > 0) q.e += switchingEnergy('on', vp, i, q.p); }
        else if (!gt && q.gPrev) { if (ip > 0) q.e += switchingEnergy('off', v, ip, q.p); }
        else if (ip < 0 && i > -1e-6 * q.p.Iref && !gt) q.e += switchingEnergy('rr', v, ip, q.p);
        q.gPrev = gt;
      }
    }
    if (mechAcc) accumulateMech(dt / baseDt);
    if (T && !predictive && eventSignals.size) accumulateTherm(dt / baseDt, true);
    grid = closesGrid;
    if (!grid) continue;
    k++;
    if (M && k % mechDec === 0) {
      fillMech(true);
      if (mechAcc) mechAcc.fill(0);
      st.m.step(xm, um, null, ym);
      readSensors(M.sensors, ym);
      if (predictive) for (const s of M.sensors) trajectories.get(s.sig).update(sigs[s.sig][0], k * baseDt);
      if (predictive) for (let m = 0; m < motors.length; m++) motors[m].speed.update(ym[M.motors[m].wOut], k * baseDt);
      for (let m = 0; m < motors.length; m++) { motors[m].teSum = 0; sigs[motors[m].m.wmSig][0] = ym[M.motors[m].wOut]; }
      teCount = 0;
    } else if (!M && k % mechDec === 0) { teCount = 0; }
    if (T && !predictive) accumulateTherm(1, false);
    if (k % thDec === 0) {
      for (let g = 0; g < igbts.length; g++) { igbts[g].P = igbts[g].e / dtt; igbts[g].e = 0; sigs[igbts[g].q.plossSig][0] = igbts[g].P; }
      if (T) {
        fillTherm(true); st.t.step(xt, ut, null, yt); readSensors(T.sensors, yt);
        if (predictive) for (const s of T.sensors) trajectories.get(s.sig).update(sigs[s.sig][0], k * baseDt);
        else applyThermal();
      }
    }
  }
  if (onProgress) onProgress(1);
  if (onChunk) flushChunk(true);

  /* resultado */
  const signalsOut = {}, times = {}, rates = {};
  const t = nr === nrec ? tOut : tOut.slice(0, nr);
  const put = (r, arrs, tt) => {
    const names = [];
    if (r.dtype === 'complex') {   // complexo: duas séries, name.re e name.im (vetores: uma coluna por elemento)
      const pick = (o) => { const a = arrs.filter((_, j) => j % 2 === o); return r.width === 1 ? a[0] : a; };
      const re = pick(0), im = pick(1);
      for (const n of r.names) { signalsOut[`${n}.re`] = re; signalsOut[`${n}.im`] = im; names.push(`${n}.re`, `${n}.im`); }
    } else {
      const val = r.width === 1 ? arrs[0] : arrs;
      for (const n of r.names) { signalsOut[n] = val; names.push(n); }
    }
    if (tt) for (const n of names) { times[n] = tt; rates[n] = { Ts: r.rate.Ts, offset: r.rate.offset || 0 }; }
  };
  for (const { r, arrs } of recs) if (!discRec(r)) put(r, arrs, null);
  for (const { r, arrs, g } of drecs) put(r, g.i === g.len ? arrs : arrs.map((a) => a.slice(0, g.i)), g.i === g.len ? g.t : g.t.slice(0, g.i));
  if (analysis) {
    const used = new Set([...Object.keys(signalsOut), ...analysisReservedNames].map(n => n.replace(/[^A-Za-z0-9_]/g, '_')));
    const mint = (base) => {
      base = 'analysis_' + base.replace(/[^A-Za-z0-9_]/g, '_');
      let name = base, n = 2;
      while (used.has(name) || used.has(name + '_t')) name = base + '_' + n++;
      used.add(name); used.add(name + '_t'); return name;
    };
    const add = (name, values, tt, rate) => { signalsOut[name] = values; times[name] = tt; rates[name] = rate; };
    for (const g of analysis.groups) {
      const result = g.accumulator.result();
      for (let i = 0; i < g.entries.length; i++) {
        const {name, fields} = g.entries[i], data = result.signals[g.keys[i]];
        for (const [field, suffix] of [['mean', 'mean'], ['rms', 'rms'], ['integral', 'integral'], ['integralSquared', 'integral2']])
          if (fields.includes(field)) add(mint(name + '_' + suffix), data[field], result.windowEnds, {Ts: g.period, offset: g.period});
      }
    }
    for (const trace of switchTraces) if (trace.on && trace.t.length) {
      add(mint(trace.id + '_switch'), Float64Array.from(trace.v), Float64Array.from(trace.t), {event: true});
    }
  }
  let topologies = 0, hits = 0, misses = 0;
  for (const s of Object.values(st)) { const a = s.stats(); topologies += a.topologies; hits += a.cacheHits; misses += a.cacheMisses; }
  const scriptCalls = inst.reduce((a, b) => a + (b.type === 'script' ? b.state.calls : 0), 0);
  return { t, signals: signalsOut, times, rates, ...(commands ? { inputLog, inputRefused, inputDiscarded: commands.pending?.() ?? 0 } : {}), stats: { ...(steady ? { steadyStart: steady } : {}), minTs: minSamplingPeriod(plan.blocks.map((b) => ({ id: b.id, type: b.type, params: b.params }))), recordingDecimation: dec, mechDecimation: mechDec, thermalDecimation: thDec, steps: N, clockCuts, ...(timerPlanner ? {timerCuts} : {}), wallMs: now() - t0, topologies, cacheHits: hits, cacheMisses: misses, scriptCalls, switchingEvents: evMode || !!sources || !!scheduler,
    diodeLocalization, eventDivisions: evMode ? Math.max(1, Math.round(1 / eventQuant)) : 0, events: nEvents + sourceEvents, sourceEvents, recoverySplits: st.e?.stats().recoverySplits ?? 0, diodeSplits: st.e ? st.e.stats().diodeSplits : 0 } };
}
