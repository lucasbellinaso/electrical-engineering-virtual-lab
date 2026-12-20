// Funções de tabela do Function Registry (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa D): combinations (produto cartesiano), sortrows,
// head, tail e summary. Referência: docs/SCRIPT-RUNTIME.md, "Varreduras e ordenação (etapa D)".
//
// combinations(a, b, ...): uma linha por configuração, com o ÚLTIMO fator variando mais rápido; repetições ficam, e um fator
// vazio dá zero linhas com o esquema (nomes e tipos) definido. Um fator é um vetor numérico ou lógico (linha ou coluna), uma
// célula vetor, um array de estruturas (um registro por nível) ou uma tabela (uma linha por nível, com as suas variáveis). Os
// nomes vêm dos argumentos que são variáveis simples (como em table), senão Var1, Var2...; os de uma tabela vêm dela. O número
// de linhas e o custo de todas as variáveis são conferidos ANTES de alocar.
//
// sortrows ordena de forma estável, como o MATLAB: números (complexos por módulo e depois ângulo), lógicos (false antes de true)
// e células de textos (ordem dos códigos dos caracteres). NaN vai para o fim em 'ascend' e para o começo em 'descend'
// ('MissingPlacement' 'first'/'last' fixa). Uma variável com várias colunas compara coluna a coluna.
import { fail } from './errors.js';
import { entry, bad } from './fnlib.js';
import { isMatrix, makeMatrix, toMatrix, sizeOf, canon, limits, describe } from './value.js';
import { isTable, makeTable, selectTable, columnCost, columnKind, tableVariables } from './table.js';
import { isCell, makeCell, cellTexts } from './cell-core.js';
import { isStruct, makeStruct } from './struct.js';
import { formatDisp } from './format.js';
import { midpoint } from './robust-stats.js';

// ---- combinations ---------------------------------------------------------------------------------------------------------------
const isVector = (r, c) => r === 1 || c === 1 || r * c === 0;

/** Um fator como tabela de níveis (uma linha por nível). */
function factorTable(v, name, k) {
  if (isTable(v)) return v;
  if (typeof v === 'number' || typeof v === 'boolean' || isMatrix(v)) {
    const m = toMatrix(v);
    if (!isVector(m.rows, m.cols) || (m.dims && m.dims.length > 2)) fail('combinationsFactor', { k, name, what: `${m.rows}×${m.cols}` });
    const n = m.rows * m.cols;
    return makeTable([name], [makeMatrix(n, 1, m.re.slice(0, n), m.im ? m.im.slice(0, n) : null, m.logical)], n);
  }
  if (isCell(v)) {
    if (!isVector(v.rows, v.cols)) fail('combinationsFactor', { k, name, what: `${v.rows}×${v.cols}` });
    return makeTable([name], [makeCell(v.items.length, 1, v.items.slice())], v.items.length);
  }
  if (isStruct(v)) {
    if (!isVector(v.rows, v.cols)) fail('combinationsFactor', { k, name, what: `${v.rows}×${v.cols}` });
    return makeTable([name], [makeStruct(v.fields, v.elems.slice(), 1, v.elems.length)], v.elems.length);
  }
  return fail('combinationsFactor', { k, name, what: describe(v) });
}

function combinations(args, _nargout, hints = []) {
  const factors = args.map((v, i) => factorTable(v, hints[i] || `Var${i + 1}`, i + 1));
  const sizes = factors.map((t) => t.rows);
  let rows = 1;
  for (const n of sizes) rows *= n;
  // Custo por linha de cada fator (a média das suas variáveis por nível) vezes as linhas previstas, antes de alocar.
  let perRow = 0;
  for (const t of factors) for (const c of t.columns) perRow += t.rows ? Math.ceil(columnCost(c) / t.rows) : 1;
  if (!Number.isSafeInteger(rows) || rows > limits.maxElements || rows * Math.max(1, perRow) > limits.maxElements) {
    fail('combinationsTooLarge', { factors: sizes.join('×'), rows, limit: limits.maxElements });
  }
  const names = [], columns = [], descriptions = [];
  let stride = rows;
  for (const t of factors) {
    const n = t.rows;
    stride = n ? stride / n : 0;
    const idx = new Array(rows);
    for (let r = 0; r < rows; r++) idx[r] = Math.floor(r / stride) % n;
    const picked = selectTable(t, idx, t.names.map((_, j) => j));
    names.push(...picked.names);
    columns.push(...picked.columns);
    descriptions.push(...(picked.descriptions ?? picked.names.map(() => '')));
  }
  const seen = new Set();
  for (const name of names) { if (seen.has(name)) fail('tableRepeatedName', { name }); seen.add(name); }
  return [makeTable(names, columns, rows, descriptions)];
}

