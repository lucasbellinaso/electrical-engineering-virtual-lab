// Diagnósticos estáticos do tradutor (assets/js/script/translate/diagnostics.js): positivos e negativos de cada código,
// corpus sem falsos positivos, mensagens nos três idiomas e a integração com o editor (editor-core).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { analyze } from '../assets/js/script/translate/diagnostics.js';
import { translate } from '../assets/js/script/translate/translate.js';
import { localizeDiagnostic, DIAGNOSTIC_MESSAGES_PT, CATALOGS_BY_LANG } from '../assets/js/script/messages/index.js';
import { staticDiagnostics, allDiagnostics } from '../experiments/script-studio/editor-core.js';
import { allExamples } from '../experiments/script-studio/help-content/index.js';
import { CORPUS } from './fixtures/script-fast-corpus.mjs';

const codes = (src, opts) => analyze(src, opts).map((d) => d.code);
const of = (src, code, opts) => analyze(src, opts).filter((d) => d.code === code);

test('growInLoop: y(end+1) e y(k) sem pré-alocação avisam; posição e parâmetros', () => {
  const a = of('y = [];\nfor k = 1:5\n  y(end+1) = k;\nend\n', 'growInLoop');
  assert.equal(a.length, 1);
  assert.deepEqual({ line: a[0].line, col: a[0].col, endLine: a[0].endLine, endCol: a[0].endCol, severity: a[0].severity }, { line: 3, col: 3, endLine: 3, endCol: 11, severity: 'warning' });
  assert.deepEqual(a[0].params, { name: 'y', form: 'end', dims: 1 });
  assert.equal(of('for k = 1:5\n  y(k) = k^2;\nend\n', 'growInLoop')[0].params.form, 'index');
  assert.equal(of('for i = 1:3\n for j = 1:3\n  A(i,j) = i*j;\n end\nend\n', 'growInLoop')[0].params.dims, 2);
  assert.equal(of('k = 1;\nwhile k <= 5\n  y(k) = k;\n  k = k + 1;\nend\n', 'growInLoop').length, 1, 'contador de while');
  assert.equal(of('function y = f(n)\n for k = 1:n\n  y(k) = k;\n end\nend\n', 'growInLoop').length, 1, 'saída de função');
  assert.equal(of('for k = 1:3\n y(k) = 1;\n y(k+1) = 2;\n z(end+1) = 1;\nend\n', 'growInLoop').length, 2, 'uma vez por variável');
});

test('growInLoop: sem falso positivo (pré-alocada, fora de laço, remoção, varsize, parâmetro)', () => {
  const none = (s, o) => assert.equal(of(s, 'growInLoop', o).length, 0, s);
  none('n = 5; y = zeros(1, n);\nfor k = 1:n\n  y(k) = k;\nend\n');
  none('y = ones(1, 3);\nfor k = 1:3\n  y(k) = k;\nend\n');
  none('real y = zeros(1, 4);\nfor k = 1:4\n  y(k) = k;\nend\n');
  none('y = 1:4;\nfor k = 1:4\n  y(k) = 2*k;\nend\n', {});
  none('A = zeros(3);\nfor i = 1:3\n for j = 1:3\n  A(i,j) = i*j;\n end\nend\n');
  none('y(3) = 1;\ny(end+1) = 2;\n'); // fora de laço
  none('y = 1:6;\nfor k = 1:2\n  y(k) = [];\nend\n'); // remoção
  none('varsize real y = [];\nfor k = 1:3\n  y(end+1) = k;\nend\n');
  none('function y = f(y)\n for k = 1:3\n  y(k) = k;\n end\nend\n'); // parâmetro
  none('y = zeros(1, 3);\nfor k = 1:3\n  y(end) = k;\n  y(end-1) = k;\nend\n'); // end sem soma
  none('y = zeros(1, 3);\nfor k = 1:3\n  y(2) = k;\nend\n'); // índice constante
  none('for i = 1:3\n  r = zeros(1, 4);\n  for j = 1:4\n    r(j) = i;\n  end\nend\n'); // prealocada dentro do laço externo
  // pré-alocar `y = []` ou escalar não conta
  assert.equal(of('y = [];\nfor k = 1:3\n y(k) = k;\nend\n', 'growInLoop').length, 1);
  assert.equal(of('y = 0;\nfor k = 1:3\n y(k) = k;\nend\n', 'growInLoop').length, 1);
});

test('growInLoop: variável do workspace não vira pré-alocação (o lint não sabe se é do mesmo script)', () => {
  assert.equal(of('for k = 1:3\n y(k) = k;\nend\n', 'growInLoop', { knownVariables: ['y'] }).length, 1);
});

