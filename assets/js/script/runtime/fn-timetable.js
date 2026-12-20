// Funções de tempo do Function Registry (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa H): timetable, table2timetable, timetable2table,
// istimetable, retime e synchronize. Referência: docs/SCRIPT-RUNTIME.md, "Séries no tempo (etapa H)".
//
// Um timetable é uma tabela cuja primeira variável é o tempo, em segundos (table.js, isTimetable). retime e synchronize trocam a
// base de tempo com uma política declarada:
//   - método: 'fillwithmissing' (padrão: só os instantes que existem; NaN nos outros), 'fillwithconstant' ('Constant', c),
//     'previous' (retenção de ordem zero, para comandos discretos), 'next', 'nearest', 'linear', ou agregação por intervalo
//     [t(i), t(i+1)) com 'mean', 'sum', 'min', 'max', 'count' (NaN ignorados; intervalo vazio dá NaN, ou 0 em count e sum);
//   - pontas ('EndValues'): fora do intervalo dos dados, NaN ('none', o padrão: nada é extrapolado sem ser pedido), 'extrap' (o
//     método também fora: linear prolonga o primeiro e o último segmento; previous mantém o último valor) ou um número;
//   - tempos repetidos ('RepeatedTimes'): erro (o padrão, que diz o instante), 'first', 'last', 'mean', ou 'step': o instante
//     repetido é uma descontinuidade (um degrau), com o valor de antes e o de depois; a interpolação não atravessa o degrau, e no
//     próprio instante vale o valor de depois.
// Os tempos precisam estar em ordem crescente (sortrows(TT) ordena).
import { fail } from './errors.js';
import { entry, bad } from './fnlib.js';
import { isMatrix, makeMatrix, toMatrix, canon } from './value.js';
import { isTable, isTimetable, asTimetable, makeTable, columnKind } from './table.js';
import { isCell, cellTexts } from './cell-core.js';
import { isStruct } from './struct.js';
import { extent, meanOf, plainSum, gap, lerp } from './robust-stats.js';

function options(args, start, allowed, f) {
  const out = {};
  if ((args.length - start) % 2 !== 0) bad(f, 'as opções devem vir em pares nome-valor.');
  for (let k = start; k < args.length; k += 2) {
    const key = typeof args[k] === 'string' ? args[k].toLowerCase() : null;
    if (key === null || !allowed.includes(key)) bad(f, `opção desconhecida ou inválida (use ${allowed.join(', ')}).`);
    out[key] = args[k + 1];
  }
  return out;
}
const realVector = (v, f, what) => {
  const m = toMatrix(v);
  if (m.im || m.logical || !(m.rows === 1 || m.cols === 1 || m.rows * m.cols === 0)) bad(f, `${what} deve ser um vetor real.`);
  return Float64Array.from(m.re.subarray(0, m.rows * m.cols));
};
const positive = (v, f, what) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : bad(f, `${what} deve ser um número positivo.`));
const column = (x) => canon(makeMatrix(x.length, 1, Float64Array.from(x)));
const timesOf = (TT) => (typeof TT.columns[0] === 'number' ? Float64Array.of(TT.columns[0]) : TT.columns[0].re.subarray(0, TT.rows));

// ---- construção -------------------------------------------------------------------------------------------------------------------
/** Base regular: n instantes a partir de t0 com passo dt. */
const regular = (t0, dt, n) => Float64Array.from({ length: n }, (_, i) => t0 + i * dt);

