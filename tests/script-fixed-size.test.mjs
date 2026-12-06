// Tamanho fixo no laço (fase 5, docs/SCRIPT-STUDIO.md seção 6.3): A(i) e A(i,j) com índices number lidos/escritos
// direto no Float64Array, com dimensões lidas uma vez antes do laço. Requisito 1: resultado, workspace final
// (bit a bit, -0 e NaN inclusive) e erro (código, parâmetros, linha) idênticos aos do modo de depuração.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import { inferScope, exprType, RD_FUNCTIONS } from '../assets/js/script/translate/types.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const rt = { ...runtime, ...support };

async function run(src, mode) {
  const r = translate(src, { mode, validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  let out = '';
  const io = { env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write(t) { out += t; }, display() {}, publish() {}, setFormat() {}, clc() {}, clearVars() {} };
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) });
  rt.setOutputSink((t) => { out += t; });
  rt.setActiveIo(io);
  let err = null;
  try {
    if (mode === 'fast') mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); while (!g.next().done); }
  } catch (e) { err = { code: e.code, line: e.line, params: e.params }; } finally { rt.setOutputSink(null); rt.setSession(null); }
  const ws = {};
  for (const k of Object.keys(env).sort()) {
    const v = env[k];
    // owner: contabilidade interna; os elementos viram texto para comparar -0 e NaN bit a bit
    const bits = (x) => (x ? Array.from(x, (e) => (Object.is(e, -0) ? '-0' : String(e))) : x);
    ws[k] = v && typeof v === 'object' && v.type === 'matrix' ? { ...v, owner: null, re: bits(v.re), im: bits(v.im) } : v;
  }
  return { out, err, ws, code: r.code };
}

const FILL = 'n = 6; A = zeros(n,n);\nfor j = 1:n\n  for i = 1:n\n    A(i,j) = i + 0.5*j;\n  end\nend\ns = 0;\nfor j = 1:n\n  for i = 1:n\n    s = s + A(i,j);\n  end\nend\ndisp(s); disp(A(3,4))';

