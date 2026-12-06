// Function Registry do Script Studio: leitura e escrita de dados numéricos delimitados em arquivos da pasta aberta
// (readmatrix, csvread, dlmread, writematrix, csvwrite, dlmwrite). Módulo ESM puro. O texto <-> número fica em
// delimited.js; o acesso aos arquivos, em io.js (readTextFile/writeTextFile: ganchos da sessão do condutor, que entrega os
// arquivos da pasta e envia os escritos em `files-out`; ver docs/SCRIPT-RUNTIME.md).
//
// Só dados NUMÉRICOS (decisão do autor): campos de texto viram NaN (readmatrix) ou 0 (csvread/dlmread), sem tabelas,
// sem células, sem .xlsx. Qualquer arquivo de texto serve (.csv, .txt, .dat, .tsv, sem extensão); os nomes são da raiz
// da pasta (sem '/', '\\', '..' ou ':', erro `badFileName`); arquivo ausente: `fileNotFound`.
//
// Semântica (as fontes são a documentação do MATLAB e do GNU Octave lembrada de memória: não havia octave-cli nem
// MATLAB para conferir; os valores esperados dos testes foram escritos à mão a partir dessas regras):
//  readmatrix (MATLAB): campo vazio ou texto -> NaN (opção 'EmptyValue' troca só o vazio); cabeçalho automático
//    (linhas iniciais sem nenhum número) ou 'NumHeaderLines'; delimitador automático ou 'Delimiter'; linhas curtas
//    completam com NaN; linhas em branco ignoradas. 'Range': 'A2', 'A2:C9' ou [r c] / [r1 c1 r2 c2] (1-based, linhas
//    físicas do arquivo; substitui o cabeçalho automático e 'NumHeaderLines'; o fim além dos dados é truncado).
//  csvread / dlmread (Octave e MATLAB legado): campo vazio, linha curta e texto -> 0 (opção 'emptyvalue' do Octave
//    troca o valor); NÃO há cabeçalho automático (use r0 para saltar linhas: csvread(f, 1, 0)); r0 e c0 são
//    deslocamentos 0-based; a faixa numérica [r0 c0 r1 c1] é 0-based (Octave). Decimal só '.'.
//  writematrix (MATLAB): até 15 algarismos significativos (%.15g: 0.1 -> 0.1, pi -> 3.14159265358979, 1e-5 -> 1e-05),
//    NaN/Inf/-Inf como texto, lógico como 1/0, delimitador ',' por padrão; matriz vazia -> arquivo vazio.
//  csvwrite / dlmwrite: precisão padrão de 5 algarismos significativos (%.5g), como no MATLAB ("csvwrite writes a maximum
//    of five significant digits"). Divergência do Octave 10.2, que grava com precisão completa (%.16g). 'precision' muda (inteiro ou '%.Ng'). Offsets r e c e 'roffset'/'coffset' acrescentam linhas/colunas vazias.
//
// Divergências deliberadas:
//  1. Nome de arquivo usado como está (o MATLAB acrescenta .txt a writematrix sem extensão; aqui não).
//  2. Fim de linha '\n' (o MATLAB no Windows usa CRLF). dlmwrite aceita 'newline' ('pc' = CRLF).
//  3. Extensão nossa: 'DecimalSeparator' (',' ou '.') em readmatrix E em writematrix (no MATLAB só a leitura tem);
//     sem ela, readmatrix infere ',' como decimal quando o delimitador é ';', tab, '|' ou espaço e só há números com
//     vírgula (arquivo "do Excel brasileiro"). Com delimitador ',' o decimal é sempre '.'.
//  4. Delimitador de um caractere (nomes 'comma' 'semi' 'tab' 'space' 'bar' ou o caractere); espaço agrupa sequências.
//  5. 'Range' de readmatrix só com posição inicial/final de células; sem 'ReadVariableNames', 'OutputType', 'Sheet',
//     'DateLocale', 'CommentStyle', 'TreatAsMissing', 'ThousandsSeparator'. Complexos ("1+2i") no arquivo viram NaN;
//     escrever complexo, texto ou sistema é erro.
//  6. -0 é escrito como 0. Complexo na escrita é erro (o MATLAB também não suporta, de memória).