function timetable(args, _nargout, hints = []) {
  const f = 'timetable';
  let k = 0;
  while (k < args.length && !(typeof args[k] === 'string' && ['rowtimes', 'samplerate', 'timestep', 'starttime', 'variablenames'].includes(args[k].toLowerCase()))) k++;
  const positional = args.slice(0, k), opts = options(args, k, ['rowtimes', 'samplerate', 'timestep', 'starttime', 'variablenames'], f);
  let data = positional, dataHints = hints.slice(0, k), time;
  const height = () => {
    if (!data.length) bad(f, 'dê pelo menos uma variável de dados.');
    const v = data[0];
    return isCell(v) ? v.rows : isStruct(v) ? v.elems.length : toMatrix(v).rows;
  };
  if ('rowtimes' in opts) time = realVector(opts.rowtimes, f, 'RowTimes');
  else if ('samplerate' in opts || 'timestep' in opts) {
    if ('samplerate' in opts && 'timestep' in opts) bad(f, "use 'SampleRate' ou 'TimeStep', não os dois.");
    const dt = 'timestep' in opts ? positive(opts.timestep, f, 'TimeStep') : 1 / positive(opts.samplerate, f, 'SampleRate');
    const t0 = 'starttime' in opts ? (typeof opts.starttime === 'number' && Number.isFinite(opts.starttime) ? opts.starttime : bad(f, 'StartTime deve ser um número.')) : 0;
    time = regular(t0, dt, height());
  } else {
    if (!positional.length) bad(f, 'dê os tempos: timetable(t, x, ...), ou use RowTimes, SampleRate ou TimeStep.');
    time = realVector(positional[0], f, 'o tempo');
    data = positional.slice(1); dataHints = hints.slice(1, k);
  }
  if ('starttime' in opts && !('samplerate' in opts || 'timestep' in opts)) bad(f, "StartTime vale com 'SampleRate' ou 'TimeStep'.");
  if (!time.every(Number.isFinite)) fail('timetableTime', { name: 'Time' });
  let names = data.map((_, i) => dataHints[i] || `Var${i + 1}`);
  if ('variablenames' in opts) {
    names = cellTexts(opts.variablenames) ?? (typeof opts.variablenames === 'string' ? [opts.variablenames] : null);
    if (!names || names.length !== data.length) fail('tableNames');
  }
  if (names.includes('Time')) fail('tableRepeatedName', { name: 'Time' });
  return [asTimetable(makeTable(['Time', ...names], [column(time), ...data], time.length))];
}

function table2timetable(args) {
  const f = 'table2timetable';
  const T = args[0];
  if (!isTable(T)) bad(f, 'o argumento deve ser uma tabela.');
  const opts = options(args, 1, ['rowtimes'], f);
  if (!('rowtimes' in opts)) return [asTimetable(makeTable(T.names, T.columns, T.rows, T.descriptions ?? null))];
  const spec = opts.rowtimes;
  if (typeof spec === 'string') {
    const j = T.names.indexOf(spec);
    if (j < 0) fail('tableNames', { name: spec });
    const order = [j, ...T.names.map((_, i) => i).filter((i) => i !== j)];
    return [asTimetable(makeTable(order.map((i) => T.names[i]), order.map((i) => T.columns[i]), T.rows, T.descriptions ? order.map((i) => T.descriptions[i]) : null))];
  }
  const t = realVector(spec, f, 'RowTimes');
  if (t.length !== T.rows) fail('tableHeight');
  if (T.names.includes('Time')) fail('tableRepeatedName', { name: 'Time' });
  return [asTimetable(makeTable(['Time', ...T.names], [column(t), ...T.columns], T.rows, T.descriptions ? ['', ...T.descriptions] : null))];
}

function timetable2table(args) {
  const TT = args[0];
  if (!isTimetable(TT)) bad('timetable2table', 'o argumento deve ser um timetable.');
  return [makeTable(TT.names, TT.columns, TT.rows, TT.descriptions ?? null)];
}

// ---- retime -----------------------------------------------------------------------------------------------------------------------
const INTERP = ['fillwithmissing', 'fillwithconstant', 'previous', 'next', 'nearest', 'linear'];
const AGG = ['mean', 'sum', 'min', 'max', 'count'];

/**
 * Amostras de uma subcoluna preparadas pela política de tempos repetidos: {t, left, right} com tempos únicos crescentes; `left` é o
 * valor que vale à esquerda do instante (antes do degrau) e `right` no instante e depois.
 */
function prepare(time, y, repeated) {
  const n = time.length, t = [], left = [], right = [];
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && time[j] === time[i]) j++;
    if (j - i > 1) {
      if (repeated === 'error') fail('timetableRepeated', { time: time[i] });
      const group = Array.from(y.subarray(i, j));
      if (repeated === 'first') { left.push(group[0]); right.push(group[0]); }
      else if (repeated === 'last') { left.push(group.at(-1)); right.push(group.at(-1)); }
      else if (repeated === 'mean') { const m = meanOf(Float64Array.from(group.filter((x) => !Number.isNaN(x)))); left.push(m); right.push(m); }
      else { left.push(group[0]); right.push(group.at(-1)); } // step
    } else { left.push(y[i]); right.push(y[i]); }
    t.push(time[i]);
    i = j;
  }
  return { t, left, right };
}

