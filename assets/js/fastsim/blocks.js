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
 *  - `sampleTime(params) -> number` (0 = a cada passo).
 * Blocos amostrados (dtf, zoh, delay, script com Ts>0) agem nos passos k múltiplos de round(Ts/dt) e seguram a saída entre amostras.
 * @module fastsim/blocks
 */
import { tf2ss, c2d } from '../core/control.js';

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
const samples = (Ts, dt, id) => {
  if (!(Ts > 0)) return 1;
  const n = Math.round(Ts / dt);
  if (n < 1 || Math.abs(n * dt - Ts) > 1e-6 * Ts + 1e-12) throw new Error(`fastsim: ${id}: Ts=${Ts} deve ser múltiplo inteiro de dt=${dt}`);
  return n;
};
const bcast = (a, b, id) => {
  if (a === b) return a;
  if (a === 1) return b;
  if (b === 1) return a;
  throw new Error(`fastsim: ${id}: larguras incompatíveis (${a} e ${b})`);
};
const known = (w) => w.every((x) => x !== undefined);

const BLOCKS = {};

/* ------------------------------ fontes ------------------------------ */
BLOCKS.constant = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p) => [toVec(p.value).length],
  init: (p) => ({ v: toVec(p.value) }),
  output: (s, ins, outs) => { outs[0].set(s.v); },
};
BLOCKS.step = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p) => [Math.max(toVec(p.before).length, toVec(p.after).length)],
  init: (p, c) => ({ t0: scalar(p.t0, 't0', c.id), b: toVec(p.before), a: toVec(p.after) }),
  output: (s, ins, outs, c) => {
    const src = c.t >= s.t0 ? s.a : s.b, o = outs[0];
    for (let i = 0; i < o.length; i++) o[i] = src[src.length === 1 ? 0 : i];
  },
};
BLOCKS.sine = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p) => [Math.max(toVec(p.amp).length, toVec(p.offset ?? 0).length)],
  init: (p, c) => ({ amp: toVec(p.amp), off: toVec(p.offset ?? 0), w: 2 * Math.PI * scalar(p.f, 'f', c.id), ph: scalar(p.phase ?? 0, 'phase', c.id) * Math.PI / 180 }),
  output: (s, ins, outs, c) => {
    const sn = Math.sin(s.w * c.t + s.ph), o = outs[0];
    for (let i = 0; i < o.length; i++) o[i] = s.amp[s.amp.length === 1 ? 0 : i] * sn + s.off[s.off.length === 1 ? 0 : i];
  },
};
BLOCKS.ramp = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p) => [toVec(p.slope).length],
  init: (p, c) => ({ sl: toVec(p.slope), t0: scalar(p.t0 ?? 0, 't0', c.id) }),
  output: (s, ins, outs, c) => {
    const o = outs[0], d = c.t > s.t0 ? c.t - s.t0 : 0;
    for (let i = 0; i < o.length; i++) o[i] = s.sl[s.sl.length === 1 ? 0 : i] * d;
  },
};
BLOCKS.carrier = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: () => [1],
  init: (p, c) => ({ f: scalar(p.f, 'f', c.id), lo: scalar(p.min ?? -1, 'min', c.id), hi: scalar(p.max ?? 1, 'max', c.id), ph: scalar(p.phase ?? 0, 'phase', c.id) / 360 }),
  output: (s, ins, outs, c) => {
    let x = s.f * c.t + s.ph; x -= Math.floor(x);
    outs[0][0] = s.lo + (s.hi - s.lo) * (x < 0.5 ? 2 * x : 2 - 2 * x);
  },
};