import { fail, ScriptError } from './errors.js';
import { toMatrix, isMatrix, classOf, describe } from './value.js';
import { build, bad, entry } from './fnlib.js';
import { readTextFile, writeTextFile } from './io.js';
import { parseDelimited, parseRange, resolveDelimiter, formatDelimited } from './delimited.js';

export const ENTRIES = [];
const add = (e) => ENTRIES.push(entry(e));

// ---- argumentos --------------------------------------------------------------------------------

function fileArg(v, fname) {
  if (typeof v !== 'string') return bad(fname, 'o nome do arquivo deve ser um texto.');
  return v;
}

function realScalar(v, fname, what) {
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  if (isMatrix(v) && v.rows * v.cols === 1 && !v.im) return v.re[0];
  return bad(fname, `${what} deve ser um escalar real.`);
}

function nonNegInt(v, fname, what) {
  const x = realScalar(v, fname, what);
  if (!Number.isInteger(x) || x < 0) return bad(fname, `${what} deve ser um inteiro não negativo.`);
  return x;
}

const delimiterArg = (v, fname) => {
  const d = typeof v === 'string' ? resolveDelimiter(v) : null;
  if (d === null) bad(fname, "o delimitador deve ser um caractere ou um dos nomes 'comma', 'semi', 'tab', 'space', 'bar'.");
  return d;
};

const decimalArg = (v, fname) => {
  if (v !== '.' && v !== ',') bad(fname, "DecimalSeparator deve ser '.' ou ','.");
  return v;
};

function checkDecimalDelimiter(fname, delimiter, decimal) {
  if (delimiter !== null && decimal !== null && delimiter === decimal) bad(fname, 'o delimitador e o separador decimal não podem ser o mesmo caractere.');
}

/** Pares nome-valor a partir de args[start]; devolve { chave em minúsculas: valor }. Nome desconhecido é erro. */
function pairs(args, start, allowed, fname) {
  const out = {};
  if ((args.length - start) % 2 !== 0) bad(fname, 'as opções devem vir em pares nome-valor.');
  for (let k = start; k < args.length; k += 2) {
    const key = typeof args[k] === 'string' ? args[k].toLowerCase() : null;
    if (key === null || !allowed.includes(key)) bad(fname, `opção desconhecida ou inválida (use ${allowed.join(', ')}).`);
    out[key] = args[k + 1];
  }
  return out;
}

function rangeFromArg(v, fname, zeroBased) {
  let spec = v;
  if (typeof v === 'string') spec = v.replace('..', ':');
  else if (isMatrix(v) && !v.im && (v.rows === 1 || v.cols === 1)) spec = Array.from(v.re, (x) => x + (zeroBased ? 1 : 0));
  else return bad(fname, "o intervalo deve ser um texto como 'A2:C9' ou um vetor [r c] / [r1 c1 r2 c2].");
  const r = parseRange(spec);
  if (!r) bad(fname, "o intervalo deve ser um texto como 'A2:C9' ou um vetor [r c] / [r1 c1 r2 c2] de inteiros positivos.");
  return r;
}

function matrixResult(p) {
  return [build(p.rows, p.cols, p.data)];
}

// ---- readmatrix --------------------------------------------------------------------------------

const READ_OPTIONS = ['delimiter', 'decimalseparator', 'numheaderlines', 'range', 'emptyvalue', 'filetype'];

