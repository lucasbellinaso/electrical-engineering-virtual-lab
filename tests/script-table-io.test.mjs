// Etapa C das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): readtable e writetable (texto delimitado da pasta aberta, tipos por
// coluna, ida e volta sem perda), table2struct e struct2table (registros), com recusa explícita das colunas que não cabem num
// arquivo de texto. Cada script roda em Run e Fast Run, com a mesma saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { translate } from '../assets/js/script/translate/translate.js';

const folder = (files = {}) => ({ files: { ...files }, folder: 'pasta' });

/** Roda nos dois modos com os arquivos dados, confere que não deu erro e que saída e arquivos gravados são os mesmos. */
async function both(src, files) {
  const d = await runScript(src, { mode: 'debug', files: folder(files) });
  const f = await runScript(src, { mode: 'fast', files: folder(files) });
  assert.equal(d.error, null, `Run: ${JSON.stringify(d.error)}`);
  assert.equal(f.error, null, `Fast Run: ${JSON.stringify(f.error)}`);
  assert.equal(f.text, d.text, 'a mesma saída nos dois modos');
  assert.deepEqual({ ...f.filesOut }, { ...d.filesOut }, 'os mesmos arquivos gravados');
  return d;
}
/** Os dois modos param com `code`; devolve as mensagens em pt-BR, en e es (do Run). */
async function fails(src, code, files) {
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode, files: folder(files) });
    assert.equal(r.error?.code, code, `${mode}: ${src} -> ${JSON.stringify(r.error)}`);
  }
  const msgs = {};
  for (const lang of ['pt-BR', 'en', 'es']) msgs[lang] = (await runScript(src, { lang, files: folder(files) })).error.message;
  return msgs;
}
const lines = (t) => t.trim().split('\n').map((l) => l.trim());

const ENSAIOS = 'Nome,L (mH),ok,Nota\nboost,1.5,true,"diz ""oi"""\n"buck, síncrono",2,false,\n"123",NaN,true,x\n';

test('readtable: nomes válidos com o cabeçalho original nas descrições, tipo por coluna, aspas e escapes', async () => {
  const r = await both(`T = readtable('ensaios.csv');
disp(T.Properties.VariableNames); disp(T.Properties.VariableDescriptions{2});
disp(class(T.Nome)); disp(class(T.L_mH_)); disp(class(T.ok)); disp(class(T.Nota));
disp(T.Nome{2}); disp(T.Nome{3}); disp(T.Nota{1}); disp(isempty(T.Nota{2}));
disp(T.L_mH_'); disp(T.ok'); disp(size(T));`, { 'ensaios.csv': ENSAIOS });
  assert.deepEqual(lines(r.text), [
    '1×4 cell', '', "{'Nome'}    {'L_mH_'}    {'ok'}    {'Nota'}", 'L (mH)', 'cell', 'double', 'logical', 'cell',
    'buck, síncrono', '123', 'diz "oi"', '1', '1.5000    2.0000       NaN', '1  0  1', '3     4',
  ]);
});

test('readtable: ausente vira NaN em números e texto vazio em texto; TreatAsMissing; preserve mantém o cabeçalho', async () => {
  const r = await both(`T = readtable('m.csv'); disp(T.v'); disp(class(T.s)); disp(isempty(T.s{2}));
U = readtable('m.csv', 'TreatAsMissing', {'-'}); disp(U.w_e');
W = readtable('m.csv', 'ReadVariableNames', false); disp(W.Properties.VariableNames); disp(size(W));`,
  { 'm.csv': 'v,s,w e\n1,a,-\n,,2\n0,c,3\n' });
  assert.deepEqual(lines(r.text), [
    '1   NaN     0', 'cell', '1', 'NaN     2     3', '1×3 cell', '', "{'Var1'}    {'Var2'}    {'Var3'}", '4     3',
  ]);
  const p = await both("V = readtable('p.csv', 'VariableNamingRule', 'preserve'); disp(V.Properties.VariableNames);", { 'p.csv': 'Vin,Iout\n1,2\n' });
  assert.deepEqual(lines(p.text), ['1×2 cell', '', "{'Vin'}    {'Iout'}"]);
  const m = await fails("V = readtable('m.csv', 'VariableNamingRule', 'preserve');", 'tableHeaderName', { 'm.csv': 'v,s,w e\n1,a,-\n' });
  for (const lang of ['pt-BR', 'en', 'es']) assert.match(m[lang], /'w e'/, lang);
});

