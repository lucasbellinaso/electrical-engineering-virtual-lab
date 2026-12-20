// Testes do tradutor do EEVL Scripts (fase 3, modo de depuração): translate/{resolve,codegen-debug,support,
// translate,validate}.js. Não dependem de Worker: o módulo emitido é carregado com import() de uma URL data:
// (SÓ nos testes), executado com um `rt` montado aqui e um `io` falso que registra a saída.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';
import { mangle } from '../assets/js/script/translate/resolve.js';
import { registry, lookup } from '../assets/js/script/runtime/registry.js';
import { formatValue, formatDisp } from '../assets/js/script/runtime/format.js';
import { fromRows, toRows, isMatrix } from '../assets/js/script/runtime/value.js';

const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);

// ---- registro de apoio: disp/print/pi/π só se a outra frente ainda não os acrescentou -------------------
let currentIo = null;
function ensure(name, fn, minIn, maxIn, maxOut = 1) {
  if (lookup(name)) return;
  registry.set(name, { name, aliases: [], fn, minIn, maxIn, maxOut, retClass: 'alwaysReal', onComplex: 'n/a', retKind: 'double', pure: false });
}
const showAll = (args) => { for (const a of args) currentIo.write(formatDisp(a, { format: currentIo.format, lang: currentIo.lang })); return []; };
ensure('disp', showAll, 1, Infinity, 0);
ensure('print', showAll, 1, Infinity, 0);
ensure('pi', () => [Math.PI], 0, 0);
ensure('π', () => [Math.PI], 0, 0);

// ---- infraestrutura ----------------------------------------------------------------------------------------
function makeIo({ format = 'short', lang = 'pt-BR', env, decls } = {}) {
  const out = [];
  const published = [];
  const io = {
    env: env || Object.create(null),
    decls: decls || Object.create(null),
    format,
    lang,
    out,
    published,
    write(text) { const s = String(text); out.push(s.endsWith('\n') ? s : `${s}\n`); },
    display(name, value) { io.write(formatValue(value, { name, format, lang })); published.push(name); },
    publish(name, value) { published.push(`pub:${name}`); },
    setFormat(f) { io.format = f; },
    clc() {},
    clearVars() {},
  };
  return io;
}

