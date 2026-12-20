// Funções de tabela do Function Registry (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa G): groupsummary, join, rmmissing e fillmissing.
// Referência: docs/SCRIPT-RUNTIME.md, "Grupos, junções e ausentes (etapa G)".
//
// Ausente: NaN num número (real ou complexo) e '' num texto de uma célula de textos; lógicos e estruturas nunca são ausentes.
//
// groupsummary(T, grupos[, métodos[, dados]]): uma linha por combinação dos valores das variáveis de grupo, na ordem crescente de
// sortrows (números, lógicos, textos), com GroupCount e uma variável método_dado por método e variável de dados. Os métodos
// ignoram os NaN; um grupo sem nenhum valor dá NaN (mean, median, min, max, std, var, range) ou 0 (sum, nnz). Um valor ausente
// numa variável de grupo forma um grupo próprio, no fim ('IncludeMissingGroups', false os tira).
//
// join(A, B[, 'Keys', k | 'LeftKeys', a, 'RightKeys', b]): A com as variáveis de B da linha de B que tem a mesma chave, na ordem de A.
// Cada chave de A precisa existir em B, e as chaves de B são únicas (o erro diz qual chave falta ou se repete). Chave padrão: as
// variáveis de mesmo nome. Uma variável que não é chave e existe nos dois lados recebe o sufixo _left/_right.
//
// rmmissing(X): tira as linhas com algum ausente (ou com pelo menos 'MinNumMissing'); num vetor, os elementos. [Y, tf] dá as linhas
// tiradas. fillmissing(X, método): 'constant' v, 'previous', 'next', 'nearest' ou 'linear' (pela posição ou por 'SamplePoints'),
// coluna a coluna; 'EndValues' ('extrap', o padrão: o método também nas pontas; 'none'; 'previous'; 'next'; ou um número) decide
// as pontas. [Y, tf] dá onde foi preenchido.
import { fail } from './errors.js';
import { entry, bad } from './fnlib.js';
import { isMatrix, makeMatrix, toMatrix, sizeOf, canon, describe } from './value.js';
import { isTable, makeTable, selectTable, columnKind, tableVariables, uniqueName } from './table.js';
import { isCell, makeCell, cellTexts } from './cell-core.js';
import { isStruct, makeStruct } from './struct.js';
import { tableRowComparator, tableRowOrderBy, pickRows, pickCellRows } from './fn-table-ops.js';
import { extent, medianOfSorted, plainSum, meanOf, varianceStd } from './robust-stats.js';

/** Pares nome-valor a partir de args[start] ({chave em minúsculas: valor}); nome desconhecido é erro. */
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
const flagOf = (v, f, what) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number' && (v === 0 || v === 1)) return v === 1;
  return bad(f, `${what} deve ser true ou false.`);
};
/** Variáveis de uma tabela por nome, célula de nomes, número(s) ou máscara lógica: posições 0-based. */
function variablesOf(T, spec, f) {
  const byName = tableVariables(T, spec);
  if (byName) return byName;
  if (typeof spec === 'number' || typeof spec === 'boolean' || isMatrix(spec)) {
    const m = toMatrix(spec);
    if (m.im) bad(f, 'as variáveis devem ser nomes, uma célula de nomes, números ou uma máscara lógica.');
    if (m.logical) {
      if (m.rows * m.cols !== T.cols) bad(f, 'a máscara de variáveis deve ter uma posição por variável.');
      return Array.from(m.re).flatMap((x, j) => (x ? [j] : []));
    }
    return Array.from(m.re.slice(0, m.rows * m.cols), (x) => {
      if (!Number.isInteger(x) || x < 1 || x > T.cols) fail('indexOutOfBounds', { index: x, dim: 2, size: T.cols });
      return x - 1;
    });
  }
  return bad(f, 'as variáveis devem ser nomes, uma célula de nomes, números ou uma máscara lógica.');
}

