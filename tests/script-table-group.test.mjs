// Etapa G das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): groupsummary, join, rmmissing e fillmissing, com chaves repetidas, grupos
// vazios, ordem e políticas de ausentes. Cada script roda em Run e Fast Run, com a mesma saída; os resultados são conferidos contra
// laços escritos à mão no próprio script (referência independente).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';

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
  const msgs = {};
  for (const lang of ['pt-BR', 'en', 'es']) msgs[lang] = (await runScript(src, { lang })).error.message;
  assert.notEqual(msgs.en, msgs['pt-BR']); assert.notEqual(msgs.es, msgs['pt-BR']);
  return msgs;
}
const lines = (t) => t.trim().split('\n').map((l) => l.trim());
const T0 = "T = table([2; 1; 2; NaN; 1; 2], {'a'; 'b'; 'a'; 'c'; ''; 'a'}, [10; 20; NaN; 40; 50; 60], 'VariableNames', {'g', 's', 'x'});";

test('groupsummary: grupos em ordem crescente, NaN ignorado nos métodos, grupo de chave ausente no fim; confere com laços', async () => {
  const r = await both(`${T0}
G = groupsummary(T, 'g', {'mean', 'sum', 'max', 'nummissing'}, 'x');
disp(G.g'); disp(G.GroupCount'); disp(G.mean_x'); disp(G.sum_x'); disp(G.max_x'); disp(G.nummissing_x');
ok = true;
for i = 1:2
  v = T.x(T.g == G.g(i)); v = v(~isnan(v));
  ok = ok && abs(G.mean_x(i) - mean(v)) < 1e-12 && G.sum_x(i) == sum(v) && G.GroupCount(i) == sum(T.g == G.g(i));
end
disp(ok);
K = groupsummary(T, 'g', 'mean', 'x', 'IncludeMissingGroups', false); disp(K.g');`);
  assert.deepEqual(lines(r.text), ['1     2   NaN', '2     3     1', '35    35    40', '70    70    40', '50    60    40', '0     1     0', '1', '1     2']);
});

test('groupsummary: várias chaves (texto e número), só GroupCount sem métodos, grupo só com NaN e tabela vazia', async () => {
  const r = await both(`${T0}
H = groupsummary(T, {'s', 'g'}); disp(height(H)); disp(isequal(H.s, {'a'; 'b'; ''; 'c'})); disp(H.g'); disp(H.GroupCount'); disp(width(H));
N = table([1; 1; 2], [NaN; NaN; 3], 'VariableNames', {'g', 'x'});
M = groupsummary(N, 'g', {'mean', 'sum', 'nnz'}, 'x'); disp(M.mean_x'); disp(M.sum_x'); disp(M.nnz_x');
E = groupsummary(N(N.g > 5, :), 'g', 'mean', 'x'); disp(size(E)); disp(E.Properties.VariableNames);
P = groupsummary(table([NaN; NaN], [1; 2], 'VariableNames', {'g', 'x'}), 'g', 'sum', 'x', 'IncludeMissingGroups', false); disp(size(P));`);
  assert.deepEqual(lines(r.text), [
    '4', '1', '2     1     1   NaN', '3     1     1     1', '3',
    'NaN     3', '0     3', '0     1', '0     3', '1×3 cell', '', "{'g'}    {'GroupCount'}    {'mean_x'}", '0     3',
  ]);
});

test('join: ordem da esquerda, chave repetida à esquerda, chave composta, LeftKeys/RightKeys e nomes em conflito', async () => {
  const r = await both(`A = table([3; 1; 3], [7; 8; 9], 'VariableNames', {'id', 'v'});
B = table([1; 3], {'um'; 'tres'}, [100; 300], 'VariableNames', {'id', 'nome', 'v'});
J = join(A, B, 'Keys', 'id'); disp(isequal(J.Properties.VariableNames, {'id', 'v_left', 'nome', 'v_right'})); disp(isequal(J.nome, {'tres'; 'um'; 'tres'})); disp(J.v_right'); disp(J.v_left');
C = table({'x'; 'y'}, [1; 2], 'VariableNames', {'k', 'n'}); D = table([2; 1], {'y'; 'x'}, [5; 6], 'VariableNames', {'n', 'k', 'w'});
K = join(C, D); disp(K.w');
L = join(table([2; 1], 'VariableNames', {'a'}), table([1; 2], [10; 20], 'VariableNames', {'b', 'c'}), 'LeftKeys', 'a', 'RightKeys', 'b'); disp(L.c'); disp(width(L));`);
  assert.deepEqual(lines(r.text), ['1', '1', '300   100   300', '7     8     9', '6     5', '20    10', '2']);
});

