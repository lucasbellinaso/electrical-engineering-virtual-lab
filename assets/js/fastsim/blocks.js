/**
 * Blocos de sinal do simulador rápido (docs/FAST-SIM.md, seção 4). Sinais são `Float64Array` de largura (width) >= 1;
 * escalares são largura 1, bool/int são números. Os blocos escrevem em vetores de saída pré-alocados (laço quente sem alocação).
 *
 * Contrato de cada tipo `BLOCKS[type]`:
 *  - `feedthrough(params) -> boolean`  a saída no passo depende das entradas do mesmo passo (usado na ordenação e no erro de laço
 *    algébrico; blocos com estado puro, como integrator e delay, não têm);
 *  - `widths(params, inW, ctx) -> number[]|null`  larguras das saídas dadas as larguras das entradas (`undefined` = desconhecida
 *    ainda; devolve `null` se não der para decidir; lança Error em incompatibilidade);
 *  - `init(params, ctx) -> state`  `ctx = {id, dt, inW, outW, scriptHost, S0}`;
 *  - `output(state, ins, outs, c)`  chamado uma vez por passo na ordem topológica; `c = {t, k, dt, dry}` (k = índice do passo,
 *    t = k·dt; `dry` = passada de inicialização, sem efeitos colaterais);
 *  - `update(state, ins, c)` (opcional) avança o estado discreto com as entradas do passo (após todas as saídas);
 *  - `sampleTime(params) -> number` (0 = a cada passo);
 *  - `types(params, inT, ctx) -> string[]`  (opcional) dtype das saídas ('real'|'bool'|'int'|'complex') dados os das entradas (padrão: tudo 'real');
 *    `complex: true` declara que o bloco aceita entradas complexas (senão erro de compilação); `complexPorts: [k]` = entradas que exigem
 *    número (real/int/complexo) e rejeitam bool;
 *  - `events(state, samples, c, emit)`  (opcional; pwm, compare) instantes de comutação dentro de [t, t+dt]: `samples = [{tau, ins}]`
 *    (tau crescente, o primeiro em 0 com as entradas reais; os demais são extrapolações exatas por avaliação antecipada dos blocos
 *    `pure`), chama `emit(port, elem, tau, newValue)` com o instante por interpolação linear;
 *  - `algebraic: true`  álgebra sem estado que não é `pure` (não é avaliada antecipadamente pelo motor): só propaga a taxa das entradas (`carriesRate`)
 *  - `pure: true`  saída sem estado (função só de t e das entradas), avaliável antecipadamente em t+τ; `breaks(state, t, dt) -> tau[]`
 *    (opcional) instantes de quebra da linearidade por trecho (portadora triangular).
 * Sinais complexos são `Float64Array` intercalados [re,im] com largura = número de elementos complexos (comprimento 2·width).
 * Blocos amostrados (dtf, dss, zoh, delay, script com Ts>0) agem em offset + n·Ts (parâmetro opcional
 * `offset`, padrão 0), e seguram a saída entre amostras: o valor segurado é o D/A visto pela parte contínua; o registro de um sinal
 * discreto guarda só as amostras (engine.js).
 * @module fastsim/blocks
 */
import { createSimpleCInstance } from './simple-c.js';
import { createCFunctionInstance, cFunctionPorts } from './c-function.js';
import { createBlackBoxInstance } from './blackbox.js';
import { adcChannels, dacChannels, adcRead, dacWrite, delaySteps, perChannel } from './dsp-peripherals.js';
import { createPwmChannel } from './dsp-pwm.js';
import { isInheritTs } from './inherit-ts.js';
import {timerConfig, timerState, timerAdvance, timerPreview} from './timer.js';
import {NO_LEVEL, levelOf, edgeKind, isEdge} from './edge-detect.js';
import { clarke, iclarke, parkAxes, dqToAlphaBeta, alphaBetaToDq } from './transforms.js';
import { zipConfig } from './zip.js';
import { cplAc3Currents, cplAc3Inputs, cplAc1Current, cplAc1Inputs, AmpWindow, effectiveFrequency, deltaCurrents, requestedPowers, effectivePriority, internalAngle } from './cpl-ac.js';
import { tf2ss, c2d } from '../core/control.js';
import { widgetChannels } from '../editor/widgets/contract.js?v=1.1.183';
import { FASTSIM_SINK_TYPES, FASTSIM_SOURCE_TYPES, initialCommandValue, widgetConfigProblem } from '../editor/domains/fastsim-widgets.js?v=1.1.183';
import { interp1, prepareGrid2, interp2Grid, MAX_GRID2_CELLS } from '../core/numeric.js';
import { signalTable } from './signal-file.js?v=1.1.183';
import { c2dModel } from '../core/discretization.js';
import { measurementWindow, harmonicSpectrum, windowMeasures, thdTotalPercent, tddPercent } from '../core/spectrum.js';
import { powerMeasures, splitIntegral, METHODS as POWER_METHODS, ENERGY_UNITS } from '../core/power-measure.js';
import { powerMeterOutputs, powerMeterMode, powerSplitOutputs, powerSplitMethod, harmonicMeterOutputs, harmonicMeterHmax, harmonicMeterWidth, harmonicMeterF1Pin, rmsMeanOutputs, pllOutputs, pllPhases, pllMethod, pllTuning, pllQuadrature, flagOn } from './measure-pins.js';
import { tf as makeTF, ss as makeSS } from '../core/models.js';
import { zpkToSS, parallelToSS } from '../core/tf-sections.js';
import { filterSS, filterCoefficients } from '../core/filters.js';
import { PidError, tfToGains, continuousCoefficients, tustinCoefficients, discreteCoefficients, zTfCoefficients, discreteGains, defaultBackCalcGain, defaultPrewarpFrequency } from '../core/pid.js';

/** number | number[][] | Float64Array -> Float64Array (achatado por linhas). */
export function toVec(v) {
  if (typeof v === 'number') return Float64Array.of(v);
  if (typeof v === 'boolean') return Float64Array.of(v ? 1 : 0);
  if (v instanceof Float64Array) return v;
  if (Array.isArray(v)) {
    const out = [];
    for (const r of v) { if (Array.isArray(r)) out.push(...r); else out.push(r); }
    return Float64Array.from(out);
  }
  throw new Error(`fastsim: valor numérico esperado, recebido ${typeof v}`);
}
const row = (v) => Array.from(toVec(v));
const scalar = (v, name, id) => {
  const a = toVec(v);
  if (a.length !== 1) throw new Error(`fastsim: ${id}: '${name}' deve ser escalar`);
  return a[0];
};
const integratorGain = (p, id) => { const k = scalar(p.ki ?? 1, 'ki', id); if (!Number.isFinite(k)) throw new Error(`fastsim: ${id}: ki deve ser finito`); return k; };
const posFinite = (v, name, id) => { if (!(v > 0) || !Number.isFinite(v)) throw new Error(`fastsim: ${id}: ${name} deve ser finito e > 0 (recebido ${v})`); return v; };
const samples = (Ts, dt, id) => {
  if (!(Ts > 0)) return 1;
  const n = Math.round(Ts / dt);
  if (n < 1 || Math.abs(n * dt - Ts) > 1e-6 * Ts + 1e-12) throw new Error(`fastsim: ${id}: Ts=${Ts} deve ser múltiplo inteiro de dt=${dt} (use dt igual ao mdc dos períodos de amostragem, ou um divisor dele)`);
  return n;
};
/**
 * Com relógios independentes, os blocos da mesma taxa compartilham clock.due. Na grade fixa, `step` = round(Ts/dt) passos entre amostras e `k0` = round(offset/dt) passos até a primeira (offset em [0, Ts)).
 * Ver `sampleRate` e docs/FAST-SIM.md, "Tempo discreto e múltiplas taxas".
 */
const schedule = (p, dt, id, clock) => {
  const Ts = Number(p.Ts ?? 0), step = clock ? 0 : samples(Ts, dt, id);
  const off = Number(p.offset ?? 0);
  if (!(Ts > 0)) return { step, k0: 0 };
  if (!Number.isFinite(off) || off < 0 || off >= Ts) throw new Error(`fastsim: ${id}: offset=${off} deve estar em [0, Ts) com Ts=${Ts}`);
  if (clock) return { clock };
  const k0 = Math.round(off / dt);
  if (Math.abs(k0 * dt - off) > 1e-6 * Ts + 1e-12) throw new Error(`fastsim: ${id}: offset=${off} deve ser múltiplo inteiro de dt=${dt}`);
  return { step, k0 };
};
/** O passo k é um instante de amostragem do bloco (estado com `step` e `k0` de `schedule`). */
const hit = (s, k) => s.clock ? s.clock.due : k >= s.k0 && (k - s.k0) % s.step === 0;
/**
 * Taxa de amostragem declarada por um bloco: `{Ts, offset}` (s) para blocos amostrados (Ts > 0), `null` para os de tempo contínuo
 * (avaliados a cada passo dt). Usada pela compilação para marcar os sinais discretos (model.js, `rate` dos sinais).
 */
export function sampleRate(type, p) {
  const B = BLOCKS[type];
  const Ts = B?.sampleTime ? Number(B.sampleTime(p ?? {})) : 0;
  if (!(Ts > 0) || !Number.isFinite(Ts)) return null;
  return { Ts, offset: type === 'sim_dsp' ? dspOffset(p ?? {}) : Number(p?.offset ?? 0) || 0 };
}
/** Instant of the ADC trigger inside the interrupt period of a Simulated DSP: the carrier valley (0), its peak (half a carrier period for the triangle) or `trigOffset`. */
export function dspOffset(p) {
  const t = String(p.adcTrigger ?? 'valley').trim().toLowerCase();
  if (t === 'peak') return String(p.pwmType ?? 'saw').trim().toLowerCase() === 'triangle' ? 0.5 / (Number(p.pwmFreq ?? 10000) || 10000) : 0;
  return t === 'offset' ? Number(p.trigOffset ?? 0) || 0 : 0;
}
/**
 * Tipos do motor que aceitam Ts = -1 (período herdado do bloco anterior; fastsim/inherit-ts.js, resolvido em model.js antes da ordenação):
 * todo bloco que pode ser discreto, menos o amostrador (`sampler`), que define a taxa, e o `from_file`, cujo Ts é o do arquivo.
 * O `nlss` só herda no domínio discreto.
 */
export const INHERITS_TS = Object.freeze(new Set(['lut', 'latch', 'zoh', 'delay', 'delayn', 'circbuf', 'quantizer', 'quantizer_s', 'dtf', 'dss', 'dintegrator', 'dfilter', 'pid', 'zpk', 'rpk', 'script', 'simple_c', 'c_function', 'sim_dsp', 'blackbox', 'nlss',
  'rms_mean', 'power_meter', 'power_split', 'harmonic_meter', 'pll', 'timer', 'sample_hold', 'edge_detect', 'counter', 'fsm', 'unwrap', 'rate_limiter', 'relay', 'backlash']));
/** Tipos cujo Ts só existe no domínio discreto (`domain`): no contínuo o Ts é ignorado. */
export const DOMAIN_TS = Object.freeze(new Set(['nlss', 'timer', 'sample_hold', 'latch', 'lut', 'edge_detect', 'counter', 'fsm', 'unwrap', 'rate_limiter', 'relay', 'backlash']));
/** O bloco pede o Ts herdado (Ts = -1 num tipo de INHERITS_TS). */
/** Blocks whose `domain` accepts 'auto': discrete, with the rate of the inputs, when all of them share one discrete rate; continuous otherwise (resolved at compile time, `inheritSampleTimes`). */
export const AUTO_DOMAIN = Object.freeze(new Set(['sample_hold', 'latch', 'edge_detect', 'counter', 'fsm', 'unwrap', 'rate_limiter', 'relay', 'backlash']));
/** `unwrap` in `wrap` mode has no state: its `domain` is ignored (it stays algebraic, with no rate of its own). */
export const wrapOnly = (type, p) => type === 'unwrap' && String(p?.mode ?? 'unwrap').toLowerCase() === 'wrap';
export const autoDomain = (type, p) => AUTO_DOMAIN.has(type) && !wrapOnly(type, p) && String(p?.domain ?? '').toLowerCase() === 'auto';
export function inheritsTs(type, p) {
  if (!INHERITS_TS.has(type) || !isInheritTs(p?.Ts) || wrapOnly(type, p)) return false;
  return !DOMAIN_TS.has(type) || String(p.domain ?? 'continuous').toLowerCase() === 'discrete';
}
const bcast = (a, b, id) => {
  if (a === b) return a;
  if (a === 1) return b;
  if (b === 1) return a;
  throw new Error(`fastsim: ${id}: larguras incompatíveis (${a} e ${b})`);
};
const known = (w) => w.every((x) => x !== undefined);
/** largura de saída de um bloco elemento a elemento com broadcast escalar, inferida das entradas já conhecidas (laços vetoriais):
 *  alguma conhecida > 1 decide; todas conhecidas = 1 e alguma desconhecida -> null (pode ser vetor). */
const bwidth = (inW, n, id) => {
  const sl = inW.slice(0, n), k = sl.filter((x) => x !== undefined);
  if (!k.length) return null;
  const w = k.reduce((a, b) => bcast(a, b, id), 1);
  return w > 1 || k.length === sl.length ? w : null;
};

/** Rank dos dtypes: bool < int < real < complex. */
const RANK = { bool: 0, int: 1, real: 2, complex: 3 };
export const joinType = (...ts) => ts.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'bool');
export const isCx = (t) => t === 'complex';
/** Comprimento do vetor de um sinal de `w` elementos do tipo `t`. */
export const sigLength = (w, t) => (t === 'complex' ? 2 * w : w);
const cxAt = (u, i, sc, cx) => { const j = sc ? 0 : i; return cx ? u[2 * j] : u[j]; };
const cyAt = (u, i, sc, cx) => (cx ? u[2 * (sc ? 0 : i) + 1] : 0);

const BLOCKS = {};

/* ------------------------------ fontes ------------------------------ */
BLOCKS.constant = {
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: (p) => [toVec(p.value).length],
  init: (p) => ({ v: toVec(p.value) }),
  output: (s, ins, outs) => { outs[0].set(s.v); },
};
// At a known boundary, integrate up to the left limit and record the right limit.
function beforeEdge(t, start, left) {
  const eps = 4 * Number.EPSILON * Math.abs(start);
  return left ? t <= start + eps : t < start - eps;
}
BLOCKS.step = {
  start: s => s.t0,
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: (p) => [Math.max(toVec(p.before).length, toVec(p.after).length)],
  init: (p, c) => ({ t0: scalar(p.t0, 't0', c.id), b: toVec(p.before), a: toVec(p.after) }),
  output: (s, ins, outs, c) => {
    const src = beforeEdge(c.t, s.t0, c.left) ? s.b : s.a, o = outs[0];
    for (let i = 0; i < o.length; i++) o[i] = src[src.length === 1 ? 0 : i];
  },
};
// Shared by scalar/vector signals and single/three-phase electrical sources.
export function sineTiming(p, id) {
  const startTime = scalar(p.startTime, 'startTime', id), beforeStart = p.beforeStart;
  if (!Number.isFinite(startTime) || startTime < 0) throw new Error(`fastsim: ${id}.startTime deve ser finito e >= 0`);
  if (beforeStart !== 'initial' && beforeStart !== 'offset') throw new Error(`fastsim: ${id}.beforeStart deve ser initial ou offset`);
  return { startTime, beforeStart };
}
export function sineFactor(s, t, left = false) {
  const start = s.startTime;
  // Roundoff in k*dt or t+dt must not postpone an aligned jump by a whole step.
  if (s.beforeStart === 'offset' && beforeEdge(t, start, left)) return 0;
  return Math.sin(s.w * Math.max(0, t - start) + s.ph);
}
BLOCKS.sine = {
  start: s => s.startTime,
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: (p) => [Math.max(toVec(p.amp).length, toVec(p.offset ?? 0).length)],
  init: (p, c) => ({ ...sineTiming(p, c.id), amp: toVec(p.amp), off: toVec(p.offset ?? 0), w: 2 * Math.PI * scalar(p.f, 'f', c.id), ph: scalar(p.phase ?? 0, 'phase', c.id) * Math.PI / 180 }),
  output: (s, ins, outs, c) => {
    const sn = sineFactor(s, c.t, c.left), o = outs[0];
    for (let i = 0; i < o.length; i++) o[i] = s.amp[s.amp.length === 1 ? 0 : i] * sn + s.off[s.off.length === 1 ? 0 : i];
  },
};
BLOCKS.ramp = {
  start: s => s.t0,
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: (p) => [toVec(p.slope).length],
  init: (p, c) => ({ sl: toVec(p.slope), t0: scalar(p.t0 ?? 0, 't0', c.id) }),
  output: (s, ins, outs, c) => {
    const o = outs[0], d = c.t > s.t0 ? c.t - s.t0 : 0;
    for (let i = 0; i < o.length; i++) o[i] = s.sl[s.sl.length === 1 ? 0 : i] * d;
  },
};
// Triangular carrier with a duty cycle: rises from `min` to `max` in the fraction `duty` of the period and falls in the rest (0.5 = symmetric; 1 = rising sawtooth, 0 = falling).
BLOCKS.carrier = {
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: (p) => (p?.tickOut === true || p?.tickOut === 'true' ? [1, 1] : [1]),   // `tick` (C8c): 1 in the step that starts a period, else 0
  /** instantes (dentro de (0,dt) após t) em que a triangular troca de inclinação: início do período e fase `duty` */
  breaks: (s, t, dt) => {
    const x0 = s.f * t + s.ph, out = periodicBreaks(s.marks, x0, s.f, dt);
    if (s.d !== 0 && s.d !== 1) return out;
    // dente de serra: o salto precisa dos dois lados (instante repetido = limite à esquerda e valor), senão o comparador interpola através dele
    const x1 = x0 + s.f * dt, atEnd = Math.abs(x1 - Math.round(x1)) < 1e-9 * Math.max(1, s.f * dt);
    if (!out.length && !atEnd) return out;
    const jumps = out.concat(out);
    if (atEnd) jumps.push(dt);   // salto no fim do passo (o motor já inclui `dt` uma vez)
    return jumps;
  },
  init: (p, c) => {
    const d = scalar(p.duty ?? 0.5, 'duty', c.id);
    if (!(d >= 0 && d <= 1)) throw new Error(`fastsim: ${c.id}.duty deve estar entre 0 e 1`);
    return { tick: p.tickOut === true || p.tickOut === 'true', dt: c.dt, f: posFinite(scalar(p.f, 'f', c.id), 'f', c.id), lo: scalar(p.min ?? -1, 'min', c.id), hi: scalar(p.max ?? 1, 'max', c.id), ph: scalar(p.phase ?? 0, 'phase', c.id) / 360, d, marks: phaseMarks([0, d]) };
  },
  output: (s, ins, outs, c) => {
    let x = s.f * c.t + s.ph; x -= Math.floor(x);
    if (x > 1 - 1e-9) x = 0;
    if (s.tick) {   // sync pulse (C8c): a zero-order hold of the nominal step grid. The level of grid point n*dt is 1 when a period starts in (n*dt - dt, n*dt] (whatever the phase, the ratio period/dt or the duty), and it holds until the next grid point, so instants of another clock between two grid points (cuts) see the same pulse, both edges included
      const e = 1e-9;
      let n = Math.floor(c.t / s.dt + e);
      if (c.left && Math.abs(c.t - n * s.dt) <= e * s.dt) n -= 1;   // the left limit at a grid point is the level of the previous one
      const x1 = s.f * n * s.dt + s.ph;
      outs[1][0] = n >= 0 && Math.floor(x1 + e) > Math.floor(x1 - s.f * s.dt + e) ? 1 : 0;
    }
    if (c.left && x < 1e-9 && s.d === 1) x = 1;   // left limit of the sawtooth jump
    if (c.left && x < 1e-9 && s.d === 0) { outs[0][0] = s.lo; return; }
    const y = x < s.d ? x / s.d : s.d >= 1 ? 1 : 1 - (x - s.d) / (1 - s.d);
    outs[0][0] = s.lo + (s.hi - s.lo) * y;
  },
};
/** The `phases` (fractions of a period) in [0, 1), in order and without repetition: once per block, for `periodicBreaks`. */
const phaseMarks = (phases) => [...new Set(phases.map((v) => ((v % 1) + 1) % 1))].sort((a, b) => a - b);
const NO_BREAKS = Object.freeze([]);
/** Offsets tau in (0, dt) at which the phase x0 + f*tau passes one of the `marks` (`phaseMarks`). The caller must not change the answer. */
function periodicBreaks(marks, x0, f, dt) {
  let out = NO_BREAKS;
  for (let n = Math.floor(x0), guard = 0; guard < 1e6 && (n - x0) / f < dt; n++, guard++) {
    for (const m of marks) { const tau = (n + m - x0) / f; if (tau > dt * 1e-9 && tau < dt * (1 - 1e-9)) { if (out === NO_BREAKS) out = []; out.push(tau); } }
  }
  return out;
}
// Pulse, as the SPICE source: by frequency and duty cycle (ideal edges, a PWM signal) or PULSE(v1 v2 td tr tf pw per).
BLOCKS.pulse = {
  start: (s) => s.td,
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: (p) => [Math.max(toVec(p.v1).length, toVec(p.v2).length)],
  breaks: (s, t, dt) => (t + dt <= s.td ? NO_BREAKS : periodicBreaks(s.marks ??= phaseMarks([0, s.tr, s.tr + s.pw, s.tr + s.pw + s.tf].filter((v) => v < s.per).map((v) => v / s.per)), (t - s.td) / s.per, 1 / s.per, dt)),
  init: (p, c) => {
    const n = (name) => { const v = scalar(p[name], name, c.id); if (!(v >= 0) || !Number.isFinite(v)) throw new Error(`fastsim: ${c.id}.${name} deve ser finito e >= 0`); return v; };
    const base = { v1: toVec(p.v1), v2: toVec(p.v2), td: n('td'), eps: 1e-6 * c.dt };
    if (p.timing === 'freq') {
      const per = 1 / posFinite(scalar(p.f, 'f', c.id), 'f', c.id), duty = n('duty');
      if (duty > 1) throw new Error(`fastsim: ${c.id}.duty deve estar entre 0 e 1`);
      return { ...base, tr: 0, tf: 0, pw: duty * per, per };
    }
    return { ...base, tr: n('tr'), tf: n('tf'), pw: n('pw'), per: posFinite(scalar(p.per, 'per', c.id), 'per', c.id) };
  },
  output: (s, ins, outs, c) => {
    const o = outs[0], t = c.t + (c.left ? -s.eps : s.eps);
    let k = 0;   // fraction of the way from v1 to v2
    if (t >= s.td) {
      let x = t - s.td; x -= Math.floor(x / s.per) * s.per;
      if (x < s.tr) k = x / s.tr; else if (x < s.tr + s.pw) k = 1; else if (x < s.tr + s.pw + s.tf) k = 1 - (x - s.tr - s.pw) / s.tf;
    }
    for (let i = 0; i < o.length; i++) { const a = s.v1[s.v1.length === 1 ? 0 : i], b = s.v2[s.v2.length === 1 ? 0 : i]; o[i] = a + k * (b - a); }
  },
};
// Points (t, y): linear (PWL) or steps; the first value holds before the first point and the last one after the last.
BLOCKS.points = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: () => [1],
  init: (p, c) => {
    const t = [...toVec(p.t)], y = [...toVec(p.y)];
    if (!t.length || t.length !== y.length) throw new Error(`fastsim: ${c.id}: t e y devem ter o mesmo número de pontos`);
    if (t.some((v, i) => !Number.isFinite(v) || !Number.isFinite(y[i]) || (i && v <= t[i - 1]))) throw new Error(`fastsim: ${c.id}: pontos finitos e tempos estritamente crescentes`);
    return { t, y, k: 0, pwl: p.interp !== 'steps', eps: 1e-6 * c.dt };
  },
  output: (s, ins, outs, c) => {
    const t = c.t + (c.left ? -s.eps : s.eps);
    if (s.t[s.k] > t) s.k = 0;
    while (s.k + 1 < s.t.length && s.t[s.k + 1] <= t) s.k++;
    const f = s.pwl && s.k + 1 < s.t.length && t > s.t[s.k] ? (c.t - s.t[s.k]) / (s.t[s.k + 1] - s.t[s.k]) : 0;
    outs[0][0] = f > 0 ? s.y[s.k] + f * (s.y[s.k + 1] - s.y[s.k]) : s.y[s.k];
  },
};
// Random signal held for `period`: sample k depends only on (seed, k), so the same seed repeats the same signal whatever the simulation step.
function uniform01(seed, k, lane) {
  let a = (Math.imul(seed | 0, 0x2C1B3C6D) ^ Math.imul(k | 0, 0x9E3779B1) ^ Math.imul(lane, 0x85EBCA6B)) >>> 0;
  a = Math.imul(a ^ (a >>> 16), 0x7FEB352D); a = Math.imul(a ^ (a >>> 15), 0x846CA68B);
  return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
}
BLOCKS.random = {
  feedthrough: () => false, sampleTime: () => 0, pure: true,
  widths: () => [1],
  init: (p, c) => ({ dist: p.dist, mean: scalar(p.mean, 'mean', c.id), sd: scalar(p.sigma, 'sigma', c.id), lo: scalar(p.min, 'min', c.id), hi: scalar(p.max, 'max', c.id),
    per: posFinite(scalar(p.period, 'period', c.id), 'period', c.id), seed: Math.round(scalar(p.seed, 'seed', c.id)), eps: 1e-6 * c.dt }),
  output: (s, ins, outs, c) => {
    const k = Math.floor((c.t + (c.left ? -s.eps : s.eps)) / s.per), u = uniform01(s.seed, k, 1);
    outs[0][0] = s.dist === 'uniform' ? s.lo + (s.hi - s.lo) * u : s.mean + s.sd * Math.sqrt(-2 * Math.log(1 - u)) * Math.cos(2 * Math.PI * uniform01(s.seed, k, 2));
  },
};

/* ------------------------------ matemática ------------------------------ */
BLOCKS.gain = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => {
    if (typeof p.K === 'number' || !Array.isArray(p.K) || (p.K.length === 1 && p.K[0].length === 1)) return inW[0] === undefined ? null : [inW[0]];
    const rows = p.K.length, cols = p.K[0].length;
    if (inW[0] !== undefined && inW[0] !== cols) throw new Error(`fastsim: ${c.id}: ganho matricial ${rows}x${cols} exige entrada de largura ${cols} (recebeu ${inW[0]})`);
    return [rows];
  },
  types: (p, inT) => [isCx(inT[0]) ? 'complex' : 'real'],
  complex: true,
  init: (p, c) => {
    const cx = isCx(c.inT?.[0]);
    if (typeof p.K === 'number') return { k: p.K, m: null, cx };
    if (p.K.length === 1 && p.K[0].length === 1) return { k: p.K[0][0], m: null, cx };
    const rows = p.K.length, cols = p.K[0].length, m = new Float64Array(rows * cols);
    p.K.forEach((r, i) => r.forEach((x, j) => { m[i * cols + j] = x; }));
    return { k: 1, m, rows, cols, cx };
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    if (!s.m) { for (let i = 0; i < y.length; i++) y[i] = s.k * u[i]; return; }   // complexo: re e im intercalados, mesma conta
    if (s.cx) {
      for (let i = 0; i < s.rows; i++) {
        let a = 0, b = 0;
        for (let j = 0; j < s.cols; j++) { const g = s.m[i * s.cols + j]; a += g * u[2 * j]; b += g * u[2 * j + 1]; }
        y[2 * i] = a; y[2 * i + 1] = b;
      }
      return;
    }
    for (let i = 0; i < s.rows; i++) { let a = 0; for (let j = 0; j < s.cols; j++) a += s.m[i * s.cols + j] * u[j]; y[i] = a; }
  },
};
BLOCKS.sum = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => {
    const signs = String(p.signs ?? '++');
    if (!/^[+-]+$/.test(signs)) throw new Error(`fastsim: ${c.id}: signs inválido '${signs}'`);
    if (p.over === 'elements') {   // vector sum: one input, y = ± the sum of its elements (scalar)
      if (signs.length !== 1) throw new Error(`fastsim: ${c.id}: soma dos elementos (over=elements) exige um único sinal em signs`);
      return inW[0] === undefined ? null : [1];
    }
    const w = bwidth(inW.slice(0, signs.length), signs.length, c.id);
    return w === null ? null : [w];
  },
  types: (p, inT) => { const n = String(p.signs ?? '++').length, t = inT.slice(0, n); return [t.some(isCx) ? 'complex' : t.every((x) => x === 'int' || x === 'bool') ? 'int' : 'real']; },
  complex: true,
  init: (p, c) => {
    const sg = Float64Array.from([...String(p.signs ?? '++')].map((ch) => (ch === '-' ? -1 : 1)));
    return { sg, cxIn: sg.map((_, k) => isCx(c.inT?.[k])), cxOut: isCx(c.outT?.[0]), sc: sg.map((_, k) => c.inW[k] === 1), elems: p.over === 'elements' };
  },
  output: (s, ins, outs) => {
    const y = outs[0];
    if (s.elems) {
      const u = ins[0], g = s.sg[0];
      if (s.cxOut) { let a = 0, b = 0; for (let i = 0; i < u.length; i += 2) { a += u[i]; b += u[i + 1]; } y[0] = g * a; y[1] = g * b; }
      else { let a = 0; for (let i = 0; i < u.length; i++) a += u[i]; y[0] = g * a; }
      return;
    }
    if (s.cxOut) {
      y.fill(0);
      const w = y.length / 2;
      for (let k = 0; k < s.sg.length; k++) {
        const u = ins[k], g = s.sg[k], sc = s.sc[k], cx = s.cxIn[k];
        for (let i = 0; i < w; i++) { y[2 * i] += g * cxAt(u, i, sc, cx); y[2 * i + 1] += g * cyAt(u, i, sc, cx); }
      }
      return;
    }
    for (let i = 0; i < y.length; i++) y[i] = 0;
    for (let k = 0; k < s.sg.length; k++) {
      const u = ins[k], g = s.sg[k], sc = u.length === 1;
      for (let i = 0; i < y.length; i++) y[i] += g * u[sc ? 0 : i];
    }
  },
};
/** product: y = u1·u2·...·un (n = params.n, padrão 2), elemento a elemento com broadcast escalar; complexos multiplicam como números complexos. */
const prodN = (p) => { const n = Number(p.n ?? 2); if (!Number.isInteger(n) || n < 1) throw new Error(`fastsim: product: n inválido '${p.n}'`); return n; };
BLOCKS.product = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => { const w = bwidth(inW, prodN(p), c.id); return w === null ? null : [w]; },
  types: (p, inT) => { const t = inT.slice(0, prodN(p)); return [t.some(isCx) ? 'complex' : t.every((x) => x === 'int' || x === 'bool') ? 'int' : 'real']; },
  complex: true,
  init: (p, c) => { const n = prodN(p); return { n, cx: Array.from({ length: n }, (_, k) => isCx(c.inT?.[k])), co: isCx(c.outT?.[0]), sc: Array.from({ length: n }, (_, k) => c.inW[k] === 1) }; },
  output: (s, ins, outs) => {
    const y = outs[0], n = s.n;
    if (s.co) {
      const w = y.length / 2;
      for (let i = 0; i < w; i++) {
        let re = cxAt(ins[0], i, s.sc[0], s.cx[0]), im = cyAt(ins[0], i, s.sc[0], s.cx[0]);
        for (let k = 1; k < n; k++) {
          const br = cxAt(ins[k], i, s.sc[k], s.cx[k]), bi = cyAt(ins[k], i, s.sc[k], s.cx[k]);
          const r = re * br - im * bi; im = re * bi + im * br; re = r;
        }
        y[2 * i] = re; y[2 * i + 1] = im;
      }
      return;
    }
    for (let i = 0; i < y.length; i++) {
      let v = ins[0][s.sc[0] ? 0 : i];
      for (let k = 1; k < n; k++) v *= ins[k][s.sc[k] ? 0 : i];
      y[i] = v;
    }
  },
};
/** Parâmetro por elemento: escalar (broadcast) ou vetor com a largura `w` do sinal; erro caso contrário. */
function perElem(v, w, name, id, dflt) {
  const a = toVec(v ?? dflt);
  if (a.length !== 1 && a.length !== w) throw new Error(`fastsim: ${id}: '${name}' deve ser escalar ou ter ${w} elementos (largura do sinal), recebeu ${a.length}`);
  for (let i = 0; i < a.length; i++) if (Number.isNaN(a[i])) throw new Error(`fastsim: ${id}: '${name}' é NaN`);
  return a;
}
const at = (a, i) => a[a.length === 1 ? 0 : i];
/** Limita o módulo de z = (re, im) a [lo, hi] preservando o ângulo (lo <= 0: sem limite inferior; z = 0 com lo > 0 vira lo + 0j). Escreve em y[2e], y[2e+1]. */
function limitMag(re, im, lo, hi, y, e) {
  const m = Math.hypot(re, im);
  if (m > hi) { const k = hi / m; y[2 * e] = re * k; y[2 * e + 1] = im * k; }
  else if (lo > 0 && m < lo) { if (m > 0) { const k = lo / m; y[2 * e] = re * k; y[2 * e + 1] = im * k; } else { y[2 * e] = lo; y[2 * e + 1] = 0; } }
  else { y[2 * e] = re; y[2 * e + 1] = im; }
}
/**
 * saturation: y = min(max(u, lower), upper) por elemento; `lower`/`upper` escalares ou vetores da largura do sinal; exige lower < upper (erro ao iniciar a simulação).
 * Entrada complexa: limita o módulo, |y| = min(max(|u|, lower), upper) com o ângulo preservado (`lower <= 0` = sem limite inferior).
 */