/* ------------------------------ matemática ------------------------------ */
BLOCKS.gain = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => {
    if (typeof p.K === 'number' || !Array.isArray(p.K) || (p.K.length === 1 && p.K[0].length === 1)) return inW[0] === undefined ? null : [inW[0]];
    const rows = p.K.length, cols = p.K[0].length;
    if (inW[0] !== undefined && inW[0] !== cols) throw new Error(`fastsim: ${c.id}: ganho matricial ${rows}x${cols} exige entrada de largura ${cols} (recebeu ${inW[0]})`);
    return [rows];
  },
  init: (p) => {
    if (typeof p.K === 'number') return { k: p.K, m: null };
    if (p.K.length === 1 && p.K[0].length === 1) return { k: p.K[0][0], m: null };
    const rows = p.K.length, cols = p.K[0].length, m = new Float64Array(rows * cols);
    p.K.forEach((r, i) => r.forEach((x, j) => { m[i * cols + j] = x; }));
    return { k: 1, m, rows, cols };
  },
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    if (!s.m) { for (let i = 0; i < y.length; i++) y[i] = s.k * u[i]; return; }
    for (let i = 0; i < s.rows; i++) { let a = 0; for (let j = 0; j < s.cols; j++) a += s.m[i * s.cols + j] * u[j]; y[i] = a; }
  },
};
BLOCKS.sum = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => {
    const signs = String(p.signs ?? '++');
    if (!/^[+-]+$/.test(signs)) throw new Error(`fastsim: ${c.id}: signs inválido '${signs}'`);
    if (!known(inW.slice(0, signs.length))) return null;
    return [inW.slice(0, signs.length).reduce((a, b) => bcast(a, b, c.id), 1)];
  },
  init: (p) => ({ sg: Float64Array.from([...String(p.signs ?? '++')].map((ch) => (ch === '-' ? -1 : 1))) }),
  output: (s, ins, outs) => {
    const y = outs[0];
    for (let i = 0; i < y.length; i++) y[i] = 0;
    for (let k = 0; k < s.sg.length; k++) {
      const u = ins[k], g = s.sg[k], sc = u.length === 1;
      for (let i = 0; i < y.length; i++) y[i] += g * u[sc ? 0 : i];
    }
  },
};
BLOCKS.product = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => (known(inW.slice(0, 2)) ? [bcast(inW[0], inW[1], c.id)] : null),
  init: () => ({}),
  output: (s, ins, outs) => {
    const a = ins[0], b = ins[1], y = outs[0], sa = a.length === 1, sb = b.length === 1;
    for (let i = 0; i < y.length; i++) y[i] = a[sa ? 0 : i] * b[sb ? 0 : i];
  },
};
BLOCKS.saturation = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  init: (p) => ({ lo: toVec(p.lower ?? -Infinity), hi: toVec(p.upper ?? Infinity) }),
  output: (s, ins, outs) => {
    const u = ins[0], y = outs[0];
    for (let i = 0; i < y.length; i++) {
      const lo = s.lo[s.lo.length === 1 ? 0 : i], hi = s.hi[s.hi.length === 1 ? 0 : i];
      y[i] = u[i] < lo ? lo : u[i] > hi ? hi : u[i];
    }
  },
};
BLOCKS.quantizer = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  init: (p, c) => ({ q: scalar(p.q, 'q', c.id) }),
  output: (s, ins, outs) => { const u = ins[0], y = outs[0]; for (let i = 0; i < y.length; i++) y[i] = s.q > 0 ? s.q * Math.round(u[i] / s.q) : u[i]; },
};