test('readtable e writetable: arquivo brasileiro com ; e vírgula decimal, nos dois sentidos', async () => {
  const r = await both(`T = readtable('br.csv'); disp(T.a'); disp(T.b');
writetable(T, 'saida.csv', 'Delimiter', ';', 'DecimalSeparator', ',');`, { 'br.csv': 'a;b\n1,5;2\n3;4,25\n' });
  assert.deepEqual(lines(r.text), ['1.5000    3.0000', '2.0000    4.2500']);
  assert.equal(r.filesOut['saida.csv'], 'a;b\n1,5;2\n3;4,25\n');
});

test('writetable -> readtable: ida e volta sem perda (números exatos, Inf, NaN, lógicos, texto com vírgula e aspas)', async () => {
  const r = await both(`n = [pi; 1e-17; -Inf; NaN; 0]; ok = [true; false; true; true; false];
s = {'a,b'; 'diz "x"'; ''; '123'; 'true'};
T = table(n, ok, s);
writetable(T, 'rt.csv'); U = readtable('rt.csv');
disp(isequal(U.n(1:3), T.n(1:3))); disp(isnan(U.n(4))); disp(U.n(5) == 0);
disp(class(U.ok)); disp(isequal(U.ok, T.ok)); disp(class(U.s)); disp(isequal(U.s, T.s));
disp(isequal(U.Properties.VariableNames, T.Properties.VariableNames));`);
  assert.deepEqual(lines(r.text), ['1', '1', '1', 'logical', '1', 'cell', '1', '1']);
  assert.match(r.filesOut['rt.csv'], /^n,ok,s\n3\.141592653589793,true,"a,b"\n/);
});

test('writetable: variável com várias colunas vira nome_1, nome_2; sem nomes com WriteVariableNames false', async () => {
  const r = await both(`T = table([1 2; 3 4], [5; 6], 'VariableNames', {'x', 'y'});
writetable(T, 'a.csv'); writetable(T, 'b.csv', 'WriteVariableNames', false);`);
  assert.equal(r.filesOut['a.csv'], 'x_1,x_2,y\n1,2,5\n3,4,6\n');
  assert.equal(r.filesOut['b.csv'], '1,2,5\n3,4,6\n');
});

test('writetable recusa estrutura, complexo e célula que não é texto, nomeando a variável', async () => {
  const cases = [["table(struct('a', {1, 2}), 'VariableNames', {'reg'})", 'reg'], ["table([1+2i; 3], 'VariableNames', {'z'})", 'z'],
    ["table({1; 'a'}, 'VariableNames', {'misto'})", 'misto']];
  for (const [t, name] of cases) {
    const m = await fails(`T = ${t}; writetable(T, 'x.csv');`, 'tableWriteColumn');
    for (const lang of ['pt-BR', 'en', 'es']) assert.match(m[lang], new RegExp(`'${name}'`), lang);
    assert.notEqual(m.en, m['pt-BR']); assert.notEqual(m.es, m['pt-BR']);
  }
});

test('readtable: aspas não fechadas e arquivo ausente dão erro claro', async () => {
  const m = await fails("T = readtable('q.csv');", 'csvQuote', { 'q.csv': 'a,b\n"x,1\n' });
  assert.notEqual(m.en, m['pt-BR']); assert.notEqual(m.es, m['pt-BR']);
  const d = await runScript("T = readtable('nada.csv');", { files: folder() });
  assert.ok(d.error);
});