async function load(code) {
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

/** Traduz e executa; devolve {io, env, out (texto), lines (valores de yield), error}. */
async function run(src, { io = makeIo(), known } = {}) {
  const tr = translate(src, { validate: true, validateOptions: { allowedRt: rtNames }, knownVariables: known || Object.keys(io.env) });
  assert.ok(tr.ok, `tradução falhou: ${JSON.stringify(tr.errors)}`);
  const mod = await load(tr.code);
  currentIo = io;
  const lines = [];
  let error = null;
  // Como o condutor: sessão (disp, print, format, clear...) e canal de saída (fprintf, toc) ligados ao io.
  runtime.setSession({
    format: () => io.format, setFormat: (f) => io.setFormat(f), lang: () => io.lang,
    clc: () => io.clc(), clearVars: (n) => io.clearVars(n), variableNames: () => Object.keys(io.env),
  });
  runtime.setOutputSink((t) => io.write(t));
  try {
    const gen = mod.main(rt, io.env, io);
    for (let r = gen.next(); !r.done; r = gen.next()) lines.push(r.value);
  } catch (e) {
    error = e;
  } finally {
    runtime.setOutputSink(null);
    runtime.setSession(null);
  }
  return { io, env: io.env, out: io.out.join(''), lines, error, code: tr.code };
}

const ok = async (src, opts) => {
  const r = await run(src, opts);
  assert.equal(r.error, null, r.error && `${r.error.code}: ${r.error.message} (linha ${r.error.line})`);
  return r;
};
const rows = (v) => toRows(v);
const compileErrors = (src, opts) => translate(src, { validate: true, ...opts }).errors.map((e) => e.code);

// ---- rt ------------------------------------------------------------------------------------------------------
test('support.js não colide com os nomes do runtime (rt = {...runtime, ...support})', () => {
  const rtKeys = new Set(Object.keys(runtime));
  const clash = Object.keys(support).filter((k) => rtKeys.has(k));
  assert.deepEqual(clash, []);
});

test('mangle: letras, dígitos e _ ficam; o resto vira _u + 4 hex', () => {
  assert.equal(mangle('abc_1'), 'abc_1');
  assert.equal(mangle('ω'), '_u03C9');
  assert.equal(mangle('Δt'), '_u0394t');
});

// ---- exemplo da seção 5 -----------------------------------------------------------------------------------------
test('seção 5: x = 0; for k = 1:5 x = x + k (sem ;); print(x)', async () => {
  const src = 'x = 0\nfor k = 1:5\n    x = x + k\nend\nprint(x)\n';
  const r = await ok(src);
  const expected = ['x = 0', 'x = 1', 'x = 3', 'x = 6', 'x = 10', 'x = 15', formatDisp(15)].map((t) => `${t}\n`).join('');
  assert.equal(r.out, expected);
  assert.equal(r.env.x, 15);
  assert.equal(r.env.k, 5);
  assert.deepEqual(r.io.published, ['x', 'x', 'x', 'x', 'x', 'x', 'pub:x']);
  assert.deepEqual(r.lines, [1, 2, 3, 3, 3, 3, 3, 5]);
});

test('seção 5: código gerado tem a forma do contrato', () => {
  const { code } = translate('x = 0\nfor k = 1:5\n    x = x + k\nend\nprint(x)\n', { validate: true });
  assert.match(code, /^\/\/# sourceURL=eevl-script\.js\nexport function\* main\(rt, env, io\) \{/);
  assert.match(code, /yield \(ln = 1\);/);
  assert.match(code, /env\["x"\] = 0;/);
  assert.match(code, /for \(const t\d+ of rt\.rangeValues\(rt\.forRange\(1, 5\)\)\)/);
  assert.match(code, /rt\.plus\(/);
  assert.match(code, /io\.display\("x", env\["x"\]\);/);
  assert.match(code, /io\.publish\("x", env\["x"\]\);/);
  assert.match(code, /throw rt\.atLine\(e, ln, null, io\);/);
});

// ---- expressões -----------------------------------------------------------------------------------------------------
test('operadores aritméticos, precedência e transpostas', async () => {
  const r = await ok(`
a = 1 + 2 * 3;
b = [1 2; 3 4] * [1; 1];
c = [1 2 3]';
d = 2 ^ 3 ^ 2;
e1 = -2 ^ 2;
f = [1 2 3] .* [4 5 6];
g = [2 4] ./ [1 2];
h = [1 2; 3 4] \\ [5; 6];
k = [1 2 3] .^ 2;
m = 6 / 3;
n = [1 2; 3 4]';
o = 3 - 1;
`);
  assert.equal(r.env.a, 7);
  assert.deepEqual(rows(r.env.b), [[3], [7]]);
  assert.deepEqual(rows(r.env.c), [[1], [2], [3]]);
  assert.equal(r.env.d, 64);
  assert.equal(r.env.e1, -4);
  assert.deepEqual(rows(r.env.f), [[4, 10, 18]]);
  assert.deepEqual(rows(r.env.g), [[2, 2]]);
  assert.deepEqual(rows(r.env.h).map((x) => x[0].toFixed(6)), ['-4.000000', '4.500000']);
  assert.deepEqual(rows(r.env.k), [[1, 4, 9]]);
  assert.equal(r.env.m, 2);
  assert.deepEqual(rows(r.env.n), [[1, 3], [2, 4]]);
  assert.equal(r.env.o, 2);
});

test('comparações, lógicos, negação e números especiais', async () => {
  const r = await ok(`
a = 1 < 2;
b = [1 2 3] >= 2;
c = [1 0] & [1 1];
d = [1 0] | [0 0];
e1 = ~[1 0];
f = 3 == 3;
g = 3 ~= 3;
h = 1e999;
i1 = 3i;
j = 2 + 3i;
k = -[1 2];
m = +5;
n = 0.1 + 0.2;
`);
  assert.equal(r.env.a, true);
  assert.deepEqual(rows(r.env.b), [[0, 1, 1]]);
  assert.deepEqual(rows(r.env.c), [[1, 0]]);
  assert.deepEqual(rows(r.env.d), [[1, 0]]);
  assert.deepEqual(rows(r.env.e1), [[0, 1]]);
  assert.equal(r.env.f, true);
  assert.equal(r.env.g, false);
  assert.equal(r.env.h, Infinity);
  assert.ok(isMatrix(r.env.i1) && r.env.i1.re[0] === 0 && r.env.i1.im[0] === 3);
  assert.ok(isMatrix(r.env.j) && r.env.j.re[0] === 2 && r.env.j.im[0] === 3);
  assert.deepEqual(rows(r.env.k), [[-1, -2]]);
  assert.equal(r.env.m, 5);
  assert.equal(r.env.n, 0.1 + 0.2);
});

test('intervalos, matrizes, vazias e texto', async () => {
  const r = await ok(`
r1 = 1:5;
r2 = 10:-3:0;
r3 = 0:0.1:1;
m = [1, 2; 3, 4];
e1 = [];
s = 'it''s';
t = "dobro ""aspas""";
h = [m, [5; 6]];
v = [m; 7 8];
`);
  assert.deepEqual(rows(r.env.r1), [[1, 2, 3, 4, 5]]);
  assert.deepEqual(rows(r.env.r2), [[10, 7, 4, 1]]);
  assert.equal(r.env.r3.cols, 11);
  assert.deepEqual(rows(r.env.m), [[1, 2], [3, 4]]);
  assert.equal(r.env.e1.rows, 0);
  assert.equal(r.env.s, "it's");
  assert.equal(r.env.t, 'dobro "aspas"');
  assert.deepEqual(rows(r.env.h), [[1, 2, 5], [3, 4, 6]]);
  assert.deepEqual(rows(r.env.v), [[1, 2], [3, 4], [7, 8]]);
});

test('&& e || são curto-circuito; operando não escalar é erro', async () => {
  let r = await ok('a = 0 && nosuchfn(1);\nb = 1 || nosuchfn(2);\nc = 1 && 2;\nd = 0 || 0;\n');
  assert.equal(r.env.a, false);
  assert.equal(r.env.b, true);
  assert.equal(r.env.c, true);
  assert.equal(r.env.d, false);
  r = await run('x = [1 1] && 1;\n');
  assert.equal(r.error.code, 'scalarLogicalRequired');
  assert.equal(r.error.line, 1);
  r = await run('x = [] || 1;\n');
  assert.equal(r.error.code, 'scalarLogicalRequired');
});

// ---- indexação e atribuição ---------------------------------------------------------------------------------------------
test('indexação, crescimento e remoção por subsasgn', async () => {
  const r = await ok(`
v = [];
v(3) = 5;
v(end+1) = 7;
w = 1:5;
w(2) = [];
M = [1 2; 3 4];
M(3, 3) = 9;
x = M(2, :);
y = M(:, 1);
z = w(end);
q = M(end, end);
u = w([true false true false]);
w(end) = 100;
`);
  assert.deepEqual(rows(r.env.v), [[0, 0, 5, 7]]);
  assert.deepEqual(rows(r.env.w), [[1, 3, 4, 100]]);
  assert.deepEqual(rows(r.env.M), [[1, 2, 0], [3, 4, 0], [0, 0, 9]]);
  assert.deepEqual(rows(r.env.x), [[3, 4, 0]]);
  assert.deepEqual(rows(r.env.y), [[1], [3], [0]]);
  assert.equal(r.env.z, 5);
  assert.equal(r.env.q, 9);
  assert.deepEqual(rows(r.env.u), [[1, 4]]);
});

test('end liga ao valor indexado mais interno; base avaliada uma vez', async () => {
  const r = await ok(`
x = [10 20 30 40];
y = [2 3];
a = x(y(end));
b = x(min(end, 3));
c = x(end - 1);
d = x(end:-1:1);
M = [1 2 3; 4 5 6];
e1 = M(end, end);
f = M(end);
function r = idx(v)
  r = v(end);
end
`);
  assert.equal(r.env.a, 30);
  assert.equal(r.env.b, 30);
  assert.equal(r.env.c, 30);
  assert.deepEqual(rows(r.env.d), [[40, 30, 20, 10]]);
  assert.equal(r.env.e1, 6);
  assert.equal(r.env.f, 6);
});

test('end em A(end+1) = v com A inexistente cria o vetor', async () => {
  const r = await ok('A(end+1) = 4;\nA(end+1) = 5;\n');
  assert.deepEqual(rows(r.env.A), [[4, 5]]);
});

test('semântica de valor: B = A; B(1) = 0 não altera A', async () => {
  const r = await ok('A = [1 2 3];\nB = A;\nB(1) = 0;\nC = zap(A);\nfunction r = zap(v)\n  v(1) = -1;\n  r = v;\nend\n');
  assert.deepEqual(rows(r.env.A), [[1, 2, 3]]);
  assert.deepEqual(rows(r.env.B), [[0, 2, 3]]);
  assert.deepEqual(rows(r.env.C), [[-1, 2, 3]]);
});

test('atribuição múltipla [a, ~, c] = f(...)', async () => {
  const r = await ok(`
[a, ~, c] = trio(7);
[p, q] = size([1 2 3; 4 5 6]);
function [x, y, z] = trio(u)
  x = u; y = u * 2; z = u * 3;
end
`);
  assert.equal(r.env.a, 7);
  assert.equal(r.env.c, 21);
  assert.equal('b' in r.env, false);
  assert.equal(r.env.p, 2);
  assert.equal(r.env.q, 3);
});

test('atribuição múltipla com poucos valores dá outputsMissing', async () => {
  const r = await run('[a, b] = 5;\n');
  assert.equal(r.error.code, 'outputsMissing');
  assert.equal(r.error.line, 1);
});

// ---- controle de fluxo ----------------------------------------------------------------------------------------------------
test('if / elseif / else', async () => {
  const r = await ok(`
a = cls(-5); b = cls(0); c = cls(3); d = cls(50);
function r = cls(x)
  if x < 0
    r = -1;
  elseif x == 0
    r = 0;
  elseif x < 10
    r = 1;
  else
    r = 2;
  end
end
`);
  assert.deepEqual([r.env.a, r.env.b, r.env.c, r.env.d], [-1, 0, 1, 2]);
});

test('condições: vazio é falso, vetor exige todos não nulos, texto, NaN é erro', async () => {
  const r = await ok(`
a = 0; b = 0; c = 0; d = 0;
if [] , a = 1; end
if [1 1 0], b = 1; end
if [1 2 3], c = 1; end
if 'abc', d = 1; end
`);
  assert.deepEqual([r.env.a, r.env.b, r.env.c, r.env.d], [0, 0, 1, 1]);
  const e = await run('if 0/0 == 0/0 , x = 1; end\nif 0/0, x = 2; end\n');
  assert.equal(e.error.code, 'logicalNaN');
  assert.equal(e.error.line, 2);
});

test('while com break e continue; for aninhado', async () => {
  const r = await ok(`
s = 0; k = 0;
while true
  k = k + 1;
  if k > 10, break; end
  if mod(k, 2) == 0, continue; end
  s = s + k;
end
t = 0;
for i = 1:3
  for j = 1:3
    if j == 2, continue; end
    if i == 3, break; end
    t = t + i * 10 + j;
  end
end
`);
  assert.equal(r.env.s, 25);
  assert.equal(r.env.t, 11 + 13 + 21 + 23);
});

test('for: colunas da matriz, escalar uma vez, vazio nunca, intervalo fixo antes do laço', async () => {
  const r = await ok(`
cols = [];
for c = [1 2; 3 4]
  cols = [cols, sum(c)];
end
n1 = 0;
for q = 7
  n1 = n1 + q;
end
n2 = 0;
for q = []
  n2 = n2 + 1;
end
n3 = 0;
for q = zeros3
  n3 = n3 + 1;
end
z = 3;
cnt = 0;
for i = 1:z
  z = 10;
  i = 100;
  cnt = cnt + 1;
end
m = 0;
for t = 0:0.1:1
  m = m + 1;
end
neg = [];
for t = 3:-1:1
  neg = [neg, t];
end
function r = zeros3()
  r = zeros0();
end
function r = zeros0()
  r = [];
end
`);
  assert.deepEqual(rows(r.env.cols), [[4, 6]]);
  assert.equal(r.env.n1, 7);
  assert.equal(r.env.n2, 0);
  assert.equal(r.env.n3, 0);
  assert.equal(r.env.cnt, 3);
  assert.equal(r.env.i, 100);
  assert.equal(r.env.m, 11);
  assert.deepEqual(rows(r.env.neg), [[3, 2, 1]]);
});

test('for sobre complexos, lógicos e texto', async () => {
  const r = await ok("n = 0;\nfor c = 'abc'\n  n = n + 1;\nend\nl = [];\nfor b = [true false]\n  l = [l, b];\nend\n");
  assert.equal(r.env.n, 3);
  assert.equal(typeof r.env.b, 'boolean');
  assert.equal(r.env.b, false);
});

test('switch: número, texto, case {a, b}, otherwise, texto nunca igual a número', async () => {
  const r = await ok(`
a = pick(1); b = pick(3); c = pick('abc'); d = pick(9); e1 = pick('1'); f = pick(true);
sw = 0;
switch 5
  case 1
    sw = 1;
end
function r = pick(x)
  switch x
    case 1
      r = 'um';
    case {2, 3}
      r = 'dois-tres';
    case 'abc'
      r = 'texto';
    otherwise
      r = 'outro';
  end
end
`);
  assert.deepEqual([r.env.a, r.env.b, r.env.c, r.env.d, r.env.e1, r.env.f], ['um', 'dois-tres', 'texto', 'outro', 'outro', 'um']);
  assert.equal(r.env.sw, 0);
  const e = await run('switch [1 2]\n case 1\n x = 1;\nend\n');
  assert.equal(e.error.code, 'switchSubject');
  assert.equal(e.error.line, 1);
});

test('break dentro de switch dentro de laço sai do laço', async () => {
  const r = await ok('n = 0;\nfor i = 1:10\n  switch i\n    case 3\n      break;\n  end\n  n = n + 1;\nend\n');
  assert.equal(r.env.n, 2);
});

test('return no script encerra normalmente', async () => {
  const r = await ok('a = 1;\nreturn\na = 2;\n');
  assert.equal(r.env.a, 1);
});

// ---- exibição, ans e publicação ---------------------------------------------------------------------------------------------
test('exibição: ; suprime, expressão cria ans, variável sozinha exibe o próprio nome', async () => {
  const r = await ok("x = 5;\ny = 2\n3 + 4\nx\nx;\n7;\n'oi'\n");
  assert.equal(r.out, `${['y = 2', 'ans = 7', 'x = 5', formatValue('oi', { name: 'ans' })].join('\n')}\n`);
  assert.equal(r.env.ans, 'oi');
  assert.equal(r.env.y, 2);
});

test('expressão sem ; com chamada de função sem saída não cria ans', async () => {
  const r = await ok('x = 1;\ndisp(x)\nclear_nothing = 0;\n');
  assert.equal('ans' in r.env, false);
});

test('atribuição múltipla e declaração exibem cada variável atribuída', async () => {
  const r = await ok('[a, b] = size([1 2 3])\nreal r = 2\nA(2) = 5\n');
  assert.equal(r.out, [
    'a = 1', 'b = 3', 'r = 2', `A =\n${formatValue(r.env.A).replace(/^/, '')}`,
  ].join('\n').replace(/\n+$/, '') + '\n');
});

test('disp/print no script publicam variáveis puras; outras expressões não', async () => {
  const r = await ok('a = [1 2 3];\nb = 4;\ndisp(a)\ndisp(a(2))\nprint(b, a)\ndisp(a + 1)\n');
  assert.deepEqual(r.io.published, ['pub:a', 'pub:b', 'pub:a']);
});

test('dentro de função nada é publicado; exibição implícita vai só ao console', async () => {
  const r = await ok('f(2);\nfunction f(v)\n  y = v * 2\n  disp(y)\nend\n');
  assert.equal(r.out, `${['y = 4', formatDisp(4)].join('\n')}\n`);
  assert.deepEqual(r.io.published, []);
});

// ---- funções do usuário ------------------------------------------------------------------------------------------------------
test('funções: nargin, nargout, múltiplas saídas, parâmetro ~ e recursão', async () => {
  const r = await ok(`
[a, b] = two(1, 2);
c = count(1, 2, 3);
d = nout();
[e1, f] = nout2();
g = fact(5);
h = skip(1, 99, 3);
function [s, p] = two(x, y)
  s = x + y; p = x * y;
end
function n = count(varargin_a, b, c)
  n = nargin;
end
function n = nout()
  n = nargout;
end
function [n, m] = nout2()
  n = nargout; m = 0;
end
function r = fact(n)
  if n <= 1
    r = 1;
  else
    r = n * fact(n - 1);
  end
end
function r = skip(a, ~, c)
  r = a + c;
end
`);
  assert.deepEqual([r.env.a, r.env.b, r.env.c, r.env.d, r.env.g, r.env.h], [3, 2, 3, 1, 120, 4]);
  assert.equal(r.env.e1, 2);
});

test('função chamada como instrução com nargout = 0 cria ans só se a saída existe', async () => {
  const r = await ok('seven()\nnothing()\nfunction r = seven()\n  r = 7;\nend\nfunction nothing()\nend\n');
  assert.equal(r.out, 'ans = 7\n');
});

test('função com saída não atribuída: erro só se o valor é pedido', async () => {
  let r = await ok('lazy()\nfunction r = lazy()\nend\n');
  assert.equal('ans' in r.env, false);
  r = await run('x = lazy();\nfunction r = lazy()\n  y = 1;\nend\n');
  assert.equal(r.error.code, 'outputNotAssigned');
  assert.equal(r.error.params.output, 'r');
});

test('função: entradas e saídas demais são erro na linha da chamada', async () => {
  let r = await run('x = 1;\ny = f(1, 2);\nfunction r = f(a)\n  r = a;\nend\n');
  assert.equal(r.error.code, 'tooManyInputs');
  assert.equal(r.error.line, 2);
  assert.equal(r.error.func, null);
  r = await run('[a, b] = f(1);\nfunction r = f(a)\n  r = a;\nend\n');
  assert.equal(r.error.code, 'tooManyOutputs');
  assert.equal(r.error.line, 1);
  r = await run('x = g();\nfunction g()\nend\n');
  assert.equal(r.error.code, 'tooManyOutputs');
});

test('função lê parâmetro ausente: erro de nome indefinido na linha de uso', async () => {
  const r = await run('f()\nfunction f(a)\n  b = a;\nend\n');
  assert.equal(r.error.code, 'undefinedFunction');
  assert.equal(r.error.line, 3);
  assert.equal(r.error.func, 'f');
});

test('escopos separados: função não vê variáveis do script', async () => {
  const r = await run('x = 5;\ny = f();\nfunction r = f()\n  r = x;\nend\n');
  assert.equal(r.error.code, 'undefinedFunction');
  assert.equal(r.error.params.name, 'x');
  assert.equal(r.error.line, 4);
  assert.equal(r.error.func, 'f');
});

test('bloco arguments: valores padrão e validadores', async () => {
  const src = (call) => `${call}
function r = rectArea(w, h)
  arguments
    w (1,1) double {mustBePositive, mustBeFinite}
    h (1,1) double {mustBeInteger, mustBeNonnegative} = 2
  end
  r = w * h;
end
`;
  let r = await ok(src('a = rectArea(3); b = rectArea(3, 4);'));
  assert.deepEqual([r.env.a, r.env.b], [6, 12]);
  r = await run(src('a = rectArea(-1);'));
  assert.equal(r.error.code, 'argValidator');
  assert.equal(r.error.params.validator, 'mustBePositive');
  assert.equal(r.error.line, 1);
  assert.equal(r.error.func, null);
  r = await run(src('a = rectArea(1, 2.5);'));
  assert.equal(r.error.params.validator, 'mustBeInteger');
  r = await run(src('a = rectArea(Inf);'));
  assert.equal(r.error.params.validator, 'mustBeFinite');
  r = await run(src('a = rectArea([1 2]);'));
  assert.equal(r.error.code, 'argSize');
  r = await run(src("a = rectArea('x');"));
  assert.equal(r.error.code, 'argClass');
  r = await run(src('a = rectArea(1i);'));
  assert.equal(r.error.code, 'argValidator'); // complexo falha em mustBePositive
});

test('bloco arguments: mustBeReal, mustBeNonnegative, tamanho com : e classe logical', async () => {
  const src = (call) => `${call}
function r = g(v, flag)
  arguments
    v (1,:) double {mustBeReal, mustBeNonnegative}
    flag (1,1) logical = true
  end
  r = sum(v) + flag;
end
`;
  let r = await ok(src('a = g([1 2 3]); b = g([1 2], false);'));
  assert.deepEqual([r.env.a, r.env.b], [7, 3]);
  r = await run(src('a = g([1; 2]);'));
  assert.equal(r.error.code, 'argSize');
  r = await run(src('a = g([1 2], 1);'));
  assert.equal(r.error.code, 'argClass');
  r = await run(src('a = g([-1 2]);'));
  assert.equal(r.error.params.validator, 'mustBeNonnegative');
});

test('arguments: partes não suportadas dão erro de compilação claro', () => {
  const mk = (line) => `function f(a)\n  arguments\n    ${line}\n  end\nend\n`;
  assert.deepEqual(compileErrors(mk('a string')), ['argumentsUnsupported']);
  assert.deepEqual(compileErrors(mk('a double {mustBeMember([1 2])}')), ['argumentsUnsupported']);
  assert.deepEqual(compileErrors(mk('a double {mustBeInRange}')), ['argumentsUnsupported']);
  assert.deepEqual(compileErrors(mk('b double')), ['argumentsUnknownName']);
  assert.deepEqual(compileErrors(mk('a (1,1,1) double')), ['argumentsUnsupported']);
  assert.deepEqual(compileErrors('function f(varargin)\nend\n'), ['varargUnsupported']);
  assert.deepEqual(compileErrors('function f(a, a)\nend\n'), ['duplicateParam']);
  assert.deepEqual(compileErrors('function f()\nend\nfunction f()\nend\n'), ['duplicateFunction']);
});

// ---- funções anônimas e handles --------------------------------------------------------------------------------------------------
test('anônima captura variáveis por valor na criação', async () => {
  const r = await ok('a = 2;\nf = @(x) x + a;\na = 5;\nb = f(1);\ng = @() a;\na = 9;\nc = g();\n');
  assert.equal(r.env.b, 3);
  assert.equal(r.env.c, 5);
});

test('handles de função do registro e do usuário; anônima chama função do usuário', async () => {
  const r = await ok(`
s = @sin;
a = s(0);
h = @dobro;
b = h(4);
k = @(x) dobro(x) + 1;
c = k(5);
m = @(x, ~, z) x + z;
d = m(1, 99, 2);
n = @(v) v(end);
e1 = n([4 5 6]);
o = @(x) @(y) x + y;
p = o(10);
f = p(5);
two = @(a, b) a * b;
g = two(3, 4);
function r = dobro(x)
  r = 2 * x;
end
`);
  assert.deepEqual([r.env.a, r.env.b, r.env.c, r.env.d, r.env.e1, r.env.f, r.env.g], [0, 8, 11, 3, 6, 15, 12]);
});

test('anônima: chamadas continuam válidas e nomes de função são protegidos', async () => {
  assert.equal(translate('sum = 3;').errors[0].code, 'protectedName');
  const r = await ok('total = 3;\nx = total(1);\ny = abs(-2);\n');
  assert.equal(r.env.x, 3);
  assert.equal(r.env.y, 2);
});

test('anônima com mais argumentos que parâmetros: erro na linha da chamada', async () => {
  const r = await run('f = @(x) x;\ny = f(1, 2);\n');
  assert.equal(r.error.code, 'tooManyInputs');
  assert.equal(r.error.line, 2);
});

test('função passada a função: callValueSync chama handles de forma síncrona', async () => {
  const r = await ok('f = @(x) x * 3;\n');
  const outs = support.callValueSync(r.env.f, [4], 1, r.io);
  assert.deepEqual(outs, [12]);
  const outs2 = support.callValueSync(support.registryHandle('abs'), [-4], 1, r.io);
  assert.deepEqual(outs2, [4]);
});

test('anônima exibida e chamada como instrução cria ans', async () => {
  const r = await ok('f = @(x) x + 1;\nf(2)\n');
  assert.equal(r.out, 'ans = 3\n');
});

test('@nome de nome inexistente falha só quando alcançado', async () => {
  const r = await run('if false\n  h = @nope;\nend\nh2 = @nope;\n');
  assert.equal(r.error.code, 'undefinedFunction');
  assert.equal(r.error.line, 4);
});

// ---- declarações ----------------------------------------------------------------------------------------------------------
test('declarações: inicialização, violação de classe e de tamanho com linha', async () => {
  let r = await ok('real x = 3;\nint n = 4;\nbool ok = true;\nchar s = "ab";\ncomplex z = 2;\nreal v = [1 2 3];\nv(2) = 9;\n');
  assert.equal(r.env.x, 3);
  assert.ok(isMatrix(r.env.z) && r.env.z.im[0] === 0);
  assert.equal(r.io.decls.x.typeName, 'real');
  r = await run('real x = 3;\nx = "a";\n');
  assert.equal(r.error.code, 'declClass');
  assert.equal(r.error.line, 2);
  r = await run('int n = 2.5;\n');
  assert.equal(r.error.code, 'declClass');
  assert.equal(r.error.line, 1);
  r = await run('real v = [1 2 3];\nv(5) = 1;\n');
  assert.equal(r.error.code, 'declSize');
  assert.equal(r.error.line, 2);
  r = await ok('varsize real w = [1 2 3];\nw(5) = 1;\nreal u = [];\nu(4) = 2;\n');
  assert.equal(r.env.w.cols, 5);
  assert.equal(r.env.u.cols, 4);
});

test('declaração sem inicialização, lista com espaços e redeclaração', async () => {
  let r = await ok('real a b c\na = 1;\nb = 2;\n');
  assert.deepEqual([r.env.a, r.env.b], [1, 2]);
  assert.ok(r.io.decls.c);
  r = await run('real a\nbool a\n');
  assert.equal(r.error.code, 'declRedeclared');
  assert.equal(r.error.line, 2);
  r = await run('real a = true;\n');
  assert.equal(r.error.code, 'declClass');
});

test('declaração dentro de função verifica atribuições e laços', async () => {
  let r = await run('f();\nfunction f()\n  int k = 0;\n  for k = [1.5 2]\n  end\nend\n');
  assert.equal(r.error.code, 'declClass');
  assert.equal(r.error.line, 4);
  assert.equal(r.error.func, 'f');
  r = await ok('a = f();\nfunction r = f()\n  real q = 2;\n  q = q * 3;\n  r = q;\nend\n');
  assert.equal(r.env.a, 6);
});

test('declaração tardia (depois da atribuição) é erro de compilação', () => {
  assert.deepEqual(compileErrors('x = 1;\nreal x\n'), ['declAfterUse']);
});

test('declarações persistem entre execuções (knownVariables)', async () => {
  const io = makeIo();
  await ok('real x = 3;\n', { io });
  assert.ok(io.decls.x);
  const r = await run('x = "a";\n', { io });
  assert.equal(r.error.code, 'declClass');
  assert.equal(r.error.line, 1);
  const r2 = await ok('x = 10;\n', { io });
  assert.equal(r2.env.x, 10);
});

// ---- nomes, ambientes e execuções ------------------------------------------------------------------------------------------------
test('workspace persiste entre execuções com knownVariables', async () => {
  const io = makeIo();
  await ok('x = 5;\n', { io });
  const r = await ok('y = x + 1\n', { io });
  assert.equal(r.env.y, 6);
  assert.equal(r.out, 'y = 6\n');
  // sem knownVariables, `x` é só um nome indefinido, e o erro vem na linha alcançada
  const lone = await run('y = x + 1;\n', { io: makeIo(), known: [] });
  assert.equal(lone.error.code, 'undefinedFunction');
});

test('regra variável ou função: atribuída antes é variável; indefinido só falha ao alcançar', async () => {
  const r = await ok('if false\n  q = nosuch(1);\nend\nz = 3;\n');
  assert.equal(r.env.z, 3);
  const e = await run('a = 1;\nb = nosuch(a);\nc = 2;\n');
  assert.equal(e.error.code, 'undefinedFunction');
  assert.equal(e.error.params.name, 'nosuch');
  assert.equal(e.error.line, 2);
  assert.equal('c' in e.env, false);
  // lado direito lê antes do alvo entrar no escopo
  const f = await run('x = x + 1;\n', { known: [] });
  assert.equal(f.error.code, 'undefinedFunction');
});

test('variável usada antes da atribuição em ramo não alcançado dá erro de nome indefinido', async () => {
  const r = await run('if false\n  v = 1;\nend\ny = v + 1;\n');
  assert.equal(r.error.code, 'undefinedFunction');
  assert.equal(r.error.params.name, 'v');
  assert.equal(r.error.line, 4);
});

test('seções %% são ignoradas em tempo de execução e listadas no resultado', async () => {
  const src = '%% um\nx = 1;\n%% dois\ny = 2;\n';
  const r = await ok(src);
  assert.deepEqual([r.env.x, r.env.y], [1, 2]);
  const t = translate(src);
  assert.deepEqual(t.sections.map((s) => s.line), [1, 3]);
});

test('nomes gregos: chave do env é a letra; dentro de função vira v_u03C9', async () => {
  const r = await ok('ω = 2;\nωn = ω * 3;\ny = f(4);\nfunction r = f(Δt)\n  r = Δt * 2;\nend\n');
  assert.equal(r.env['ω'], 2);
  assert.equal(r.env['ωn'], 6);
  assert.equal(r.env.y, 8);
  assert.match(r.code, /v__u0394t/);
});

test('π e pi leem as funções do registro (chamada emitida)', async () => {
  const t = translate('x = π;\ny = pi;\n', { validate: true });
  assert.match(t.code, /rt\.callFunction\("π", \[\], 1\)/);
  assert.match(t.code, /rt\.callFunction\("pi", \[\], 1\)/);
  const r = await ok('x = π;\ny = pi * 2;\n');
  assert.equal(r.env.x, Math.PI);
  assert.equal(r.env.y, Math.PI * 2);
  assert.deepEqual(compileErrors('π = 3;\n').length > 0, true); // o parser recusa
});

// ---- linhas de erro --------------------------------------------------------------------------------------------------------------
test('erro de instrução do script: linha certa e func nula', async () => {
  const r = await run('a = 1;\nb = 2;\nc = [1 2 3] + [1 2];\nd = 4;\n');
  assert.equal(r.error.code, 'dimMismatch');
  assert.equal(r.error.line, 3);
  assert.equal(r.error.func, null);
  assert.equal(r.env.b, 2);
  assert.equal('d' in r.env, false);
});

test('erro dentro de função do usuário: linha e nome da função', async () => {
  const r = await run('x = 1;\ny = f(2);\nfunction r = f(a)\n  q = 1;\n  r = [1 2] * [3 4];\nend\n');
  assert.equal(r.error.code, 'innerDimMismatch');
  assert.equal(r.error.line, 5);
  assert.equal(r.error.func, 'f');
});

test('erro no chamador depois que a função retorna: a linha é a do chamador', async () => {
  const r = await run(`a = 1;
b = f(3) + [1 2] * [3 4];
function r = f(x)
  y = 1;
  z = 2;
  r = x;
end
`);
  assert.equal(r.error.code, 'innerDimMismatch');
  assert.equal(r.error.line, 2);
  assert.equal(r.error.func, null);
});

test('erro em função aninhada vale o quadro mais interno; chamador em função tem sua própria linha', async () => {
  let r = await run('a = outer(1);\nfunction r = outer(x)\n  r = inner(x);\nend\nfunction r = inner(x)\n  r = [1 2] + [1 2 3];\nend\n');
  assert.equal(r.error.line, 6);
  assert.equal(r.error.func, 'inner');
  r = await run('a = outer(1);\nfunction r = outer(x)\n  t = inner(x);\n  r = t + [1 2] * [1 2];\nend\nfunction r = inner(x)\n  r = x;\nend\n');
  assert.equal(r.error.line, 4);
  assert.equal(r.error.func, 'outer');
});

test('erro dentro de função anônima vale a linha da chamada', async () => {
  const r = await run('f = @(x) x + [1 2 3];\ny = 1;\nz = f([1 2]);\n');
  assert.equal(r.error.code, 'dimMismatch');
  assert.equal(r.error.line, 3);
});

test('erro na condição de while e elseif vale a linha da condição', async () => {
  let r = await run('k = 0;\nwhile k < 3\n  k = k + 1;\nend\nwhile [1 2] + [1 2 3]\nend\n');
  assert.equal(r.error.line, 5);
  r = await run('x = 1;\nif x == 2\n  y = 1;\nelseif [1 2] + [1 2 3]\n  y = 2;\nend\n');
  assert.equal(r.error.line, 4);
});

test('erros inesperados do JavaScript viram internalError com linha', async () => {
  const bogus = { type: 'function', call() { throw new TypeError('boom'); } };
  const io = makeIo();
  io.env.h = bogus;
  const r = await run('a = 1;\nb = h(1);\n', { io });
  assert.equal(r.error.code, 'internalError');
  assert.equal(r.error.line, 2);
  assert.match(r.error.message, /boom/);
});

test('recursão infinita vira recursionTooDeep', async () => {
  const r = await run('f(1);\nfunction f(a)\n  f(a);\nend\n');
  assert.ok(['recursionTooDeep', 'internalError'].includes(r.error.code));
  assert.equal(r.error.func, 'f');
});

test('campo de valor comum é erro de execução; atribuição de campo cria a estrutura; a(1)(2) = x é erro de compilação', async () => {
  const r = await run('x = 1;\ny = x.a;\n');
  assert.equal(r.error.code, 'fieldAccess');
  assert.equal(r.error.line, 2);
  assert.deepEqual(compileErrors('s.a = 1;\n'), []);
  assert.deepEqual(compileErrors('s.a(2) = 1;\n'), []);
  const w = await run('x = 1;\nx.a = 2;\n');
  assert.equal(w.error.code, 'fieldOnNonStruct');
  assert.equal(w.error.line, 2);
  assert.deepEqual(compileErrors('a(1)(2) = 1;\n'), ['nestedIndexAssign']);
  assert.deepEqual(compileErrors('s.a(1)(2) = 1;\n'), ['nestedIndexAssign']);
});

test('getField: sys usa sysProperty; outros valores dão fieldAccess; propriedade desconhecida vem do runtime', () => {
  const G = runtime.callFunction('tf', [1, fromRows([[1, 1]])], 1)[0];
  assert.equal(G.type, 'sys');
  assert.deepEqual(rows(support.getField(G, 'num')), rows(runtime.sysProperty(G, 'num')));
  assert.equal(support.getField(G, 'Ts'), 0);
  assert.throws(() => support.getField(G, 'xyz'), (e) => e.code === 'sysNoProperty');
  assert.throws(() => support.getField(3, 'num'), (e) => e.code === 'fieldAccess');
  assert.throws(() => support.getField({ type: 'function' }, 'num'), (e) => e.code === 'fieldAccess');
});

test('erros de compilação: break/continue fora de laço, end em função, nome nomeado, handle qualificado', () => {
  assert.deepEqual(compileErrors('break\n'), ['breakOutsideLoop']);
  assert.deepEqual(compileErrors('if true\n continue\nend\n'), ['breakOutsideLoop']);
  assert.deepEqual(compileErrors('x = sin(end);\n'), ['endInFunctionCall']);
  assert.deepEqual(compileErrors('x = f(a=1);\n'), ['namedArgNotSupported']);
  assert.deepEqual(compileErrors('h = @a.b;\n'), ['handleQualified']);
  assert.deepEqual(compileErrors('f = 1;\ny = f(end);\nz = max(1, end);\n'), ['endInFunctionCall']);
});

test('erros de sintaxe são devolvidos, não lançados', () => {
  const r = translate('x = (1\n');
  assert.equal(r.ok, false);
  assert.equal(r.code, null);
  assert.ok(r.errors.length > 0 && r.errors[0].loc.line === 1);
  assert.equal(translate('x = 1;', { mode: 'turbo' }).errors[0].code, 'unsupportedMode');
});

test('nameCollision: nomes que geram o mesmo identificador interno em função', () => {
  assert.deepEqual(compileErrors('function f()\n  a_u03C9 = 1;\n  aω = 2;\nend\n'), ['nameCollision']);
});

// ---- segurança ----------------------------------------------------------------------------------------------------------------------
const validOk = (code) => validateGenerated(code);

test('validator: aceita o código gerado de uma amostra ampla', async () => {
  const r = await ok("a = 1; b = [1 2; 3 4]; c = @(x) x + a; for k = 1:3, a = a + k; end\nif a > 2, disp(a); end\n");
  assert.equal(validOk(r.code).ok, true, JSON.stringify(validOk(r.code).problems));
});

const MALICIOUS = {
  'fetch': 'export function* main(rt, env, io) { fetch("x"); }',
  'globalThis': 'export function* main(rt, env, io) { globalThis.x = 1; }',
  'self': 'export function* main(rt, env, io) { self.postMessage(1); }',
  'eval': 'export function* main(rt, env, io) { eval("1"); }',
  'import()': 'export function* main(rt, env, io) { import("x"); }',
  'new': 'export function* main(rt, env, io) { new Object(); }',
  'this': 'export function* main(rt, env, io) { this.x = 1; }',
  'rt.constructor': 'export function* main(rt, env, io) { rt.constructor("x"); }',
  'rt.__proto__': 'export function* main(rt, env, io) { rt.__proto__ = 1; }',
  'rt.constructor.constructor': 'export function* main(rt, env, io) { rt.plus.constructor("x")(); }',
  'prototype': 'export function* main(rt, env, io) { rt.prototype; }',
  'env.x': 'export function* main(rt, env, io) { env.x = 1; }',
  'env[id]': 'export function* main(rt, env, io) { env[rt] = 1; }',
  'env[number]': 'export function* main(rt, env, io) { env[1] = 1; }',
  'rt[string]': 'export function* main(rt, env, io) { rt["constructor"]; }',
  'io[string]': 'export function* main(rt, env, io) { io["write"]("x"); }',
  'io.unknown': 'export function* main(rt, env, io) { io.postMessage(1); }',
  'x.y': 'export function* main(rt, env, io) { let v_a; v_a.b = 1; }',
  'args.length': 'export function* main(rt, env, io) { args.length; }',
  'crase': 'export function* main(rt, env, io) { rt.x(`a`); }',
  'aspas simples': "export function* main(rt, env, io) { rt.x('a'); }",
  'comentário': 'export function* main(rt, env, io) { /* x */ }',
  'comentário de linha': 'export function* main(rt, env, io) { // x\n }',
  'regex': 'export function* main(rt, env, io) { rt.x(/a/); }',
  'identificador solto': 'export function* main(rt, env, io) { let q = 1; }',
  'async': 'export async function* main(rt, env, io) { }',
  'class': 'class A {}',
  'var': 'var x = 1;',
  'typeof': 'export function* main(rt, env, io) { typeof rt; }',
  'import': 'import x from "y";',
  'delete': 'export function* main(rt, env, io) { delete env["x"]; }',
  'string com quebra': 'export function* main(rt, env, io) { rt.x("a\nb"); }',
  'string com U+2028': 'export function* main(rt, env, io) { rt.x("a b"); }',
  'string com escape inválido': 'export function* main(rt, env, io) { rt.x("a\\qb"); }',
  'string aberta': 'export function* main(rt, env, io) { rt.x("abc); }',
  'unicode fora de string': 'export function* main(rt, env, io) { rt.πx(1); }',
  'throw livre': 'export function* main(rt, env, io) { throw 1; }',
  'delimitador': 'export function* main(rt, env, io) { rt.x(1;',
  'rt chamado de resultado': 'export function* main(rt, env, io) { rt.x(1).y; }',
  'with': 'with (rt) {}',
  'arrow com corpo de objeto': 'export function* main(rt, env, io) { let t1 = () => rt.x; t1.call; }',
  'sourceURL extra': '//# sourceURL=a.js\n//# sourceMappingURL=data:x\n',
  'operador ++': 'export function* main(rt, env, io) { rt.x(t1++); }',
  'operador **': 'export function* main(rt, env, io) { rt.x(t1 ** 2); }',
  'virgula-ponto de acesso a numero': 'export function* main(rt, env, io) { rt.x(1.e); }',
};
for (const [name, code] of Object.entries(MALICIOUS)) {
  test(`validator rejeita: ${name}`, () => {
    const v = validateGenerated(code);
    assert.equal(v.ok, false, `deveria rejeitar: ${code}`);
    assert.ok(v.problems.length > 0 && Number.isInteger(v.problems[0].line));
  });
}

test('validator: allowedRt restringe os nomes depois de rt.', () => {
  const code = 'export function* main(rt, env, io) { rt.plus(1, 2); rt.mystery(1); }';
  assert.equal(validateGenerated(code).ok, true);
  const v = validateGenerated(code, { allowedRt: ['plus'] });
  assert.equal(v.ok, false);
  assert.match(v.problems[0].message, /mystery/);
});

test('nomes perigosos como variáveis: código passa no validador e o workspace é normal', async () => {
  const names = ['constructor', '__proto__', 'fetch', 'self', 'globalThis', 'eval', 'prototype', 'toString', 'hasOwnProperty', 'valueOf', 'window', 'Object', 'Function', 'process', 'undefined', 'e', 'ln', 'args', 'rt', 'env', 'io', 'main'];
  const src = names.map((n, i) => `${n} = ${i + 1};`).join('\n');
  const r = await ok(`${src}\ndisp(__proto__)\ntotal = constructor + __proto__ + eval + prototype;\n`);
  names.forEach((n, i) => assert.equal(r.env[n], i + 1, n));
  assert.equal(Object.getPrototypeOf(r.env), null);
  assert.equal(r.out, `${formatDisp(2)}\n`);
  assert.equal(r.env.total, 1 + 2 + 6 + 7);
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, '1'), false);
  assert.deepEqual(r.io.published.includes('pub:__proto__'), true);
});

test('__proto__ = 5; disp(__proto__) guarda e lê variável comum', async () => {
  const r = await ok('__proto__ = 5;\ndisp(__proto__)\n');
  assert.equal(r.env.__proto__, 5);
  assert.deepEqual(Object.keys(r.env), ['__proto__']);
  assert.equal(r.out, `${formatDisp(5)}\n`);
});

test('nomes perigosos em funções, parâmetros e funções locais', async () => {
  const r = await ok(`
y = constructor(3, 4);
z = fetch(5);
function r = constructor(__proto__, self)
  globalThis = __proto__ + self;
  r = globalThis * 2;
end
function eval = fetch(prototype)
  eval = prototype + 1;
end
`);
  assert.equal(r.env.y, 14);
  assert.equal(r.env.z, 6);
});

test('textos com crase, ${, </script>, U+2028/2029 e controle passam e valem o literal', async () => {
  const texts = ['a`b', '${x}', '</script>', 'a b', 'a b', "tab\there", 'back\\slash', 'dq"x', 'null\u0000x', '`${process.exit(1)}`', 'ação π ω 😀'];
  // alguns caracteres de controle não cabem em literais do fonte: monta só os textuais
  const safe = texts.map((t, i) => [t, i]).filter(([t]) => !/[\u0000\n\r]/.test(t));
  const code = safe.map(([t, i]) => `s${i} = '${t.replace(/'/g, "''")}';`).join('\n');
  const r = await ok(`${code}\nt = "end of ${'`'}\${x}</script> ";\n`);
  for (const [t, i] of safe) assert.equal(r.env[`s${i}`], t);
  assert.equal(r.env.t, 'end of `${x}</script> ');
  assert.ok(validateGenerated(r.code).ok);
  assert.equal(r.code.includes(' '), false);
  assert.equal(r.code.includes(' '), false);
});

test('texto de função anônima com caracteres perigosos é emitido como JSON seguro', async () => {
  const r = await ok("f = @(x) x + length('`${a}</script> ');\n");
  assert.equal(validateGenerated(r.code).ok, true);
  assert.equal(r.env.f.type, 'function');
});

// ---- desempenho ----------------------------------------------------------------------------------------------------------------------
test('script grande (~5000 linhas) traduz em bem menos de 1 s', async () => {
  const parts = ['total = 0;', 'v = [1 2 3];'];
  for (let i = 0; i < 1000; i++) {
    parts.push(`a${i} = ${i} + 1;`);
    parts.push(`total = total + a${i} * 2;`);
    parts.push(`if total > ${i}, v(end) = total; end`);
    parts.push(`for k = 1:2, total = total + k; end`);
    parts.push(`b${i} = sum(v) + abs(-1);`);
  }
  parts.push('function r = f(x)', '  r = x + 1;', 'end');
  const src = parts.join('\n');
  const lineCount = src.split('\n').length;
  assert.ok(lineCount >= 5000);
  translate(src, { validate: true }); // aquece
  const t0 = performance.now();
  const r = translate(src, { validate: true });
  const ms = performance.now() - t0;
  assert.equal(r.ok, true);
  console.log(`# tradução de ${lineCount} linhas (com validação): ${ms.toFixed(1)} ms; código ${(r.code.length / 1024).toFixed(0)} KB`);
  assert.ok(ms < 1000, `demorou ${ms} ms`);
  const t1 = performance.now();
  translate(src, { validate: false });
  console.log(`# sem validação: ${(performance.now() - t1).toFixed(1)} ms`);
  // e executa
  const mod = await load(r.code);
  const io = makeIo();
  currentIo = io;
  const gen = mod.main(rt, io.env, io);
  let n = 0;
  for (let s = gen.next(); !s.done; s = gen.next()) n++;
  assert.ok(n > 4000);
});

test('Object.prototype segue intacto após todas as execuções', () => {
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype).filter((k) => /^\d+$|^v_|^t\d+$/.test(k)), []);
  assert.equal(fromRows([[1]]), 1);
});

