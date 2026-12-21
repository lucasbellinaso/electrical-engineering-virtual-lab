// Etapa H das tabelas (docs/PROPOSTA-SCRIPTS-TABLE.md): timetable, retime e synchronize. Alinha duas bases conhecidas e confere o
// erro contra a solução analítica (o limite h²/8·max|f''| da interpolação linear), inclusive perto de degraus: com o degrau marcado
// por um instante repetido ('RepeatedTimes', 'step') a interpolação não o atravessa e o erro é zero; um comando discreto com
// 'previous' (retenção de ordem zero) é exato. Políticas declaradas: sem interpolar nem extrapolar por padrão, tempos repetidos são
// erro até que se diga o que fazer. Cada script roda em Run e Fast Run, com a mesma saída.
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

test('timetable: construção por tempos, SampleRate, TimeStep, RowTimes e a partir de uma tabela; seleção mantém o tipo', async () => {
  const r = await both(`A = timetable((0:0.5:1)', [1; 2; 3]); disp(A.Properties.VariableNames); disp(istimetable(A)); disp(istable(A));
B = timetable([4; 5; 6], 'SampleRate', 10, 'StartTime', 1); disp(B.Time');
C = timetable([4; 5], [7; 8], 'TimeStep', 0.25, 'VariableNames', {'a', 'b'}); disp(C.Time'); disp(C.b');
D = table2timetable(table([3; 1], [9; 8], 'VariableNames', {'x', 'tempo'}), 'RowTimes', 'tempo'); disp(D.Properties.VariableNames); disp(D.tempo');
E = A(A.Var1 > 1, :); disp(istimetable(E)); disp(istimetable(A(:, 2))); disp(istimetable(timetable2table(A)));
F = sortrows(D); disp(F.tempo'); disp(istimetable([A; A]));`);
  assert.deepEqual(lines(r.text), [
    '1×2 cell', '', "{'Time'}    {'Var1'}", '1', '1', '1.0000    1.1000    1.2000', '0    0.2500', '7     8', '1×2 cell', '', "{'tempo'}    {'x'}", '9     8',
    '1', '0', '0', '8     9', '1',
  ]);
});

test('synchronize de duas bases conhecidas: erro contra a solução analítica dentro de h²/8·max|f\'\'|', async () => {
  const r = await both(`t1 = (0:0.01:1)'; t2 = (0:0.013:1)';
A = timetable(t1, sin(2*pi*t1), 'VariableNames', {'s'}); B = timetable(t2, cos(2*pi*t2), 'VariableNames', {'c'});
S = synchronize(A, B, 'union', 'linear');
es = max(abs(S.s - sin(2*pi*S.Time))); ec = max(abs(S.c(S.Time <= t2(end)) - cos(2*pi*S.Time(S.Time <= t2(end)))));
disp(height(S)); disp(es <= 0.01^2/8*(2*pi)^2 + 1e-12); disp(ec <= 0.013^2/8*(2*pi)^2 + 1e-12); disp(es > 0);
disp(sum(isnan(S.c))); disp(S.Time(end) > t2(end));
R = synchronize(A, B, 'regular', 'linear', 'TimeStep', 0.1); disp(height(R)); disp(max(abs(R.s - sin(2*pi*R.Time))) <= 0.01^2/8*(2*pi)^2 + 1e-12);`);
  // 101 + 77 instantes menos os 8 coincidentes (0.13k = 0.01·13k, que o arredondamento antes contava em dobro: eram 173)
  // t2 termina em 0.988: 0.99 e 1 da união ficam fora dos dados de B e dão NaN (nada é extrapolado sem ser pedido)
  assert.deepEqual(lines(r.text), ['170', '1', '1', '1', '2', '1', '11', '1']);
});