test('undefinedBeforeUse: nome nunca atribuído avisa; função, variável, workspace e parâmetro não', () => {
  const a = of('x = 2;\ny = x + zz;\ndisp(y)\n', 'undefinedBeforeUse');
  assert.equal(a.length, 1);
  assert.deepEqual({ name: a[0].params.name, line: a[0].line, col: a[0].col, endCol: a[0].endCol, severity: a[0].severity }, { name: 'zz', line: 2, col: 9, endCol: 11, severity: 'warning' });
  assert.equal(of('y = nosuch(3);\n', 'undefinedBeforeUse').length, 1, 'chamada de função inexistente');
  assert.equal(of('f = @nosuch;\ndisp(f)\n', 'undefinedBeforeUse').length, 1, 'handle');
  assert.equal(of('disp(a); disp(a); disp(b);\n', 'undefinedBeforeUse').length, 2, 'uma vez por nome');
  assert.equal(of('y = x + 1; x = 2; disp(y)\n', 'undefinedBeforeUse').length, 1, 'lido antes da atribuição, no texto');
  const none = (s, o) => assert.equal(of(s, 'undefinedBeforeUse', o).length, 0, s);
  none('x = 1; y = sin(x) + pi; disp(y)\n');
  none('y = dobro(2);\ndisp(y)\nfunction r = dobro(a)\n  r = 2*a;\nend\n'); // função do usuário, definida depois
  none('f = @(t) t.^2; disp(f(2))\n');
  none('y = w + 1; disp(y)\n', { knownVariables: ['w'] }); // workspace
  assert.equal(of('y = w + 1; disp(y)\n', 'undefinedBeforeUse').length, 1);
  none('function r = g(a)\n  if nargin < 1, a = 1; end\n  r = a + nargin;\nend\n');
  none('for k = 1:3\n s(k) = k;\nend\ndisp(s)\n');
});

test('shadowsFunction: nome de função do registro é erro; i e j são só dica; variável de laço i/j não avisa', () => {
  const a = of('sum = 3;\ndisp(sum)\n', 'protectedName');
  assert.equal(a.length, 1);
  assert.deepEqual({ name: a[0].params.name, severity: a[0].severity, line: a[0].line, col: a[0].col }, { name: 'sum', severity: 'error', line: 1, col: 1 });
  assert.equal(of('real max = 3; disp(max)\n', 'protectedName').length, 1, 'declaração');
  assert.equal(of('[mean, std] = size(ones(2, 3));\n', 'protectedName').length, 2, 'atribuição múltipla');
  assert.equal(of('i = 1;\ndisp(i)\n', 'shadowsFunction')[0].severity, 'info');
  assert.equal(of('j = 1;\ndisp(j)\n', 'shadowsFunction')[0].severity, 'info');
  assert.equal(of('for i = 1:3\n disp(i)\nend\n', 'shadowsFunction').length, 0);
  assert.equal(of('for sum = 1:3\n disp(sum)\nend\n', 'protectedName').length, 1);
  assert.equal(of('t = 1; k = 2; disp(t + k)\n', 'shadowsFunction').length, 0);
  assert.equal(of('function r = sum2(a)\n r = a;\nend\nsum = 1; disp(sum)\n', 'shadowsFunction').length, 0, 'statementAfterFunction é erro de sintaxe: sem diagnóstico');
});

test('unusedVariable: info; exceções (ans, exibidas, saída de função, variável de laço, lida)', () => {
  const a = of('x = 1;\ny = 2;\ndisp(y)\n', 'unusedVariable');
  assert.equal(a.length, 1);
  assert.deepEqual({ name: a[0].params.name, severity: a[0].severity, line: a[0].line, col: a[0].col, endCol: a[0].endCol }, { name: 'x', severity: 'info', line: 1, col: 1, endCol: 2 });
  assert.equal(of('real z = 3;\n', 'unusedVariable').length, 1, 'declaração');
  assert.equal(of('v(3) = 1;\n', 'unusedVariable').length, 1, 'só escrita indexada');
  const none = (s) => assert.equal(of(s, 'unusedVariable').length, 0, s);
  none('x = 1\n'); // exibida sem ;
  none('3 + 4;\n'); // ans
  none('x = 1; y = x + 1; disp(y)\n');
  none('for k = 1:3\n disp(1)\nend\n'); // variável de laço
  none('function r = f(a)\n r = a;\n s = 1\nend\n');
  none('f = @(t) t; g = f; disp(g)\n');
  none('a = 2; f = @(t) a*t; disp(f(1))\n'); // capturada
  none('[m, ~] = max([1 2 3]); disp(m)\n');
  // diferença entre variável não lida e a variável de saída: a de saída da função não avisa, a local sim
  assert.equal(of('function r = f(a)\n tmp = a;\n r = 1;\nend\n', 'unusedVariable').length, 1);
});