// ---- contrato v2: callStmt, valores de função, sysProperty, registro real ---------------------------------
test('v2: expressão-instrução usa rt.callStmt; valor usa rt.callFunction com 3 argumentos', () => {
  const t = translate('tic\nx = abs(-1);\nfprintf("a\\n");\n', { validate: true });
  assert.match(t.code, /rt\.callStmt\("tic", \[\], io\)/);
  assert.match(t.code, /rt\.callFunction\("abs", \[[^\]]*\], 1\)/);
  assert.match(t.code, /rt\.callStmt\("fprintf", \[/);
  assert.doesNotMatch(t.code, /callFunction\([^)]*io\)/);
});

test('v2: tic; toc imprime "Elapsed time is X seconds." e não cria ans', async () => {
  const r = await ok('tic;\ntoc\n');
  assert.match(r.out, /^Elapsed time is \d+\.\d{6} seconds\.\n$/);
  assert.equal('ans' in r.env, false);
});

test('fase 7: função que desenha (plotsWithoutOutput) como instrução desenha e não cria ans; com saída calcula', async () => {
  const r = await run('freqz([1 1], 1, 4)\n');
  assert.equal(r.error, null);
  assert.equal('ans' in r.env, false);
  const s = await ok('[h, w] = freqz([1 1], 1, 4);\ng = freqz([1 1], 1, 4);\n');
  assert.equal(s.env.h.rows, 4);
  assert.equal(s.env.w.rows, 4);
  assert.equal(s.env.g.rows, 4);
  assert.equal('ans' in s.env, false);
  for (const name of ['nyquist', 'rlocus', 'pzmap', 'nichols', 'bode', 'step', 'impulse', 'margin']) {
    const e = await run(`G = tf([1], [1 2 3 1]);\n${name}(G)\n`);
    assert.equal(e.error, null, name);
    assert.equal('ans' in e.env, false, name);
    const v = await ok(`G = tf([1], [1 2 3 1]);\nx = ${name}(G);\n`);
    assert.ok('x' in v.env, name);
  }
  const m = await ok('G = tf([1], [1 2 0]);\n[re, im, w] = nyquist(G, [1 2]);\n[p, z] = pzmap(G);\n[r, k] = rlocus(G, [0 1]);\n[mag, ph, w2] = nichols(G, [1 2]);\n');
  assert.equal(m.env.re.rows, 2);
  assert.equal(m.env.p.rows, 2);
  assert.equal(m.env.r.cols, 2);
  assert.equal(m.env.mag.rows, 2);
});