BLOCKS.saturation = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  types: (p, inT) => [isCx(inT[0]) ? 'complex' : 'real'],
  complex: true,
  init: (p, c) => {
    const w = c.inW?.[0] ?? 1, lo = perElem(p.lower, w, 'lower', c.id, -Infinity), hi = perElem(p.upper, w, 'upper', c.id, Infinity);
    for (let i = 0; i < w; i++) if (!(at(lo, i) < at(hi, i))) throw new Error(`fastsim: ${c.id}: saturação exige lower < upper (elemento ${i + 1}: ${at(lo, i)} >= ${at(hi, i)})`);
    return { lo, hi, cx: isCx(c.inT?.[0]) };
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    if (s.cx) {
      for (let e = 0; e < y.length / 2; e++) limitMag(u[2 * e], u[2 * e + 1], s.lo[s.lo.length === 1 ? 0 : e], s.hi[s.hi.length === 1 ? 0 : e], y, e);
      return;
    }
    for (let i = 0; i < y.length; i++) {
      const lo = s.lo[s.lo.length === 1 ? 0 : i], hi = s.hi[s.hi.length === 1 ? 0 : i];
      y[i] = u[i] < lo ? lo : u[i] > hi ? hi : u[i];
    }
  },
};
/** dynamic_saturation: limites por sinal, entradas `u`, `up`, `lo`; y = min(max(u, lo), up) (se lo > up, vale up). Larguras por broadcast. */
BLOCKS.dynamic_saturation = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => { const w = bwidth(inW, 3, c.id); return w === null ? null : [w]; },
  init: (p, c) => ({ sc: c.inW.map((w) => w === 1) }),
  output: (s, ins, outs) => {
    const u = ins[0], up = ins[1], lo = ins[2], y = outs[0];
    for (let i = 0; i < y.length; i++) {
      const v = u[s.sc[0] ? 0 : i], l = lo[s.sc[2] ? 0 : i], h = up[s.sc[1] ? 0 : i];
      y[i] = Math.min(Math.max(v, l), h);
    }
  },
};
/** deadzone: y = 0 em [start, end]; u − end acima; u − start abaixo. Exige start <= end. */
BLOCKS.deadzone = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  init: (p, c) => {
    const w = c.inW?.[0] ?? 1, a = perElem(p.start, w, 'start', c.id, 0), b = perElem(p.end, w, 'end', c.id, 0);
    for (let i = 0; i < w; i++) if (!(at(a, i) <= at(b, i))) throw new Error(`fastsim: ${c.id}: zona morta exige start <= end (elemento ${i + 1}: ${at(a, i)} > ${at(b, i)})`);
    return { a, b };
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    for (let i = 0; i < y.length; i++) { const a = at(s.a, i), b = at(s.b, i); y[i] = u[i] > b ? u[i] - b : u[i] < a ? u[i] - a : 0; }
  },
};
/**
 * rate_limiter: variação por passo limitada a [falling·dt, rising·dt] (por elemento): y_k = y_{k-1} + clamp(u_k − y_{k-1}, falling·dt, rising·dt);
 * y_0 = y0 (saída inicial, sem limitar). `falling` é a taxa de descida (negativa, como no Simulink; um valor positivo vale como −|falling|).
 */
BLOCKS.rate_limiter = {
  feedthrough: () => true, sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], rise = perElem(p.rising, w, 'rising', c.id, Infinity), fall = perElem(p.falling, w, 'falling', c.id, -Infinity), y0 = perElem(p.y0, w, 'y0', c.id, 0);
    for (let i = 0; i < w; i++) if (!(at(rise, i) >= 0)) throw new Error(`fastsim: ${c.id}: rising deve ser >= 0`);
    const discrete = blockDomain(p, c.id) === 'discrete', Ts = discrete ? requireDiscreteTs(p, c.id) : 0;
    const s = { rise, fall, dt: c.dt, prev: new Float64Array(w), cur: new Float64Array(w), discrete, Ts, first: true, ...(discrete ? schedule(p, c.dt, c.id, c.clock) : {}) };
    for (let i = 0; i < w; i++) s.prev[i] = at(y0, i);
    return s;
  },
  // Discrete: the limit is rate·Ts, computed only at the sample instants; between them the output holds (the first sample gives y0, unlimited)
  output: (s, ins, outs, c) => {
    const u = ins[0], y = outs[0];
    const live = !s.discrete || (!c.stage && hit(s, c.k));
    for (let i = 0; i < y.length; i++) {
      if (s.discrete ? (!live || s.first) : c.k === 0) { y[i] = s.prev[i]; s.cur[i] = y[i]; continue; }
      const dt = s.discrete ? s.Ts : c.variable ? c.prevDt : s.dt;
      const d = u[u.length === 1 ? 0 : i] - s.prev[i], up = at(s.rise, i) * dt, dn = -Math.abs(at(s.fall, i)) * dt;
      y[i] = s.prev[i] + (d > up ? up : d < dn ? dn : d);
      s.cur[i] = y[i];
    }
  },
  update: (s, ins, c) => {
    if (!s.discrete) { s.prev.set(s.cur); return; }
    if (c?.dry || c?.stage || !hit(s, c.k)) return;
    s.prev.set(s.cur); s.first = false;
  },
};
/**
 * unwrap: desenrola um ângulo (como `unwrap` do EEVL Scripts, mas amostra a amostra): y_k = y_{k-1} + (u_k − u_{k-1}) trazido para [−período/2, período/2).
 * A primeira amostra passa sem mudança. `period` (padrão 2π; 360 para graus). Para um PLL: a saída contínua de um atan2 ou de um ângulo que volta a 0.
 * `mode` = `wrap` faz o contrário (enrolar): leva um ângulo contínuo a [−período/2, período/2), sem estado (−π a π).
 */
BLOCKS.unwrap = {
  feedthrough: () => true, sampleTime: (p) => (!wrapOnly('unwrap', p) && String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], period = scalar(p.period ?? 2 * Math.PI, 'period', c.id);
    if (!(period > 0) || !Number.isFinite(period)) throw new Error(`fastsim: ${c.id}: period deve ser finito e > 0`);
    const wrap = wrapOnly('unwrap', p), discrete = !wrap && blockDomain(p, c.id) === 'discrete';
    if (discrete) requireDiscreteTs(p, c.id);
    return { period, wrap, off: new Float64Array(w), curOff: new Float64Array(w), prev: new Float64Array(w), cur: new Float64Array(w), yCur: new Float64Array(w), yHold: new Float64Array(w), first: true,
      discrete, ...(discrete ? schedule(p, c.dt, c.id, c.clock) : {}) };
  },
  // Discrete: the angle is unwrapped only at the sample instants (the increment is measured between successive samples) and the output holds in between
  output: (s, ins, outs, c) => {
    const u = ins[0], y = outs[0];
    if (s.discrete && (c.stage || !hit(s, c.k))) { y.set(s.yHold); return; }
    for (let i = 0; i < y.length; i++) {
      const v = u[u.length === 1 ? 0 : i];
      if (s.wrap) { y[i] = wrapInto(v, -s.period / 2, s.period / 2); continue; }
      s.curOff[i] = s.first ? 0 : s.off[i] - s.period * Math.round((v - s.prev[i]) / s.period);
      y[i] = v + s.curOff[i];
      s.cur[i] = v; s.yCur[i] = y[i];
    }
  },
  update: (s, ins, c) => {
    if (s.discrete && (c?.dry || c?.stage || !hit(s, c.k))) return;
    s.off.set(s.curOff); s.prev.set(s.cur); s.first = false; s.yHold.set(s.yCur);
  },
};
/** relay: histerese; liga (y = yon) quando u >= on, desliga (y = yoff) quando u <= off, mantém entre os limiares; exige off <= on. `y0` = saída inicial. */
BLOCKS.relay = {
  feedthrough: () => true, sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], on = perElem(p.on, w, 'on', c.id, 0.5), off = perElem(p.off, w, 'off', c.id, -0.5), yon = perElem(p.yon, w, 'yon', c.id, 1), yoff = perElem(p.yoff, w, 'yoff', c.id, 0), y0 = perElem(p.y0, w, 'y0', c.id, 0);
    const st = new Uint8Array(w);
    for (let i = 0; i < w; i++) {
      if (!(at(off, i) <= at(on, i))) throw new Error(`fastsim: ${c.id}: relé exige off <= on (elemento ${i + 1}: ${at(off, i)} > ${at(on, i)})`);
      st[i] = Math.abs(at(y0, i) - at(yon, i)) < Math.abs(at(y0, i) - at(yoff, i)) ? 1 : 0;
    }
    const discrete = blockDomain(p, c.id) === 'discrete';
    if (discrete) requireDiscreteTs(p, c.id);
    return { on, off, yon, yoff, st, nx: new Uint8Array(w), first: true, discrete, ...(discrete ? schedule(p, c.dt, c.id, c.clock) : {}) };
  },
  // Discrete: the switching thresholds are tested only at the sample instants; between them the output holds
  output: (s, ins, outs, c) => {
    const u = ins[0], y = outs[0], live = !s.discrete || (!c.stage && hit(s, c.k));
    for (let i = 0; i < y.length; i++) {
      const v = u[u.length === 1 ? 0 : i];
      let on = s.st[i];
      if (live) { if (v >= at(s.on, i)) on = 1; else if (v <= at(s.off, i)) on = 0; }
      s.nx[i] = on; y[i] = on ? at(s.yon, i) : at(s.yoff, i);
    }
  },
  update: (s, ins, c) => { if (s.discrete && (c?.dry || c?.stage || !hit(s, c.k))) return; s.st.set(s.nx); },
};
/**
 * latch SR: S liga Q, R desliga; S = R = 0 mantém; S = R = 1 segue `priority` (padrão: reset). Saídas q e qn = !q.
 * Entradas >= 0,5 são verdadeiras. `q0` é o estado inicial. Com eventos de comutação, o motor aplica S e R nos instantes exatos.
 */
export const latchNext = (q, s, r, setWins) => (s && r ? (setWins ? 1 : 0) : s ? 1 : r ? 0 : q);
/**
 * Latch / flip-flop sequencial (plano C3). `mode`: `latch` (SR por nível, padrão e legado: portas s,r), `srff` (s,r,clk), `dff` (d,clk), `jkff` (j,k,clk).
 * Saídas q e qn = !q. Nos modos com clock (`edge` rising|falling) q muda só na borda de `clk` (nível inicial apenas observado, sem borda espúria); `srff` segue
 * `priority` quando S = R = 1, `jkff` faz 00 mantém, 01 zera, 10 seta, 11 inverte. Domínio: contínuo (padrão; o SR por nível comuta nos instantes exatos com
 * eventos) ou discreto (Ts número/expressão ou -1 = herdar): só nos ticks o bloco lê clk (compara amostras sucessivas) e avalia as entradas.
 * Modos com clock: uma entrada de dados (s, r, d, j, k) que depende da saída de um registrador (flip-flop ou Sample and Hold, por caminho de passagem direta:
 * D = qn, cadeia, anel) lê o valor do passo anterior (pré-borda, semântica de registrador, sem corrida nem laço algébrico); qualquer outra (fonte externa,
 * lógica combinacional) é lida no instante da borda. q é publicado no mesmo passo/tick em que a borda é vista.
 * `output` não altera estado; o estado só avança em `update` (nem em passo seco nem em estágio de integração).
 */
export const LATCH_MODES = Object.freeze({latch: ['s', 'r'], srff: ['s', 'r', 'clk'], dff: ['d', 'clk'], jkff: ['j', 'k', 'clk']});
export const latchMode = (p) => String(p?.mode ?? 'latch');
/** Próximo q de um JK: 00 mantém, 01 zera, 10 seta, 11 inverte. */
export const jkNext = (q, j, k) => (j ? (k ? 1 - q : 1) : k ? 0 : q);
const hi = (v) => (v >= 0.5 ? 1 : 0);   // mesmo limiar do SR por nível: entradas >= 0,5 são verdadeiras
const latchIns = (p) => LATCH_MODES[latchMode(p)] ?? LATCH_MODES.latch;
BLOCKS.latch = {
  feedthrough: () => true,
  // modos com clock: dados que dependem da saída de um registrador (`regIn`, model.js) saem da passagem direta e leem o passo anterior
  dataInputs: (p) => (latchMode(p) === 'latch' ? 0 : latchIns(p).length - 1),
  feedIns: (p) => (latchMode(p) === 'latch' ? undefined : [latchIns(p).length - 1, ...latchIns(p).slice(0, -1).map((_, n) => n).filter((n) => !p.regIn?.[n])]),
  sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW, c) => {
    if (!LATCH_MODES[latchMode(p)]) throw new Error(`fastsim: ${c.id}.mode deve ser latch, srff, dff ou jkff (recebido '${p.mode}')`);
    const w = bwidth(inW, latchIns(p).length, c.id); return w === null ? null : [w, w];
  },
  defaultWidth: 1,
  types: () => ['bool', 'bool'],
  init: (p, c) => {
    const w = c.outW[0], priority = p.priority ?? 'reset', q0 = String(p.q0 ?? '0'), mode = latchMode(p);
    const domain = String(p.domain ?? 'continuous').toLowerCase();
    if (!LATCH_MODES[mode]) throw new Error(`fastsim: ${c.id}.mode deve ser latch, srff, dff ou jkff (recebido '${p.mode}')`);
    if (domain !== 'continuous' && domain !== 'discrete') throw new Error(`fastsim: ${c.id}.domain deve ser continuous, discrete ou auto`);
    if (domain === 'discrete') requireDiscreteTs(p, c.id);
    if (priority !== 'reset' && priority !== 'set') throw new Error(`fastsim: ${c.id}.priority deve ser reset ou set`);
    if (q0 !== '0' && q0 !== '1') throw new Error(`fastsim: ${c.id}.q0 deve ser 0 ou 1`);
    const ins = latchIns(p);
    const s = { mode, clocked: mode !== 'latch', discrete: domain === 'discrete', setWins: priority === 'set', st: new Uint8Array(w).fill(+q0), nx: new Uint8Array(w), nin: ins.length,
      ...(domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {}) };
    if (s.clocked) {
      s.edge = edgeKind(p.edge, c.id);
      s.prev = new Int8Array(w).fill(NO_LEVEL);
      s.reg = ins.slice(0, -1).map((_, n) => !!p.regIn?.[n]);
      s.data = ins.slice(0, -1).map(() => new Uint8Array(w));   // passo anterior das entradas de dados lidas como registrador
    }
    return s;
  },
  output: (s, ins, outs, c) => {
    const q = outs[0], qn = outs[1], w = q.length;
    if (s.clocked) {
      if (c.stage) return;   // integration stages: q/qn stay at the value already published in this step (the edge, if any, is seen once, not at each stage)
      const live = !s.discrete || hit(s, c.k);
      for (let i = 0; i < w; i++) {
        const v = live ? latchClockedNext(s, ins, i) : s.st[i];
        q[i] = v; qn[i] = 1 - v;
      }
      return;
    }
    const set = ins[0], res = ins[1], live = !s.discrete || (!c.stage && hit(s, c.k));
    for (let i = 0; i < q.length; i++) {
      const v = live ? latchNext(s.st[i], set[set.length === 1 ? 0 : i] >= 0.5, res[res.length === 1 ? 0 : i] >= 0.5, s.setWins) : s.st[i];
      s.nx[i] = v; q[i] = v; qn[i] = 1 - v;
    }
  },
  update: (s, ins, c) => {
    if (!s.clocked) { if (!(s.discrete && !hit(s, c.k))) s.st.set(s.nx); return; }
    if (c?.dry || c?.stage) return;
    const w = s.st.length;
    if (!s.discrete || hit(s, c.k)) {
      const clk = ins[s.nin - 1];
      for (let i = 0; i < w; i++) { s.nx[i] = latchClockedNext(s, ins, i); s.prev[i] = hi(clk[clk.length === 1 ? 0 : i]); }
      s.st.set(s.nx);
    }
    for (let n = 0; n < s.nin - 1; n++) if (s.reg[n]) { const a = ins[n]; for (let i = 0; i < w; i++) s.data[n][i] = hi(a[a.length === 1 ? 0 : i]); }
  },
};
/** q seguinte do elemento i de um latch com clock (sem alterar estado): borda de clk contra o nível anterior; dados: vivos (instante da borda) ou do passo anterior (registrador). */
function latchClockedNext(s, ins, i) {
  const clk = ins[s.nin - 1], q = s.st[i];
  if (!isEdge(s.prev[i], hi(clk[clk.length === 1 ? 0 : i]), s.edge)) return q;
  const d = (n) => (s.reg[n] ? s.data[n][i] : hi(ins[n][ins[n].length === 1 ? 0 : i]));
  return s.mode === 'dff' ? d(0) : s.mode === 'srff' ? latchNext(q, d(0), d(1), s.setWins) : jkNext(q, d(0), d(1));
}
/** Timer C1: discrete clock or accepted continuous control step. Substep
 * edge localisation is a separate engine integration; do not promise it here. */
export function timerBlockConfig(p, id) {
  return timerConfig({...p, T: scalar(p.T, 'T', id), ...(p.domain === 'discrete' ? {Ts: scalar(p.Ts, 'Ts', id)} : {})}, id);
}
BLOCKS.timer = {
  feedthrough: () => true,
  sampleTime: p => p.domain === 'discrete' ? Number(p.Ts) : 0,
  widths: (p, w, c) => {
    if (w[0] === undefined) return null;
    if (w[0] !== 1) throw new Error(`fastsim: ${c.id}: comando do Timer deve ser escalar`);
    return [1];
  },
  types: () => ['bool'],
  init: (p, c) => {
    const config = timerBlockConfig(p, c.id);
    return {...timerState(config), ...(config.domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {})};
  },
  output: (s, ins, outs, c) => {
    const y = outs[0];
    if (c.stage || (s.config.domain === 'discrete' && !hit(s, c.k))) { y[0] = s.y; return; }
    // clock.index designa o próximo tick depois de advance(); no passo seco
    // a agenda ainda não avançou. Sem agenda variável, k é a grade inteira.
    const tick = s.config.domain === 'discrete' ? (s.clock ? (c.dry ? s.clock.index : s.clock.index - 1) : (c.k - s.k0) / s.step) : undefined;
    y[0] = c.dry ? timerPreview(s, c.t, ins[0][0], tick) : timerAdvance(s, c.t, ins[0][0], undefined, tick);
  },
};
/**
 * sample_hold (Triggered Sample and Hold, plano C2): captura `u` na borda (`edge`) do comando escalar `trigger` e mantém o valor até a próxima borda.
 * Nível constante não recaptura; o nível inicial de `trigger` é apenas observado (sem borda em t = 0) e `x0` é mantido até a primeira captura.
 * O dado capturado é o `u` do mesmo passo em que a borda é vista (mesma avaliação, antes de atualizar estados com realimentação): sem laço algébrico
 * de `y` para `u`, pois a saída retida é um valor já lido. Contínuo: a borda é vista na grade do motor (passos aceitos); discreto: só nos ticks
 * de Ts (número, expressão ou -1 para herdar), comparando amostras sucessivas de `trigger`. Guarda uma cópia de `u` e o nível anterior: O(largura).
 * `output` não altera estado (avaliação provisória/seca); o estado só avança em `update`.
 */
/** Ts do domínio discreto depois da herança: finito e > 0 (Ts = 0 ou negativo não vira a grade dt). */
/** `domain` of a block that has the continuous/discrete choice (already resolved when it was `auto`): 'continuous' (default) or 'discrete'. */
function blockDomain(p, id) {
  const d = String(p.domain ?? 'continuous').toLowerCase();
  if (d !== 'continuous' && d !== 'discrete') throw new Error(`fastsim: ${id}: domain deve ser continuous, discrete ou auto`);
  return d;
}
export function requireDiscreteTs(p, id) {
  const Ts = Number(p.Ts);
  if (!Number.isFinite(Ts) || !(Ts > 0)) throw new Error(`fastsim: ${id}: no domínio discreto Ts deve ser finito e > 0, ou -1 para herdar de uma entrada discreta (recebido ${p.Ts})`);
  return Ts;
}
BLOCKS.sample_hold = {
  feedthrough: () => true, defaultWidth: 1,
  // Se u depende da saída de um registrador (`regIn`, calculado em model.js), u lê o passo anterior e só trigger tem passagem direta.
  dataInputs: () => 1,
  feedIns: (p) => (p.regIn?.[0] ? [1] : undefined),
  sampleTime: (p) => (String(p.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW, c) => {
    if (inW[1] !== undefined && inW[1] !== 1) throw new Error(`fastsim: ${c.id}: o comando trigger do Sample and Hold deve ser escalar`);
    return inW[0] === undefined ? null : [inW[0]];
  },
  types: (p, inT, c) => {
    if (inT[1] === 'complex') throw new Error(`fastsim: ${c.id}: o comando trigger do Sample and Hold deve ser real, int ou bool (recebeu complexo); use abs_angle ou complex2real`);
    return [inT[0]];
  },
  complex: true,
  init: (p, c) => {
    const domain = String(p.domain ?? 'continuous').toLowerCase();
    if (domain !== 'continuous' && domain !== 'discrete') throw new Error(`fastsim: ${c.id}: domain deve ser continuous, discrete ou auto`);
    if (domain === 'discrete') requireDiscreteTs(p, c.id);
    const w = c.inW[0], type = c.inT?.[0], cx = isCx(type), edge = edgeKind(p.edge, c.id);
    const v = toVec(p.x0 ?? 0);
    if (v.length !== 1 && v.length !== w) throw new Error(`fastsim: ${c.id}: x0 deve ser escalar ou ter ${w} elemento(s) (recebido ${v.length})`);
    const hold = new Float64Array(sigLength(w, type));
    for (let i = 0; i < w; i++) {
      let x = v[v.length === 1 ? 0 : i];
      if (!Number.isFinite(x)) throw new Error(`fastsim: ${c.id}: x0 deve ser finito`);
      if (type === 'bool') x = x !== 0 ? 1 : 0;
      else if (type === 'int' && !Number.isInteger(x)) throw new Error(`fastsim: ${c.id}: x0=${x} deve ser inteiro (a entrada u é int)`);
      hold[cx ? 2 * i : i] = x;
    }
    return {edge, discrete: domain === 'discrete', hold, prev: NO_LEVEL, reg: !!p.regIn?.[0], last: new Float64Array(hold.length),
      ...(domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {})};
  },
  // `output` só lê o estado (sem efeitos); a captura é decidida e confirmada em `update`, com as entradas finais do passo.
  output: (s, ins, outs, c) => {
    const live = !c.stage && (!s.discrete || hit(s, c.k));
    outs[0].set(live && isEdge(s.prev, levelOf(ins[1][0]), s.edge) ? (s.reg ? s.last : ins[0]) : s.hold);
  },
  update: (s, ins, c) => {
    if (c?.dry || c?.stage) return;
    if (!s.discrete || hit(s, c.k)) {
      const cur = levelOf(ins[1][0]);
      if (isEdge(s.prev, cur, s.edge)) s.hold.set(s.reg ? s.last : ins[0]);
      s.prev = cur;
    }
    if (s.reg) s.last.set(ins[0]);
  },
};
/**
 * edge_detect (C5): detector de bordas de um nível lógico (`kind = logic`) ou de passagens por zero de um sinal real (`kind = zero`); `edge` = rising | falling | both.
 * Saída `dtype` = `bool` (1 no evento) ou `int` (direção: +1 na subida, −1 na descida, 0 sem evento). Nível lógico como em `logic`/`timer` (NaN e 0 são falsos).
 * Passagem por zero: vale a mudança de sinal entre duas observações com sinal definido; zeros exatos e NaN não mudam a referência (−, 0, + conta UMA subida;
 * +, 0, + não conta), e a primeira observação só registra a referência (nunca gera evento em t = 0, inclusive com sinal inicial zero). Entrada complexa é recusada.
 * Contínuo: o evento vale no instante aceito em que a mudança é vista e se estende até o primeiro ponto da grade de dt que não seja anterior a ele; no passo
 * seguinte some. Assim o sinal gravado na grade é o mesmo com ou sem localização (com `switchingEvents` e origem rastreável o passo é cortado na borda, como no S/H,
 * e quem consome o sinal vê a subida 0 -> 1 no instante exato). Se outro corte cair entre o evento e esse ponto, o pulso termina nele e não é esticado até a grade (duas bordas
 * dentro de um mesmo dt são dois eventos consumíveis; o sinal gravado só mostra o que cai na grade). Discreto: só nos ticks de Ts (Ts, -1 ou auto) e a saída se mantém entre eles; um pulso entre ticks não é visto. `output` não altera estado; só `update` avança.
 */
const onGrid = (t, dt) => Math.abs(t / dt - Math.round(t / dt)) < 1e-9;
const zeroSign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
function edgeEvent(s, v) {
  // returns {ev, next}: the event (+1, -1 or 0, already filtered by `edge`) and the reference state after observing v
  let ev = 0, next;
  if (s.zero) {
    const g = v !== v ? 0 : zeroSign(v);
    next = g === 0 ? s.ref : g;
    if (g !== 0 && s.ref !== 0 && g !== s.ref) ev = g;
  } else {
    const cur = levelOf(v);
    next = cur;
    if (s.ref !== NO_LEVEL && cur !== s.ref) ev = cur ? 1 : -1;
  }
  if ((ev > 0 && !s.rising) || (ev < 0 && !s.falling)) ev = 0;
  return { ev, next };
}
BLOCKS.edge_detect = {
  feedthrough: () => true, defaultWidth: 1,
  sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW, c) => {
    if (inW[0] !== undefined && inW[0] !== 1) throw new Error(`fastsim: ${c.id}: o detector de bordas exige entrada escalar (largura ${inW[0]})`);
    return [1];
  },
  types: (p, inT, c) => {
    if (inT[0] === 'complex') throw new Error(`fastsim: ${c.id}: o detector de bordas exige entrada real, int ou bool (recebeu complexo); use abs_angle ou complex2real`);
    return [String(p.dtype ?? 'bool') === 'int' ? 'int' : 'bool'];
  },
  init: (p, c) => {
    const kind = String(p.kind ?? 'logic').toLowerCase(), edge = String(p.edge ?? 'rising').toLowerCase(), output = String(p.dtype ?? 'bool').toLowerCase();
    const domain = String(p.domain ?? 'continuous').toLowerCase();
    if (kind !== 'logic' && kind !== 'zero') throw new Error(`fastsim: ${c.id}: kind deve ser logic ou zero (recebido '${p.kind}')`);
    if (!['rising', 'falling', 'both'].includes(edge)) throw new Error(`fastsim: ${c.id}: edge deve ser rising, falling ou both (recebido '${p.edge}')`);
    if (output !== 'bool' && output !== 'int') throw new Error(`fastsim: ${c.id}: dtype deve ser bool ou int (recebido '${p.dtype}')`);
    if (domain !== 'continuous' && domain !== 'discrete') throw new Error(`fastsim: ${c.id}: domain deve ser continuous, discrete ou auto`);
    if (domain === 'discrete') requireDiscreteTs(p, c.id);
    const zero = kind === 'zero';
    return { zero, rising: edge !== 'falling', falling: edge !== 'rising', signed: output === 'int', discrete: domain === 'discrete', ref: zero ? 0 : NO_LEVEL, held: 0, dt: c.dt, evEnd: -Infinity, evVal: 0, evT: -Infinity,
      ...(domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {}) };
  },
  output: (s, ins, outs, c) => {
    if (s.discrete ? c.stage || !hit(s, c.k) : c.stage) { outs[0][0] = s.held; return; }
    const { ev } = edgeEvent(s, ins[0][0]);
    // continuous: an event seen between grid points (located edge) also covers the first grid point at or after it
    // (only on a grid point: a cut between the event and that point sees 0, so a second edge inside the same dt is a new 0 -> 1 for whoever consumes the signal)
    const v = ev !== 0 ? ev : !s.discrete && c.t <= s.evEnd && onGrid(c.t, s.dt) ? s.evVal : 0;
    outs[0][0] = s.signed ? v : v !== 0 ? 1 : 0;
  },
  update: (s, ins, c) => {
    if (c?.dry || c?.stage) return;
    if (s.discrete && !hit(s, c.k)) return;
    const { ev, next } = edgeEvent(s, ins[0][0]);
    s.ref = next;
    s.held = s.discrete ? (s.signed ? ev : ev !== 0 ? 1 : 0) : 0;
    if (!s.discrete && ev !== 0) { s.evVal = ev; s.evT = c.t; s.evEnd = Math.ceil(c.t / s.dt - 1e-9) * s.dt + 1e-9 * s.dt; }
    else if (!s.discrete && c.t > s.evT && !onGrid(c.t, s.dt)) s.evEnd = -Infinity;   // an intermediate cut ended the pulse: it is not stretched to the grid point (no false edge for the consumer)
  },
};
/**
 * counter (C6): contador de eventos inteiro, com passo, limites e reset. `mode`: `up` (pinos reset, clk), `down` (reset, clk) ou `updown` (reset, up, down: eventos
 * independentes). Cada evento é uma borda (`edge`) do pino de contagem, vista uma única vez: nível alto mantido e reavaliações do mesmo instante não contam; a 1ª observação
 * só registra o nível. `reset` é por nível e prevalece: enquanto verdadeiro a contagem fica em `y0` e os eventos são ignorados. Em `updown`, um incremento e um decremento
 * no mesmo instante se cancelam. Limites inteiros `min` <= `max`; `limit` = `saturate` (trava) ou `wrap` (módulo max − min + 1, qualquer passo e quantas voltas forem, sem erro
 * de uma unidade). Estado O(1): só o valor atual e o último nível de cada pino. O `reset` que depende da saída de um registrador (inclusive a do próprio contador) lê o passo
 * anterior (`regIn`, como no S/H): sem laço algébrico. Domínio contínuo (instante aceito; cortado na borda como no S/H) ou discreto (só nos ticks de Ts, saída mantida entre eles).
 * `output` não altera estado; só `update` avança.
 */
export const COUNTER_MODES = Object.freeze({up: ['reset', 'clk'], down: ['reset', 'clk'], updown: ['reset', 'up', 'down']});
export const counterMode = (p) => String(p?.mode ?? 'up');
const counterIns = (p) => COUNTER_MODES[counterMode(p)] ?? COUNTER_MODES.up;
const safeInt = (v, name, id) => {
  const x = Number(v);
  if (!Number.isSafeInteger(x)) throw new Error(`fastsim: ${id}: ${name} deve ser um inteiro (recebido ${v})`);
  return x;
};
/** Valor depois de somar `delta` (inteiro, pode ser negativo) dentro de [lo, hi]: trava ou dá a volta (módulo), sem perder precisão em passos grandes. */
export function counterApply(v, delta, lo, hi, wrap) {
  if (delta === 0) return v;
  if (!wrap) return Math.min(hi, Math.max(lo, v + delta));
  const R = hi - lo + 1;
  if (R > 2 ** 51) {   // the sum of two residues may leave the safe-integer range: exact in BigInt
    const Rb = BigInt(R), m = (((BigInt(v) - BigInt(lo)) + BigInt(delta)) % Rb + Rb) % Rb;
    return Number(BigInt(lo) + m);
  }
  const m = ((v - lo) % R + (delta % R)) % R;
  return lo + (m < 0 ? m + R : m);
}
BLOCKS.counter = {
  feedthrough: () => true, defaultWidth: 1,
  // reset (pin 0) that depends on a register (its own output included) reads the previous step (`regIn`, model.js): it leaves the direct path
  dataInputs: () => 1,
  feedIns: (p) => [...(p.regIn?.[0] ? [] : [0]), ...counterIns(p).map((_, k) => k).slice(1)],
  sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW, c) => {
    if (!COUNTER_MODES[counterMode(p)]) throw new Error(`fastsim: ${c.id}.mode deve ser up, down ou updown (recebido '${p.mode}')`);
    for (const w of inW) if (w !== undefined && w !== 1) throw new Error(`fastsim: ${c.id}: as entradas do contador devem ser escalares (largura ${w})`);
    return [1];
  },
  types: (p, inT, c) => {
    if (inT.some((t) => t === 'complex')) throw new Error(`fastsim: ${c.id}: as entradas do contador devem ser reais, int ou bool (recebeu complexo)`);
    return ['int'];
  },
  init: (p, c) => {
    const mode = counterMode(p), edge = edgeKind(p.edge, c.id), limit = String(p.limit ?? 'saturate').toLowerCase(), domain = String(p.domain ?? 'continuous').toLowerCase();
    if (!COUNTER_MODES[mode]) throw new Error(`fastsim: ${c.id}.mode deve ser up, down ou updown (recebido '${p.mode}')`);
    if (limit !== 'saturate' && limit !== 'wrap') throw new Error(`fastsim: ${c.id}: limit deve ser saturate ou wrap (recebido '${p.limit}')`);
    if (domain !== 'continuous' && domain !== 'discrete') throw new Error(`fastsim: ${c.id}: domain deve ser continuous, discrete ou auto`);
    const step = safeInt(p.step ?? 1, 'step', c.id), lo = safeInt(p.min ?? 0, 'min', c.id), hi = safeInt(p.max ?? 255, 'max', c.id), y0 = safeInt(p.y0 ?? 0, 'y0', c.id);
    if (step < 1) throw new Error(`fastsim: ${c.id}: step deve ser >= 1 (recebido ${step})`);
    if (lo > hi) throw new Error(`fastsim: ${c.id}: min (${lo}) não pode ser maior que max (${hi})`);
    if (y0 < lo || y0 > hi) throw new Error(`fastsim: ${c.id}: y0 (${y0}) deve estar em [${lo}, ${hi}]`);
    if (!Number.isSafeInteger(hi - lo + 1)) throw new Error(`fastsim: ${c.id}: a faixa [min, max] é grande demais`);
    if (domain === 'discrete') requireDiscreteTs(p, c.id);
    return { mode, edge, inc: step, lo, hi, y0, wrap: limit === 'wrap', v: y0, refs: new Float64Array(mode === 'updown' ? 2 : 1).fill(NO_LEVEL), reg: !!p.regIn?.[0], lastReset: 0,
      discrete: domain === 'discrete', ...(domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {}) };
  },
  output: (s, ins, outs, c) => {
    if (c.stage || (s.discrete && !hit(s, c.k))) { outs[0][0] = s.v; return; }
    outs[0][0] = counterNext(s, ins);
  },
  update: (s, ins, c) => {
    if (c?.dry || c?.stage) return;
    if (!s.discrete || hit(s, c.k)) {
      const v = counterNext(s, ins);
      for (let i = 0; i < s.refs.length; i++) s.refs[i] = levelOf(ins[1 + i][0]);
      s.v = v;
    }
    s.lastReset = levelOf(ins[0][0]);
  },
};
function counterNext(s, ins) {
  if (s.reg ? s.lastReset : levelOf(ins[0][0])) return s.y0;
  const ev = (i) => isEdge(s.refs[i], levelOf(ins[1 + i][0]), s.edge);
  const delta = s.mode === 'updown' ? (ev(0) ? s.inc : 0) - (ev(1) ? s.inc : 0) : ev(0) ? (s.mode === 'down' ? -s.inc : s.inc) : 0;
  return counterApply(s.v, delta, s.lo, s.hi, s.wrap);
}
/**
 * fsm (C7): sequenciador / máquina de estados finitos de Moore, configurada por tabelas de texto (nada é executado como código).
 * `stateNames` = nomes separados por vírgula (o índice, de 0, é o identificador inteiro da saída `st`); `stateInit` = estado inicial; `stateTrans` = entradas separadas por `;` ou linha:
 * `origem>destino: guarda [after T]`, a guarda é uma conjunção de `c1..cN` ou `!cN` (ligados por `&`; `1` = sempre) e `after T` (s) é o tempo mínimo de permanência no estado
 * (guarda vazia com `after` = vencimento). A PRIORIDADE é a ordem da lista: vale a primeira transição da origem atual com guarda verdadeira e tempo vencido. No máximo UMA mudança por
 * instante lógico: o destino não é reavaliado no mesmo instante (não há laço de tempo zero). `stateOut` = uma linha por estado (`;`), valores numéricos separados por vírgula, saídas
 * `y1..y<nout>`; a saída `st` é o índice do estado. Entradas: `reset` (nível, prevalece: volta ao estado inicial e reinicia a permanência) e `c1..c<nin>` (nível lógico: não nulo é
 * verdadeiro, NaN é falso). Uma entrada que depende da saída de um registrador (inclusive deste bloco) lê o passo anterior (`regIn`, como no contador): sem laço algébrico.
 * Contínuo: avaliado no passo aceito; o tempo de permanência vence no primeiro passo aceito com t − t_entrada ≥ T (sem corte de passo: fallback em grade). Discreto: só nos ticks de Ts,
 * a saída se mantém entre eles e o tempo efetivo é o primeiro tick ≥ T. Estado O(1); `output` não altera estado, só `update` avança.
 */
