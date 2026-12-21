// Etapa H (revisão): base regular sem perder a última amostra, interpolação e médias sem overflow, min/max com muitas amostras e a
// política de tempos repetidos na agregação. Cada caso roda em Run e Fast Run com a mesma saída.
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
const nums = (t) => t.split('\n').filter((l) => l.trim()).map((l) => l.trim().split(/\s+/).map((x) => (x === 'NaN' ? NaN : x === 'Inf' ? Infinity : x === '-Inf' ? -Infinity : Number(x))));
const same = (a, b, msg) => { assert.equal(a.length, b.length, `${msg}: tamanhos`); a.forEach((x, i) => assert.ok(Object.is(x, b[i]) || (Number.isNaN(x) && Number.isNaN(b[i])), `${msg}[${i}]: ${x} vs ${b[i]}`)); };
const show = (e) => `fprintf('%.17g ', ${e}); fprintf('\\n');`;

test('retime regular com passo 0.1: a última amostra não se perde por arredondamento e o instante gerado é o do dado', async () => {
  const r = await both(`T = timetable([0; 0.1; 0.2; 0.3], [0; 1; 2; 3]);
${['linear', 'previous', 'nearest'].map((m) => `R = retime(T, 'regular', '${m}', 'TimeStep', 0.1); ${show('R.Time(:)\'')} ${show('R.Var1(:)\'')}`).join('\n')}
R = retime(T, 'regular', 'linear', 'SampleRate', 10); ${show('R.Time(:)\'')} ${show('R.Var1(:)\'')}
U = timetable((0:0.1:10)', (0:100)'); V = retime(U, 'regular', 'linear', 'TimeStep', 0.1); ${show('[height(V) sum(isnan(V.Var1)) V.Time(end) V.Var1(end)]')}`);
  const o = nums(r.text);
  for (let k = 0; k < 3; k++) { same(o[2 * k], [0, 0.1, 0.2, 0.3], `tempo ${k}`); same(o[2 * k + 1], [0, 1, 2, 3], `valores ${k}`); }
  same(o[6], [0, 0.1, 0.2, 0.3], 'SampleRate'); same(o[7], [0, 1, 2, 3], 'SampleRate valores');
  same(o[8], [101, 0, 10, 100], '101 amostras, nenhuma NaN');
});
test('retime e synchronize em base regular: os instantes de outro timetable também se encaixam', async () => {
  const r = await both(`A = timetable([0; 0.1; 0.2; 0.3], [0; 1; 2; 3]); B = timetable([0.05; 0.15; 0.25], [5; 6; 7], 'VariableNames', {'b'});
S = synchronize(A, B, 'regular', 'linear', 'TimeStep', 0.05); ${show('S.Time(:)\'')} ${show('S.Var1(:)\'')}`);
  const o = nums(r.text);
  same(o[0], [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3], 'tempos'); same(o[1], [0, 0.5, 1, 1.5, 2, 2.5, 3], 'A interpolado até o último instante');
});
test('interpolação linear entre extremos opostos e com tempos de magnitude enorme não estoura', async () => {
  const r = await both(`T = timetable([0; 2], [-1e308; 1e308]); ${show('retime(T, [1], \'linear\').Var1')}
U = timetable([-1e308; 1e308], [0; 10]); ${show('retime(U, [0], \'linear\').Var1')}
V = timetable([0; 3], [1.7e308; -1.7e308]); ${show('retime(V, [1; 2], \'linear\').Var1\'')}
W = timetable([0; 1], [1e308; 1e308]); ${show('retime(W, [0.5], \'linear\').Var1')}`);
  const o = nums(r.text);
  same(o[0], [0], 'opostos'); same(o[1], [5], 'tempos enormes'); same(o[3], [1e308], 'iguais');
  assert.ok(Math.abs(o[2][0] - 1.7e308 / 3) <= 1e-15 * 1.7e308 && Math.abs(o[2][1] + 1.7e308 / 3) <= 1e-15 * 1.7e308, `${o[2]}`);
});
test('média de dois valores 1e308: RepeatedTimes mean e agregação mean', async () => {
  const r = await both(`R = timetable([1; 1; 2], [1e308; 1e308; 0]); ${show('retime(R, [1], \'linear\', \'RepeatedTimes\', \'mean\').Var1')}
A = timetable([0; 0.5], [1e308; 1e308]); ${show('retime(A, [0; 1], \'mean\').Var1\'')}
S = timetable([0; 0.5], [1e308; -1e308]); ${show('retime(S, [0; 1], \'mean\').Var1\'')}`);
  const o = nums(r.text);
  same(o[0], [1e308], 'mean de repetidos'); same(o[1], [1e308, NaN], 'agregação mean'); same(o[2], [0, NaN], 'opostos');
});
test('agregação min, max, mean e sum com 200 mil amostras em um intervalo não estoura a pilha', async () => {
  const r = await both(`n = 200000; T = timetable((1:n)', ((1:n)' - 1e5) * 2);
G = retime(T, [0; n + 10], 'max'); H = retime(T, [0; n + 10], 'min'); M = retime(T, [0; n + 10], 'mean');
${show('[G.Var1(1) H.Var1(1) M.Var1(1)]')}`);
  same(nums(r.text)[0], [(200000 - 1e5) * 2, (1 - 1e5) * 2, 1], 'max, min, mean');
});
test('RepeatedTimes vale na agregação: first, last, mean, step e error; sem a opção todas as amostras contam', async () => {
  const r = await both(`R = timetable([0; 1; 1; 2], [1; 2; 4; 5]);
${['first', 'last', 'mean', 'step'].map((p) => show(`retime(R, [0; 1; 2], 'mean', 'RepeatedTimes', '${p}').Var1'`)).join('\n')}
${show('retime(R, [0; 1; 2], \'count\').Var1\'')} ${show('retime(R, [0; 1; 2], \'count\', \'RepeatedTimes\', \'first\').Var1\'')} ${show('retime(R, [0; 1; 2], \'sum\', \'RepeatedTimes\', \'last\').Var1\'')}`);
  const o = nums(r.text);
  same(o[0], [1, 2, 5], 'first'); same(o[1], [1, 4, 5], 'last'); same(o[2], [1, 3, 5], 'mean'); same(o[3], [1, 3, 5], 'step: as duas amostras no mesmo intervalo');
  same(o[4], [1, 2, 1], 'count sem política'); same(o[5], [1, 1, 1], 'count com first'); same(o[6], [1, 4, 5], 'sum com last');
  for (const mode of ['debug', 'fast']) {
    const e = await runScript("R = timetable([0; 1; 1; 2], [1; 2; 4; 5]); retime(R, [0; 1; 2], 'mean', 'RepeatedTimes', 'error');", { mode });
    assert.equal(e.error?.code, 'timetableRepeated');
  }
});

test('synchronize: bases equivalentes (0.3 e 0.30000000000000004) não perdem a última amostra de nenhuma série', async () => {
  const pre = `A = timetable([0; 0.1; 0.2; 0.3], [0; 1; 2; 3]); t = (0:3)' * 0.1; B = timetable(t, [0; 1; 2; 3], 'VariableNames', {'b'});\n`;
  for (const basis of ['', "'union'", "'intersection'", "'first'", "'last'"]) {
    const r = await both(`${pre}S = synchronize(A, B${basis ? ', ' + basis : ''}); ${show('S.Time(:)\'')} ${show('S.Var1(:)\'')} ${show('S.b(:)\'')}`);
    const o = nums(r.text);
    assert.equal(o[0].length, 4, `${basis}: 4 instantes`);
    same(o[1], [0, 1, 2, 3], `${basis} A`); same(o[2], [0, 1, 2, 3], `${basis} B`);
  }
  // passos genuinamente diferentes continuam sem fusão
  const r = await both(`A = timetable([0; 1], [1; 2]); B = timetable([0.5; 1], [5; 6], 'VariableNames', {'b'}); S = synchronize(A, B); ${show('S.Time(:)\'')}`);
  same(nums(r.text)[0], [0, 0.5, 1], 'união preservada');
});
