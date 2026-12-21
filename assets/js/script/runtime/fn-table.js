// Funções de tabela do Function Registry (docs/PROPOSTA-SCRIPTS-TABLE.md, etapa C): readtable e writetable (texto delimitado da
// pasta aberta, pelos mesmos ganchos de readmatrix/writematrix), table2struct e struct2table. Referência: docs/SCRIPT-RUNTIME.md,
// "Arquivos e registros (etapa C)".
//
// CSV: aspas duplas protegem o delimitador, quebras de linha e aspas dobradas (""); um campo entre aspas é sempre texto. O tipo de
// cada variável sai dos campos: só números (ou ausentes) dá double, com NaN no ausente; só true/false (sem ausentes) dá lógico; o
// resto dá uma célula de textos, com '' no ausente. Um campo vazio sem aspas, ou um dos textos de 'TreatAsMissing', é ausente;
// "" (entre aspas) é um texto vazio. Os nomes do cabeçalho viram nomes de variável válidos ('VariableNamingRule' 'modify', o
// padrão), e o cabeçalho original fica em T.Properties.VariableDescriptions; 'preserve' exige nomes já válidos.
import { fail } from './errors.js';
import { entry, bad } from './fnlib.js';
import { makeMatrix, isMatrix, toMatrix, describe, complexScalar } from './value.js';
import { readTextFile, writeTextFile } from './io.js';
import { resolveDelimiter, parseNumber } from './delimited.js';
import { isTable, makeTable, validName } from './table.js';
import { isCell, makeCell, cellTexts } from './cell-core.js';
import { isStruct, makeStruct, scalarStruct } from './struct.js';

const fname = (f) => (v) => (typeof v === 'string' && v ? v : bad(f, 'o nome do arquivo deve ser um texto.'));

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
const flag = (v, f, what) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number' && (v === 0 || v === 1)) return v === 1;
  return bad(f, `${what} deve ser true ou false.`);
};
const delimiterOf = (v, f) => resolveDelimiter(v) ?? bad(f, "o delimitador deve ser um caractere ou um dos nomes 'comma', 'semi', 'tab', 'space', 'bar'.");
const decimalOf = (v, f) => (v === '.' || v === ',' ? v : bad(f, "DecimalSeparator deve ser '.' ou ','."));

// ---- leitura --------------------------------------------------------------------------------------------------------------------

/** Registros do texto: cada um uma lista de {text, quoted}. Aspas protegem delimitador e quebra de linha; "" é uma aspa. */
export function csvRecords(text, delimiter) {
  const t = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const records = [];
  let record = [], field = '', quoted = false, inQuotes = false, any = false;
  const endField = () => { record.push({ text: quoted ? field : field.trim(), quoted }); field = ''; quoted = false; };
  const endRecord = () => { endField(); if (!(record.length === 1 && !record[0].quoted && record[0].text === '')) records.push(record); record = []; any = false; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQuotes) {
      if (c === '"') { if (t[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; } else field += c;
      continue;
    }
    if (c === '"' && field.trim() === '' && !quoted) { inQuotes = true; quoted = true; field = ''; any = true; continue; }
    if (c === delimiter) { endField(); any = true; continue; }
    if (c === '\r' || c === '\n') { if (c === '\r' && t[i + 1] === '\n') i++; endRecord(); continue; }
    if (!(quoted && /\s/.test(c))) field += c;   // depois das aspas de fechamento só espaços até o delimitador
    any = true;
  }
  if (inQuotes) fail('csvQuote');
  if (any || field !== '' || record.length) endRecord();
  return records;
}

/** Delimitador do cabeçalho: o que mais aparece fora de aspas entre ',', ';', tab e '|' (empate: vírgula). */
function detectDelimiter(text) {
  const first = text.split(/\r\n|\n|\r/).find((l) => l.trim() !== '') ?? '';
  const count = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let inQuotes = false;
  for (const c of first) { if (c === '"') inQuotes = !inQuotes; else if (!inQuotes && c in count) count[c]++; }
  const best = Object.entries(count).reduce((b, [d, n]) => (n > count[b] ? d : b), ',');
  if (count[best] > 0) return best;
  // a primeira linha tem um campo só: uma coluna. A vírgula das linhas seguintes é decimal (1,25), não delimitador; usa um
  // delimitador que não aparece no arquivo, e a vírgula decimal é detectada como num arquivo com ';'.
  return [';', '\t', '|'].find((d) => !text.includes(d)) ?? ';';
}

/** Nome de variável válido a partir de um cabeçalho ('modify'): troca o que não pode, começa por letra, sem repetir. */
function modifyNames(headers) {
  const used = new Set(), out = [];
  headers.forEach((h, j) => {
    let n = String(h).trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+/, '');
    if (!n) n = `Var${j + 1}`;
    if (!/^[A-Za-z]/.test(n)) n = `x${n}`;
    n = n.slice(0, 63);
    if (!validName(n)) n = `x${n}`.slice(0, 63);
    let m = n;
    // sufixo _k sem passar de 63 caracteres: o nome base encolhe com o sufixo, então o laço sempre acha um nome livre
    for (let k = 1; used.has(m) || !validName(m); k++) m = `${n.slice(0, 63 - String(k).length - 1)}_${k}`;
    used.add(m); out.push(m);
  });
  return out;
}

