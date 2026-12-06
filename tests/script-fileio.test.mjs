// Leitura e escrita de dados delimitados (readmatrix, csvread, dlmread, writematrix, csvwrite, dlmwrite):
// parsing, escrita, ida e volta, erros, sessão de arquivos e paridade Run = Fast Run.
// Os valores esperados do Octave/MATLAB foram escritos à mão a partir da documentação (não havia octave-cli
// nem MATLAB no ambiente de desenvolvimento): a justificativa está em cada caso e no cabeçalho de fn-fileio.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import { fromRows, toRows } from '../assets/js/script/runtime/value.js';
import { formatG, parseDelimited, parseRange, formatDelimited } from '../assets/js/script/runtime/delimited.js';
import { localizeError } from '../assets/js/script/messages/index.js';
import { createFileSession } from '../assets/js/script/exec/files-session.js';
import { runScript } from './helpers/run-script.mjs';

const call = (name, ...args) => runtime.callFunction(name, args)[0];
// Os testes usam o MESMO caminho do condutor: ganchos de createFileSession em setSession; `written()` é o que iria em files-out.
let sess = null;
const setFiles = (files, folder) => {
  sess = createFileSession({ files, folder: folder === undefined ? 'pasta' : folder });
  runtime.setSession({ readTextFile: (n) => sess.readTextFile(n), writeTextFile: (n, t) => sess.writeTextFile(n, t) });
};
const rd = (text, ...opts) => { setFiles({ 'f.txt': text }); return toRows(call('readmatrix', 'f.txt', ...opts)); };
const dlm = (fn, text, ...args) => { setFiles({ 'f.txt': text }); return toRows(call(fn, 'f.txt', ...args)); };
const written = () => ({ ...(((sess) && sess.take()) || {}) });
const errCode = (f) => { try { f(); } catch (e) { return e.code; } return null; };
const NaNs = (rows) => rows.map((r) => r.map((x) => (Number.isNaN(x) ? 'NaN' : x)));

test.beforeEach(() => { runtime.resetFileSession(); setFiles({}); });

// ---- readmatrix: parsing ---------------------------------------------------------------------