const CASES = {
  'preencher e somar 2-D': FILL,
  'vetor linha e coluna, índice linear': 'v = zeros(1,5); w = zeros(5,1);\nfor k = 1:5\n  v(k) = k^2; w(k) = 1/k;\nend\ns = 0;\nfor k = 1:5\n  s = s + v(k) * w(k);\nend\ndisp(s)',
  'índice linear numa matriz 2-D': 'A = reshape(1:6, 2, 3); s = 0;\nfor k = 1:6\n  s = s + A(k);\nend\ndisp(s)',
  'leitura fora do limite (linear)': 'A = zeros(3); s = 0;\nfor k = 1:10\n  s = s + A(k);\nend',
  'leitura fora do limite (2-D, linha)': 'A = zeros(3); s = 0;\nfor k = 1:4\n  s = s + A(k, 1);\nend',
  'leitura fora do limite (2-D, coluna)': 'A = zeros(3); s = 0;\nfor k = 1:4\n  s = s + A(1, k);\nend',
  'linha dentro do total mas fora da dimensão não passa para a próxima coluna': 'A = ones(2,3); s = 0;\nfor k = 1:3\n  s = s + A(3, 1);\nend',
  'índice zero na leitura': 'A = ones(1,3); s = 0;\nfor k = 0:2\n  s = s + A(k);\nend',
  'índice negativo na leitura': 'A = ones(1,3); s = 0;\nfor k = -1:1\n  s = s + A(k);\nend',
  'índice não inteiro na leitura': 'A = ones(1,3); s = 0;\nfor k = 1:0.5:3\n  s = s + A(k);\nend',
  'índices fracionários que se cancelam (2-D)': 'A = reshape(1:9, 3, 3); x = A(1.5, 1.5);',
  'índice NaN na leitura': 'A = ones(1,3); k = 0/0;\nfor t = 1:2\n  s = A(k);\nend',
  'índice Inf na leitura': 'A = ones(1,3); k = 1/0;\nfor t = 1:2\n  s = A(k);\nend',
  'índice complexo na leitura (caminho genérico)': 'A = ones(1,3); k = 1i;\nfor t = 1:2\n  s = A(k);\nend',
  'índice lógico (caminho genérico)': 'A = [5 6 7]; s = 0;\nfor t = 1:2\n  s = s + sum(A(logical([1 0 1])));\n  q = A(true);\nend\ndisp(s); disp(q)',
  'matriz vazia 0×0': 'A = []; s = 0;\nfor k = 1:3\n  s = s + A(k);\nend',
  'matriz vazia 0×3': 'A = zeros(0,3); s = 0;\nfor k = 1:3\n  s = s + A(1,k);\nend',
  'leitura A(i) de escalar': 'x = 5; s = 0;\nfor k = 1:1\n  s = s + x(k);\nend\ndisp(s)',
  'leitura x(2) de escalar': 'x = 5; s = 0;\nfor k = 1:2\n  s = s + x(k);\nend',
  'matriz complexa (leitura genérica)': 'A = zeros(1,3) + 1i; s = 0;\nfor k = 1:3\n  s = s + abs(A(k));\nend\ndisp(s)',
  'matriz lógica': 'L = true(1,4); c = 0;\nfor k = 1:4\n  c = c + L(k);\nend\ndisp(c); disp(class(L))',
  'texto indexado': 't = "abc"; n = 0;\nfor k = 1:3\n  n = n + t(k);\nend\ndisp(n)',
  'escrita fora do limite cresce o vetor': 'A = zeros(1,3);\nfor k = 1:6\n  A(k) = k;\nend\ndisp(A); disp(size(A))',
  'escrita que cresce e leitura depois no mesmo laço': 'A = zeros(1,2); s = 0;\nfor k = 1:5\n  A(k) = 2*k;\n  s = s + A(k);\nend\ndisp(s); disp(A)',
  'escrita 2-D que cresce': 'A = zeros(2,2);\nfor k = 1:4\n  A(k,k) = k;\nend\ndisp(A)',
  'escrita índice zero': 'A = zeros(1,3);\nfor k = 0:2\n  A(k) = 1;\nend',
  'escrita índice não inteiro': 'A = zeros(1,3);\nfor k = 1:0.5:3\n  A(k) = 1;\nend',
  'escrita índice NaN': 'A = zeros(1,3); k = 0/0;\nfor t = 1:2\n  A(k) = 1;\nend',
  'escrita índice negativo': 'A = zeros(1,3);\nfor k = -1:1\n  A(k) = 1;\nend',
  'escrita de valor complexo (genérico)': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = k + 1i;\nend\ndisp(real(A)); disp(imag(A))',
  'escrita de valor lógico (genérico)': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = k > 1;\nend\ndisp(A); disp(class(A))',
  'remoção A(k) = [] (genérico)': 'A = [1 2 3 4];\nfor k = 1:2\n  A(1) = [];\nend\ndisp(A)',
  'escrita com valor erro (divisão não é erro; função de domínio é)': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = sqrt(k - 2);\nend',
  '-0 e NaN preservados': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = -0 * k;\nend\nB = zeros(1,2); B(1) = 0/0; B(2) = -1/0;\nfor k = 1:2\n  C(k) = B(k);\nend\ndisp(1/A(2)); disp(isnan(C(1))); disp(C(2))',
  'cópia: B = A antes do laço não é alterada': 'A = zeros(1,4); A(1) = 1; B = A;\nfor k = 1:4\n  A(k) = 9;\nend\ndisp(B); disp(A)',
  'cópia: B = A depois do laço': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = k;\nend\nB = A;\nfor k = 1:3\n  A(k) = 0;\nend\ndisp(B); disp(A)',
  'cópia: B = A dentro do laço externo, escrita no interno': 'A = zeros(1,3); R = zeros(3,3);\nfor r = 1:3\n  B = A;\n  for k = 1:3\n    A(k) = A(k) + r;\n  end\n  R(r,1) = B(1); R(r,2) = A(1);\nend\ndisp(R)',
  'erro no meio do laço mantém as escritas anteriores': 'A = zeros(1,4); B = A;\nfor k = 1:6\n  A(k) = k;\n  if k == 3\n    error("parou");\n  end\nend',
  'erro no meio do laço (workspace)': 'A = zeros(1,4); B = A; s = 0;\nfor k = 1:6\n  A(k) = 7;\n  s = s + B(k);\nend',
  'declarada real, 2-D': 'real A = zeros(3,3);\nfor j = 1:3\n  for i = 1:3\n    A(i,j) = 10*i + j;\n  end\nend\ndisp(A); disp(A(2,3))',
  'declarada real, escrita fora do tamanho fixo': 'real A = zeros(1,3);\nfor k = 1:4\n  A(k) = k;\nend',
  'declarada real, escrita de complexo': 'real A = zeros(1,3);\nfor k = 1:3\n  A(k) = 1i;\nend',
  'declarada varsize real cresce': 'varsize real A = zeros(1,2);\nfor k = 1:5\n  A(k) = k;\nend\ndisp(A)',
  'declarada int, valor não inteiro': 'int A = zeros(1,3);\nfor k = 1:3\n  A(k) = k / 2;\nend',
  'declarada int, valores inteiros': 'int A = zeros(1,3);\nfor k = 1:3\n  A(k) = 2 * k;\nend\ndisp(A)',
  'declarada complex': 'complex A = zeros(1,3);\nfor k = 1:3\n  A(k) = k;\nend\ndisp(A); disp(isreal(A))',
  'while com A(i)': 'A = zeros(1,5); k = 1;\nwhile k <= 5\n  A(k) = k * 2;\n  k = k + 1;\nend\nk = 1; s = 0;\nwhile k <= 5 && A(k) < 9\n  s = s + A(k);\n  k = k + 1;\nend\ndisp(s)',
  'A(end) e A(:) no laço (sem acesso direto)': 'A = [4 5 6]; s = 0;\nfor k = 1:3\n  s = s + A(end) + sum(A(:));\nend\ndisp(s)',
  'A usada inteira no laço (sem acesso direto)': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = k;\n  m = max(A);\nend\ndisp(m)',
  'A reatribuída no laço': 'A = zeros(1,3);\nfor k = 1:3\n  A = A + 1; A(k) = 5;\nend\ndisp(A)',
  'duas matrizes e função do usuário': 'A = zeros(1,4); B = zeros(1,4);\nfor k = 1:4\n  A(k) = f(k); B(k) = A(k) + 1;\nend\ndisp(A + B)\nfunction y = f(x)\n  y = x^2;\nend',
  'dentro de função, matriz local': 'disp(g(5))\nfunction s = g(n)\n  v = zeros(1,n);\n  for k = 1:n\n    v(k) = k;\n  end\n  s = 0;\n  for k = 1:n\n    s = s + v(k);\n  end\nend',
  'dentro de função, parâmetro matriz': 'disp(g([1 2 3]))\nfunction s = g(v)\n  s = 0;\n  for k = 1:3\n    s = s + v(k);\n  end\nend',
  'função altera cópia local do parâmetro': 'A = [1 2 3]; B = h(A); disp(A); disp(B)\nfunction w = h(v)\n  w = v; \n  for k = 1:3\n    w(k) = 0;\n  end\nend',
  'matriz criada no laço (A indefinida antes)': 'for k = 1:3\n  A(k) = k;\nend\ndisp(A)',
  'variável indefinida lida no laço': 'for k = 1:2\n  s = A(k);\nend',
  'variável indefinida e índice com erro (ordem dos erros)': 'for k = 1:2\n  s = A(1/0 + undefinedFn(1));\nend',
  'laço sem iterações': 'A = zeros(1,3);\nfor k = 1:0\n  A(k) = 1;\nend\ndisp(A)',
  'laço vazio por while': 'A = zeros(1,3); k = 5;\nwhile k < 3\n  A(k) = 1;\nend\ndisp(A)',
  'break e continue': 'A = zeros(1,6);\nfor k = 1:6\n  if k == 2, continue; end\n  if k == 5, break; end\n  A(k) = k;\nend\ndisp(A)',
  'matriz grande 100×100': 'n = 100; A = zeros(n,n);\nfor j = 1:n\n  for i = 1:n\n    A(i,j) = sin(i) * cos(j);\n  end\nend\ns = 0;\nfor j = 1:n\n  for i = 1:n\n    s = s + A(i,j) * A(j,i);\n  end\nend\nfprintf("%.17g\\n", s)',
  'eye, ones, linspace, rand': 'rng(1); E = eye(3); O = ones(2,2); L = linspace(0,1,5); R = rand(1,4); s = 0;\nfor k = 1:3\n  s = s + E(k,k);\nend\nfor k = 1:5\n  s = s + L(k);\nend\nfor k = 1:4\n  R(k) = R(k) * 2;\nend\ndisp(s); disp(O(2,2)); fprintf("%.17g\\n", sum(R))',
  'intervalo e literal como matriz': 'r = 1:5; m = [1 2; 3 4]; s = 0;\nfor k = 1:5\n  s = s + r(k);\nend\nfor k = 1:2\n  s = s + m(k,k);\nend\ndisp(s)',
  'zeros(1) e eye(1) são escalares': 'z = zeros(1); e = eye(1);\nfor k = 1:1\n  s = z(k) + e(k);\nend\ndisp(s)',
  'laço aninhado, A escrita só no interno': 'A = zeros(2,3); c = 0;\nfor i = 1:2\n  for j = 1:3\n    c = c + 1;\n    A(i,j) = c;\n  end\nend\ndisp(A)',
  'mesma matriz em dois laços seguidos com cópia entre eles': 'A = zeros(1,3);\nfor k = 1:3\n  A(k) = k;\nend\nC = A;\nfor k = 1:3\n  A(k) = A(k) * 10;\nend\ndisp(C); disp(A)',
  'for sobre a própria matriz': 'A = [1 2 3]; s = 0;\nfor x = A\n  A(2) = 9; s = s + x;\nend\ndisp(s); disp(A)',
};