function readmatrix(args) {
  const name = fileArg(args[0], 'readmatrix');
  const o = pairs(args, 1, READ_OPTIONS, 'readmatrix');
  if ('filetype' in o && !(typeof o.filetype === 'string' && ['text', 'delimitedtext'].includes(o.filetype.toLowerCase()))) {
    bad('readmatrix', "FileType deve ser 'text' (só arquivos de texto delimitado).");
  }
  const delimiter = 'delimiter' in o ? delimiterArg(o.delimiter, 'readmatrix') : null;
  const decimal = 'decimalseparator' in o ? decimalArg(o.decimalseparator, 'readmatrix') : null;
  checkDecimalDelimiter('readmatrix', delimiter, decimal);
  const numHeaderLines = 'numheaderlines' in o ? nonNegInt(o.numheaderlines, 'readmatrix', 'NumHeaderLines') : null;
  const range = 'range' in o ? rangeFromArg(o.range, 'readmatrix', false) : null;
  const emptyValue = 'emptyvalue' in o ? realScalar(o.emptyvalue, 'readmatrix', 'EmptyValue') : NaN;
  const text = readTextFile(name);
  return matrixResult(parseDelimited(text, { delimiter, decimal, numHeaderLines, range, emptyValue, textValue: NaN }));
}

// ---- csvread / dlmread -------------------------------------------------------------------------

function dlmread(fname, fixedDelim, args) {
  const name = fileArg(args[0], fname);
  let rest = args.slice(1);
  let emptyValue = 0;
  const k = rest.findIndex((a) => typeof a === 'string' && a.toLowerCase() === 'emptyvalue');
  if (k >= 0) {
    if (k !== rest.length - 2) bad(fname, "'emptyvalue' deve ser o último par: 'emptyvalue', valor.");
    emptyValue = realScalar(rest[k + 1], fname, 'emptyvalue');
    rest = rest.slice(0, k);
  }
  let delimiter = fixedDelim;
  if (fixedDelim === null && typeof rest[0] === 'string') {
    delimiter = rest[0] === '' ? null : delimiterArg(rest[0], fname);
    rest = rest.slice(1);
  }
  let r0 = 0;
  let c0 = 0;
  let range = null;
  if (rest.length === 2 && !(typeof rest[0] === 'string')) {
    r0 = nonNegInt(rest[0], fname, 'r0');
    c0 = nonNegInt(rest[1], fname, 'c0');
  } else if (rest.length === 1) {
    range = rangeFromArg(rest[0], fname, true);
  } else if (rest.length !== 0) {
    bad(fname, fixedDelim === null ? 'use dlmread(arq), dlmread(arq, delim), dlmread(arq, delim, r0, c0) ou dlmread(arq, delim, intervalo).' : 'use csvread(arq), csvread(arq, r0, c0) ou csvread(arq, intervalo).');
  }
  const text = readTextFile(name);
  return matrixResult(parseDelimited(text, {
    delimiter, decimal: '.', numHeaderLines: r0, firstCol: c0, range, emptyValue, textValue: emptyValue,
  }));
}

// ---- escrita -----------------------------------------------------------------------------------

function dataArg(v, fname) {
  const c = classOf(v);
  if (c === 'char') return bad(fname, 'só dados numéricos ou lógicos podem ser escritos (texto não é suportado nesta versão).');
  if (c !== 'double' && c !== 'logical') return fail('typeError', { op: fname, type: describe(v) });
  const m = toMatrix(v);
  if (m.im) bad(fname, 'dados complexos não são suportados na escrita; escreva real(A) e imag(A) em arquivos separados.');
  return m;
}

function existingText(name) {
  try {
    return readTextFile(name);
  } catch (e) {
    if (e instanceof ScriptError && e.code === 'fileNotFound') return '';
    throw e;
  }
}

function emit(name, m, fmt, append) {
  const text = formatDelimited(m.rows, m.cols, (i, j) => m.re[j * m.rows + i], fmt);
  writeTextFile(name, append ? existingText(name) + text : text);
  return [];
}

const WRITE_OPTIONS = ['delimiter', 'decimalseparator', 'filetype', 'writemode'];