test('v2: toc com saída devolve número; toc sem tic é erro; tic com saída é valor', async () => {
  const r = await ok('t = tic;\nx = toc;\ny = toc(t);\n');
  assert.equal(typeof r.env.x, 'number');
  assert.ok(r.env.y >= 0);
  assert.equal(r.out, '');
});

test('v2: fprintf como instrução imprime e não define ans; com saída devolve a contagem', async () => {
  const r = await ok('fprintf("%d\\n", 3)\nn = fprintf("ab\\n");\n');
  assert.equal(r.out, '3\nab\n');
  assert.equal('ans' in r.env, false);
  assert.equal(r.env.n, 3);
});

test('v2: rng como instrução não cria ans', async () => {
  const r = await ok('rng(1)\n');
  assert.equal('ans' in r.env, false);
});

test('v2: função com valor como instrução cria ans e exibe sem ;', async () => {
  const r = await ok('abs(-3)\nmax([1 5 2]);\n');
  assert.equal(r.out, 'ans = 3\n');
  assert.equal(r.env.ans, 5);
});

test('v2: função sem saída (maxOut 0) usada como valor dá noOutput na linha', async () => {
  const r = await run('x = disp(1);\n');
  assert.equal(r.error.code, 'noOutput');
  assert.equal(r.error.line, 1);
  const r2 = await run('y = 1;\nz = 2 + disp(1);\n');
  assert.equal(r2.error.code, 'noOutput');
  assert.equal(r2.error.line, 2);
});

