/**
 * Temporizador lógico TON/TOF/TP (plano C1). Máquina de estados independente da
 * agenda do motor: o chamador fornece comandos em instantes aceitos, agrupando
 * mudanças simultâneas antes da chamada. Não contém histórico nem fila de eventos.
 *
 * Domínio contínuo: um vencimento absoluto ou Infinity (inativo).
 * Domínio discreto: um contador de intervalos inteiros restantes (0 = inativo);
 * a duração vira N = ⌈T/Ts⌉ ticks (para cima, com tolerância de representação).
 * O chamador avança o contador exclusivamente nos ticks do relógio efetivo.
 * @module fastsim/timer
 */
const slack = (a, b) => 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b));
const logical = v => Number(v) !== 0 && v === v ? 1 : 0; // mesma política de logic/datatype

// Razão exata dos dois Number binários, somente na configuração. A divisão
// Float64 pode arredondar para um inteiro/meio inteiro quando N é grande,
// perdendo justamente a fração que decide N. BigInt não entra no laço de ticks.
function quantize(T, Ts) {
  const view = new DataView(new ArrayBuffer(8));
  const parts = value => {
    view.setFloat64(0, value);
    const bits = view.getBigUint64(0), e = Number((bits >> 52n) & 0x7ffn);
    const m = (bits & 0xfffffffffffffn) | (e ? 0x10000000000000n : 0n);
    return [m, e ? e - 1075 : -1074];
  };
  const [a, ea] = parts(T), [b, eb] = parts(Ts);
  const shift = ea - eb;
  const num = shift >= 0 ? a << BigInt(shift) : a;
  const den = shift >= 0 ? b : b << BigInt(-shift);
  const whole = num / den, rem = num % den;
  // Tolera o ruído de representação de T e Ts digitados em decimal (T = 30000 e
  // Ts = 0,3 dão razão binária 100000 + 3,7e-12; valores com 15 algarismos,
  // até ~1e-13 relativo): 1e-9 da razão, com teto de 1e-6 intervalo para não
  // engolir frações reais de um tick em razões enormes. Relativa também abaixo
  // de um tick: T positivo nunca vira zero. Em intervalos, não em segundos.
  const tol = Math.min(1e-6, 1e-9 * (T / Ts));
  const [mt, et] = parts(tol);
  const within = (delta, d) => (delta << BigInt(-et)) <= d * mt;
  // Arredonda para cima (como o TON/TOF/TP da IEC 61131-3, que vence na primeira
  // varredura com ET >= PT): o prazo efetivo nunca é menor que T. Uma sobra
  // dentro da tolerância conta como ruído de representação de um múltiplo exato.
  const up = rem > 0n && !within(rem, den);
  const n = whole + (up ? 1n : 0n);
  const N = Number(n);
  const effectiveT = N * Ts;
  const delta = up ? den - rem : rem;
  // Se o produto arredondado representa exatamente T, não há diferença
  // observável nos parâmetros. T positivo que vira zero sempre avisa.
  const rounded = (T > 0 && N === 0) || (T !== effectiveT && !within(delta, den));
  return {N, effectiveT, rounded};
}

/** Resolve T e Ts (já avaliados pelo workspace/herança); nunca modifica o modelo. */
export function timerConfig({mode = 'ton', domain = 'continuous', T, Ts, y0 = 0}, id = 'timer') {
  const fail = message => { throw new Error(`fastsim: ${id}: ${message}`); };
  if (!['ton', 'tof', 'tp'].includes(mode)) fail('mode deve ser ton, tof ou tp');
  if (!['continuous', 'discrete'].includes(domain)) fail('domain deve ser continuous ou discrete');
  if (!Number.isFinite(T) || T < 0) fail('T deve ser finito e >= 0');
  if (![0, 1, '0', '1', false, true].includes(y0)) fail('y0 deve ser 0 ou 1');
  y0 = Number(y0);
  if (mode === 'tp' && y0) fail('TP não admite y0=1 sem estado inicial de pulso');
  if (domain === 'continuous') return {id, mode, domain, T, y0};
  if (!Number.isFinite(Ts) || Ts <= 0) fail('Ts efetivo deve ser finito e > 0');
  const {N, effectiveT, rounded} = quantize(T, Ts);
  if (!Number.isSafeInteger(N) || !Number.isFinite(effectiveT)) fail('N = ⌈T/Ts⌉ fora da faixa representável');
  const warning = rounded ? `${id}: arredondamento de T=${T} s, Ts=${Ts} s, N=${N}, T efetivo=${effectiveT} s${N === 0 ? ' (sem temporização/pulso de duração positiva)' : ' (para cima: o prazo não fica menor que T)'}` : null;
  return {id, mode, domain, T, Ts, N, effectiveT, rounded, warning, y0};
}

