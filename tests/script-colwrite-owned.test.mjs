// Escrita sem cópia de coluna e linha (fase 5): A(:,j) = v e A(i,:) = v escrevem no próprio array quando a matriz
// pertence só à variável (rt.subsasgnOwned → ownedSliceWrite). Mesma semântica de valor, mesmos erros e mesma saída
// que o caminho genérico (subsasgn, que copia), nos dois modos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const P = (v) => `fprintf('%g ', ${v});`;

const CASES = [
  ['coluna: cópia anterior não é alterada', `A = zeros(3,3); A(:,1) = [1;2;3]; B = A; A(:,2) = [4;5;6]; ${P('B')} ${P('A')}`, '1 2 3 0 0 0 0 0 0 1 2 3 4 5 6 0 0 0'],
  ['linha: cópia anterior não é alterada', `A = zeros(2,3); A(1,:) = [1 2 3]; B = A; A(2,:) = [7 8 9]; ${P('B')} ${P('A')}`, '1 0 2 0 3 0 1 7 2 8 3 9'],
  ['vetor linha numa fatia coluna (orientação livre)', `A = zeros(3,2); A(:,1) = [1;2;3]; A(:,2) = [4 5 6]; ${P('A')}`, '1 2 3 4 5 6'],
  ['escalar preenche a fatia', `A = zeros(2,3); A(1,:) = 1; A(:,3) = 9; ${P('A')}`, '1 0 1 0 9 9'],
  ['matriz 1×N: A(:,j) e A(1,:)', `A = zeros(1,3); A(:,2) = 5; ${P('A')} A(1,:) = [1 2 3]; ${P('A')}`, '0 5 0 1 2 3'],
  ['crescimento depois da posse', `A = zeros(2,2); A(:,1) = [1;2]; A(:,4) = [7;8]; ${P('A')}`, '1 2 0 0 0 0 7 8'],
  ['valor complexo segue o caminho geral', `A = zeros(2,2); A(:,1) = [1;2]; A(:,2) = [3i;4]; ${P('real(A)')} ${P('imag(A)')}`, '1 2 0 4 0 0 3 0'],
  ['valor lógico: A continua double', `A = zeros(2,2); A(:,1) = [1;2]; A(:,2) = [true;false]; ${P('A')} fprintf('%s', class(A));`, '1 2 1 0 double'],
  ['valor derivado de A (sem alias)', `A = zeros(3,2); A(:,1) = [1;2;3]; A(:,2) = A(:,1)*2; ${P('A')}`, '1 2 3 2 4 6'],
  ['A(:,2) = A(:,1) e A(1,:) = A(2,:)', `A = zeros(2,2); A(:,1) = [1;2]; A(:,2) = A(:,1); ${P('A')} A(1,:) = A(2,:); ${P('A')}`, '1 2 1 2 2 2 2 2'],
  ['parâmetro alterado na função não altera o original', `A = zeros(2,2); A(:,1) = [1;2]; f(A); ${P('A')}\nfunction f(x)\n  x(:,2) = [9;9]; ${P('x')}\nend`, '1 2 9 9 1 2 0 0'],
  ['captura por valor em função anônima', `A = zeros(2,2); A(:,1) = [1;2]; h = @() A(1,1); A(:,1) = [8;8]; fprintf('%g %g', h(), A(1,1));`, '1 8'],
  ['remover coluna depois da posse', `A = zeros(2,3); A(:,1) = [1;2]; A(:,2) = []; ${P('A')}`, '1 2 0 0'],
  ['variável declarada continua copiando', `real A = zeros(2,2);\nA(:,1) = [1;2]; B = A; A(:,2) = [3;4]; ${P('B')} ${P('A')}`, '1 2 0 0 1 2 3 4'],
];

for (const [name, src, want] of CASES) {
  for (const mode of ['debug', 'fast']) {
    test(`coluna/linha sem cópia (${mode}): ${name}`, async () => {
      const r = await runScript(src, { mode });
      assert.equal(r.error, null, JSON.stringify(r.error));
      assert.equal(norm(r.text), want);
    });
  }
}

// Erros: mesmo código e mesma linha nos dois modos, com a matriz já possuída (caminho direto recusado → genérico).
const ERRORS = [
  ['contagem diferente', `A = zeros(3,3);\nA(:,1) = [1;2;3];\nA(:,2) = [1 2];`],
  ['índice zero', `A = zeros(2,2);\nA(:,1) = [1;2];\nA(:,0) = [1;2];`],
  ['índice não inteiro', `A = zeros(2,2);\nA(:,1) = [1;2];\nA(:,1.5) = [1;2];`],
  ['matriz 2-D como valor', `A = zeros(2,2);\nA(:,1) = [1;2];\nA(:,2) = [1 2; 3 4];`],
];
for (const [name, src] of ERRORS) {
  test(`erro igual nos dois modos: ${name}`, async () => {
    const d = await runScript(src, { mode: 'debug' });
    const f = await runScript(src, { mode: 'fast' });
    assert.ok(d.error, 'a depuração devia dar erro');
    assert.deepEqual(f.error, d.error);
  });
}

test('escrita de coluna não altera a matriz quando o erro acontece', async () => {
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(`A = zeros(3,2); A(:,1) = [1;2;3]; A(:,2) = [1 2];`, { mode });
    assert.ok(r.error);
    const after = await runScript(`${P('A')}`, { mode: 'debug', env: r.env });
    assert.equal(norm(after.text), '1 2 3 0 0 0', mode);
  }
});

test('preencher H(:,k) em laço é linear (nos dois modos)', async () => {
  const src = 'h = 12; N = 20000; H = zeros(h,N); v = (1:h)\';\nfor k = 1:N\n  H(:,k) = v*k;\nend\nfprintf(\'%g\', H(h,N));';
  for (const mode of ['debug', 'fast']) {
    const t0 = performance.now();
    const r = await runScript(src, { mode });
    assert.equal(r.error, null);
    assert.equal(norm(r.text), String(12 * 20000));
    assert.ok(performance.now() - t0 < 1500, `${mode}: lento demais (cópia a cada escrita?)`);
  }
});