test('v2: callStmt: maxOut 0 devolve [], valida aridade; callValue/callAuto', () => {
  const io = makeIo();
  currentIo = io;
  runtime.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => [] });
  runtime.setOutputSink(() => {});
  try {
  assert.deepEqual(support.callStmt('disp', [1], io), []);
  assert.throws(() => support.callStmt('disp', [], io), (e) => e.code === 'tooFewInputs');
  assert.throws(() => support.callStmt('nao_existe', [], io), (e) => e.code === 'undefinedFunction');
  assert.deepEqual(support.callStmt('abs', [-2], io), [2]);
  assert.throws(() => support.callValue('disp', [1], 1), (e) => e.code === 'noOutput');
  assert.deepEqual(support.callAuto('abs', [-2], 1, io), [2]);
  assert.deepEqual(support.callAuto('disp', [1], 0, io), []);
  assert.equal(support.elapsedText(1.5), 'Elapsed time is 1.500000 seconds.\n');
  } finally { runtime.setOutputSink(null); runtime.setSession(null); }
});

test('v2: G.num e G.Ts passam por sysProperty', async () => {
  const r = await ok('G = tf(1, [1 1]);\nn = G.num;\nd = G.den;\nT = G.Ts;\n');
  assert.deepEqual(rows(r.env.n), rows(runtime.sysProperty(r.env.G, 'num')));
  assert.deepEqual(rows(r.env.d), [[1, 1]]);
  assert.equal(r.env.T, 0);
  const bad = await run('G = tf(1, [1 1]);\nq = G.foo;\n');
  assert.equal(bad.error.code, 'sysNoProperty');
  assert.equal(bad.error.line, 2);
});

