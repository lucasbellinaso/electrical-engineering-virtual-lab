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
import { isTable, makeTable, selectTable, columnKind, tableVariables } from './table.js';
import { isCell, makeCell, cellTexts } from './cell-core.js';
import { isStruct, makeStruct } from './struct.js';
import { tableRowOrder, pickRows, pickCellRows } from './fn-table-ops.js';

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
const finite = (vals) => vals.filter((x) => !Number.isNaN(x));
const sorted = (vals) => Float64Array.from(vals).sort();
const METHODS = {
  mean: (v) => { const x = finite(v); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN; },
  sum: (v) => finite(v).reduce((a, b) => a + b, 0),
  min: (v) => { const x = finite(v); return x.length ? Math.min(...x) : NaN; },
  max: (v) => { const x = finite(v); return x.length ? Math.max(...x) : NaN; },
  range: (v) => { const x = finite(v); return x.length ? Math.max(...x) - Math.min(...x) : NaN; },
  median: (v) => { const x = sorted(finite(v)), n = x.length; return n ? (n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2) : NaN; },
  var: (v) => {
    const x = finite(v), n = x.length;
    if (!n) return NaN;
    if (n === 1) return 0;
    const m = x.reduce((a, b) => a + b, 0) / n;
    return x.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  },
  std: (v) => Math.sqrt(METHODS.var(v)),
  nnz: (v) => finite(v).filter((x) => x !== 0).length,
  nummissing: (v) => v.filter((x) => Number.isNaN(x)).length,
};