/** Valor em q pelas amostras s, com o método e a política das pontas. */
function interpolate(s, q, method, endValues, constant) {
  const { t, left, right } = s, n = t.length;
  if (!n) return method === 'fillwithconstant' ? constant : NaN;
  let lo = 0, hi = n - 1;
  if (q < t[0] || q > t[n - 1]) {
    if (endValues === 'none') return method === 'fillwithconstant' ? constant : NaN;
    if (typeof endValues === 'number') return endValues;
    // extrap: o método também fora
    if (method === 'linear') {
      if (n < 2) return right[0];
      const [a, b] = q < t[0] ? [0, 1] : [n - 2, n - 1];
      return lerp(right[a], left[b], t[a], t[b], q);
    }
    if (method === 'previous') return q > t[n - 1] ? right[n - 1] : NaN;
    if (method === 'next') return q < t[0] ? left[0] : NaN;
    if (method === 'nearest') return q < t[0] ? left[0] : right[n - 1];
    return method === 'fillwithconstant' ? constant : NaN;
  }
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (t[mid] <= q) lo = mid; else hi = mid - 1; } // t[lo] <= q
  if (t[lo] === q) return right[lo];
  if (method === 'fillwithmissing') return NaN;
  if (method === 'fillwithconstant') return constant;
  const a = lo, b = lo + 1;
  if (method === 'previous') return right[a];
  if (method === 'next') return left[b];
  if (method === 'nearest') return gap(t[a], q) < gap(q, t[b]) ? right[a] : left[b];
  return lerp(right[a], left[b], t[a], t[b], q); // linear, sem atravessar degraus (right/left)
}

/**
 * Agregação por intervalo [q(i), q(i+1)); o último intervalo tem a largura do anterior (ou fecha em q(end) com um só instante).
 * Tempos repetidos seguem 'RepeatedTimes' quando dito: 'error' recusa, 'first'/'last'/'mean' reduzem cada grupo a uma amostra e 'step'
 * mantém todas as amostras (cada uma entra no intervalo do seu instante). Sem a opção, todas as amostras contam (como 'step').
 */
function aggregate(time, y0, q, method, repeated) {
  let t = time, y = y0;
  if (repeated !== 'step') { const s = prepare(time, y0, repeated); t = Float64Array.from(s.t); y = Float64Array.from(s.right); }
  const out = new Float64Array(q.length);
  const edge = (i) => (i + 1 < q.length ? q[i + 1] : q.length > 1 ? q[i] + (q[i] - q[i - 1]) : q[i]);
  let k = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = edge(i);
    while (k < t.length && t[k] < a) k++;
    let j = k, count = 0;
    const vals = new Float64Array(Math.max(0, t.length - k));
    while (j < t.length && (t[j] < b || (q.length === 1 && t[j] === a))) { if (!Number.isNaN(y[j])) vals[count++] = y[j]; j++; }
    const v = vals.subarray(0, count);
    if (method === 'count') out[i] = count;
    else if (method === 'sum') out[i] = plainSum(v);
    else if (!count) out[i] = NaN;
    else if (method === 'mean') out[i] = meanOf(v);
    else out[i] = extent(v)[method === 'min' ? 0 : 1];
  }
  return out;
}

function policy(opts, f) {
  let endValues = 'none';
  if ('endvalues' in opts) {
    const e = opts.endvalues;
    if (typeof e === 'number') endValues = e;
    else if (typeof e === 'string' && ['none', 'extrap'].includes(e.toLowerCase())) endValues = e.toLowerCase();
    else bad(f, "EndValues deve ser 'none', 'extrap' ou um número.");
  }
  let repeated = 'error', repeatedGiven = false;
  if ('repeatedtimes' in opts) {
    const r = typeof opts.repeatedtimes === 'string' ? opts.repeatedtimes.toLowerCase() : '';
    if (!['error', 'first', 'last', 'mean', 'step'].includes(r)) bad(f, "RepeatedTimes deve ser 'error', 'first', 'last', 'mean' ou 'step'.");
    repeated = r; repeatedGiven = true;
  }
  let constant = NaN;
  if ('constant' in opts) { if (typeof opts.constant !== 'number') bad(f, 'Constant deve ser um número.'); constant = opts.constant; }
  return { endValues, repeated, repeatedGiven, constant };
}

function methodOf(v, f) {
  const m = typeof v === 'string' ? v.toLowerCase() : '';
  if (!INTERP.includes(m) && !AGG.includes(m)) bad(f, `método desconhecido (use ${[...INTERP, ...AGG].join(', ')}).`);
  return m;
}

