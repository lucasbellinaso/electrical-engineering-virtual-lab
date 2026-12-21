// Systematic property test for requirement 2 of the EEVL Scripts (docs/SCRIPT-STUDIO.md 1.1, 6.1, 7):
//   "the type of every result is determined by the types of the arguments, never by their values".
//
// "Type" of a value = {class: double|logical|char, complex: boolean, shape kind: scalar|row|column|matrix|empty}.
// For every operator in ops.js, every function in the registry (iterated dynamically, so new functions are
// covered automatically) and the indexing/concatenation primitives, we evaluate each combination of input
// types over many seeded random value sets (negatives, zero, -0, integers, fractions, huge/tiny, NaN, Inf)
// and require the result type to be IDENTICAL across all value sets that do not throw. Errors are allowed
// (domain errors such as sqrt(-1) are the "real by default" rule); returning real for some values and
// complex for others is not.
//
// Shape kind legitimately depends on VALUES for some functions (zeros(n, m), linspace(a, b, n), repmat,
// sum(A, dim), max(A, [], dim), colon, indexing with masks / index vectors, subsasgn growth). For those the
// check is class + complexity only; see SHAPE_FREE below and tests/script-studio/types/README.md.
//
// Also checked: documented rules of the operators (OP_RULES), the registry metadata (retClass, onComplex,
// retKind), canonical result form (canon()), aliases, and a snapshot of the type table
// (tests/script-studio/types/type-table.json; regenerate with UPDATE_SNAPSHOTS=1).
//
// Known violations of the requirement are listed in KNOWN_VIOLATIONS (and friends) so the suite stays green;
// the test also fails when a listed entry no longer reproduces, so the lists cannot go stale.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as ops from '../assets/js/script/runtime/ops.js';
import { subsref, subsasgn, colon, horzcat, vertcat } from '../assets/js/script/runtime/indexing.js';
import { names, lookup, callFunction } from '../assets/js/script/runtime/registry.js';
import { ScriptError } from '../assets/js/script/runtime/errors.js';
import {
  makeMatrix, complexScalar, isMatrix, isComplex, classOf, sizeOf, setLimits, COLON,
} from '../assets/js/script/runtime/value.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const TABLE_PATH = `${HERE}/script-studio/types/type-table.json`;

setLimits({ maxElements: 20000 }); // keeps accidental huge allocations (colon(0, 1e6), ...) cheap

/** Value sets per type combination (the task asks for >= 30). */
const SAMPLES = 30;
const SAMPLES_INDEX = 30;
/** Above this many combinations, a random (seeded) subset is used. */
const MAX_COMBOS = 700;
const SAMPLED_COMBOS = 300;

// ================================================================================================
// Known violations / mismatches (keep EMPTY if possible). Every entry must still reproduce.
//   {subject, inputs: ['rs','cs'] | '*', note}
// `subject` is the operator / function / primitive name (as printed in the failure message).
// ================================================================================================

/**
 * Result type depends on values (requirement 2 violated). Only ACCEPTED, inherent cases remain (justified per entry); every other finding was fixed (docs/SCRIPT-RUNTIME.md).
 * 'values': the class / complexity / shape follows argument VALUES; 'size': the shape KIND follows the SIZE of an argument of the
 * same type (row 1x2 vs 1x3: the type catalogue has only `row`), which the inference cannot see either way.
 */
const KNOWN_VIOLATIONS = [
  // ACCEPTED (inherent, MATLAB-compatible): the SHAPE kind of a text result follows the text, and the length of a text is a value.
  { subject: 'strcat', inputs: '*', note: "accepted (inherent, as in MATLAB): strcat removes trailing whitespace of char arguments, so strcat(' ') is '' (0x0) and strcat('+') is a 1x1 char. Class and complexity never change; text length is a value" },
  { subject: 'strtrim', inputs: '*', note: "accepted (inherent, as in MATLAB): strtrim(' ') is '' (empty) and strtrim('A') is 'A' (scalar); text length is a value" },
  // ACCEPTED: the SIZE of the result follows the number of roots / the rank / the length of an argument (the type catalogue has only `row`).
  { subject: 'null', inputs: '*', note: 'accepted (inherent, as in MATLAB): the number of columns of null(x) is the dimension of the null space, a function of the values (rank)' },
  { subject: 'orth', inputs: '*', note: 'accepted (inherent, as in MATLAB): the number of columns of orth(x) is the rank of x' },
  { subject: 'roots', inputs: '*', note: 'accepted (inherent, as in MATLAB): the number of roots is the degree after dropping leading and trailing zeros of the coefficient vector. Class and complexity are fixed (always complex)' },
  { subject: 'polyder', inputs: '*', note: 'accepted (size): polyder of a 1x2 row is a scalar, of a 1x3 row is a row; the length of the result is the length of the argument minus 1' },
  { subject: 'diff', inputs: '*', note: 'accepted (size): diff of a 1x2 row is a scalar, of a 1x3 row is a row (also diff(x, n, dim) with n and dim values), as in MATLAB' },
  { subject: 'deconv', inputs: '*', note: 'accepted (size/values): quotient length is length(num) - length(den) + 1, after dropping leading zeros of den' },
  { subject: 'residue', inputs: '*', note: 'accepted (size/values): number of residues is the number of poles (and depends on repeated/zero leading terms)' },
];
/** Result differs from the documented rule of an operator (class / complexity / dims). */
const KNOWN_RULE_MISMATCHES = [];
/**
 * Registry metadata (retClass / onComplex / retKind) disagrees with observed behaviour. {subject, rule, note}; `rule` is the
 * label printed by the failure message. The type of the result is still determined by the argument types in all of these
 * except where the note says otherwise: the metadata just cannot describe it.
 */
const KNOWN_METADATA_MISMATCHES = [];
/** Registry functions that never succeed with the generated arguments (need structured arguments, see the note). */
const KNOWN_UNCOVERED = ['lqe', 'dlqe', 'pq', 'cell2mat', 'table2struct', 'struct2table', 'summary', 'groupsummary', 'join', 'fillmissing', 'table2timetable', 'timetable2table', 'retime', 'synchronize']; // lqe(A, G, C, Q, R) needs positive (semi)definite Q and R: random matrices are always rejected; pq(t, v, i, f1) needs t, v, i of the same length spanning at least one whole 200 ms window (covered by tests/script-analysis-functions.test.mjs); cell2mat takes a cell, which the type harness does not generate (covered by tests/script-table-cells.test.mjs); table2struct, struct2table, summary, groupsummary and join take a table or a struct, which it does not generate either, fillmissing needs a method name as its 2nd argument, and table2timetable, timetable2table, retime and synchronize take tables or timetables (tests/script-timetable.test.mjs) (covered by tests/script-table-io.test.mjs, tests/script-table-sweep.test.mjs and tests/script-table-group.test.mjs)

/**
 * Calls that used to never return (core/matrix.js expm: s = ceil(log2(nrm / 0.5)) + 1 was Infinity for a 1-norm above ~9e307).
 * Fixed in the core; they stay as a regression (child process, short timeout), and the sweep now feeds expm/lsim large values.
 */
const FORMER_HANGS = [
  { name: 'expm', js: "C('expm', [a22(1.7976931348623157e308, 1e-300, 0, -0.5)])" },
  { name: 'lsim', js: "C('lsim', [C('tf', [v(1, 0), v(1, 1)])[0], v(0, 0), v(0, 1e308)])" },
];

/** Results that are not in canonical form. */
const KNOWN_CANON_PROBLEMS = [];
/**
 * Internal JS exceptions (not ScriptError): the runtime must turn every failure into a ScriptError. Each entry reproduces with
 * the example printed by the failure message and in the final report. No runtime code is changed by this test.
 */
const KNOWN_CRASHES = [];

// ================================================================================================
// PRNG and value generators
// ================================================================================================