// ---- ausentes ---------------------------------------------------------------------------------------------------------------------
/** Ausentes por linha e coluna de uma variável (ou matriz): {rows, cols, at(r, c)}. */
function missingOf(v) {
  if (isCell(v)) {
    const texts = cellTexts(v);
    return { rows: v.rows, cols: v.cols, at: texts ? (r, c) => texts[c * v.rows + r] === '' : () => false };
  }
  if (isStruct(v)) return { rows: v.elems.length, cols: 1, at: () => false };
  if (typeof v === 'number') return { rows: 1, cols: 1, at: () => Number.isNaN(v) };
  if (typeof v === 'boolean') return { rows: 1, cols: 1, at: () => false };
  if (isMatrix(v)) {
    const { re, im, rows, cols, logical } = v;
    return { rows, cols, at: logical ? () => false : (r, c) => Number.isNaN(re[c * rows + r]) || (im !== null && Number.isNaN(im[c * rows + r])) };
  }
  return null;
}

// ---- groupsummary -----------------------------------------------------------------------------------------------------------------
/**
 * Métodos de groupsummary. Cada um recebe as estatísticas de um grupo ({vals: valores sem NaN em Float64Array, miss: quantos NaN}); um
 * grupo sem valores dá NaN (0 em sum e nnz). Mapa (sem protótipo): 'constructor' ou 'toString' não são métodos.
 */
const sortedOf = (st) => st.sorted ?? (st.sorted = Float64Array.from(st.vals).sort());
const spreadOf = (st) => st.spread ?? (st.spread = varianceStd(st.vals));
const METHODS = new Map([
  ['mean', (st) => meanOf(st.vals)],
  ['sum', (st) => plainSum(st.vals)],
  ['min', (st) => extent(st.vals)[0]],
  ['max', (st) => extent(st.vals)[1]],
  ['range', (st) => { const [lo, hi] = extent(st.vals); return hi - lo; }],
  ['median', (st) => medianOfSorted(sortedOf(st))],
  ['var', (st) => spreadOf(st)[0]],
  ['std', (st) => spreadOf(st)[1]],
  ['nnz', (st) => { let k = 0; for (let i = 0; i < st.vals.length; i++) if (st.vals[i] !== 0) k++; return k; }],
  ['nummissing', (st) => st.miss],
]);
const METHOD_NAMES = [...METHODS.keys()];

function methodList(v, f) {
  const list = typeof v === 'string' ? [v] : cellTexts(v);
  if (!list || !list.length) bad(f, `os métodos devem ser um texto ou uma célula de textos (${METHOD_NAMES.join(', ')}).`);
  return list.map((m) => {
    const k = m.toLowerCase();
    if (!METHODS.has(k)) bad(f, `método desconhecido: '${m}' (use ${METHOD_NAMES.join(', ')}).`);
    return k;
  });
}

/** Chave de grupo de uma linha (para agrupar) e se é ausente. */
function groupKeyReader(value, name) {
  if (isCell(value)) {
    const texts = cellTexts(value);
    if (!texts || value.cols !== 1) fail('groupKey', { name, kind: 'cell' });
    return { key: (r) => `s${texts[r]}`, missing: (r) => texts[r] === '' };
  }
  if (columnKind(value) !== 'num') fail('groupKey', { name, kind: isStruct(value) ? 'struct' : describe(value) });
  const m = toMatrix(value);
  if (m.cols !== 1 || m.im) fail('groupKey', { name, kind: m.im ? 'complex' : `${m.rows}×${m.cols}` });
  return { key: (r) => (Object.is(m.re[r], -0) ? 'n0' : `n${m.re[r]}`), missing: (r) => Number.isNaN(m.re[r]) };
}