// ---- sortrows ---------------------------------------------------------------------------------------------------------------------
const DIRS = Object.freeze({ __proto__: null, ascend: 1, descend: -1 }); // sem protótipo: 'constructor' não é uma direção
function direction(v, f) {
  const d = typeof v === 'string' ? DIRS[v.toLowerCase()] : undefined;
  return d ?? bad(f, "a direção deve ser 'ascend' ou 'descend'.");
}

/** Comparador de uma chave (uma variável ou uma coluna de matriz). dir: 1 ou -1; nanFirst: onde ficam os NaN. */
function numericKey(m, col, dir, nanFirst) {
  const re = m.re, im = m.im, base = col * m.rows;
  const nanCmp = (na, nb) => (na && nb ? 0 : na ? (nanFirst ? -1 : 1) : (nanFirst ? 1 : -1));
  if (!im) { // caminho comum (real), sem alocar por comparação
    return (x, y) => {
      const a = re[base + x], b = re[base + y];
      if (a === b) return 0;
      if (a !== a || b !== b) return nanCmp(a !== a, b !== b); // eslint-disable-line no-self-compare
      return a < b ? -dir : dir;
    };
  }
  const key = (r) => {
    const a = re[base + r], b = im ? im[base + r] : 0;
    return im ? [Math.hypot(a, b), Math.atan2(b, a)] : [a, 0];
  };
  return (x, y) => {
    const [a1, a2] = key(x), [b1, b2] = key(y);
    const na = Number.isNaN(a1) || Number.isNaN(a2), nb = Number.isNaN(b1) || Number.isNaN(b2);
    if (na || nb) return na && nb ? 0 : (na ? (nanFirst ? -1 : 1) : (nanFirst ? 1 : -1));
    if (a1 !== b1) return a1 < b1 ? -dir : dir;
    if (a2 !== b2) return a2 < b2 ? -dir : dir;
    return 0;
  };
}
function textKey(texts, rows, col, dir) {
  const base = col * rows;
  return (x, y) => {
    const a = texts[base + x], b = texts[base + y];
    return a === b ? 0 : (a < b ? -dir : dir);
  };
}

/** Comparadores (um por coluna) de uma variável de tabela ou de uma coluna de matriz. */
function variableKeys(value, name, dir, nanFirst) {
  if (isCell(value)) {
    const texts = cellTexts(value);
    if (!texts) fail('sortKey', { name, kind: 'cell' });
    return Array.from({ length: value.cols }, (_, c) => textKey(texts, value.rows, c, dir));
  }
  if (columnKind(value) !== 'num') fail('sortKey', { name, kind: isStruct(value) ? 'struct' : describe(value) });
  const m = toMatrix(value);
  return Array.from({ length: m.cols }, (_, c) => numericKey(m, c, dir, nanFirst));
}

/** Opções do fim: 'MissingPlacement'. Devolve {rest, placement}. */
function missingOption(args, f) {
  if (args.length >= 2 && typeof args.at(-2) === 'string' && args.at(-2).toLowerCase() === 'missingplacement') {
    const p = typeof args.at(-1) === 'string' ? args.at(-1).toLowerCase() : '';
    if (!['auto', 'first', 'last'].includes(p)) bad(f, "MissingPlacement deve ser 'auto', 'first' ou 'last'.");
    return { rest: args.slice(0, -2), placement: p };
  }
  return { rest: args, placement: 'auto' };
}
const nanFirstOf = (placement, dir) => (placement === 'auto' ? dir < 0 : placement === 'first');

/** Ordem (0-based, estável) das linhas por uma lista de comparadores. */
function order(n, keys) {
  const idx = Array.from({ length: n }, (_, i) => i);
  idx.sort((x, y) => {
    for (const k of keys) { const c = k(x, y); if (c) return c; }
    return 0;
  });
  return idx;
}

/** Direções: um texto para todas as chaves, ou uma célula com uma por chave. */
function directions(v, count, f) {
  if (v === undefined) return Array(count).fill(1);
  if (typeof v === 'string') return Array(count).fill(direction(v, f));
  const list = cellTexts(v);
  if (!list || list.length !== count) bad(f, 'a célula de direções deve ter uma direção por variável de ordenação.');
  return list.map((d) => direction(d, f));
}