for (const [name, src] of Object.entries(CASES)) {
  test(`tamanho fixo: depuração e rápido iguais: ${name}`, async () => {
    const d = await run(src, 'debug');
    const f = await run(src, 'fast');
    assert.deepStrictEqual(f.out, d.out);
    assert.deepStrictEqual(f.err, d.err);
    assert.deepStrictEqual(f.ws, d.ws);
  });
}

test('os erros de índice dos casos acima existem de fato (não são casos vazios)', async () => {
  const want = {
    'leitura fora do limite (linear)': 'indexOutOfBounds', 'leitura fora do limite (2-D, linha)': 'indexOutOfBounds',
    'linha dentro do total mas fora da dimensão não passa para a próxima coluna': 'indexOutOfBounds',
    'índice zero na leitura': 'badIndex', 'índice não inteiro na leitura': 'badIndex', 'índices fracionários que se cancelam (2-D)': 'badIndex',
    'índice NaN na leitura': 'badIndex', 'índice complexo na leitura (caminho genérico)': 'badIndex', 'escrita índice zero': 'badIndex',
    'declarada real, escrita fora do tamanho fixo': 'declSize', 'declarada int, valor não inteiro': 'declClass',
    'variável indefinida lida no laço': 'undefinedFunction',
  };
  for (const [name, code] of Object.entries(want)) {
    const f = await run(CASES[name], 'fast');
    assert.equal(f.err && f.err.code, code, name);
    assert.ok(f.err.line > 0, name);
  }
});