const READ = ['delimiter', 'decimalseparator', 'readvariablenames', 'variablenamingrule', 'treatasmissing', 'filetype'];

function readtable(args) {
  const f = 'readtable', name = fname(f)(args[0]), o = options(args, 1, READ, f);
  if ('filetype' in o && !(typeof o.filetype === 'string' && ['text', 'delimitedtext'].includes(o.filetype.toLowerCase()))) bad(f, "FileType deve ser 'text' (só texto delimitado).");
  const text = readTextFile(name);
  const delimiter = 'delimiter' in o ? delimiterOf(o.delimiter, f) : detectDelimiter(text);
  const header = 'readvariablenames' in o ? flag(o.readvariablenames, f, 'ReadVariableNames') : true;
  const rule = 'variablenamingrule' in o ? String(o.variablenamingrule).toLowerCase() : 'modify';
  if (rule !== 'modify' && rule !== 'preserve') bad(f, "VariableNamingRule deve ser 'modify' ou 'preserve'.");
  const missing = new Set('treatasmissing' in o ? (typeof o.treatasmissing === 'string' ? [o.treatasmissing] : cellTexts(o.treatasmissing) ?? bad(f, 'TreatAsMissing deve ser um texto ou uma célula de textos.')) : []);
  const records = csvRecords(text, delimiter);
  const width = records.reduce((n, r) => Math.max(n, r.length), 0);
  const head = header && records.length ? records[0] : null;
  const rows = head ? records.slice(1) : records;
  // decimal: o informado; sem ele, ',' quando o delimitador não é a vírgula e algum número só vale com vírgula
  let decimal = 'decimalseparator' in o ? decimalOf(o.decimalseparator, f) : '.';
  if (!('decimalseparator' in o) && delimiter !== ',') {
    const fields = rows.flatMap((r) => r.filter((x) => !x.quoted).map((x) => x.text));
    if (fields.some((s) => /^[+-]?\d*,\d+(?:[eE][+-]?\d+)?$/.test(s)) && !fields.some((s) => /^[+-]?\d*\.\d+/.test(s))) decimal = ',';
  }
  if (decimal === delimiter) bad(f, 'o delimitador e o separador decimal não podem ser o mesmo caractere.');
  const headers = Array.from({ length: width }, (_, j) => (head?.[j]?.text ?? ''));
  let names;
  if (!head) names = headers.map((_, j) => `Var${j + 1}`);
  else if (rule === 'preserve') {
    names = headers;
    const bad1 = names.find((n, j) => !validName(n) || names.indexOf(n) !== j);
    if (bad1 !== undefined) fail('tableHeaderName', { name: bad1 });
  } else names = modifyNames(headers);
  const descriptions = head ? headers.map((h, j) => (h !== names[j] ? h : '')) : null;
  const n = rows.length;
  const columns = names.map((_, j) => {
    const cells = rows.map((r) => r[j] ?? { text: '', quoted: false });
    const isMissing = (x) => !x.quoted && (x.text === '' || missing.has(x.text));
    const present = cells.filter((x) => !isMissing(x));
    if (present.every((x) => !x.quoted && parseNumber(x.text, decimal) !== null)) {
      return makeMatrix(n, 1, Float64Array.from(cells, (x) => (isMissing(x) ? NaN : parseNumber(x.text, decimal))));
    }
    if (present.length === n && n > 0 && present.every((x) => !x.quoted && /^(true|false)$/i.test(x.text))) {
      return makeMatrix(n, 1, Float64Array.from(cells, (x) => (/^true$/i.test(x.text) ? 1 : 0)), null, true);
    }
    return makeCell(n, 1, cells.map((x) => (isMissing(x) ? '' : x.text)));
  });
  return [makeTable(names, columns, n, descriptions)];
}

// ---- escrita --------------------------------------------------------------------------------------------------------------------

/** Número como texto que volta igual (o menor que o JavaScript dá para o mesmo double); NaN é ausente (campo vazio). */
function numberText(x, decimal) {
  if (Number.isNaN(x)) return '';
  if (!Number.isFinite(x)) return x > 0 ? 'Inf' : '-Inf';
  const s = String(Object.is(x, -0) ? 0 : x);
  return decimal === ',' ? s.replace('.', ',') : s;
}