export const FSM_MAX = 8;
const fsmCount = (v, d, lo, id, name) => {
  const x = v === undefined || v === '' ? d : Number(v);
  if (!Number.isInteger(x) || x < lo || x > FSM_MAX) throw new Error(`fastsim: ${id}: ${name} deve ser um inteiro de ${lo} a ${FSM_MAX} (recebido ${v})`);
  return x;
};
/** Contagens de pinos do sequenciador a partir dos parâmetros (sem validar além de números finitos: a validação completa é do `init`). */
export const fsmPins = (p) => {
  const n = (v, d, lo) => { const x = v === undefined || v === '' ? d : Number(v); return Number.isInteger(x) ? Math.min(FSM_MAX, Math.max(lo, x)) : d; };
  return { nin: n(p?.nin, 2, 1), nout: n(p?.nout, 1, 0) };
};
const FSM_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Lê e valida as tabelas do sequenciador. Lança Error com o motivo e o nome do bloco. */
export function parseFsm(p, id) {
  const { nin, nout } = { nin: fsmCount(p.nin, 2, 1, id, 'nin'), nout: fsmCount(p.nout, 1, 0, id, 'nout') };
  const bad = (m) => new Error(`fastsim: ${id}: ${m}`);
  const names = String(p.stateNames ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  if (!names.length) throw bad('stateNames está vazio (liste ao menos um estado, separados por vírgula)');
  const index = new Map();
  for (const n of names) {
    if (!FSM_ID.test(n)) throw bad(`nome de estado inválido '${n}' (use letras, dígitos e _, sem começar por dígito)`);
    if (index.has(n)) throw bad(`estado repetido '${n}'`);
    index.set(n, index.size);
  }
  const init = String(p.stateInit ?? '').trim() || names[0];
  if (!index.has(init)) throw bad(`stateInit '${init}' não é um estado (${names.join(', ')})`);
  const trans = names.map(() => []);
  for (const raw of String(p.stateTrans ?? '').split(/[;\n]/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([^>:]+)>([^:]+)(?::(.*))?$/.exec(line);
    if (!m) throw bad(`transição inválida '${line}' (use origem>destino: guarda after T)`);
    const from = m[1].trim(), to = m[2].trim();
    if (!index.has(from)) throw bad(`transição '${line}': origem '${from}' não é um estado`);
    if (!index.has(to)) throw bad(`transição '${line}': destino '${to}' não é um estado`);
    let rest = (m[3] ?? '').trim(), after = 0;
    const am = /(?:^|\s)after\s+([^\s&]+)\s*$/.exec(rest);
    if (am) {
      after = Number(am[1]);
      if (!Number.isFinite(after) || after < 0) throw bad(`transição '${line}': after deve ser um número >= 0 em segundos (recebido '${am[1]}')`);
      rest = rest.slice(0, am.index).trim();
    } else if (/\bafter\b/.test(rest)) throw bad(`transição '${line}': after deve vir no fim, seguido de um número (s)`);
    const lits = [];
    if (rest === '') { if (!am) throw bad(`transição '${line}' sem condição nem tempo: use uma guarda, after T ou 1 (sempre)`); }
    else for (const term of rest.split('&')) {
      const tm = term.trim();
      if (tm === '1' || tm === 'true') continue;
      const g = /^(!?)\s*c(\d+)$/.exec(tm);
      if (!g) throw bad(`transição '${line}': condição inválida '${tm}' (use c1..c${nin}, !cN ou 1; ligue com &)`);
      const k = Number(g[2]);
      if (k < 1 || k > nin) throw bad(`transição '${line}': c${k} não existe (nin = ${nin})`);
      lits.push({ pin: k, neg: g[1] === '!' });
    }
    trans[index.get(from)].push({ to: index.get(to), lits, after });
  }
  const rows = String(p.stateOut ?? '').split(/;/).map((r) => r.trim());
  if (rows.length && rows[rows.length - 1] === '') rows.pop();
  if (rows.length > names.length) throw bad(`stateOut tem ${rows.length} linhas para ${names.length} estados`);
  const outs = names.map((_, si) => {
    const cells = rows[si] === undefined || rows[si] === '' ? [] : rows[si].split(',').map((x) => x.trim());
    if (cells.length > nout) throw bad(`stateOut: o estado '${names[si]}' tem ${cells.length} valores para nout = ${nout}`);
    return Array.from({ length: nout }, (_, j) => {
      if (cells[j] === undefined) return 0;
      const v = Number(cells[j]);
      if (cells[j] === '' || !Number.isFinite(v)) throw bad(`stateOut: valor inválido '${cells[j]}' no estado '${names[si]}'`);
      return v;
    });
  });
  return { names, init: index.get(init), trans, outs, nin, nout };
}
function fsmNext(s, ins, c) {
  const lv = (i) => (s.reg[i] ? s.last[i] : levelOf(ins[i][0]));
  if (lv(0)) return s.init;
  const te = Number.isNaN(s.tEnter) ? c.t : s.tEnter;
  for (const tr of s.trans[s.st]) {
    if (tr.after > 0 && !(c.t - te >= tr.after - 1e-9 * Math.max(tr.after, c.dt))) continue;
    if (tr.lits.every((l) => (lv(l.pin) === 1) !== l.neg)) return tr.to;
  }
  return s.st;
}
BLOCKS.fsm = {
  feedthrough: () => true, defaultWidth: 1,
  dataInputs: (p) => 1 + fsmPins(p).nin,
  feedIns: (p) => Array.from({ length: 1 + fsmPins(p).nin }, (_, k) => k).filter((k) => !p.regIn?.[k]),
  sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW, c) => {
    for (const w of inW) if (w !== undefined && w !== 1) throw new Error(`fastsim: ${c.id}: as entradas do sequenciador devem ser escalares (largura ${w})`);
    const { nout } = fsmPins(p);
    return Array.from({ length: 1 + nout }, () => 1);
  },
  types: (p, inT, c) => {
    if (inT.some((t) => t === 'complex')) throw new Error(`fastsim: ${c.id}: as entradas do sequenciador devem ser reais, int ou bool (recebeu complexo)`);
    return ['int', ...Array.from({ length: fsmPins(p).nout }, () => 'real')];
  },
  init: (p, c) => {
    const domain = String(p.domain ?? 'continuous').toLowerCase();
    if (domain !== 'continuous' && domain !== 'discrete') throw new Error(`fastsim: ${c.id}: domain deve ser continuous, discrete ou auto`);
    const f = parseFsm(p, c.id);
    if (domain === 'discrete') requireDiscreteTs(p, c.id);
    return { trans: f.trans, outs: f.outs, init: f.init, st: f.init, tEnter: NaN, nout: f.nout, reg: Array.from({ length: 1 + f.nin }, (_, k) => !!p.regIn?.[k]), last: new Float64Array(1 + f.nin),
      discrete: domain === 'discrete', ...(domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {}) };
  },
  output: (s, ins, outs, c) => {
    const st = c.stage || (s.discrete && !hit(s, c.k)) ? s.st : fsmNext(s, ins, c);
    outs[0][0] = st;
    for (let j = 0; j < s.nout; j++) outs[1 + j][0] = s.outs[st][j];
  },
  update: (s, ins, c) => {
    if (c?.dry || c?.stage) return;
    if (!s.discrete || hit(s, c.k)) {
      const next = fsmNext(s, ins, c);
      if (next !== s.st || Number.isNaN(s.tEnter) || (s.reg[0] ? s.last[0] : levelOf(ins[0][0])) === 1) s.tEnter = c.t;
      s.st = next;
    }
    for (let i = 0; i < s.last.length; i++) s.last[i] = levelOf(ins[i][0]);
  },
};
/** backlash (folga): largura `width` da banda morta; a saída só se move quando a entrada vence a folga: y = u − w/2 se u > y + w/2; y = u + w/2 se u < y − w/2; senão mantém. */
BLOCKS.backlash = {
  feedthrough: () => true, sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], width = perElem(p.width, w, 'width', c.id, 0), y0 = perElem(p.y0, w, 'y0', c.id, 0);
    for (let i = 0; i < w; i++) if (!(at(width, i) >= 0)) throw new Error(`fastsim: ${c.id}: width deve ser >= 0`);
    const discrete = blockDomain(p, c.id) === 'discrete';
    if (discrete) requireDiscreteTs(p, c.id);
    const s = { width, prev: new Float64Array(w), cur: new Float64Array(w), discrete, ...(discrete ? schedule(p, c.dt, c.id, c.clock) : {}) };
    for (let i = 0; i < w; i++) s.prev[i] = at(y0, i);
    return s;
  },
  // Discrete: the play is tested only at the sample instants; between them the output holds
  output: (s, ins, outs, c) => {
    const u = ins[0], y = outs[0], live = !s.discrete || (!c.stage && hit(s, c.k));
    for (let i = 0; i < y.length; i++) {
      const v = u[u.length === 1 ? 0 : i], h = at(s.width, i) / 2, p = s.prev[i];
      y[i] = live ? (v > p + h ? v - h : v < p - h ? v + h : p) : p;
      s.cur[i] = y[i];
    }
  },
  update: (s, ins, c) => { if (s.discrete && (c?.dry || c?.stage || !hit(s, c.k))) return; s.prev.set(s.cur); },
};
/**
 * quantizer. Dois modos de configuração (docs/FAST-SIM.md):
 *  - legado: `q` > 0, passo fixo, y = q·round(u/q) (modelos salvos antes da reformulação; `q` ≤ 0 deixa o sinal passar);
 *  - faixa (`q` ausente ou 0): L níveis igualmente espaçados em [inMin, inMax] (L = `levels`, ou 2^`bits` quando `levels` não vem; `bits` pode ser fracionário) e
 *    saída em [outMin, outMax]. Com M = L − 1: índice = limite(round((u − inMin)/(inMax − inMin)·M), 0, ⌊M⌋), y = outMin + índice·(outMax − outMin)/M.
 *    Entradas fora da faixa saturam no primeiro ou no último nível. Com `dtype: 'int'` a saída é o índice (0 … ⌊M⌋).
 * Sem `Ts` (ou Ts = 0) o bloco é puro (herda a taxa da entrada); com Ts > 0 é `quantizer_s`: amostra a entrada a cada Ts, quantiza e segura (A/D).
 */
export const BITS_DEFAULT = 8;
function quantFn(p, id) {
  const q = p.q === undefined ? 0 : scalar(p.q, 'q', id);
  const int = p.dtype === 'int';
  if (q > 0) return { int, f: int ? (u) => Math.round(u / q) : (u) => q * Math.round(u / q) };
  if (q < 0 && !int) return { int, f: (u) => u };
  const num = (v, d, name) => { if (v === undefined || v === '') return d; const x = scalar(v, name, id); if (!Number.isFinite(x)) throw new Error(`fastsim: ${id}: '${name}' deve ser finito`); return x; };
  const lv = p.levels === undefined || p.levels === '' ? 2 ** num(p.bits, BITS_DEFAULT, 'bits') : num(p.levels, 2 ** BITS_DEFAULT, 'levels');
  if (!(lv > 1) || !Number.isFinite(lv)) throw new Error(`fastsim: ${id}: número de níveis deve ser > 1 (recebido ${lv})`);
  const inMin = num(p.inMin, -1, 'inMin'), inMax = num(p.inMax, 1, 'inMax'), outMin = num(p.outMin, -1, 'outMin'), outMax = num(p.outMax, 1, 'outMax');
  if (!(inMax > inMin)) throw new Error(`fastsim: ${id}: inMax deve ser maior que inMin (recebido ${inMin} e ${inMax})`);
  const M = lv - 1, top = Math.floor(M), k = M / (inMax - inMin), g = (outMax - outMin) / M;
  const idx = (u) => { const i = Math.round((u - inMin) * k); return i < 0 ? 0 : i > top ? top : i; };
  return { int, f: int ? idx : (u) => outMin + idx(u) * g };
}
const quantTypes = (p) => [p.dtype === 'int' ? 'int' : 'real'];
const quantWidths = (p, inW) => (inW[0] === undefined ? null : [inW[0]]);
BLOCKS.quantizer = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: quantWidths, types: quantTypes,
  init: (p, c) => ({ f: quantFn(p, c.id).f }),
  output: (s, ins, outs) => { const u = ins[0], y = outs[0]; for (let i = 0; i < y.length; i++) y[i] = s.f(u[i]); },
};
/** quantizer_s: o `quantizer` com Ts > 0 (engine-only; o editor o escolhe sozinho, normalizeComponent): a cada Ts amostra, quantiza e segura. */
BLOCKS.quantizer_s = {
  feedthrough: () => true, sampleTime: (p) => Number(p.Ts),
  widths: quantWidths, types: quantTypes,
  init: (p, c) => ({ f: quantFn(p, c.id).f, hold: new Float64Array(c.inW[0] ?? 1), ...schedule(p, c.dt, c.id, c.clock) }),
  output: (s, ins, outs, c) => { if (hit(s, c.k)) { const u = ins[0]; for (let i = 0; i < s.hold.length; i++) s.hold[i] = s.f(u[i]); } outs[0].set(s.hold); },
};

/* ------------------------------ dinâmicos ------------------------------ */
/** integrator: x[k+1] = x[k] + dt·u[k], com limites. Complexo: re e im integrados independentemente (mesma conta) e `lower`/`upper` limitam o módulo (ângulo preservado, como em `saturation`). */
/**
 * integrator, `method`: 'tustin' (default) = trapezoidal rule, y_k = y_{k-1} + dt/2 (u_{k-1} + u_k), with a feedthrough of dt/2 (y_0 = x0);
 * 'heun' (predictor-corrector, 2 evaluations), 'rk4' (4 evaluations) and 'rosenbrock' (ROS2, linearly implicit: n+2 evaluations and one n x n solve) advance ALL integrators that use them
 * together over the signal loop (engine.js msStep); they have no feedthrough. 'predictive' = the same rule with the current input estimated from its variation, u_k ~ 2u_{k-1} - u_{k-2} (no feedthrough; used by the compiler for a
 * Tustin integrator inside a feedback loop); 'euler' = forward Euler, y_k = x_k, x_{k+1} = x_k + dt u_k, no feedthrough.
 * Complex signals always use Euler (the limits act on the modulus).
 */
/** Integration rules of the `integrator` block / `simulation.integration` setting (docs/FAST-SIM.md section 14). */
export const INTEGRATION_METHODS = Object.freeze(['tustin', 'euler', 'predictive', 'heun', 'rk4', 'rosenbrock']);
export const MULTISTAGE = Object.freeze(['heun', 'rk4', 'rosenbrock']);
/**
 * Comandos do integrador (layouts `reset` e `reset-pause`; docs/FAST-SIM.md): entrada 2 = reset, entrada 3 = pausa (só no layout `reset-pause`).
 * Nível, não borda: comando ativo = escalar ≠ 0. Reset tem prioridade sobre a pausa. Retorna 0 (livre), 1 (pausa) ou 2 (reset).
 * Os comandos agem pelo estado, sem passagem direta: o valor lido no passo k vale a partir da saída do passo k+1 (um dt de atraso), o que evita
 * laços algébricos em anti-windup (a saída do próprio integrador pode gerar o comando).
 */
export function integratorGate(ins, pauseOnly = false) {
  const on = (a) => !!a && a[0] !== 0 && !Number.isNaN(a[0]);
  if (pauseOnly) return on(ins[1]) ? 1 : 0;   // layout wrap-pause: the only command (input 2) is the pause
  return on(ins[1]) ? 2 : on(ins[2]) ? 1 : 0;
}
/**
 * Layout `wrap-pause`: the state never leaves [lower, upper): crossing `upper` brings it back to `lower` (and the other way), keeping the excess, as a modulo.
 * It integrates an angular speed into an angle that stays in one turn (a PLL: lower −π, upper π). Without finite limits the turn is [−π, π).
 */
export function wrapInto(v, lo, hi) {
  const span = hi - lo;
  return lo + (((v - lo) % span) + span) % span;
}
const limitTo = (v, lo, hi, wrap) => (wrap ? wrapInto(v, lo, hi) : v < lo ? lo : v > hi ? hi : v);
/** Limits of a wrapping integrator: where lower or upper is not finite, the turn is [−π, π). */
function wrapLimits(lo, hi) {
  const n = Math.max(lo.length, hi.length), L = new Float64Array(n), H = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = lo[lo.length === 1 ? 0 : i], b = hi[hi.length === 1 ? 0 : i], ok = Number.isFinite(a) && Number.isFinite(b) && b > a;
    L[i] = ok ? a : -Math.PI; H[i] = ok ? b : Math.PI;
  }
  return [L, H];
}
/**
 * Layout `ext-limits`: lower and upper come from signals (inputs 2 and 3, `lo` and `hi`) instead of the `lower` / `upper` parameters; they are read at each step, scalar or one per element.
 * `integratorLimits(s, ins)` returns [lo, hi] (arrays, indexed as the others) — the fixed ones when the layout is not `ext-limits`.
 * Predictive rule (no feedthrough, so the evaluation order does not wait for lo / hi): the limits are the ones READ AT THE PREVIOUS STEP (copied in `update`, never the live input arrays), unbounded (±MAX_VALUE) at the first step.
 */
export const integratorLimits = (s, ins) => (s.ext ? (s.pred ? [s.pl, s.ph] : [ins[1], ins[2]]) : [s.lo, s.hi]);
/** External limits: y = min(upper, max(lower, v)). Upper wins if lower > upper (as the modulus limit of complex signals); a NaN limit does not limit that side. */
const limitExt = (v, lo, hi) => { const r = v < lo ? lo : v; return r > hi ? hi : r; };
export const limitBy = (s, v, lo, hi) => (s.ext ? limitExt(v, lo, hi) : limitTo(v, lo, hi, s.wrap));
/** `lo` / `hi` of the `ext-limits` layout: real, scalar or exactly as wide as the output (w elements); anything else is an error when the simulation starts. */
export function checkExtLimits(c, w) {
  [['lo', 1], ['hi', 2]].forEach(([name, k]) => {
    const n = c.inW?.[k];
    if (n !== undefined && n !== 1 && n !== w) throw new Error(`fastsim: ${c.id}: o limite ${name} tem largura ${n}; deve ser escalar ou ter a largura da saída (${w})`);
    if (isCx(c.inT?.[k])) throw new Error(`fastsim: ${c.id}: o limite ${name} não pode ser complexo (é um valor real)`);
  });
}
export { limitTo };
/** Quantas entradas tem o integrador (u, reset, pausa) segundo o layout. */
export const integratorLayout = (p) => { const l = String(p.layout ?? 'normal').toLowerCase(); return l === 'reset-pause' || l === 'ext-limits' ? 3 : l === 'reset' || l === 'wrap-pause' ? 2 : 1; };
BLOCKS.integrator = {
  method: (p) => { const m = String(p.method ?? 'tustin').toLowerCase(); return INTEGRATION_METHODS.includes(m) ? m : 'tustin'; },
  feedthrough: (p) => BLOCKS.integrator.method(p) === 'tustin', feedIns: (p) => (String(p.layout ?? '').toLowerCase() === 'ext-limits' && BLOCKS.integrator.method(p) === 'tustin' ? [0, 1, 2] : [0]), sampleTime: () => 0, extrap: true,
  gate: (s, ins) => (s.ext ? 0 : integratorGate(ins, s.wrap)),
  widths: (p, inW) => { const n = toVec(p.x0 ?? 0).length; return n > 1 ? [n] : inW[0] === undefined ? null : [inW[0]]; },
  defaultWidth: 1,
  types: (p, inT) => [isCx(inT[0]) ? 'complex' : 'real'],
  complex: true,
  init: (p, c) => {
    const w = c.outW[0], cx = isCx(c.outT?.[0]), x0 = toVec(p.x0 ?? 0);
    const wrap = String(p.layout ?? '').toLowerCase() === 'wrap-pause', ext = String(p.layout ?? '').toLowerCase() === 'ext-limits';
    if (wrap && cx) throw new Error(`fastsim: ${c.id}: o layout wrap-pause não vale para sinais complexos`);
    if (ext) checkExtLimits(c, w);
    const [lo, hi] = wrap ? wrapLimits(toVec(p.lower ?? -Infinity), toVec(p.upper ?? Infinity)) : [toVec(p.lower ?? -Infinity), toVec(p.upper ?? Infinity)];
    const m = BLOCKS.integrator.method(p), ms = !cx && MULTISTAGE.includes(m) ? m : null;   // multi-stage rules are advanced by the engine (engine.js, msStep)
    if (cx && MULTISTAGE.includes(m)) c.warn?.(`${c.id}: o método ${m} não vale para sinais complexos; usando Euler`);
    const s = { ms, gain: integratorGain(p, c.id), x: new Float64Array(sigLength(w, c.outT?.[0])), y: null, x0: null, xi: null, hold: false, wrap, ext, lo, hi, dt: c.dt, cx, w, tustin: !cx && m === 'tustin', pred: !cx && m === 'predictive', pl: ext ? Float64Array.of(-Number.MAX_VALUE) : null, ph: ext ? Float64Array.of(Number.MAX_VALUE) : null,   // finite on purpose: the steady-state proof scans the state for non-finite values
    u1: null, u2: null, lastDt: c.dt };
    for (let i = 0; i < w; i++) s.x[cx ? 2 * i : i] = x0[x0.length === 1 ? 0 : i];
    s.xi = Float64Array.from(s.x);   // valor de reset
    if (s.tustin || s.pred) { s.x0 = Float64Array.from(s.x); s.y = new Float64Array(s.x.length); s.u1 = new Float64Array(s.x.length); s.u2 = new Float64Array(s.x.length); }
    return s;
  },
  output: (s, ins, outs, c) => {
    if (!s.tustin && !s.pred) { outs[0].set(s.x); return; }   // euler and multi-stage: the output is the state
    const u = ins[0], y = s.y, h = (c.variable ? c.prevDt : s.dt) / 2, [lo, hi] = integratorLimits(s, ins);
    for (let i = 0; i < y.length; i++) {
      let v = c.k === 0 ? s.x0[i] : s.hold ? s.x[i] : s.pred ? s.x[i] + h * (s.u1[i] + (c.k === 1 ? s.u1[i] : s.u1[i] + (c.variable ? c.prevDt / s.lastDt : 1) * (s.u1[i] - s.u2[i]))) : s.x[i] + h * s.gain * u[u.length === 1 ? 0 : i];
      y[i] = limitBy(s, v, lo[lo.length === 1 ? 0 : i], hi[hi.length === 1 ? 0 : i]);
    }
    outs[0].set(y);
  },
  update: (s, ins, c) => {
    const u = ins[0], x = s.x, g = s.ext ? 0 : integratorGate(ins, s.wrap), [lo, hi] = integratorLimits(s, ins);
    if (s.ms) { if (g === 2 && !c?.dry) x.set(s.xi); return; }   // advanced by the engine (derivative 0 on pause, see multistage.js); reset overrides the new state
    if (s.pred || s.tustin) {
      if (c?.dry && s.pred) return;
      if (s.ext && s.pred) { s.pl = Float64Array.from(ins[1]); s.ph = Float64Array.from(ins[2]); }   // the limits of the next output
      if (g) {   // reset: estado = x0; pausa: estado = saída atual; no passo seguinte a saída é o estado, sem a parcela da entrada
        if (g === 2) x.set(s.xi); else x.set(s.y);
        s.hold = true; if (s.pred) { s.u1.fill(0); s.u2.fill(0); }
        return;
      }
      s.hold = false;
    }
    if (s.pred) { for (let i = 0; i < x.length; i++) { x[i] = s.y[i]; s.u2[i] = s.u1[i]; s.u1[i] = s.gain * u[u.length === 1 ? 0 : i]; } if (c?.variable) s.lastDt = c.prevDt; return; }
    if (s.tustin) { const h = (c?.variable ? c.dt : s.dt) / 2; for (let i = 0; i < x.length; i++) x[i] = s.y[i] + h * s.gain * u[u.length === 1 ? 0 : i]; return; }
    if (g === 2) { x.set(s.xi); return; }
    if (g === 1) return;
    if (s.cx) {
      const sc = u.length === 2;
      for (let e = 0; e < s.w; e++) {
        const j = sc ? 0 : 2 * e;
        const l = lo[lo.length === 1 ? 0 : e], h = hi[hi.length === 1 ? 0 : e];
        limitMag(x[2 * e] + (c?.variable ? c.dt : s.dt) * s.gain * u[j], x[2 * e + 1] + (c?.variable ? c.dt : s.dt) * s.gain * u[j + 1], l, h, x, e);
      }
      return;
    }
    for (let i = 0; i < x.length; i++) {
      let v = x[i] + (c?.variable ? c.dt : s.dt) * s.gain * u[u.length === 1 ? 0 : i];
      x[i] = limitBy(s, v, lo[lo.length === 1 ? 0 : i], hi[hi.length === 1 ? 0 : i]);
    }
  },
};
/**
 * Coeficientes de um integrador discreto y = b0·u + w, w⁺ = y + b1·u, isto é, H(z) = (b0 z + b1)/(z − 1).
 * `dmethod` aplica core/discretization.js a 1/s: impulse usa u[k], tustin usa u[k] e u[k-1], zoh usa u[k-1].
 * `imethod` no domínio discreto acumula sem Ts: forward, backward ou trapezoidal.
 */
export function dintegratorCoefficients(p, id = 'integrator') {
  const Ts = Number(p.Ts), m = String(p.dmethod || p.imethod || 'euler').toLowerCase();
  posFinite(Ts, 'Ts', id);
  const gain = integratorGain(p, id);
  if (!p.dmethod) {
    if (m === 'backward') return { b0: gain, b1: 0 };
    if (m === 'trapezoidal') return { b0: gain / 2, b1: gain / 2 };
    if (m === 'forward' || m === 'euler') return { b0: 0, b1: gain };
    throw new RangeError(`fastsim: ${id}: regra de acumulação inválida: ${m}`);
  }
  const wc = p.wc === undefined || p.wc === '' ? undefined : Number(p.wc);
  const r = c2dModel(makeTF([1], [1, 0], 0), Ts, m === 'forward' ? 'euler' : m === 'trapezoidal' ? 'tustin' : m, m === 'prewarp' ? wc : undefined);
  return { b0: gain * (r.num.length === 2 ? r.num[0] : 0), b1: gain * r.num[r.num.length - 1] };
}
/** dintegrator: integrador de tempo discreto (Ts, offset); o editor o usa para `domain` = discretized | discrete. Reset e pausa como no integrator (nível, valor x0), agindo nos instantes de amostragem. */
BLOCKS.dintegrator = {
  // ext-limits: lo / hi saturate the output at the sampling instant, so they always have a direct path; u only when b0 != 0
  feedthrough: (p) => String(p.layout ?? '').toLowerCase() === 'ext-limits' || dintegratorCoefficients(p).b0 !== 0,
  feedIns: (p) => (String(p.layout ?? '').toLowerCase() === 'ext-limits' ? (dintegratorCoefficients(p).b0 !== 0 ? [0, 1, 2] : [1, 2]) : [0]), sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => { const n = toVec(p.x0 ?? 0).length; return n > 1 ? [n] : inW[0] === undefined ? null : [inW[0]]; },
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], x0 = toVec(p.x0 ?? 0), { b0, b1 } = dintegratorCoefficients(p, c.id), wrap = String(p.layout ?? '').toLowerCase() === 'wrap-pause', ext = String(p.layout ?? '').toLowerCase() === 'ext-limits';
    if (ext) checkExtLimits(c, w);
    const [lo, hi] = wrap ? wrapLimits(toVec(p.lower ?? -Infinity), toVec(p.upper ?? Infinity)) : [toVec(p.lower ?? -Infinity), toVec(p.upper ?? Infinity)];
    const s = { w, b0, b1, wrap, ext, lo, hi, x: new Float64Array(w), xi: new Float64Array(w), y: new Float64Array(w), hold: new Float64Array(w), flag: false, ...schedule(p, c.dt, c.id, c.clock) };
    for (let i = 0; i < w; i++) s.x[i] = x0[x0.length === 1 ? 0 : i];
    s.xi.set(s.x); s.hold.set(s.x);
    return s;
  },
  output: (s, ins, outs, c) => {
    if (hit(s, c.k)) {
      const u = ins[0], [lo, hi] = integratorLimits(s, ins);
      for (let i = 0; i < s.w; i++) {
        let v = s.flag ? s.x[i] : s.x[i] + s.b0 * u[u.length === 1 ? 0 : i];
        s.y[i] = limitBy(s, v, lo[lo.length === 1 ? 0 : i], hi[hi.length === 1 ? 0 : i]);
      }
      s.hold.set(s.y);
    }
    outs[0].set(s.hold);
  },
  update: (s, ins, c) => {
    if (!hit(s, c.k) || c?.dry) return;
    const g = s.ext ? 0 : integratorGate(ins, s.wrap), u = ins[0];
    if (g === 2) s.x.set(s.xi);
    else if (g === 1) s.x.set(s.y);
    else for (let i = 0; i < s.w; i++) s.x[i] = s.y[i] + s.b1 * u[u.length === 1 ? 0 : i];
    s.flag = g !== 0;
  },
};
/** Reuse exact ZOH matrices for recurring step lengths; bound memory for arbitrary event times. */
function variableZoh(A, B, n, m, dt, Ad, Bd) {
  const cache = new Map([[dt, { Ad, Bd }]]);
  return (h) => {
    let d = cache.get(h);
    if (!d) {
      const raw = c2d(A, B, h), a = new Float64Array(n * n), b = new Float64Array(n * m);
      for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) a[i * n + j] = raw.Ad[i][j]; for (let j = 0; j < m; j++) b[i * m + j] = raw.Bd[i][j]; }
      d = { Ad: a, Bd: b };
      if (cache.size >= 32) cache.delete(cache.keys().next().value);
      cache.set(h, d);
    }
    return d;
  };
}
/** tf: FT contínua discretizada exatamente (ZOH). Complexo: coeficientes reais ⇒ H(a + jb) = H(a) + jH(b); re e im são canais reais independentes (largura 2w). */
BLOCKS.tf = {
  feedthrough: (p) => { const s = tf2ss(row(p.num), row(p.den)); return s.D !== 0; },
  sampleTime: () => 0, extrap: true,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  types: (p, inT) => [isCx(inT[0]) ? 'complex' : 'real'],
  complex: true,
  init: (p, c) => {
    const { A, B, C, D, n } = tf2ss(row(p.num), row(p.den));
    const w = sigLength(c.inW[0], c.inT?.[0]);
    const s = { n, w, D, x: new Float64Array(n * w), xn: new Float64Array(n * w), C: Float64Array.from(C[0] ?? []), Ad: null, Bd: null };
    if (n) {
      const d = c2d(A, B, c.dt);
      s.Ad = new Float64Array(n * n); s.Bd = new Float64Array(n);
      for (let i = 0; i < n; i++) { s.Bd[i] = d.Bd[i][0]; for (let j = 0; j < n; j++) s.Ad[i * n + j] = d.Ad[i][j]; }
      if (c.variable) s.zoh = variableZoh(A, B, n, 1, c.dt, s.Ad, s.Bd);
    }
    return s;
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      let a = s.D * u[e];
      for (let i = 0; i < n; i++) a += s.C[i] * s.x[e * n + i];
      y[e] = a;
    }
  },
  update: (s, ins, c) => {
    if (s.zoh) Object.assign(s, s.zoh(c.dt));
    const u = ins[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      for (let i = 0; i < n; i++) {
        let a = s.Bd[i] * u[e];
        for (let j = 0; j < n; j++) a += s.Ad[i * n + j] * s.x[e * n + j];
        s.xn[e * n + i] = a;
      }
    }
    s.x.set(s.xn);
  },
};
/**
 * Coeficientes (num, den) em z de um `dtf`. Com `dmethod` (editor: domain = discretized) `num`/`den` são os da função de transferência CONTÍNUA e são discretizados
 * por Ts com core/discretization.js (os mesmos métodos do EEVL Scripts: zoh, tustin/bilinear, prewarp com `wc`, matched, euler); sem `dmethod` já estão em z.
 */