/** Uma instância nova, inclusive em reinício. y0 vale até a primeira observação. */
export function timerState(config) {
  return {config, started: false, u: 0, y: config.y0, due: Infinity, remaining: 0, last: -Infinity, lastTick: null};
}

function setY(s, value, t, emit) {
  if (s.y !== value) {
    s.y = value;
    emit?.(t, value);
  }
}
function cancel(s) {
  s.due = Infinity;
  s.remaining = 0;
}
function arm(s, t) {
  if (s.config.domain === 'discrete') {
    s.remaining = s.config.N;
  } else {
    const due = t + s.config.T;
    if (!Number.isFinite(due) || due <= t + slack(t, due)) throw new Error(`fastsim: ${s.config.id}: resolução insuficiente para o vencimento do Timer`);
    s.due = due;
  }
}
function expire(s, t, emit) {
  cancel(s);
  setY(s, s.config.mode === 'ton' ? 1 : 0, t, emit);
}
const active = s => s.due !== Infinity || s.remaining > 0;
const isZero = s => s.config.domain === 'discrete' ? s.config.N === 0 : s.config.T === 0;

/** Inicialização explícita: TP observa o nível inicial sem criar uma borda. */
function initialize(s, u, t, emit) {
  if (s.config.mode === 'ton' && s.y && !u) throw new Error(`fastsim: ${s.config.id}: TON y0=1 exige comando inicial verdadeiro`);
  s.started = true;
  s.u = u;
  if (s.config.mode === 'tp') return;
  if (isZero(s)) {
    setY(s, u, t, emit);
  } else if (s.config.mode === 'ton') {
    if (u && !s.y) arm(s, t);
  } else if (u) {
    setY(s, 1, t, emit);
  } else if (s.y) {
    // TOF inicialmente energizado com comando falso: começa um prazo completo.
    arm(s, t);
  }
}

/**
 * Aceita um instante contínuo ou um tick discreto. No contínuo, também pode
 * consumir o vencimento anterior a t (emite sua data exata); empate com uma
 * mudança de comando cancela TON/TOF, e TP ativo ignora a subida no vencimento.
 * No discreto, tick é o índice inteiro fornecido pelo relógio do motor, não
 * derivado de t. Repetições do mesmo índice não amostram novamente; novos
 * índices precisam ser consecutivos e seus timestamps distinguíveis.
 * O núcleo não cria relógio nem calcula índices a partir de timestamps.
 * emit(t, y) recebe mudanças de saída em ordem cronológica, se solicitado.
 * Para fallback de grade basta usar o valor de retorno, sem emitir mudanças.
 * O chamador deve fornecer um único nível final por instante (sem chamadas
 * provisórias); para uma passada seca, use timerPreview.
 */
export function timerAdvance(s, t, command, emit, tick) {
  if (!Number.isFinite(t) || t < 0) throw new Error(`fastsim: ${s.config.id}: instante do Timer inválido ou fora de ordem`);
  if (typeof command !== 'number' && typeof command !== 'boolean') throw new Error(`fastsim: ${s.config.id}: comando do Timer deve ser escalar real ou booleano`);
  const u = logical(command);
  const discrete = s.config.domain === 'discrete';
  if (discrete && (!Number.isSafeInteger(tick) || tick < 0)) {
    throw new Error(`fastsim: ${s.config.id}: Timer discreto exige índice inteiro do tick fornecido pelo relógio`);
  }
  if (s.started) {
    if (discrete ? tick === s.lastTick : t === s.last) {
      if (u !== s.u) throw new Error(`fastsim: ${s.config.id}: agrupe comandos simultâneos antes de avançar o Timer`);
      return s.y;
    }
    if (discrete && tick !== s.lastTick + 1) throw new Error(`fastsim: ${s.config.id}: índices de tick devem ser consecutivos`);
    if (t <= s.last) throw new Error(`fastsim: ${s.config.id}: instante fora de ordem ou resolução insuficiente do relógio`);
  }
  if (!s.started) {
    initialize(s, u, t, emit);
    s.last = t;
    if (discrete) s.lastTick = tick;
    return s.y;
  }

  const mode = s.config.mode, rise = u && !s.u;
  const hadCountdown = discrete && s.remaining > 0;
  if (hadCountdown) s.remaining--;
  if (!discrete && Number.isFinite(s.due) && s.due < t - slack(s.due, t)) expire(s, s.due, emit);
  // Infinity não é um vencimento. O contador chegou a zero neste tick se
  // havia temporização antes de decrementá-lo (registrada no estado anterior).
  const dueNow = discrete ? s.remaining === 0 && hadCountdown : Number.isFinite(s.due) && Math.abs(s.due - t) <= slack(s.due, t);

  if (isZero(s)) {
    if (mode !== 'tp') setY(s, u, t, emit);
  } else if (mode === 'ton') {
    if (!u) { cancel(s); setY(s, 0, t, emit); }
    else if (dueNow) expire(s, t, emit);
    else if (rise) arm(s, t);
  } else if (mode === 'tof') {
    if (u) { cancel(s); setY(s, 1, t, emit); }
    else if (dueNow) expire(s, t, emit);
    else if (s.u && s.y) arm(s, t);
  } else if (dueNow) {
    expire(s, t, emit);
  } else if (rise && !active(s)) {
    arm(s, t);
    setY(s, 1, t, emit);
  }
  s.u = u;
  s.last = t;
  if (discrete) s.lastTick = tick;
  return s.y;
}