function writematrix(args) {
  const m = dataArg(args[0], 'writematrix');
  const name = fileArg(args[1], 'writematrix');
  const o = pairs(args, 2, WRITE_OPTIONS, 'writematrix');
  if ('filetype' in o && !(typeof o.filetype === 'string' && ['text', 'delimitedtext'].includes(o.filetype.toLowerCase()))) {
    bad('writematrix', "FileType deve ser 'text' (só arquivos de texto delimitado).");
  }
  const delimiter = 'delimiter' in o ? delimiterArg(o.delimiter, 'writematrix') : ',';
  const decimal = 'decimalseparator' in o ? decimalArg(o.decimalseparator, 'writematrix') : '.';
  checkDecimalDelimiter('writematrix', delimiter, decimal === '.' ? null : decimal);
  let append = false;
  if ('writemode' in o) {
    const w = typeof o.writemode === 'string' ? o.writemode.toLowerCase() : '';
    if (w !== 'overwrite' && w !== 'append') bad('writematrix', "WriteMode deve ser 'overwrite' ou 'append'.");
    append = w === 'append';
  }
  return emit(name, m, { delimiter, decimal, digits: 15 }, append);
}

const DLM_OPTIONS = ['delimiter', 'newline', 'roffset', 'coffset', 'precision', '-append'];
const NEWLINES = { pc: '\r\n', unix: '\n', mac: '\r' };

function precisionArg(v, fname) {
  let n = null;
  if (typeof v === 'string') {
    const m = /^%\.(\d+)g$/.exec(v);
    if (m) n = Number(m[1]);
  } else if (typeof v === 'number') n = v;
  if (n === null || !Number.isInteger(n) || n < 1 || n > 17) bad(fname, "precision deve ser um inteiro de 1 a 17 (algarismos significativos) ou um formato '%.Ng'.");
  return n;
}

function dlmwrite(fname, fixedDelim, args) {
  const name = fileArg(args[0], fname);
  const m = dataArg(args[1], fname);
  let rest = args.slice(2);
  let delimiter = fixedDelim === null ? ',' : fixedDelim;
  let rowOffset = 0;
  let colOffset = 0;
  const isKey = (a) => typeof a === 'string' && DLM_OPTIONS.includes(a.toLowerCase());
  if (fixedDelim === null && rest.length > 0 && typeof rest[0] === 'string' && !isKey(rest[0])) {
    delimiter = delimiterArg(rest[0], fname);
    rest = rest.slice(1);
  }
  if (rest.length >= 2 && !isKey(rest[0]) && !isKey(rest[1]) && typeof rest[0] !== 'string') {
    rowOffset = nonNegInt(rest[0], fname, 'r');
    colOffset = nonNegInt(rest[1], fname, 'c');
    rest = rest.slice(2);
  }
  let append = false;
  let digits = 5;
  let newline = '\n';
  while (rest.length > 0) {
    const key = typeof rest[0] === 'string' ? rest[0].toLowerCase() : null;
    if (key === '-append') { append = true; rest = rest.slice(1); continue; }
    if (key === null || !DLM_OPTIONS.includes(key) || rest.length < 2) bad(fname, `opção desconhecida ou inválida (use ${DLM_OPTIONS.join(', ')}).`);
    const v = rest[1];
    if (key === 'delimiter') { if (fixedDelim !== null) bad(fname, "csvwrite sempre usa o delimitador ','; use dlmwrite para outro."); delimiter = delimiterArg(v, fname); }
    else if (key === 'newline') {
      newline = typeof v === 'string' && (NEWLINES[v.toLowerCase()] || (v === '\\n' ? '\n' : v === '\\r\\n' ? '\r\n' : null));
      if (!newline) bad(fname, "newline deve ser 'unix', 'pc' ou 'mac'.");
    } else if (key === 'roffset') rowOffset = nonNegInt(v, fname, 'roffset');
    else if (key === 'coffset') colOffset = nonNegInt(v, fname, 'coffset');
    else digits = precisionArg(v, fname);
    rest = rest.slice(2);
  }
  return emit(name, m, { delimiter, digits, newline, rowOffset, colOffset }, append);
}