test('v2: valor de função tem call (gerador), callSync, type function e text', async () => {
  const r = await ok('f = @(x) x.^2;\ng = @sin;\nh = @dob;\nfunction r = dob(x)\n  r = 2*x;\nend\n');
  for (const k of ['f', 'g', 'h']) {
    const fv = r.env[k];
    assert.equal(fv.type, 'function');
    assert.equal(typeof fv.call, 'function');
    assert.equal(typeof fv.callSync, 'function');
    assert.equal(typeof fv.call([1], 1, r.io).next, 'function');
  }
  assert.equal(r.env.f.text, '@(x) x.^2');
  assert.deepEqual(r.env.f.callSync([3], 1), [9]);
  assert.deepEqual(r.env.g.callSync([0], 1), [0]);
  assert.deepEqual(r.env.h.callSync([4], 1), [8]);
});

test('v2: f = @(x) x.^2; f(3) e g = @sin; g(0) como instrução', async () => {
  const r = await ok('f = @(x) x.^2;\nf(3)\ng = @sin;\ng(0)\n');
  assert.equal(r.out, 'ans = 9\nans = 0\n');
});

test('v2: callSync de anônima que chama função do usuário (com saída implícita local)', async () => {
  const r = await ok('k = @(x) trip(x) + 1;\nfunction r = trip(x)\n  r = 3*x\nend\n');
  assert.deepEqual(r.env.k.callSync([2], 1), [7]);
  assert.ok(r.io.out.join('').includes('r = 6'));
});