test('sem erros de sintaxe: script inválido devolve []; vazio devolve []; nunca lança', () => {
  assert.deepEqual(analyze('x = (1;\n'), []);
  assert.deepEqual(analyze(''), []);
  assert.deepEqual(analyze('   \n'), []);
  assert.doesNotThrow(() => analyze('for\n'));
});

test('analyze é pura: não altera o código gerado (translate dá a mesma saída antes e depois)', () => {
  const src = 'y = [];\nfor k = 1:5\n y(end+1) = k;\nend\nsum = 2;\ndisp(y)\n';
  for (const mode of ['debug', 'fast']) {
    const a = translate(src, { mode });
    analyze(src);
    assert.equal(translate(src, { mode }).code, a.code);
  }
});

// ---- corpus -------------------------------------------------------------------------------------------------
const root = new URL('./script-studio/', import.meta.url);
const files = [];
for (const d of readdirSync(root)) {
  for (const f of readdirSync(new URL(`${d}/`, root))) if (f.endsWith('.m')) files.push([`${d}/${f}`, readFileSync(new URL(`${d}/${f}`, root), 'utf8')]);
}
const realistic = [
  ...files.filter(([n]) => !n.startsWith('corpus/') && !n.startsWith('security/')),
  ...CORPUS.map(([n, c]) => [`fast:${n}`, c]),
  ...allExamples().map((e) => [`help:${e.id}`, e.code]),
];

/** Avisos de undefinedBeforeUse/growInLoop esperados no corpus (verdadeiros positivos: o script os provoca de propósito). */
const EXPECTED = {
  'differential/d09-varsize-crescimento.m': ['growInLoop:q'], // q = []; q(end+1) = ...
  'differential/d18-for-continue.m': ['growInLoop:acc'],
  'e2e/02-indexacao-crescimento.m': ['growInLoop:v'],
  'fast:indexing growth': ['growInLoop:v'],
  'fast:indexing read': ['undefinedBeforeUse:magic'], // magic não existe no registro
  'fast:indexing deletion': ['undefinedBeforeUse:magic'],
  'fast:anonymous undefined captured': ['undefinedBeforeUse:undefinedvar'],
  'fast:error undefined variable': ['undefinedBeforeUse:c'],
  'fast:error undefined function': ['undefinedBeforeUse:nosuchfn'],
  'fast:error while condition line': ['undefinedBeforeUse:undefinedcond'],
  'fast:error for iterable line': ['undefinedBeforeUse:nosuch'],
};

test('corpus de scripts dos testes e da ajuda: só os avisos undefinedBeforeUse/growInLoop esperados', () => {
  assert.ok(realistic.length > 150, `corpus: ${realistic.length}`);
  const unexpected = [];
  const seen = new Set();
  for (const [name, src] of realistic) {
    const key = Object.keys(EXPECTED).find((k) => name === k || (k.endsWith('line') && name.startsWith(k)));
    const want = new Set(key ? EXPECTED[key] : []);
    for (const d of analyze(src)) {
      if (d.code !== 'undefinedBeforeUse' && d.code !== 'growInLoop') continue;
      const id = `${d.code}:${d.params.name}`;
      if (want.has(id)) seen.add(`${key}|${id}`); else unexpected.push(`${name} ${id} (linha ${d.line})`);
    }
  }
  assert.deepEqual(unexpected, []);
  for (const [k, ids] of Object.entries(EXPECTED)) for (const id of ids) assert.ok(seen.has(`${k}|${id}`), `esperado e ausente: ${k} ${id}`);
});

test('corpus: nenhum aviso de sobrescrita de função (i/j são info)', () => {
  const got = [];
  for (const [name, src] of realistic) for (const d of analyze(src)) if (d.code === 'protectedName' && d.severity === 'error') got.push(`${name} ${d.params.name}`);
  assert.deepEqual(got.sort(), []);
});

test('corpus: a análise nunca lança, nem nos fragmentos do corpus do parser', () => {
  for (const [, src] of files) assert.doesNotThrow(() => analyze(src));
});

// ---- mensagens ----------------------------------------------------------------------------------------------
const paramsOf = (fn) => [...new Set([...fn.toString().matchAll(/\bp\.(\w+)/g)].map((m) => m[1]))].sort().join(',');