function groupsummary(args) {
  const f = 'groupsummary';
  const T = args[0];
  if (!isTable(T)) bad(f, 'o primeiro argumento deve ser uma tabela.');
  if (args.length < 2) bad(f, 'diga as variáveis de grupo: groupsummary(T, grupos[, métodos[, dados]]).');
  // métodos e dados são posicionais; as opções começam no primeiro texto que é nome de opção
  let k = 2;
  const isOption = (x) => typeof x === 'string' && ['includemissinggroups'].includes(x.toLowerCase());
  const methods = k < args.length && !isOption(args[k]) ? methodList(args[k++], f) : [];
  const groups = variablesOf(T, args[1], f);
  if (!groups.length) bad(f, 'diga pelo menos uma variável de grupo.');
  let dataVars = null;
  if (k < args.length && !isOption(args[k])) dataVars = variablesOf(T, args[k++], f);
  const opts = options(args, k, ['includemissinggroups'], f);
  const includeMissing = 'includemissinggroups' in opts ? flagOf(opts.includemissinggroups, f, 'IncludeMissingGroups') : true;
  if (dataVars === null) dataVars = methods.length ? T.columns.flatMap((c, j) => (!groups.includes(j) && columnKind(c) === 'num' && !(isMatrix(c) && c.im) ? [j] : [])) : [];
  for (const j of dataVars) {
    const c = T.columns[j];
    if (columnKind(c) !== 'num' || (isMatrix(c) && c.im)) fail('groupData', { name: T.names[j], kind: isCell(c) ? 'cell' : isStruct(c) ? 'struct' : 'complex' });
  }
  const readers = groups.map((j) => groupKeyReader(T.columns[j], T.names[j]));
  // linhas em ordem lexicográfica estável pelas variáveis de grupo (a mesma de sortrows); cada grupo é uma corrida de linhas iguais
  const sameKey = tableRowComparator(T, groups);
  const ord = Int32Array.from(tableRowOrderBy(T, groups).filter((r) => includeMissing || !readers.some((rd) => rd.missing(r))));
  const runs = [];
  for (let i = 0; i < ord.length; i++) {
    if (i && sameKey(ord[i - 1], ord[i]) === 0) runs[runs.length - 1][1] = i + 1;
    else runs.push([i, i + 1]);
  }
  // grupos com chave ausente vão para o fim, mantendo a ordem entre si
  const hasMissing = (run) => readers.some((rd) => rd.missing(ord[run[0]]));
  const ordered = [...runs.filter((g) => !hasMissing(g)), ...runs.filter(hasMissing)];
  const ng = ordered.length;
  const keyTable = selectTable(T, ordered.map((g) => ord[g[0]]), groups);
  const taken = new Set(keyTable.names);
  const names = [...keyTable.names, uniqueName('GroupCount', taken)];
  const columns = [...keyTable.columns, canon(makeMatrix(ng, 1, Float64Array.from(ordered, (g) => g[1] - g[0])))];
  // uma passada por (variável de dados, coluna, grupo): os valores sem NaN em um Float64Array, usado por todos os métodos
  const results = methods.map(() => dataVars.map((j) => makeMatrix(ng, toMatrix(T.columns[j]).cols)));
  for (let d = 0; d < dataVars.length; d++) {
    const m = toMatrix(T.columns[dataVars[d]]);
    for (let c = 0; c < m.cols; c++) {
      ordered.forEach((g, i) => {
        const vals = new Float64Array(g[1] - g[0]);
        let k = 0;
        for (let p = g[0]; p < g[1]; p++) { const x = m.re[c * m.rows + ord[p]]; if (x === x) vals[k++] = x; } // eslint-disable-line no-self-compare
        const st = { vals: vals.subarray(0, k), miss: g[1] - g[0] - k };
        methods.forEach((method, q) => { results[q][d].re[c * ng + i] = METHODS.get(method)(st); });
      });
    }
  }
  methods.forEach((method, q) => dataVars.forEach((j, d) => {
    names.push(uniqueName(`${method}_${T.names[j]}`, taken));
    columns.push(canon(results[q][d]));
  }));
  return [makeTable(names, columns.map((c) => (ng === 1 && typeof c === 'number' ? makeMatrix(1, 1, Float64Array.of(c)) : c)), ng)];
}

