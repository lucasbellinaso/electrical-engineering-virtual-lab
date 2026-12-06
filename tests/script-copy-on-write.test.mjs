// Escrita sem cópia (docs/SCRIPT-STUDIO.md seção 6.3, fase 5): A(i) = v escreve no próprio array só quando a
// matriz pertence exclusivamente à variável. Semântica de valor preservada nos dois modos: alterar uma cópia
// nunca altera o original, inclusive entre execuções (linha de comando) e através de funções e capturas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const rt = { ...runtime, ...support };

/** Executa uma sequência de trechos (script, depois comandos) num mesmo workspace. */
async function runSeq(srcs, mode) {
  const env = Object.create(null);
  const decls = Object.create(null);
  let out = '';
  const io = { env, decls, format: 'short', lang: 'pt-BR', write(t) { out += t; }, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {} };
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) });
  rt.setOutputSink((t) => { out += t; });
  try {
    for (const src of srcs) {
      const r = translate(src, { mode, knownVariables: Object.keys(env) });
      assert.ok(r.ok, JSON.stringify(r.errors));
      const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
      rt.setActiveIo(io);
      if (mode === 'fast') mod.main(rt, env, io);
      else { const g = mod.main(rt, env, io); while (!g.next().done); }
    }
  } finally { rt.setOutputSink(null); rt.setSession(null); }
  return out.replace(/\s+/g, ' ').trim();
}

const CASES = [
  ['B = A não é alterada depois', ['A = zeros(1,3); A(1) = 1; B = A; A(2) = 2; disp(B); disp(A)'], '1 0 0 1 2 0'],
  ['cópia na linha de comando', ['A = zeros(1,3); A(1) = 1;', 'B = A;', 'A(2) = 5; disp(B); disp(A)'], '1 0 0 1 5 0'],
  ['linha de comando escreve na matriz do script', ['A = zeros(1,3); A(1) = 1;', 'A(3) = 4;', 'disp(A)'], '1 0 4'],
  ['parâmetro alterado na função não altera o original',
    ['A = zeros(1,3); A(1) = 1; C = f(A); disp(A); disp(C)\nfunction x = f(x)\n  x(2) = 7;\nend'], '1 0 0 1 7 0'],
  ['função não altera o argumento da chamadora e chamadora não altera o da função',
    ['A = zeros(1,2); A(1) = 1; g(A); A(2) = 3; disp(A)\nfunction g(x)\n  x(1) = 9; disp(x)\nend'], '9 0 1 3'],
  ['captura por valor em função anônima', ['A = zeros(1,3); A(1) = 1; h = @() A(1); A(1) = 7; disp(h()); disp(A(1))'], '1 7'],
  ['for sobre a matriz alterada no corpo', ['A = zeros(1,3); A(1) = 1;\nfor x = A\n  A(2) = 9; disp(x)\nend'], '1 0 0'],
  ['duas saídas com o mesmo valor', ['[p, q] = f(); p(2) = 5; disp(p); disp(q)\nfunction [a, b] = f()\n  a = zeros(1,2); a(1) = 1; b = a;\nend'], '1 5 1 0'],
  ['saída devolvida e alterada', ['p = f(); p(1) = 8; disp(p)\nfunction a = f()\n  a = zeros(1,2); a(2) = 1;\nend'], '8 1'],
  ['A() sem índice cria referência', ['A = zeros(1,2); A(1) = 1; B = A(); A(2) = 2; disp(B)'], '1 0'],
  ['matriz 2-D com A(i,j)', ['A = zeros(2); A(1,1) = 1; B = A; A(2,2) = 4; disp(B); disp(A)'], '1 0 0 0 1 0 0 4'],
  ['crescimento e escrita depois', ['A = []; A(3) = 1; B = A; A(1) = 2; A(5) = 3; disp(B); disp(A)'], '0 0 1 2 0 1 0 3'],
  ['índice fora e escrita complexa seguem o caminho geral', ['A = zeros(1,2); A(1) = 1; B = A; A(2) = 1i; disp(B); disp(real(A))'], '1 0 1 0'],
  ['elemento de lógica', ['L = false(1,3); L(2) = true; M = L; L(3) = true; disp(M); disp(L)'], '0 1 0 0 1 1'],
  ['variável declarada continua copiando (erro não altera)', ['real A = zeros(1,3)\nA(1) = 1; B = A; A(2) = 2; disp(B)'], '1 0 0'],
];

for (const [name, srcs, want] of CASES) {
  for (const mode of ['debug', 'fast']) {
    test(`semântica de valor (${mode}): ${name}`, async () => {
      assert.equal(await runSeq(srcs, mode), want);
    });
  }
}

test('preencher 400×400 elemento a elemento é linear (nos dois modos)', async () => {
  const src = 'n = 400; A = zeros(n,n);\nfor j = 1:n\n  for i = 1:n\n    A(i,j) = i + j;\n  end\nend\ndisp(A(n,n))';
  for (const mode of ['debug', 'fast']) {
    const t0 = performance.now();
    assert.equal(await runSeq([src], mode), '800');
    assert.ok(performance.now() - t0 < 3000, `${mode}: lento demais (cópia a cada escrita?)`);
  }
});