// ---- forma do código gerado --------------------------------------------------------------------------------------

const code = async (src) => (await run(src, 'fast')).code;

test('forma: leitura das dimensões e do array antes do laço, acesso direto dentro dele', async () => {
  const c = await code(FILL);
  assert.match(c, /rt\.hoistReal\(v_A, true, "A"\)/); // escreve: posse da variável
  assert.match(c, /rt\.hoistReal\(v_A, false, "A"\)/); // só lê
  assert.match(c, /a\d+\[\(t\d+ - 1\) \* t\d+ \+ \(t\d+ - 1\)\] = t\d+;/); // escrita direta, 2-D
  assert.match(c, /\? a\d+\[\(t\d+ - 1\) \* t\d+ \+ \(t\d+ - 1\)\] : rt\.one\(rt\.indexOrCallSync\(v_A, \[t\d+, t\d+\], 1, io\), "A"\)\)/);
  assert.match(c, /rt\.isInt\(t\d+\)/);
  // O hoist vem antes do `for` e fora dele: uma só chamada por laço externo.
  const firstHoist = c.indexOf('rt.hoistReal');
  const firstFor = c.indexOf('for (t');
  assert.ok(firstHoist > 0 && firstHoist < firstFor, 'hoistReal antes do primeiro laço');
  assert.equal((c.match(/rt\.hoistReal/g) || []).length, 2); // laços internos reaproveitam o do externo
  // s = s + A(i,j) é soma nativa (o elemento é 'num'), não rt.plus.
  assert.ok(!c.includes('rt.plus'));
});