// ---- join -------------------------------------------------------------------------------------------------------------------------
/** Leitores de chave de uma tabela: por variável, {kind: 'text'|'num', value(r), missing(r)}. */
function keyReaders(T, vars, side) {
  return vars.map((j) => {
    const v = T.columns[j];
    if (isCell(v)) {
      const t = cellTexts(v);
      if (!t || v.cols !== 1) fail('joinKey', { name: T.names[j], side, kind: 'cell' });
      return { kind: 'text', name: T.names[j], value: (r) => t[r], missing: (r) => t[r] === '' };
    }
    if (columnKind(v) !== 'num') fail('joinKey', { name: T.names[j], side, kind: isStruct(v) ? 'struct' : describe(v) });
    const m = toMatrix(v);
    if (m.cols !== 1 || m.im) fail('joinKey', { name: T.names[j], side, kind: m.im ? 'complex' : `${m.rows}×${m.cols}` });
    return { kind: 'num', name: T.names[j], value: (r) => (m.re[r] === 0 ? 0 : m.re[r]), missing: (r) => Number.isNaN(m.re[r]) };
  });
}
const keyText = (T, vars, r) => vars.map((j) => {
  const v = T.columns[j];
  if (isCell(v)) return `'${cellTexts(v)[r]}'`;
  return String(toMatrix(v).re[r]);
}).join(', ');

function join(args) {
  const f = 'join';
  const [A, B] = args;
  if (!isTable(A) || !isTable(B)) bad(f, 'os dois primeiros argumentos devem ser tabelas.');
  const opts = options(args, 2, ['keys', 'leftkeys', 'rightkeys'], f);
  let lk, rk;
  if ('keys' in opts) {
    if ('leftkeys' in opts || 'rightkeys' in opts) bad(f, "use 'Keys' ou o par 'LeftKeys' e 'RightKeys'.");
    lk = variablesOf(A, opts.keys, f); rk = lk.map((j) => { const i = B.names.indexOf(A.names[j]); if (i < 0) fail('tableNames', { name: A.names[j] }); return i; });
  } else if ('leftkeys' in opts || 'rightkeys' in opts) {
    if (!('leftkeys' in opts && 'rightkeys' in opts)) bad(f, "use 'LeftKeys' e 'RightKeys' juntos.");
    lk = variablesOf(A, opts.leftkeys, f); rk = variablesOf(B, opts.rightkeys, f);
    if (lk.length !== rk.length) bad(f, 'LeftKeys e RightKeys devem ter o mesmo número de variáveis.');
  } else {
    lk = A.names.flatMap((n, j) => (B.names.includes(n) ? [j] : []));
    rk = lk.map((j) => B.names.indexOf(A.names[j]));
    if (!lk.length) fail('joinNoKeys', {});
  }
  const left = keyReaders(A, lk, 'left'), right = keyReaders(B, rk, 'right');
  left.forEach((l, p) => { if (l.kind !== right[p].kind) bad(f, `as chaves ${l.name} (esquerda) e ${right[p].name} (direita) têm tipos incompatíveis: texto e número.`); });
  // Cada valor de chave vira um número de série (um mapa por posição de chave); a chave composta é a lista desses números, que não
  // colide (texto com separadores, NUL ou números parecidos). Chave ausente (NaN ou '') não combina com nada, nem com outra ausente.
  const serial = left.map(() => new Map());
  const keyOf = (readers, r) => {
    let key = '';
    for (let p = 0; p < readers.length; p++) {
      const x = readers[p].value(r);
      let id = serial[p].get(x);
      if (id === undefined) { id = serial[p].size; serial[p].set(x, id); }
      key += p ? `,${id}` : `${id}`;
    }
    return key;
  };
  const index = new Map();
  for (let r = 0; r < B.rows; r++) {
    if (right.some((rd) => rd.missing(r))) continue;
    const key = keyOf(right, r);
    if (index.has(key)) fail('joinRepeatedKey', { key: keyText(B, rk, r) });
    index.set(key, r);
  }
  const pick = new Array(A.rows);
  for (let r = 0; r < A.rows; r++) {
    const key = left.some((rd) => rd.missing(r)) ? null : keyOf(left, r);
    if (key === null || !index.has(key)) fail('joinMissingKey', { key: keyText(A, lk, r), row: r + 1 });
    pick[r] = index.get(key);
  }
  const rest = B.names.flatMap((_, j) => (rk.includes(j) ? [] : [j]));
  const fromB = selectTable(B, pick, rest);
  // Variável fora da chave que existe nos dois lados: a de A ganha _left (a chave de A não muda) e a de B ganha _right. Os nomes
  // finais são válidos (até 63 caracteres) e únicos: a base é cortada para caber o sufixo e, se ainda colidir, numerada.
  const keyNamesA = new Set(lk.map((j) => A.names[j]));
  const clashB = new Set(fromB.names.filter((n) => A.names.includes(n)));
  const clashA = new Set([...clashB].filter((n) => !keyNamesA.has(n)));
  const taken = new Set([...A.names.filter((n) => !clashA.has(n)), ...fromB.names.filter((n) => !clashB.has(n))]);
  const namesA = A.names.map((n) => (clashA.has(n) ? uniqueName(n, taken, '_left') : n));
  const namesB = fromB.names.map((n) => (clashB.has(n) ? uniqueName(n, taken, '_right') : n));
  const names = [...namesA, ...namesB];
  const descriptions = A.descriptions || fromB.descriptions ? [...(A.descriptions ?? A.names.map(() => '')), ...(fromB.descriptions ?? fromB.names.map(() => ''))] : null;
  return [makeTable(names, [...A.columns, ...fromB.columns], A.rows, descriptions)];
}