function dtfCoefficients(p) {
  if (!p.dmethod) return { num: row(p.num), den: row(p.den) };
  const Ts = posFinite(Number(p.Ts), 'Ts', 'dtf'), m = String(p.dmethod).toLowerCase();
  const wc = p.wc === undefined || p.wc === '' ? undefined : Number(p.wc);
  const r = c2dModel(makeTF(row(p.num), row(p.den), 0), Ts, m, m === 'prewarp' ? wc : undefined);
  return { num: Array.from(r.num), den: Array.from(r.den) };
}
BLOCKS.dtf = {
  feedthrough: (p) => {
    const { num, den } = dtfCoefficients(p), b = num; let a = den;
    while (a.length > 1 && a[0] === 0) a = a.slice(1);
    return b.length >= a.length && b[b.length - a.length] !== 0 ? true : (b.length > a.length);
  },
  sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  types: (p, inT) => [isCx(inT[0]) ? 'complex' : 'real'],
  complex: true,   // coeficientes reais: re e im são canais reais independentes (largura 2w)
  init: (p, c) => {
    const co = dtfCoefficients(p); let b = co.num, a = co.den;
    while (a.length > 1 && a[0] === 0) a = a.slice(1);
    if (!(a[0] !== 0)) throw new Error(`fastsim: ${c.id}: den inválido`);
    if (b.length > a.length) throw new Error(`fastsim: ${c.id}: função de transferência discreta imprópria`);
    const n = a.length - 1, a0 = a[0];
    const bb = new Float64Array(n + 1), aa = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) aa[i] = a[i] / a0;
    for (let i = 0; i < b.length; i++) bb[n + 1 - b.length + i] = b[i] / a0;
    const w = sigLength(c.inW[0], c.inT?.[0]);
    return { n, w, b: bb, a: aa, z: new Float64Array(n * w), hold: new Float64Array(w), ...schedule(p, c.dt, c.id, c.clock) };
  },
  // forma transposta II: y = b0 u + z0; z_i = b_{i+1} u + z_{i+1} - a_{i+1} y
  output: (s, ins, outs, c) => {
    const y = outs[0];
    if (hit(s, c.k)) {
      const u = ins[0];
      for (let e = 0; e < s.w; e++) s.hold[e] = s.b[0] * u[e] + (s.n ? s.z[e * s.n] : 0);
    }
    y.set(s.hold);
  },
  update: (s, ins, c) => {
    if (!hit(s, c.k) || !s.n) return;
    const u = ins[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      const y = s.hold[e], z = e * n;
      for (let i = 0; i < n; i++) s.z[z + i] = s.b[i + 1] * u[e] + (i + 1 < n ? s.z[z + i + 1] : 0) - s.a[i + 1] * y;
    }
  },
};
/* ------------------------------ espaço de estados (ss, dss) ------------------------------ */
/** Valor de parâmetro -> matriz r×c achatada por linhas. Escalar = 1×1; vetor 1D = linha; `[]`/vazio = 0×0. */
function toMat(v, name, id) {
  if (typeof v === 'number' || typeof v === 'boolean') return { r: 1, c: 1, a: Float64Array.of(Number(v)) };
  if (v instanceof Float64Array) return { r: 1, c: v.length, a: v };
  if (Array.isArray(v)) {
    if (!v.length) return { r: 0, c: 0, a: new Float64Array(0) };
    if (!Array.isArray(v[0])) return { r: 1, c: v.length, a: Float64Array.from(v) };
    const c = v[0].length;
    if (v.some((q) => !Array.isArray(q) || q.length !== c)) throw new Error(`fastsim: ${id}: '${name}' não é uma matriz retangular`);
    return { r: v.length, c, a: Float64Array.from(v.flat()) };
  }
  throw new Error(`fastsim: ${id}: '${name}' deve ser uma matriz numérica`);
}
/** Valida e normaliza A,B,C,D,x0. D escalar 0 ou vazio = zeros(p×m); escalar não nulo só se p = m = 1; x0 escalar é replicado.
 *  Escalar B/C/A é sempre 1×1 (sem expansão: ambígua com n, m, p); `m` = largura da entrada quando já conhecida. */
function ssParams(p, id, m0) {
  const A = toMat(p.A, 'A', id), B = toMat(p.B, 'B', id), C = toMat(p.C, 'C', id);
  const n = A.r;
  if (!n || A.c !== n) throw new Error(`fastsim: ${id}: A deve ser quadrada n×n (recebido ${A.r}×${A.c})`);
  if (B.r !== n) throw new Error(`fastsim: ${id}: B deve ter n=${n} linhas (recebido ${B.r}×${B.c})`);
  if (C.c !== n) throw new Error(`fastsim: ${id}: C deve ter n=${n} colunas (recebido ${C.r}×${C.c})`);
  const m = B.c, q = C.r;
  if (m0 !== undefined && m0 !== m) throw new Error(`fastsim: ${id}: B tem ${m} colunas mas a entrada tem largura ${m0}`);
  let D = p.D === undefined ? { r: 0, c: 0, a: new Float64Array(0) } : toMat(p.D, 'D', id);
  if (!D.r || (D.r === 1 && D.c === 1 && D.a[0] === 0 && (q !== 1 || m !== 1))) D = { r: q, c: m, a: new Float64Array(q * m) };
  if (D.r !== q || D.c !== m) throw new Error(`fastsim: ${id}: D deve ser p×m = ${q}×${m} (recebido ${D.r}×${D.c}); escalar só vale 0 (zeros) ou com p = m = 1`);
  const x0 = p.x0 === undefined ? new Float64Array(n) : toVec(p.x0);
  let X0;
  if (x0.length === n) X0 = x0; else if (x0.length === 1) X0 = new Float64Array(n).fill(x0[0]);
  else throw new Error(`fastsim: ${id}: x0 deve ter n=${n} elementos (ou ser escalar), recebido ${x0.length}`);
  for (const [nm, M] of [['A', A], ['B', B], ['C', C], ['D', D], ['x0', { a: X0 }]]) if (M.a.some((x) => !Number.isFinite(x))) throw new Error(`fastsim: ${id}: ${nm} contém valor não finito`);
  return { n, m, p: q, A, B, C, D, x0: X0 };
}
/** `ssParams` do `dss`; com `dmethod` (editor: domain = discretized) A, B, C, D são os do sistema CONTÍNUO e são discretizados por Ts (core/discretization.js; x0 vale para a realização discreta). */
function dssParams(p, id, m0) {
  const P = ssParams(p, id, m0);
  if (!p.dmethod) return P;
  const Ts = posFinite(Number(p.Ts), 'Ts', id), m = String(p.dmethod).toLowerCase();
  const wc = p.wc === undefined || p.wc === '' ? undefined : Number(p.wc);
  const d = c2dModel(makeSS(rowsOf(P.A), rowsOf(P.B), rowsOf(P.C), rowsOf(P.D), 0), Ts, m, m === 'prewarp' ? wc : undefined);
  return { ...P, A: toMat(d.A, 'A', id), B: toMat(d.B, 'B', id), C: toMat(d.C, 'C', id), D: toMat(d.D, 'D', id) };
}
const hasFeed = (p, id) => { try { return (p.dmethod ? dssParams(p, id ?? 'dss') : ssParams(p, id ?? 'ss')).D.a.some((x) => x !== 0); } catch { return false; } };
const rowsOf = (M) => Array.from({ length: M.r }, (_, i) => Array.from(M.a.subarray(i * M.c, (i + 1) * M.c)));
/** Estado compartilhado de ss/dss. Sinais complexos: canais re (e=0) e im (e=1) independentes; estado x[e·n + i]. */
function ssState(p, c, Ad, Bd) {
  const P = p.dmethod ? dssParams(p, c.id, c.inW[0]) : ssParams(p, c.id, c.inW[0]);
  const ch = isCx(c.inT?.[0]) ? 2 : 1, n = P.n;
  const s = { n, m: P.m, q: P.p, ch, Ad, Bd, C: P.C.a, D: P.D.a, x: new Float64Array(ch * n), xn: new Float64Array(ch * n), P };
  return s;
}
/** y = C x + D u para o canal e (u/y intercalados em complexo). */
function ssOut(s, u, y) {
  const { n, m, q, ch } = s;
  for (let e = 0; e < ch; e++) {
    for (let i = 0; i < q; i++) {
      let a = 0;
      for (let j = 0; j < n; j++) a += s.C[i * n + j] * s.x[e * n + j];
      for (let j = 0; j < m; j++) a += s.D[i * m + j] * u[ch * j + e];
      y[ch * i + e] = a;
    }
  }
}
/** x⁺ = Ad x + Bd u por canal. */
function ssNext(s, u) {
  const { n, m, ch, Ad, Bd, x, xn } = s;
  for (let e = 0; e < ch; e++) {
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let j = 0; j < n; j++) a += Ad[i * n + j] * x[e * n + j];
      for (let j = 0; j < m; j++) a += Bd[i * m + j] * u[ch * j + e];
      xn[e * n + i] = a;
    }
  }
  x.set(xn);
}
const ssCommon = {
  widths: (p, inW, c) => (inW[0] === undefined ? null : [dssParams(p, c.id, inW[0]).p]),
  defaultWidth: 1,
  types: (p, inT) => [isCx(inT[0]) ? 'complex' : 'real'],
  complex: true,
};
/** ss: x' = A x + B u, y = C x + D u. Discretização ZOH exata com dt da simulação (c2d); matrizes reais ⇒ re e im independentes. */
BLOCKS.ss = {
  ...ssCommon, feedthrough: (p) => hasFeed(p), sampleTime: () => 0, extrap: true,
  init: (p, c) => {
    const P = ssParams(p, c.id, c.inW[0]), n = P.n, m = P.m;
    const d = c2d(rowsOf(P.A), rowsOf(P.B), c.dt);
    const Ad = new Float64Array(n * n), Bd = new Float64Array(n * m);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) Ad[i * n + j] = d.Ad[i][j]; for (let j = 0; j < m; j++) Bd[i * m + j] = d.Bd[i][j]; }
    const s = ssState(p, c, Ad, Bd);
    if (c.variable) s.zoh = variableZoh(rowsOf(P.A), rowsOf(P.B), n, m, c.dt, Ad, Bd);
    for (let e = 0; e < s.ch; e++) s.x.set(P.x0, e * n);
    return s;
  },
  output: (s, ins, outs) => { ssOut(s, ins[0], outs[0]); },
  update: (s, ins, c) => { if (s.zoh) Object.assign(s, s.zoh(c.dt)); ssNext(s, ins[0]); },
};
/** dss: x[k+1] = A x[k] + B u[k], y[k] = C x[k] + D u[k] nos instantes múltiplos de Ts; saída mantida entre amostras. */
BLOCKS.dss = {
  ...ssCommon, feedthrough: (p) => hasFeed(p), sampleTime: (p) => Number(p.Ts),
  init: (p, c) => {
    const P = dssParams(p, c.id, c.inW[0]);
    const s = ssState(p, c, Float64Array.from(P.A.a), Float64Array.from(P.B.a));
    for (let e = 0; e < s.ch; e++) s.x.set(P.x0, e * P.n);
    s.hold = new Float64Array(s.ch * s.q); Object.assign(s, schedule(p, c.dt, c.id, c.clock));
    return s;
  },
  output: (s, ins, outs, c) => { if (hit(s, c.k)) ssOut(s, ins[0], s.hold); outs[0].set(s.hold); },
  update: (s, ins, c) => { if (hit(s, c.k)) ssNext(s, ins[0]); },
};
/**
 * zpk e rpk: função de transferência em série (zeros, polos, ganho) ou em paralelo (resíduos, polos, termo direto), simulada **sem expandir polinômios**:
 * seções de 1ª e 2ª ordem (core/tf-sections.js) combinadas num único espaço de estados (cascata ou soma) que reaproveita `ss` / `dss`.
 *  - sem `Ts` (ou Ts = 0): contínuo, ZOH exato com o dt da simulação (como `ss`);
 *  - `Ts` > 0 com `dmethod`: o modelo contínuo discretizado por Ts (tustin, zoh, euler ou prewarp; `matched` não, pois exigiria polinômios);
 *  - `Ts` > 0 sem `dmethod`: o modelo já em z (rpk usa a forma de `residuez`: r/(1 − p z⁻¹)).
 * Pares complexos: linhas [re im] de `zc`, `pc` (e `rc`); sem sinais complexos na entrada.
 */
/** Vetor de raízes / resíduos de um parâmetro: reais (number | matriz) ou complexos ({re, im} do Scripts) -> lista de números ou de [re, im]. */
const clist = (v) => {
  if (v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) && v.re !== undefined) {
    const re = Array.from(toVec(v.re)), im = Array.from(toVec(v.im ?? 0));
    return re.map((x, i) => [x, im[im.length === 1 ? 0 : i] ?? 0]);
  }
  return row(v ?? []);
};
const sectionsSS = (kind) => (p, id, warn) => {
  const spec = { z: clist(p.z), zc: row(p.zc ?? []), p: clist(p.p), pc: row(p.pc ?? []), k: scalar(p.k ?? 1, 'k', id), r: clist(p.r), rc: row(p.rc ?? []), d: scalar(p.d ?? 0, 'd', id) };
  const Ts = Number(p.Ts ?? 0);
  if (String(p.dmethod ?? '').toLowerCase() === 'matched') throw new Error(`fastsim: ${id}: o método matched não vale em ${kind} (exigiria polinômios); use tustin, zoh, euler ou prewarp`);
  const sys = kind === 'zpk' ? zpkToSS(spec, warn) : parallelToSS(spec, Ts > 0 && !p.dmethod ? 'z' : 's', warn);
  return { A: sys.A, B: sys.B, C: sys.C, D: sys.D, x0: 0, Ts: p.Ts, offset: p.offset, dmethod: p.dmethod, wc: p.wc };
};
function sectionBlock(kind) {
  const conv = sectionsSS(kind), sampled = (p) => Number(p.Ts ?? 0) > 0, base = (p) => (sampled(p) ? BLOCKS.dss : BLOCKS.ss);
  const wrap = (fn) => (p, ...rest) => { try { return fn(p, ...rest); } catch (e) { throw e instanceof RangeError ? new Error(`fastsim: ${kind}: ${e.message}`) : e; } };
  return {
    feedthrough: wrap((p) => base(p).feedthrough(conv(p, kind))),
    sampleTime: (p) => (sampled(p) ? Number(p.Ts) : 0), extrap: true,
    widths: wrap((p, inW, c) => base(p).widths(conv(p, c.id), inW, c)),
    defaultWidth: 1,
    types: () => ['real'],
    init: wrap((p, c) => { const s = base(p).init(conv(p, c.id, (m) => c.warn?.(`${c.id}: ${m}`)), c); s.sampled = sampled(p); return s; }),
    output: (s, ins, outs, c) => (s.sampled ? BLOCKS.dss : BLOCKS.ss).output(s, ins, outs, c),
    update: (s, ins, c) => (s.sampled ? BLOCKS.dss : BLOCKS.ss).update(s, ins, c),
  };
}
BLOCKS.zpk = sectionBlock('zpk');
BLOCKS.rpk = sectionBlock('rpk');
/**
 * filter e dfilter (componente Filtros: LPF, HPF, BPF, BSF; docs/FAST-SIM.md, "Filtros"). A matemática está em core/filters.js; o motor só a executa.
 *  - `filter` (contínuo): espaço de estados da seção de 1ª/2ª ordem, discretizado exatamente (ZOH) com o dt da simulação, como o `ss`.
 *  - `dfilter` (amostrado, Ts > 0): os coeficientes b, a (core/filters.js, `dmethod`, padrão prewarp em fc) numa forma transposta II, como o `dtf`.
 * Limites `lower`/`upper` (escalares, padrão ∓inf): a saída é sempre limitada. No LPF o limite também age no estado (a saída é um estado no contínuo e a saída
 * saturada realimenta a recursão no discreto), que é o anti-windup por saturação do integrador; nos demais tipos só a saída é limitada.
 * Pausa (`h`, só no LPF; nível, ≠ 0 pausa): o estado fica congelado e a saída segurada; age pelo estado, sem passagem direta (um passo depois).
 * Real e SISO por elemento: entrada vetorial = um filtro por elemento (mesma pausa e mesmos limites). Sem sinal complexo.
 */
const filterSpec = (p, id) => {
  const spec = { kind: String(p.kind ?? 'lpf').toLowerCase(), order: Number(p.order ?? 1), poles: p.pole === undefined || p.pole === '' ? undefined : String(p.pole).toLowerCase() };
  for (const k of ['fc', 'zeta', 'f0', 'f1', 'f2', 'zetaP', 'zetaZ']) if (p[k] !== undefined && p[k] !== '') spec[k] = scalar(p[k], k, id);
  // the editor keeps two damping fields (lpf / hpf: `zeta`; band filters: `zetaB`), the core one: `zeta`
  if ((spec.kind === 'bpf' || spec.kind === 'bsf') && p.zetaB !== undefined && p.zetaB !== '') spec.zeta = scalar(p.zetaB, 'zetaB', id);
  return spec;
};
const filterLimits = (p, id) => {
  const lo = scalar(p.lower ?? -Infinity, 'lower', id), hi = scalar(p.upper ?? Infinity, 'upper', id);
  if (!(lo < hi)) throw new Error(`fastsim: ${id}: o filtro exige lower < upper (${lo} >= ${hi})`);
  return { lo, hi };
};
const filterPaused = (ins) => !!ins[1] && ins[1][0] !== 0 && !Number.isNaN(ins[1][0]);
const filterErr = (id, fn) => { try { return fn(); } catch (e) { throw e instanceof RangeError ? new Error(`fastsim: ${id}: ${e.message}`) : e; } };
const filterCommon = {
  defaultWidth: 1,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  types: () => ['real'],
  feedIns: () => [0],
};
BLOCKS.filter = {
  ...filterCommon,
  feedthrough: (p) => filterErr('filter', () => filterSS(filterSpec(p, 'filter')).D[0][0] !== 0), sampleTime: () => 0, extrap: true,
  init: (p, c) => filterErr(c.id, () => {
    const spec = filterSpec(p, c.id), sys = filterSS(spec), { lo, hi } = filterLimits(p, c.id), n = sys.A.length, w = sigLength(c.inW[0], c.inT?.[0]);
    const d = c2d(sys.A, sys.B, c.dt), Ad = new Float64Array(n * n), Bd = new Float64Array(n);
    for (let i = 0; i < n; i++) { Bd[i] = d.Bd[i][0]; for (let j = 0; j < n; j++) Ad[i * n + j] = d.Ad[i][j]; }
    const s = { n, w, Ad, Bd, C: Float64Array.from(sys.C[0]), D: sys.D[0][0], x: new Float64Array(n * w), xn: new Float64Array(n * w), lo, hi, stateLimit: spec.kind === 'lpf' };
    if (c.variable) s.zoh = variableZoh(sys.A, sys.B, n, 1, c.dt, Ad, Bd);
    return s;
  }),
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      let a = s.D * u[u.length === 1 ? 0 : e];
      for (let i = 0; i < n; i++) a += s.C[i] * s.x[e * n + i];
      y[e] = a < s.lo ? s.lo : a > s.hi ? s.hi : a;
    }
  },
  update: (s, ins, c) => {
    if (c?.dry || filterPaused(ins)) return;
    if (s.zoh) Object.assign(s, s.zoh(c.dt));
    const u = ins[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      const ue = u[u.length === 1 ? 0 : e];
      for (let i = 0; i < n; i++) {
        let a = s.Bd[i] * ue;
        for (let j = 0; j < n; j++) a += s.Ad[i * n + j] * s.x[e * n + j];
        s.xn[e * n + i] = a;
      }
    }
    s.x.set(s.xn);
    if (s.stateLimit) {   // LPF: y = x1; saturated state, and the derivative (x2) is cancelled when it pushes further out
      for (let e = 0; e < s.w; e++) {
        const k = e * n;
        if (s.x[k] > s.hi) { s.x[k] = s.hi; if (n > 1 && s.x[k + 1] > 0) s.x[k + 1] = 0; }
        else if (s.x[k] < s.lo) { s.x[k] = s.lo; if (n > 1 && s.x[k + 1] < 0) s.x[k + 1] = 0; }
      }
    }
  },
};
BLOCKS.dfilter = {
  ...filterCommon,
  feedthrough: (p) => filterErr('dfilter', () => filterCoefficients(filterSpec(p, 'dfilter'), posFinite(Number(p.Ts), 'Ts', 'dfilter'), String(p.dmethod || 'prewarp').toLowerCase()).b[0] !== 0),
  sampleTime: (p) => Number(p.Ts),
  init: (p, c) => filterErr(c.id, () => {
    const spec = filterSpec(p, c.id), { lo, hi } = filterLimits(p, c.id), Ts = posFinite(Number(p.Ts), 'Ts', c.id);
    const { b, a } = filterCoefficients(spec, Ts, String(p.dmethod || 'prewarp').toLowerCase()), n = a.length - 1, w = sigLength(c.inW[0], c.inT?.[0]);
    return { n, w, b: Float64Array.from(b), a: Float64Array.from(a), z: new Float64Array(n * w), hold: new Float64Array(w), yv: new Float64Array(w), lo, hi, feed: spec.kind === 'lpf', gate: false, run: true, ...schedule(p, c.dt, c.id, c.clock) };
  }),
  // forma transposta II: y = b0 u + z0; z_i = b_{i+1} u + z_{i+1} − a_{i+1} y. No LPF, y é o valor saturado (a saída saturada realimenta a recursão).
  output: (s, ins, outs, c) => {
    if (hit(s, c.k)) {
      s.run = !s.gate;   // a pausa lida na amostra anterior vale a partir desta
      if (s.run) {
        const u = ins[0];
        for (let e = 0; e < s.w; e++) {
          const y = s.b[0] * u[u.length === 1 ? 0 : e] + (s.n ? s.z[e * s.n] : 0);
          s.yv[e] = y; s.hold[e] = y < s.lo ? s.lo : y > s.hi ? s.hi : y;
        }
      }
    }
    outs[0].set(s.hold);
  },
  update: (s, ins, c) => {
    if (!hit(s, c.k) || c?.dry) return;
    const paused = filterPaused(ins), run = s.run;
    s.gate = paused;
    if (!run || !s.n) return;
    const u = ins[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      const y = s.feed ? s.hold[e] : s.yv[e], z = e * n, ue = u[u.length === 1 ? 0 : e];
      for (let i = 0; i < n; i++) s.z[z + i] = s.b[i + 1] * ue + (i + 1 < n ? s.z[z + i + 1] : 0) - s.a[i + 1] * y;
    }
  },
};
/**
 * pid (componente Controlador PI / PID; docs/FAST-SIM.md, "Controlador PI / PID"; matemática em core/pid.js): forma paralela Kp + Ki/s + Kd·s/(Tf·s+1) com saturador de saída
 * e anti-windup embutidos. `Ts` ausente ou 0: contínuo (integrador de Euler e filtro por ZOH exato, com o dt do simulador); `Ts` > 0: amostrado. Com `dmethod` (tustin | prewarp em `wc`) é o controlador contínuo discretizado; sem `dmethod` é o domínio discreto, com ganhos POR AMOSTRA
 * (I = Ki/(1 − z⁻¹), D = Kd·(1 − z⁻¹)/(1 − pf·z⁻¹), Kb e `aw` por amostra, sem Ts nem Tustin) e num/den já em z.
 * Entrada: `entry` = gains (Kp, Ki, Kd, Tf) | tf (num, den: o bloco acha os ganhos pelas frações parciais). Entradas: e (erro), ou r e m com `derivOn` = measurement (derivativo sobre −m);
 * depois `aw` (se `awin`) e `h` (se `hold`).
 * Anti-windup `awmode`: none | clamp (estado do integrador em [ilower, iupper], padrão os limites de saída) | backcalc (Kb·(usat − u) na entrada do integrador) | conditional
 * (o integrador pausa quando sign(u − usat) = sign(Ki·e)). `aw` é subtraído na entrada do integrador (somado ao termo do back-calculation). `h` ≠ 0 congela os estados e segura a saída.
 * As correções e o hold agem pelo estado (sem passagem direta, o hold vale a partir da amostra seguinte).
 */
const pidFlag = (v) => v === true || v === 'true' || v === 1;
const pidOpt = (p, k, id) => (p[k] === undefined || p[k] === '' ? undefined : scalar(p[k], k, id));
const PID_AW = Object.freeze(['none', 'clamp', 'backcalc', 'conditional']);
/** Plano do bloco: ganhos, coeficientes (um passo fixo ou o contínuo por dt) e demais opções. */
function pidPlan(p, id, warn) {
  return pidErr(id, () => {
    const kind = String(p.kind ?? 'pid').toLowerCase() === 'pi' ? 'pi' : 'pid', entry = String(p.entry ?? 'gains').toLowerCase();
    const Ts = Number(p.Ts ?? 0), sampled = Ts > 0, meas = String(p.derivOn ?? 'error').toLowerCase() === 'measurement' && String(p.entry ?? 'gains').toLowerCase() !== 'tf', method = String(p.dmethod ?? '').toLowerCase();
    const awmode = String(p.awmode ?? 'none').toLowerCase();
    if (!PID_AW.includes(awmode)) throw new PidError(`awmode inválido: ${awmode} (use ${PID_AW.join(', ')})`);
    if (entry !== 'gains' && entry !== 'tf') throw new PidError(`entry inválido: ${entry} (use gains ou tf)`);
    let gains = null, zco = null;
    const discrete = sampled && !method;   // domínio discreto: ganhos por amostra (I = Ki/(1 − z⁻¹), D = Kd(1 − z⁻¹)/(1 − p·z⁻¹)) ou num/den em z
    if (entry === 'tf') {
      const num = row(p.num ?? [1]), den = row(p.den ?? [1, 0]);
      if (discrete) { zco = zTfCoefficients(num, den, kind); gains = discreteGains(zco); }
      else gains = tfToGains(num, den, kind);
    } else if (discrete) {
      gains = { Kp: scalar(p.Kp ?? 1, 'Kp', id), Ki: scalar(p.Ki ?? 0, 'Ki', id), Kd: 0, p: 0 };
      if (kind === 'pid') { gains.Kd = scalar(p.Kd ?? 0, 'Kd', id); gains.p = scalar(p.pf ?? 0.5, 'pf', id); }
      if (![gains.Kp, gains.Ki, gains.Kd].every(Number.isFinite)) throw new PidError('os ganhos devem ser finitos');
      zco = discreteCoefficients(gains);
    } else {
      gains = { Kp: scalar(p.Kp ?? 1, 'Kp', id), Ki: scalar(p.Ki ?? 0, 'Ki', id), Kd: 0, Tf: 0 };
      if (kind === 'pid') {
        gains.Kd = scalar(p.Kd ?? 0, 'Kd', id);
        const Tf = pidOpt(p, 'Tf', id);
        gains.Tf = Tf !== undefined ? Tf : gains.Kp > 0 ? gains.Kd / (10 * gains.Kp) : 0;   // padrão Tf = Kd/(Kp·N), N = 10
      }
      if (![gains.Kp, gains.Ki, gains.Kd, gains.Tf].every(Number.isFinite) || gains.Tf < 0) throw new PidError('os ganhos devem ser finitos e Tf ≥ 0');
    }
    let co = zco, wc, k;
    if (!co && sampled) {   // discretizado: o controlador contínuo por Tustin ou prewarp
      const m = method;
      if (m !== 'tustin' && m !== 'prewarp') throw new PidError(`método de discretização inválido: ${m} (use tustin ou prewarp)`);
      if (m === 'prewarp') {
        wc = pidOpt(p, 'wc', id) ?? defaultPrewarpFrequency(gains) ?? undefined;
        if (wc === undefined) { warn?.(`${id}: pre-warp sem ωc e sem zeros complexos: usando Tustin`); }
      }
      co = tustinCoefficients(gains, Ts, wc === undefined ? 'tustin' : 'prewarp', wc);
    }
    const lo = scalar(p.lower ?? -Infinity, 'lower', id), hi = scalar(p.upper ?? Infinity, 'upper', id);
    if (!(lo < hi)) throw new PidError(`o controlador exige lower < upper (${lo} >= ${hi})`);
    let ilo = scalar(p.ilower ?? -Infinity, 'ilower', id), ihi = scalar(p.iupper ?? Infinity, 'iupper', id);
    if (!Number.isFinite(ilo) && !Number.isFinite(ihi)) { ilo = lo; ihi = hi; }
    if (!(ilo < ihi)) throw new PidError(`o integrador exige ilower < iupper (${ilo} >= ${ihi})`);
    let Kb = pidOpt(p, 'Kb', id);
    if (Kb === undefined) Kb = gains ? defaultBackCalcGain(gains, kind) : 1;
    if (!(Kb >= 0) || !Number.isFinite(Kb)) throw new PidError('Kb deve ser finito e ≥ 0');
    const nIn = meas ? 2 : 1, awin = pidFlag(p.awin), hold = pidFlag(p.hold);
    return { kind, sampled, Ts, gains, co, meas, awmode, lo, hi, ilo, ihi, Kb, awIdx: awin ? nIn : -1, hIdx: hold ? nIn + (awin ? 1 : 0) : -1, x0: scalar(p.x0 ?? 0, 'x0', id) };
  });
}
const pidErr = (id, fn) => { try { return fn(); } catch (e) { throw e instanceof RangeError ? new Error(`fastsim: ${id}: ${e.message}`) : e; } };
BLOCKS.pid = {
  feedIns: (p) => (String(p.derivOn ?? 'error').toLowerCase() === 'measurement' && String(p.entry ?? 'gains').toLowerCase() !== 'tf' ? [0, 1] : [0]),
  feedthrough: (p) => {
    // a saída depende da entrada do mesmo passo? Em num/den em z a constante total fica repartida (kp, i0, dd) e pode se cancelar: só vale a soma
    const q = pidPlan(p, 'pid'), co = q.co ?? continuousCoefficients(q.gains, 1);
    // com o integrador limitado (clamp com limite finito) a parcela i0·e passa pelo limite e não cancela mais as outras: cada parcela conta
    if (q.awmode === 'clamp' && (Number.isFinite(q.ilo) || Number.isFinite(q.ihi))) return co.kp !== 0 || co.dd !== 0 || co.i0 !== 0;
    if (q.meas) return co.kp + co.i0 !== 0 || co.dd !== 0;
    return Math.abs(co.kp + co.i0 + co.dd) > 1e-12 * (Math.abs(co.kp) + Math.abs(co.i0) + Math.abs(co.dd));
  },
  sampleTime: (p) => { const Ts = Number(p.Ts ?? 0); return Ts > 0 ? Ts : 0; }, extrap: true,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  types: () => ['real'],
  init: (p, c) => {
    const q = pidPlan(p, c.id, (m) => c.warn?.(m)), w = sigLength(c.inW[0], c.inT?.[0]);
    const s = { q, w, co: q.co ?? pidErr(c.id, () => continuousCoefficients(q.gains, c.dt)), dt: c.dt, s: new Float64Array(w).fill(q.x0), v: new Float64Array(w), e: new Float64Array(w), ed: new Float64Array(w), ex: new Float64Array(w), hold: new Float64Array(w), gate: false, run: true, ...(q.sampled ? schedule(p, c.dt, c.id, c.clock) : { step: 1, k0: 0 }) };
    s.due = (k) => (q.sampled ? hit(s, k) : true);
    return s;
  },
  output: (s, ins, outs, c) => {
    if (s.due(c.k)) {
      s.run = !s.gate;   // o hold lido na amostra anterior vale a partir desta
      if (s.run) {
        const { q, co } = s, a = ins[0], m = q.meas ? ins[1] : null, clampI = q.awmode === 'clamp';
        for (let i = 0; i < s.w; i++) {
          const x = a[a.length === 1 ? 0 : i], mm = m ? m[m.length === 1 ? 0 : i] : 0, e = m ? x - mm : x, ed = m ? -mm : x;
          let I = s.s[i] + co.i0 * e;
          if (clampI) I = I < q.ilo ? q.ilo : I > q.ihi ? q.ihi : I;
          const u = co.kp * e + co.dd * ed + I + s.v[i], y = u < q.lo ? q.lo : u > q.hi ? q.hi : u;
          s.e[i] = e; s.ed[i] = ed; s.ex[i] = y - u; s.hold[i] = y;
        }
      }
    }
    outs[0].set(s.hold);
  },
  update: (s, ins, c) => {
    if (c?.dry || !s.due(c.k)) return;
    const { q } = s, h = q.hIdx >= 0 ? ins[q.hIdx] : null;
    const run = s.run;
    s.gate = !!h && h[0] !== 0 && !Number.isNaN(h[0]);
    if (!run) return;
    let co = s.co;
    if (!q.sampled && c.variable && c.dt !== s.dt) { co = pidErr('pid', () => continuousCoefficients(q.gains, c.dt)); s.co = co; s.dt = c.dt; }
    const aw = q.awIdx >= 0 ? ins[q.awIdx] : null, a = ins[0], m = q.meas ? ins[1] : null;
    for (let i = 0; i < s.w; i++) {
      // as entradas do passo são as de agora (sem passagem direta o `output` pode ter rodado antes da fonte do erro): e e ed vêm de `ins`; ex (usat − u) é o do
      // `output`, que só depende de e quando há passagem direta, caso em que as entradas já eram as de agora
      const xin = a[a.length === 1 ? 0 : i], mm = m ? m[m.length === 1 ? 0 : i] : 0, e = m ? xin - mm : xin, ed = m ? -mm : xin, ex = s.ex[i];
      let corr = aw ? -aw[aw.length === 1 ? 0 : i] : 0;
      if (q.awmode === 'backcalc') corr += q.Kb * ex;
      let x = s.s[i];
      const stop = q.awmode === 'conditional' && ex !== 0 && Math.sign(ex) === -Math.sign(co.i1 * e);   // excesso u − usat = −ex
      if (!stop) x += co.i1 * e + co.wT * corr;
      if (q.awmode === 'clamp') x = x < q.ilo ? q.ilo : x > q.ihi ? q.ihi : x;
      s.s[i] = x;
      s.v[i] = co.p * s.v[i] + co.r2 * ed;
    }
  },
};
BLOCKS.zoh = {
  feedthrough: () => true, sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  types: (p, inT) => [inT[0]], complex: true,
  init: (p, c) => ({ hold: new Float64Array(sigLength(c.inW[0], c.inT?.[0])), ...schedule(p, c.dt, c.id, c.clock) }),
  output: (s, ins, outs, c) => { if (hit(s, c.k)) s.hold.set(ins[0]); outs[0].set(s.hold); },
};
/**
 * sampler (amostrador): transforma o sinal de entrada em sinal discreto de período Ts (amostras em offset + n·Ts). É sobretudo um elemento de
 * desenho da interface contínuo→discreto ou entre taxas (sem eventos, Ts múltiplo inteiro do Ts da entrada discreta, model.js assignRates): diferente do `zoh`,
 * a saída é discreta (gravada e desenhada como pontos). Só `Ts` é parâmetro; modelos antigos com `fs`, `ws` ou `show` são aceitos e esses
 * campos são ignorados (fs = 1/Ts e ωs = 2π/Ts são apenas leitura no desenho).
 */