function methodList(v, f) {
  const list = typeof v === 'string' ? [v] : cellTexts(v);
  if (!list || !list.length) bad(f, `os métodos devem ser um texto ou uma célula de textos (${Object.keys(METHODS).join(', ')}).`);
  return list.map((m) => {
    const k = m.toLowerCase();
    if (!METHODS[k]) bad(f, `método desconhecido: '${m}' (use ${Object.keys(METHODS).join(', ')}).`);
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
  // linhas na ordem de sortrows pelas variáveis de grupo (estável): a primeira linha de cada grupo dá os valores da chave
  let rowsOrder = Array.from({ length: T.rows }, (_, i) => i);
  for (let g = groups.length - 1; g >= 0; g--) {
    const ord = tableRowOrder(T, groups[g], 1), pos = new Int32Array(T.rows);
    ord.forEach((r, i) => { pos[r] = i; });
    rowsOrder = rowsOrder.slice().sort((a, b) => pos[a] - pos[b]);
  }
  const buckets = new Map();
  for (const r of rowsOrder) {
    if (!includeMissing && readers.some((rd) => rd.missing(r))) continue;
    const key = readers.map((rd) => rd.key(r)).join('\u0000');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }
  // grupos com chave ausente vão para o fim, mantendo a ordem entre si (sortrows já pôs NaN no fim; '' fica no começo)
  const list = [...buckets.values()];
  const missingGroup = (rows) => readers.some((rd) => rd.missing(rows[0]));
  const ordered = [...list.filter((g) => !missingGroup(g)), ...list.filter(missingGroup)];
  const first = ordered.map((g) => g[0]);
  const keyTable = selectTable(T, first, groups);
  const names = [...keyTable.names, 'GroupCount'];
  const columns = [...keyTable.columns, canon(makeMatrix(ordered.length, 1, Float64Array.from(ordered, (g) => g.length)))];
  for (const method of methods) for (const j of dataVars) {
    const m = toMatrix(T.columns[j]);
    const out = makeMatrix(ordered.length, m.cols);
    ordered.forEach((g, i) => {
      for (let c = 0; c < m.cols; c++) out.re[c * ordered.length + i] = METHODS[method](g.map((r) => m.re[c * m.rows + r]));
    });
    names.push(`${method}_${T.names[j]}`);
    columns.push(canon(out));
  }
  if (new Set(names).size !== names.length) fail('tableRepeatedName', { name: names.find((n, i) => names.indexOf(n) !== i) });
  return [makeTable(names, columns.map((c) => (ordered.length === 1 && typeof c === 'number' ? makeMatrix(1, 1, Float64Array.of(c)) : c)), ordered.length)];
}

// ---- join -------------------------------------------------------------------------------------------------------------------------
function keyReaders(T, vars, side) {
  return vars.map((j) => {
    const v = T.columns[j];
    if (isCell(v)) {
      const t = cellTexts(v);
      if (!t || v.cols !== 1) fail('joinKey', { name: T.names[j], side, kind: 'cell' });
      return (r) => `s${t[r]}`;
    }
    if (columnKind(v) !== 'num') fail('joinKey', { name: T.names[j], side, kind: isStruct(v) ? 'struct' : describe(v) });
    const m = toMatrix(v);
    if (m.cols !== 1 || m.im) fail('joinKey', { name: T.names[j], side, kind: m.im ? 'complex' : `${m.rows}×${m.cols}` });
    return (r) => (Object.is(m.re[r], -0) ? 'n0' : `n${m.re[r]}`);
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
  const index = new Map();
  for (let r = 0; r < B.rows; r++) {
    const key = right.map((rd) => rd(r)).join('\u0000');
    if (index.has(key)) fail('joinRepeatedKey', { key: keyText(B, rk, r) });
    index.set(key, r);
  }
  const pick = new Array(A.rows);
  for (let r = 0; r < A.rows; r++) {
    const key = left.map((rd) => rd(r)).join('\u0000');
    if (!index.has(key)) fail('joinMissingKey', { key: keyText(A, lk, r), row: r + 1 });
    pick[r] = index.get(key);
  }
  const rest = B.names.flatMap((_, j) => (rk.includes(j) ? [] : [j]));
  const fromB = selectTable(B, pick, rest);
  const clash = new Set(rest.map((j) => B.names[j]).filter((n) => A.names.includes(n) && !lk.some((j) => A.names[j] === n)));
  const namesA = A.names.map((n) => (clash.has(n) ? `${n}_left` : n));
  const namesB = fromB.names.map((n) => (clash.has(n) ? `${n}_right` : n));
  const names = [...namesA, ...namesB];
  if (new Set(names).size !== names.length) fail('tableRepeatedName', { name: names.find((n, i) => names.indexOf(n) !== i) });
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
  let n, count, select;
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
  if (nargout > 1) outs.push(canon(makeMatrix(n, 1, removed, null, true)));
  return outs;
}

// ---- fillmissing ------------------------------------------------------------------------------------------------------------------
const FILL = ['constant', 'previous', 'next', 'nearest', 'linear'];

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
      const usePrev = next < 0 || (prev >= 0 && t[i] - t[prev] < t[next] - t[i]);
      put(i, get(usePrev ? prev : next)); continue; // empate: o seguinte, como o MATLAB
    }
    // linear: entre os dois conhecidos vizinhos; nas pontas, a reta dos dois conhecidos mais próximos
    if (known.length < 2) continue;
    let a = prev, b = next;
    if (a < 0) { a = known[0]; b = known[1]; } else if (b < 0) { a = known.at(-2); b = known.at(-1); }
    const ya = get(a), yb = get(b);
    put(i, ya + (yb - ya) * (t[i] - t[a]) / (t[b] - t[a]));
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
      for (let i = 1; i < n; i++) if (!(t[i] > t[i - 1])) bad(f, 'SamplePoints deve ser crescente, sem repetições.');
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
    out = row ? (isCell(value) ? makeCell(1, c, value.items) : canon(makeMatrix(1, c, toMatrix(value).re))) : value;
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
  groupsummary: [sampleTable(), 'g', 'mean', 'x'], join: [sampleTable(), sampleTable()], rmmissing: [sampleTable()],
  fillmissing: [sampleTable(), 'previous'],
};