/**
 * Encaixa a base regular nos instantes originais: um instante gerado por t0 + i * dt que difere de um instante dos dados por menos de
 * 1e-9 * dt (erro de arredondamento do passo, como 0.1 * 3 = 0.30000000000000004 contra 0.3) passa a ser esse instante, e não cai
 * fora do último dado por 1 ulp. `grids`: vetores crescentes de instantes dos dados.
 */
function snapToTimes(q, dt, grids) {
  const tol = 1e-9 * dt;
  for (let i = 0; i < q.length; i++) {
    let best = q[i], bestD = tol;
    for (const t of grids) {
      let lo = 0, hi = t.length; // primeiro índice com t[idx] >= q[i]
      while (lo < hi) { const mid = (lo + hi) >> 1; if (t[mid] < q[i]) lo = mid + 1; else hi = mid; }
      for (const idx of [lo - 1, lo]) if (idx >= 0 && idx < t.length && Math.abs(t[idx] - q[i]) <= bestD) { bestD = Math.abs(t[idx] - q[i]); best = t[idx]; }
    }
    q[i] = best;
  }
  return q;
}

/** Tolerância temporal entre séries: 1e-9 do menor passo positivo de qualquer uma (0 se nenhuma tem passo). */
function timeTolerance(times) {
  let m = Infinity;
  for (const t of times) for (let i = 1; i < t.length; i++) { const d = t[i] - t[i - 1]; if (d > 0 && d < m) m = d; }
  return Number.isFinite(m) ? 1e-9 * m : 0;
}

/** Instantes de `time` a menos de `tol` de um instante de `q` passam a valer esse instante (cópia; time e q crescentes). */
function alignTo(time, q, tol) {
  if (!(tol > 0) || !q.length) return time;
  const out = Float64Array.from(time);
  for (let i = 0; i < out.length; i++) {
    let lo = 0, hi = q.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (q[mid] < out[i]) lo = mid + 1; else hi = mid; }
    let best = out[i], bd = tol;
    for (const j of [lo - 1, lo]) if (j >= 0 && j < q.length && Math.abs(q[j] - out[i]) <= bd) { bd = Math.abs(q[j] - out[i]); best = q[j]; }
    out[i] = best;
  }
  return out;
}

/** Nova base de tempo: vetor crescente, ou 'regular' com 'TimeStep'/'SampleRate' entre o primeiro e o último instante. */
function newBasis(spec, opts, span, f, grids = []) {
  if (typeof spec === 'string') {
    if (spec.toLowerCase() !== 'regular') return null;
    if (('timestep' in opts) === ('samplerate' in opts)) bad(f, "'regular' pede 'TimeStep' ou 'SampleRate'.");
    const dt = 'timestep' in opts ? positive(opts.timestep, f, 'TimeStep') : 1 / positive(opts.samplerate, f, 'SampleRate');
    const [a, b] = span;
    if (!Number.isFinite(a)) return new Float64Array(0);
    const n = Math.floor((b - a) / dt * (1 + 1e-12) + 1e-9) + 1;
    return snapToTimes(regular(a, dt, n), dt, grids);
  }
  const q = realVector(spec, f, 'a nova base de tempo');
  for (let i = 1; i < q.length; i++) if (!(q[i] > q[i - 1])) bad(f, 'a nova base de tempo deve ser crescente, sem repetições.');
  if (!q.every(Number.isFinite)) bad(f, 'a nova base de tempo deve ter só valores finitos.');
  return q;
}

function checkSorted(time, f) {
  for (let i = 1; i < time.length; i++) if (time[i] < time[i - 1]) fail('timetableUnsorted', { time: time[i] });
}

/** As variáveis de TT na nova base q: uma coluna de saída por variável, com a largura dela. */
function retimeColumns(TT, q, method, pol, f, tol = 0) {
  const time = alignTo(timesOf(TT), q, tol);
  checkSorted(time, f);
  return TT.columns.slice(1).map((c, k) => {
    const name = TT.names[k + 1];
    if (columnKind(c) !== 'num' || (isMatrix(c) && c.im)) fail('retimeVariable', { name, kind: isCell(c) ? 'cell' : isStruct(c) ? 'struct' : 'complex' });
    const m = toMatrix(c);
    const out = makeMatrix(q.length, m.cols);
    for (let col = 0; col < m.cols; col++) {
      const y = m.re.subarray(col * m.rows, (col + 1) * m.rows);
      if (AGG.includes(method)) out.re.set(aggregate(time, y, q, method, pol.repeatedGiven ? pol.repeated : 'step'), col * q.length);
      else {
        const s = prepare(time, y, pol.repeated);
        for (let i = 0; i < q.length; i++) out.re[col * q.length + i] = interpolate(s, q[i], method, pol.endValues, pol.constant);
      }
    }
    return canon(out);
  });
}