BLOCKS.sampler = {
  feedthrough: () => true, sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  types: (p, inT) => [inT[0]], complex: true,
  init: (p, c) => {
    return { hold: new Float64Array(sigLength(c.inW[0], c.inT?.[0])), ...schedule(p, c.dt, c.id, c.clock) };
  },
  output: (s, ins, outs, c) => { if (hit(s, c.k)) s.hold.set(ins[0]); outs[0].set(s.hold); },
};
BLOCKS.delay = {
  feedthrough: () => false, sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => { const n = toVec(p.x0 ?? 0).length; return n > 1 ? [n] : inW[0] === undefined ? null : [inW[0]]; },
  defaultWidth: 1,
  types: (p, inT) => [inT[0]], complex: true,
  init: (p, c) => {
    const w = c.outW[0], x0 = toVec(p.x0 ?? 0), cx = isCx(c.outT?.[0]), n = sigLength(w, c.outT?.[0]);
    const s = { mem: new Float64Array(n), cur: new Float64Array(n), ...schedule(p, c.dt, c.id, c.clock) };
    for (let i = 0; i < w; i++) s.mem[cx ? 2 * i : i] = s.cur[cx ? 2 * i : i] = x0[x0.length === 1 ? 0 : i];
    return s;
  },
  output: (s, ins, outs, c) => { if (hit(s, c.k)) s.cur.set(s.mem); outs[0].set(s.cur); },
  update: (s, ins, c) => { if (hit(s, c.k)) s.mem.set(ins[0]); },
};

/**
 * delayn: atraso de N amostras, z^-N (N inteiro ≥ 1, campo `N`; `N = 1` é o `delay`). Mesma agenda de `delay` (Ts, offset). Em cada instante de amostragem a saída é a
 * entrada de N amostras antes (as N primeiras saídas são `x0`) e a entrada atual entra na fila circular de N posições. Vetores e complexos como no `delay`.
 */
BLOCKS.delayn = {
  feedthrough: () => false, sampleTime: (p) => Number(p.Ts),
  widths: BLOCKS.delay.widths, defaultWidth: 1,
  types: (p, inT) => [inT[0]], complex: true,
  init: (p, c) => {
    const N = scalar(p.N ?? 1, 'N', c.id);
    if (!Number.isInteger(N) || N < 1) throw new Error(`fastsim: ${c.id}: N deve ser inteiro ≥ 1 (recebido ${N})`);
    const w = c.outW[0], x0 = toVec(p.x0 ?? 0), cx = isCx(c.outT?.[0]), n = sigLength(w, c.outT?.[0]);
    const s = { N, n, head: 0, ring: new Float64Array(N * n), cur: new Float64Array(n), ...schedule(p, c.dt, c.id, c.clock) };
    for (let i = 0; i < w; i++) { const v = x0[x0.length === 1 ? 0 : i]; for (let j = 0; j < N; j++) s.ring[j * n + (cx ? 2 * i : i)] = v; s.cur[cx ? 2 * i : i] = v; }
    return s;
  },
  output: (s, ins, outs, c) => { if (hit(s, c.k)) s.cur.set(s.ring.subarray(s.head * s.n, (s.head + 1) * s.n)); outs[0].set(s.cur); },
  update: (s, ins, c) => { if (hit(s, c.k)) { s.ring.set(ins[0], s.head * s.n); s.head = (s.head + 1) % s.N; } },
};

/**
 * circbuf (buffer circular): entrada escalar, saída vetorial de `size` (B ≥ 1) elementos com as B últimas amostras, NA ORDEM MAIS RECENTE PRIMEIRO:
 * y[0] = u[n] (a amostra atual), y[1] = u[n−1], …, y[B−1] = u[n−B+1]. Em cada instante de amostragem (Ts, offset, como `delay`) a amostra atual entra na fila circular
 * de B posições e a saída é atualizada; entre amostras a saída fica segura. Antes de haver B amostras as posições vazias valem `x0` (0). Tem passagem direta (a saída
 * inclui a amostra do mesmo instante), como `zoh` e `sampler`. Sinal real escalar.
 */
const bufferSize = (p, id) => {
  const B = scalar(p.size ?? 8, 'size', id);
  if (!Number.isInteger(B) || B < 1) throw new Error(`fastsim: ${id}: size (tamanho do buffer) deve ser inteiro ≥ 1 (recebido ${B})`);
  return B;
};
BLOCKS.circbuf = {
  feedthrough: () => true, sampleTime: (p) => Number(p.Ts),
  widths: (p, inW, w) => [bufferSize(p, w?.id ?? 'circbuf')], defaultWidth: 1,
  types: () => ['real'],
  init: (p, c) => {
    const B = bufferSize(p, c.id), x0 = scalar(p.x0 ?? 0, 'x0', c.id);
    return { B, head: 0, ring: new Float64Array(B).fill(x0), hold: new Float64Array(B).fill(x0), ...schedule(p, c.dt, c.id, c.clock) };
  },
  output: (s, ins, outs, c) => {
    if (hit(s, c.k)) {
      s.hold[0] = ins[0][0];
      for (let j = 1; j < s.B; j++) s.hold[j] = s.ring[(s.head - j + s.B) % s.B];   // ring[head - 1] = u[n-1]
    }
    outs[0].set(s.hold);
  },
  update: (s, ins, c) => { if (hit(s, c.k)) { s.ring[s.head] = ins[0][0]; s.head = (s.head + 1) % s.B; } },
};

/**
 * Medidas com período de amostragem (rms_mean, power_meter, power_split, harmonic_meter, pll; docs/FAST-SIM.md, "Medidas elétricas"): com `Ts` = 0 (padrão) o bloco
 * lê a entrada a cada passo da simulação, como antes; com `Ts` > 0 lê só nos instantes offset + n·Ts (como o cálculo num processador digital) e segura a leitura
 * entre eles: as mesmas contas, agora sobre as amostras (integrais trapezoidais entre amostras, janelas pelos mesmos instantes, PLL integrada com passo Ts).
 * Os avisos de passo grande e os tamanhos de buffer passam a usar Ts no lugar de dt. Ts = -1 herda o período (inherit-ts.js), resolvido antes de chegar aqui.
 */
function sampledMeasure(B, own = () => false) {
  const { init, update } = B;
  return {
    ...B,
    sampleTime: (p) => Number(p.Ts ?? 0) || 0,
    init: (p, c) => {
      const Ts = Number(p.Ts ?? 0) || 0;
      if (!(Ts > 0) || own(p)) return init(p, c);   // `own`: the block samples by itself (rms_mean fullcycle / halfcycle)
      const sched = schedule(p, c.dt, c.id, c.clock);
      const s = init(p, { ...c, dt: Ts, variable: false });
      s.sched = sched; s.Ts = Ts;
      return s;
    },
    update: (s, ins, c) => {
      if (!s.sched) return update(s, ins, c);
      if (c.dry || !hit(s.sched, c.k)) return undefined;
      return update(s, ins, { ...c, dt: s.Ts, variable: false });
    },
  };
}

/**
 * rms_mean (valor eficaz / média): entrada escalar `u`, saídas `rms` e `mean` (`outputs` = both | rms | mean escolhe quais têm pino), segundo o método `method` (docs/FAST-SIM.md, "Medidas elétricas"):
 *  - window (padrão): janela sem sobreposição de 200 ms (10 ciclos em 50 Hz, 12 em 60 Hz; `core/spectrum.js` measurementWindow) ou de `window` segundos (0 = automático);
 *    a leitura é atualizada ao fim de cada janela e mantida entre elas. Na primeira janela a saída mostra o valor parcial (inclui o transitório).
 *  - fullcycle: média móvel sobre o último ciclo (T = 1/f1) num buffer circular; atualiza a cada passo, atraso de um ciclo.
 *  - halfcycle: o mesmo sobre meio ciclo; só vale sem componente DC e com simetria de meia onda (com DC ou harmônicos pares a leitura sai errada, sem erro).
 *    Nos dois, `Ts` > 0 (com `offset`) amostra u a cada Ts, como um medidor digital: o buffer guarda N = round(T/Ts) amostras, mean = Σu/N e rms = √(Σu²/N)
 *    (soma retangular, exata para senoides com N ≥ 3 amostras por ciclo inteiro), e a saída fica segura entre as amostras; T/Ts não inteiro gera aviso.
 *    Ts = 0 (padrão) integra a cada passo da simulação.
 *  - lowpass: rms = √LP(u²), mean = LP(u), com filtro passa-baixa de 1ª ou 2ª ordem (2 estágios iguais) de constante de tempo `tau`; não precisa de f1.
 * As integrais são trapezoidais entre as amostras, com passo variável permitido. A saída reflete as amostras até o passo anterior (sem passagem direta).
 */
const RMS_METHODS = ['window', 'fullcycle', 'halfcycle', 'lowpass'];
const MAX_RMS_SEGMENTS = 5e6;
/** Fila circular de segmentos (duração, ∫u, ∫u²) com somas móveis; cresce se o passo for variável. */
class SegmentRing {
  constructor(cap) { this.cap = Math.max(8, cap); this.h = new Float64Array(this.cap); this.a = new Float64Array(this.cap); this.b = new Float64Array(this.cap); this.head = 0; this.n = 0; this.H = 0; this.A = 0; this.B = 0; }
  push(h, a, b, id) {
    if (this.n === this.cap) {
      if (this.cap * 2 > MAX_RMS_SEGMENTS) throw new Error(`fastsim: ${id}: buffer do valor eficaz grande demais; aumente o passo ou use outro método`);
      const cap = this.cap * 2, H = new Float64Array(cap), A = new Float64Array(cap), B = new Float64Array(cap);
      for (let i = 0; i < this.n; i++) { const j = (this.head + i) % this.cap; H[i] = this.h[j]; A[i] = this.a[j]; B[i] = this.b[j]; }
      this.h = H; this.a = A; this.b = B; this.head = 0; this.cap = cap;
    }
    const j = (this.head + this.n) % this.cap; this.h[j] = h; this.a[j] = a; this.b[j] = b; this.n++; this.H += h; this.A += a; this.B += b;
  }
  /** Remove os segmentos mais antigos enquanto o restante ainda cobre `span`. */
  trim(span) {
    while (this.n > 1 && this.H - this.h[this.head] >= span * (1 - 1e-9)) {
      this.H -= this.h[this.head]; this.A -= this.a[this.head]; this.B -= this.b[this.head];
      this.head = (this.head + 1) % this.cap; this.n--;
    }
  }
}
const RMS_BUFFERED = ['fullcycle', 'halfcycle'];
const rmsTs = (p) => (RMS_BUFFERED.includes(String(p.method ?? 'window').toLowerCase()) ? Number(p.Ts ?? 0) || 0 : 0);
// fullcycle / halfcycle sampled (Ts > 0): their own discrete moving average of N = T/Ts samples (rmsTs, below); window and lowpass: sampledMeasure
BLOCKS.rms_mean = sampledMeasure({
  feedthrough: () => false,
  widths: (p) => rmsMeanOutputs(p).map(() => 1), defaultWidth: 1,
  types: (p) => rmsMeanOutputs(p).map(() => 'real'),
  init: (p, c) => {
    const method = String(p.method ?? 'window').toLowerCase();
    if (!RMS_METHODS.includes(method)) throw new Error(`fastsim: ${c.id}: método inválido '${p.method}' (use ${RMS_METHODS.join(', ')})`);
    if (c.inW?.[0] > 1) throw new Error(`fastsim: ${c.id}: a entrada deve ser escalar`);
    const s = { method, id: c.id, dt: c.dt, tPrev: NaN, xPrev: 0, rms: 0, mean: 0, k: 0, outs: rmsMeanOutputs(p) };
    if (method === 'lowpass') {
      s.tau = posFinite(scalar(p.tau ?? 0.05, 'tau', c.id), 'tau', c.id);
      s.order = Number(p.order ?? 1) === 2 ? 2 : 1;
      s.m1 = [0, 0]; s.m2 = [0, 0];   // estágios do filtro de u e de u²
      return s;
    }
    const f1 = posFinite(scalar(p.f1 ?? 60, 'f1', c.id), 'f1', c.id);
    let T = 1 / f1;
    if (method === 'window') {
      const w = scalar(p.window ?? 0, 'window', c.id);   // 0 = automático (200 ms / 10-12 ciclos)
      const secs = w === 0 ? undefined : posFinite(w, 'window', c.id);
      s.W = measurementWindow(f1, secs === undefined ? {} : { seconds: secs }).seconds;
      if (secs !== undefined && !measurementWindow(f1, { seconds: secs }).integer) c.warn?.(`${c.id}: a janela de ${secs} s não contém um número inteiro de ciclos de ${f1} Hz; a leitura oscila`);
      if (Number.isFinite(c.tStop) && c.tStop < s.W) c.warn?.(`${c.id}: a simulação (${c.tStop} s) é mais curta que a janela de ${s.W} s; a leitura mostra só o valor parcial, com o transitório`);
      s.cnt = 0; s.i1 = 0; s.i2 = 0; s.cov = 0;
      return s;
    }
    if (method === 'halfcycle') T /= 2;
    s.T = T;
    const Ts = rmsTs(p);
    if (Ts !== 0) {   // amostrado: média móvel discreta de N amostras
      posFinite(Ts, 'Ts', c.id);
      const N = Math.max(1, Math.round(T / Ts));
      if (Math.abs(N * Ts - T) > 1e-6 * T) c.warn?.(`${c.id}: a janela de ${T} s não é múltiplo inteiro de Ts = ${Ts} s; usando N = ${N} amostras (${N * Ts} s) e a leitura oscila`);
      if (N < 3) c.warn?.(`${c.id}: só ${N} amostra(s) por janela; use Ts menor`);
      Object.assign(s, { sampled: true, N, buf: new Float64Array(N), head: 0, filled: 0, s1: 0, s2: 0, ...schedule(p, c.dt, c.id, c.clock) });
      return s;
    }
    if (Number.isFinite(c.tStop) && c.tStop < T) c.warn?.(`${c.id}: a simulação (${c.tStop} s) é mais curta que a janela de ${T} s; a leitura mostra só o valor parcial`);
    if (!c.variable && T / c.dt < 2) c.warn?.(`${c.id}: passo grande demais para a janela de ${T} s (${T / c.dt} passos)`);
    s.ring = new SegmentRing(Math.ceil(T / c.dt) + 4);
    return s;
  },
  output: (s, ins, outs) => { for (let k = 0; k < s.outs.length; k++) outs[k][0] = s[s.outs[k]]; },
  update: (s, ins, c) => {
    const x = ins[0][0], t = c.t;
    if (c.dry) return;
    if (s.sampled) {
      if (!hit(s, c.k)) return;
      const old = s.buf[s.head];
      s.buf[s.head] = x; s.head = (s.head + 1) % s.N;
      if (s.filled < s.N) { s.filled++; s.s1 += x; s.s2 += x * x; }
      else if (s.head === 0) { s.s1 = 0; s.s2 = 0; for (const v of s.buf) { s.s1 += v; s.s2 += v * v; } }   // soma refeita a cada volta: sem deriva de arredondamento
      else { s.s1 += x - old; s.s2 += x * x - old * old; }
      s.mean = s.s1 / s.filled; s.rms = Math.sqrt(Math.max(0, s.s2 / s.filled));
      return;
    }
    if (!(t > s.tPrev)) { if (Number.isNaN(s.tPrev)) { s.tPrev = t; s.xPrev = x; } else s.xPrev = x; return; }   // primeira amostra (ou instante repetido: vale o último valor)
    const h = t - s.tPrev, x0 = s.xPrev;
    if (s.method === 'lowpass') {
      const a = Math.exp(-h / s.tau), u = (x0 + x) / 2, uq = (x0 * x0 + x * x) / 2;
      for (const [m, v] of [[s.m1, u], [s.m2, uq]]) {
        m[0] = a * m[0] + (1 - a) * v;
        if (s.order === 2) m[1] = a * m[1] + (1 - a) * m[0];
      }
      const i = s.order === 2 ? 1 : 0;
      s.mean = s.m1[i]; s.rms = Math.sqrt(Math.max(0, s.m2[i]));
    } else if (s.method === 'window') {
      // divide o segmento nas fronteiras das janelas (interpolação linear de u entre as amostras)
      let ta = s.tPrev, xa = x0;
      while (true) {
        const tEnd = (s.cnt + 1) * s.W, tb = Math.min(t, tEnd), xb = tb === t ? x : x0 + (x - x0) * (tb - s.tPrev) / h, hh = tb - ta;
        if (hh > 0) { s.i1 += hh * (xa + xb) / 2; s.i2 += hh * (xa * xa + xa * xb + xb * xb) / 3; s.cov += hh; }
        ta = tb; xa = xb;
        if (tb >= tEnd - 1e-12 * s.W) {
          s.mean = s.i1 / s.W; s.rms = Math.sqrt(Math.max(0, s.i2 / s.W)); s.i1 = 0; s.i2 = 0; s.cov = 0; s.cnt++;
          if (t - tEnd < 1e-12 * s.W) break;
        } else break;
      }
      if (s.cnt === 0 && s.cov > 0) { s.mean = s.i1 / s.cov; s.rms = Math.sqrt(Math.max(0, s.i2 / s.cov)); }
    } else {
      s.ring.push(h, h * (x0 + x) / 2, h * (x0 * x0 + x0 * x + x * x) / 3, s.id);
      s.ring.trim(s.T);
      s.mean = s.ring.A / s.ring.H; s.rms = Math.sqrt(Math.max(0, s.ring.B / s.ring.H));
    }
    s.tPrev = t; s.xPrev = x;
  },
}, (p) => rmsTs(p) > 0);


/** Janela de medida em CA dos medidores de potência (power_meter, power_split): f1, número de ciclos, hmax, método de Q e buffers (t, v, i) da janela corrente. */
function acWindowInit(p, c, winParam) {
  const f1 = posFinite(scalar(p.f1 ?? 60, 'f1', c.id), 'f1', c.id), cyc = Number(p.cycles ?? 0);
  if (!Number.isInteger(cyc) || cyc < 0) throw new Error(`fastsim: ${c.id}: cycles deve ser um inteiro ≥ 0 (0 = usar a janela em segundos)`);
  let win;
  if (cyc > 0) win = measurementWindow(f1, { cycles: cyc });
  else if (winParam === 0) win = measurementWindow(f1);
  else {
    win = measurementWindow(f1, { seconds: posFinite(winParam, 'window', c.id) });
    if (!win.integer) {
      win = measurementWindow(f1, { cycles: Math.max(1, win.cycles) });
      c.warn?.(`${c.id}: a janela de ${winParam} s não contém um número inteiro de ciclos de ${f1} Hz; usando ${win.cycles} ciclo(s) (${win.seconds} s)`);
    }
  }
  const hmax = Number(p.hmax ?? 50), method = String(p.method ?? 'ieee1459').toLowerCase();
  if (!Number.isInteger(hmax) || hmax < 1 || hmax > 200) throw new Error(`fastsim: ${c.id}: hmax deve ser um inteiro de 1 a 200`);
  if (!POWER_METHODS.includes(method)) throw new Error(`fastsim: ${c.id}: método inválido '${p.method}' (use ${POWER_METHODS.join(', ')})`);
  if (!c.variable && c.dt > 1 / (2 * hmax * f1)) c.warn?.(`${c.id}: o passo ${c.dt} s é maior que 1/(2·hmax·f1) = ${1 / (2 * hmax * f1)} s; as harmônicas altas ficam sem resolução (aliasing)`);
  return { f1, cycles: win.cycles, W: win.seconds, hmax, method, bt: [], bv: [], bi: [] };
}
/** Fecha a janela que termina em tEnd: medidas de powerMeasures e descarte das amostras antigas (a próxima janela começa na última amostra em ou antes de tEnd). */
function acWindowClose(s, tEnd) {
  const r = powerMeasures(s.bt, s.bv, s.bi, { f1: s.f1, method: s.method, hmax: s.hmax, cycles: s.cycles, tend: tEnd });
  let j = s.bt.length - 1;
  while (j > 0 && s.bt[j] > tEnd * (1 + 1e-12) + 1e-15) j--;
  if (j > 0) { s.bt.splice(0, j); s.bv.splice(0, j); s.bi.splice(0, j); }
  return r;
}

/**
 * power_meter (medidor de potência, WM; docs/FAST-SIM.md, "Medidas elétricas"). Entradas escalares `v` e `i` (a versão elétrica de 4 pinos é expandida pelo
 * modelo em um amperímetro e um voltímetro que alimentam este bloco: expandPowerMeters, model.js). Convenção de carga: P > 0 quando a corrente entra pelo
 * terminal positivo da tensão. As saídas são as de `powerMeterOutputs` (measure-pins.js) e valem por janela, sem sobreposição:
 *  - CA (padrão): janela de 200 ms (10 ciclos em 50 Hz, 12 em 60 Hz) ou `cycles` ciclos de f1 (ou `window` segundos); o núcleo é `powerMeasures` de core/power-measure.js
 *    (P exata em ciclos inteiros; Q = Q1 da IEEE 1459, Budeanu ou N de Fryze conforme `method`; FP = P/S; cos φ = P1/S1; Vrms, Irms). A leitura é atualizada ao fim de
 *    cada janela e mantida entre elas; antes da primeira janela completa as saídas valem 0. Uma simulação mais curta que a janela só gera aviso.
 *  - CC (`mode` = dc): P = média de v·i, Vmean, Imean na janela (`window`, padrão 0,2 s); sem Q, S, FP, cos φ nem harmônicas.
 *  - Energia: E = E0 + Ep − Em com Ep = ∫ p⁺ dt (consumida) e Em = ∫ p⁻ dt (devolvida, em módulo), integrada passo a passo (exata entre as amostras, v e i
 *    lineares), independente da janela; unidade `unit` (J, Wh, kWh). A saída é amostrada no fim de cada janela (padrão) ou contínua (`econt`).
 */
BLOCKS.power_meter = sampledMeasure({
  feedthrough: () => false,
  widths: (p, inW) => { if (inW.some((w) => w > 1)) throw new Error('fastsim: o medidor de potência aceita somente sinais escalares'); return powerMeterOutputs(p).map(() => 1); },
  defaultWidth: 1,
  types: (p) => powerMeterOutputs(p).map(() => 'real'),
  init: (p, c) => {
    const mode = powerMeterMode(p), ids = powerMeterOutputs(p), unit = String(p.unit ?? 'Wh');
    if (!Object.prototype.hasOwnProperty.call(ENERGY_UNITS, unit)) throw new Error(`fastsim: ${c.id}: unidade de energia inválida '${p.unit}' (use ${Object.keys(ENERGY_UNITS).join(', ')})`);
    const E0 = scalar(p.E0 ?? 0, 'E0', c.id);
    if (!Number.isFinite(E0)) throw new Error(`fastsim: ${c.id}: E0 deve ser finito`);
    const s = { id: c.id, mode, ids, u: ENERGY_UNITS[unit], E0, econt: flagOn(p.econt), tPrev: NaN, vPrev: 0, iPrev: 0, Ep: 0, Em: 0, cnt: 0,
      val: Object.fromEntries(ids.map((k) => [k, 0])) };
    s.val.E = E0;
    const winParam = scalar(p.window ?? 0, 'window', c.id);
    if (mode === 'dc') {
      s.W = winParam === 0 ? 0.2 : posFinite(winParam, 'window', c.id);
      s.iv = 0; s.ii = 0; s.ivi = 0;
    } else {
      Object.assign(s, acWindowInit(p, c, winParam));
    }
    if (Number.isFinite(c.tStop) && c.tStop < s.W) c.warn?.(`${c.id}: a simulação (${c.tStop} s) é mais curta que a janela de ${s.W} s: nenhuma leitura (as saídas ficam em 0); simule por mais tempo ou reduza a janela`);
    if (!c.variable && c.dt * 4 > s.W) c.warn?.(`${c.id}: passo grande demais para a janela de ${s.W} s`);
    return s;
  },
  output: (s, ins, outs) => { for (let k = 0; k < s.ids.length; k++) outs[k][0] = s.val[s.ids[k]]; },
  update: (s, ins, c) => {
    if (c.dry) return;
    const t = c.t, v = ins[0][0], i = ins[1][0];
    if (!(t > s.tPrev)) {   // primeira amostra, ou instante repetido (evento): vale o último valor
      if (Number.isNaN(s.tPrev)) { s.tPrev = t; s.vPrev = v; s.iPrev = i; if (s.mode === 'ac') { s.bt.push(t); s.bv.push(v); s.bi.push(i); } }
      else { s.vPrev = v; s.iPrev = i; if (s.mode === 'ac') { s.bv[s.bv.length - 1] = v; s.bi[s.bi.length - 1] = i; } }
      return;
    }
    const h = t - s.tPrev, v0 = s.vPrev, i0 = s.iPrev, unit = s.u;
    const tEnd = (s.cnt + 1) * s.W, crosses = t >= tEnd - 1e-12 * s.W;
    if (s.mode === 'ac') { s.bt.push(t); s.bv.push(v); s.bi.push(i); }
    // energia: totais até o fim da janela (se a janela termina neste passo, no instante exato dela) e até o fim do passo
    let sp = splitIntegral(h, v0, i0, v, i), Epw = s.Ep + sp.pos, Emw = s.Em + sp.neg;
    if (crosses && t > tEnd) {
      const f = (tEnd - s.tPrev) / h, q = splitIntegral(tEnd - s.tPrev, v0, i0, v0 + f * (v - v0), i0 + f * (i - i0));
      Epw = s.Ep + q.pos; Emw = s.Em + q.neg;
    }
    if (s.mode === 'dc') {
      let ta = s.tPrev, va = v0, ia = i0;
      for (;;) {   // divide o passo nas fronteiras das janelas (v e i lineares entre as amostras)
        const tE = (s.cnt + 1) * s.W, tb = Math.min(t, tE), f = (tb - s.tPrev) / h, vb = tb === t ? v : v0 + f * (v - v0), ib = tb === t ? i : i0 + f * (i - i0), hh = tb - ta;
        if (hh > 0) { s.iv += hh * (va + vb) / 2; s.ii += hh * (ia + ib) / 2; s.ivi += hh * (2 * va * ia + va * ib + vb * ia + 2 * vb * ib) / 6; }
        ta = tb; va = vb; ia = ib;
        if (tb >= tE - 1e-12 * s.W) {
          Object.assign(s.val, { P: s.ivi / s.W, Vmean: s.iv / s.W, Imean: s.ii / s.W });
          s.iv = 0; s.ii = 0; s.ivi = 0; s.cnt++;
          if (!s.econt) { s.val.Ep = Epw * unit; s.val.Em = Emw * unit; s.val.E = s.E0 + (Epw - Emw) * unit; }
          if (t - tE < 1e-12 * s.W) break;
          Epw = s.Ep + sp.pos; Emw = s.Em + sp.neg;   // outra janela no mesmo passo (passo maior que a janela): sem interpolação
        } else break;
      }
    } else if (crosses) {
      const r = acWindowClose(s, tEnd), fin = (x) => (Number.isFinite(x) ? x : 0);
      Object.assign(s.val, { P: r.P, Q: r.Q, S: r.S, FP: fin(r.FP), cosphi: fin(r.cosphi), Vrms: r.Vrms, Irms: r.Irms });
      s.cnt++;
      if (!s.econt) { s.val.Ep = Epw * unit; s.val.Em = Emw * unit; s.val.E = s.E0 + (Epw - Emw) * unit; }
    }
    s.Ep += sp.pos; s.Em += sp.neg;
    if (s.econt) { s.val.Ep = s.Ep * unit; s.val.Em = s.Em * unit; s.val.E = s.E0 + (s.Ep - s.Em) * unit; }
    s.tPrev = t; s.vPrev = v; s.iPrev = i;
  },
});

/**
 * power_split (separador de potências, PS; docs/FAST-SIM.md, "Medidas elétricas"). Entradas escalares `v` e `i` (a versão elétrica é expandida como a do power_meter) e
 * uma leitura por janela (200 ms por padrão, sem sobreposição, como o power_meter; 0 antes da primeira). `method` escolhe a teoria (`powerMeasures` de core/power-measure.js):
 *  - ieee1459 (padrão): P, S, P1, Q1, S1 (fundamental), PH, SN, DI, DV, DH (não fundamental), N = √(S² − P²), FP = P/S e cos φ = P1/S1; S² = P1² + Q1² + PH² + DH² + DI² + DV²;
 *  - fryze: P, S, N = Vrms·Iq, FP, correntes ativa Ia = P/Vrms e não ativa Iq;
 *  - budeanu: P, S, Q (= Q_B, soma por harmônico), D (= D_B) e FP.
 */
BLOCKS.power_split = sampledMeasure({
  feedthrough: () => false,
  widths: (p, inW) => { if (inW.some((w) => w > 1)) throw new Error('fastsim: o separador de potências aceita somente sinais escalares'); return powerSplitOutputs(p).map(() => 1); },
  defaultWidth: 1,
  types: (p) => powerSplitOutputs(p).map(() => 'real'),
  init: (p, c) => {
    const ids = powerSplitOutputs(p), method = powerSplitMethod(p);
    const s = { id: c.id, ids, kind: method, tPrev: NaN, cnt: 0, val: Object.fromEntries(ids.map((k) => [k, 0])), ...acWindowInit({ ...p, method }, c, scalar(p.window ?? 0, 'window', c.id)) };
    if (Number.isFinite(c.tStop) && c.tStop < s.W) c.warn?.(`${c.id}: a simulação (${c.tStop} s) é mais curta que a janela de ${s.W} s: nenhuma leitura (as saídas ficam em 0); simule por mais tempo ou reduza a janela`);
    if (!c.variable && c.dt * 4 > s.W) c.warn?.(`${c.id}: passo grande demais para a janela de ${s.W} s`);
    return s;
  },
  output: (s, ins, outs) => { for (let k = 0; k < s.ids.length; k++) outs[k][0] = s.val[s.ids[k]]; },
  update: (s, ins, c) => {
    if (c.dry) return;
    const t = c.t, v = ins[0][0], i = ins[1][0];
    if (!(t > s.tPrev)) {   // primeira amostra, ou instante repetido (evento): vale o último valor
      if (Number.isNaN(s.tPrev)) { s.tPrev = t; s.bt.push(t); s.bv.push(v); s.bi.push(i); } else { s.bv[s.bv.length - 1] = v; s.bi[s.bi.length - 1] = i; }
      return;
    }
    s.bt.push(t); s.bv.push(v); s.bi.push(i); s.tPrev = t;
    const tEnd = (s.cnt + 1) * s.W;
    if (t < tEnd - 1e-12 * s.W) return;
    const r = acWindowClose(s, tEnd), fin = (x) => (Number.isFinite(x) ? x : 0), g = r.ieee1459, f = r.fryze, b = r.budeanu;
    const all = s.kind === 'ieee1459' ? { P: r.P, S: r.S, P1: r.P1, Q1: r.Q1, S1: r.S1, PH: g.PH, SN: g.SN, DI: g.DI, DV: g.DV, DH: g.DH, N: r.N, FP: r.FP, cosphi: r.cosphi }
      : s.kind === 'fryze' ? { P: r.P, S: r.S, N: f.N, FP: r.FP, Ia: f.Ia, Iq: f.Iq } : { P: r.P, S: r.S, Q: b.Q, D: b.D, FP: r.FP };
    for (const k of s.ids) s.val[k] = fin(all[k]);
    s.cnt++;
  },
});

/**
 * harmonic_meter (medidor de harmônicas e THD, HM; docs/FAST-SIM.md, "Medidas elétricas"). Entrada escalar `u` (a versão com pinos elétricos é expandida em voltímetro ou amperímetro,
 * expandPowerMeters) e, com `f1pin`, a entrada `f1` (Hz, vinda de uma PLL). Uma leitura por janela de N ciclos de f1 (200 ms por padrão: 10 ciclos a 50 Hz, 12 a 60 Hz; sem sobreposição),
 * por FFT coerente da janela (`harmonicSpectrum` de core/spectrum.js), 0 antes da primeira janela:
 *  - `mag` e `fase`: vetores de largura hmax + 1 (índice 0 = DC, índice h = harmônico h); módulo em valor eficaz (padrão) ou de pico (`scale`); fase em graus, relativa à fundamental;
 *  - `thd` em %: THD-F (harmônicos 2…hmax sobre a fundamental; padrão) ou THD total (`thdmethod` = total: eficaz total da janela, incluindo inter-harmônicas, sobre a fundamental; pode passar de 100 %);
 *  - `tdd` em % (IEEE 519): harmônicos 2…hmax em valor eficaz sobre `IL` (corrente máxima de demanda, A); sem IL > 0 a saída fica em 0, com aviso;
 *  - `rms` (total da janela), `rms1` (fundamental), `dc` (média) e `f1out` (frequência usada na janela).
 * Com `f1pin` a janela dura N/f1 lido no início dela, com N ciclos da frequência nominal `f1`.
 */