test('forma: índice linear 1-D', async () => {
  const c = await code('v = zeros(1,5);\nfor k = 1:5\n  v(k) = k;\nend\ns = 0;\nfor k = 1:5\n  s = s + v(k);\nend');
  assert.match(c, /if \(t\d+ >= 1 && t\d+ <= t\d+ && rt\.isInt\(t\d+\)\) \{/);
  assert.match(c, /a\d+\[t\d+ - 1\] = t\d+;/);
});

test('forma: sem acesso direto quando a variável é usada de outro modo no laço', async () => {
  for (const src of [
    'A = zeros(1,3);\nfor k = 1:3\n  A(k) = k;\n  m = max(A);\nend',
    'A = zeros(1,3);\nfor k = 1:3\n  s = A(end);\nend',
    'A = zeros(1,3);\nfor k = 1:3\n  A = A + 1;\nend',
    'A = zeros(1,3);\nfor k = 1:3\n  B = A; A(k) = 2;\nend',
    'A = zeros(1,3);\nfor k = 1:3\n  f = @() A(1);\n  A(k) = 2;\n  x = f();\nend',
    'A = zeros(1,3);\nfor k = 1:3\n  A(k) = 1i;\nend', // valor não 'num': o laço não é hoistado
    'A = zeros(1,3); z = 1:3;\nfor k = 1:3\n  A(z(1)) = 1;\n  A(:) = 3;\nend',
    'int A = zeros(1,3);\nfor k = 1:3\n  A(k) = 2;\nend',
    'complex A = zeros(1,3);\nfor k = 1:3\n  A(k) = 2;\nend',
  ]) assert.ok(!(await code(src)).includes('rt.hoistReal(v_A'), src);
});

test('forma: a variável precisa estar definida antes do laço (parâmetros e variáveis criadas no laço ficam genéricos)', async () => {
  assert.ok(!(await code('for k = 1:3\n  A(k) = k;\nend')).includes('rt.hoistReal'));
  assert.ok(!(await code('disp(g([1 2 3]))\nfunction s = g(v)\n  s = 0;\n  for k = 1:3\n    s = s + v(k);\n  end\nend')).includes('rt.hoistReal'));
  assert.ok((await code('disp(g(3))\nfunction s = g(n)\n  v = zeros(1,n); s = 0;\n  for k = 1:n\n    s = s + v(k);\n  end\nend')).includes('rt.hoistReal'));
});

test('forma: o modo de depuração não muda', async () => {
  const c = (await run(FILL, 'debug')).code;
  assert.ok(!c.includes('hoistReal') && !c.includes('isInt'));
});

test('forma: declarada real é hoistada; declarada com outro tipo não', async () => {
  assert.ok((await code('real A = zeros(2,2);\nfor k = 1:2\n  A(k,k) = 1;\nend')).includes('rt.hoistReal'));
});

test('forma: nomes novos de rt estão na lista permitida e o validador aceita o código', async () => {
  const r = translate(FILL, { mode: 'fast', validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
});

// ---- tipos --------------------------------------------------------------------------------------------------------

const SAMPLES = [0, -0, 1, 2, 3, 5, 0.5, -1, NaN, Infinity];

test("RD_FUNCTIONS: com argumentos number devolvem double real (number ou matriz real não lógica) ou erro", () => {
  for (const name of RD_FUNCTIONS) {
    const combos = [[], ...SAMPLES.map((x) => [x]), ...SAMPLES.flatMap((x) => [0, 1, 2, 3, NaN, -1].map((y) => [x, y])),
      ...[0, 1, 2, 5].flatMap((x) => [0, 1, 3].flatMap((y) => [0, 1, 4].map((z) => [x, y, z])))];
    for (const args of combos) {
      let v;
      try { v = rt.one(rt.callFunction(name, args, 1), name); } catch (err) { assert.ok(err.code, `${name}(${args})`); continue; }
      const ok = typeof v === 'number' || (v && v.type === 'matrix' && v.im === null && v.logical === false);
      assert.ok(ok, `${name}(${args.join(', ')}) não é double real`);
    }
  }
});

test('análise: tipos rd e leitura de elemento', () => {
  const t = (src) => {
    const r = translate(src, { mode: 'fast' });
    assert.ok(r.ok, JSON.stringify(r.errors));
    return r;
  };
  t('A = zeros(2); x = A(1);'); // só precisa traduzir; os tipos são conferidos pelo código gerado abaixo
  assert.ok(typeof inferScope === 'function' && typeof exprType === 'function');
});

test('análise: soma com elemento de matriz rd é nativa; com matriz desconhecida é genérica', async () => {
  const nat = await code('A = zeros(1,3); s = 0;\nfor k = 1:3\n  s = s + A(k);\nend');
  assert.ok(!nat.includes('rt.plus'));
  const gen = await code('A = f(); s = 0;\nfor k = 1:3\n  s = s + A(k);\nend\nfunction y = f()\n  y = [1 2 3];\nend');
  assert.ok(gen.includes('rt.plus'));
  const mix = await code('A = zeros(1,3); A(2) = 1i; s = 0;\nfor k = 1:3\n  s = s + A(k);\nend');
  assert.ok(mix.includes('rt.plus')); // A recebe um complexo: deixa de ser rd
});

test('análise: variável declarada complex não é tipada pelo valor atribuído (corrige tipagem de Decl)', async () => {
  const f = await run('complex z = 1;\nw = z + 1;\ndisp(isreal(w))', 'fast');
  const d = await run('complex z = 1;\nw = z + 1;\ndisp(isreal(w))', 'debug');
  assert.deepStrictEqual(f.out, d.out);
});

// ---- enumeração de índices (leitura e escrita, 1-D e 2-D, vários formatos de matriz) -----------------------------

const IDX = ['0', '-1', '1', '2', '3', '4', '6', '7', '1.5', '2.5', '0/0', '1/0', '-1/0', '1e10', '2^31', '0.1+0.2', '3-1e-16'];
const MATS = ['zeros(2,3)', 'ones(1,4)', 'zeros(3,1)', '5', 'zeros(0,3)', '[]', 'eye(2)'];

test('tamanho fixo: enumeração de índices (leitura e escrita) iguais nos dois modos', async () => {
  let n = 0;
  for (const m of MATS) {
    for (const i of IDX) {
      for (const src of [
        `A = ${m}; s = 0;\nfor t = 1:2\n  s = s + A(${i});\nend\ndisp(s)`,
        `A = ${m};\nfor t = 1:2\n  A(${i}) = t;\nend\ndisp(A); disp(size(A))`,
        ...IDX.filter((_, q) => q % 3 === 0).flatMap((j) => [
          `A = ${m}; s = 0;\nfor t = 1:2\n  s = s + A(${i}, ${j});\nend\ndisp(s)`,
          `A = ${m};\nfor t = 1:2\n  A(${i}, ${j}) = t;\nend\ndisp(A); disp(size(A))`,
        ]),
      ]) {
        const d = await run(src, 'debug');
        const f = await run(src, 'fast');
        assert.deepStrictEqual({ out: f.out, err: f.err, ws: f.ws }, { out: d.out, err: d.err, ws: d.ws }, src);
        n++;
      }
    }
  }
  assert.ok(n > 1000);
});

// ---- validador (acesso direto ao array) -----------------------------------------------------------------------------

import { validateGenerated } from '../assets/js/script/translate/validate.js';
import { EMITTED_RT_FAST } from '../assets/js/script/translate/codegen-fast.js';

test('validador: a<n>[...] só com aritmética de t<n>; o resto é rejeitado', () => {
  const wrap = (body) => `//# sourceURL=eevl-script-fast.js\nexport function main(rt, env, io) {\n  let ln = 0;\n  let t1, t2, a3;\n  try {\n    ${body}\n  } catch (e) {\n    throw rt.atLine(e, ln, null);\n  }\n}\n`;
  const ok = (body, mode = 'fast') => validateGenerated(wrap(body), { mode, allowedRt: EMITTED_RT_FAST }).ok;
  assert.ok(ok('t1 = a3[t2 - 1];'));
  assert.ok(ok('a3[(t1 - 1) * t2 + (t2 - 1)] = t1;'));
  for (const bad of [
    't1 = a3["constructor"];', 't1 = a3[env];', 't1 = a3[rt.x];', 't1 = a3[io.write];', 't1 = a3[];', 't1 = a3[t2 / 2];',
    't1 = a3[t2["x"]];', 't1 = a3[v_x];', 't1 = a3.length;', 'a3["x"] = 1;', 'a3[rt.bad] = 1;', 't1 = rt.sin[t2];',
  ]) assert.ok(!ok(bad), bad);
  assert.ok(!ok('t1 = a3[t2 - 1];', 'debug')); // fora do modo rápido, a<n> não existe
});