/** Variáveis de ordenação de uma tabela: nomes, célula de nomes ou números (negativo = decrescente). */
function sortVariables(T, spec, f) {
  if (spec === undefined) return T.names.map((_, j) => ({ j, sign: 1 }));
  const byName = tableVariables(T, spec);
  if (byName) return byName.map((j) => ({ j, sign: 1 }));
  if (isMatrix(spec) && spec.logical || typeof spec === 'boolean') {
    const m = toMatrix(spec);
    if (m.rows * m.cols !== T.cols) bad(f, 'a máscara de variáveis deve ter uma posição por variável.');
    return Array.from(m.re).flatMap((x, j) => (x ? [{ j, sign: 1 }] : []));
  }
  if (typeof spec === 'number' || isMatrix(spec)) {
    const m = toMatrix(spec);
    if (m.im) bad(f, 'as variáveis de ordenação devem ser números reais.');
    return Array.from(m.re.slice(0, m.rows * m.cols), (x) => {
      const j = Math.abs(x) - 1;
      if (!Number.isInteger(j) || j < 0 || j >= T.cols) fail('indexOutOfBounds', { index: x, dim: 2, size: T.cols });
      return { j, sign: Math.sign(x) };
    });
  }
  return bad(f, 'as variáveis de ordenação devem ser nomes, uma célula de nomes ou números de variável.');
}

/** A variável pode ser chave de ordenação (números, lógicos ou célula de textos)? */
export function isSortableColumn(value) {
  if (isCell(value)) return cellTexts(value) !== null;
  return columnKind(value) === 'num';
}

/**
 * Ordem das linhas (0-based) de T pela variável j, como sortrows(T, j) / sortrows(T, j, 'descend'): estável, NaN no fim em
 * 'ascend' e no começo em 'descend'. Usada também pelo visualizador do Workspace, que ordena a VISTA sem mudar a tabela.
 */
export function tableRowOrder(T, j, dir = 1) {
  return order(T.rows, variableKeys(T.columns[j], T.names[j], dir, nanFirstOf('auto', dir)));
}

/** Comparador lexicográfico das linhas de T por várias variáveis (posições 0-based), todas crescentes, NaN no fim: 0 = mesma chave. */
export function tableRowComparator(T, vars) {
  const keys = vars.flatMap((j) => variableKeys(T.columns[j], T.names[j], 1, false));
  return (x, y) => {
    for (const k of keys) { const c = k(x, y); if (c) return c; }
    return 0;
  };
}

/** Ordem (0-based, estável) das linhas de T pelas variáveis `vars`, lexicográfica (a 1.ª é a chave principal), como sortrows(T, vars). */
export function tableRowOrderBy(T, vars) {
  return order(T.rows, vars.flatMap((j) => variableKeys(T.columns[j], T.names[j], 1, false)));
}

function sortrows(args, nargout) {
  const f = 'sortrows';
  const { rest, placement } = missingOption(args, f);
  const [X, spec, dirArg] = rest;
  if (rest.length > 3) bad(f, 'use sortrows(X), sortrows(X, variáveis) ou sortrows(X, variáveis, direção).');
  // sortrows(X, 'descend'): a direção sem variáveis.
  const onlyDir = typeof spec === 'string' && DIRS[spec.toLowerCase()] !== undefined && rest.length === 2 && !(isTable(X) && X.names.includes(spec));
  const vars = onlyDir ? undefined : spec;
  const dirs0 = onlyDir ? spec : dirArg;
  let idx, out;
  if (isTable(X)) {
    const sel = sortVariables(X, vars, f);
    const dirs = directions(dirs0, sel.length, f);
    const keys = sel.flatMap(({ j, sign }, k) => {
      const dir = dirs[k] * sign;
      return variableKeys(X.columns[j], X.names[j], dir, nanFirstOf(placement, dir));
    });
    idx = order(X.rows, keys);
    out = selectTable(X, idx, X.names.map((_, j) => j));
  } else if (typeof X === 'number' || typeof X === 'boolean' || isMatrix(X) || isCell(X)) {
    const [rows, cols] = sizeOf(X);
    let sel;
    if (vars === undefined) sel = Array.from({ length: cols }, (_, j) => ({ j, sign: 1 }));
    else {
      const m = toMatrix(vars);
      if (m.im || m.logical) bad(f, 'as colunas de ordenação devem ser números de coluna.');
      sel = Array.from(m.re.slice(0, m.rows * m.cols), (x) => {
        const j = Math.abs(x) - 1;
        if (!Number.isInteger(j) || j < 0 || j >= cols) fail('indexOutOfBounds', { index: x, dim: 2, size: cols });
        return { j, sign: Math.sign(x) };
      });
    }
    const dirs = directions(dirs0, sel.length, f);
    let keys;
    if (isCell(X)) {
      const texts = cellTexts(X);
      if (!texts) fail('sortKey', { name: '', kind: 'cell' });
      keys = sel.map(({ j, sign }, k) => textKey(texts, rows, j, dirs[k] * sign));
    } else {
      const m = toMatrix(X);
      keys = sel.map(({ j, sign }, k) => { const dir = dirs[k] * sign; return numericKey(m, j, dir, nanFirstOf(placement, dir)); });
    }
    idx = order(rows, keys);
    out = isCell(X) ? pickCellRows(X, idx) : pickRows(toMatrix(X), idx);
  } else {
    return fail('sortKey', { name: '', kind: describe(X) });
  }
  const outs = [out];
  if (nargout > 1) outs.push(canon(makeMatrix(idx.length, 1, Float64Array.from(idx, (i) => i + 1))));
  return outs;
}