BLOCKS.harmonic_meter = sampledMeasure({
  feedthrough: () => false,
  widths: (p, inW) => { if (inW.some((w) => w > 1)) throw new Error('fastsim: o medidor de harmônicas aceita somente sinais escalares'); return harmonicMeterOutputs(p).map((id) => harmonicMeterWidth(id, p)); },
  defaultWidth: 1,
  types: (p) => harmonicMeterOutputs(p).map(() => 'real'),
  init: (p, c) => {
    const ids = harmonicMeterOutputs(p), hmax = harmonicMeterHmax(p), scale = String(p.scale ?? 'rms').toLowerCase(), thdmethod = String(p.thdmethod ?? 'thdf').toLowerCase();
    if (scale !== 'rms' && scale !== 'peak') throw new Error(`fastsim: ${c.id}: scale inválido '${p.scale}' (rms ou peak)`);
    if (thdmethod !== 'thdf' && thdmethod !== 'total') throw new Error(`fastsim: ${c.id}: thdmethod inválido '${p.thdmethod}' (thdf ou total)`);
    const IL = scalar(p.IL ?? 0, 'IL', c.id);
    const win = acWindowInit({ ...p, hmax, method: 'ieee1459' }, c, scalar(p.window ?? 0, 'window', c.id));
    const s = { id: c.id, ids, hmax, scale, thdmethod, IL, pin: harmonicMeterF1Pin(p), tPrev: NaN, cnt: 0, f1u: win.f1, wStart: NaN, wEnd: NaN, ...win,
      val: Object.fromEntries(ids.map((k) => [k, harmonicMeterWidth(k, p) > 1 ? new Float64Array(hmax + 1) : 0])) };
    if (ids.includes('tdd') && !(IL > 0)) c.warn?.(`${c.id}: o TDD precisa de IL (corrente máxima de demanda) > 0; a saída tdd fica em 0`);
    if (Number.isFinite(c.tStop) && c.tStop < s.W) c.warn?.(`${c.id}: a simulação (${c.tStop} s) é mais curta que a janela de ${s.W} s: nenhuma leitura (as saídas ficam em 0); simule por mais tempo ou reduza a janela`);
    if (!c.variable && c.dt * 4 > s.W) c.warn?.(`${c.id}: passo grande demais para a janela de ${s.W} s`);
    return s;
  },
  output: (s, ins, outs) => { for (let k = 0; k < s.ids.length; k++) { const v = s.val[s.ids[k]]; if (typeof v === 'number') outs[k][0] = v; else outs[k].set(v); } },
  update: (s, ins, c) => {
    if (c.dry) return;
    const t = c.t, u = ins[0][0], fpin = s.pin ? ins[1][0] : NaN, nominal = s.nominal ?? (s.nominal = s.f1);
    const useF = (x) => (s.pin && Number.isFinite(x) && x > 0 ? x : nominal);
    if (!(t > s.tPrev)) {   // primeira amostra, ou instante repetido (evento): vale o último valor
      if (Number.isNaN(s.tPrev)) { s.tPrev = t; s.bt.push(t); s.bv.push(u); s.wStart = t; s.f1u = useF(fpin); s.wEnd = t + s.cycles / s.f1u; } else s.bv[s.bv.length - 1] = u;
      return;
    }
    s.bt.push(t); s.bv.push(u); s.tPrev = t;
    if (t < s.wEnd - 1e-12 * s.W) return;
    const { wStart, wEnd, f1u, hmax } = s;
    const sp = harmonicSpectrum(s.bt, s.bv, f1u, { hmax, scale: s.scale, cycles: s.cycles, tstart: wStart, tend: wEnd });
    const tot = windowMeasures(s.bt, s.bv, { tstart: wStart, tend: wEnd }), fin = (x) => (Number.isFinite(x) ? x : 0);
    const k = s.scale === 'peak' ? Math.SQRT1_2 : 1;
    for (const id of s.ids) {
      if (id === 'mag') s.val.mag.set(sp.mag.map(fin));
      else if (id === 'fase') s.val.fase.set(sp.fase.map(fin));
      else if (id === 'thd') s.val.thd = fin(s.thdmethod === 'total' ? thdTotalPercent(tot.rms, sp.rms1) : sp.thd);
      else if (id === 'tdd') s.val.tdd = s.IL > 0 ? fin(tddPercent(sp.mag.slice(1).map((m) => m * k), s.IL)) : 0;
      else if (id === 'rms') s.val.rms = tot.rms;
      else if (id === 'rms1') s.val.rms1 = sp.rms1;
      else if (id === 'dc') s.val.dc = sp.dc;
      else if (id === 'f1out') s.val.f1out = f1u;
    }
    s.cnt++;
    s.wStart = wEnd; s.f1u = useF(fpin); s.wEnd = s.wStart + s.cycles / s.f1u;
    let j = s.bt.length - 1;   // a próxima janela começa em wEnd: guarda a última amostra em ou antes dele
    while (j > 0 && s.bt[j] > wEnd * (1 + 1e-12) + 1e-15) j--;
    if (j > 0) { s.bt.splice(0, j); s.bv.splice(0, j); }
  },
});

/**
 * pll (PLL, sincronismo com a rede; docs/FAST-SIM.md, "Medidas elétricas"). Estado passo a passo, sem janela.
 *  - `fases` = 3: entrada vetorial `abc` (tensões de fase); `fases` = 1: sinal escalar `u` (precisa de um gerador de quadratura que cria o eixo β).
 *  - `method` = srf (SRF-PLL, padrão): Clarke (αβ, amplitude invariante) → Park com o ângulo estimado θ → vq é o erro de fase. Não separa sequências: com desequilíbrio, vq tem ondulação de 2·f1.
 *    `method` = dsogi: dois SOGI (em α e em β, integrados por Heun) mais o cálculo da sequência positiva, e o mesmo detector em dq; com `fases` = 1 vira um só SOGI (SOGI-PLL). Os SOGI usam a frequência estimada.
 *  - Monofásica com SRF: `quadratura` = sogi (padrão) ou delay (atraso de T/4 com a frequência estimada, interpolado; só vale sem harmônicas e sem CC).
 *  - Erro de fase e = vq/|v⁺| = sen(φ − θ) (normalizado pela amplitude, por isso o ajuste não depende da tensão). Ajuste do PI (`pi`): fnzeta (padrão; fnat, zeta): Kp = 2ζωn, Ki = ωn²,
 *    ωn = 2π·fnat; kpti: Kp, Ti (Ki = Kp/Ti). ω = 2π·f1 (alimentação direta) + Kp·e + ∫Ki·e, limitada a ±`range` % de f1 (com anti-enrolamento), e θ̇ = ω, enrolado em [−π, π).
 *  - Saídas por `show_<saída>`: theta (padrão), w, f (padrão), vd, vq, amp (amplitude da sequência positiva; de pico, ou √(3/2) vezes com scaling = power), locked (0/1).
 *    Travada: |vq|/amp < lockvq (%) e |f − f filtrada| < lockdf (Hz; filtro de 1ª ordem de constante locktime) durante `locktime` segundos.
 *  Convenção: θ é o ângulo do vetor de tensão de sequência positiva a partir do eixo α (fase a): para va = V·cos(ωt) dá θ = ωt, e para va = V·sen(ωt) dá θ = ωt − π/2.
 *  Sem passagem direta: as saídas são os valores calculados no passo anterior (um passo de atraso em vd, vq, amp e locked).
 */
const PLL_SQ32 = Math.sqrt(1.5);
const pllWrap = (a) => { const r = (a + Math.PI) % (2 * Math.PI); return (r < 0 ? r + 2 * Math.PI : r) - Math.PI; };
BLOCKS.pll = sampledMeasure({
  feedthrough: () => false,
  widths: (p, inW, c) => {
    const n = pllPhases(p);
    if (inW[0] !== undefined && inW[0] !== n) throw new Error(`fastsim: ${c?.id ?? 'pll'}: a entrada deve ter largura ${n} (fases = ${n})`);
    return pllOutputs(p).map(() => 1);
  },
  defaultWidth: 1,
  types: (p) => pllOutputs(p).map(() => 'real'),
  init: (p, c) => {
    const ids = pllOutputs(p), phases = pllPhases(p), method = pllMethod(p), tuning = pllTuning(p);
    const f1 = posFinite(scalar(p.f1 ?? 60, 'f1', c.id), 'f1', c.id), w0 = 2 * Math.PI * f1;
    const range = scalar(p.range ?? 20, 'range', c.id) / 100;
    if (!(range > 0 && range < 1)) throw new Error(`fastsim: ${c.id}: range deve estar entre 0 e 100 %`);
    let Kp, Ki;
    if (tuning === 'kpti') {
      Kp = posFinite(scalar(p.Kp ?? 177.7, 'Kp', c.id), 'Kp', c.id);
      Ki = Kp / posFinite(scalar(p.Ti ?? 0.01125, 'Ti', c.id), 'Ti', c.id);
    } else {
      const wn = 2 * Math.PI * posFinite(scalar(p.fnat ?? 20, 'fnat', c.id), 'fnat', c.id), z = posFinite(scalar(p.zeta ?? 0.707, 'zeta', c.id), 'zeta', c.id);
      Kp = 2 * z * wn; Ki = wn * wn;
    }
    const f0 = scalar(p.f0 ?? 0, 'f0', c.id), wInit = f0 > 0 ? 2 * Math.PI * f0 : w0;
    const quad = phases === 1 && method === 'srf' ? pllQuadrature(p) : 'sogi';
    const s = {
      ids, phases, method, quad, w0, wmin: w0 * (1 - range), wmax: w0 * (1 + range), Kp, Ki, k: posFinite(scalar(p.k ?? Math.SQRT2, 'k', c.id), 'k', c.id),
      power: String(p.scaling ?? 'amplitude') === 'power' && phases === 3, dt: c.dt,
      theta: pllWrap(scalar(p.theta0 ?? 0, 'theta0', c.id)), wi: wInit - w0, w: wInit,
      x: [0, 0, 0, 0], /* SOGI: v', qv' (α ou o único sinal), v', qv' (β) */
      buf: { t: [], v: [], head: 0 }, vd: 0, vq: 0, amp: 0, locked: 0,
      lockvq: scalar(p.lockvq ?? 2, 'lockvq', c.id) / 100, lockdf: scalar(p.lockdf ?? 0.5, 'lockdf', c.id), locktime: posFinite(scalar(p.locktime ?? 0.1, 'locktime', c.id), 'locktime', c.id), fl: wInit / (2 * Math.PI), tlock: 0, tPrev: NaN,
    };
    s.val = { theta: s.theta, w: s.w, f: s.w / (2 * Math.PI), vd: 0, vq: 0, amp: 0, locked: 0 };
    return s;
  },
  output: (s, ins, outs) => { for (let k = 0; k < s.ids.length; k++) outs[k][0] = s.val[s.ids[k]]; },
  update: (s, ins, c) => {
    if (c.dry) return;
    const dt = c.variable ? c.dt : s.dt, t = c.t, u = ins[0], th = s.theta, w = s.w, x = s.x;
    let al, be;
    const sogi = (v, o) => {   // integrador generalizado de 2ª ordem (Heun, entrada constante no passo): v' e qv' (qv' atrasa v' em 90°)
      const a0 = x[o], b0 = x[o + 1], da = w * (s.k * (v - a0) - b0), db = w * a0;
      const a1 = a0 + dt * da, b1 = b0 + dt * db;
      x[o] = a0 + 0.5 * dt * (da + w * (s.k * (v - a1) - b1)); x[o + 1] = b0 + 0.5 * dt * (db + w * a1);
    };
    if (s.phases === 3) {
      const a = u[0], b = u[1], cc = u[2], va = (2 / 3) * (a - (b + cc) / 2), vb = (2 / 3) * (Math.sqrt(3) / 2) * (b - cc);
      if (s.method === 'dsogi') {
        sogi(va, 0); sogi(vb, 2);
        al = 0.5 * (x[0] - x[3]); be = 0.5 * (x[2] + x[1]);
      } else { al = va; be = vb; }
    } else if (s.method === 'dsogi' || s.quad === 'sogi') {
      sogi(u[0], 0); al = x[0]; be = x[1];
    } else {   // atraso de T/4 = (π/2)/ω com interpolação linear
      const B = s.buf; B.t.push(t); B.v.push(u[0]);
      const td = t - (Math.PI / 2) / w;
      const n = B.t.length;
      let v = 0;
      if (td >= B.t[B.head]) {
        let lo = B.head, hi = n - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (B.t[m] <= td) lo = m; else hi = m; }
        const t0 = B.t[lo], t1 = B.t[hi];
        v = t1 > t0 ? B.v[lo] + (B.v[hi] - B.v[lo]) * (td - t0) / (t1 - t0) : B.v[hi];
        B.head = lo;
        if (B.head > 4096) { B.t.splice(0, B.head); B.v.splice(0, B.head); B.head = 0; }
      }
      al = u[0]; be = v;
    }
    const tp = s.method === 'dsogi' || (s.phases === 1 && s.quad === 'sogi') ? th + 0.5 * w * dt : th;   // o estado dos SOGI (Heun com entrada constante) já está em t + dt/2 em média: compensa meio passo no ângulo de Park
    const cs = Math.cos(tp), sn = Math.sin(tp), vd = al * cs + be * sn, vq = -al * sn + be * cs, amp = Math.hypot(vd, vq);
    const e = amp > 1e-12 ? vq / amp : 0;
    let wi = s.wi + s.Ki * e * dt, wn = s.w0 + s.Kp * e + wi;
    if (wn > s.wmax) { wn = s.wmax; if (e > 0) wi = s.wi; } else if (wn < s.wmin) { wn = s.wmin; if (e < 0) wi = s.wi; }
    s.wi = wi; s.w = wn;
    s.theta = pllWrap(th + wn * dt);
    const f = wn / (2 * Math.PI), kk = s.power ? PLL_SQ32 : 1;
    s.fl += (dt / s.locktime) * (f - s.fl);
    if (amp > 1e-12 && Math.abs(vq) / amp < s.lockvq && Math.abs(f - s.fl) < s.lockdf) s.tlock += dt; else s.tlock = 0;
    s.val.theta = s.theta; s.val.w = wn; s.val.f = f; s.val.vd = vd * kk; s.val.vq = vq * kk; s.val.amp = amp * kk; s.val.locked = s.tlock >= s.locktime ? 1 : 0;
  },
});

/**
 * tdelay: transport delay e^{-s tau}, y(t) = u(t - tau), on a circular buffer sampled at the simulation step. A tau that is not a multiple of the step is
 * linearly interpolated between the two neighbouring samples; a tau below one step is taken as one step (warning), so the block never has direct
 * feedthrough and closes feedback loops. Before t = tau the output is `x0`. Vectors and complex signals as in `delay`.
 */
const MAX_DELAY_VALUES = 1e7;
BLOCKS.tdelay = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p, inW) => BLOCKS.delay.widths(p, inW), defaultWidth: 1,
  types: (p, inT) => [inT[0]], complex: true,
  init: (p, c) => {
    const tau = scalar(p.tau, 'tau', c.id);
    if (!(tau >= 0)) throw new Error(`fastsim: ${c.id}: o atraso tau deve ser ≥ 0 (recebido ${tau})`);
    let d = tau / c.dt;
    if (d < 1 - 1e-9) { c.warn?.(`${c.id}: atraso menor que o passo da simulação; usando um passo (${c.dt} s)`); d = 1; }
    if (Math.abs(d - Math.round(d)) < 1e-6) d = Math.round(d);
    const K = Math.floor(d), M = K + 1, w = c.outW[0], x0 = toVec(p.x0 ?? 0), cx = isCx(c.outT?.[0]), n = sigLength(w, c.outT?.[0]);
    if (!(M * n <= MAX_DELAY_VALUES)) throw new Error(`fastsim: ${c.id}: atraso longo demais para o passo da simulação (${M} amostras); aumente o passo ou reduza tau`);
    const s = { K, M, fr: d - K, n, head: 0, ring: new Float64Array(M * n) };
    for (let i = 0; i < w; i++) { const v = x0[x0.length === 1 ? 0 : i]; for (let j = 0; j < M; j++) s.ring[j * n + (cx ? 2 * i : i)] = v; }
    return s;
  },
  output: (s, ins, outs) => {   // ring[head - j] = u[k - j]; ring[head] still holds u[k - K - 1]
    const a = ((s.head - s.K + s.M) % s.M) * s.n, b = s.head * s.n, y = outs[0];
    for (let i = 0; i < s.n; i++) y[i] = (1 - s.fr) * s.ring[a + i] + s.fr * s.ring[b + i];
  },
  update: (s, ins) => { s.ring.set(ins[0], s.head * s.n); s.head = (s.head + 1) % s.M; },
};

/**
 * acgen: internal block of the AC sources with external control. Inputs: amplitude, frequency (Hz), phase (degrees); outputs: one (single phase) or
 * two or three signals `step` radians apart (two-phase shift, or 120 degrees). The angle integrates the frequency, so a change of frequency keeps the wave continuous.
 */
BLOCKS.acgen = {
  feedthrough: () => true, feedIns: () => [0, 2], sampleTime: () => 0,
  widths: (p, inW) => {
    if (inW.some((w) => w > 1)) throw new Error('fastsim: a fonte CA controlada aceita somente sinais escalares');
    return Array(p.n).fill(1);
  },
  defaultWidth: 1,
  init: (p) => ({ th: 0, off: Number(p.offset) || 0, step: p.step ?? 2 * Math.PI / 3 }),
  output: (s, ins, outs) => {
    const a = ins[0][0], ph = ins[2][0] * Math.PI / 180;
    for (let k = 0; k < outs.length; k++) outs[k][0] = s.off + a * Math.sin(s.th + ph - k * s.step);
  },
  update: (s, ins, c) => { s.th = (s.th + 2 * Math.PI * ins[1][0] * c.dt) % (2 * Math.PI); },
};

/**
 * gatedelay: turn-on / turn-off delay of a switch command (internal block of the `switch` with tdOn / tdOff > 0; docs/FAST-SIM.md). The command is
 * `u > 0.5` (the switch's own rule, engine.js, so that a delay never changes which commands turn it on); a change of it reaches the output after tdOn (0 -> 1) or tdOff (1 -> 0) seconds, counted in steps; a change that is withdrawn before the
 * delay ends is ignored. With both delays 0 it is a plain threshold. The first step has no delay.
 */
BLOCKS.gatedelay = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW) => (inW[0] === undefined ? null : [1]),
  defaultWidth: 1,
  init: (p) => ({ y: 0, t: 0, ny: 0, nt: 0, first: true, tOn: Number(p.tdOn) || 0, tOff: Number(p.tdOff) || 0, inv: p.invert === true }),
  output: (s, ins, outs, c) => {
    const d = (ins[0][0] > 0.5) !== s.inv ? 1 : 0;
    let y = s.y, t = 0;
    if (s.first) y = d;
    else if (d !== y) { t = s.t; if (t + 1e-12 * c.dt >= (d ? s.tOn : s.tOff)) { y = d; t = 0; } }
    s.ny = y; s.nt = t;
    outs[0][0] = y;
  },
  update: (s, ins, c) => {
    const d = (ins[0][0] > 0.5) !== s.inv ? 1 : 0;
    s.first = false;
    s.y = s.ny; s.t = d !== s.ny ? s.nt + c.dt : 0;
  },
};

/* ------------------------------ lógica ------------------------------ */
const CMP = { '>': (a, b) => a > b, '<': (a, b) => a < b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b };
BLOCKS.compare = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => { const w = bwidth(inW, 2, c.id); return w === null ? null : [w]; },
  types: () => ['bool'],
  /** cruzamento de a−b por interpolação linear entre as amostras: emit(0, elemento, tau, novoValor) */
  events: (s, samples, c, emit) => {
    for (let j = 0; j + 1 < samples.length; j++) {
      const A = samples[j], B = samples[j + 1], w = A.ins[0].length > A.ins[1].length ? A.ins[0].length : A.ins[1].length;
      for (let i = 0; i < w; i++) {
        const a0 = A.ins[0][A.ins[0].length === 1 ? 0 : i], b0 = A.ins[1][A.ins[1].length === 1 ? 0 : i];
        const a1 = B.ins[0][B.ins[0].length === 1 ? 0 : i], b1 = B.ins[1][B.ins[1].length === 1 ? 0 : i];
        const r0 = s.f(a0, b0), r1 = s.f(a1, b1);
        if (r0 === r1) continue;
        const d0 = a0 - b0, d1 = a1 - b1;
        emit(0, i, d0 === d1 ? B.tau : A.tau + (B.tau - A.tau) * (d0 / (d0 - d1)), r1 ? 1 : 0);
      }
    }
  },
  init: (p, c) => {
    const f = CMP[p.op ?? '>'];
    if (!f) throw new Error(`fastsim: ${c.id}: op inválido '${p.op}'`);
    return { f };
  },
  output: (s, ins, outs) => {
    const a = ins[0], b = ins[1], y = outs[0], sa = a.length === 1, sb = b.length === 1;
    for (let i = 0; i < y.length; i++) y[i] = s.f(a[sa ? 0 : i], b[sb ? 0 : i]) ? 1 : 0;
  },
};
BLOCKS.not = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, types: () => ['bool'],
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  init: () => ({}),
  output: (s, ins, outs) => { const u = ins[0], y = outs[0]; for (let i = 0; i < y.length; i++) y[i] = u[i] ? 0 : 1; },
};
// Both the PWM comparator and the stand-alone command shaper drive the same pair.
// During the interval both outputs are low (dead time) or high (overlap).
function initPair(p, c) {
  const w = c.outW[0], td = scalar(p.deadTime ?? 0, 'deadTime', c.id);
  const mode = p.timingMode ?? 'dead';
  if (!(td >= 0 && Number.isFinite(td)) || !['dead', 'overlap'].includes(mode)) throw Error(`fastsim: ${c.id}: deadTime >= 0, timingMode = dead | overlap`);
  return {td, overlap: mode === 'overlap', eps: Math.min(1e-6 * c.dt, td / 4),
    raw: new Int8Array(w).fill(-1), tch: new Float64Array(w).fill(-Infinity)};
}

export function outputPair(s, i, raw, outs, c) {
  let tch = s.tch[i];
  if (raw !== s.raw[i]) {
    tch = s.raw[i] < 0 ? -Infinity : c.t;
    if (!c.dry) { s.raw[i] = raw; s.tch[i] = tch; }
  }
  const ready = c.t - tch >= s.td - s.eps;
  outs[0][i] = ready ? raw : +s.overlap;
  outs[1][i] = ready ? 1 - raw : +s.overlap;
}

// Call in chronological order for each raw edge, then once without next at
// the end of the step. A reversal replaces the pending deadline. On a tie
// the new command wins, so a pulse exactly as long as td produces no glitch.
export function pairEdge(s, i, c, emit, tau, next) {
  const raw = s.raw[i], due = s.tch[i] + s.td - c.t;
  // The delayed output is the incoming side in dead mode and the outgoing
  // side in overlap mode. Port 0 is g, port 1 is gn.
  const port = s.overlap ? raw : 1 - raw;
  const finish = next === undefined;
  const settled = due <= s.eps || (finish ? due <= tau + s.eps : due < tau - s.eps);
  if (s.td > 0 && due > s.eps && settled) emit(port, i, Math.min(tau, due), +!s.overlap);
  if (finish) return;
  if (settled || !s.td) emit(port, i, tau, +s.overlap);
  if (!s.td) emit(1 - port, i, tau, +!s.overlap);
  s.raw[i] = next;
  s.tch[i] = c.t + tau;
}

BLOCKS.deadtime = {
  feedthrough: () => true, sampleTime: () => 0, types: () => ['bool', 'bool'],
  widths: (p, w) => w[0] === undefined ? null : [w[0], w[0]],
  init: initPair,
  output: (s, ins, outs, c) => {
    for (let i = 0; i < s.raw.length; i++) outputPair(s, i, +(ins[0][i] >= 0.5), outs, c);
  },
};

BLOCKS.pwm = {
  feedthrough: () => true, sampleTime: () => 0,
  types: () => ['bool', 'bool'],
  events: (s, samples, c, emit) => {
    const w = s.raw.length;
    for (let i = 0; i < w; i++) {
      let raw = s.raw[i];
      if (raw < 0) continue;
      for (let j = 0; j + 1 < samples.length; j++) {
        const A = samples[j], B = samples[j + 1];
        const m0 = A.ins[0][A.ins[0].length === 1 ? 0 : i], c0 = A.ins[1][A.ins[1].length === 1 ? 0 : i];
        const m1 = B.ins[0][B.ins[0].length === 1 ? 0 : i], c1 = B.ins[1][B.ins[1].length === 1 ? 0 : i];
        const r1 = m1 > c1 ? 1 : 0;
        if (r1 === raw) continue;
        const d0 = m0 - c0, d1 = m1 - c1;
        let tau = d0 === d1 ? B.tau : A.tau + (B.tau - A.tau) * (d0 / (d0 - d1));
        if (tau < A.tau) tau = A.tau; else if (tau > B.tau) tau = B.tau;
        pairEdge(s, i, c, emit, tau, r1);
        raw = r1;
      }
      pairEdge(s, i, c, emit, c.dt);
    }
  },
  widths: (p, inW, c) => { const w = bwidth(inW, 2, c.id); return w === null ? null : [w, w]; },
  init: initPair,
  output: (s, ins, outs, c) => {
    const [m, cr] = ins;
    for (let i = 0; i < s.raw.length; i++)
      outputPair(s, i, +(m[m.length === 1 ? 0 : i] > cr[cr.length === 1 ? 0 : i]), outs, c);
  },
};

/* ------------------------------ roteamento ------------------------------ */
BLOCKS.mux = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true,
  widths: (p, inW) => { const n = Number(p.n ?? inW.length), w = inW.slice(0, n); return known(w) ? [w.reduce((a, b) => a + b, 0)] : null; },
  types: (p, inT) => [joinType(...inT.slice(0, Number(p.n ?? inT.length)))],
  init: (p, c) => {
    const n = Number(p.n ?? c.inW.length);
    return { n, cxOut: isCx(c.outT?.[0]), cxIn: Array.from({ length: n }, (_, k) => isCx(c.inT?.[k])) };
  },
  output: (s, ins, outs) => {
    const y = outs[0];
    if (!s.cxOut) { let o = 0; for (let k = 0; k < s.n; k++) { y.set(ins[k], o); o += ins[k].length; } return; }
    let o = 0;
    for (let k = 0; k < s.n; k++) {
      const u = ins[k];
      if (s.cxIn[k]) { y.set(u, o); o += u.length; } else { for (let i = 0; i < u.length; i++) { y[o++] = u[i]; y[o++] = 0; } }
    }
  },
};
BLOCKS.demux = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => {
    const n = Number(p.n ?? 2);
    if (inW[0] === undefined) return null;
    if (inW[0] % n) throw new Error(`fastsim: ${c.id}: demux de ${n} saídas exige largura múltipla (entrada ${inW[0]})`);
    return Array(n).fill(inW[0] / n);
  },
  types: (p, inT) => Array(Number(p.n ?? 2)).fill(inT[0]), complex: true, pure: true,
  init: (p) => ({ n: Number(p.n ?? 2) }),
  output: (s, ins, outs) => { const u = ins[0], w = u.length / s.n; for (let k = 0; k < s.n; k++) for (let i = 0; i < w; i++) outs[k][i] = u[k * w + i]; },
};
/* ------------------------------ seleção, lógica n-ária, min/max, funções, chave de sinal ------------------------------ */
const nOf = (p, name, dflt = 2) => { const n = Number(p.n ?? dflt); if (!Number.isInteger(n) || n < 1) throw new Error(`fastsim: ${name}: n inválido '${p.n}'`); return n; };
/** Truth value of a signal for the logic blocks: != 0 is true and NaN is false, as in `not`, the `sigswitch` with ~=0, `datatype` to bool and the gate events. */
const bool01 = (v) => (v !== 0 && v === v ? 1 : 0);

/**
 * selector: y = u(indices), índices de 1 em diante (como no MATLAB). `mode: 'fixed'` (padrão) usa `indices` (vetor/expressão, p. ex. '[1 3]' ou '2:4';
 * índice fora de 1..largura(u) ou não inteiro = erro de compilação). `mode: 'port'` adiciona a entrada `idx` (índices em tempo de execução, largura de
 * `idx` = largura de `y`): valores não inteiros são arredondados, fora de faixa são limitados a [1, largura(u)] com um único aviso. Aceita complexo em `u`.
 */
const selFixed = (p, w, id) => {
  const v = toVec(p.indices ?? 1);
  if (!v.length) throw new Error(`fastsim: ${id}: 'indices' vazio`);
  for (let i = 0; i < v.length; i++) {
    if (!Number.isInteger(v[i]) || v[i] < 1 || v[i] > w) throw new Error(`fastsim: ${id}: índice ${v[i]} (elemento ${i + 1} de 'indices') fora de 1..${w} (largura de u)`);
  }
  return v;
};
BLOCKS.selector = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true,
  widths: (p, inW, c) => {
    if (inW[0] === undefined) return null;
    if (p.mode === 'port') return inW[1] === undefined ? null : [inW[1]];
    return [selFixed(p, inW[0], c.id).length];
  },
  types: (p, inT, c) => { if (inT[1] === 'complex') throw new Error(`fastsim: ${c.id} (selector): a entrada idx deve ser real, int ou bool`); return [inT[0]]; },
  init: (p, c) => {
    const port = p.mode === 'port', wu = c.inW[0];
    return { port, wu, cx: isCx(c.inT?.[0]), idx: port ? null : selFixed(p, wu, c.id), warned: false, warn: c.warn, id: c.id };
  },
  output: (s, ins, outs, c) => {
    const u = ins[0], y = outs[0], w = y.length / (s.cx ? 2 : 1);
    for (let i = 0; i < w; i++) {
      let j;
      if (s.port) {
        const raw = ins[1][ins[1].length === 1 ? 0 : i];
        j = Math.round(raw);
        if (!(j >= 1 && j <= s.wu)) {
          if (!s.warned && !c.dry) { s.warned = true; s.warn?.(`${s.id} (selector): índice ${raw} fora de 1..${s.wu}; limitado (aviso único)`); }
          j = j >= s.wu ? s.wu : 1;   // NaN e valores < 1 vão para 1
        }
        j -= 1;
      } else j = s.idx[i] - 1;
      if (s.cx) { y[2 * i] = u[2 * j]; y[2 * i + 1] = u[2 * j + 1]; } else y[i] = u[j];
    }
  },
};

/** logic: y = op(u1..un) elemento a elemento (broadcast escalar), entradas ≠ 0 são verdadeiras; op: and | or | xor (paridade ímpar) | nand | nor. Saída bool. */
const LOGIC = { and: 0, or: 1, xor: 2, nand: 3, nor: 4 };
const logicOp = (p, id) => { const op = String(p.op ?? 'and'); if (!(op in LOGIC)) throw new Error(`fastsim: ${id}: op inválido '${p.op}' (and, or, xor, nand, nor)`); return LOGIC[op]; };
BLOCKS.logic = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => { const w = bwidth(inW, nOf(p, c.id), c.id); return w === null ? null : [w]; },
  types: (p, inT, c) => { logicOp(p, c.id); return ['bool']; },
  init: (p, c) => { const n = nOf(p, c.id); return { n, op: logicOp(p, c.id), sc: Array.from({ length: n }, (_, k) => c.inW[k] === 1) }; },
  output: (s, ins, outs) => {
    const y = outs[0], n = s.n;
    for (let i = 0; i < y.length; i++) {
      let all = 1, any = 0, par = 0;
      for (let k = 0; k < n; k++) { const b = bool01(ins[k][s.sc[k] ? 0 : i]); all &= b; any |= b; par ^= b; }
      y[i] = s.op === 0 ? all : s.op === 1 ? any : s.op === 2 ? par : s.op === 3 ? 1 - all : 1 - any;
    }
  },
};

/** minmax: n >= 2 entradas -> mínimo/máximo elemento a elemento (broadcast escalar); n = 1 -> reduz os elementos do vetor (saída escalar). Só real/int/bool (complexo = erro de compilação). */
BLOCKS.minmax = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => {
    const n = nOf(p, c.id, 2);
    if (n === 1) return inW[0] === undefined ? null : [1];
    const w = bwidth(inW, n, c.id); return w === null ? null : [w];
  },
  types: (p, inT, c) => { if (p.op !== undefined && p.op !== 'min' && p.op !== 'max') throw new Error(`fastsim: ${c.id}: op inválido '${p.op}' (min, max)`); return [joinType(...inT.slice(0, nOf(p, c.id, 2)))]; },
  init: (p, c) => {
    const n = nOf(p, c.id, 2);
    if (p.op !== undefined && p.op !== 'min' && p.op !== 'max') throw new Error(`fastsim: ${c.id}: op inválido '${p.op}' (min, max)`);
    return { n, max: p.op === 'max', sc: Array.from({ length: n }, (_, k) => c.inW[k] === 1) };
  },
  output: (s, ins, outs) => {
    const y = outs[0], n = s.n;
    if (n === 1) {
      const u = ins[0]; let v = u[0];
      for (let i = 1; i < u.length; i++) v = s.max ? Math.max(v, u[i]) : Math.min(v, u[i]);
      y[0] = v; return;
    }
    for (let i = 0; i < y.length; i++) {
      let v = ins[0][s.sc[0] ? 0 : i];
      for (let k = 1; k < n; k++) { const x = ins[k][s.sc[k] ? 0 : i]; v = s.max ? Math.max(v, x) : Math.min(v, x); }
      y[i] = v;
    }
  },
};

/**
 * mathfn: y = fn(u) elemento a elemento. Reais: abs sqrt exp log sin cos tan atan sign floor ceil round (meio-inteiro para longe de zero) square reciprocal conj;
 * duas entradas (`u`, `v`): atan2(u, v) e mod(u, v) (resto com o sinal de v, como no MATLAB; mod(u, 0) = u). Complexo (z = a + jb): abs -> real; conj, exp, log
 * (ramo principal), sqrt (raiz principal), square, reciprocal -> complexo; os demais são erro de compilação. sqrt/log de real negativo dão NaN (use datatype → complex
 * antes). `conj` de real é identidade.
 */
const roundAway = (x) => (x < 0 ? -Math.round(-x) : Math.round(x));
const REAL1 = { abs: Math.abs, sqrt: Math.sqrt, exp: Math.exp, log: Math.log, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, sign: Math.sign,
  floor: Math.floor, ceil: Math.ceil, round: roundAway, square: (x) => x * x, reciprocal: (x) => 1 / x, conj: (x) => x };