// ---- rmmissing --------------------------------------------------------------------------------------------------------------------
function rmmissing(args, nargout) {
  const f = 'rmmissing';
  const X = args[0];
  const opts = options(args, 1, ['minnummissing', 'datavariables'], f);
  const minMissing = 'minnummissing' in opts ? opts.minnummissing : 1;
  if (typeof minMissing !== 'number' || !Number.isInteger(minMissing) || minMissing < 1) bad(f, 'MinNumMissing deve ser um inteiro positivo.');
  let n, count, select, rowShaped = false;
  if (isTable(X)) {
    const vars = 'datavariables' in opts ? variablesOf(X, opts.datavariables, f) : X.names.map((_, j) => j);
    n = X.rows;
    const readers = vars.map((j) => missingOf(X.columns[j]));
    count = (r) => readers.reduce((s, m) => { let k = 0; for (let c = 0; c < m.cols; c++) if (m.at(r, c)) k++; return s + k; }, 0);
    select = (keep) => selectTable(X, keep, X.names.map((_, j) => j));
  } else {
    if ('datavariables' in opts) bad(f, 'DataVariables só vale para tabelas.');
    const m = missingOf(X);
    if (!m || typeof X === 'string') bad(f, 'o argumento deve ser uma tabela, uma matriz ou uma célula de textos.');
    const vector = m.rows === 1 && m.cols !== 1;
    n = vector ? m.cols : m.rows;
    rowShaped = vector; // a 2.ª saída tem a orientação do vetor
    count = vector ? (i) => (m.at(0, i) ? 1 : 0) : (r) => { let k = 0; for (let c = 0; c < m.cols; c++) if (m.at(r, c)) k++; return k; };
    select = (keep) => {
      if (isCell(X)) return vector ? makeCell(1, keep.length, keep.map((i) => X.items[i])) : pickCellRows(X, keep);
      const M = toMatrix(X);
      if (vector) return canon(makeMatrix(1, keep.length, Float64Array.from(keep, (i) => M.re[i]), M.im ? Float64Array.from(keep, (i) => M.im[i]) : null, M.logical));
      return pickRows(M, keep);
    };
  }
  const removed = new Float64Array(n), keep = [];
  for (let r = 0; r < n; r++) { if (count(r) >= minMissing) removed[r] = 1; else keep.push(r); }
  const outs = [select(keep)];
  if (nargout > 1) outs.push(canon(rowShaped ? makeMatrix(1, n, removed, null, true) : makeMatrix(n, 1, removed, null, true)));
  return outs;
}