test('mensagens dos diagnósticos: todo código tem pt-BR, en e es, com os mesmos parâmetros e sem restos de pt-BR', () => {
  const FOREIGN = /[ãõç]| não | pode |\bpara o\b/i;
  for (const [code, fn] of Object.entries(DIAGNOSTIC_MESSAGES_PT)) {
    for (const lang of ['en', 'es']) {
      const f = CATALOGS_BY_LANG[lang].diagnostics[code];
      assert.equal(typeof f, 'function', `${lang}/${code}`);
      assert.equal(paramsOf(f), paramsOf(fn), `parâmetros ${lang}/${code}`);
    }
  }
  for (const lang of ['en', 'es']) assert.deepEqual(Object.keys(CATALOGS_BY_LANG[lang].diagnostics).sort(), Object.keys(DIAGNOSTIC_MESSAGES_PT).sort());
  const samples = [
    ['growInLoop', { name: 'yy', form: 'end', dims: 1 }], ['growInLoop', { name: 'yy', form: 'index', dims: 2 }],
    ['undefinedBeforeUse', { name: 'yy' }], ['shadowsFunction', { name: 'yy' }], ['shadowsFunction', { name: 'i' }], ['unusedVariable', { name: 'yy' }],
  ];
  for (const [code, params] of samples) {
    const pt = localizeDiagnostic(code, params, 'pt-BR');
    for (const lang of ['en', 'es']) {
      const text = localizeDiagnostic(code, params, lang);
      assert.ok(text.includes(params.name), text);
      assert.notEqual(text, pt);
      assert.doesNotMatch(text, FOREIGN, `${lang}/${code}: ${text}`);
      assert.doesNotMatch(text, /undefined/);
    }
  }
  assert.equal(localizeDiagnostic('naoExiste', {}, 'en'), 'naoExiste');
});

test('os códigos emitidos por analyze têm mensagem nos três idiomas', () => {
  const src = 'for k = 1:3\n y(k) = k;\nend\nsum = 1; i = 2;\nw = foo;\n';
  const found = new Set(analyze(src).map((d) => d.code));
  for (const c of ['growInLoop', 'shadowsFunction', 'protectedName', 'undefinedBeforeUse', 'unusedVariable']) assert.ok(found.has(c), c);
  for (const d of analyze(src)) for (const l of ['pt-BR', 'en', 'es']) if(d.severity!=='error')assert.notEqual(localizeDiagnostic(d.code, d.params, l), d.code);
});

// ---- integração com o editor ----------------------------------------------------------------------------------
test('editor-core: staticDiagnostics dá intervalos, severidade e mensagem no idioma; showInfo filtra; workspace informado', () => {
  const src = 'unused = 1;\nsum = 2;\nw = foo + 1;\ndisp(w + sum)\n';
  const all = staticDiagnostics(src, { lang: 'en' });
  assert.deepEqual(all.map((d) => d.code).sort(), ['protectedName', 'undefinedBeforeUse', 'unusedVariable']);
  const u = all.find((d) => d.code === 'unusedVariable');
  assert.equal(src.slice(u.from, u.to), 'unused');
  assert.equal(u.severity, 'info');
  assert.match(all.find((d) => d.code === 'undefinedBeforeUse').message, /not a variable/);
  assert.equal(src.slice(all.find((d) => d.code === 'undefinedBeforeUse').from, all.find((d) => d.code === 'undefinedBeforeUse').to), 'foo');
  assert.equal(staticDiagnostics(src, { showInfo: false }).some((d) => d.severity === 'info'), false);
  assert.equal(staticDiagnostics(src, { knownVariables: ['foo'] }).some((d) => d.code === 'undefinedBeforeUse'), false);
});

test('editor-core: allDiagnostics mostra erros de sintaxe (e só eles) quando há erro; senão os avisos', () => {
  const bad = allDiagnostics('x = (1;\nsum = 2;\n');
  assert.ok(bad.length && bad.every((d) => d.severity === 'error'));
  const ok = allDiagnostics('sum = 2;\ndisp(sum)\n');
  assert.ok(ok.length && ok.some((d) => d.severity === 'error'));
  assert.deepEqual(allDiagnostics('x = 1;\ndisp(x)\n'), []);
});

test('project symbols suppress only appropriate references and protect function bindings',()=>{
 const opts={projectScripts:['setup'],projectFunctions:['calculate']};
 const result=allDiagnostics('setup;\nx=calculate(2);\nf=@calculate;\ndisp(x);',opts);
 assert.ok(!result.some(d=>d.code==='undefinedBeforeUse'));
 assert.ok(allDiagnostics('x=setup(2);',opts).some(d=>d.code==='undefinedBeforeUse'));
 assert.ok(allDiagnostics('calculate=2;',opts).some(d=>d.code==='protectedName'&&d.severity==='error'));
 assert.ok(allDiagnostics('setup;',{}).some(d=>d.code==='undefinedBeforeUse'));
});