/** Texto como campo: entre aspas quando poderia ser lido como outra coisa (número, lógico, ausente) ou tem delimitador, aspa ou quebra. */
function textField(s, delimiter, decimal, missing) {
  const plain = s !== '' && s === s.trim() && !s.includes(delimiter) && !/["\r\n]/.test(s) &&
    parseNumber(s, decimal) === null && !/^(true|false)$/i.test(s) && !missing.has(s);
  return plain ? s : `"${s.replace(/"/g, '""')}"`;
}

const WRITE = ['delimiter', 'decimalseparator', 'writevariablenames', 'filetype'];

function writetable(args) {
  const f = 'writetable', T = args[0];
  if (!isTable(T)) fail('typeError', { op: f, type: describe(T) });
  const name = fname(f)(args[1]), o = options(args, 2, WRITE, f);
  if ('filetype' in o && !(typeof o.filetype === 'string' && ['text', 'delimitedtext'].includes(o.filetype.toLowerCase()))) bad(f, "FileType deve ser 'text' (só texto delimitado).");
  const delimiter = 'delimiter' in o ? delimiterOf(o.delimiter, f) : ',';
  const decimal = 'decimalseparator' in o ? decimalOf(o.decimalseparator, f) : '.';
  if (decimal === delimiter) bad(f, 'o delimitador e o separador decimal não podem ser o mesmo caractere.');
  const header = 'writevariablenames' in o ? flag(o.writevariablenames, f, 'WriteVariableNames') : true;
  // cada variável vira colunas de texto; uma sem representação CSV inequívoca é recusada com o nome dela
  const parts = T.names.map((nm, j) => {
    const v = T.columns[j];
    if (isCell(v)) {
      if (!cellTexts(v)) fail('tableWriteColumn', { name: nm, kind: 'célula com valores que não são texto' });
      return { width: v.cols, get: (r, c) => textField(v.items[c * v.rows + r], delimiter, decimal, new Set()) };
    }
    if (isStruct(v)) fail('tableWriteColumn', { name: nm, kind: 'estrutura' });
    const m = toMatrix(v);
    if (m.im) fail('tableWriteColumn', { name: nm, kind: 'complexo' });
    return { width: m.cols, get: (r, c) => (m.logical ? (m.re[c * m.rows + r] ? 'true' : 'false') : numberText(m.re[c * m.rows + r], decimal)) };
  });
  const lines = [];
  if (header) lines.push(parts.flatMap((p, j) => (p.width === 1 ? [T.names[j]] : Array.from({ length: p.width }, (_, c) => `${T.names[j]}_${c + 1}`))).join(delimiter));
  for (let r = 0; r < T.rows; r++) {
    const fields = parts.flatMap((p) => Array.from({ length: p.width }, (_, c) => p.get(r, c)));
    // uma só coluna com NaN daria uma linha vazia, que a leitura pula (como o MATLAB): grava NaN, que volta como NaN
    lines.push(fields.length === 1 && fields[0] === '' ? 'NaN' : fields.join(delimiter));
  }
  writeTextFile(name, lines.length ? `${lines.join('\n')}\n` : '');
  return [];
}

// ---- registros --------------------------------------------------------------------------------------------------------------------

/** O valor da variável na linha r, como um campo de registro: escalar, linha 1×w, o item de uma célula ou um registro. */
function rowValue(v, r) {
  if (isCell(v)) return v.cols === 1 ? v.items[r] : makeCell(1, v.cols, Array.from({ length: v.cols }, (_, c) => v.items[c * v.rows + r]));
  if (isStruct(v)) return makeStruct(v.fields, [v.elems[r]], 1, 1);
  const m = toMatrix(v);
  if (m.cols === 1) return m.im ? complexScalar(m.re[r], m.im[r]) : m.logical ? m.re[r] !== 0 : m.re[r];
  const out = makeMatrix(1, m.cols, Float64Array.from({ length: m.cols }, (_, c) => m.re[c * m.rows + r]), m.im ? Float64Array.from({ length: m.cols }, (_, c) => m.im[c * m.rows + r]) : null, m.logical);
  return out;
}

function table2struct(args) {
  const f = 'table2struct', T = args[0];
  if (!isTable(T)) fail('typeError', { op: f, type: describe(T) });
  const o = options(args, 1, ['toscalar'], f);
  if ('toscalar' in o && flag(o.toscalar, f, 'ToScalar')) return [scalarStruct(T.names.map((n, j) => [n, T.columns[j]]))];
  const elems = Array.from({ length: T.rows }, (_, r) => new Map(T.names.map((n, j) => [n, rowValue(T.columns[j], r)])));
  return [makeStruct(T.names.slice(), elems, 1, T.rows)];
}

const isRealScalar = (x) => typeof x === 'number' || typeof x === 'boolean';

/** Uma variável a partir dos valores de um campo em cada registro (o caminho de volta de table2struct). */
function columnOf(values) {
  const n = values.length;
  if (values.every((x) => typeof x === 'boolean')) return makeMatrix(n, 1, Float64Array.from(values, (x) => (x ? 1 : 0)), null, true);
  if (values.every(isRealScalar)) return makeMatrix(n, 1, Float64Array.from(values, Number));
  const w = isMatrix(values[0]) && values[0].rows === 1 ? values[0].cols : -1;
  if (n && w >= 1 && values.every((x) => isMatrix(x) && x.rows === 1 && x.cols === w && !!x.im === !!values[0].im && x.logical === values[0].logical)) {
    const re = new Float64Array(n * w), im = values[0].im ? new Float64Array(n * w) : null;
    values.forEach((x, r) => { for (let c = 0; c < w; c++) { re[c * n + r] = x.re[c]; if (im) im[c * n + r] = x.im[c]; } });
    return makeMatrix(n, w, re, im, values[0].logical);
  }
  const first = values[0];
  if (n && isStruct(first) && values.every((x) => isStruct(x) && x.elems.length === 1 && x.fields.length === first.fields.length && x.fields.every((g, k) => g === first.fields[k]))) {
    return makeStruct(first.fields.slice(), values.map((x) => x.elems[0]), 1, n);
  }
  return makeCell(n, 1, values.slice());
}

function struct2table(args) {
  const f = 'struct2table', S = args[0];
  if (!isStruct(S)) fail('typeError', { op: f, type: describe(S) });
  const o = options(args, 1, ['asarray'], f);
  const asArray = 'asarray' in o ? flag(o.asarray, f, 'AsArray') : false;
  if (S.elems.length === 1 && !asArray) {
    // estrutura 1×1: cada campo já é uma variável (as alturas têm de ser iguais); um texto vira uma célula de uma linha
    const cols = S.fields.map((g) => { const v = S.elems[0].get(g); return typeof v === 'string' ? makeCell(1, 1, [v]) : v; });
    return [makeTable(S.fields.slice(), cols)];
  }
  if (!(S.rows === 1 || S.cols === 1 || S.elems.length === 0)) fail('tableSchema');
  return [makeTable(S.fields.slice(), S.fields.map((g) => columnOf(S.elems.map((e) => e.get(g)))), S.elems.length)];
}

export const ENTRIES = [
  entry({
    name: 'readtable', fn: readtable, minIn: 1, maxIn: Infinity, onComplex: 'n/a', retKind: 'table', pure: false,
    doc: "Lê uma tabela de um arquivo de texto delimitado da pasta aberta: a primeira linha dá os nomes, e o tipo de cada variável sai dos campos (números, true/false ou texto). Opções: 'Delimiter', 'DecimalSeparator', 'ReadVariableNames', 'VariableNamingRule', 'TreatAsMissing'.",
    example: "T = readtable('ensaios.csv')",
  }),
  entry({
    name: 'writetable', fn: writetable, minIn: 2, maxIn: Infinity, maxOut: 0, onComplex: 'error', retKind: 'none', pure: false,
    doc: "Grava uma tabela num arquivo de texto delimitado da pasta aberta, com os nomes na primeira linha e números que voltam iguais. Opções: 'Delimiter', 'DecimalSeparator', 'WriteVariableNames'. Estruturas, complexos e células que não são texto são recusados.",
    example: "writetable(T, 'ranking.csv')",
  }),
  entry({
    name: 'table2struct', fn: table2struct, minIn: 1, maxIn: 3, onComplex: 'n/a', retKind: 'struct',
    doc: "Um registro por linha, num array de estruturas 1×N: table2struct(T). Com 'ToScalar', true, uma estrutura 1×1 com cada variável inteira num campo.",
    example: 'S = table2struct(table([1; 2], [3; 4]))',
  }),
  entry({
    name: 'struct2table', fn: struct2table, minIn: 1, maxIn: 3, onComplex: 'n/a', retKind: 'table',
    doc: "Uma linha por registro de um array de estruturas, com os nomes dos campos. Numa estrutura 1×1, cada campo já é uma variável; use 'AsArray', true para tratá-la como um registro.",
    example: "T = struct2table(struct('L', 1, 'C', 2))",
  }),
];


/** Argumentos de exemplo para tests/script-runtime-registry.test.mjs (a pasta do teste tem 't.csv'). */
const sampleTable = () => makeTable(['x'], [makeMatrix(2, 1, Float64Array.of(1, 2))]);
export const SAMPLES = {
  readtable: ['t.csv'], writetable: [sampleTable(), 'o.csv'], table2struct: [sampleTable()], struct2table: [scalarStruct([['x', 1]])],
};