const REAL2 = { atan2: Math.atan2, mod: (a, b) => (b === 0 ? a : a - Math.floor(a / b) * b) };
const CX_FN = {   // (a, b, y, e) escreve y[2e], y[2e+1]
  conj: (a, b, y, e) => { y[2 * e] = a; y[2 * e + 1] = -b; },
  exp: (a, b, y, e) => { const m = Math.exp(a); y[2 * e] = m * Math.cos(b); y[2 * e + 1] = m * Math.sin(b); },
  log: (a, b, y, e) => { y[2 * e] = Math.log(Math.hypot(a, b)); y[2 * e + 1] = Math.atan2(b, a); },
  sqrt: (a, b, y, e) => { const m = Math.hypot(a, b); y[2 * e] = Math.sqrt((m + a) / 2); y[2 * e + 1] = (b < 0 ? -1 : 1) * Math.sqrt((m - a) / 2); },
  square: (a, b, y, e) => { y[2 * e] = a * a - b * b; y[2 * e + 1] = 2 * a * b; },
  reciprocal: (a, b, y, e) => { const d = a * a + b * b; y[2 * e] = a / d; y[2 * e + 1] = -b / d; },
};
const INT_KEEP = new Set(['abs', 'sign', 'floor', 'ceil', 'round', 'square', 'conj']);
const mathFn = (p, id) => {
  const fn = String(p.fn ?? 'abs');
  if (!(fn in REAL1) && !(fn in REAL2)) throw new Error(`fastsim: ${id}: fn inválido '${p.fn}'`);
  return fn;
};
BLOCKS.mathfn = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true,
  widths: (p, inW, c) => {
    const fn = mathFn(p, c.id);
    if (fn in REAL2) { const w = bwidth(inW, 2, c.id); return w === null ? null : [w]; }
    return inW[0] === undefined ? null : [inW[0]];
  },
  types: (p, inT, c) => {
    const fn = mathFn(p, c.id);
    if (fn in REAL2) {
      if (inT[0] === 'complex' || inT[1] === 'complex') throw new Error(`fastsim: ${c.id} (mathfn): ${fn} não aceita entradas complexas`);
      return [fn === 'mod' && inT.slice(0, 2).every((t) => t === 'int' || t === 'bool') ? 'int' : 'real'];
    }
    if (inT[0] === 'complex') {
      if (fn === 'abs') return ['real'];
      if (!(fn in CX_FN)) throw new Error(`fastsim: ${c.id} (mathfn): ${fn} não aceita entrada complexa (use complex2real ou abs_angle)`);
      return ['complex'];
    }
    return [INT_KEEP.has(fn) && (inT[0] === 'int' || inT[0] === 'bool') ? 'int' : 'real'];
  },
  init: (p, c) => {
    const fn = mathFn(p, c.id);
    return { fn, f2: REAL2[fn], f1: REAL1[fn], cf: CX_FN[fn], cx: isCx(c.inT?.[0]), abs: fn === 'abs', sv: c.inW[1] === 1, su: c.inW[0] === 1 };
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    if (s.f2) { const v = ins[1]; for (let i = 0; i < y.length; i++) y[i] = s.f2(u[s.su ? 0 : i], v[s.sv ? 0 : i]); return; }
    if (s.cx) {
      if (s.abs) { for (let i = 0; i < y.length; i++) y[i] = Math.hypot(u[2 * i], u[2 * i + 1]); return; }
      for (let i = 0; i < y.length / 2; i++) s.cf(u[2 * i], u[2 * i + 1], y, i);
      return;
    }
    for (let i = 0; i < y.length; i++) y[i] = s.f1(u[i]);
  },
};

/* ------------------------------ divisão e tabela 1-D ------------------------------ */
/**
 * divide: y = n / d por elemento, com broadcast escalar (como `product`). Complexos dividem como números complexos
 * ((a+jb)/(c+jd) = ((ac+bd) + j(bc−ad)) / (c²+d²)); entradas reais/int/bool dão saída real (divisão real, sem arredondamento).
 * Política de denominador nulo (parâmetro `zero`):
 *  - 'error' (padrão): erro de simulação com o id do bloco, o elemento e o instante (no passo seco de inicialização não lança: usa 0);
 *  - 'clamp': denominadores com |d| < eps são trocados por ±eps (real: +eps se d ≥ 0, −eps se d < 0; complexo: d·eps/|d|, e
 *    eps + 0j se d = 0); exige eps finito e > 0;
 *  - 'zero': y = 0 onde d = 0 (complexo: |d| = 0).
 */
const DIV_ZERO = ['error', 'clamp', 'zero'];
/** Denominador nulo sem clamp: 'zero' dá 0 (sem erro); 'error' lança fora do passo seco. */
function divNull(s, c, i) {
  if (s.zero === 'zero' || c.dry) return;
  throw new Error(`fastsim: ${s.id}: denominador nulo no elemento ${i + 1} em t = ${c.t} s (zero = 'error'; use 'clamp' ou 'zero')`);
}
BLOCKS.divide = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true,
  widths: (p, inW, c) => { const w = bwidth(inW, 2, c.id); return w === null ? null : [w]; },
  types: (p, inT) => [inT.slice(0, 2).some(isCx) ? 'complex' : 'real'],
  init: (p, c) => {
    const zero = String(p.zero ?? 'error');
    if (!DIV_ZERO.includes(zero)) throw new Error(`fastsim: ${c.id}: zero inválido '${p.zero}' (error, clamp, zero)`);
    const cxN = isCx(c.inT?.[0]), cxD = isCx(c.inT?.[1]);
    let eps = 0;
    if (zero === 'clamp') {
      eps = scalar(p.eps ?? 1e-9, 'eps', c.id);
      if (!(eps > 0) || !Number.isFinite(eps)) throw new Error(`fastsim: ${c.id}: eps deve ser finito e > 0 com zero = 'clamp' (recebido ${p.eps})`);
      if ((cxN || cxD) && !(eps * eps > 0)) throw new Error(`fastsim: ${c.id}: eps = ${eps} pequeno demais para divisão complexa (eps² deve ser > 0)`);
    }
    return { id: c.id, zero, eps, cxN, cxD, co: isCx(c.outT?.[0]), scN: c.inW[0] === 1, scD: c.inW[1] === 1 };
  },
  output: (s, ins, outs, c) => {
    const N = ins[0], D = ins[1], y = outs[0];
    if (s.co) {
      for (let i = 0; i < y.length / 2; i++) {
        const nr = cxAt(N, i, s.scN, s.cxN), ni = cyAt(N, i, s.scN, s.cxN);
        let dr = cxAt(D, i, s.scD, s.cxD), di = cyAt(D, i, s.scD, s.cxD);
        const m = Math.hypot(dr, di);
        if (m === 0) {
          if (s.zero === 'clamp') { dr = s.eps; di = 0; } else { divNull(s, c, i); y[2 * i] = 0; y[2 * i + 1] = 0; continue; }
        } else if (s.zero === 'clamp' && m < s.eps) { const k = s.eps / m; dr *= k; di *= k; }
        const m2 = dr * dr + di * di;
        y[2 * i] = (nr * dr + ni * di) / m2;
        y[2 * i + 1] = (ni * dr - nr * di) / m2;
      }
      return;
    }
    for (let i = 0; i < y.length; i++) {
      const n = N[s.scN ? 0 : i];
      let d = D[s.scD ? 0 : i];
      if (s.zero === 'clamp' && Math.abs(d) < s.eps) d = d >= 0 ? s.eps : -s.eps;   // inclui d = 0 (→ +eps)
      else if (d === 0) { divNull(s, c, i); y[i] = 0; continue; }
      y[i] = n / d;
    }
  },
};

/**
 * lut: tabela 1-D y = f(u) por elemento. Parâmetros `xtab` (estritamente crescente, ≥ 2 pontos) e `ytab` (mesmo comprimento), ambos
 * vetores (linha ou coluna). Os nomes não são `x`/`y` porque a forma textual (FAST-SIM-TEXT) não aceita parâmetro e porta com o mesmo nome. `method`: 'linear' (interpolação linear por partes), 'nearest' (ponto mais próximo; empate → ponto
 * superior) ou 'previous' (valor do nó à esquerda, degrau). `extrapolation` (u fora de [x₁, xₙ]): 'clamp' (valor do extremo),
 * 'linear' (prolonga o primeiro/último segmento linearmente, qualquer que seja `method`) ou 'error' (erro de simulação com o id).
 * Busca binária O(log n) por amostra; a tabela é validada na construção (validação de `interp1` do núcleo). Entrada complexa é erro
 * de compilação; saída real.
 */
const LUT_METHODS = ['linear', 'nearest', 'previous'], LUT_EXT = ['clamp', 'linear', 'error'];
/** Vetor de um parâmetro de tabela: número, linha ou coluna (matriz com mais de uma linha e mais de uma coluna é erro). */
function tableVec(v, name, id) {
  if (Array.isArray(v) && v.length > 1 && v.some((r) => Array.isArray(r) && r.length !== 1)) throw new Error(`fastsim: ${id}: '${name}' deve ser um vetor (linha ou coluna)`);
  return toVec(v);
}
/** Valor da tabela em q (escalar) com o método e a extrapolação de s; `i` = elemento (só para mensagens). */
function lutAt(s, q, c, i) {
  const x = s.x, y = s.y, last = x.length - 1;
  if (Number.isNaN(q)) return NaN;
  if (q < x[0] || q > x[last]) {
    if (s.ext === 'clamp') return q < x[0] ? y[0] : y[last];
    if (s.ext === 'error') {
      if (c.dry) return 0;
      throw new Error(`fastsim: ${s.id}: u = ${q} fora da tabela [${x[0]}, ${x[last]}] no elemento ${i + 1} em t = ${c.t} s (extrapolation = 'error')`);
    }
    const a = q < x[0] ? 0 : last - 1;   // 'linear': extensão do primeiro ou do último segmento
    return y[a] + (q - x[a]) * (y[a + 1] - y[a]) / (x[a + 1] - x[a]);
  }
  let lo = 0, hi = last;   // invariante: x[lo] ≤ q ≤ x[hi]; ao fim hi = lo + 1 (ou q = x[last])
  while (hi - lo > 1) { const mid = (lo + hi) >>> 1; if (x[mid] <= q) lo = mid; else hi = mid; }
  const x0 = x[lo], x1 = x[hi], y0 = y[lo], y1 = y[hi];
  if (s.method === 'previous') return q === x1 ? y1 : y0;
  if (s.method === 'nearest') return q - x0 < x1 - q ? y0 : y1;
  if (q === x1) return y1;
  return y0 + (q - x0) * (y1 - y0) / (x1 - x0);
}
const lutDimension = (p, id) => {
  const d = Number(p.dimension ?? 1);
  if (d !== 1 && d !== 2) throw new Error(`fastsim: ${id}: dimension deve ser 1 ou 2 (recebido '${p.dimension}')`);
  return d;
};
/** Matriz de `ztab`: linhas (number[][]) ou vetor achatado por linhas com ny·nx elementos; devolve linhas. */
function tableRows(v, nx, ny, id) {
  if (Array.isArray(v) && v.length && Array.isArray(v[0])) return v.map((r) => Array.from(r));
  const a = toVec(v);
  if (a.length !== nx * ny) throw new Error(`fastsim: ${id}: ztab deve ter ${ny} linha(s) por ${nx} coluna(s) (nx = ${nx} em xtab, ny = ${ny} em ytab), recebido ${a.length} elemento(s)`);
  return Array.from({ length: ny }, (_, j) => Array.from(a.subarray(j * nx, (j + 1) * nx)));
}
/** Valor da tabela 2-D em (qx, qy); `error` fora de qualquer eixo: erro com id, coordenadas, elemento e instante (0 no passo seco). */
function lut2At(s, qx, qy, c, i) {
  const g = s.grid;
  if (s.ext === 'error' && !(Number.isNaN(qx) || Number.isNaN(qy))) {
    if (qx < g.x[0] || qx > g.x[g.nx - 1] || qy < g.y[0] || qy > g.y[g.ny - 1]) {
      if (c.dry) return 0;
      throw new Error(`fastsim: ${s.id}: (u, v) = (${qx}, ${qy}) fora da tabela [${g.x[0]}, ${g.x[g.nx - 1]}] × [${g.y[0]}, ${g.y[g.ny - 1]}] no elemento ${i + 1} em t = ${c.t} s (extrapolation = 'error')`);
    }
  }
  return interp2Grid(g, qx, qy, s.method, s.ext === 'linear' ? 'linear' : 'clamp');
}
/**
 * lut (plano C4): `dimension` 1 (padrão/legado, entrada `u`) ou 2 (entradas `u` = X e `v` = Y, saída `y` = Z). 2-D: `xtab` (nx ≥ 2) e `ytab` (ny ≥ 2) são os eixos, estritamente
 * crescentes e finitos, e `ztab` tem ny linhas por nx colunas, ztab[j][i] = f(xtab[i], ytab[j]) (como `interp2` do núcleo); `method` linear (bilinear) ou nearest (empate → coordenada
 * maior); `previous` é só 1-D; `extrapolation` clamp / linear (prolonga a célula extrema, bilinear) / error. Tabela validada e achatada uma vez (`prepareGrid2`); busca binária
 * nos dois eixos por consulta, sem alocação. Domínio: contínuo (padrão/legado, bloco puro sem taxa) ou discreto (`Ts` número, expressão ou -1 para herdar; `offset`): consulta e
 * avaliação uma única vez por tick e saída real retida entre ticks, sem atraso de amostra (feedthrough). No discreto, uma excursão fora da tabela entre ticks não é consulta.
 */
BLOCKS.lut = {
  feedthrough: () => true,
  sampleTime: (p) => (String(p?.domain ?? 'continuous') === 'discrete' ? Number(p.Ts) : 0), pure: true,
  widths: (p, inW, c) => {
    if (lutDimension(p, c.id) === 1) return inW[0] === undefined ? null : [inW[0]];
    const w = bwidth(inW, 2, c.id); return w === null ? null : [w];
  },
  init: (p, c) => {
    const dim = lutDimension(p, c.id), domain = String(p.domain ?? 'continuous').toLowerCase();
    if (domain !== 'continuous' && domain !== 'discrete') throw new Error(`fastsim: ${c.id}: domain deve ser continuous ou discrete`);
    if (domain === 'discrete') requireDiscreteTs(p, c.id);
    const method = String(p.method ?? 'linear'), ext = String(p.extrapolation ?? 'clamp');
    if (!LUT_METHODS.includes(method)) throw new Error(`fastsim: ${c.id}: method inválido '${p.method}' (linear, nearest, previous)`);
    if (!LUT_EXT.includes(ext)) throw new Error(`fastsim: ${c.id}: extrapolation inválida '${p.extrapolation}' (clamp, linear, error)`);
    const x = tableVec(p.xtab ?? '[0 1]', 'xtab', c.id), y = tableVec(p.ytab ?? '[0 1]', 'ytab', c.id);
    const st = { id: c.id, method, ext, dim, discrete: domain === 'discrete', ...(domain === 'discrete' ? schedule(p, c.dt, c.id, c.clock) : {}) };
    if (dim === 2) {
      if (method === 'previous') throw new Error(`fastsim: ${c.id}: method 'previous' só existe na tabela 1-D (use linear ou nearest com dimension = 2)`);
      if (x.length * y.length > MAX_GRID2_CELLS) throw new Error(`fastsim: ${c.id}: tabela 2-D grande demais (${x.length} × ${y.length} células; limite ${MAX_GRID2_CELLS})`);   // before building the rows
      try { st.grid = prepareGrid2(x, y, tableRows(p.ztab ?? '[0 0; 0 0]', x.length, y.length, c.id)); } catch (e) { throw new Error(e.message.startsWith('fastsim:') ? e.message : `fastsim: ${c.id}: tabela 2-D inválida: ${e.message}`); }
      st.sc = [c.inW[0] === 1, c.inW[1] === 1];
    } else {
      if (x.length < 2) throw new Error(`fastsim: ${c.id}: a tabela exige pelo menos 2 pontos (xtab tem ${x.length})`);
      if (y.length !== x.length) throw new Error(`fastsim: ${c.id}: xtab e ytab devem ter o mesmo número de pontos (${x.length} e ${y.length})`);
      try { interp1(x, y, x[0]); } catch (e) { throw new Error(`fastsim: ${c.id}: tabela inválida: ${e.message}`); }
      Object.assign(st, { x, y, sc: c.inW[0] === 1 });
    }
    if (st.discrete) { st.hold = new Float64Array(c.outW[0]); st.nx = new Float64Array(c.outW[0]); }
    return st;
  },
  output: (s, ins, outs, c) => {
    const y = outs[0];
    if (s.discrete && (c.stage || !hit(s, c.k))) { y.set(s.hold); return; }
    if (s.dim === 1) { const u = ins[0]; for (let i = 0; i < y.length; i++) y[i] = lutAt(s, u[s.sc ? 0 : i], c, i); }
    else { const u = ins[0], v = ins[1]; for (let i = 0; i < y.length; i++) y[i] = lut2At(s, u[s.sc[0] ? 0 : i], v[s.sc[1] ? 0 : i], c, i); }
    if (s.discrete) s.nx.set(y);
  },
  update: (s, ins, c) => { if (s.discrete && !c?.dry && !c?.stage && hit(s, c.k)) s.hold.set(s.nx); },
};

/**
 * sigswitch: y = u1 se criterion(ctrl) senão u3. criterion: '>=' (ctrl >= threshold), '>' (ctrl > threshold) ou '~=0' (ctrl ≠ 0; threshold ignorado). Larguras por broadcast escalar; dtype = tipo comum de u1 e u3 (complexo aceito neles, não em ctrl).
 * criterion 'index': chave de n posições (2 a 16; entradas u1..un, ctrl por último). O comando inteiro k (arredondado) escolhe u(k + 1 - base): `base` 0 (padrão: 0, 1, 2, ...) ou 1.
 * Comando real: arredonda para o inteiro mais próximo; fora de 0..n-1 (ou 1..n com base 1) vale a primeira ou a última entrada (limitado, sem erro; NaN = primeira). dtype = tipo comum de u1..un.
 */
const SWC = { '>=': (c, t) => c >= t, '>': (c, t) => c > t, '~=0': (c) => c !== 0 && c === c };   // NaN: false in all three (u3)
const swIndexOf = (p, id) => {
  const base = Number(p.base ?? 0);
  if (base !== 0 && base !== 1) throw new Error(`fastsim: ${id} (sigswitch): base inválida '${p.base}' (0 ou 1)`);
  return { n: nOf(p, id, 2), base };
};
BLOCKS.sigswitch = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true,
  widths: (p, inW, c) => {
    if (p.criterion === 'index') { const w = bwidth(inW, swIndexOf(p, c.id).n + 1, c.id); return w === null ? null : [w]; }
    const w = bwidth(inW, 3, c.id); return w === null ? null : [w];
  },
  types: (p, inT, c) => {
    const idx = p.criterion === 'index', n = idx ? swIndexOf(p, c.id).n : 1, ct = idx ? inT[n] : inT[1];
    if (ct === 'complex') throw new Error(`fastsim: ${c.id} (sigswitch): a entrada de controle (ctrl) deve ser real, int ou bool`);
    return [idx ? joinType(...inT.slice(0, n)) : joinType(inT[0], inT[2])];
  },
  init: (p, c) => {
    if (p.criterion === 'index') {
      const { n, base } = swIndexOf(p, c.id);
      return { index: true, n, base, sc: c.inW[n] === 1, sa: Array.from({ length: n }, (_, k) => c.inW[k] === 1), cx: Array.from({ length: n }, (_, k) => isCx(c.inT?.[k])), cxO: isCx(c.outT?.[0]), id: c.id };
    }
    const crit = String(p.criterion ?? '>='), f = SWC[crit];
    if (!f) throw new Error(`fastsim: ${c.id}: criterion inválido '${p.criterion}' (>=, >, ~=0, index)`);
    return { f, th: scalar(p.threshold ?? 0, 'threshold', c.id), sa: c.inW[0] === 1, sc: c.inW[1] === 1, sb: c.inW[2] === 1, cxA: isCx(c.inT?.[0]), cxB: isCx(c.inT?.[2]), cxO: isCx(c.outT?.[0]) };
  },
  output: (s, ins, outs, c) => {
    if (s.index) {
      const ct = ins[s.n], y = outs[0], w = y.length / (s.cxO ? 2 : 1);
      for (let i = 0; i < w; i++) {
        const raw = ct[s.sc ? 0 : i];
        let k = Math.round(raw) - s.base;
        if (!(k >= 0)) k = 0;   // abaixo da faixa ou NaN: primeira entrada
        else if (k >= s.n) k = s.n - 1;   // acima: última
        if (s.cxO) { y[2 * i] = cxAt(ins[k], i, s.sa[k], s.cx[k]); y[2 * i + 1] = cyAt(ins[k], i, s.sa[k], s.cx[k]); } else y[i] = ins[k][s.sa[k] ? 0 : i];
      }
      return;
    }
    const a = ins[0], ct = ins[1], b = ins[2], y = outs[0];
    if (s.cxO) {
      for (let i = 0; i < y.length / 2; i++) {
        const t = s.f(ct[s.sc ? 0 : i], s.th);
        y[2 * i] = t ? cxAt(a, i, s.sa, s.cxA) : cxAt(b, i, s.sb, s.cxB);
        y[2 * i + 1] = t ? cyAt(a, i, s.sa, s.cxA) : cyAt(b, i, s.sb, s.cxB);
      }
      return;
    }
    for (let i = 0; i < y.length; i++) y[i] = s.f(ct[s.sc ? 0 : i], s.th) ? a[s.sa ? 0 : i] : b[s.sb ? 0 : i];
  },
};

/**
 * Clarke (abc <-> αβ0) and Park (αβ0 <-> dq0) transforms; abc <-> dq0 is their composition. `scaling`: amplitude invariant (default) or power invariant.
 * `zeroseq` = 'yes' carries the zero-sequence component as the third element. `refaxis`: which axis lies on phase a (α) at theta = 0; `qaxis`: q leads or lags d by 90°.
 */
function clarkePark(from, to) {
  return {
    feedthrough: () => true, sampleTime: () => 0, algebraic: true,   // stateless algebra: carries the rate of its inputs like a pure block (`carriesRate`), without the early evaluation of `pure`
    widths: (p, inW, c) => {
      const n = from === 'abc' ? 3 : p.zeroseq === 'yes' ? 3 : 2;
      if (inW[0] !== undefined && inW[0] !== n) throw new Error(`fastsim: ${c.id}: a entrada ${from === 'ab' ? 'αβ' : from} deve ter largura ${n}`);
      return [to === 'abc' ? 3 : p.zeroseq === 'yes' ? 3 : 2];
    },
    init: (p) => ({p: {scaling: p.scaling, zeroseq: p.zeroseq, refaxis: p.refaxis, qaxis: p.qaxis}, ab: new Float64Array(3)}),
    output: (s, ins, outs) => {
      const p = s.p, x = ins[0], y = outs[0], ab = s.ab, power = p.scaling === 'power';
      // input -> αβ0
      if (from === 'abc') clarke(x, ab, power);
      else if (from === 'ab') { ab[0] = x[0]; ab[1] = x[1]; ab[2] = x.length > 2 ? x[2] : 0; }
      else {
        const [d, q] = parkAxes(p, ins[1][0]);
        dqToAlphaBeta(x[0], x[1], d, q, ab); ab[2] = x.length > 2 ? x[2] : 0;
      }
      // αβ0 -> output
      if (to === 'abc') { iclarke(ab[0], ab[1], ab[2], y, power); return; }
      if (to === 'dq') {
        const [d, q] = parkAxes(p, ins[1][0]);
        alphaBetaToDq(ab[0], ab[1], d, q, y);
      } else { y[0] = ab[0]; y[1] = ab[1]; }
      if (y.length > 2) y[2] = ab[2];
    },
  };
}
for (const [type, from, to] of [['abc2ab', 'abc', 'ab'], ['ab2abc', 'ab', 'abc'], ['abc2dq', 'abc', 'dq'], ['dq2abc', 'dq', 'abc'], ['ab2dq', 'ab', 'dq'], ['dq2ab', 'dq', 'ab']]) BLOCKS[type] = clarkePark(from, to);

/**
 * Núcleo do `cpl_ac3` (carga/gerador de potência constante trifásico a três fios; `expandCplAc`, cpl-ac.js): entradas `vab`, `vbc` (tensões de linha medidas),
 * `theta` (rad, externo) e as referências externas `P`, `Q`, `FP` que a forma e as caixas pedirem; saídas `iab`, `ibc`, `ica` (correntes das três fontes em triângulo).
 * Convenção passiva (P e Q > 0 absorvem); `pdir`, `qdir` dão o sentido; com pino externo o sinal da entrada inverte o sentido configurado.
 * Formulação alinhada (padrão) ou exata (`pqform`), saturação no domínio das potências (seção 3.9 do plano). Sem passagem de estado.
 */
const asOn = (v) => v === true || v === 'true';
/** Parte comum dos núcleos `cpl_ac3_core` e `cpl_ac1_core`: validação dos parâmetros, sentidos e referências constantes de P, Q e FP. */
function cplRefSetup(p, c, ins) {
  const at = (k) => ins.indexOf(k), pqmode = p.pqmode ?? 'pq';
  const need = (name, v, ok) => { if (!ok(v)) throw new Error(`fastsim: ${c.id}: ${name} inválido`); return v; };
  const Imax = need('Imax', Number(p.Imax), (v) => v > 0 && Number.isFinite(v)), Vmin = need('Vmin', Number(p.Vmin ?? 0), (v) => v >= 0 && Number.isFinite(v));
  const Slim = p.Slim === undefined || p.Slim === '' ? 0 : need('Slim', Number(p.Slim), (v) => v >= 0 && Number.isFinite(v));   // vazio ou 0 = sem limite
  const mag = (name, v) => need(name, Number(v), (x) => x >= 0 && Number.isFinite(x));
  return {
    at, pqmode, Imax, Vmin, Slim, zip: zipConfig(p, c.id), priority: effectivePriority(p.priority ?? 'auto', pqmode),
    sigmaP: p.pdir === 'gen' ? -1 : 1, sigmaQ: p.qdir === 'cap' ? -1 : 1,
    cP: asOn(p.extP) ? null : mag('P', p.P ?? 0), cQ: asOn(p.extQ) ? null : mag('Q', p.Q ?? 0),
    cFP: asOn(p.extFP) ? null : need('FP', Number(p.FP ?? 1), (x) => x > 0 && x <= 1),
  };
}
/** Potências efetivas (P, Q) do passo: constantes ou lidas dos pinos. */
function cplRefPowers(s, ins) {
  const get = (k, fallback) => { const j = s.at(k); return j < 0 ? fallback : ins[j][0]; };
  return [requestedPowers({ pqmode: s.pqmode, sigmaP: s.sigmaP, sigmaQ: s.sigmaQ }, { P: s.cP ?? get('P', 0), Q: s.cQ ?? get('Q', 0), FP: s.cFP ?? get('FP', 1) }), get];
}
/** Janela e frequência do ângulo interno (`angle` = int). */
function cplOwnAngle(p, c) {
  const f = Number(p.f ?? 60);
  if (!(f > 0 && Number.isFinite(f))) throw new Error(`fastsim: ${c.id}: f inválido`);
  try { return { f, Gd: Number(p.Gd) || 0, win: new AmpWindow(c.dt, f, 64, 1), neg: new AmpWindow(c.dt, f, 64, 1) }; } catch (e) { throw new Error(`fastsim: ${c.id}: ${e.message}`); }
}
BLOCKS.cpl_ac3_core = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: () => [1, 1, 1],
  init: (p, c) => ({ ...cplRefSetup(p, c, ['vab', 'vbc', ...cplAc3Inputs(p)]), pqform: p.pqform === 'exact' ? 'exact' : 'aligned', i: new Float64Array(3), d: new Float64Array(3), ...(internalAngle(p) ? cplOwnAngle(p, c) : {}) }),
  output: (s, ins, outs) => {
    if (s.win) {   // ângulo interno: o fasor de sequência positiva da janela no lugar da tensão instantânea
      if (!s.win.ready) { for (const y of outs) y[0] = 0; return; }   // partida: só o resistor de amortecimento
      const V = Math.sqrt(3) * s.win.Vhat, a = 2 * Math.PI * s.f * s.win.t + s.win.delta, [P, Q] = cplRefPowers(s, ins)[0];
      cplAc3Currents({ vab: V * Math.cos(a + Math.PI / 6), vbc: V * Math.cos(a - Math.PI / 2), theta: a, P, Q, Imax: s.Imax, Slim: s.Slim, Vmin: s.Vmin, priority: s.priority, zip: s.zip }, s.i);
      // desconta a corrente que o resistor de amortecimento já absorve da fundamental (sequências positiva e negativa)
      const b = 2 * Math.PI * s.f * s.win.t + s.neg.delta, al = s.win.Vhat * Math.cos(a) + s.neg.Vhat * Math.cos(b), be = s.win.Vhat * Math.sin(a) - s.neg.Vhat * Math.sin(b), h = Math.sqrt(3) / 2;
      s.i[0] -= s.Gd * al; s.i[1] -= s.Gd * (h * be - al / 2); s.i[2] -= s.Gd * (-h * be - al / 2);
      deltaCurrents(s.i, s.d);
      outs[0][0] = s.d[0]; outs[1][0] = s.d[1]; outs[2][0] = s.d[2];
      return;
    }
    const [[P, Q], get] = cplRefPowers(s, ins);
    cplAc3Currents({ vab: ins[0][0], vbc: ins[1][0], theta: get('theta', 0), P, Q, Imax: s.Imax, Slim: s.Slim, Vmin: s.Vmin, pqform: s.pqform, priority: s.priority, zip: s.zip }, s.i);
    deltaCurrents(s.i, s.d);
    outs[0][0] = s.d[0]; outs[1][0] = s.d[1]; outs[2][0] = s.d[2];
  },
  update: (s, ins, c) => {
    if (c.dry || !s.win) return;
    const vab = ins[0][0], vbc = ins[1][0];   // α = va (soma nula), β = (vb − vc)/√3 = vbc/√3
    const al = (2 * vab + vbc) / 3, be = vbc / Math.sqrt(3), axis = 2 * Math.PI * s.f * s.win.t;
    s.win.pushVector(al, be, axis, s.f); s.neg.pushVector(al, -be, axis, s.f);
  },
};
/**
 * Núcleo do `cpl_ac1` (monofásico; `expandCplAc`): entradas `v` (tensão medida), `theta` (rad, externo), `amp` (se `ampsrc = ext`), `f` (se `extF`) e as referências P, Q, FP;
 * saída `i` (corrente absorvida em `a`). Amplitude V̂: `internal` (janela de meio ciclo com θ externo e f efetiva; corrente zero até a janela encher), `ext` (pino, como a saída
 * `amp` da PLL) ou `nominal` (`Vnom`, deixa de ser potência constante). A janela e a frequência efetiva são estado: atualizados em `update` com a amostra do passo.
 */
BLOCKS.cpl_ac1_core = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: () => [1],
  init: (p, c) => {
    const ampsrc = ['internal', 'ext', 'nominal'].includes(p.ampsrc) ? p.ampsrc : 'internal', f = Number(p.f ?? 60);
    if (!(f > 0 && Number.isFinite(f))) throw new Error(`fastsim: ${c.id}: f inválido`);
    const Vnom = Number(p.Vnom ?? 311);
    if (ampsrc === 'nominal' && !(Vnom > 0 && Number.isFinite(Vnom))) throw new Error(`fastsim: ${c.id}: Vnom inválido`);
    const s = { ...cplRefSetup(p, c, ['v', ...cplAc1Inputs(p)]), ampsrc, f, Vnom, own: internalAngle(p), Gd: Number(p.Gd) || 0, extF: asOn(p.extF) && ampsrc === 'internal', warn: c.warn, warned: { rej: false, short: false }, win: ampsrc === 'internal' ? (() => { try { return new AmpWindow(c.dt, f, 64, internalAngle(p) ? 1 : 0.5); } catch (e) { throw new Error(`fastsim: ${c.id}: ${e.message}`); } })() : null, fEff: f };
    return s;
  },
  output: (s, ins, outs) => {
    const [[P, Q], get] = cplRefPowers(s, ins);
    const Vhat = s.ampsrc === 'ext' ? Math.max(0, get('amp', 0)) : s.ampsrc === 'nominal' ? s.Vnom : s.win.Vhat;
    if (s.win && !s.win.ready) { outs[0][0] = 0; return; }   // partida da estimativa interna: corrente zero até a janela encher
    const theta = s.own ? 2 * Math.PI * s.f * s.win.t + s.win.delta : get('theta', 0);
    outs[0][0] = cplAc1Current({ Vhat, theta, P, Q, Imax: s.Imax, Slim: s.Slim, Vmin: s.Vmin, priority: s.priority, zip: s.zip }).i - (s.own ? s.Gd * Vhat * Math.cos(theta) : 0);   // o resistor de amortecimento já absorve a parcela dele
  },
  update: (s, ins, c) => {
    if (c.dry || !s.win) return;
    const j = s.at('f'), fin = s.extF && j >= 0 ? ins[j][0] : NaN, k = s.at('theta');
    s.fEff = effectiveFrequency(s.f, fin);
    s.win.push(ins[0][0], s.own ? 2 * Math.PI * s.f * s.win.t : k < 0 ? 0 : ins[k][0], s.fEff);
    if (s.win.rejectedF && !s.warned.rej) { s.warned.rej = true; s.warn?.(`${c.id}: o passo dt = ${s.win.dt} s não resolve a frequência externa de ${s.win.rejectedF} Hz (dt ≤ 1/(8f) = ${1 / (8 * s.win.rejectedF)} s); a janela do estimador mantém a frequência nominal`); }
    if (s.win.truncated && !s.warned.trunc) { s.warned.trunc = true; s.warn?.(`${c.id}: a janela de meio ciclo excede o histórico guardado após uma mudança abrupta de frequência; a amplitude estimada é provisória`); }
    if (s.win.shortWindow && !s.warned.short) { s.warned.short = true; s.warn?.(`${c.id}: a janela de meio ciclo ficou insuficiente após uma mudança abrupta de frequência; a corrente é zero até a janela voltar a encher`); }
  },
};

/* ------------------------------ script ------------------------------ */
const asNum = (v) => (v instanceof Float64Array || Array.isArray(v) ? (v.length === 1 ? v[0] : Float64Array.from(v)) : v);
const isCxVal = (v) => v !== null && typeof v === 'object' && !(v instanceof Float64Array) && !Array.isArray(v) && v.im !== undefined;
const lenOf = (v) => (typeof v === 'number' ? 1 : isCxVal(v) ? (typeof v.re === 'number' ? 1 : v.re.length) : v.length);
/**
 * Assinatura da chamada: `[y1..ym(, S)] = fn(u1..un(, t)(, S)(, args...)`. `S` só existe com o parâmetro `state` (compatibilidade);
 * sem `state` as funções guardam estado em `persistent` (um contexto de execução por bloco). `t` entra quando o nº de entradas
 * declarado da função o comporta (nin_declarado - n - |S| - |args| >= 1; sem `varargin`); se a aridade for desconhecida ou houver
 * `varargin`, vale `withTime` (padrão 1); com `state` o `t` entra sempre. Retorna {withT, hasS, extra} ou lança erro de aridade.
 */