export function pickRows(m, rows) {
  const dst = makeMatrix(rows.length, m.cols, null, m.im ? true : null, m.logical);
  for (let c = 0; c < m.cols; c++) for (let r = 0; r < rows.length; r++) {
    dst.re[c * rows.length + r] = m.re[c * m.rows + rows[r]];
    if (m.im) dst.im[c * rows.length + r] = m.im[c * m.rows + rows[r]];
  }
  return canon(dst);
}
export function pickCellRows(c, rows) {
  const items = new Array(rows.length * c.cols);
  for (let k = 0; k < c.cols; k++) for (let r = 0; r < rows.length; r++) items[k * rows.length + r] = c.items[k * c.rows + rows[r]];
  return makeCell(rows.length, c.cols, items);
}

// ---- head e tail ------------------------------------------------------------------------------------------------------------------
function edgeRows(f, fromEnd) {
  return (args) => {
    const [X, kArg = 8] = args;
    if (typeof kArg !== 'number' || !Number.isInteger(kArg) || kArg < 0) bad(f, 'k deve ser um inteiro maior ou igual a 0.');
    const n = isTable(X) ? X.rows : isStruct(X) ? null : sizeOf(X)[0];
    if (n === null || typeof X === 'string') bad(f, 'o primeiro argumento deve ser uma tabela, uma matriz ou uma célula.');
    const k = Math.min(kArg, n);
    const rows = Array.from({ length: k }, (_, i) => (fromEnd ? n - k + i : i));
    if (isTable(X)) return [selectTable(X, rows, X.names.map((_, j) => j))];
    if (isCell(X)) return [pickCellRows(X, rows)];
    return [pickRows(toMatrix(X), rows)];
  };
}

// ---- summary ----------------------------------------------------------------------------------------------------------------------
const TYPE = (v) => (isCell(v) ? 'cell' : isStruct(v) ? 'struct' : isMatrix(v) && v.logical || typeof v === 'boolean' ? 'logical' : 'double');

/** Estatísticas de uma variável: {Size, Type, Min, Median, Max, NumMissing} ou {Size, Type, True, False} ou {Size, Type, NumMissing}. */
function variableSummary(v) {
  const [r, c] = isStruct(v) ? [1, v.elems.length] : sizeOf(v);
  const out = [['Size', makeMatrix(1, 2, Float64Array.of(r, c))], ['Type', TYPE(v)]];
  if (isCell(v)) {
    const texts = cellTexts(v);
    if (texts) out.push(['NumMissing', texts.filter((t) => t === '').length]);
  } else if (TYPE(v) === 'logical') {
    const m = toMatrix(v);
    let t = 0;
    for (let i = 0; i < m.rows * m.cols; i++) if (m.re[i]) t++;
    out.push(['True', t], ['False', m.rows * m.cols - t]);
  } else if (!isStruct(v)) {
    const m = toMatrix(v);
    if (!m.im) {
      const n = m.rows * m.cols, mins = [], meds = [], maxs = [], miss = [];
      for (let col = 0; col < m.cols; col++) {
        const vals = [];
        let missing = 0;
        for (let i = 0; i < m.rows; i++) { const x = m.re[col * m.rows + i]; if (Number.isNaN(x)) missing++; else vals.push(x); }
        vals.sort((a, b) => a - b);
        const h = vals.length;
        mins.push(h ? vals[0] : NaN); maxs.push(h ? vals[h - 1] : NaN); miss.push(missing);
        meds.push(h ? (h % 2 ? vals[(h - 1) / 2] : midpoint(vals[h / 2 - 1], vals[h / 2])) : NaN);
      }
      const row = (a) => canon(makeMatrix(1, a.length, Float64Array.from(a)));
      if (n || m.cols) out.push(['Min', row(mins)], ['Median', row(meds)], ['Max', row(maxs)], ['NumMissing', row(miss)]);
    }
  }
  return makeStruct(out.map((e) => e[0]), [new Map(out)]);
}