function hashSeed(str) { // FNV-1a
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

const SPECIALS = [0, -0, 1, -1, 2, -2, 0.5, -0.5, 3, 10, -10, 1e300, -1e300, 1e-300, -1e-300, 5e-324, 1.7976931348623157e308,
  NaN, Infinity, -Infinity, Math.PI, 1 / 3];
const POSITIVE = [1, 2, 0.5, 3, 10, 1e300, 1e-300, 5e-324, Math.PI, 1e-10, 7, 100];

/** Value modes: each value set cycles through them, so every mode is hit by every combination. */
const MODES = ['general', 'positive', 'smallint', 'zero', 'huge', 'frac', 'special', 'zeroim'];

function num(rng, mode) {
  switch (mode) {
    case 'positive': return rng() < 0.12 ? 0 : rng() < 0.4 ? pick(rng, POSITIVE) : rng() * 10 + 1e-3;
    case 'smallint': return int(rng, -4, 4);
    case 'zero': return rng() < 0.5 ? 0 : -0;
    case 'huge': {
      const m = 10 ** int(rng, 150, 308);
      const t = 10 ** -int(rng, 150, 320);
      const x = rng() < 0.15 ? Infinity : rng() < 0.5 ? m : t;
      return rng() < 0.5 ? -x : x;
    }
    case 'frac': return (rng() - 0.5) * 10;
    case 'special': return pick(rng, SPECIALS);
    // 'dim' avoids 1e300: repmat(A, 0, 1e300) loops ~1e300 times (0-row result passes the size check), see the report.
    case 'dim': return rng() < 0.8 ? int(rng, 0, 4) : pick(rng, [NaN, Infinity, -1, 2.5, 1e5, -0, 1, 0.5]);
    case 'idx': return rng() < 0.85 ? int(rng, -1, 4) : pick(rng, [NaN, Infinity, 2.5, 1e300, -0, 0.5, 1]);
    default: { // general
      const r = rng();
      if (r < 0.12) return pick(rng, SPECIALS);
      if (r < 0.35) return int(rng, -10, 10);
      if (r < 0.50) return int(rng, -80, 80) / pick(rng, [2, 3, 8, 10]);
      if (r < 0.60) return (rng() < 0.5 ? -1 : 1) * 10 ** int(rng, -300, 300);
      return (rng() - 0.5) * 20;
    }
  }
}

const imagNum = (rng, mode) => (mode === 'zeroim' ? (rng() < 0.5 ? 0 : -0) : num(rng, mode));

function dimsFor(kind, rng, g) {
  const L = () => (g.square ? g.n : int(rng, 2, 3));
  if (kind === 'row') return [1, L()];
  if (kind === 'col') return [L(), 1];
  return g.square ? [g.n, g.n] : [L(), L()];
}

function realMatrix(kind, rng, g, mode) {
  const [r, c] = dimsFor(kind, rng, g);
  const re = new Float64Array(r * c);
  for (let k = 0; k < re.length; k++) re[k] = num(rng, mode);
  return makeMatrix(r, c, re);
}

function complexMatrix(kind, rng, g, mode) {
  const [r, c] = dimsFor(kind, rng, g);
  const re = new Float64Array(r * c);
  const im = new Float64Array(r * c);
  for (let k = 0; k < re.length; k++) { re[k] = num(rng, mode); im[k] = imagNum(rng, mode); }
  return makeMatrix(r, c, re, im);
}

function logicalMatrix(kind, rng, g) {
  const [r, c] = dimsFor(kind, rng, g);
  const re = new Float64Array(r * c);
  for (let k = 0; k < re.length; k++) re[k] = rng() < 0.5 ? 1 : 0;
  return makeMatrix(r, c, re, null, true);
}

const CHARS = 'abcxyzABC019 +-*.';
const randChar = (rng) => CHARS[Math.floor(rng() * CHARS.length)];
const NUMERIC_TEXTS = ['1+2i', '2i', '3.5', '-1e3', 'Inf', 'NaN', 'abc', '1 2', 'i2', '1+i', 'xy', '1,5', '0x1'];
const randString = (rng, n) => { if (rng() < 0.3) return pick(rng, NUMERIC_TEXTS); let s = ''; for (let i = 0; i < n; i++) s += randChar(rng); return s; };

/** Type catalogue: id -> {desc, gen(rng, g, mode)}. */
const TY = {};
const defType = (id, desc, gen) => { TY[id] = { id, desc, gen }; };
defType('rs', 'real scalar (number)', (rng, g, m) => num(rng, m));
defType('rr', 'real row 1xn, n in 2..3', (rng, g, m) => realMatrix('row', rng, g, m));
defType('rr2', 'real row 1x2 (dimension-vector role)', (rng, g, m) => makeMatrix(1, 2, Float64Array.of(num(rng, m), num(rng, m))));
defType('rc', 'real column nx1, n in 2..3', (rng, g, m) => realMatrix('col', rng, g, m));
defType('rm', 'real matrix mxn, m,n in 2..3', (rng, g, m) => realMatrix('mat', rng, g, m));
defType('e00', 'empty 0x0 double', () => makeMatrix(0, 0));
defType('e10', 'empty 1x0 double', () => makeMatrix(1, 0));
defType('cs', 'complex scalar (1x1 matrix with im)', (rng, g, m) => complexScalar(num(rng, m), imagNum(rng, m)));
defType('cr', 'complex row', (rng, g, m) => complexMatrix('row', rng, g, m));
defType('cc', 'complex column', (rng, g, m) => complexMatrix('col', rng, g, m));
defType('cm', 'complex matrix', (rng, g, m) => complexMatrix('mat', rng, g, m));
defType('ce', 'complex empty 0x0', () => makeMatrix(0, 0, null, new Float64Array(0)));
defType('ls', 'logical scalar (boolean)', (rng) => rng() < 0.5);
defType('lr', 'logical row', (rng, g) => logicalMatrix('row', rng, g));
defType('lm', 'logical matrix', (rng, g) => logicalMatrix('mat', rng, g));
defType('chs', 'char, single character', (rng) => (rng() < 0.3 ? pick(rng, ['i', 'j', '1', '9', 'e', ' ']) : randChar(rng)));
defType('ch', 'char string, 2..4 characters', (rng, g) => randString(rng, g.square ? g.n : int(rng, 2, 4)));
defType('ch0', "empty char ''", () => '');
defType('colon', 'the magic colon (index role only)', () => COLON);
// Systems (sys): drawn from fixed pools built with the registry itself (tf / zpk / ss), so the value sets vary in
// representation (tf, zpk, ss), stability, order and delay-free dynamics while the TYPE stays 'sys'.
function buildPool(list) {
  const out = [];
  for (const [fn, args] of list) out.push(callFunction(fn, args, 1)[0]);
  return out;
}
const row = (...xs) => makeMatrix(1, xs.length, Float64Array.from(xs));
const mat2 = (a, b, c, d) => makeMatrix(2, 2, Float64Array.of(a, c, b, d)); // row-major arguments, column-major storage
const SYS_POOLS = {
  sg: buildPool([ // continuous SISO
    ['tf', [row(1), row(1, 1)]], ['tf', [row(1, 2), row(1, 3, 2)]], ['tf', [row(1), row(1, 0, 1)]], ['tf', [row(-1, 1), row(1, -1)]],
    ['tf', [row(2), row(1, 2, 5, 1)]], ['tf', [row(1, 0), row(1, 1)]], ['tf', [3, 1]],
    ['zpk', [makeMatrix(0, 0), row(-1, -2), 2]], ['zpk', [row(-1), row(-2, -3), 1]],
    ['ss', [mat2(0, 1, -2, -3), makeMatrix(2, 1, Float64Array.of(0, 1)), row(1, 0), 0]], ['ss', [mat2(1, 0, 0, 2), makeMatrix(2, 1, Float64Array.of(1, 1)), row(1, 1), 1]],
  ]),
  sd: buildPool([ // discrete SISO
    ['tf', [row(1), row(1, -0.5), 0.1]], ['tf', [row(1, 0.5), row(1, -1.5, 0.7), 1]], ['tf', [row(1), row(1, 0, 0), 0.5]],
    ['zpk', [row(0.5), row(0.2, 0.3), 1, 0.2]], ['ss', [mat2(0.5, 0, 0, 0.2), makeMatrix(2, 1, Float64Array.of(1, 1)), row(1, 0), 0, 0.1]],
  ]),
  sx: buildPool([ // MIMO state space 2 outputs x 2 inputs
    ['ss', [mat2(0, 1, -2, -3), mat2(1, 0, 0, 1), mat2(1, 0, 0, 1), mat2(0, 0, 0, 0)]],
    ['ss', [mat2(-1, 0, 0, -2), mat2(1, 0, 0, 1), mat2(1, 1, 0, 1), mat2(0, 0, 0, 0)]],
    ['ss', [mat2(1, 0, 0, 2), mat2(1, 1, 0, 1), mat2(1, 0, 1, 1), mat2(1, 0, 0, 1)]],
  ]),
  sy: buildPool([ // state space 2 outputs x 1 input (the only MIMO shape step/impulse accept)
    ['ss', [mat2(0, 1, -2, -3), makeMatrix(2, 1, Float64Array.of(0, 1)), mat2(1, 0, 0, 1), makeMatrix(2, 1, Float64Array.of(0, 0))]],
    ['ss', [mat2(-1, 0, 0, -2), makeMatrix(2, 1, Float64Array.of(1, 1)), mat2(1, 1, 0, 1), makeMatrix(2, 1, Float64Array.of(0, 1))]],
  ]),
};
for (const id of ['sg', 'sd', 'sx', 'sy']) defType(id, { sg: 'sys: continuous SISO (tf, zpk or ss)', sd: 'sys: discrete SISO (Ts > 0)', sx: 'sys: continuous 2x2 ss', sy: 'sys: continuous 2x1 ss' }[id], (rng) => pick(rng, SYS_POOLS[id]));
defType('undef', 'undefined variable (subsasgn target only)', () => undefined);

const MAIN = ['rs', 'rr', 'rc', 'rm', 'e00', 'e10', 'cs', 'cr', 'cc', 'cm', 'ce', 'ls', 'lr', 'lm', 'chs', 'ch', 'ch0'];
const DIM_TYPES = ['rs', 'ls', 'rr2', 'e00', 'cs', 'chs'];
const INDEX_TYPES = ['rs', 'rr', 'rm', 'ls', 'lr', 'lm', 'colon', 'e00'];
const SYS_IDS = ['sg', 'sd', 'sx', 'sy'];
const COMPLEX_IDS = new Set(['cs', 'cr', 'cc', 'cm', 'ce']);

/** An argument position: which types it takes and how numeric values are drawn ('dim'/'idx' = integer-ish). */
const arg = (types, role = null) => ({ types, role });
const ANY = arg(MAIN);
const DIM = arg(DIM_TYPES, 'dim');
const IDX = arg(INDEX_TYPES, 'idx');
// Control-system roles. SYS: any sys; SYSN: a sys or a number (gain); NUMV / NUMM: vectors / matrices for constructors; TS: sample time.
const SYS = arg(SYS_IDS);
const SYSN = arg([...SYS_IDS, 'rs']);
const NUMV = arg(['rs', 'rr', 'rc', 'e00', 'cr']);
const NUMM = arg(['rs', 'rr', 'rc', 'rm', 'e00', 'cm']);
const TS = arg(['rs', 'ls', 'e00'], 'positive');
const CHR = arg(['chs', 'ch']);

function makeArgs(typeIds, roles, rng, s) {
  const k = Math.floor(s / 2);
  const g = { square: s % 2 === 0, n: 2 + (k % 2) };
  return typeIds.map((id, i) => TY[id].gen(rng, g, roles[i] || MODES[(k + 3 * i) % MODES.length]));
}

// ================================================================================================
// Type of a value, formatting, canonical-form checks
// ================================================================================================

function kindOf(r, c) {
  if (r * c === 0) return 'empty';
  if (r === 1 && c === 1) return 'scalar';
  if (r === 1) return 'row';
  if (c === 1) return 'column';
  return 'matrix';
}

function typeStr(v, withKind) {
  const cls = classOf(v);
  const cx = isComplex(v) ? 'complex' : 'real';
  if (!withKind) return `${cls} ${cx}`;
  const [r, c] = sizeOf(v);
  return `${cls} ${cx} ${kindOf(r, c)}`;
}

function fmtNum(x) { return Object.is(x, -0) ? '-0' : String(x); }

function fmt(v) {
  if (v === undefined) return 'undefined';
  if (v === COLON) return ':';
  if (typeof v === 'number') return fmtNum(v);
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (v && v.type === 'sys') return `sys(${v.kind}, Ts=${v.Ts}, ${v.nout}x${v.nin}, ${JSON.stringify(v.core).slice(0, 120)})`;
  if (v && v.type === 'struct') return `struct ${v.rows}x${v.cols} {${v.fields.join(', ')}}`;
  if (!isMatrix(v)) return String(v);
  if (v.rows * v.cols === 0) return `zeros(${v.rows},${v.cols})${v.im ? ' (complex)' : ''}`;
  if (v.rows * v.cols > 12) return `<${v.rows}x${v.cols}${v.im ? ' complex' : ''}${v.logical ? ' logical' : ''}, first elements ${Array.from(v.re.subarray(0, 4), fmtNum).join(' ')}...>`;
  const rows = [];
  for (let i = 0; i < v.rows; i++) {
    const row = [];
    for (let j = 0; j < v.cols; j++) {
      const k = j * v.rows + i;
      row.push(v.im ? `${fmtNum(v.re[k])}${v.im[k] < 0 || Object.is(v.im[k], -0) ? '-' : '+'}${fmtNum(Math.abs(v.im[k]))}i` : fmtNum(v.re[k]));
    }
    rows.push(row.join(' '));
  }
  const body = `[${rows.join('; ')}]`;
  return v.logical ? `logical(${body})` : body;
}

const fmtCall = (subject, args) => `${subject}(${args.map(fmt).join(', ')})`;

function canonProblem(v) {
  if (isMatrix(v)) {
    if (v.dims !== null) return 'dims is not null';
    if (v.rows === 1 && v.cols === 1 && v.im === null) return '1x1 real matrix was not canonicalised to number/boolean';
    if (v.im && v.logical) return 'logical complex matrix';
    if (v.re.length !== v.rows * v.cols) return 're length does not match rows*cols';
    if (v.im && v.im.length !== v.re.length) return 'im length does not match re length';
    return null;
  }
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') return null;
  if (v?.type === 'table') {
    if (v.cols !== v.columns.length || new Set(v.names).size !== v.cols) return 'invalid table schema';
    if (v.columns.some(c => (c?.type === 'struct' ? c.elems.length : (c?.rows ?? 1)) !== v.rows)) return 'invalid table height';
    return null;
  }
  if (v && v.type === 'sys') return null;
  if (v?.type === 'cell') return v.items.length === v.rows * v.cols ? null : 'cell size does not match items';
  if (v && v.type === 'struct') { // array de estruturas (runtime/struct.js): um Map por elemento, com exatamente os campos
    if (v.rows * v.cols !== v.elems.length) return 'struct size does not match elems';
    if (!v.elems.every((m) => m instanceof Map && m.size === v.fields.length && v.fields.every((f) => m.has(f)))) return 'struct element fields differ';
    return null;
  }
  return `unexpected JS value of type ${typeof v}`;
}

// ================================================================================================
// Engine
// ================================================================================================

const RESULTS = { combos: [], problems: new Map(), crashes: new Map(), stats: new Map(), ruleMismatches: new Map() };

const keyOf = (subject, inputs, nargout = 1) => `${subject}(${inputs.join(',')})${nargout > 1 ? `/n${nargout}` : ''}`;

/** Per-call time guard: a synchronous call cannot be interrupted, so slow calls are measured and reported. */
const SLOW_CALL_MS = 100;
const SLOW_CALLS = new Map(); // subject -> {ms, example, count}
function guardTime(subject, inputs, nargout, ms, args) {
  if (ms < SLOW_CALL_MS) return;
  const cur = SLOW_CALLS.get(subject);
  if (!cur) SLOW_CALLS.set(subject, { ms, count: 1, example: fmtCall(subject, args) });
  else { cur.count++; if (ms > cur.ms) { cur.ms = ms; cur.example = fmtCall(subject, args); } }
}

function recordOnce(map, key, value) { if (!map.has(key)) map.set(key, { ...value, count: 0 }); map.get(key).count++; }

/**
 * Evaluates `fn(args)` (returns an ARRAY of outputs) over `samples` value sets for one type combination.
 * `shapeFree`: the shape kind may depend on values, so only class + complexity are compared.
 * `onOk(args, outs, inputs)`: hook for extra checks on successful calls.
 */
function runCombo({ group, subject, inputs, roles = [], fn, samples = SAMPLES, shapeFree = false, nargout = 1, onOk = null }) {
  const rng = mulberry32(hashSeed(keyOf(subject, inputs, nargout)));
  const sigs = new Map();
  let ok = 0;
  let errs = 0;
  for (let s = 0; s < samples; s++) {
    const args = makeArgs(inputs, roles, rng, s);
    let outs;
    if (process.env.TYPES_TRACE === subject) console.error(`[trace] ${fmtCall(subject, args)}`); // last line printed = the call that hangs
    const tc = performance.now();
    try {
      outs = fn(args);
      guardTime(subject, inputs, nargout, performance.now() - tc, args);
    } catch (e) {
      guardTime(subject, inputs, nargout, performance.now() - tc, args);
      if (e instanceof ScriptError) { errs++; continue; }
      recordOnce(RESULTS.crashes, keyOf(subject, inputs, nargout), { subject, inputs, error: `${e && e.constructor && e.constructor.name}: ${e && e.message}`, example: fmtCall(subject, args) });
      errs++;
      continue;
    }
    ok++;
    const sig = outs.map((o) => typeStr(o, !shapeFree)).join(' | ');
    if (!sigs.has(sig)) sigs.set(sig, { n: 0, example: `${fmtCall(subject, args)}${outs.length ? ` = ${outs.map(fmt).join(' ; ')}` : ''}` });
    sigs.get(sig).n++;
    for (const o of outs) {
      const p = canonProblem(o);
      if (p) recordOnce(RESULTS.problems, keyOf(subject, inputs, nargout), { subject, inputs, message: p, example: fmtCall(subject, args) });
    }
    if (onOk) onOk(args, outs, inputs);
  }
  const rec = { group, subject, inputs, nargout, shapeFree, ok, errs, samples, sigs };
  if (group !== 'selftest') RESULTS.combos.push(rec);
  return rec;
}

/** Cartesian product, or a seeded random subset when too large. */
function combosOf(argSpecs, key) {
  const total = argSpecs.reduce((p, a) => p * a.types.length, 1);
  const out = [];
  if (total <= MAX_COMBOS) {
    let idx = new Array(argSpecs.length).fill(0);
    for (let n = 0; n < total; n++) {
      out.push(idx.map((i, p) => argSpecs[p].types[i]));
      for (let p = argSpecs.length - 1; p >= 0; p--) { if (++idx[p] < argSpecs[p].types.length) break; idx[p] = 0; }
    }
    return { combos: out, full: true };
  }
  const rng = mulberry32(hashSeed(`combos:${key}`));
  const seen = new Set();
  while (out.length < SAMPLED_COMBOS) {
    const c = argSpecs.map((a) => pick(rng, a.types));
    const k = c.join(',');
    if (!seen.has(k)) { seen.add(k); out.push(c); }
  }
  return { combos: out, full: false };
}

const SUBJECTS = new Map(); // subject -> {group, full, shapeFree arities, combos: number}

function runSubject({ group, subject, argSpecs, fn, shapeFree = false, nargout = 1, samples = SAMPLES, onOk = null }) {
  const { combos, full } = combosOf(argSpecs, subject);
  const label = nargout > 1 ? `${subject}/n${nargout}` : subject;
  if (!SUBJECTS.has(label)) SUBJECTS.set(label, { group, subject, nargout, combos: 0, full: true, shapeFree });
  const info = SUBJECTS.get(label);
  info.combos += combos.length;
  info.full = info.full && full;
  const t0 = Date.now();
  for (const inputs of combos) {
    runCombo({ group, subject, inputs, roles: argSpecs.map((a) => a.role), fn, samples, shapeFree, nargout, onOk });
  }
  if (process.env.TYPES_TIMING) console.log(`[timing] ${label}: ${combos.length} combinations, ${Date.now() - t0} ms`);
}

// ================================================================================================
// Documented rules of the operators (class, complexity, dims)
// ================================================================================================

const dimOf = (v) => sizeOf(v);
const scalarLike = (v) => (typeof v === 'number' || typeof v === 'boolean' || (isMatrix(v) && v.rows * v.cols === 1) || (typeof v === 'string' && v.length === 1));

function broadcast(a, b) {
  const [r1, c1] = dimOf(a); const [r2, c2] = dimOf(b);
  const d = (x, y) => (x === y ? x : x === 1 ? y : y === 1 ? x : -1);
  const r = d(r1, r2); const c = d(c1, c2);
  return r < 0 || c < 0 ? null : [r, c];
}

const anyCx = (args) => args.some(isComplex);

/** rule(args) -> {cls, cx, dims|undefined (undefined = not checked), dimsKnown}; dims === null: must throw. */
const ELEMENTWISE_ARITH = { cls: () => 'double', cx: anyCx, dims: (a) => broadcast(a[0], a[1]) };
const ELEMENTWISE_LOGICAL = { cls: () => 'logical', cx: () => false, dims: (a) => broadcast(a[0], a[1]) };
const OP_RULES = {
  plus: ELEMENTWISE_ARITH, minus: ELEMENTWISE_ARITH, times: ELEMENTWISE_ARITH, rdivide: ELEMENTWISE_ARITH,
  ldivide: ELEMENTWISE_ARITH, power: ELEMENTWISE_ARITH,
  complexpower: { cls: () => 'double', cx: () => true, dims: (a) => broadcast(a[0], a[1]) },
  eq: ELEMENTWISE_LOGICAL, ne: ELEMENTWISE_LOGICAL, lt: ELEMENTWISE_LOGICAL, le: ELEMENTWISE_LOGICAL,
  gt: ELEMENTWISE_LOGICAL, ge: ELEMENTWISE_LOGICAL, and: ELEMENTWISE_LOGICAL, or: ELEMENTWISE_LOGICAL, xor: ELEMENTWISE_LOGICAL,
  mtimes: {
    cls: () => 'double', cx: anyCx,
    dims: ([a, b]) => { if (scalarLike(a) || scalarLike(b)) return broadcast(a, b); const [m, n] = dimOf(a); const [n2, p] = dimOf(b); return n === n2 ? [m, p] : null; },
  },
  mrdivide: {
    cls: () => 'double', cx: anyCx,
    dims: ([a, b]) => { if (scalarLike(b)) return broadcast(a, b); const [m, n] = dimOf(a); const [p, n2] = dimOf(b); return n === n2 ? [m, p] : null; },
  },
  mldivide: {
    cls: () => 'double', cx: anyCx,
    dims: ([a, b]) => { if (scalarLike(a)) return broadcast(a, b); const [m, n] = dimOf(a); const [m2, p] = dimOf(b); return m === m2 ? [n, p] : null; },
  },
  mpower: {
    cls: () => 'double', cx: anyCx,
    dims: ([a, b]) => { if (scalarLike(a) && scalarLike(b)) return broadcast(a, b); if (!scalarLike(b)) return null; const [m, n] = dimOf(a); return m === n ? [m, n] : null; },
  },
  uminus: { cls: () => 'double', cx: anyCx, dims: ([a]) => dimOf(a) },
  uplus: { cls: () => 'double', cx: anyCx, dims: ([a]) => dimOf(a) },
  not: { cls: () => 'logical', cx: () => false, dims: ([a]) => dimOf(a) },
  transpose: { cls: ([a]) => classOf(a), cx: anyCx, dims: ([a]) => { const [r, c] = dimOf(a); return [c, r]; } },
  ctranspose: { cls: ([a]) => classOf(a), cx: anyCx, dims: ([a]) => { const [r, c] = dimOf(a); return [c, r]; } },
};
// The char transpose of a multi-character string is an error (charRows), and 'dims' of a transposed char row
// would be a column, which cannot exist in v1: the rule check only applies to successful calls.

const BINARY_OPS = ['plus', 'minus', 'times', 'rdivide', 'ldivide', 'power', 'complexpower', 'eq', 'ne', 'lt', 'le', 'gt', 'ge',
  'and', 'or', 'xor', 'mtimes', 'mrdivide', 'mldivide', 'mpower'];
const UNARY_OPS = ['uminus', 'uplus', 'not', 'transpose', 'ctranspose'];

function checkRule(subject, inputs, args, outs) {
  const rule = OP_RULES[subject];
  if (!rule) return;
  const out = outs[0];
  const problems = [];
  const cls = classOf(out);
  if (cls !== rule.cls(args)) problems.push(`class ${cls}, expected ${rule.cls(args)}`);
  if (isComplex(out) !== rule.cx(args)) problems.push(`${isComplex(out) ? 'complex' : 'real'} result, expected ${rule.cx(args) ? 'complex' : 'real'}`);
  const d = rule.dims(args);
  const [r, c] = sizeOf(out);
  if (d === null) problems.push(`succeeded although the operand shapes are incompatible (result ${r}x${c})`);
  else if (d[0] !== r || d[1] !== c) problems.push(`size ${r}x${c}, expected ${d[0]}x${d[1]}`);
  for (const p of problems) recordOnce(RESULTS.ruleMismatches, `${keyOf(subject, inputs)}: ${p}`, { subject, inputs, message: p, example: `${fmtCall(subject, args)} = ${fmt(out)}` });
}


// ================================================================================================
// Registry specs: argument needs of the functions (the "small table you maintain")
// ================================================================================================

/**
 * FUNCTION_SPECS[name] overrides the default (every argument takes every type, arities minIn..minIn+2 capped at 3).
 *   variants: [{args: [argSpec...], shapeFree: bool, nargouts: [1, ...]}]
 *   skip: 'reason' -> not exercised (functions that need handles, `sys` objects or io).
 * Functions that are not `pure` are always skipped. A function of the registry that is neither covered by a
 * successful call nor listed here is reported in the coverage diagnostics (not a failure).
 */
/** Constructors taking an optional size: zeros(), zeros(n), zeros(m, n), zeros([m n]): shape follows the argument VALUES. */
const SIZE_CONSTRUCTOR = { variants: [0, 1, 2, 3].map((k) => ({ args: new Array(k).fill(DIM), shapeFree: k > 0 })) };

const FUNCTION_SPECS = {
  ...Object.fromEntries(['zeros', 'ones', 'eye', 'cell', 'pi', 'π', 'Inf', 'NaN', 'inf', 'nan', 'true', 'false', 'i', 'j', 'rand', 'randn'].map((n) => [n, SIZE_CONSTRUCTOR])),
  randi: { variants: [1, 2, 3].map((k) => ({ args: [ANY, ...new Array(k - 1).fill(DIM)], shapeFree: k > 1 })) },
  repmat: { variants: [{ args: [ANY, DIM], shapeFree: true }, { args: [ANY, DIM, DIM], shapeFree: true }] },
  linspace: { variants: [{ args: [ANY, ANY], shapeFree: false }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  size: { variants: [{ args: [ANY], nargouts: [1, 2, 3] }, { args: [ANY, DIM] }] }, // size(A, dim): kind follows the TYPE of dim
  sum: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  prod: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  mean: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  max: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, ANY] }, { args: [ANY, arg(['e00']), DIM], shapeFree: true, nargouts: [1, 2] }] },
  min: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, ANY] }, { args: [ANY, arg(['e00']), DIM], shapeFree: true, nargouts: [1, 2] }] },
  // Functions whose result SHAPE legitimately depends on values (class + complexity are still checked):
  find: { variants: [{ args: [ANY], shapeFree: true, nargouts: [1, 2, 3] }, { args: [ANY, DIM], shapeFree: true, nargouts: [1, 2, 3] }] },
  any: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  all: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  // Text produced from a format / number: the LENGTH (hence '' vs a row) depends on values.
  sprintf: { variants: [1, 2, 3].map((k) => ({ args: new Array(k).fill(ANY), shapeFree: true })) },
  num2str: { variants: [{ args: [ANY], shapeFree: true }, { args: [ANY, ANY], shapeFree: true }] },
  mat2str: { variants: [{ args: [ANY], shapeFree: true }, { args: [ANY, ANY], shapeFree: true }] },
  colon: { variants: [{ args: [ANY, ANY], shapeFree: true }, { args: [ANY, ANY, ANY], shapeFree: true }] },
  logspace: { variants: [{ args: [ANY, ANY], shapeFree: false }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  reshape: { variants: [{ args: [ANY, DIM, DIM], shapeFree: true }] },
  diag: { variants: [{ args: [ANY], shapeFree: false }, { args: [ANY, DIM], shapeFree: true }] },
  sort: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, DIM], nargouts: [1, 2] }] },
  // unique: the number of unique values (hence scalar vs row vs column of C, and the length of ia/ic) follows the VALUES; class and complexity are checked.
  unique: { variants: [{ args: [ANY], nargouts: [1, 2, 3], shapeFree: true }] },
  // head(A, k), tail(A, k): k rows of A (all of them if A is shorter), so the shape follows the VALUE of k.
  head: { variants: [{ args: [ANY], shapeFree: true }, { args: [ANY, DIM], shapeFree: true }] },
  tail: { variants: [{ args: [ANY], shapeFree: true }, { args: [ANY, DIM], shapeFree: true }] },
  // rmmissing removes the rows with missing values and fillmissing may fill all or none: the shape and class follow the VALUES.
  rmmissing: { variants: [{ args: [ANY], shapeFree: true, nargouts: [1, 2] }] },
  circshift: { variants: [{ args: [ANY, DIM] }, { args: [ANY, DIM, DIM] }] },
  // ---- argument roles that need a spec ------------------------------------------------------------
  // Window length n: the shape follows the VALUE of n (the n-point window is a column of length n).
  hamming: { variants: [{ args: [ANY] , shapeFree: true }, { args: [ANY, ANY], shapeFree: true }] },
  hann: { variants: [{ args: [ANY], shapeFree: true }, { args: [ANY, ANY], shapeFree: true }] },
  blackman: { variants: [{ args: [ANY], shapeFree: true }, { args: [ANY, ANY], shapeFree: true }] },
  // Transform length n (fft(x, n)) and polynomial degree (polyfit(x, y, n)): shape follows the VALUE of the size argument.
  fft: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }, { args: [ANY, DIM, DIM], shapeFree: true }] },
  ifft: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }, { args: [ANY, DIM, DIM], shapeFree: true }] },
  // xcorr / freqz: the length of r (2·maxlag+1 or 2N-1) and of h/w (n or numel(w)) follow the VALUES (so scalar vs row vs column
  // kind does too); class and complexity follow the argument types. A scalar second argument is maxlag, a vector one is y.
  xcorr: { variants: [{ args: [ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY, ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY, ANY, CHR], nargouts: [1, 2], shapeFree: true }] },
  freqz: { variants: [{ args: [ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY, ANY], nargouts: [1, 2], shapeFree: true }] },
  // butter(n, Wn[, type][, 's']): the length of b and a (n+1 or 2n+1) follows the VALUES (n, numel(Wn), type); filtfilt keeps the shape of x.
  butter: { variants: [{ args: [ANY, ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY, CHR], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY, CHR, CHR], nargouts: [1, 2], shapeFree: true }] },
  filtfilt: { variants: [{ args: [ANY, ANY, ANY], shapeFree: true }] },
  polyfit: { variants: [{ args: [ANY, ANY, DIM], shapeFree: true }] },
  // fn-dsp.js: the LENGTH of upsample/downsample (n, phase), hilbert(x, n) and of the PSD outputs (nfft, window) follows VALUES, so the
  // scalar/row/column kind does too; class and complexity follow the argument types. chirp takes the method as text (5th argument).
  upsample: { variants: [{ args: [ANY, DIM], shapeFree: true }, { args: [ANY, DIM, DIM], shapeFree: true }] },
  downsample: { variants: [{ args: [ANY, DIM], shapeFree: true }, { args: [ANY, DIM, DIM], shapeFree: true }] },
  hilbert: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  periodogram: { variants: [1, 2, 3, 4].map((k) => ({ args: new Array(k).fill(ANY), nargouts: [1, 2], shapeFree: true })) },
  pwelch: { variants: [1, 2, 3, 4, 5].map((k) => ({ args: new Array(k).fill(ANY), nargouts: [1, 2], shapeFree: true })) },
  chirp: { variants: [[ANY], [ANY, ANY], [ANY, ANY, ANY], [ANY, ANY, ANY, ANY], [ANY, ANY, ANY, ANY, CHR], [ANY, ANY, ANY, ANY, CHR, ANY]].map((args) => ({ args })) },
  // Statistics along a dimension: the dimension is a value (std/var take [] as the weight placeholder).
  std: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, ANY], nargouts: [1, 2] }, { args: [ANY, ANY, DIM], shapeFree: true, nargouts: [1, 2] }] },
  var: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, ANY], nargouts: [1, 2] }, { args: [ANY, ANY, DIM], shapeFree: true, nargouts: [1, 2] }] },
  median: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  mode: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, DIM], shapeFree: true, nargouts: [1, 2] }] },
  // trapz(y, dim) (second argument a SCALAR while y is not) reads the scalar as the dimension, exactly like sum(A, dim) (MATLAB and Octave
  // do the same): the shape follows the VALUE of dim, so that form is shapeFree; trapz(x, y) with a non-scalar y is checked in full.
  trapz: { variants: [{ args: [ANY] }, { args: [ANY, arg(['rr', 'rc', 'rm', 'e00', 'e10', 'cr', 'cc', 'cm', 'ce', 'lr', 'lm', 'ch', 'ch0'])] }, { args: [ANY, DIM], shapeFree: true }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  cumtrapz: { variants: [{ args: [ANY] }, { args: [ANY, ANY] }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  // Statistics package (fn-stats.js, fn-special.js): reductions along `dim` (shape follows the VALUE of dim, like sum(A, dim)); the
  // flag/opt arguments take [] as the placeholder. quantile/prctile: numel(p) positions along dim; histcounts/hist: the number
  // of bins; nchoosek(v, k): C(n, k) rows (or a scalar for scalar v), 0 x k when k > numel(v).
  quantile: { variants: [{ args: [ANY, ANY], shapeFree: true }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  prctile: { variants: [{ args: [ANY, ANY], shapeFree: true }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  iqr: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  range: { variants: [{ args: [ANY] }, { args: [ANY, DIM], shapeFree: true }] },
  bounds: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, DIM], shapeFree: true, nargouts: [1, 2] }] },
  skewness: { variants: [{ args: [ANY] }, { args: [ANY, ANY] }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  kurtosis: { variants: [{ args: [ANY] }, { args: [ANY, ANY] }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  mad: { variants: [{ args: [ANY] }, { args: [ANY, ANY] }, { args: [ANY, ANY, DIM], shapeFree: true }] },
  zscore: { variants: [{ args: [ANY], nargouts: [1, 2, 3] }, { args: [ANY, ANY], nargouts: [1, 2, 3] }, { args: [ANY, ANY, DIM], shapeFree: true, nargouts: [1, 2, 3] }] },
  cummax: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, DIM], nargouts: [1, 2] }] },
  cummin: { variants: [{ args: [ANY], nargouts: [1, 2] }, { args: [ANY, DIM], nargouts: [1, 2] }] },
  movmean: { variants: [{ args: [ANY, ANY] }, { args: [ANY, ANY, DIM] }] },
  histcounts: { variants: [{ args: [ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY], nargouts: [1, 2], shapeFree: true }] },
  hist: { variants: [{ args: [ANY], nargouts: [1, 2], shapeFree: true }, { args: [ANY, ANY], nargouts: [1, 2], shapeFree: true }] },
  nchoosek: { variants: [{ args: [ANY, ANY], shapeFree: true }] },
  randperm: { variants: [{ args: [DIM], shapeFree: true }, { args: [DIM, DIM], shapeFree: true }] },
  // Need function handles or io: not exercised.
  feval: { skip: 'needs a function handle' },
  arrayfun: { skip: 'needs a function handle' },
  cellfun: { skip: 'needs a function handle' },
  // ---- systems (control): sg/sd/sx are the sys types; NUM* are the numeric argument roles of the constructors ----------
  tf: { variants: [{ args: [ANY] }, { args: [NUMV, NUMV] }, { args: [NUMV, NUMV, TS] }] },
  zpk: { variants: [{ args: [NUMV, NUMV, NUMV] }, { args: [NUMV, NUMV, NUMV, TS] }] },
  ss: { variants: [{ args: [SYS] }, { args: [NUMM, NUMM, NUMM, NUMM], shapeFree: true }, { args: [NUMM, NUMM, NUMM, NUMM, TS], shapeFree: true }] },
  // tfdata / zpkdata: the length of num, den, z, p is the order of the system (not part of the type).
  tfdata: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, CHR], nargouts: [1, 2, 3], shapeFree: true }] },
  zpkdata: { variants: [{ args: [SYS], nargouts: [1, 2, 3, 4], shapeFree: true }, { args: [SYS, CHR], nargouts: [1, 2, 3, 4], shapeFree: true }] },
  ssdata: { variants: [{ args: [SYS], nargouts: [1, 2, 3, 4, 5], shapeFree: true }] },
  series: { variants: [{ args: [SYSN, SYSN] }] },
  parallel: { variants: [{ args: [SYSN, SYSN] }] },
  feedback: { variants: [{ args: [SYSN, SYSN] }, { args: [SYSN, SYSN, arg(['rs', 'ls'])] }] },
  minreal: { variants: [{ args: [SYS] }, { args: [SYS, arg(['rs'], 'positive')] }] },
  pole: { variants: [{ args: [SYS], shapeFree: true }] }, // the number of poles is the order of the system
  zero: { variants: [{ args: [SYS], shapeFree: true }] },
  damp: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }] },
  dcgain: { variants: [{ args: [SYS] }] },
  isstable: { variants: [{ args: [SYS] }] },
  order: { variants: [{ args: [SYS] }] },
  isct: { variants: [{ args: [SYS] }] },
  isdt: { variants: [{ args: [SYS] }] },
  evalfr: { variants: [{ args: [SYS, NUMV] }] },
  freqresp: { variants: [{ args: [SYS, NUMV] }] },
  bode: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, NUMV], nargouts: [1, 2, 3], shapeFree: true }] },
  // nyquist / nichols: columns of the frequency vector length (default grid from the poles/zeros, or the value of w).
  nyquist: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, NUMV], nargouts: [1, 2, 3], shapeFree: true }] },
  nichols: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, NUMV], nargouts: [1, 2, 3], shapeFree: true }] },
  pzmap: { variants: [{ args: [SYS], nargouts: [1, 2], shapeFree: true }] }, // the number of poles/zeros is the order of the system
  // rlocus: r is (number of branches) x (number of gains); both follow the system order and the length of k.
  rlocus: { variants: [{ args: [SYS], nargouts: [1, 2], shapeFree: true }, { args: [SYS, NUMV], nargouts: [1, 2], shapeFree: true }] },
  margin: { variants: [{ args: [SYS], nargouts: [4] }] }, // slow (~7 ms per call); output 4 covers outputs 1-3
  // Time responses: the number of samples depends on the system dynamics and on Tf.
  step: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, arg(['rs'], 'positive')], nargouts: [1, 2, 3], shapeFree: true }] },
  impulse: { variants: [{ args: [SYS], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, arg(['rs'], 'positive')], nargouts: [1, 2, 3], shapeFree: true }] },
  // lsim: large time steps (up to 1e308) reach expm of A*dt with a huge norm (formerly an infinite loop; see FORMER_HANGS).
  lsim: { variants: [{ args: [SYS, NUMV, NUMV], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, NUMV, NUMV, NUMV], nargouts: [1, 2, 3], shapeFree: true }] },
  initial: { variants: [{ args: [SYS, NUMV], nargouts: [1, 2, 3], shapeFree: true }, { args: [SYS, NUMV, arg(['rs'], 'positive')], nargouts: [1, 2, 3], shapeFree: true }] },
  stepinfo: { variants: [{ args: [SYS], nargouts: [1, 2, 8] }, { args: [NUMV, NUMV], nargouts: [1, 8] }, { args: [NUMV, NUMV, arg(['rs'])], nargouts: [1, 8] }] },
  c2d: { variants: [{ args: [SYS, arg(['rs'], 'positive')] }, { args: [SYS, arg(['rs'], 'positive'), CHR] }] },
  c2dm: { variants: [
    { args: [NUMV, NUMV, arg(['rs'], 'positive')], nargouts: [1, 2], shapeFree: true },
    { args: [NUMV, NUMV, arg(['rs'], 'positive'), CHR], nargouts: [1, 2], shapeFree: true },
    { args: [arg(['rs', 'rm']), arg(['rs', 'rc']), arg(['rs', 'rr']), arg(['rs']), arg(['rs'], 'positive')], nargouts: [1, 2, 3, 4], shapeFree: true },
  ] },
  d2c: { variants: [{ args: [SYS] }, { args: [SYS, CHR] }] },
  d2d: { variants: [{ args: [SYS, arg(['rs'], 'positive')] }, { args: [SYS, arg(['rs'], 'positive'), CHR] }] },
  ctrb: { variants: [{ args: [SYS], shapeFree: true }, { args: [NUMM, NUMM], shapeFree: true }] },
  obsv: { variants: [{ args: [SYS], shapeFree: true }, { args: [NUMM, NUMM], shapeFree: true }] },
  place: { variants: [{ args: [NUMM, NUMM, NUMV], shapeFree: true }] },
  acker: { variants: [{ args: [NUMM, NUMM, NUMV], shapeFree: true }] },
  lyap: { variants: [{ args: [NUMM, NUMM] }] },
  dlyap: { variants: [{ args: [NUMM, NUMM] }] },
  care: { variants: [{ args: [NUMM, NUMM, NUMM], nargouts: [1, 2, 3] }, { args: [NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3] }] },
  dare: { variants: [{ args: [NUMM, NUMM, NUMM], nargouts: [1, 2, 3] }, { args: [NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3] }] },
  lqr: { variants: [{ args: [SYS, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }, { args: [NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }, { args: [NUMM, NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }] },
  dlqr: { variants: [{ args: [SYS, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }, { args: [NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }, { args: [NUMM, NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }] },
  lqe: { variants: [{ args: [NUMM, NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }] },
  dlqe: { variants: [{ args: [NUMM, NUMM, NUMM, NUMM, NUMM], nargouts: [1, 2, 3], shapeFree: true }] },
};

/** Not 'pure' (they advance the generator state) but their result TYPE must still follow the argument types. */
const RANDOM_FNS = new Set(['rand', 'randn', 'randi', 'randperm']);

function variantsFor(entry) {
  const spec = FUNCTION_SPECS[entry.name];
  if (spec && spec.skip) return { skip: spec.skip };
  if (spec) return { variants: spec.variants };
  const arities = [];
  for (let a = entry.minIn; a <= Math.min(entry.maxIn, entry.minIn + 2, 3); a++) arities.push(a);
  return { variants: arities.map((a) => ({ args: new Array(a).fill(ANY) })) };
}

// ================================================================================================
// Registry metadata checks (retClass / onComplex / retKind)
// ================================================================================================

function metaStats(name) {
  if (!RESULTS.stats.has(name)) RESULTS.stats.set(name, { problems: new Map(), ok: 0, okRealIn: 0, okComplexIn: 0 });
  return RESULTS.stats.get(name);
}

function checkMetadata(entry, args, outs) {
  const st = metaStats(entry.name);
  st.ok++;
  const inCx = args.some(isComplex);
  if (inCx) st.okComplexIn++; else st.okRealIn++;
  const flag = (rule, outIdx, why) => recordOnce(st.problems, rule, { rule, why, example: `${fmtCall(entry.name, args)} -> output ${outIdx + 1} = ${fmt(outs[outIdx])}` });
  // Per-output metadata (entry.outputs, registry.js header): output k uses outputs[k] when present; otherwise the PRIMARY
  // output uses the entry's own fields and every secondary output is expected to be a real double (indices, size components).
  const promoted = () => { // class of a concatenation: char > double > logical; double without operands
    const data = entry.name === 'cat' ? args.slice(1) : args;
    return data.some((x) => classOf(x) === 'char') ? 'char' : data.some((x) => classOf(x) === 'double') || data.length === 0 ? 'double' : 'logical';
  };
  outs.forEach((o, i) => {
    const cx = isComplex(o);
    const cls = classOf(o);
    const m = entry.outputs && entry.outputs[i] ? entry.outputs[i] : i === 0 ? entry : null;
    if (m === null) {
      if (cx) flag('secondary output is complex', i, 'secondary outputs are expected to be real');
      if (cls !== 'double') flag('secondary output is not double', i, `returned class ${cls}`);
      return;
    }
    if (!inCx) {
      if ((m.retClass === 'alwaysReal' || m.retClass === 'realToReal') && cx) flag(`retClass=${m.retClass}`, i, 'returned a complex value for real input');
      if ((m.retClass === 'complexVariant' || m.retClass === 'alwaysComplex') && !cx) flag(`retClass=${m.retClass}`, i, 'returned a real value for real input');
    } else {
      if ((m.onComplex === 'sameAsInput' || m.onComplex === 'complex') && !cx) flag(`onComplex=${m.onComplex}`, i, 'complex input gave a real result');
      if (m.onComplex === 'real' && cx) flag('onComplex=real', i, 'complex input gave a complex result');
      if (m.onComplex === 'error') flag('onComplex=error', i, 'complex input did not throw');
    }
    if ((m.retKind === 'double' || m.retKind === 'logical') && cls !== m.retKind) flag(`retKind=${m.retKind}`, i, `returned class ${cls}`);
    if (m.retKind === 'sameAsInput' && cls !== classOf(args[0])) flag('retKind=sameAsInput', i, `returned class ${cls} for first argument of class ${classOf(args[0])}`);
    if (m.retKind === 'promoted' && cls !== promoted()) flag('retKind=promoted', i, `returned class ${cls}, expected ${promoted()}`);
  });
}

// ================================================================================================
// Run everything once
// ================================================================================================

const COVERAGE = { functionsCovered: [], functionsSkipped: [], functionsUncovered: [], aliasChecks: 0, aliasDiffs: [] };
let ELAPSED_MS = 0;
let RAN = false;

function runAll() {
  if (RAN) return;
  RAN = true;
  const t0 = Date.now();

  // 1. Operators (with documented-rule check)
  for (const op of process.env.TYPES_ONLY ? [] : BINARY_OPS) {
    runSubject({
      group: 'ops', subject: op, argSpecs: [ANY, ANY], fn: (a) => [ops[op](a[0], a[1])],
      onOk: (args, outs, inputs) => checkRule(op, inputs, args, outs),
    });
  }
  for (const op of process.env.TYPES_ONLY ? [] : UNARY_OPS) {
    runSubject({
      group: 'ops', subject: op, argSpecs: [ANY], fn: (a) => [ops[op](a[0])],
      onOk: (args, outs, inputs) => checkRule(op, inputs, args, outs),
    });
  }

  // 2. Registry (dynamic)
  for (const name of names()) {
    if (process.env.TYPES_ONLY && process.env.TYPES_ONLY !== name) continue; // debugging aid: one function
    const entry = lookup(name);
    if (!entry.pure && !RANDOM_FNS.has(name)) { COVERAGE.functionsSkipped.push(`${name} (not pure)`); continue; }
    const v = variantsFor(entry);
    if (v.skip) { COVERAGE.functionsSkipped.push(`${name} (${v.skip})`); continue; }
    for (const variant of v.variants) {
      const arity = variant.args.length;
      if (arity < entry.minIn || arity > entry.maxIn) continue;
      for (const nargout of variant.nargouts || [1]) {
        if (nargout > entry.maxOut) continue;
        runSubject({
          group: 'functions', subject: name, argSpecs: variant.args, shapeFree: !!variant.shapeFree, nargout,
          fn: (a) => callFunction(name, a, nargout),
          onOk: (args, outs) => checkMetadata(entry, args, outs),
        });
      }
    }
  }

  if (process.env.TYPES_ONLY) { ELAPSED_MS = Date.now() - t0; return; }
  // 3. Indexing and concatenation (class + complexity only for indexing: shape follows index VALUES)
  runSubject({ group: 'indexing', subject: 'subsref1', argSpecs: [ANY, IDX], shapeFree: true, samples: SAMPLES_INDEX, fn: (a) => [subsref(a[0], [a[1]])] });
  runSubject({ group: 'indexing', subject: 'subsref2', argSpecs: [ANY, IDX, IDX], shapeFree: true, samples: SAMPLES_INDEX, fn: (a) => [subsref(a[0], [a[1], a[2]])] });
  runSubject({ group: 'indexing', subject: 'subsasgn1', argSpecs: [arg([...MAIN, 'undef']), IDX, ANY], shapeFree: true, samples: SAMPLES_INDEX, fn: (a) => [subsasgn(a[0], [a[1]], a[2])] });
  runSubject({ group: 'indexing', subject: 'subsasgn2', argSpecs: [arg([...MAIN, 'undef']), IDX, IDX, ANY], shapeFree: true, samples: SAMPLES_INDEX, fn: (a) => [subsasgn(a[0], [a[1], a[2]], a[3])] });
  runSubject({ group: 'indexing', subject: 'colon2', argSpecs: [ANY, ANY], shapeFree: true, samples: SAMPLES_INDEX, fn: (a) => [colon(a[0], a[1])] });
  runSubject({ group: 'indexing', subject: 'colon3', argSpecs: [ANY, ANY, ANY], shapeFree: true, samples: SAMPLES_INDEX, fn: (a) => [colon(a[0], a[1], a[2])] });
  runSubject({ group: 'concat', subject: 'horzcat2', argSpecs: [ANY, ANY], fn: (a) => [horzcat(...a)] });
  runSubject({ group: 'concat', subject: 'vertcat2', argSpecs: [ANY, ANY], fn: (a) => [vertcat(...a)] });
  runSubject({ group: 'concat', subject: 'horzcat3', argSpecs: [ANY, ANY, ANY], fn: (a) => [horzcat(...a)] });
  runSubject({ group: 'concat', subject: 'vertcat3', argSpecs: [ANY, ANY, ANY], fn: (a) => [vertcat(...a)] });

  // 4. Aliases must behave exactly like their primary name
  for (const name of names()) {
    const entry = lookup(name);
    if (!entry.pure || entry.aliases.length === 0) continue; // (random generators are not compared: they draw different numbers)
    const v = variantsFor(entry);
    if (v.skip) continue;
    const variant = v.variants[v.variants.length - 1];
    const { combos } = combosOf(variant.args, `alias:${name}`);
    for (const alias of entry.aliases) {
      for (const inputs of combos.slice(0, 120)) {
        const rng = mulberry32(hashSeed(`alias:${alias}:${inputs.join(',')}`));
        for (let s = 0; s < 3; s++) {
          const args = makeArgs(inputs, variant.args.map((a) => a.role), rng, s);
          const run = (n) => { try { return callFunction(n, args).map((o) => `${typeStr(o, true)}=${fmt(o)}`).join('|'); } catch (e) { return `error:${e.code || e}`; } };
          COVERAGE.aliasChecks++;
          const a = run(name); const b = run(alias);
          if (a !== b) COVERAGE.aliasDiffs.push(`${alias} vs ${name} on ${fmtCall(name, args)}: ${b} != ${a}`);
        }
      }
    }
  }

  // 5. Coverage of registry functions
  for (const name of names()) {
    const entry = lookup(name);
    if ((!entry.pure && !RANDOM_FNS.has(name)) || (FUNCTION_SPECS[name] && FUNCTION_SPECS[name].skip)) continue;
    const okCalls = RESULTS.combos.filter((c) => c.group === 'functions' && c.subject === name).reduce((n, c) => n + c.ok, 0);
    (okCalls > 0 ? COVERAGE.functionsCovered : COVERAGE.functionsUncovered).push(name);
  }
  ELAPSED_MS = Date.now() - t0;
}

// ================================================================================================
// Reporting helpers
// ================================================================================================

function violationsOf(combos) {
  const out = [];
  for (const c of combos) {
    if (c.sigs.size <= 1) continue;
    const [[sigA, A], [sigB, B]] = [...c.sigs.entries()];
    const level = (() => {
      const pa = sigA.split(' '); const pb = sigB.split(' ');
      if (pa[0] !== pb[0]) return 'class';
      if (pa[1] !== pb[1]) return 'complexity';
      return 'shape kind';
    })();
    out.push({
      subject: c.subject, inputs: c.inputs, nargout: c.nargout, level, group: c.group,
      text: `${keyOf(c.subject, c.inputs, c.nargout)}: ${level} depends on values: [${sigA}] for ${A.example}  but  [${sigB}] for ${B.example}`,
    });
  }
  return out;
}

function matches(known, rec) {
  return known.subject === rec.subject && (known.inputs === '*' || (known.inputs && rec.inputs && known.inputs.join(',') === rec.inputs.join(',')));
}

function splitKnown(records, known) {
  const unexpected = records.filter((r) => !known.some((k) => matches(k, r)));
  const stale = known.filter((k) => !records.some((r) => matches(k, r)));
  return { unexpected, stale };
}

const show = (arr) => arr.slice(0, 15).map((r) => `  - ${r.text || r}`).join('\n') + (arr.length > 15 ? `\n  ... and ${arr.length - 15} more` : '');

/** Debugging aid (TYPES_DUMP=1): prints every finding grouped by subject, with the first example. */
function dumpFindings() {
  const by = new Map();
  const add = (kind, subj, text) => { const k = `${kind} ${subj}`; if (!by.has(k)) by.set(k, { n: 0, text }); by.get(k).n++; };
  for (const v of violationsOf(RESULTS.combos)) add('VIOLATION', v.subject + (v.nargout > 1 ? `/n${v.nargout}` : ''), v.text);
  for (const [n, st] of RESULTS.stats) for (const p of st.problems.values()) add('META', `${n} ${p.rule}`, `${p.why}, e.g. ${p.example}`);
  for (const r of RESULTS.problems.values()) add('CANON', r.subject, `${r.message}: ${r.example}`);
  for (const r of RESULTS.crashes.values()) add('CRASH', r.subject, `${r.error}: ${r.example}`);
  for (const [k, v] of by) console.log(`${k} (x${v.n}): ${v.text}`);
  for (const [k, v] of [...SLOW_CALLS].sort((a, b) => b[1].ms - a[1].ms)) console.log(`SLOW ${k} ${v.ms.toFixed(0)} ms (x${v.count}): ${v.example}`);
}

// ================================================================================================
// Tests
// ================================================================================================

test('setup: run all type combinations', () => {
  runAll();
  if (process.env.TYPES_DUMP) dumpFindings();
  assert.ok(RESULTS.combos.length > 0);
});

test('harness self-test: a value-dependent result type is detected', () => {
  const sneaky = (a) => [typeof a[0] === 'number' && a[0] < 0 ? complexScalar(a[0], 0) : a[0]]; // real for x >= 0, complex for x < 0
  const rec = runCombo({ group: 'selftest', subject: 'sneaky', inputs: ['rs'], fn: sneaky });
  assert.equal(violationsOf([rec]).length, 1);
  assert.equal(violationsOf([rec])[0].level, 'complexity');
  const shape = runCombo({ group: 'selftest', subject: 'shapey', inputs: ['rs'], fn: (a) => [a[0] > 0 ? a[0] : makeMatrix(1, 2)] });
  assert.equal(violationsOf([shape])[0].level, 'shape kind');
  const lax = runCombo({ group: 'selftest', subject: 'shapey', inputs: ['rs'], shapeFree: true, fn: (a) => [a[0] > 0 ? a[0] : makeMatrix(1, 2)] });
  assert.equal(violationsOf([lax]).length, 0, 'shapeFree ignores the shape kind');
  const cls = runCombo({ group: 'selftest', subject: 'classy', inputs: ['rs'], fn: (a) => [a[0] > 0 ? a[0] : a[0] === 0] });
  assert.equal(violationsOf([cls])[0].level, 'class');
});

test('requirement 2: operator result types never depend on values', () => {
  runAll();
  const v = violationsOf(RESULTS.combos.filter((c) => c.group === 'ops'));
  const { unexpected } = splitKnown(v, KNOWN_VIOLATIONS);
  assert.equal(unexpected.length, 0, `value-dependent operator result types:\n${show(unexpected)}`);
});

test('requirement 2: registry function result types never depend on values', () => {
  runAll();
  const v = violationsOf(RESULTS.combos.filter((c) => c.group === 'functions'));
  const { unexpected } = splitKnown(v, KNOWN_VIOLATIONS);
  assert.equal(unexpected.length, 0, `value-dependent function result types:\n${show(unexpected)}`);
});

test('requirement 2: indexing, colon and concatenation (class + complexity; concat also shape kind)', () => {
  runAll();
  const v = violationsOf(RESULTS.combos.filter((c) => c.group === 'indexing' || c.group === 'concat'));
  const { unexpected } = splitKnown(v, KNOWN_VIOLATIONS);
  assert.equal(unexpected.length, 0, `value-dependent result types:\n${show(unexpected)}`);
});

test('KNOWN_VIOLATIONS: every listed entry still reproduces (remove fixed ones)', () => {
  runAll();
  const v = violationsOf(RESULTS.combos);
  const { stale } = splitKnown(v, KNOWN_VIOLATIONS);
  assert.equal(stale.length, 0, `stale KNOWN_VIOLATIONS entries: ${JSON.stringify(stale)}`);
});

test('operators follow the documented rules (class, real/complex, result size)', () => {
  runAll();
  const recs = [...RESULTS.ruleMismatches.values()].map((r) => ({ ...r, text: `${r.subject}(${r.inputs ? r.inputs.join(',') : '?'}): ${r.message}: ${r.example} (x${r.count})` }));
  const { unexpected, stale } = splitKnown(recs, KNOWN_RULE_MISMATCHES);
  assert.equal(unexpected.length, 0, `operator rule mismatches:\n${show(unexpected)}`);
  assert.equal(stale.length, 0, `stale KNOWN_RULE_MISMATCHES: ${JSON.stringify(stale)}`);
});

test('registry metadata (retClass, onComplex, retKind) matches observed behaviour', () => {
  runAll();
  const recs = [];
  for (const [name, st] of RESULTS.stats) {
    for (const p of st.problems.values()) recs.push({ subject: name, rule: p.rule, text: `${name}: ${p.rule}: ${p.why}, e.g. ${p.example} (x${p.count})` });
  }
  const known = KNOWN_METADATA_MISMATCHES;
  const unexpected = recs.filter((r) => !known.some((k) => k.subject === r.subject && (!k.rule || k.rule === r.rule)));
  const stale = known.filter((k) => !recs.some((r) => k.subject === r.subject && (!k.rule || k.rule === r.rule)));
  assert.equal(unexpected.length, 0, `metadata mismatches:\n${show(unexpected)}`);
  assert.equal(stale.length, 0, `stale KNOWN_METADATA_MISMATCHES: ${JSON.stringify(stale)}`);
});

test('results are in canonical form and no internal JS exception escapes', () => {
  runAll();
  const canon = [...RESULTS.problems.values()].map((r) => ({ ...r, text: `${keyOf(r.subject, r.inputs)}: ${r.message}: ${r.example}` }));
  const crashes = [...RESULTS.crashes.values()].map((r) => ({ ...r, text: `${keyOf(r.subject, r.inputs)}: ${r.error}: ${r.example}` }));
  const c1 = splitKnown(canon, KNOWN_CANON_PROBLEMS);
  const c2 = splitKnown(crashes, KNOWN_CRASHES);
  assert.equal(c1.unexpected.length, 0, `non-canonical results:\n${show(c1.unexpected)}`);
  assert.equal(c2.unexpected.length, 0, `internal exceptions (not ScriptError):\n${show(c2.unexpected)}`);
  assert.equal(c1.stale.length + c2.stale.length, 0, 'stale KNOWN_CANON_PROBLEMS / KNOWN_CRASHES entries');
});

test('aliases behave exactly like their primary name', () => {
  runAll();
  assert.equal(COVERAGE.aliasDiffs.length, 0, `alias differences:\n${show(COVERAGE.aliasDiffs)}`);
});

// ---- type table snapshot ------------------------------------------------------------------------

function buildTable() {
  const groups = { ops: {}, concat: {}, functions: {} };
  const bySubject = new Map();
  for (const c of RESULTS.combos) {
    if (!(c.group in groups) || c.ok === 0) continue;
    const label = c.nargout > 1 ? `${c.subject}/n${c.nargout}` : c.subject;
    const sigs = [...c.sigs.keys()].sort().join(' / ');
    const out = c.shapeFree ? `${sigs} (shape depends on values)` : sigs;
    const key = c.inputs.length === 0 ? '()' : c.inputs.join(',');
    const id = `${c.group}\u0000${label}`;
    if (!bySubject.has(id)) bySubject.set(id, new Map());
    const m = bySubject.get(id);
    if (!m.has(out)) m.set(out, []);
    m.get(out).push(key);
  }
  for (const [id, m] of [...bySubject.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const [group, label] = id.split('\u0000');
    const obj = {};
    for (const [out, keys] of [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) obj[out] = keys;
    groups[group][label] = obj;
  }
  const types = {};
  for (const id of [...MAIN, 'rr2', 'colon', ...SYS_IDS]) types[id] = TY[id].desc;
  return {
    format: 1,
    note: 'Generated by tests/script-runtime-types.test.mjs (UPDATE_SNAPSHOTS=1). See tests/script-studio/types/README.md.',
    types,
    ops: groups.ops,
    concat: groups.concat,
    functions: groups.functions,
  };
}

function stringifyTable(t) {
  const ind = (n) => '  '.repeat(n);
  const lines = ['{', `${ind(1)}"format": ${t.format},`, `${ind(1)}"note": ${JSON.stringify(t.note)},`, `${ind(1)}"types": ${JSON.stringify(t.types, null, 2).replace(/\n/g, `\n${ind(1)}`)},`];
  const sections = ['ops', 'concat', 'functions'];
  sections.forEach((sec, si) => {
    lines.push(`${ind(1)}"${sec}": {`);
    const subs = Object.keys(t[sec]);
    subs.forEach((sub, i) => {
      lines.push(`${ind(2)}${JSON.stringify(sub)}: {`);
      const outs = Object.keys(t[sec][sub]);
      outs.forEach((out, j) => lines.push(`${ind(3)}${JSON.stringify(out)}: ${JSON.stringify(t[sec][sub][out])}${j < outs.length - 1 ? ',' : ''}`));
      lines.push(`${ind(2)}}${i < subs.length - 1 ? ',' : ''}`);
    });
    lines.push(`${ind(1)}}${si < sections.length - 1 ? ',' : ''}`);
  });
  lines.push('}', '');
  return lines.join('\n');
}

test('type table snapshot (tests/script-studio/types/type-table.json)', (t) => {
  runAll();
  const table = buildTable();
  if (process.env.UPDATE_SNAPSHOTS === '1') {
    mkdirSync(dirname(TABLE_PATH), { recursive: true });
    writeFileSync(TABLE_PATH, stringifyTable(table));
    t.diagnostic(`snapshot written: ${TABLE_PATH}`);
    return;
  }
  assert.ok(existsSync(TABLE_PATH), `snapshot missing: ${TABLE_PATH} (run with UPDATE_SNAPSHOTS=1)`);
  const saved = JSON.parse(readFileSync(TABLE_PATH, 'utf8'));
  assert.deepEqual(saved.types, table.types, 'type catalogue changed (UPDATE_SNAPSHOTS=1)');
  const diffs = [];
  for (const sec of ['ops', 'concat', 'functions']) {
    const have = table[sec]; const want = saved[sec] || {};
    for (const sub of Object.keys(want)) {
      if (!(sub in have)) { t.diagnostic(`${sec}.${sub} is in the snapshot but no longer produced (removed from the registry?)`); continue; }
      if (JSON.stringify(have[sub]) !== JSON.stringify(want[sub])) diffs.push(`${sec}.${sub}`);
    }
    for (const sub of Object.keys(have)) {
      if (!(sub in want)) t.diagnostic(`${sec}.${sub} is not in the snapshot yet (new function): run UPDATE_SNAPSHOTS=1`);
    }
  }
  // Only changes to ALREADY recorded subjects fail: functions added by parallel work do not break the suite.
  assert.equal(diffs.length, 0, `type table changed for: ${diffs.join(', ')} (inspect, then regenerate with UPDATE_SNAPSHOTS=1)`);
});

// ---- coverage -------------------------------------------------------------------------------------

test('coverage report and minimum coverage', (t) => {
  runAll();
  const per = { ops: [0, 0, 0, 0], functions: [0, 0, 0, 0], indexing: [0, 0, 0, 0], concat: [0, 0, 0, 0] }; // combos, with success, calls, ok calls
  for (const c of RESULTS.combos) {
    const p = per[c.group];
    p[0]++; if (c.ok > 0) p[1]++; p[2] += c.samples; p[3] += c.ok;
    assert.ok(c.samples >= 30, 'every combination uses >= 30 value sets');
  }
  const total = Object.values(per).reduce((s, p) => s + p[2], 0);
  t.diagnostic(`types: ${MAIN.length} main (+ dim/index roles); samples/combination: ${SAMPLES} (indexing ${SAMPLES_INDEX})`);
  for (const [g, p] of Object.entries(per)) t.diagnostic(`${g}: ${p[0]} type combinations, ${p[1]} with >=1 successful evaluation, ${p[2]} calls (${p[3]} successful)`);
  t.diagnostic(`operators: ${BINARY_OPS.length} binary + ${UNARY_OPS.length} unary; total calls: ${total}; runtime of the sweep: ${ELAPSED_MS} ms`);
  t.diagnostic(`registry functions covered (${COVERAGE.functionsCovered.length}): ${COVERAGE.functionsCovered.join(', ')}`);
  if (COVERAGE.functionsSkipped.length) t.diagnostic(`skipped: ${COVERAGE.functionsSkipped.join(', ')}`);
  if (COVERAGE.functionsUncovered.length) t.diagnostic(`WARNING registry functions never evaluated successfully (add a FUNCTION_SPECS entry): ${COVERAGE.functionsUncovered.join(', ')}`);
  const unexpectedUncovered = COVERAGE.functionsUncovered.filter((n) => !KNOWN_UNCOVERED.includes(n));
  assert.deepEqual(unexpectedUncovered, [], 'registry functions never evaluated successfully: give them a FUNCTION_SPECS entry or list them in KNOWN_UNCOVERED');
  assert.deepEqual(KNOWN_UNCOVERED.filter((n) => !COVERAGE.functionsUncovered.includes(n)), [], 'stale KNOWN_UNCOVERED entries (now covered)');
  // Per-call time guard: nothing in the sweep may take long (slow functions are listed here and must be added to the specs).
  for (const [name, r] of [...SLOW_CALLS].sort((a, b) => b[1].ms - a[1].ms)) t.diagnostic(`SLOW (>${SLOW_CALL_MS} ms) ${name}: ${r.ms.toFixed(0)} ms, ${r.count} call(s), e.g. ${r.example}`);
  const worst = [...SLOW_CALLS].filter(([, r]) => r.ms > 2000);
  assert.equal(worst.length, 0, `calls slower than 2 s: ${worst.map(([n, r]) => `${n}: ${r.example}`).join('; ')}`);
  t.diagnostic(`alias comparisons: ${COVERAGE.aliasChecks}`);
  // Sanity: the sweep is not vacuous.
  for (const g of ['ops', 'functions', 'indexing', 'concat']) assert.ok(per[g][1] / per[g][0] > (g === 'ops' ? 0.4 : g === 'functions' ? 0.15 : 0.25), `${g}: too few combinations evaluated successfully`);
  for (const op of [...BINARY_OPS, ...UNARY_OPS]) assert.ok(RESULTS.combos.some((c) => c.subject === op && c.ok > 0), `${op} never succeeded`);
  // Wall-clock time depends on the machine and on how many test files run in parallel (shared CI runners vary by ~6 s for
  // the same commit), so it is reported, not asserted.
  if (ELAPSED_MS >= 25000) t.diagnostic(`WARNING sweep took ${ELAPSED_MS} ms (budget 25 s, target < 20 s for the whole file): consider reducing SAMPLES`);
});

test('FORMER_HANGS: calls that used to loop forever now return or throw (child process, 5 s timeout)', async () => {
  const { spawn } = await import('node:child_process');
  const root = new URL('../assets/js/script/runtime/', import.meta.url).href;
  const run = ({ name, js }) => new Promise((resolve) => {
    const src = `
      import { callFunction as C } from '${root}registry.js';
      import { makeMatrix as M } from '${root}value.js';
      const v = (...x) => M(1, x.length, Float64Array.from(x));
      const a22 = (a, b, c, d) => M(2, 2, Float64Array.of(a, c, b, d)); // row-major arguments
      try { ${js}; console.log('returned'); } catch (e) { console.log('threw ' + e.code); }
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', src], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve({ name, hung: true, out }); }, 5000);
    child.on('exit', () => { clearTimeout(timer); resolve({ name, hung: false, out }); });
  });
  const results = await Promise.all(FORMER_HANGS.map(run));
  for (const r of results) assert.equal(r.hung, false, `${r.name} hangs again`);
});