/* ------------------------------ dinâmicos ------------------------------ */
BLOCKS.integrator = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: (p, inW) => { const n = toVec(p.x0 ?? 0).length; return n > 1 ? [n] : inW[0] === undefined ? null : [inW[0]]; },
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], x0 = toVec(p.x0 ?? 0), lo = toVec(p.lower ?? -Infinity), hi = toVec(p.upper ?? Infinity);
    const s = { x: new Float64Array(w), lo, hi, dt: c.dt };
    for (let i = 0; i < w; i++) s.x[i] = x0[x0.length === 1 ? 0 : i];
    return s;
  },
  output: (s, ins, outs) => { outs[0].set(s.x); },
  update: (s, ins) => {
    const u = ins[0], x = s.x;
    for (let i = 0; i < x.length; i++) {
      let v = x[i] + s.dt * u[u.length === 1 ? 0 : i];
      const lo = s.lo[s.lo.length === 1 ? 0 : i], hi = s.hi[s.hi.length === 1 ? 0 : i];
      if (v < lo) v = lo; else if (v > hi) v = hi;
      x[i] = v;
    }
  },
};
BLOCKS.tf = {
  feedthrough: (p) => { const s = tf2ss(row(p.num), row(p.den)); return s.D !== 0; },
  sampleTime: () => 0,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  init: (p, c) => {
    const { A, B, C, D, n } = tf2ss(row(p.num), row(p.den));
    const w = c.inW[0];
    const s = { n, w, D, x: new Float64Array(n * w), xn: new Float64Array(n * w), C: Float64Array.from(C[0] ?? []), Ad: null, Bd: null };
    if (n) {
      const d = c2d(A, B, c.dt);
      s.Ad = new Float64Array(n * n); s.Bd = new Float64Array(n);
      for (let i = 0; i < n; i++) { s.Bd[i] = d.Bd[i][0]; for (let j = 0; j < n; j++) s.Ad[i * n + j] = d.Ad[i][j]; }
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
  update: (s, ins) => {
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
BLOCKS.dtf = {
  feedthrough: (p) => { const b = row(p.num), a = row(p.den); return b.length >= a.length && b[b.length - a.length] !== 0 ? true : (b.length > a.length); },
  sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  defaultWidth: 1,
  init: (p, c) => {
    let b = row(p.num), a = row(p.den);
    while (a.length > 1 && a[0] === 0) a = a.slice(1);
    if (!(a[0] !== 0)) throw new Error(`fastsim: ${c.id}: den inválido`);
    if (b.length > a.length) throw new Error(`fastsim: ${c.id}: função de transferência discreta imprópria`);
    const n = a.length - 1, a0 = a[0];
    const bb = new Float64Array(n + 1), aa = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) aa[i] = a[i] / a0;
    for (let i = 0; i < b.length; i++) bb[n + 1 - b.length + i] = b[i] / a0;
    const w = c.inW[0];
    return { n, w, b: bb, a: aa, z: new Float64Array(n * w), hold: new Float64Array(w), step: samples(Number(p.Ts), c.dt, c.id) };
  },
  // forma transposta II: y = b0 u + z0; z_i = b_{i+1} u + z_{i+1} - a_{i+1} y
  output: (s, ins, outs, c) => {
    const y = outs[0];
    if (c.k % s.step === 0) {
      const u = ins[0];
      for (let e = 0; e < s.w; e++) s.hold[e] = s.b[0] * u[e] + (s.n ? s.z[e * s.n] : 0);
    }
    y.set(s.hold);
  },
  update: (s, ins, c) => {
    if (c.k % s.step !== 0 || !s.n) return;
    const u = ins[0], n = s.n;
    for (let e = 0; e < s.w; e++) {
      const y = s.hold[e], z = e * n;
      for (let i = 0; i < n; i++) s.z[z + i] = s.b[i + 1] * u[e] + (i + 1 < n ? s.z[z + i + 1] : 0) - s.a[i + 1] * y;
    }
  },
};
BLOCKS.zoh = {
  feedthrough: () => true, sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  init: (p, c) => ({ hold: new Float64Array(c.inW[0]), step: samples(Number(p.Ts), c.dt, c.id) }),
  output: (s, ins, outs, c) => { if (c.k % s.step === 0) s.hold.set(ins[0]); outs[0].set(s.hold); },
};
BLOCKS.delay = {
  feedthrough: () => false, sampleTime: (p) => Number(p.Ts),
  widths: (p, inW) => { const n = toVec(p.x0 ?? 0).length; return n > 1 ? [n] : inW[0] === undefined ? null : [inW[0]]; },
  defaultWidth: 1,
  init: (p, c) => {
    const w = c.outW[0], x0 = toVec(p.x0 ?? 0), s = { mem: new Float64Array(w), cur: new Float64Array(w), step: samples(Number(p.Ts), c.dt, c.id) };
    for (let i = 0; i < w; i++) s.mem[i] = s.cur[i] = x0[x0.length === 1 ? 0 : i];
    return s;
  },
  output: (s, ins, outs, c) => { if (c.k % s.step === 0) s.cur.set(s.mem); outs[0].set(s.cur); },
  update: (s, ins, c) => { if (c.k % s.step === 0) s.mem.set(ins[0]); },
};

/* ------------------------------ lógica ------------------------------ */
const CMP = { '>': (a, b) => a > b, '<': (a, b) => a < b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b };
BLOCKS.compare = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => (known(inW.slice(0, 2)) ? [bcast(inW[0], inW[1], c.id)] : null),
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
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW) => (inW[0] === undefined ? null : [inW[0]]),
  init: () => ({}),
  output: (s, ins, outs) => { const u = ins[0], y = outs[0]; for (let i = 0; i < y.length; i++) y[i] = u[i] ? 0 : 1; },
};
/** pwm: g = (m > c); gn = complementar. Com tempo morto td, cada saída só liga td após a transição de `raw`. */
BLOCKS.pwm = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => (known(inW.slice(0, 2)) ? (() => { const w = bcast(inW[0], inW[1], c.id); return [w, w]; })() : null),
  init: (p, c) => {
    const w = c.outW[0];
    return { td: scalar(p.deadTime ?? 0, 'deadTime', c.id), eps: 1e-6 * c.dt, raw: new Int8Array(w).fill(-1), tch: new Float64Array(w).fill(-Infinity) };
  },
  output: (s, ins, outs, c) => {
    const m = ins[0], cr = ins[1], g = outs[0], gn = outs[1], sm = m.length === 1, sc = cr.length === 1;
    for (let i = 0; i < g.length; i++) {
      const raw = m[sm ? 0 : i] > cr[sc ? 0 : i] ? 1 : 0;
      let tch = s.tch[i];
      if (raw !== s.raw[i]) { tch = s.raw[i] < 0 ? -Infinity : c.t; if (!c.dry) { s.raw[i] = raw; s.tch[i] = tch; } }
      const ready = c.t - tch >= s.td - s.eps;
      g[i] = raw && ready ? 1 : 0;
      gn[i] = !raw && ready ? 1 : 0;
    }
  },
};