const RETIME_OPTS = ['timestep', 'samplerate', 'endvalues', 'repeatedtimes', 'constant'];
function retime(args) {
  const f = 'retime';
  const TT = args[0];
  if (!isTimetable(TT)) bad(f, 'o primeiro argumento deve ser um timetable.');
  if (args.length < 2) bad(f, "dê a nova base de tempo: retime(TT, t, método) ou retime(TT, 'regular', método, 'TimeStep', dt).");
  let k = 2, method = 'fillwithmissing';
  if (k < args.length && typeof args[k] === 'string' && !RETIME_OPTS.includes(args[k].toLowerCase())) method = methodOf(args[k++], f);
  const opts = options(args, k, RETIME_OPTS, f);
  const time = timesOf(TT);
  const q = newBasis(args[1], opts, [time[0], time[time.length - 1]], f, [time]);
  if (!q) bad(f, "a nova base de tempo deve ser um vetor crescente ou 'regular'.");
  if (method === 'fillwithconstant' && !('constant' in opts)) bad(f, "'fillwithconstant' pede 'Constant', c.");
  const pol = policy(opts, f);
  const cols = retimeColumns(TT, q, method, pol, f, timeTolerance([time]));
  return [asTimetable(makeTable(TT.names, [column(q), ...cols], q.length, TT.descriptions ?? null))];
}

// ---- synchronize ------------------------------------------------------------------------------------------------------------------
function synchronize(args) {
  const f = 'synchronize';
  let n = 0;
  while (n < args.length && isTimetable(args[n])) n++;
  if (n < 2) bad(f, 'dê pelo menos dois timetables.');
  const tts = args.slice(0, n);
  let k = n, basis = 'union', method = 'fillwithmissing';
  const basisWords = ['union', 'intersection', 'first', 'last', 'regular'];
  const isMethodWord = (x) => typeof x === 'string' && [...INTERP, ...AGG].includes(x.toLowerCase());
  if (k < args.length && !isMethodWord(args[k]) && !(typeof args[k] === 'string' && RETIME_OPTS.includes(args[k].toLowerCase()))) basis = args[k++];
  if (k < args.length && typeof args[k] === 'string' && !RETIME_OPTS.includes(args[k].toLowerCase())) method = methodOf(args[k++], f);
  const opts = options(args, k, RETIME_OPTS, f);
  const times = tts.map(timesOf);
  times.forEach((t) => checkSorted(t, f));
  const tol = timeTolerance(times);
  let q;
  if (typeof basis === 'string') {
    const b = basis.toLowerCase();
    if (!basisWords.includes(b)) bad(f, `a base de tempo deve ser ${basisWords.map((w) => `'${w}'`).join(', ')} ou um vetor.`);
    if (b === 'union') {
      const u = Float64Array.from(new Set(times.flatMap((t) => Array.from(t)))).sort();
      const kept = [];
      for (const x of u) if (!kept.length || x - kept[kept.length - 1] > tol) kept.push(x);
      q = Float64Array.from(kept);
    } else if (b === 'intersection') {
      const sets = times.map((t) => new Set(t));
      q = Float64Array.from(new Set(times[0])).sort().filter((x) => times.every((t, i) => sets[i].has(alignTo(Float64Array.of(x), t, tol)[0])));
    }
    else if (b === 'first') q = Float64Array.from(new Set(times[0]));
    else if (b === 'last') q = Float64Array.from(new Set(times.at(-1)));
    else {
      const all = times.filter((t) => t.length);
      const span = all.length ? [Math.min(...all.map((t) => t[0])), Math.max(...all.map((t) => t[t.length - 1]))] : [NaN, NaN];
      q = newBasis('regular', opts, span, f, all);
    }
  } else q = newBasis(basis, opts, [0, 0], f);
  if (method === 'fillwithconstant' && !('constant' in opts)) bad(f, "'fillwithconstant' pede 'Constant', c.");
  const pol = policy(opts, f);
  const names = ['Time'], columns = [column(q)];
  const all = tts.flatMap((t) => t.names.slice(1));
  tts.forEach((TT, i) => {
    const cols = retimeColumns(TT, q, method, pol, f, tol);
    TT.names.slice(1).forEach((nm, j) => {
      names.push(all.filter((x) => x === nm).length > 1 ? `${nm}_${i + 1}` : nm);
      columns.push(cols[j]);
    });
  });
  if (new Set(names).size !== names.length) fail('tableRepeatedName', { name: names.find((x, i) => names.indexOf(x) !== i) });
  return [asTimetable(makeTable(names, columns, q.length))];
}

