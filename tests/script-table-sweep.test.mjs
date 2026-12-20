// Etapa D das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): combinations (produto cartesiano conferido contra laços aninhados, fatores
// vazios, produto grande demais recusado antes de alocar), sortrows, head, tail e summary. Cada script roda em Run e Fast Run,
// com a mesma saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { lookup } from '../assets/js/script/runtime/registry.js';
import { limits } from '../assets/js/script/runtime/value.js';

async function both(src) {
  const d = await runScript(src, { mode: 'debug' }), f = await runScript(src, { mode: 'fast' });
  assert.equal(d.error, null, `Run: ${JSON.stringify(d.error)}`);
  assert.equal(f.error, null, `Fast Run: ${JSON.stringify(f.error)}`);
  assert.equal(f.text, d.text, 'a mesma saída nos dois modos');
  return d;
}
/** Os dois modos param com `code`; devolve as mensagens em pt-BR, en e es (do Run). */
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

test('combinations: as 500 linhas conferem com três laços aninhados (o último fator varia mais rápido)', async () => {
  const r = await both(`L = (1:10)*1e-3; C = (1:5)*100e-6; fsw = (10:10:100)*1e3;
Casos = combinations(L, C, fsw);
disp(size(Casos)); disp(isequal(Casos.Properties.VariableNames, {'L', 'C', 'fsw'}));
R = zeros(500, 3); k = 0;
for a = 1:numel(L)
  for b = 1:numel(C)
    for c = 1:numel(fsw)
      k = k + 1; R(k, :) = [L(a) C(b) fsw(c)];
    end
  end
end
disp(isequal(Casos{:, :}, R)); disp(Casos{11, :} == [L(1) C(2) fsw(1)]);
K = combinations(L', C); disp(size(K));`);
  assert.deepEqual(lines(r.text), ['500     3', '1', '1', '1  1  1', '50     2']);
});

test('combinations: repetições ficam, fator vazio dá zero linhas com o esquema, expressões viram Var1...', async () => {
  const r = await both(`A = combinations([1 1 2], [true false]); disp(height(A)); disp(A.Var1'); disp(class(A.Var2));
x = [1 2]; E = combinations(x, zeros(1, 0), {'a', 'b'}); disp(size(E)); disp(isequal(E.Properties.VariableNames, {'x', 'Var2', 'Var3'}));
disp(class(E.Var3));`);
  assert.deepEqual(lines(r.text), ['6', '1     1     1     1     2     2', 'logical', '0     3', '1', 'cell']);
});

test('combinations: células, arrays de estruturas e tabelas como fatores, com table2struct de uma linha', async () => {
  const r = await both(`S(1).Ron = 0.05; S(2).Ron = 0.1;
P = table([1; 2], {'x'; 'y'}, 'VariableNames', {'id', 'tag'});
fsw = [20 40 80]*1e3; Nome = {'a', 'b'};
T = combinations(S, fsw, P, Nome); disp(size(T)); disp(isequal(T.Properties.VariableNames, {'S', 'fsw', 'id', 'tag', 'Nome'}));
disp(T.S(13).Ron); disp(T.tag{2}); disp(T.Nome{3}); disp(class(T.S));
p = table2struct(T(9, :)); disp(p.fsw); disp(p.id); disp(p.Nome);`);
  assert.deepEqual(lines(r.text), ['24     5', '1', '0.1000', 'x', 'a', 'struct', '80000', '1', 'a']);
});

test('combinations recusa produto grande demais antes de alocar, fator que não é vetor e nome repetido', async () => {
  const big = await fails('C = combinations(1:1e4, 1:1e4, 1:100);', 'combinationsTooLarge');
  assert.match(big['pt-BR'], /10000×10000×100/); assert.match(big.en, /10000000000/);
  // abaixo do limite em linhas, acima no custo de todas as variáveis
  const n = Math.ceil(limits.maxElements / 2) + 1;
  await fails(`C = combinations(1:${n}, 1, 1);`, 'combinationsTooLarge');
  await fails('C = combinations([1 2; 3 4]);', 'combinationsFactor');
  const dup = await fails("x = [1 2]; C = combinations(x, table([1; 2], 'VariableNames', {'x'}));", 'tableRepeatedName');
  for (const lang of ['pt-BR', 'en', 'es']) assert.match(dup[lang], /'x'/);
});

test('sortrows: tabela por nome, várias chaves e direções, número negativo, NaN, estabilidade e a ordem como 2.ª saída', async () => {
  const r = await both(`T = table([3; 1; 2; 1], {'c'; 'a'; 'b'; 'z'}, [NaN; 5; 2; 7], [true; false; true; false], 'VariableNames', {'k', 's', 'v', 'ok'});
[B, i] = sortrows(T, 'k'); disp(isequal(B.s', {'a', 'z', 'b', 'c'})); disp(i');
B = sortrows(T, 'v'); disp(B.v');
B = sortrows(T, 'v', 'descend'); disp(B.v');
B = sortrows(T, 'v', 'MissingPlacement', 'first'); disp(B.v');
B = sortrows(T, {'k', 's'}, {'ascend', 'descend'}); disp(isequal(B.s', {'z', 'a', 'b', 'c'}));
B = sortrows(T, -3); disp(B.v');
B = sortrows(T, 's', 'descend'); disp(isequal(B.s', {'z', 'c', 'b', 'a'}));
B = sortrows(T, {'ok', 'k'}); disp(B.k');
B = sortrows(T); disp(isequal(B.s', {'a', 'z', 'b', 'c'}));`);
  assert.deepEqual(lines(r.text), [
    '1', '2     4     3     1', '2     5     7   NaN', 'NaN     7     5     2', 'NaN     2     5     7', '1',
    'NaN     7     5     2', '1', '1     1     2     3', '1',
  ]);
});