/* ------------------------------ roteamento ------------------------------ */
BLOCKS.mux = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW) => { const n = Number(p.n ?? inW.length), w = inW.slice(0, n); return known(w) ? [w.reduce((a, b) => a + b, 0)] : null; },
  init: (p, c) => ({ n: Number(p.n ?? c.inW.length) }),
  output: (s, ins, outs) => { let o = 0; for (let k = 0; k < s.n; k++) { outs[0].set(ins[k], o); o += ins[k].length; } },
};
BLOCKS.demux = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => {
    const n = Number(p.n ?? 2);
    if (inW[0] === undefined) return null;
    if (inW[0] % n) throw new Error(`fastsim: ${c.id}: demux de ${n} saídas exige largura múltipla (entrada ${inW[0]})`);
    return Array(n).fill(inW[0] / n);
  },
  init: (p) => ({ n: Number(p.n ?? 2) }),
  output: (s, ins, outs) => { const u = ins[0], w = u.length / s.n; for (let k = 0; k < s.n; k++) for (let i = 0; i < w; i++) outs[k][i] = u[k * w + i]; },
};
const TWO_PI_3 = 2 * Math.PI / 3;
/** Park invariante em amplitude: d = 2/3 Σ x_k cos(θ−φ_k), q = −2/3 Σ x_k sin(θ−φ_k), φ = 0, 2π/3, −2π/3 (largura de dq = 2). */
BLOCKS.abc2dq = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => { if (inW[0] !== undefined && inW[0] !== 3) throw new Error(`fastsim: ${c.id}: abc deve ter largura 3`); return [2]; },
  init: () => ({}),
  output: (s, ins, outs) => {
    const x = ins[0], th = ins[1][0], y = outs[0];
    const c0 = Math.cos(th), s0 = Math.sin(th), c1 = Math.cos(th - TWO_PI_3), s1 = Math.sin(th - TWO_PI_3), c2 = Math.cos(th + TWO_PI_3), s2 = Math.sin(th + TWO_PI_3);
    y[0] = (2 / 3) * (x[0] * c0 + x[1] * c1 + x[2] * c2);
    y[1] = -(2 / 3) * (x[0] * s0 + x[1] * s1 + x[2] * s2);
  },
};
BLOCKS.dq2abc = {
  feedthrough: () => true, sampleTime: () => 0,
  widths: (p, inW, c) => { if (inW[0] !== undefined && inW[0] !== 2) throw new Error(`fastsim: ${c.id}: dq deve ter largura 2`); return [3]; },
  init: () => ({}),
  output: (s, ins, outs) => {
    const x = ins[0], th = ins[1][0], y = outs[0];
    y[0] = x[0] * Math.cos(th) - x[1] * Math.sin(th);
    y[1] = x[0] * Math.cos(th - TWO_PI_3) - x[1] * Math.sin(th - TWO_PI_3);
    y[2] = x[0] * Math.cos(th + TWO_PI_3) - x[1] * Math.sin(th + TWO_PI_3);
  },
};