test('v2: callSync propaga ScriptError e ignora yields', async () => {
  const r2 = await ok('f = @(x) x;\n');
  assert.throws(() => r2.env.f.callSync([1, 2], 1), (e) => e.code === 'tooManyInputs');
});

test('v2: handle de função sem saída: instrução funciona, valor dá noOutput', async () => {
  const r = await ok('h = @disp;\nh(5)\n');
  assert.equal(r.out, formatDisp(5).endsWith('\n') ? formatDisp(5) : `${formatDisp(5)}\n`);
  assert.equal('ans' in r.env, false);
  const bad = await run('h = @disp;\nx = h(5);\n');
  assert.equal(bad.error.code, 'noOutput');
  const anon = await ok('p = @(x) disp(x);\np(1)\n');
  assert.equal('ans' in anon.env, false);
  const bad2 = await run('p = @(x) disp(x);\ny = p(1);\n');
  assert.equal(bad2.error.code, 'noOutput');
});

test('v2: função do usuário como instrução segue as regras de ans', async () => {
  const r = await ok('dois(4)\nnada(1)\nfunction r = dois(x)\n  r = 2*x;\nend\nfunction nada(x)\n  y = x;\nend\n');
  assert.equal(r.out, 'ans = 8\n');
  assert.equal(r.env.ans, 8);
});