test('sortrows: matrizes (colunas com sinal, complexos por módulo) e células de texto; head e tail', async () => {
  const r = await both(`disp(sortrows([3 1; 1 2; 2 0; 1 1]));
disp(sortrows([3 1; 1 2; 2 0], -2));
z = sortrows([3i; -1; 2]); disp(abs(z'));
c = sortrows({'b'; 'a'; 'c'}, 1, 'descend'); disp(isequal(c, {'c'; 'b'; 'a'}));
disp(head((1:10)', 3)'); disp(tail((1:10)', 2)'); disp(size(head(zeros(3, 2), 8)));
T = table((1:12)', 'VariableNames', {'n'}); disp(head(T).n'); disp(tail(T, 3).n'); disp(height(head(T, 0)));`);
  assert.deepEqual(lines(r.text), [
    '1     1', '1     2', '2     0', '3     1', '1     2', '3     1', '2     0', '1     2     3', '1', '1     2     3', '9    10', '3     2',
    '1     2     3     4     5     6     7     8', '10    11    12', '0',
  ]);
});

test('sortrows recusa variável de estrutura ou célula que não é texto, nomeando-a', async () => {
  const m = await fails("T = table({1; 'a'}, 'VariableNames', {'misto'}); B = sortrows(T, 'misto');", 'sortKey');
  for (const lang of ['pt-BR', 'en', 'es']) assert.match(m[lang], /'misto'/);
  await fails("S(1).a = 1; S(2).a = 2; T = table(S); B = sortrows(T);", 'sortKey');
});

test('summary: imprime o resumo sem saída e devolve a estrutura com saída', async () => {
  const r = await both(`T = table([1; 2; NaN; 4], {'a'; ''; 'b'; 'c'}, [true; false; true; true], 'VariableNames', {'x', 's', 'ok'});
summary(T)
s = summary(T); disp(s.x.Min); disp(s.x.Median); disp(s.x.Max); disp(s.x.NumMissing); disp(s.s.NumMissing); disp(s.ok.True); disp(s.ok.Type);`);
  const out = lines(r.text);
  assert.deepEqual(out.slice(0, 3), ['4×3 table', '', 'x: 4×1 double']);
  assert.ok(out.includes('NumMissing  1'));
  assert.ok(out.includes('ok: 4×1 logical'));
  assert.deepEqual(out.slice(-7), ['1', '2', '4', '1', '1', '3', 'logical']);
});

test('combinations e table recebem os nomes das variáveis pelo registro (nameHints)', () => {
  assert.equal(lookup('combinations').nameHints, true);
  assert.equal(lookup('table').nameHints, true);
});

// Regressões da revisão da PR #561.
test('summary: a mediana de dois valores centrais enormes não estoura (1e308 e 1e308 dão 1e308)', async () => {
  const r = await both(`T = table([1e308; 1e308], 'VariableNames', {'x'}); s = summary(T); disp(s.x.Median == 1e308);
U = table([-1e308; -1e308; 1e308; 1e308], 'VariableNames', {'y'}); t = summary(U); disp(t.y.Median); disp(isfinite(t.y.Median));
V = table([1; 2; 3; 4], 'VariableNames', {'z'}); u = summary(V); disp(u.z.Median);`);
  assert.deepEqual(lines(r.text), ['1', '0', '1', '2.5000']);
});

/** Os dois modos param com o código; o detalhe de badArgument é o texto da própria função, sem tradução por idioma. */
async function failsBad(src, code) {
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode });
    assert.equal(r.error?.code, code, `${mode}: ${src} -> ${JSON.stringify(r.error)}`);
  }
}

test('sortrows: índice de variável complexo e direção inexistente (como "constructor") dão erro', async () => {
  await failsBad("T = table([2; 1], [4; 3], 'VariableNames', {'a', 'b'}); B = sortrows(T, 1+2i);", 'badArgument');
  await failsBad("T = table([2; 1], [4; 3], 'VariableNames', {'a', 'b'}); B = sortrows(T, [1 2i]);", 'badArgument');
  for (const dir of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    await failsBad(`A = [2 1; 1 2]; B = sortrows(A, 1, '${dir}');`, 'badArgument');
    await failsBad(`T = table([2; 1], 'VariableNames', {'a'}); B = sortrows(T, 'a', '${dir}');`, 'badArgument');
    // Sem variáveis, um texto que não é direção não vira direção: continua sendo recusado (como colunas inexistentes).
    assert.ok((await runScript(`A = [2 1; 1 2]; B = sortrows(A, '${dir}');`, { mode: 'debug' })).error, dir);
  }
  const r = await both("A = [2 1; 1 2]; disp(sortrows(A, 1, 'DESCEND')); disp(sortrows(A, 'ascend'));");
  assert.deepEqual(lines(r.text), ['2     1', '1     2', '1     2', '2     1']);
});