/* ------------------------------ script ------------------------------ */
const asNum = (v) => (v instanceof Float64Array || Array.isArray(v) ? (v.length === 1 ? v[0] : Float64Array.from(v)) : v);
const lenOf = (v) => (typeof v === 'number' ? 1 : v.length);
/**
 * script: `[y1..ym, S] = fn(u1..un, t, S)`; entradas escalares chegam como número, vetores como Float64Array (coluna).
 * A largura das saídas é descoberta por uma chamada com entradas nulas em t=0 (sem contar nas estatísticas). Ts=0: a cada passo;
 * senão nos passos múltiplos de round(Ts/dt), segurando as saídas. Chamado em `output` (uma vez por passo): S é confirmado ali.
 */
BLOCKS.script = {
  feedthrough: () => true,
  sampleTime: (p) => Number(p.Ts ?? 0),
  widths: (p, inW, c) => {
    const nin = Number(p.nin ?? inW.length), nout = Number(p.nout ?? 1);
    if (!known(inW.slice(0, nin))) return null;
    if (!c.scriptHost) return Array(nout).fill(1);
    const args = inW.slice(0, nin).map((w) => (w === 1 ? 0 : new Float64Array(w)));
    args.push(0, c.S0 === undefined ? 0 : cloneS(c.S0));
    const r = c.scriptHost.call(String(p.fn), args, nout + 1, { probe: true });
    return r.slice(0, nout).map(lenOf);
  },
  init: (p, c) => {
    const nin = Number(p.nin ?? c.inW.length), nout = Number(p.nout ?? c.outW.length);
    const host = c.scriptHost;
    if (!host) throw new Error(`fastsim: ${c.id}: bloco script exige scriptHost`);
    return {
      host, fn: String(p.fn), nin, nout, S: c.S0 === undefined ? 0 : cloneS(c.S0), args: new Array(nin + 2),
      held: c.outW.map((w) => new Float64Array(w)), step: samples(Number(p.Ts ?? 0), c.dt, c.id), calls: 0,
    };
  },
  output: (s, ins, outs, c) => {
    if (!c.dry && c.k % s.step === 0) {
      const a = s.args;
      for (let i = 0; i < s.nin; i++) a[i] = ins[i].length === 1 ? ins[i][0] : ins[i];
      a[s.nin] = c.t; a[s.nin + 1] = s.S;
      const r = s.host.call(s.fn, a, s.nout + 1);
      s.calls++;
      for (let j = 0; j < s.nout; j++) {
        const v = r[j], h = s.held[j];
        if (typeof v === 'number') { if (h.length !== 1) throw new Error(`fastsim: ${s.fn}: saída ${j + 1} mudou de largura`); h[0] = v; }
        else { if (v.length !== h.length) throw new Error(`fastsim: ${s.fn}: saída ${j + 1} mudou de largura (${h.length} -> ${v.length})`); h.set(v); }
      }
      s.S = r[s.nout];
    }
    for (let j = 0; j < s.nout; j++) outs[j].set(s.held[j]);
  },
};
function cloneS(v) { return typeof v === 'number' ? v : Float64Array.from(toVec(v)); }
export { asNum as _asNum };

/** probe: sem saídas (o motor registra o sinal de entrada sob `name`). */
BLOCKS.probe = {
  feedthrough: () => false, sampleTime: () => 0,
  widths: () => [],
  init: () => ({}),
  output: () => {},
};

export { BLOCKS };
export const BLOCK_TYPES = new Set(Object.keys(BLOCKS));