export const ENTRIES = [
  entry({
    name: 'timetable', fn: timetable, minIn: 1, maxIn: Infinity, onComplex: 'n/a', retKind: 'table', nameHints: true,
    doc: "Tabela com o tempo (em segundos) na primeira variável, Time: timetable(t, x, y), timetable(x, 'SampleRate', fs), timetable(x, 'TimeStep', dt, 'StartTime', t0) ou timetable(x, 'RowTimes', t). Use com retime e synchronize.",
    example: 'TT = timetable((0:0.1:0.3)\', [1; 2; 3; 4])',
  }),
  entry({
    name: 'table2timetable', fn: table2timetable, minIn: 1, maxIn: 3, onComplex: 'n/a', retKind: 'table',
    doc: "Timetable a partir de uma tabela: a primeira variável vira o tempo, ou a variável (ou o vetor) de 'RowTimes'.",
    example: "TT = table2timetable(table([0; 1], [5; 6], 'VariableNames', {'t', 'x'}))",
  }),
  entry({
    name: 'timetable2table', fn: timetable2table, onComplex: 'n/a', retKind: 'table',
    doc: 'Tabela comum a partir de um timetable, com o tempo como primeira variável.',
    example: "T = timetable2table(timetable([0; 1], [5; 6]))",
  }),
  entry({
    name: 'istimetable', fn: (a) => [isTimetable(a[0])], retKind: 'logical', onComplex: 'n/a',
    doc: 'Verdadeiro se o valor é um timetable.', example: 'flag = istimetable(timetable(0, 1))',
  }),
  entry({
    name: 'retime', fn: retime, minIn: 2, maxIn: 11, onComplex: 'n/a', retKind: 'table',
    doc: "Leva um timetable a outra base de tempo: retime(TT, t, 'linear') ou retime(TT, 'regular', 'previous', 'TimeStep', dt). Métodos: fillwithmissing (padrão), fillwithconstant, previous (retenção de ordem zero), next, nearest, linear, e mean, sum, min, max, count por intervalo. Fora dos dados dá NaN ('EndValues', 'extrap' ou um número mudam); tempos repetidos são erro ('RepeatedTimes': first, last, mean ou step, que trata o instante como um degrau).",
    example: "TT2 = retime(timetable([0; 1; 2], [0; 10; 20]), [0.5; 1.5], 'linear')",
  }),
  entry({
    name: 'synchronize', fn: synchronize, minIn: 2, maxIn: Infinity, onComplex: 'n/a', retKind: 'table',
    doc: "Junta timetables numa base de tempo comum: synchronize(TT1, TT2) na união dos tempos, sem interpolar (NaN onde não há amostra); synchronize(TT1, TT2, 'union', 'linear'), 'intersection', 'first', 'last', um vetor ou 'regular' com 'TimeStep'. Mesmas políticas de retime. Nomes repetidos ganham _1, _2.",
    example: "TT = synchronize(timetable([0; 1], [1; 2]), timetable([0.5; 1], [5; 6]))",
  }),
];

const sample = () => asTimetable(makeTable(['Time', 'x'], [makeMatrix(2, 1, Float64Array.of(0, 1)), makeMatrix(2, 1, Float64Array.of(2, 3))]));
/** Argumentos de exemplo para tests/script-runtime-registry.test.mjs. */
export const SAMPLES = {
  timetable: [makeMatrix(2, 1, Float64Array.of(0, 1)), makeMatrix(2, 1, Float64Array.of(2, 3))],
  table2timetable: [makeTable(['t', 'x'], [makeMatrix(2, 1, Float64Array.of(0, 1)), makeMatrix(2, 1, Float64Array.of(2, 3))])],
  timetable2table: [sample()], istimetable: [sample()], retime: [sample(), makeMatrix(2, 1, Float64Array.of(0.5, 1)), 'linear'],
  synchronize: [sample(), sample()],
};
