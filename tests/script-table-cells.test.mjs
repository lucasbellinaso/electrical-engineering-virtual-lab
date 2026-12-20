// Etapa B das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): células na linguagem ({...}, c{i}, c(i), c{i} = v, c(i) = []), variáveis
// de texto, célula e estrutura numa tabela, e índices por nome e por chaves (T(:, {'L','C'}), T{linhas, variáveis}). Cada script roda
// em Run e Fast Run, com a mesma saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { translate } from '../assets/js/script/translate/translate.js';
import { snapshotValue } from '../assets/js/script/exec/conductor.js';
import { localizeError } from '../assets/js/script/messages/index.js';

/** Roda nos dois modos, confere que não deu erro e que a saída é a mesma; devolve a saída e o workspace do Run. */
async function both(src) {
  const d = await runScript(src, { mode: 'debug' }), f = await runScript(src, { mode: 'fast' });
  assert.equal(d.error, null, `Run: ${JSON.stringify(d.error)}`);
  assert.equal(f.error, null, `Fast Run: ${JSON.stringify(f.error)}`);
  assert.equal(f.text, d.text, 'a mesma saída nos dois modos');
  return d;
}
async function fails(src, code) {
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode });
    assert.equal(r.error?.code, code, `${mode}: ${src} -> ${JSON.stringify(r.error)}`);
  }
}
const lines = (t) => t.trim().split('\n').map((l) => l.trim());

test('células: literal, leitura e escrita por chaves, crescimento com end, subconjunto e remoção por parênteses', async () => {
  const r = await both(`c = {1, 'abc'; [1 2 3], {}};
disp(c{2,1}); disp(c{1,2}); disp(size(c));
c{3,2} = 7; disp(size(c)); disp(isempty(c{3,1}));
x = {}; x{end+1} = 3; x{end+1} = 'q'; disp(numel(x)); disp(x{end});
d = c(:, 2); disp(class(d)); disp(size(d));
c(1, :) = []; disp(size(c));
c(2) = {'novo'}; disp(c{2});
y = c'; disp(size(y));
z = [x, {9}]; disp(size(z)); w = [x; {1, 2}]; disp(size(w));`);
  assert.deepEqual(lines(r.text), ['1     2     3', 'abc', '2     2', '3     2', '1', '2', 'q', 'cell', '3     1', '2     2', 'novo', '2     2', '1     3', '2     2']);
});

test('células dentro de estruturas e estruturas dentro de células, com campos aninhados', async () => {
  const r = await both(`s.c = {1, 2}; s.c{3} = 5; disp(s.c{3});
c = {struct('a', struct('b', 4))}; c{1}.a.b = 6; disp(c{1}.a.b);
c{2}(3) = 9; disp(c{2});
k = {[1 2; 3 4]}; disp(k{1}(2, 1));`);
  assert.deepEqual(lines(r.text), ['5', '6', '0     0     9', '3']);
});

test('funções de células, strcmp e ismember com textos, isequal e a exibição', async () => {
  const r = await both(`nomes = {'a'; 'bb'; 'a'};
disp(strcmp(nomes, 'a')'); disp(strcmpi({'A', 'b'}, {'a', 'B'})); disp(strncmp(nomes, 'b', 1)');
[ok, loc] = ismember('bb', nomes); disp(ok); disp(loc);
[t2, l2] = ismember({'a', 'z'}, nomes); disp(t2); disp(l2);
disp(iscell(nomes)); disp(iscellstr(nomes)); disp(iscellstr({1, 'a'}));
disp(cell2mat({1 2; 3 4})); disp(size(cell(2, 3))); n = num2cell([1 2]); disp(class(n)); disp(n{2});
disp(isequal({1, 'a'}, {1, 'a'})); disp(isequal({1, 'a'}, {1, 'b'})); disp(class(nomes));
c = {1, 'abc'; [1 2 3], {}}; disp(c);
e = {}; disp(e);`);
  const out = lines(r.text);
  assert.deepEqual(out.slice(0, 15), ['1  0  1', '1  1', '0  1  0', '1', '2', '1  0', '1     0', '1', '1', '0', '1     2', '3     4', '2     3', 'cell', '2']);
  assert.ok(r.text.includes("{[1]}        {'abc'}") && r.text.includes('{[1 2 3]}    {0×0 cell}'), r.text);
  assert.ok(r.text.includes('0×0 cell'));
});

test('erros das chaves e das células, com mensagem nos três idiomas', async () => {
  await fails('x = [1 2]; y = x{1};', 'braceNotCell');
  await fails('c = {1, 2}; y = c{:};', 'cellMultiple');
  await fails('c = {1, 2}; c(1) = 5;', 'cellAssign');
  await fails('c = {1}; d = [c, 2];', 'cellConcat');
  assert.deepEqual(translate('y = sin{1};', { mode: 'debug' }).errors.map((e) => e.code), ['braceOnFunction']);
  await fails('T = table([1;2]); T{1, 1} = 3;', 'tableBraceAssign');
  await fails('T = table([1;2]); T(1, 1) = 3;', 'tableIndexAssign');
  for (const code of ['braceNotCell', 'cellMultiple', 'cellAssign', 'cellConcat', 'tableBraceAssign', 'tableIndexAssign', 'braceOnFunction']) {
    for (const lang of ['en', 'es']) assert.ok(!localizeError(code, { type: 'x', n: 2, name: 'f' }, lang, 'x').startsWith('x'), `${code} ${lang}`);
  }
});