test('perto de degraus: marcado por instante repetido, linear não atravessa (erro zero); comando discreto com previous é exato', async () => {
  const r = await both(`% referência: rampa até 0.5, degrau de 0.5 para 2 em t = 0.5, rampa depois
f = @(t) t.*(t < 0.5) + (t + 1.5).*(t >= 0.5);
ta = [0; 0.25; 0.5; 0.5; 0.75; 1]; ya = [0; 0.25; 0.5; 2; 2.25; 2.5];
A = timetable(ta, ya, 'VariableNames', {'y'});
q = (0:0.05:1)';
L = retime(A, q, 'linear', 'RepeatedTimes', 'step'); disp(max(abs(L.y - f(q))));
disp(L.y(q == 0.5)); disp(L.y(abs(q - 0.45) < 1e-12)); disp(L.y(abs(q - 0.55) < 1e-12));
% sem marcar o degrau (só a amostra de depois), linear espalha o degrau entre 0.25 e 0.5: o erro chega perto do salto
B = timetable([0; 0.25; 0.5; 0.75; 1], [0; 0.25; 2; 2.25; 2.5], 'VariableNames', {'y'});
M = retime(B, q, 'linear'); disp(max(abs(M.y - f(q))) > 0.5);
% comando discreto (ZOH): previous reproduz exatamente o valor mantido
u = timetable((0:0.1:0.3)', [1; -1; 2; 0], 'VariableNames', {'u'});
Z = retime(u, (0:0.025:0.3)', 'previous'); disp(isequal(Z.u', [1 1 1 1 -1 -1 -1 -1 2 2 2 2 0]));`);
  assert.deepEqual(lines(r.text), ['0', '2', '0.4500', '2.0500', '1', '1']);
});

test('políticas declaradas: sem método não interpola, pontas NaN salvo EndValues, tempos repetidos são erro até se dizer o que fazer', async () => {
  const r = await both(`T = timetable([0; 1; 2], [3; 4; 5]);
disp(retime(T, [0.5; 1], 'fillwithmissing').Var1'); disp(retime(T, [0.5; 1]).Var1');
disp(retime(T, [0.5; 1], 'fillwithconstant', 'Constant', -1).Var1');
disp(retime(T, [-1; 3], 'linear').Var1'); disp(retime(T, [-1; 3], 'linear', 'EndValues', 'extrap').Var1'); disp(retime(T, [-1; 3], 'previous', 'EndValues', 0).Var1');
disp(retime(T, [-1; 3], 'previous', 'EndValues', 'extrap').Var1');
R = timetable([0; 1; 1; 2], [1; 2; 4; 5]);
disp(retime(R, [1; 1.5], 'linear', 'RepeatedTimes', 'first').Var1'); disp(retime(R, [1; 1.5], 'linear', 'RepeatedTimes', 'mean').Var1');
disp(retime(R, [1; 1.5], 'linear', 'RepeatedTimes', 'last').Var1');
disp(retime(timetable((0:0.25:2)', (0:0.25:2)'), [0; 1], 'mean').Var1'); disp(retime(R, [0; 1; 2], 'count').Var1');
disp(retime(T, [0.5; 1.5], 'nearest').Var1'); disp(retime(T, [0.5; 1.5], 'next').Var1');`);
  assert.deepEqual(lines(r.text), [
    'NaN     4', 'NaN     4', '-1     4', 'NaN   NaN', '2     6', '0     0', 'NaN     5', '2.0000    3.5000', '3     4', '4.0000    4.5000',
    '0.3750    1.3750', '1     2     1', '4     5', '4     5',
  ]);
});

test('erros: tempo repetido sem política, tempos fora de ordem, variável de texto, tempo inválido', async () => {
  const rep = await fails("T = timetable([0; 1; 1], [1; 2; 3]); S = retime(T, [0.5], 'linear');", 'timetableRepeated');
  for (const lang of ['pt-BR', 'en', 'es']) assert.match(rep[lang], /t = 1\b/);
  await fails("T = timetable([1; 0], [1; 2]); S = retime(T, [0.5], 'linear');", 'timetableUnsorted');
  const txt = await fails("T = timetable([0; 1], {'a'; 'b'}, 'VariableNames', {'nome'}); S = retime(T, 0.5, 'previous');", 'retimeVariable');
  assert.match(txt.en, /'nome'/);
  await fails('T = timetable([0; NaN], [1; 2]);', 'timetableTime');
  await fails("T = table2timetable(table({'a'; 'b'}, [1; 2]));", 'timetableTime');
});