function summary(args) {
  const [T] = args;
  if (!isTable(T)) bad('summary', 'o argumento deve ser uma tabela.');
  return [makeStruct(T.names.slice(), [new Map(T.names.map((n, j) => [n, variableSummary(T.columns[j])]))])];
}

const num = (x) => formatDisp(x).trim().replace(/\s+/g, '  ');

/** Texto de summary(T) chamado como instrução (sem saída), no estilo do MATLAB. */
export function summaryText(T) {
  const lines = [`${T.rows}×${T.cols} table`, ''];
  T.names.forEach((name, j) => {
    const v = T.columns[j], s = variableSummary(v).elems[0];
    const [r, c] = s.get('Size').re;
    const desc = T.descriptions?.[j] ? `  (${T.descriptions[j]})` : '';
    lines.push(`${name}: ${r}×${c} ${s.get('Type')}${desc}`);
    for (const key of ['Min', 'Median', 'Max', 'True', 'False', 'NumMissing']) {
      if (!s.has(key)) continue;
      const x = s.get(key);
      if (key === 'NumMissing' && !(isMatrix(x) ? x.re.some((y) => y) : x)) continue;
      lines.push(`    ${key.padEnd(12)}${num(x)}`);
    }
    lines.push('');
  });
  return lines.join('\n');
}

export const ENTRIES = [
  entry({
    name: 'combinations', fn: combinations, minIn: 1, maxIn: Infinity, onComplex: 'n/a', retKind: 'table', nameHints: true,
    doc: 'Todas as combinações dos fatores, uma por linha, com o último fator variando mais rápido. Cada fator é um vetor, uma célula, um array de estruturas ou uma tabela; os nomes vêm das variáveis. Um fator vazio dá zero linhas.',
    example: 'T = combinations([1 2], [10 20 30])',
  }),
  entry({
    name: 'sortrows', fn: sortrows, minIn: 1, maxIn: 5, maxOut: 2, onComplex: 'n/a', retKind: 'sameAsInput',
    doc: "Ordena as linhas de uma tabela ou matriz, de forma estável. sortrows(T, 'Perda_W'), sortrows(T, {'a','b'}, {'ascend','descend'}), sortrows(A, -2) (coluna 2 decrescente). [B, i] = sortrows(...) devolve também a ordem. NaN vai para o fim em 'ascend'.",
    example: "B = sortrows([3 1; 1 2; 2 0], 2)",
  }),
  entry({
    name: 'head', fn: edgeRows('head', false), minIn: 1, maxIn: 2, onComplex: 'n/a', retKind: 'sameAsInput',
    doc: 'As primeiras k linhas (8 se omitido) de uma tabela, matriz ou célula.',
    example: 'A = head((1:10)\', 3)',
  }),
  entry({
    name: 'tail', fn: edgeRows('tail', true), minIn: 1, maxIn: 2, onComplex: 'n/a', retKind: 'sameAsInput',
    doc: 'As últimas k linhas (8 se omitido) de uma tabela, matriz ou célula.',
    example: 'A = tail((1:10)\', 3)',
  }),
  entry({
    name: 'summary', fn: summary, minIn: 1, maxIn: 1, onComplex: 'n/a', retKind: 'struct',
    doc: 'Resumo de cada variável de uma tabela: tamanho, tipo, mínimo, mediana, máximo e ausentes (NaN) dos números, contagem de true/false dos lógicos e textos vazios. Sem saída, imprime; com saída, devolve uma estrutura com um campo por variável.',
    example: 's = summary(table([1; 2; NaN]))',
  }),
];

/** Argumentos de exemplo para tests/script-runtime-registry.test.mjs. */
const sampleTable = () => makeTable(['x'], [makeMatrix(2, 1, Float64Array.of(2, 1))]);
export const SAMPLES = {
  combinations: [makeMatrix(1, 2, Float64Array.of(1, 2))], sortrows: [sampleTable(), 'x'], head: [sampleTable(), 1], tail: [sampleTable(), 1],
  summary: [sampleTable()],
};
