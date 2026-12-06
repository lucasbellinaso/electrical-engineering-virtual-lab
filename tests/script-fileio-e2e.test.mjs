// Ponta a ponta (node, sem navegador): tradutor + condutor + runtime reais; files de entrada e files-out de saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';
import { translate } from '../assets/js/script/translate/translate.js';

for (const mode of ['debug', 'fast']) {
  test(`e2e (${mode}): writematrix -> readmatrix e files-out com a.csv`, async () => {
    const r = await runScript("writematrix([1 2 3; 4 5 6], 'a.csv');\nB = readmatrix('a.csv')", { mode, files: { files: {}, folder: 'pasta' } });
    assert.equal(r.error, null);
    assert.deepEqual({ ...r.filesOut }, { 'a.csv': '1,2,3\n4,5,6\n' });
    assert.deepEqual([...r.env.B.re ?? r.env.B.data ?? []].map(Number), [1, 4, 2, 5, 3, 6]);
  });
  test(`e2e (${mode}): arquivo do Excel brasileiro enviado em files`, async () => {
    const r = await runScript("B = readmatrix('t.csv')", { mode, files: { files: { 't.csv': 't;v\n0;1,5\n0,1;2,25\n' }, folder: 'pasta' } });
    assert.equal(r.error, null);
    assert.deepEqual([...r.env.B.re ?? r.env.B.data ?? []].map(Number), [0, 0.1, 1.5, 2.25]); // coluna a coluna: [0 1.5; 0.1 2.25]
    assert.deepEqual({ ...r.filesOut }, {});
  });
}

test('e2e: o tradutor lista os nomes literais de arquivo', () => {
  const t = translate("writematrix(A, 'a.csv'); B = readmatrix('b.csv');", { mode: 'fast', name: 'x' });
  assert.deepEqual({ ...t.files }, { read: ['b.csv'], write: ['a.csv'], dynamic: false });
});

for (const mode of ['debug', 'fast']) {
  test(`e2e (${mode}): forma de comando "readmatrix dados.csv" lê o arquivo enviado`, async () => {
    const r = await runScript('readmatrix dados.csv', { mode, files: { files: { 'dados.csv': '1,2\n3,4\n' }, folder: 'pasta' } });
    assert.equal(r.error, null);
    assert.deepEqual([...r.env.ans.re ?? r.env.ans.data ?? []].map(Number), [1, 3, 2, 4]);
  });
}