// ---- fillmissing ------------------------------------------------------------------------------------------------------------------
const FILL = ['constant', 'previous', 'next', 'nearest', 'linear'];

/** Distância t1 - t0 entre posições: se estoura (posições de magnitude enorme), compara pela metade de cada uma (exato). */
const gap = (t0, t1) => { const d = t1 - t0; return Number.isFinite(d) ? d : t1 * 0.5 - t0 * 0.5; };
/** Interpolação (ou extrapolação) linear em t pela reta (ta, ya)-(tb, yb), sem estouro: pesos em vez de (yb - ya) quando a diferença estoura. */
function lerp(ya, yb, ta, tb, t) {
  const d = tb - ta, e = t - ta;
  const w = Number.isFinite(d) && Number.isFinite(e) ? e / d : (t * 0.5 - ta * 0.5) / (tb * 0.5 - ta * 0.5);
  const dy = yb - ya;
  return Number.isFinite(dy) ? ya + dy * w : (1 - w) * ya + w * yb;
}

/** Preenche um vetor (posições `t`) pelo método; `miss(i)` diz o que é ausente, `get(i)`/`set(i, x)` leem e gravam. */
function fillVector(n, t, miss, get, set, method, constant, endValues) {
  const known = [];
  for (let i = 0; i < n; i++) if (!miss(i)) known.push(i);
  const filled = new Uint8Array(n);
  if (known.length === n) return filled;
  const lo = known.length ? known[0] : n, hi = known.length ? known.at(-1) : -1;
  const put = (i, x) => { set(i, x); filled[i] = 1; };
  let p = 0; // known[p] é o primeiro conhecido depois de i
  for (let i = 0; i < n; i++) {
    while (p < known.length && known[p] <= i) p++;
    if (!miss(i)) continue;
    const prev = p > 0 ? known[p - 1] : -1, next = p < known.length ? known[p] : -1;
    const end = i < lo || i > hi;
    if (end && endValues !== 'extrap') {
      if (endValues === 'none') continue;
      if (endValues === 'previous') { if (prev >= 0) put(i, get(prev)); continue; }
      if (endValues === 'next') { if (next >= 0) put(i, get(next)); continue; }
      put(i, endValues); continue;
    }
    if (method === 'constant') { put(i, constant); continue; }
    if (method === 'previous') { if (prev >= 0) put(i, get(prev)); continue; }
    if (method === 'next') { if (next >= 0) put(i, get(next)); continue; }
    if (method === 'nearest') {
      if (prev < 0 && next < 0) continue;
      const usePrev = next < 0 || (prev >= 0 && gap(t[prev], t[i]) < gap(t[i], t[next]));
      put(i, get(usePrev ? prev : next)); continue; // empate: o seguinte, como o MATLAB
    }
    // linear: entre os dois conhecidos vizinhos; nas pontas, a reta dos dois conhecidos mais próximos
    if (known.length < 2) continue;
    let a = prev, b = next;
    if (a < 0) { a = known[0]; b = known[1]; } else if (b < 0) { a = known.at(-2); b = known.at(-1); }
    put(i, lerp(get(a), get(b), t[a], t[b], t[i]));
  }
  return filled;
}