function scriptSig(p, c, nin) {
  const hasS = c.S0 !== undefined, na = (c.A ?? []).length, ar = c.scriptHost?.arity?.(String(p.fn));
  let withT = hasS || !['0', 'false', 'no'].includes(String(p.withTime ?? '1').toLowerCase());
  if (ar && !ar.varargin) {
    const spare = ar.nin - nin - (hasS ? 1 : 0) - na;
    if (spare < 0 && !hasS) throw new Error(`fastsim: ${c.id}: '${p.fn}' declara ${ar.nin} entrada(s), mas o bloco passa ${nin} sinal(is)${na ? ` + ${na} arg(s)` : ''}`);
    if (!hasS) withT = spare >= 1;
  }
  return { withT, hasS };
}
/**
 * script: `[y1..ym, S] = fn(u1..un, t, S)` (com `state`) ou `[y1..ym] = fn(u1..un[, t])` (sem; ver scriptSig); entradas escalares chegam como número, vetores como Float64Array (coluna).
 * A largura das saídas é descoberta por uma chamada com entradas nulas em t=0 (sem contar nas estatísticas). Ts=0: a cada passo;
 * senão nos instantes de amostragem, segurando as saídas. Chamado em `output` (uma vez por passo): S é confirmado ali.
 */
BLOCKS.script = {
  feedthrough: () => true,
  sampleTime: (p) => Number(p.Ts ?? 0),
  widths: (p, inW, c) => {
    const nin = Number(p.nin ?? inW.length), nout = Number(p.nout ?? 1);
    if (!known(inW.slice(0, nin))) return null;
    if (!c.scriptHost) return Array(nout).fill(1);
    const sg = scriptSig(p, c, nin);
    const probe = (value) => {   // one trial call with every input element equal to `value`
      const v = (w) => (w === 1 ? value : new Float64Array(w).fill(value));
      const args = inW.slice(0, nin).map((w, k) => (isCx(c.inT?.[k]) ? { re: v(w), im: v(w) } : v(w)));
      if (sg.withT) args.push(0);
      if (sg.hasS) args.push(cloneS(c.S0));
      for (const a of c.A ?? []) args.push(a);
      return c.scriptHost.call(String(p.fn), args, nout + (sg.hasS ? 1 : 0), { probe: true });
    };
    let r;
    try {
      try { r = probe(0); } catch (e) {
        if (!p.equation) throw e;
        // an equation that has no value at zero (sqrt(x1 - 1)): NaN passes through the math functions and keeps the sizes; 1 as a last resort
        try { r = probe(NaN); } catch { r = probe(1); }
      }
    } catch (e) {
      // a chamada de sondagem usa entradas zero e pode falhar legitimamente (divisão, índice...): cai para saídas escalares
      c.warn?.(`${c.id}: sondagem de larguras de '${p.fn}' falhou (${e?.message ?? e}); assumindo ${nout} saída(s) escalar(es)`);
      return Array(nout).fill(1);
    }
    const ow = r.slice(0, nout).map(lenOf);
    ow.dtypes = r.slice(0, nout).map((v) => (isCxVal(v) ? 'complex' : 'real'));
    return ow;
  },
  complex: true,
  init: (p, c) => {
    const nin = Number(p.nin ?? c.inW.length), nout = Number(p.nout ?? c.outW.length);
    const host = c.scriptHost;
    if (!host) throw new Error(`fastsim: ${c.id}: bloco script exige scriptHost`);
    const sg = scriptSig(p, c, nin), extra = c.A ?? [];
    return {
      host, caller: host.bind?.(), fn: String(p.fn), label: p.equation ? c.id : String(p.fn), nin, nout, hasS: sg.hasS, withT: sg.withT, S: sg.hasS ? cloneS(c.S0) : 0, extra,
      args: new Array(nin + (sg.withT ? 1 : 0) + (sg.hasS ? 1 : 0) + extra.length),
      cxIn: Array.from({ length: nin }, (_, k) => isCx(c.inT?.[k])), cxOut: c.outW.map((_, j) => isCx(c.outT?.[j])),
      held: c.outW.map((w, j) => new Float64Array(sigLength(w, c.outT?.[j]))), ...schedule(p, c.dt, c.id, c.clock), calls: 0,
    };
  },
  output: (s, ins, outs, c) => {
    if (!c.dry && hit(s, c.k)) {
      const a = s.args;
      for (let i = 0; i < s.nin; i++) a[i] = s.cxIn[i] ? splitCx(ins[i]) : ins[i].length === 1 ? ins[i][0] : ins[i];
      let q = s.nin;
      if (s.withT) a[q++] = c.t;
      if (s.hasS) a[q++] = s.S;
      for (let i = 0; i < s.extra.length; i++) a[q++] = s.extra[i];
      const r = s.host.call(s.fn, a, s.nout + (s.hasS ? 1 : 0), { caller: s.caller });
      s.calls++;
      for (let j = 0; j < s.nout; j++) {
        const v = r[j], h = s.held[j];
        if (s.cxOut[j]) {
          if (isCxVal(v)) {
            const n = typeof v.re === 'number' ? 1 : v.re.length;
            if (2 * n !== h.length) throw new Error(`fastsim: ${s.label}: saída ${j + 1} mudou de largura (${h.length / 2} -> ${n})`);
            if (n === 1 && typeof v.re === 'number') { h[0] = v.re; h[1] = v.im; } else for (let i = 0; i < n; i++) { h[2 * i] = v.re[i]; h[2 * i + 1] = v.im[i]; }
          } else if (typeof v === 'number') { h[0] = v; h[1] = 0; } else for (let i = 0; i < v.length; i++) { h[2 * i] = v[i]; h[2 * i + 1] = 0; }
          continue;
        }
        if (isCxVal(v)) throw new Error(`fastsim: ${s.label}: saída ${j + 1} tornou-se complexa (era real na sondagem)`);
        if (typeof v === 'number') { if (h.length !== 1) throw new Error(`fastsim: ${s.label}: saída ${j + 1} mudou de largura`); h[0] = v; }
        else { if (v.length !== h.length) throw new Error(`fastsim: ${s.label}: saída ${j + 1} mudou de largura (${h.length} -> ${v.length})`); h.set(v); }
      }
      if (s.hasS) s.S = r[s.nout];
    }
    for (let j = 0; j < s.nout; j++) outs[j].set(s.held[j]);
  },
};
// The instance owns all C statics and its output is updated once per scheduler tick.
BLOCKS.simple_c = {
  feedthrough: () => true,
  sampleTime: p => Number(p.Ts),
  widths: (p,inW,c) => { if (!known(inW)) return null; if (inW.some(w => w !== 1)) throw new Error(`fastsim: ${c.id}: Simple C Function accepts scalar inputs only`); return Array(Number(p.nout)).fill(1); },
  init: (p,c) => {
    posFinite(Number(p.Ts), 'Ts', c.id);
    // named parameters (parNames) take the values of `args`, scalars; Ts is the effective period (an inherited one already resolved)
    const values = (c.A ?? []).map((v, i) => { const x = typeof v === 'number' ? v : v?.length === 1 ? v[0] : NaN; if (!Number.isFinite(x)) throw new Error(`fastsim: ${c.id}: Simple C Function: parameter ${i + 1} must be a finite scalar`); return x; });
    return {controller:createSimpleCInstance(p, {values, Ts: Number(p.Ts)}), held:c.outW.map(()=>new Float64Array(1)), lastTick:-1, ...schedule(p,c.dt,c.id,c.clock)}; },
  output: (s,ins,outs,c) => {
    if (!c.dry && hit(s,c.k) && s.lastTick !== c.k) { s.controller.step(ins,s.held); s.lastTick=c.k; }
    for(let i=0;i<outs.length;i++) outs[i].set(s.held[i]);
  },
};
// C Code Block (docs/C-CONTROLLER-ABI.md): the fast task runs at every tick of the block, the slow one every `slowRatio` ticks and first when both are due.
// Vector pins keep the width declared in `inNames` / `outNames` (`iabc[3]`); the outputs are held between ticks.
const controllerBlock = (create) => ({
  feedthrough: () => true,
  sampleTime: p => Number(p.Ts),
  widths: (p, inW, c) => {
    const r = cFunctionPorts(p);
    r.ins.forEach((x, i) => { if (inW[i] !== undefined && inW[i] !== x.width) throw new Error(`fastsim: ${c.id}: input ${x.name} has width ${x.width}, the signal has ${inW[i]}`); });
    return r.outs.map((x) => x.width);
  },
  init: (p, c) => {
    posFinite(Number(p.Ts), 'Ts', c.id);
    const values = (c.A ?? []).map((v, i) => { const x = typeof v === 'number' ? v : v?.length === 1 ? v[0] : NaN; if (!Number.isFinite(x)) throw new Error(`fastsim: ${c.id}: parameter ${i + 1} must be a finite scalar`); return x; });
    const {controller, slow} = create(p, {id: c.id, values, Ts: Number(p.Ts)});
    return {controller, slow, n: 0, held: c.outW.map((w) => new Float64Array(w)), lastTick: -1, ...schedule(p, c.dt, c.id, c.clock)};
  },
  output: (s, ins, outs, c) => {
    if (!c.dry && hit(s, c.k) && s.lastTick !== c.k) {
      s.controller.step(ins, s.held, {fast: true, slow: s.slow > 0 && s.n % s.slow === 0});
      s.n++; s.lastTick = c.k;
    }
    for (let i = 0; i < outs.length; i++) outs[i].set(s.held[i]);
  },
});
BLOCKS.c_function = controllerBlock(createCFunctionInstance);
// BlackBox Controller: the same, with the module imported instead of compiled from source (blackbox.js).
BLOCKS.blackbox = controllerBlock(createBlackBoxInstance);
/**
 * dsp: the Simulated DSP (docs/C-CONTROLLER-ABI.md, dsp-peripherals.js). ADC channels (inputs) -> program -> DAC channels (outputs), triggered every Ts (the ISR period).
 * The program is the C project of the block (`prog` = c), an imported module (blackbox) or none (each ADC channel goes to the DAC channel of the same number).
 * The program sees integer codes (or volts on the channels of `adcPhys`); the DAC turns what it writes into volts. The computational delay tConv + tComp
 * (a whole number of steps, shorter than Ts) is the time from the trigger to the update of the outputs: with a delay the block has no direct feedthrough.
 */
const dspProg = (p) => { const v = String(p.prog ?? 'c').trim().toLowerCase(); return v === 'blackbox' || v === 'none' ? v : 'c'; };
/** Number of PWM channels of a DSP (the last `npwm` outputs of the program) and of its DAC channels (the first ones). */
const dspSplit = (p) => { const nout = cFunctionPorts(p).outs.length, k = Number(p.npwm ?? 0) || 0; if (!Number.isInteger(k) || k < 0 || k > nout) throw new Error(`fastsim: npwm (${p.npwm}) must be an integer from 0 to nout (${nout})`); return { ndac: nout - k, npwm: k }; };
BLOCKS.sim_dsp = {
  feedthrough: (p) => !(Number(p.tConv ?? 0) + Number(p.tComp ?? 0) > 0),
  sampleTime: (p) => Number(p.Ts),
  types: (p) => { const { ndac, npwm } = dspSplit(p); return [...Array(ndac).fill('real'), ...Array(2 * npwm).fill('bool')]; },
  widths: (p, inW, c) => {
    const r = cFunctionPorts(p), { ndac, npwm } = dspSplit(p);
    for (const x of [...r.ins, ...r.outs]) if (x.width !== 1) throw new Error(`fastsim: ${c.id}: the pins of a DSP are scalar channels (${x.name} has width ${x.width})`);
    r.ins.forEach((x, i) => { if (inW[i] !== undefined && inW[i] !== 1) throw new Error(`fastsim: ${c.id}: ADC channel ${x.name} needs a scalar signal (width ${inW[i]})`); });
    return [...Array(ndac).fill(1), ...Array(2 * npwm).fill(1)];
  },
  init: (p, c) => {
    const Ts = posFinite(Number(p.Ts), 'Ts', c.id), prog = dspProg(p), nin = c.inW.length, { ndac, npwm } = dspSplit(p), nout = ndac + npwm;
    const trig = String(p.adcTrigger ?? 'valley').trim().toLowerCase(), off = dspOffset(p);
    if (!['valley', 'peak', 'offset'].includes(trig)) throw new Error(`fastsim: ${c.id}: adcTrigger must be valley, peak or offset (got ${p.adcTrigger})`);
    if (!(off >= 0 && off < Ts)) throw new Error(`fastsim: ${c.id}: the ADC trigger instant (${off} s) must be in [0, Ts) with Ts = ${Ts}`);
    const d = delaySteps(p.tConv ?? 0, p.tComp ?? 0, c.dt, Ts, c.id);
    if (d > 0 && c.clock) throw new Error(`fastsim: ${c.id}: a computational delay (tConv, tComp) needs the fixed step; it is not available with the event clock`);
    const adc = adcChannels(p, nin, c.id), dac = dacChannels(p, ndac, c.id);
    let controller = null, slow = 0;
    if (prog !== 'none') {
      const values = (c.A ?? []).map((v, i) => { const x = typeof v === 'number' ? v : v?.length === 1 ? v[0] : NaN; if (!Number.isFinite(x)) throw new Error(`fastsim: ${c.id}: parameter ${i + 1} must be a finite scalar`); return x; });
      ({ controller, slow } = (prog === 'c' ? createCFunctionInstance : createBlackBoxInstance)(p, { id: c.id, values, Ts }));
    }
    const zero = dac.map((ch) => ch.gain * ch.conv.volts(ch.conv.code(0)) + ch.offset);
    // PWM channels: a timer each (dsp-pwm.js) and the state of the dead-time pair, as in the pwm block
    const pw = [];
    if (npwm) {
      const td = scalar(p.pwmDead ?? 0, 'pwmDead', c.id);
      if (!(td >= 0 && Number.isFinite(td))) throw new Error(`fastsim: ${c.id}: pwmDead must be >= 0`);
      const phys = perChannel(p.pwmPhys, npwm, 'pwmPhys', c.id, 0), low = String(p.pwmActive ?? 'high').trim().toLowerCase() === 'low';
      const cfg = { fpwm: scalar(p.pwmFreq ?? 10000, 'pwmFreq', c.id), counts: Number(scalar(p.pwmCounts ?? 1000, 'pwmCounts', c.id)), type: String(p.pwmType ?? 'saw').trim().toLowerCase(), reload: String(p.pwmReload ?? 'valley').trim().toLowerCase(), quant: String(p.pwmQuant ?? 'signal').trim().toLowerCase() };
      for (let j = 0; j < npwm; j++) pw.push({ ch: createPwmChannel(cfg, c.id), phys: !!phys[j], inv: low ? 1 : 0, ps: { td, overlap: false, eps: Math.min(1e-6 * c.dt, td / 4), raw: new Int8Array(1).fill(-1), tch: new Float64Array(1).fill(-Infinity) } });
      const Tc = pw[0].ch.Tc, m = Ts / Tc;
      if (Math.abs(m - Math.round(m)) > 1e-6 * m || Math.round(m) < 1) throw new Error(`fastsim: ${c.id}: the interrupt period Ts = ${Ts} must be a whole number of PWM periods (1/pwmFreq = ${Tc})`);
    }
    return { adc, dac, ndac, d, controller, slow, n: 0, lastTick: -1, pending: null, pw, codes: adc.map(() => new Float64Array(1)), prog: Array.from({ length: nout }, () => new Float64Array(1)),
      next: Float64Array.from(zero), hold: Float64Array.from(zero), nextPwm: new Float64Array(npwm), ...schedule({ ...p, offset: dspOffset(p) }, c.dt, c.id, c.clock) };
  },
  output: (s, ins, outs, c) => {
    if (!c.dry) for (const q of s.pw) q.ch.advance(c.t, null);   // the timer reaches the step (in event mode `events` already took it there)
    if (s.d === 0) { if (!c.dry && hit(s, c.k) && s.lastTick !== c.k) { dspRun(s, ins); s.hold.set(s.next); dspWritePwm(s); s.lastTick = c.k; } }
    else if (s.pending !== null && c.k >= s.pending) { s.hold.set(s.next); dspWritePwm(s); s.pending = null; }
    for (let i = 0; i < s.ndac; i++) outs[i][0] = s.hold[i];
    for (let j = 0; j < s.pw.length; j++) { const q = s.pw[j]; outputPair(q.ps, 0, q.ch.level ^ q.inv, [outs[s.ndac + 2 * j], outs[s.ndac + 2 * j + 1]], c); }
  },
  update: (s, ins, c) => {
    if (s.d > 0 && !c.dry && hit(s, c.k) && s.lastTick !== c.k) { dspRun(s, ins); s.pending = c.k + s.d; s.lastTick = c.k; }
  },
  // exact edges of the PWM channels inside the step (switching events): the timer is closed form, so the instants do not depend on the step
  events: (s, samples, c, emit) => {
    s.pw.forEach((q, j) => {
      if (q.ps.raw[0] < 0) return;
      const edges = [], port = (p, e, tau, v) => emit(s.ndac + 2 * j + p, 0, tau, v);
      q.ch.advance(c.t + c.dt, (t, lv) => edges.push([Math.min(c.dt, Math.max(0, t - c.t)), lv ^ q.inv]));
      for (const [tau, lv] of edges) pairEdge(q.ps, 0, c, port, tau, lv);
      pairEdge(q.ps, 0, c, port, c.dt);
    });
  },
};
/** One trigger of the DSP: the ADC reads the inputs, the program runs (fast task, and the slow one every `slow` triggers), the DAC converts into s.next, the PWM duties into s.nextPwm. */
function dspRun(s, ins) {
  for (let i = 0; i < s.adc.length; i++) s.codes[i][0] = adcRead(s.adc[i], ins[i][0]);
  if (s.controller) s.controller.step(s.codes, s.prog, { fast: true, slow: s.slow > 0 && s.n % s.slow === 0 });
  else for (let j = 0; j < s.prog.length; j++) {   // no program: ADC channel j goes to DAC channel j (code to code, volts to volts; a physical channel on one side only is converted through volts); a PWM channel takes the fraction of full scale of the ADC channel with its number (as a fraction with pwmPhys, in counts without)
    const a = s.adc[j], x = j < s.codes.length ? s.codes[j][0] : 0;
    if (j < s.ndac) { const d = s.dac[j]; s.prog[j][0] = !a || !d || a.phys === d.phys ? x : a.phys ? d.conv.code(x) : a.conv.volts(x); }
    else s.prog[j][0] = j >= s.codes.length ? 0 : (a.phys ? (x - a.conv.lo) / (a.conv.hi - a.conv.lo) : x / a.conv.top) * (s.pw[j - s.ndac].phys ? 1 : s.pw[j - s.ndac].ch.N);
  }
  for (let j = 0; j < s.dac.length; j++) s.next[j] = dacWrite(s.dac[j], s.prog[j][0]);
  for (let j = 0; j < s.pw.length; j++) { const v = s.prog[s.ndac + j][0]; s.nextPwm[j] = s.pw[j].phys ? v * s.pw[j].ch.N : v; }
  s.n++;
}
/** The program's PWM values reach the shadow registers when the outputs are updated (after the computational delay). */
function dspWritePwm(s) { for (let j = 0; j < s.pw.length; j++) s.pw[j].ch.write(s.nextPwm[j]); }
/* ------------------------------ nlss: espaço de estados não linear ------------------------------ */
/**
 * nlss (Non-linear state space; no espírito da S-Function do Simulink e do NonlinearIOSystem do python-control), escrito em EEVL Scripts:
 *   contínuo (`domain: 'continuous'`):  ẋ = f(x, u, t, args…),  y = g(x, u, t, args…)   (o solver integra x: `method` rk4 | heun | rosenbrock | euler, multistage.js)
 *   discreto (`domain: 'discrete'`):    x[k+1] = f(x, u, k, args…),  y = g(x, u, k, args…)   (nos instantes offset + k·Ts; saída segurada entre amostras)
 * `fn` (padrão `f`) e `gn` (padrão `g`) são funções de `scripts.functions`; `gn` vazio ⇒ y = x. As funções recebem x e u como número (largura 1)
 * ou vetor coluna; u é a concatenação das `nin` entradas; devolvem um vetor com `n` (f) ou `nout` (g) elementos. `x0` define n. As `nout` saídas são escalares.
 * Sem passagem direta (`feedthrough: 'no'`, padrão) g recebe u = 0 e a saída só depende de x: não há laço algébrico. Com `feedthrough: 'yes'` g vê u do passo.
 * Contínuo com feedthrough: dentro dos estágios do solver a saída g usa a entrada do passo (retida), pois o bloco não entra no laço re-executado.
 */
const nlssDiscrete = (p) => String(p.domain ?? 'continuous').toLowerCase() === 'discrete';
const nlssFeed = (p) => ['yes', 'true', '1', 'on'].includes(String(p.feedthrough ?? 'no').toLowerCase());
export const NLSS_METHODS = Object.freeze(['rk4', 'heun', 'rosenbrock', 'euler']);
function nlssCall(s, name, x, u, tm, want, what) {
  const a = s.args; a[0] = x.length === 1 ? x[0] : Float64Array.from(x); a[1] = u.length === 1 ? u[0] : Float64Array.from(u); a[2] = tm;
  const r = s.host.call(name, a, 1, { caller: s.caller })[0];
  if (isCxVal(r)) throw new Error(`fastsim: ${s.id}: '${name}' (${what}) devolveu valor complexo; o bloco nlss é real`);
  const v = typeof r === 'number' ? [r] : r;
  if (!v || v.length !== want) throw new Error(`fastsim: ${s.id}: '${name}' (${what}) devolveu ${v ? v.length : 0} elemento(s); esperado ${want}`);
  for (let i = 0; i < want; i++) if (!Number.isFinite(v[i])) throw new Error(`fastsim: ${s.id}: '${name}' (${what}) devolveu valor não finito no elemento ${i + 1} (t = ${tm})`);
  return v;
}
function nlssGather(s, ins) { let q = 0; for (let i = 0; i < ins.length; i++) { const v = ins[i]; for (let j = 0; j < v.length; j++) s.u[q++] = v[j]; } return s.u; }
function nlssOutputs(s, ins, tm, dst) {
  const u = s.feed ? nlssGather(s, ins) : s.u0;
  const y = s.gn ? nlssCall(s, s.gn, s.x, u, tm, s.nout, 'saída') : s.x;
  for (let j = 0; j < s.nout; j++) dst[j][0] = y[j];
}
BLOCKS.nlss = {
  feedthrough: (p) => nlssFeed(p), sampleTime: (p) => (nlssDiscrete(p) ? Number(p.Ts) : 0), extrap: true,
  widths: (p) => Array(Math.max(1, Number(p.nout ?? 1))).fill(1),
  init: (p, c) => {
    const host = c.scriptHost;
    if (!host) throw new Error(`fastsim: ${c.id}: bloco nlss exige scriptHost`);
    const disc = nlssDiscrete(p), x0 = Array.from(toVec(p.x0 ?? 0)), n = x0.length;
    const fn = String(p.fn ?? 'f').trim(), gn = String(p.gn ?? 'g').trim(), nout = c.outW.length, extra = c.A ?? [];
    const nu = c.inW.reduce((a, b) => a + b, 0), method = String(p.method ?? 'rk4').toLowerCase();
    if (!fn && n > 0) throw new Error(`fastsim: ${c.id}: nlss com estados exige a função de estado (fn)`);
    if (!gn && nout !== n) throw new Error(`fastsim: ${c.id}: sem função de saída (gn vazio) y = x: nout (${nout}) deve ser igual ao nº de estados (${n})`);
    if (!disc && !NLSS_METHODS.includes(method)) throw new Error(`fastsim: ${c.id}: method '${p.method}' inválido (${NLSS_METHODS.join(', ')})`);
    for (const nm of [fn, gn]) {
      const ar = nm && host.arity?.(nm);
      if (ar && !ar.varargin && ar.nin !== 3 + extra.length) throw new Error(`fastsim: ${c.id}: '${nm}' declara ${ar.nin} entrada(s); o bloco nlss passa 3 (x, u, t) + ${extra.length} arg(s)`);
    }
    const s = { id: c.id, host, caller: host.bind?.(), fn, gn, n, nout, feed: nlssFeed(p), x: Float64Array.from(x0.length ? x0 : []), u: new Float64Array(nu), u0: new Float64Array(nu),
      args: new Array(3 + extra.length), disc, ms: disc || n === 0 ? null : method, hold: Array.from({ length: nout }, () => new Float64Array(1)), idx: 0, calls: 0, ...(disc ? schedule(p, c.dt, c.id, c.clock) : {}) };
    for (let i = 0; i < extra.length; i++) s.args[3 + i] = extra[i];
    return s;
  },
  output: (s, ins, outs, c) => {
    if (s.disc) {
      if (!c.dry && hit(s, c.k)) { nlssOutputs(s, ins, s.idx, s.hold); s.calls++; }
      for (let j = 0; j < s.nout; j++) outs[j][0] = s.hold[j][0];
      return;
    }
    nlssOutputs(s, ins, c.t, outs); s.calls++;
  },
  update: (s, ins, c) => {
    if (!s.disc || c.dry || !hit(s, c.k)) return;
    if (s.n > 0) { const nx = nlssCall(s, s.fn, s.x, nlssGather(s, ins), s.idx, s.n, 'estado'); for (let i = 0; i < s.n; i++) s.x[i] = nx[i]; }
    s.idx++;
  },
  /** Derivada ẋ = f(x, u, t) com as entradas atuais (usada pelo solver multiestágio, multistage.js). */
  deriv: (s, ins, t, f, off) => { const d = nlssCall(s, s.fn, s.x, nlssGather(s, ins), t, s.n, 'estado'); for (let i = 0; i < s.n; i++) f[off + i] = d[i]; },
};
/** [re,im] intercalado -> {re, im} (número se largura 1; senão Float64Array) para o runtime do EEVL Scripts. */
function splitCx(u) {
  if (u.length === 2) return { re: u[0], im: u[1] };
  const n = u.length / 2, re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) { re[i] = u[2 * i]; im[i] = u[2 * i + 1]; }
  return { re, im };
}
function cloneS(v) { return typeof v === 'number' ? v : Float64Array.from(toVec(v)); }
export { asNum as _asNum };

/* ------------------------------ tipos de dados ------------------------------ */
/** real2complex: z = re + j·im (largura por broadcast). */
BLOCKS.real2complex = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW, c) => { const w = bwidth(inW, 2, c.id); return w === null ? null : [w]; },
  types: () => ['complex'],
  init: (p, c) => ({ sa: c.inW[0] === 1, sb: c.inW[1] === 1 }),
  output: (s, ins, outs) => {
    const a = ins[0], b = ins[1], y = outs[0], w = y.length / 2;
    for (let i = 0; i < w; i++) { y[2 * i] = a[s.sa ? 0 : i]; y[2 * i + 1] = b[s.sb ? 0 : i]; }
  },
};
/** Número (real/int/complexo) -> partes: converte a entrada real para complexo (im = 0) implicitamente; bool não é aceito. */
const zin = (u, i, cx) => (cx ? [u[2 * i], u[2 * i + 1]] : [u[i], 0]);
/** complex2real: (re, im) = z. */
BLOCKS.complex2real = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true, complexPorts: [0],
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0], inW[0]]),
  types: () => ['real', 'real'],
  init: (p, c) => ({ cx: isCx(c.inT?.[0]) }),
  output: (s, ins, outs) => { const z = ins[0], a = outs[0], b = outs[1]; for (let i = 0; i < a.length; i++) { const [re, im] = zin(z, i, s.cx); a[i] = re; b[i] = im; } },
};
/** abs_angle: |z| e ∠z (rad, atan2). */
BLOCKS.abs_angle = {
  feedthrough: () => true, sampleTime: () => 0, pure: true, complex: true, complexPorts: [0],
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0], inW[0]]),
  types: () => ['real', 'real'],
  init: (p, c) => ({ cx: isCx(c.inT?.[0]) }),
  output: (s, ins, outs) => { const z = ins[0], a = outs[0], b = outs[1]; for (let i = 0; i < a.length; i++) { const [re, im] = zin(z, i, s.cx); a[i] = Math.hypot(re, im); b[i] = Math.atan2(im, re); } },
};
/** absval: |z| de uma entrada complexa (bloco Funções complexas); o mesmo cálculo de mathfn com fn = abs, que também aceita reais. */
const absOnly = { fn: 'abs' };
BLOCKS.absval = {
  ...BLOCKS.mathfn,
  widths: (p, inW, c) => BLOCKS.mathfn.widths(absOnly, inW, c),
  types: (p, inT, c) => BLOCKS.mathfn.types(absOnly, inT, c),
  init: (p, c) => {
    if (!isCx(c.inT?.[0])) throw new Error(`fastsim: ${c.id}: o valor absoluto das funções complexas exige entrada complexa (para sinal real use a Função matemática, fn = abs)`);
    return BLOCKS.mathfn.init(absOnly, c);
  },
};
/** datatype: converte para `to` ∈ bool (≠0), int (arredonda; `round`: round|floor|ceil|trunc), real (identidade) ou complex (im = 0). */
const ROUND = { round: Math.round, floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc };
BLOCKS.datatype = {
  feedthrough: () => true, sampleTime: () => 0, pure: true,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  types: (p) => { const to = String(p.to ?? 'real'); if (!(to in RANK)) throw new Error(`fastsim: datatype: 'to' inválido '${to}' (bool, int, real, complex)`); return [to]; },
  init: (p, c) => {
    const to = String(p.to ?? 'real'), r = ROUND[String(p.round ?? 'round')];
    if (!r) throw new Error(`fastsim: ${c.id}: round inválido '${p.round}'`);
    return { to, r };
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    if (s.to === 'complex') { for (let i = 0; i < u.length; i++) { y[2 * i] = u[i]; y[2 * i + 1] = 0; } return; }
    for (let i = 0; i < y.length; i++) y[i] = s.to === 'bool' ? bool01(u[i]) : s.to === 'int' ? s.r(u[i]) : u[i];
  },
};

/** probe: sem saídas (o motor registra o sinal de entrada sob `name`). */
/**
 * from_file: signals read from a table (signal-file.js). `interp` 'steps' holds each sample until the next one; 'pwl' joins them with straight lines. Before the
 * first instant the output is the first sample and after the last one the last sample is held.
 */
BLOCKS.from_file = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p) => [fileTable(p).width], defaultWidth: 1,
  init: (p, c) => ({ ...fileTable(p, c.id), k: 0, pwl: p.interp !== 'steps', eps: 1e-6 * c.dt }),
  output: (s, ins, outs, c) => {
    const t = c.t + (c.left ? -s.eps : s.eps), y = outs[0];
    if (s.k >= s.t.length || s.t[s.k] > t) s.k = 0;
    while (s.k + 1 < s.t.length && s.t[s.k + 1] <= t) s.k++;
    const a = s.rows[s.k], b = s.rows[s.k + 1];
    const f = s.pwl && b && t > s.t[s.k] ? (c.t - s.t[s.k]) / (s.t[s.k + 1] - s.t[s.k]) : 0;
    for (let i = 0; i < y.length; i++) y[i] = f > 0 ? a[i] + f * (b[i] - a[i]) : a[i];
  },
};
function fileTable(p, id = 'from_file') {
  try { return signalTable(p.fileData, { timeColumn: p.timeColumn, Ts: Number(p.Ts) }); } catch (e) { throw new Error(`fastsim: ${id}: ${e.message}`); }
}
BLOCKS.probe = {
  feedthrough: () => false, sampleTime: () => 0, complex: true,
  widths: () => [],
  init: () => ({}),
  output: () => {},
};

/**
 * input: the value of a command of the shared Canvas (slider, switch, button...), read at each step. The command is applied by the engine at a step
 * boundary (`c.inputs`, see `commands` in engine.js) and held until the next one; before any command it holds `initial`. The block id is the channel.
 */
BLOCKS.input = {
  isInput: true,   // the engine recognizes the channels of the commands by this mark (the command widgets are aliases of the block)
  feedthrough: () => false, sampleTime: () => 0,
  channels: (id) => [id],   // the names a command may have
  widths: () => [1],
  init: (p, c) => ({ id: String(c.id), v: Number(p.initial) || 0 }),
  output: (s, ins, outs, c) => { const v = c.inputs?.get(s.id); outs[0][0] = v === undefined ? s.v : v; },
};

/** to_file: records its input like a probe; the app writes the CSV file after the run. */
BLOCKS.to_file = BLOCKS.probe;
/** Visualization widgets of the shared Canvas (editor/domains/fastsim-widgets.js): sinks of one signal, recorded under the component id; they change nothing in the run. */
export const WIDGET_SINKS = new Set(FASTSIM_SINK_TYPES);
for (const t of WIDGET_SINKS) BLOCKS[t] = BLOCKS.probe;
/** Why a widget cannot run with these parameters, or null: before the evaluation (an expression is not judged) or, `resolved`, with the values of the run. */
export function widgetConfigText(type, p, resolved = false) {
  const e = widgetConfigProblem(type, p, { resolved });
  if (!e) return null;
  return { number: `${e.param} deve ser um número real finito`, options: `opção inválida ou com valor repetido em options: '${e.item}' (use nome=número, separadas por vírgula)`, option: `initial deve ser a posição de uma das ${e.count} opções`,
    range: `${e.param} deve ser maior que o limite inferior, os dois finitos`, step: 'step deve estar entre 0 e a faixa dos limites', initial: `${e.param} deve estar dentro dos limites`,
    integerLimits: 'com integer, os limites, o passo e o valor inicial devem ser inteiros' }[e.rule];
}
const commandInit = (t, p, c) => { const e = widgetConfigText(t, p, true); if (e) throw new Error(`fastsim: ${c.id}: ${e}`); return initialCommandValue(t, p); };
/** Command widgets: the same block as `input`; the component id is the channel the page commands. */
for (const t of FASTSIM_SOURCE_TYPES) BLOCKS[t] = {...BLOCKS.input, init: (p, c) => ({ id: String(c.id), v: commandInit(t, p, c) })};   // the value before the first command is the one the face shows (snapped to min / max / step)
/** XY control: two channels, `<id>.x` and `<id>.y`, one per output. */
BLOCKS.cmd_xy = {
  ...BLOCKS.input, channels: (id) => widgetChannels('xy', id), widths: () => [1, 1],
  init: (p, c) => { const v = commandInit('cmd_xy', p, c); return { ids: widgetChannels('xy', String(c.id)), v: [v.x, v.y] }; },
  output: (s, ins, outs, c) => { for (let i = 0; i < 2; i++) { const v = c.inputs?.get(s.ids[i]); outs[i][0] = v === undefined ? s.v[i] : v; } },
};

export { BLOCKS };
export const BLOCK_TYPES = new Set(Object.keys(BLOCKS));

/** O bloco é álgebra sem estado e leva adiante a taxa comum das suas entradas (herança automática; docs/FAST-SIM.md, diretriz geral da biblioteca de controle). */
export const carriesRate = (type) => !!(BLOCKS[type]?.pure || BLOCKS[type]?.algebraic);