test('readmatrix: delimitadores explícitos e detectados', () => {
  assert.deepEqual(rd('1,2,3\n4,5,6\n'), [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(rd('1\t2\n3\t4\n'), [[1, 2], [3, 4]]);
  assert.deepEqual(rd('1 2\n3 4\n'), [[1, 2], [3, 4]]);
  assert.deepEqual(rd('1   2\t 3\n  4 5   6\n'), [[1, 2, 3], [4, 5, 6]], 'espaços múltiplos e tabs misturados agrupam');
  assert.deepEqual(rd('1|2\n3|4\n'), [[1, 2], [3, 4]]);
  assert.deepEqual(rd('1;2\n3;4\n'), [[1, 2], [3, 4]]);
  assert.deepEqual(rd('1:2\n3:4\n', 'Delimiter', ':'), [[1, 2], [3, 4]]);
  for (const name of ['comma', 'semi', 'semicolon', 'tab', 'space', 'bar', 'pipe']) {
    const d = { comma: ',', semi: ';', semicolon: ';', tab: '\t', space: ' ', bar: '|', pipe: '|' }[name];
    assert.deepEqual(rd(`1${d}2\n3${d}4`, 'Delimiter', name), [[1, 2], [3, 4]], name);
  }
  assert.deepEqual(rd('1\t2', 'Delimiter', '\\t'), [[1, 2]]);
});

test('readmatrix: CRLF, LF, CR, BOM, linhas em branco e sem quebra final', () => {
  const want = [[1, 2], [3, 4]];
  assert.deepEqual(rd('1,2\r\n3,4\r\n'), want);
  assert.deepEqual(rd('1,2\n3,4'), want);
  assert.deepEqual(rd('1,2\r3,4\r'), want);
  assert.deepEqual(rd('﻿1,2\n3,4\n'), want);
  assert.deepEqual(rd('1,2\n\n   \n3,4\n\n'), want);
  assert.deepEqual(rd('﻿x,y\r\n1,2\r\n3,4\r\n'), want);
});

test('readmatrix: números (sinal, expoente, Inf, NaN, espaços)', () => {
  assert.deepEqual(rd('1.5e3, -2.5E-2 , +7\n.5,5.,-0\n'), [[1500, -0.025, 7], [0.5, 5, -0]]);
  assert.deepEqual(NaNs(rd('Inf,-Inf,NaN,inf,nan,+Inf\n')), [[Infinity, -Infinity, 'NaN', Infinity, 'NaN', Infinity]]);
  assert.deepEqual(rd('1e400,-1e400\n'), [[Infinity, -Infinity]]);
  assert.deepEqual(rd('  1  ,  2  \n'), [[1, 2]]);
});

test('readmatrix: campos vazios e de texto viram NaN; EmptyValue troca só o vazio', () => {
  assert.deepEqual(NaNs(rd('1,,3\n,5,\n')), [[1, 'NaN', 3], ['NaN', 5, 'NaN']]);
  assert.deepEqual(NaNs(rd('1,abc,3\n4,5,6\n')), [[1, 'NaN', 3], [4, 5, 6]]);
  assert.deepEqual(NaNs(rd('1,1+2i,0x10,1_000,--1,1e,e5,1.2.3\n')), [[1, 'NaN', 'NaN', 'NaN', 'NaN', 'NaN', 'NaN', 'NaN']], 'complexos e outros formatos são texto');
  assert.deepEqual(NaNs(rd('1,,abc\n', 'EmptyValue', -1)), [[1, -1, 'NaN']]);
});

test('readmatrix: linhas com número diferente de colunas completam com NaN; delimitador final cria coluna', () => {
  assert.deepEqual(NaNs(rd('1,2,3\n4,5\n6\n')), [[1, 2, 3], [4, 5, 'NaN'], [6, 'NaN', 'NaN']]);
  assert.deepEqual(NaNs(rd('1,2\n3,4,5,6\n')), [[1, 2, 'NaN', 'NaN'], [3, 4, 5, 6]]);
  assert.deepEqual(NaNs(rd('1,2,\n3,4,\n')), [[1, 2, 'NaN'], [3, 4, 'NaN']]);
});

test('readmatrix: cabeçalho automático e NumHeaderLines', () => {
  assert.deepEqual(rd('tempo,tensao\n0,1\n1,2\n'), [[0, 1], [1, 2]]);
  assert.deepEqual(rd('Medidas do ensaio\n\ntempo (s);tensão (V)\n0;1\n1;2\n'), [[0, 1], [1, 2]], 'várias linhas e linha em branco');
  assert.deepEqual(rd('0,1\nx,y\n2,3\n'), [[0, 1], [NaN, NaN], [2, 3]], 'texto depois do primeiro dado vira NaN');
  assert.deepEqual(rd('a,b\n1,2\n', 'NumHeaderLines', 0).map((r) => r.map(Number.isNaN)), [[true, true], [false, false]], 'NumHeaderLines 0 desliga a detecção');
  assert.deepEqual(rd('l1\nl2\n1,2\n3,4\n', 'NumHeaderLines', 2), [[1, 2], [3, 4]]);
  assert.deepEqual(rd('1,2\n3,4\n5,6\n', 'NumHeaderLines', 1), [[3, 4], [5, 6]], 'NumHeaderLines salta linhas mesmo numéricas');
  assert.deepEqual(rd('a,b\n', 'NumHeaderLines', 5), []);
  assert.deepEqual(rd('só texto\noutra\n'), []);
  assert.deepEqual(rd('NaN,NaN\n1,2\n'), [[NaN, NaN], [1, 2]], 'NaN é número válido, não cabeçalho');
});

test('readmatrix: arquivo vazio, só espaços ou só cabeçalho dá 0x0', () => {
  for (const t of ['', '\n\n', '  \r\n', 'a,b\n']) {
    const m = (setFiles({ 'f.txt': t }), call('readmatrix', 'f.txt'));
    assert.deepEqual(runtime.sizeOf(m), [0, 0], JSON.stringify(t));
  }
});

test('readmatrix: arquivos "do Excel brasileiro" (; e decimal vírgula)', () => {
  const excel = 'Tempo (s);Tensão (V);Corrente (A)\r\n0;0,5;1e-3\r\n0,1;1,25;2,5E-3\r\n0,2;-3;\r\n';
  assert.deepEqual(NaNs(rd(excel)), [[0, 0.5, 0.001], [0.1, 1.25, 0.0025], [0.2, -3, 'NaN']]);
  assert.deepEqual(NaNs(rd(excel, 'DecimalSeparator', ',')), NaNs(rd(excel)), 'explícito = inferido');
  assert.deepEqual(rd('1,5;2,5\n3,5;4,5\n', 'Delimiter', ';'), [[1.5, 2.5], [3.5, 4.5]]);
  assert.deepEqual(rd('1,5\t2,5\n', 'DecimalSeparator', ','), [[1.5, 2.5]]);
  assert.deepEqual(rd('1,5 2,5\n3 4\n'), [[1.5, 2.5], [3, 4]], 'espaço como delimitador, vírgula decimal');
  assert.deepEqual(rd('1,5|2,5\n'), [[1.5, 2.5]]);
  // ';' com decimal ponto continua ponto
  assert.deepEqual(rd('1.5;2.5\n'), [[1.5, 2.5]]);
  // com decimal ',' explícito, o ponto não é número
  assert.deepEqual(NaNs(rd('1.5;2,5\n', 'DecimalSeparator', ',')), [['NaN', 2.5]]);
  // vírgula como delimitador nunca é decimal
  assert.deepEqual(rd('1,5\n2,6\n'), [[1, 5], [2, 6]]);
  assert.deepEqual(rd('"1,5";"2,5"\n', 'Delimiter', ';'), [[1.5, 2.5]], 'aspas removidas');
  assert.deepEqual(rd('"a,b";"c"\n1,5;2\n'), [[1.5, 2]]);
});

test('readmatrix: campos entre aspas e delimitador dentro das aspas', () => {
  assert.deepEqual(rd('"1","2"\n"3","4"\n'), [[1, 2], [3, 4]]);
  assert.deepEqual(NaNs(rd('"1,5",2\n')), [['NaN', 2]], 'vírgula protegida: um campo "1,5" (decimal ponto -> NaN) e 2');
});

test('readmatrix: Range', () => {
  const t = 'a,b,c,d\n1,2,3,4\n5,6,7,8\n9,10,11,12\n';
  assert.deepEqual(rd(t, 'Range', 'A2'), [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]]);
  assert.deepEqual(rd(t, 'Range', 'B3'), [[6, 7, 8], [10, 11, 12]]);
  assert.deepEqual(rd(t, 'Range', 'B3:C3'), [[6, 7]]);
  assert.deepEqual(rd(t, 'Range', 'b2:d3'), [[2, 3, 4], [6, 7, 8]]);
  assert.deepEqual(rd(t, 'Range', fromRows([[3, 2]])), [[6, 7, 8], [10, 11, 12]]);
  assert.deepEqual(rd(t, 'Range', fromRows([[2, 1, 3, 2]])), [[1, 2], [5, 6]]);
  assert.deepEqual(rd(t, 'Range', 'A2:B100'), [[1, 2], [5, 6], [9, 10]], 'fim além dos dados é truncado');
  assert.deepEqual(rd('x\n\n1,2\n3,4\n', 'Range', 'A3'), [[1, 2], [3, 4]], 'linhas físicas, a em branco conta');
  assert.deepEqual(runtime.sizeOf((setFiles({ 'f.txt': t }), call('readmatrix', 'f.txt', 'Range', 'A9'))), [0, 0]);
  assert.deepEqual(parseRange('AA10:AB12'), { r1: 10, c1: 27, r2: 12, c2: 28 });
  assert.equal(parseRange('2A'), null);
  assert.equal(parseRange('C3:A1'), null);
});

test('readmatrix: opções sem diferenciar maiúsculas; FileType text aceito', () => {
  assert.deepEqual(rd('1;2\n', 'delimiter', ';', 'DECIMALSEPARATOR', '.', 'filetype', 'text'), [[1, 2]]);
});

test('readmatrix: arquivo grande (100000 linhas) e resultado 1x1 vira escalar', () => {
  const big = Array.from({ length: 100000 }, (_, i) => `${i},${i * 2}`).join('\n');
  setFiles({ 'f.txt': big });
  const m = call('readmatrix', 'f.txt');
  assert.deepEqual(runtime.sizeOf(m), [100000, 2]);
  assert.equal(m.re[99999 + 100000], 199998);
  setFiles({ 'f.txt': '42\n' });
  assert.equal(call('readmatrix', 'f.txt'), 42);
});

// ---- csvread / dlmread (semântica do Octave) -------------------------------------------------

test('csvread/dlmread: campos vazios, linhas curtas e texto viram 0 (Octave)', () => {
  assert.deepEqual(dlm('csvread', '1,,3\n4,5\n6,abc,7\n'), [[1, 0, 3], [4, 5, 0], [6, 0, 7]]);
  assert.deepEqual(dlm('dlmread', '1;;3\n4;5\n'), [[1, 0, 3], [4, 5, 0]]);
  assert.deepEqual(dlm('dlmread', '1,,3\n4,5\n', 'emptyvalue', -1), [[1, -1, 3], [4, 5, -1]]);
  assert.deepEqual(dlm('csvread', '1,,3\n', 'emptyvalue', NaN).map((r) => r.map(Number.isNaN)), [[false, true, false]]);
});

test('csvread/dlmread: sem cabeçalho automático; r0 e c0 são 0-based', () => {
  const t = 'a,b,c\n1,2,3\n4,5,6\n';
  assert.deepEqual(dlm('csvread', t), [[0, 0, 0], [1, 2, 3], [4, 5, 6]], 'o cabeçalho de texto vira uma linha de zeros');
  assert.deepEqual(dlm('csvread', t, 1, 0), [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(dlm('csvread', t, 1, 1), [[2, 3], [5, 6]]);
  assert.deepEqual(dlm('csvread', t, 2, 2), [[6]], 'um só elemento');
  assert.deepEqual(dlm('csvread', t, 0, 3), [], 'além das colunas');
  assert.deepEqual(dlm('dlmread', 'a;b\n1;2\n', ';', 1, 0), [[1, 2]]);
  assert.deepEqual(dlm('dlmread', '1 2 3\n4 5 6\n', ' ', 0, 1), [[2, 3], [5, 6]]);
});

test('dlmread: delimitador automático, nomes, faixa 0-based e faixa de planilha', () => {
  assert.deepEqual(dlm('dlmread', '1;2\n3;4\n'), [[1, 2], [3, 4]]);
  assert.deepEqual(dlm('dlmread', '1\t2\n3\t4\n', ''), [[1, 2], [3, 4]]);
  assert.deepEqual(dlm('dlmread', '1|2\n3|4\n', '|'), [[1, 2], [3, 4]]);
  assert.deepEqual(dlm('dlmread', '1\t2\n3\t4\n', 'tab'), [[1, 2], [3, 4]]);
  const t = '1,2,3,4\n5,6,7,8\n9,10,11,12\n';
  assert.deepEqual(dlm('dlmread', t, ',', fromRows([[1, 1, 2, 2]])), [[6, 7], [10, 11]]);
  assert.deepEqual(dlm('dlmread', t, ',', 'B2..C3'), [[6, 7], [10, 11]]);
  assert.deepEqual(dlm('csvread', t, fromRows([[0, 0, 0, 1]])), [[1, 2]]);
  assert.deepEqual(dlm('dlmread', t, fromRows([[2, 0]])), [[9, 10, 11, 12]], 'só a posição inicial, sem delimitador');
});

test('csvread: decimal é sempre ponto (use readmatrix para vírgula decimal)', () => {
  assert.deepEqual(dlm('csvread', '1.5,2.5\n'), [[1.5, 2.5]]);
  assert.deepEqual(dlm('dlmread', '1,5;2,5\n', ';'), [[0, 0]]);
});

// ---- escrita ---------------------------------------------------------------------------------

test('formatG: %.15g e %.5g do C', () => {
  const g15 = (x) => formatG(x, 15);
  for (const [x, s] of [[0.1, '0.1'], [1 / 3, '0.333333333333333'], [Math.PI, '3.14159265358979'], [100, '100'], [100000, '100000'],
    [1e-5, '1e-05'], [0.0001, '0.0001'], [1e15, '1e+15'], [999999999999999, '999999999999999'], [123456789012345678, '1.23456789012346e+17'],
    [-2.5, '-2.5'], [1e100, '1e+100'], [5e-324, '4.94065645841247e-324'], [0, '0'], [-0, '0'], [NaN, 'NaN'], [Infinity, 'Inf'],
    [-Infinity, '-Inf'], [1.5e-7, '1.5e-07'], [0.30000000000000004, '0.3'], [2 ** 52, '4.5035996273705e+15'], [2 ** 49, '562949953421312'], [1234567.125, '1234567.125']]) {
    assert.equal(g15(x), s, String(x));
  }
  assert.equal(formatG(Math.PI, 5), '3.1416');
  assert.equal(formatG(123456, 5), '1.2346e+05');
  assert.equal(formatG(12345, 5), '12345');
  assert.equal(formatG(0.000123456, 5), '0.00012346');
  assert.equal(formatG(0.00001234, 5), '1.234e-05');
  assert.equal(formatG(1e6 / 3, 5), '3.3333e+05');
  assert.equal(formatG(1, 17), '1');
  assert.equal(formatG(0.1, 17), '0.10000000000000001');
});

test('writematrix: formato, delimitadores e nomes', () => {
  const A = fromRows([[1, 2.5, -3], [0.1, 1e-5, NaN], [Infinity, -Infinity, 1e20]]);
  call('writematrix', A, 'o.csv');
  assert.equal(written()['o.csv'], '1,2.5,-3\n0.1,1e-05,NaN\nInf,-Inf,1e+20\n');
  for (const [name, d] of [['comma', ','], ['semi', ';'], ['tab', '\t'], ['space', ' '], ['bar', '|'], [';', ';'], ['\\t', '\t']]) {
    call('writematrix', fromRows([[1, 2], [3, 4]]), 'o.txt', 'Delimiter', name);
    assert.equal(written()['o.txt'], `1${d}2\n3${d}4\n`, name);
  }
  call('writematrix', 7, 'e.csv');
  assert.equal(written()['e.csv'], '7\n');
  call('writematrix', fromRows([[1], [2], [3]]), 'col.csv');
  assert.equal(written()['col.csv'], '1\n2\n3\n');
});

test('writematrix: lógico, vazio, DecimalSeparator, WriteMode', () => {
  call('writematrix', true, 'b.csv');
  assert.equal(written()['b.csv'], '1\n');
  for (const empty of [fromRows([]), call('zeros', 0, 3), call('zeros', 3, 0)]) {
    call('writematrix', empty, 'v.csv');
    assert.equal(written()['v.csv'], '');
  }
  call('writematrix', fromRows([[1.5, 2.25]]), 'br.csv', 'Delimiter', ';', 'DecimalSeparator', ',');
  assert.equal(written()['br.csv'], '1,5;2,25\n');
  call('writematrix', 1, 'ap.csv');
  call('writematrix', 2, 'ap.csv', 'WriteMode', 'append');
  assert.equal(written()['ap.csv'], '1\n2\n');
  call('writematrix', 3, 'novo.csv', 'WriteMode', 'append');
  assert.equal(written()['novo.csv'], '3\n');
});

test('csvwrite/dlmwrite: 5 algarismos por padrão, precision, offsets, newline e -append', () => {
  const A = fromRows([[Math.PI, 1e6 / 3], [2, 0.5]]);
  call('csvwrite', 'c.csv', A);
  assert.equal(written()['c.csv'], '3.1416,3.3333e+05\n2,0.5\n');
  call('csvwrite', 'c.csv', fromRows([[1, 2]]), 1, 2);
  assert.equal(written()['c.csv'], ',,,\n,,1,2\n');
  call('dlmwrite', 'd.txt', A, ';');
  assert.equal(written()['d.txt'], '3.1416;3.3333e+05\n2;0.5\n');
  call('dlmwrite', 'd.txt', A, 'delimiter', '\t', 'precision', 10);
  assert.equal(written()['d.txt'], '3.141592654\t333333.3333\n2\t0.5\n');
  call('dlmwrite', 'd.txt', A, 'precision', '%.15g');
  assert.equal(written()['d.txt'], '3.14159265358979,333333.333333333\n2,0.5\n');
  call('dlmwrite', 'd.txt', fromRows([[1, 2]]), ' ', 'newline', 'pc');
  assert.equal(written()['d.txt'], '1 2\r\n');
  call('dlmwrite', 'a.txt', fromRows([[1, 2]]));
  call('dlmwrite', 'a.txt', fromRows([[3, 4]]), '-append');
  assert.equal(written()['a.txt'], '1,2\n3,4\n');
  call('dlmwrite', 'o.txt', fromRows([[5]]), ',', 1, 1, 'precision', 3);
  assert.equal(written()['o.txt'], ',\n,5\n');
  call('dlmwrite', 'o.txt', fromRows([]));
  assert.equal(written()['o.txt'], '');
});

test('escrita: complexo, texto e tipos inválidos dão erro claro', () => {
  const Z = runtime.callFunction('complex', [1, 2])[0];
  for (const f of ['writematrix', 'csvwrite', 'dlmwrite']) {
    const args = f === 'writematrix' ? [Z, 'x.csv'] : ['x.csv', Z];
    assert.equal(errCode(() => call(f, ...args)), 'badArgument', `${f} complexo`);
    const argsT = f === 'writematrix' ? ['abc', 'x.csv'] : ['x.csv', 'abc'];
    assert.equal(errCode(() => call(f, ...argsT)), 'badArgument', `${f} texto`);
  }
  assert.match((() => { try { call('writematrix', Z, 'x.csv'); } catch (e) { return e.message; } return ''; })(), /complexos/);
  assert.equal(Object.keys(written()).length, 0, 'nada foi escrito nos erros');
});

// ---- ida e volta -----------------------------------------------------------------------------

test('ida e volta writematrix -> readmatrix', () => {
  const A = fromRows([[1, 2.5, -3.75], [0.1, 1e-5, 1e20], [123456.789, -0.000123, 42]]);
  call('writematrix', A, 'r.csv');
  setFiles(written());
  assert.deepEqual(toRows(call('readmatrix', 'r.csv')), toRows(A));
  for (const d of ['semi', 'tab', 'space', 'bar']) {
    call('writematrix', A, 'r.txt', 'Delimiter', d);
    setFiles(written());
    assert.deepEqual(toRows(call('readmatrix', 'r.txt')), toRows(A), d);
    assert.deepEqual(toRows(call('readmatrix', 'r.txt', 'Delimiter', d)), toRows(A), `${d} explícito`);
  }
  call('writematrix', A, 'br.csv', 'Delimiter', 'semi', 'DecimalSeparator', ',');
  setFiles(written());
  assert.deepEqual(toRows(call('readmatrix', 'br.csv')), toRows(A), 'estilo Excel brasileiro');
  const S = fromRows([[NaN, Infinity], [-Infinity, 0]]);
  call('writematrix', S, 's.csv');
  setFiles(written());
  assert.deepEqual(NaNs(toRows(call('readmatrix', 's.csv'))), NaNs(toRows(S)));
});

test('ida e volta com 15 algarismos: erro relativo < 1e-14; csvwrite perde precisão (5 algarismos)', () => {
  const vals = [Math.PI, Math.E, 1 / 3, Math.sqrt(2) * 1e-8, 6.02214076e23, -2 / 7];
  const A = fromRows([vals]);
  call('writematrix', A, 'p.csv');
  setFiles(written());
  const B = toRows(call('readmatrix', 'p.csv'))[0];
  vals.forEach((v, k) => assert.ok(Math.abs(B[k] - v) <= 1e-14 * Math.abs(v), `${v} -> ${B[k]}`));
  call('csvwrite', 'q.csv', A);
  setFiles(written());
  const C = toRows(call('csvread', 'q.csv'))[0];
  assert.ok(Math.abs(C[0] - Math.PI) > 1e-6 && Math.abs(C[0] - Math.PI) < 1e-4, 'csvwrite: 3.1416');
});

test('ida e volta com csvwrite/dlmwrite -> csvread/dlmread (valores curtos são exatos)', () => {
  const A = fromRows([[1, 2, 3], [4.5, 5.25, 6]]);
  call('csvwrite', 'a.csv', A);
  call('dlmwrite', 'b.txt', A, '\t');
  setFiles(written());
  assert.deepEqual(toRows(call('csvread', 'a.csv')), toRows(A));
  assert.deepEqual(toRows(call('dlmread', 'b.txt')), toRows(A));
  assert.deepEqual(toRows(call('dlmread', 'b.txt', '\t')), toRows(A));
});

// ---- erros -----------------------------------------------------------------------------------

test('erros: arquivo ausente, sem pasta, nomes inválidos', () => {
  setFiles({ 'x.csv': '1' });
  assert.equal(errCode(() => call('readmatrix', 'y.csv')), 'fileNotFound');
  let e1;
  try { call('readmatrix', 'y.csv'); } catch (e) { e1 = e; }
  assert.equal(e1.message, "Arquivo 'y.csv' não encontrado na pasta aberta. Abra a pasta que contém o arquivo (coluna Pasta).");
  assert.deepEqual(e1.params, { name: 'y.csv', noFolder: false });
  setFiles({}, null);
  let e2;
  try { call('csvread', 'y.csv'); } catch (e) { e2 = e; }
  assert.equal(e2.code, 'fileNotFound');
  assert.match(e2.message, /^Nenhuma pasta aberta/);
  assert.equal(e2.params.noFolder, true);
  setFiles({});
  for (const bad of ['', '  ', 'a/b.csv', 'a\\b.csv', '../x.csv', '..', 'x..csv', 'C:x.csv', '/etc/passwd', 'sub/']) {
    for (const f of ['readmatrix', 'csvread', 'dlmread']) assert.equal(errCode(() => call(f, bad)), 'badFileName', `${f}(${JSON.stringify(bad)})`);
    assert.equal(errCode(() => call('writematrix', 1, bad)), 'badFileName', `writematrix ${JSON.stringify(bad)}`);
    assert.equal(errCode(() => call('csvwrite', bad, 1)), 'badFileName');
    assert.equal(errCode(() => call('dlmwrite', bad, 1)), 'badFileName');
  }
  assert.equal(Object.keys(written()).length, 0);
});

test('erros: opções e argumentos inválidos', () => {
  setFiles({ 'f.txt': '1,2\n3,4\n' });
  const bads = [
    () => call('readmatrix', 5),
    () => call('readmatrix', 'f.txt', 'Delimiter'),
    () => call('readmatrix', 'f.txt', 'Foo', 1),
    () => call('readmatrix', 'f.txt', 3, 4),
    () => call('readmatrix', 'f.txt', 'Delimiter', 'abc'),
    () => call('readmatrix', 'f.txt', 'Delimiter', 5),
    () => call('readmatrix', 'f.txt', 'DecimalSeparator', ';'),
    () => call('readmatrix', 'f.txt', 'Delimiter', ',', 'DecimalSeparator', ','),
    () => call('readmatrix', 'f.txt', 'NumHeaderLines', -1),
    () => call('readmatrix', 'f.txt', 'NumHeaderLines', 1.5),
    () => call('readmatrix', 'f.txt', 'Range', 'xyz'),
    () => call('readmatrix', 'f.txt', 'Range', 5),
    () => call('readmatrix', 'f.txt', 'Range', fromRows([[0, 1]])),
    () => call('readmatrix', 'f.txt', 'EmptyValue', 'a'),
    () => call('readmatrix', 'f.txt', 'FileType', 'spreadsheet'),
    () => call('csvread', 'f.txt', -1, 0),
    () => call('csvread', 'f.txt', 1),
    () => call('csvread', 'f.txt', 1, 2, 3),
    () => call('dlmread', 'f.txt', ',', 1.5, 0),
    () => call('dlmread', 'f.txt', 'emptyvalue'),
    () => call('writematrix', 1, 'a.csv', 'Delimiter', 'xx'),
    () => call('writematrix', 1, 'a.csv', 'Delimiter', ',', 'DecimalSeparator', ','),
    () => call('writematrix', 1, 'a.csv', 'WriteMode', 'x'),
    () => call('writematrix', 1, 'a.csv', 'Bogus', 1),
    () => call('writematrix', 1, 5),
    () => call('writematrix', runtime.callFunction('tf', [1, fromRows([[1, 1]])])[0], 'a.csv'),
    () => call('csvwrite', 'a.csv', 1, 'delimiter', ';'),
    () => call('dlmwrite', 'a.csv', 1, ';', 'precision', 0),
    () => call('dlmwrite', 'a.csv', 1, ';', 'precision', '%d'),
    () => call('dlmwrite', 'a.csv', 1, ';', 'newline', 'x'),
    () => call('dlmwrite', 'a.csv', 1, ';', 'roffset', -1),
  ];
  bads.forEach((f, k) => assert.ok(['badArgument', 'typeError'].includes(errCode(f)), `caso ${k}: ${errCode(f)}`));
  assert.equal(errCode(() => runtime.callFunction('readmatrix', [])), 'tooFewInputs');
  assert.equal(errCode(() => runtime.callFunction('writematrix', [1])), 'tooFewInputs');
  assert.equal(errCode(() => runtime.callFunction('writematrix', [1, 'a.csv'], 2)), 'tooManyOutputs');
});

// ---- sessão de arquivos ----------------------------------------------------------------------

test('sessão: o que foi escrito é lido de volta, o último vence, take() esvazia', () => {
  setFiles({ 'in.csv': '1,2\n' });
  assert.equal(runtime.readTextFile('in.csv'), '1,2\n');
  runtime.writeTextFile('out.csv', 'a');
  assert.equal(runtime.readTextFile('out.csv'), 'a');
  runtime.writeTextFile('out.csv', 'b');
  assert.deepEqual(written(), { 'out.csv': 'b' });
  assert.deepEqual(written(), {});
  assert.equal(runtime.readTextFile('out.csv'), 'b', 'os arquivos da sessão continuam depois de take');
  setFiles({ 'bom.csv': '﻿9' });
  assert.equal(runtime.readTextFile('bom.csv'), '9');
  setFiles({});
  assert.equal(errCode(() => runtime.readTextFile('out.csv')), 'fileNotFound', 'setFileSession zera');
  assert.equal(errCode(() => runtime.writeTextFile('a/b', 'x')), 'badFileName');
});

test('sessão: ganchos readTextFile/writeTextFile de setSession têm prioridade', () => {
  const log = [];
  runtime.setSession({ readTextFile: (n) => (n === 'h.csv' ? '7,8\n' : undefined), writeTextFile: (n, t) => log.push([n, t]) });
  try {
    assert.deepEqual(toRows(call('readmatrix', 'h.csv')), [[7, 8]]);
    call('writematrix', 1, 'w.csv');
    assert.deepEqual(log, [['w.csv', '1\n']]);
    assert.equal(errCode(() => call('readmatrix', 'nao.csv')), 'fileNotFound');
  } finally { runtime.setSession(null); }
});

test('mensagens de fileNotFound e badFileName em en e es', () => {
  const p = { name: 'x.csv', noFolder: false };
  const ptMsg = "Arquivo 'x.csv' não encontrado na pasta aberta. Abra a pasta que contém o arquivo (coluna Pasta).";
  assert.equal(localizeError('fileNotFound', p, 'pt-BR', ptMsg), ptMsg);
  assert.match(localizeError('fileNotFound', p, 'en', ptMsg), /^File 'x\.csv' not found in the open folder/);
  assert.match(localizeError('fileNotFound', p, 'es', ptMsg), /^Archivo 'x\.csv' no encontrado en la carpeta abierta/);
  assert.match(localizeError('fileNotFound', { name: 'x.csv', noFolder: true }, 'en'), /^No folder is open/);
  assert.match(localizeError('fileNotFound', { name: 'x.csv', noFolder: true }, 'es'), /^No hay ninguna carpeta abierta/);
  assert.match(localizeError('badFileName', { name: '../x' }, 'en'), /^Invalid file name '\.\.\/x'/);
  assert.match(localizeError('badFileName', { name: '../x' }, 'es'), /^Nombre de archivo no válido/);
});

// ---- Run = Fast Run (scripts completos) ------------------------------------------------------

const SCRIPTS = {
  'escrever e ler de volta': "A = [1 2.5; 3 4];\nwritematrix(A, 'm.csv');\nB = readmatrix('m.csv');\ndisp(B)\ndisp(isequal(A, B))",
  'pasta com arquivo': "x = readmatrix('in.csv');\ndisp(size(x))\ndisp(sum(x(:)))",
  'excel brasileiro': "x = readmatrix('br.csv');\ndisp(x)\nwritematrix(x * 2, 'saida.csv', 'Delimiter', ';', 'DecimalSeparator', ',');\n",
  'csv legado': "y = csvread('in.csv', 1, 0);\ndisp(y)\ncsvwrite('z.csv', y / 3);\ndlmwrite('w.txt', y, ';', 'precision', 8);",
  'arquivo ausente': "x = readmatrix('nao.csv');\ndisp(x)",
  'nome inválido': "writematrix(1, '../x.csv');",
  'lógico': "writematrix([1 5 3] > 2, 'l.csv');",
  'escreve e depois erra': "writematrix([1 2 3], 'parcial.csv');\nerror('falhou');",
};

test('Run = Fast Run: mesmo console, mesmo erro e mesmos arquivos escritos', async () => {
  const files = { 'in.csv': 'a,b\n1,2\n3,4\n', 'br.csv': 'x;y\n1,5;2,5\n3;4\n' };
  for (const [name, src] of Object.entries(SCRIPTS)) {
    const res = {};
    for (const mode of ['debug', 'fast']) {
      setFiles(files);
      res[mode] = await runScript(src, { mode });
      res[mode].files = written();
    }
    assert.deepEqual(res.debug.text, res.fast.text, name);
    assert.deepEqual(res.debug.error && [res.debug.error.code, res.debug.error.line], res.fast.error && [res.fast.error.code, res.fast.error.line], name);
    assert.deepEqual(res.debug.files, res.fast.files, name);
  }
  setFiles(files);
  const r = await runScript(SCRIPTS['escrever e ler de volta']);
  assert.equal(r.text, '    1.0000    2.5000\n    3.0000    4.0000\n1\n', 'saída exata');
});

test('scripts: conteúdo escrito conferido (files-out do condutor) e erros com linha', async () => {
  const cfg = (files, folder = 'pasta') => ({ files, folder });
  let r = await runScript(SCRIPTS['excel brasileiro'], { files: cfg({ 'in.csv': 'a,b\n1,2\n3,4\n', 'br.csv': 'x;y\n1,5;2,5\n3;4\n' }) });
  assert.deepEqual({ ...r.filesOut }, { 'saida.csv': '3;5\n6;8\n' });
  r = await runScript(SCRIPTS['csv legado'], { files: cfg({ 'in.csv': 'a,b\n1,2\n3,4\n' }) });
  assert.deepEqual({ ...r.filesOut }, { 'z.csv': '0.33333,0.66667\n1,1.3333\n', 'w.txt': '1;2\n3;4\n' });
  r = await runScript("x = readmatrix('a.csv');", { files: cfg({}, null) });
  assert.equal(r.error.code, 'fileNotFound');
  assert.equal(r.error.line, 1);
  assert.match(r.error.message, /Nenhuma pasta aberta/);
  r = await runScript(SCRIPTS['lógico'], { files: cfg({}) });
  assert.deepEqual({ ...r.filesOut }, { 'l.csv': '0,1,1\n' }, 'lógico escreve 0/1');
  r = await runScript(SCRIPTS['escreve e depois erra'], { files: cfg({}) });
  assert.equal(r.error.code, 'userError');
  assert.deepEqual({ ...r.filesOut }, { 'parcial.csv': '1,2,3\n' }, 'o que foi escrito antes do erro vai em files-out');
  const loc = await runScript("x = readmatrix('a.csv');", { lang: 'en', files: cfg({}) });
  assert.match(loc.error.message, /^File 'a\.csv' not found/);
});

// ---- delimited.js direto ---------------------------------------------------------------------

test('parseDelimited e formatDelimited: interface do módulo', () => {
  const r = parseDelimited('h\n1;2,5\n', {});
  assert.deepEqual([r.rows, r.cols, r.delimiter, r.decimal, r.headerLines], [1, 2, ';', ',', 1]);
  assert.deepEqual(Array.from(r.data), [1, 2.5]);
  assert.equal(formatDelimited(2, 2, (i, j) => i * 2 + j + 0.5, { delimiter: ';', decimal: ',' }), '0,5;1,5\n2,5;3,5\n');
  assert.equal(formatDelimited(0, 5, () => 0), '');
});