function fillmissing(args, nargout) {
  const f = 'fillmissing';
  const [X, methodArg] = args;
  const method = typeof methodArg === 'string' ? methodArg.toLowerCase() : '';
  if (!FILL.includes(method)) bad(f, `o método deve ser ${FILL.map((m) => `'${m}'`).join(', ')}.`);
  let k = 2, constant;
  if (method === 'constant') {
    if (args.length < 3) bad(f, "'constant' pede o valor: fillmissing(X, 'constant', v).");
    constant = args[2]; k = 3;
  }
  const opts = options(args, k, ['endvalues', 'samplepoints', 'datavariables'], f);
  let endValues = 'extrap';
  if ('endvalues' in opts) {
    const e = opts.endvalues;
    if (typeof e === 'number') endValues = e;
    else if (typeof e === 'string' && ['extrap', 'none', 'previous', 'next'].includes(e.toLowerCase())) endValues = e.toLowerCase();
    else bad(f, "EndValues deve ser 'extrap', 'none', 'previous', 'next' ou um número.");
  }
  const columnFill = (v, name) => {
    const n = isCell(v) ? v.rows : isStruct(v) ? v.elems.length : sizeOf(v)[0];
    let t;
    if ('samplepoints' in opts) {
      const s = toMatrix(opts.samplepoints);
      if (s.im || s.rows * s.cols !== n) bad(f, 'SamplePoints deve ser um vetor real com uma posição por linha.');
      t = Array.from(s.re.slice(0, n));
      for (let i = 0; i < n; i++) if (!Number.isFinite(t[i]) || (i && !(t[i] > t[i - 1]))) bad(f, 'SamplePoints deve ser finito e crescente, sem repetições.');
    } else t = Array.from({ length: n }, (_, i) => i + 1);
    if (isCell(v)) {
      const texts = cellTexts(v);
      if (!texts) return { value: v, filled: new Uint8Array(n * v.cols) };
      if (method === 'linear') fail('fillText', { name });
      if (method === 'constant' && typeof constant !== 'string') fail('fillText', { name });
      if (typeof endValues === 'number') fail('fillText', { name });
      const items = v.items.slice(), filled = new Uint8Array(items.length);
      for (let c = 0; c < v.cols; c++) {
        const base = c * v.rows;
        const fl = fillVector(v.rows, t, (i) => items[base + i] === '', (i) => items[base + i], (i, x) => { items[base + i] = x; }, method === 'nearest' ? 'nearest' : method, constant, endValues);
        filled.set(fl, base);
      }
      return { value: makeCell(v.rows, v.cols, items), filled };
    }
    if (isStruct(v) || (isMatrix(v) && v.logical) || typeof v === 'boolean') return { value: v, filled: new Uint8Array(isStruct(v) ? n : sizeOf(v)[0] * sizeOf(v)[1]) };
    const m = toMatrix(v);
    if (m.im) fail('fillComplex', { name });
    if (method === 'constant' && typeof constant !== 'number') bad(f, "o valor de 'constant' deve ser um número para variáveis numéricas.");
    const re = m.re.slice(), filled = new Uint8Array(re.length);
    for (let c = 0; c < m.cols; c++) {
      const base = c * m.rows;
      filled.set(fillVector(m.rows, t, (i) => Number.isNaN(re[base + i]), (i) => re[base + i], (i, x) => { re[base + i] = x; }, method, constant, endValues), base);
    }
    return { value: canon(makeMatrix(m.rows, m.cols, re, null, false)), filled };
  };
  let out, tf;
  if (isTable(X)) {
    const vars = 'datavariables' in opts ? variablesOf(X, opts.datavariables, f) : X.names.map((_, j) => j);
    const columns = X.columns.slice(), flags = new Float64Array(X.rows);
    for (const j of vars) {
      const { value, filled } = columnFill(X.columns[j], X.names[j]);
      columns[j] = value;
      filled.forEach((x, i) => { if (x) flags[i % X.rows] = 1; });
    }
    out = makeTable(X.names, columns, X.rows, X.descriptions ?? null);
    tf = canon(makeMatrix(X.rows, 1, flags, null, true));
  } else {
    if ('datavariables' in opts) bad(f, 'DataVariables só vale para tabelas.');
    if (typeof X === 'string' || !(isMatrix(X) || typeof X === 'number' || typeof X === 'boolean' || isCell(X))) bad(f, 'o argumento deve ser uma tabela, uma matriz ou uma célula de textos.');
    // vetor linha: preenche ao longo da linha
    const [r, c] = isCell(X) ? [X.rows, X.cols] : sizeOf(X);
    const row = r === 1 && c > 1;
    const col = row ? (isCell(X) ? makeCell(c, 1, X.items.slice()) : canon(makeMatrix(c, 1, toMatrix(X).re.slice(0, c), toMatrix(X).im?.slice(0, c) ?? null, toMatrix(X).logical))) : X;
    const { value, filled } = columnFill(col, '');
    out = row ? (isCell(value) ? makeCell(1, c, value.items) : canon(makeMatrix(1, c, toMatrix(value).re, null, toMatrix(value).logical))) : value;
    tf = canon(makeMatrix(r, c, Float64Array.from(filled), null, true));
  }
  return nargout > 1 ? [out, tf] : [out];
}