test('join recusa chave repetida à direita e chave que falta, dizendo qual', async () => {
  const rep = await fails("J = join(table([1; 2], 'VariableNames', {'id'}), table([1; 1; 2], [5; 6; 7], 'VariableNames', {'id', 'v'}));", 'joinRepeatedKey');
  assert.match(rep.en, /\(1\)/);
  const miss = await fails("J = join(table([1; 9], 'VariableNames', {'id'}), table([1; 2], [5; 6], 'VariableNames', {'id', 'v'}));", 'joinMissingKey');
  assert.match(miss['pt-BR'], /\(9\).*linha 2/);
  await fails("J = join(table([1; 2], 'VariableNames', {'a'}), table([1; 2], 'VariableNames', {'b'}));", 'joinNoKeys');
});

test('rmmissing: vetor, matriz por linha, célula de textos, tabela, DataVariables, MinNumMissing e a 2.ª saída', async () => {
  const r = await both(`${T0}
[y, q] = rmmissing([1 NaN 3 NaN]); disp(y); disp(q');
disp(rmmissing([1 2; NaN 3; 4 NaN; 5 6]));
disp(size(rmmissing([1 2; NaN 3; NaN NaN], 'MinNumMissing', 2)));
c = rmmissing({'a'; ''; 'b'}); disp(isequal(c, {'a'; 'b'}));
R = rmmissing(T); disp(height(R)); disp(R.x');
R2 = rmmissing(T, 'DataVariables', 'x'); disp(height(R2));
[~, q] = rmmissing(T); disp(q');`);
  assert.deepEqual(lines(r.text), ['1     3', '0  1  0  1', '1     2', '5     6', '2     2', '1', '3', '10    20    60', '5', '0  0  1  1  1  0']);
});

test('fillmissing: métodos, pontas (extrap, none, número), SamplePoints, texto, tabela e a 2.ª saída', async () => {
  const r = await both(`${T0}
x = [NaN 1 NaN NaN 4 NaN];
disp(fillmissing(x, 'linear')); disp(fillmissing(x, 'previous')); disp(fillmissing(x, 'next')); disp(fillmissing(x, 'nearest'));
disp(fillmissing(x, 'constant', 0)); disp(fillmissing(x, 'linear', 'EndValues', 'none')); disp(fillmissing(x, 'previous', 'EndValues', -1));
disp(fillmissing([0; NaN; 10], 'linear', 'SamplePoints', [0; 1; 4])');
disp(fillmissing([1 NaN; NaN 4; 5 NaN], 'previous'));
c = fillmissing({'a'; ''; 'b'}, 'previous'); disp(isequal(c, {'a'; 'a'; 'b'}));
[F, q] = fillmissing(T, 'previous'); disp(F.x'); disp(isequal(F.s, {'a'; 'b'; 'a'; 'c'; 'c'; 'a'})); disp(F.g'); disp(q');
G = fillmissing(T, 'constant', 0, 'DataVariables', 'x'); disp(G.x'); disp(isnan(G.g(4)));`);
  assert.deepEqual(lines(r.text), [
    '0     1     2     3     4     5', 'NaN     1     1     1     4     4', '1     1     4     4     4   NaN', '1     1     1     4     4     4',
    '0     1     0     0     4     0', 'NaN     1     2     3     4   NaN', '-1     1     1     1     4    -1', '0    2.5000   10.0000',
    '1   NaN', '1     4', '5     4', '1', '10    20    20    40    50    60', '1', '2     1     2     2     1     2', '0  0  1  1  1  0',
    '10    20     0    40    50    60', '1',
  ]);
});

test('fillmissing recusa linear em texto e complexo, nomeando a variável', async () => {
  const m = await fails("T = table({'a'; ''}, 'VariableNames', {'nome'}); F = fillmissing(T, 'linear');", 'fillText');
  for (const lang of ['pt-BR', 'en', 'es']) assert.match(m[lang], /'nome'/);
  await fails('y = fillmissing([1+2i NaN], \'previous\');', 'fillComplex');
  await fails("T = table([1 2; 3 4], 'VariableNames', {'M'}); G = groupsummary(T, 'M');", 'groupKey');
  await fails("T = table([1; 2], {'a'; 'b'}, 'VariableNames', {'g', 's'}); G = groupsummary(T, 'g', 'mean', 's');", 'groupData');
});