/** Avaliação provisória: não altera a instância, não consome ticks nem emite. */
export function timerPreview(s, t, command, tick) {
  return timerAdvance({...s}, t, command, undefined, tick);
}

/**
 * Recognize only paths with predictable edges: held algebra, continuous
 * timers, ideal pulses, and scalar compare/PWM of held commands or direct
 * temporal sources. A sensor, script or arbitrary nonlinear combination
 * is not a prediction of its future input.
 */
/**
 * Index of the input whose edges a continuous edge consumer reads: the trigger of a Sample and Hold (1) or the clock of a flip-flop (last pin);
 * -1 for every other block, for the discrete domain (its ticks are already on the agenda) and for the level latch (no clock).
 */
const CLOCK_PIN = {srff: 2, dff: 1, jkff: 2};   // pin of `clk` in LATCH_MODES (blocks.js; not imported here: blocks.js imports this module)
const clockPins = b => {
  if ((b.params.domain ?? 'continuous') !== 'continuous') return [];
  if (b.type === 'sample_hold') return [1];
  if (b.type === 'edge_detect') return [0];
  if (b.type === 'counter') return b.params.mode === 'updown' ? [1, 2] : [1];   // pin 0 is the level reset
  const pin = b.type === 'latch' ? CLOCK_PIN[b.params.mode] : undefined;
  return pin === undefined ? [] : [pin];
};
export function traceTimerCuts(blocks) {
  if (!blocks.some(b => (b.type === 'timer' && b.params.domain === 'continuous') || clockPins(b).length))
    return {stages: [], timers: new Set(), consumers: new Set(), partial: new Set(), edges: new Map()};
  const staticTypes = new Set(['constant','step','gain','sum','product','compare','logic','not','datatype','mux','demux']);
  const known = new Set(), sources = new Map(), trace = [], timers = new Set(), consumers = new Set(), partial = new Set(), roots = [], edges = new Map();
  for (const b of blocks) {
    // A continuous Sample and Hold / flip-flop whose trigger path is predictable: its edge is located (the step is cut at it) instead of seen on the next grid point.
    const pins = clockPins(b), traced = pins.filter(pin => known.has(b.inSig[pin]));
    for (const pin of traced) { consumers.add(b.id); roots.push(b.inSig[pin]); }
    if (traced.length && traced.length < pins.length) partial.add(b.id);   // e.g. a bidirectional counter with only one traceable event pin
    const timer = b.type === 'timer' && b.params.domain === 'continuous';
    const held = b.inSig.every(i => known.has(i));
    const direct = ['ramp','carrier','sine'].includes(b.type) && b.outW[0] === 1;
    const pulse = b.type === 'pulse' && (b.params.timing === 'freq' || (b.params.tr === 0 && b.params.tf === 0));
    const pair = b.type === 'pwm', cmp = b.type === 'compare';
    const src = b.inSig.map(i => sources.get(i));
    const scalar = b.inW.every(w => w === 1);
    const timed = (pair || cmp) && scalar && b.inSig.every((i,j) => known.has(i) || src[j]) &&
      src.filter(s => s?.type === 'sine').length <= 1;
    if (direct) { sources.set(b.outSig[0], b); trace.push(b); continue; }
    if (!(pulse || (timer && held) || (staticTypes.has(b.type) && held) || timed)) continue;
    if (timed && (pair || !held)) edges.set(b.id, src);
    b.outSig.forEach(i => known.add(i)); trace.push(b);
    if (timer) timers.add(b.id);
  }
  const needed = new Set(roots), stages = [];
  for (let j = trace.length - 1; j >= 0; j--) {
    const b = trace[j];
    if (!timers.has(b.id) && !b.outSig.some(i => needed.has(i))) { edges.delete(b.id); continue; }
    stages.push(b);
    b.inSig.forEach(i => needed.add(i));
  }
  return {stages: stages.reverse(), timers, consumers, partial, edges};
}