test('v2: nomes do registro real resolvem (213 funções) e indexOrCall continua indexando', async () => {
  assert.ok(registry.size >= 213);
  const r = await ok('v = [10 20 30];\na = v(2);\nf = @(t) v(t);\nb = f(3);\nc = numel(v);\n');
  assert.deepEqual([r.env.a, r.env.b, r.env.c], [20, 30, 3]);
});

test('v2: exemplo da seção 5 com a saída exata (disp real do registro, se existir)', async () => {
  const r = await ok('x = 0\nfor k = 1:5\n    x = x + k\nend\nprint(x)\n');
  assert.equal(r.out.split('\n').slice(0, 6).join('|'), 'x = 0|x = 1|x = 3|x = 6|x = 10|x = 15');
  assert.equal(r.env.x, 15);
  assert.deepEqual(r.io.published.slice(-1), ['pub:x']);
});

test('v2: validador continua estrito para nomes após rt.', () => {
  const v = validateGenerated('export function* main(rt, env, io) { rt.evil(); }', { allowedRt: rtNames });
  assert.equal(v.ok, false);
  for (const n of ['callStmt', 'callValue', 'callAuto']) assert.ok(rtNames.includes(n));
});

test('v2: warning e assert como instrução não criam ans', async () => {
  const r = await ok('warning("cuidado")\nassert(true)\n');
  assert.equal('ans' in r.env, false);
  assert.doesNotMatch(r.out, /ans =/);
});