export const ENTRIES = [
  entry({
    name: 'groupsummary', fn: groupsummary, minIn: 2, maxIn: 6, onComplex: 'n/a', retKind: 'table',
    doc: "Resumo por grupo: groupsummary(T, 'Carga', 'mean', 'Perda_W') dá uma linha por valor de Carga, em ordem crescente, com GroupCount e mean_Perda_W. Métodos: mean, sum, min, max, range, median, std, var, nnz, nummissing (os NaN são ignorados). Um valor ausente na chave forma um grupo no fim ('IncludeMissingGroups', false o tira).",
    example: "G = groupsummary(table([1; 1; 2], [10; 20; 30], 'VariableNames', {'g', 'x'}), 'g', 'mean', 'x')",
  }),
  entry({
    name: 'join', fn: join, minIn: 2, maxIn: 6, onComplex: 'n/a', retKind: 'table',
    doc: "Junta à tabela A as variáveis de B pela chave: join(A, B) usa as variáveis de mesmo nome; 'Keys', 'LeftKeys' e 'RightKeys' escolhem. Mantém a ordem de A; cada chave de A precisa existir em B, e as chaves de B não se repetem.",
    example: "C = join(table([2; 1], 'VariableNames', {'id'}), table([1; 2], [10; 20], 'VariableNames', {'id', 'v'}))",
  }),
  entry({
    name: 'rmmissing', fn: rmmissing, minIn: 1, maxIn: 5, maxOut: 2, onComplex: 'n/a', retKind: 'sameAsInput',
    outputs: [null, { retKind: 'logical', onComplex: 'n/a' }],
    doc: "Tira as linhas com algum ausente (NaN, ou '' numa célula de textos); num vetor, os elementos. 'MinNumMissing', n tira só as com pelo menos n; 'DataVariables' escolhe as variáveis de uma tabela. [Y, tf] = rmmissing(X) dá as linhas tiradas.",
    example: 'y = rmmissing([1 NaN 3])',
  }),
  entry({
    name: 'fillmissing', fn: fillmissing, minIn: 2, maxIn: 9, maxOut: 2, onComplex: 'n/a', retKind: 'sameAsInput',
    outputs: [null, { retKind: 'logical', onComplex: 'n/a' }],
    doc: "Preenche os ausentes coluna a coluna: 'constant' v, 'previous', 'next', 'nearest' ou 'linear' (pela posição ou por 'SamplePoints'). 'EndValues' decide as pontas: 'extrap' (padrão), 'none', 'previous', 'next' ou um número. [Y, tf] = fillmissing(...) dá onde foi preenchido.",
    example: "y = fillmissing([1 NaN 3], 'linear')",
  }),
];

const sampleTable = () => makeTable(['g', 'x'], [makeMatrix(2, 1, Float64Array.of(1, 2)), makeMatrix(2, 1, Float64Array.of(NaN, 4))]);
/** Argumentos de exemplo para tests/script-runtime-registry.test.mjs. */
export const SAMPLES = {
  groupsummary: [sampleTable(), 'g', 'mean', 'x'], join: [sampleTable(), sampleTable(), 'Keys', 'g'], rmmissing: [sampleTable()],
  fillmissing: [sampleTable(), 'previous'],
};