test('table2struct e struct2table: registros na ida e na volta, ToScalar e AsArray', async () => {
  const r = await both(`T = table([1; 2], {'a'; 'b'}, [true; false], 'VariableNames', {'L', 'nome', 'ok'});
S = table2struct(T); disp(size(S)); disp(S(2).nome); disp(class(S(1).ok));
U = struct2table(S); disp(isequal(U.L, T.L)); disp(isequal(U.nome, T.nome)); disp(class(U.ok)); disp(isequal(U.ok, T.ok));
Z = table2struct(T, 'ToScalar', true); disp(size(Z)); disp(Z.L');
V = struct2table(struct('L', [1; 2; 3], 'C', [4; 5; 6])); disp(size(V));
W = struct2table(struct('L', [1 2 3], 'nome', 'x'), 'AsArray', true); disp(size(W)); disp(size(W.L)); disp(W.nome{1});`);
  assert.deepEqual(lines(r.text), ['1     2', 'b', 'logical', '1', '1', 'logical', '1', '1     1', '1     2', '3     2', '1     2', '1     3', 'x']);
});

test('o tradutor lista os nomes literais de readtable (leitura) e writetable (escrita)', () => {
  const t = translate("T = readtable('e.csv'); writetable(T, 's.csv');", { mode: 'fast', name: 'x' });
  assert.deepEqual({ ...t.files }, { read: ['e.csv'], write: ['s.csv'], dynamic: false });
});

// Revisão da #560: NaN numa tabela de uma coluna (e linhas inteiras de NaN) voltam da ida e volta; coluna única com vírgula decimal
// não vira duas colunas; muitos cabeçalhos iguais e longos dão nomes válidos e únicos, sem laço infinito.
test('ida e volta com NaN: coluna única, linha inteira de NaN e texto vazio numa coluna única', async () => {
  const r = await both(`T = table([1; NaN; 3], 'VariableNames', {'x'}); writetable(T, 'a.csv'); U = readtable('a.csv');
disp(size(U)); disp(isequal(isnan(U.x), isnan(T.x))); disp(U.x(~isnan(U.x))');
V = table([NaN; 2; NaN], [NaN; 5; NaN], 'VariableNames', {'p', 'q'}); writetable(V, 'b.csv'); W = readtable('b.csv');
disp(size(W)); disp(sum(isnan(W.p))); disp(sum(isnan(W.q)));
S = table({'a'; ''; 'c'}, 'VariableNames', {'s'}); writetable(S, 'c.csv'); R = readtable('c.csv');
disp(size(R)); disp(isequal(R.s, S.s));
N = table([NaN; NaN], 'VariableNames', {'z'}); writetable(N, 'd.csv'); M = readtable('d.csv'); disp(size(M)); disp(class(M.z));`);
  assert.deepEqual(lines(r.text), ['3     1', '1', '1     3', '3     2', '2', '2', '3     1', '1', '2     1', 'double']);
  assert.equal(r.filesOut['a.csv'], 'x\n1\nNaN\n3\n');
});

test('coluna única com vírgula decimal (formato brasileiro) é lida como uma coluna de números', async () => {
  const r = await both("T = readtable('b.csv'); disp(size(T)); disp(T.x'); U = readtable('c.csv'); disp(size(U)); disp(U.v(1) == -0.5); disp(U.v(2) == 1000);", {
    'b.csv': 'x\n1,25\n2,75\n', 'c.csv': 'v\n-0,5\n1e3\n',
  });
  assert.deepEqual(lines(r.text), ['2     1', '1.2500    2.7500', '2     1', '1', '1']);
});

test('muitos cabeçalhos iguais de 63 caracteres: nomes válidos, únicos e com até 63 caracteres', async () => {
  const h = 'A'.repeat(63);
  const csv = `${Array.from({ length: 1200 }, () => h).join(',')}\n${Array.from({ length: 1200 }, (_, i) => i).join(',')}\n`;
  for (const mode of ['debug', 'fast']) {
    const r = await runScript("T = readtable('m.csv');", { mode, files: folder({ 'm.csv': csv }) });
    assert.equal(r.error, null, JSON.stringify(r.error));
    const names = r.env.T.names;
    assert.equal(names.length, 1200);
    assert.equal(new Set(names).size, 1200);
    assert.ok(names.every((n) => n.length <= 63 && /^[A-Za-z]\w*$/.test(n)));
    assert.equal(names[0], h); assert.equal(names[100], `${'A'.repeat(59)}_100`); assert.equal(names[1199], `${'A'.repeat(58)}_1199`);
  }
});