// ---- tabela ------------------------------------------------------------------------------------

const reader = { minIn: 1, maxIn: Infinity, maxOut: 1, retClass: 'alwaysReal', onComplex: 'n/a', retKind: 'double', pure: false };
const writer = { maxOut: 0, retKind: 'none', onComplex: 'error', pure: false };

add({
  name: 'readmatrix', fn: (args) => readmatrix(args), ...reader,
  doc: "Lê dados numéricos de um arquivo de texto delimitado da pasta aberta (csv, txt, dat...). Cabeçalho e delimitador automáticos; campo vazio ou texto vira NaN. Opções: 'Delimiter', 'DecimalSeparator', 'NumHeaderLines', 'Range', 'EmptyValue'.",
  example: "A = readmatrix('medidas.csv')",
});
add({
  name: 'csvread', fn: (args) => dlmread('csvread', ',', args), ...reader,
  doc: 'Lê números de um arquivo CSV (delimitador vírgula) da pasta aberta; csvread(arq, R, C) começa na linha R e coluna C (0-based). Campo vazio ou texto vira 0 e não há cabeçalho automático (como no Octave).',
  example: "A = csvread('medidas.csv', 1, 0)",
});
add({
  name: 'dlmread', fn: (args) => dlmread('dlmread', null, args), ...reader,
  doc: "Lê números de um arquivo delimitado da pasta aberta: dlmread(arq, delim, R, C), com R e C 0-based. Delimitador automático se omitido; campo vazio ou texto vira 0 (ou o valor de 'emptyvalue'); sem cabeçalho automático (como no Octave).",
  example: "A = dlmread('dados.txt', ';', 1, 0)",
});
add({
  name: 'writematrix', fn: (args) => writematrix(args), ...writer, minIn: 2, maxIn: Infinity,
  doc: "Grava uma matriz real ou lógica num arquivo de texto delimitado na pasta aberta, com até 15 algarismos significativos. Opções: 'Delimiter' (',' padrão, ';', tab, espaço, '|' ou 'comma', 'semi', 'tab', 'space', 'bar'), 'DecimalSeparator', 'WriteMode'.",
  example: "writematrix(A, 'saida.csv')",
});
add({
  name: 'csvwrite', fn: (args) => dlmwrite('csvwrite', ',', args), ...writer, minIn: 2, maxIn: Infinity,
  doc: "Grava uma matriz real em CSV na pasta aberta com 5 algarismos significativos (como o MATLAB; o Octave grava com precisão completa; para mais precisão use writematrix ou a opção 'precision'). csvwrite(arq, A, R, C) deixa R linhas e C colunas vazias no início.",
  example: "csvwrite('saida.csv', A)",
});
add({
  name: 'dlmwrite', fn: (args) => dlmwrite('dlmwrite', null, args), ...writer, minIn: 2, maxIn: Infinity,
  doc: "Grava uma matriz real num arquivo delimitado na pasta aberta: dlmwrite(arq, A, delim, R, C). Precisão padrão de 5 algarismos significativos (como o MATLAB; o Octave usa precisão completa); opções 'precision', 'newline', 'roffset', 'coffset', '-append'.",
  example: "dlmwrite('saida.txt', A, ';')",
});

/** Argumentos de exemplo para tests/script-runtime-registry.test.mjs (precisa de setFileSession({ files: { 't.csv': '1,2\n3,4\n' } })). */
export const SAMPLES = {
  readmatrix: ['t.csv'], csvread: ['t.csv'], dlmread: ['t.csv'], writematrix: [2, 'o.csv'], csvwrite: ['o.csv', 2], dlmwrite: ['o.csv', 2],
};