test('tabela com texto, célula e estrutura: filtro por texto, índices por nome e por chaves, registro de uma linha', async () => {
  const r = await both(`Nome = {'mosfet'; 'igbt'; 'sic'};
L = [1; 2; 3]*1e-3;
Forma = {[1 2]; 5; 'x'};
S(1).k = 1; S(2).k = 2; S(3).k = 3;
T = table(Nome, L, Forma, S);
A = T(strcmp(T.Nome, 'igbt'), :); disp(A.L); disp(A.Nome{1}); disp(height(A));
B = T(:, {'L', 'Nome'}); disp(B.Properties.VariableNames);
x = T{2:3, 'L'}; disp(x');
m = T{1, 'Forma'}; disp(class(m)); disp(m{1});
r = T(3, :).S; disp(r.k);
v = [T; T]; disp(height(v)); disp(v.S(6).k); disp(v.Nome{4});
w = T{:, {'L', 'L'}}; disp(size(w));
C = T(2, 'S'); disp(C.S.k);
Z = T(strcmp(T.Nome, 'nenhum'), :); disp(size(Z)); disp(Z.Properties.VariableNames);
T.Nota = {'a'; 'b'; 'c'}; disp(width(T)); disp(T.Nota{3});`);
  const out = lines(r.text);
  assert.equal(out[0], '0.0020'); assert.equal(out[1], 'igbt'); assert.equal(out[2], '1');
  assert.ok(r.text.includes("{'L'}    {'Nome'}"));
  assert.ok(r.text.includes('0.0020    0.0030'));
  assert.ok(r.text.includes('0     4'), 'zero linhas, o mesmo esquema');
  assert.ok(out.includes('mosfet') && out.includes('6') && out.at(-1) === 'c' && out.at(-2) === '5');
});

test('variável multicoluna e célula com matrizes de tamanhos diferentes por linha', async () => {
  const r = await both(`X = [1 2; 3 4; 5 6];
M = {[1 2]; [3 4 5]; zeros(2)};
T = table(X, M);
disp(T{2, 'X'}); disp(size(T.X)); disp(size(T.M{3})); disp(numel(T.M{2}));
U = T([3 1], :); disp(U.X(1, :)); disp(size(U.M{1}));
disp(isequal(T{1, 'X'}, T.M{1}));`);
  assert.deepEqual(lines(r.text), ['3     4', '3     2', '2     2', '3', '5     6', '2     2', '1']);
});

test('estruturas 1×N numa tabela: orientação pública, campos aninhados e empilhamento que confere os campos', async () => {
  const r = await both(`P(1).a.b = 1; P(2).a.b = 2;
T = table([10; 20], P, 'VariableNames', {'id', 'P'});
disp(size(T.P)); disp(T.P(2).a.b); disp(T(2, :).P.a.b);
U = [T; T(1, :)]; disp(height(U)); disp(U.P(3).a.b);`);
  assert.deepEqual(lines(r.text), ['1     2', '2', '2', '3', '1']);
  await fails("P(1).a = 1; Q(1).b = 2; T = [table(P); table(Q, 'VariableNames', {'P'})];", 'tableSchema');
  await fails("T = table({1; 2}); U = [T; table([1; 2], 'VariableNames', {'Var1'})];", 'tableSchema');
});

test('o parfor recusa células; o Workspace guarda a célula posição a posição', () => {
  for (const src of ['c = {1, 2}; y = zeros(1, 2);\nparfor i = 1:2\n  y(i) = c{i};\nend', 'y = zeros(1, 2);\nparfor i = 1:2\n  c = {i}; y(i) = 1;\nend']) {
    assert.deepEqual(translate(src, { mode: 'fast', validate: true }).errors?.map((e) => e.code), ['parforUnsupported'], src);
  }
  const c = { type: 'cell', rows: 1, cols: 2, items: [{ type: 'matrix', rows: 1, cols: 2, re: Float64Array.of(1, 2), im: null, logical: false, dims: null, owner: null }, 'a'] };
  const s = snapshotValue(c);
  assert.equal(s.type, 'cell'); assert.equal(s.items[1], 'a'); assert.notEqual(s.items[0].re, c.items[0].re, 'cópia das matrizes');
  assert.equal(snapshotValue({ type: 'cell', rows: 1, cols: 1, items: [() => 1] }), null, 'uma função dentro deixa a célula de fora');
});

// Regressões da revisão da PR #558.
test('num2cell de texto com caractere fora do plano básico: a célula tem o tamanho do texto (como size)', async () => {
  const r = await both("s = 'A😀'; c = num2cell(s); disp(size(s)); disp(size(c)); disp(c{1}); disp(numel(c));");
  assert.deepEqual(lines(r.text), ['1     3', '1     3', 'A', '3']);
});

test('concatenação vertical e horizontal de células vazias com largura/altura em comum soma as dimensões', async () => {
  const r = await both(`disp(size([cell(2, 0); cell(3, 0)])); disp(size([cell(0, 2), cell(0, 3)]));
disp(size([cell(0, 3); cell(0, 3)])); disp(size([{}; cell(2, 0)])); disp(size([cell(2, 1); {1; 2}]));`);
  assert.deepEqual(lines(r.text), ['5     0', '0     5', '0     3', '2     0', '4     1']);
  await fails('x = [cell(2, 0); cell(3, 1)];', 'concatMismatch');
});

test('cell2mat com 200 mil elementos numa linha ou numa coluna não estoura a pilha (abaixo do teto de 10 milhões)', async () => {
  const r = await both(`c = num2cell(1:200000); A = cell2mat(c); disp(size(A)); disp(sum(A) == 200000 * 200001 / 2);
B = cell2mat(c'); disp(size(B)); disp(B(end));
D = cell2mat(num2cell(reshape(1:200000, 400, 500))); disp(size(D)); disp(D(400, 500));`);
  assert.deepEqual(lines(r.text), ['1   200000', '1', '200000        1', '200000', '400   500', '200000']);
});
