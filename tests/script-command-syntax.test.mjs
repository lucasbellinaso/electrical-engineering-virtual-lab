// Sintaxe de comando do EEVL Scripts (regra do MATLAB; docs/SCRIPT-GRAMMAR.md, regra 7): execução nos dois modos,
// equivalência com a forma de função, ambiguidade (diagnóstico e erro), formatador, lint e realce do editor.
// O analisador sintático (casos aceitos e recusados, variáveis conhecidas) é testado em script-parser.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { StringStream, octave } from '../assets/vendor/codemirror/index.js';
import { runScript } from './helpers/run-script.mjs';
import { translate } from '../assets/js/script/translate/translate.js';
import { analyze } from '../assets/js/script/translate/diagnostics.js';
import { formatIndentation } from '../assets/js/script/format.js';
import { createStudioParser } from '../experiments/script-studio/editor-language.js';
import { lintDiagnostics, allDiagnostics } from '../experiments/script-studio/editor-core.js';
import { localizeDiagnostic } from '../assets/js/script/messages/index.js';
import { lookup } from '../assets/js/script/runtime/registry.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const MODES = ['debug', 'fast'];

test('comando: format long/short muda a exibição como format("long")', async () => {
  for (const mode of MODES) {
    const a = await runScript('format long\ndisp(pi)\nformat short\ndisp(pi)', { mode });
    const b = await runScript('format("long")\ndisp(pi)\nformat("short")\ndisp(pi)', { mode });
    assert.equal(a.error, null, mode);
    assert.equal(a.text, b.text, mode);
    assert.equal(a.text, '3.141592653589793\n3.1416\n', mode);
  }
});

test('comando: disp hello, clc, clear a b, who, close all, axis equal, hold on, grid on rodam nos dois modos', async () => {
  for (const mode of MODES) {
    assert.equal((await runScript('disp hello', { mode })).text, 'hello\n');
    assert.equal((await runScript("disp 'hello world'", { mode })).text, 'hello world\n');
    assert.equal((await runScript('disp "a b" c', { mode })).text, 'a b c\n'); // disp aceita vários argumentos (extensão do EEVL Scripts)
    for (const src of ['clc', 'close all', 'hold on\nhold off\nhold on', 'grid on\ngrid off', 'plot(1:3)\naxis equal\naxis tight', 'figure\nclf\ncla']) {
      const r = await runScript(src, { mode });
      assert.equal(r.error, null, `${mode}: ${src}: ${r.error && r.error.message}`);
    }
    const c = await runScript('a = 1; b = 2; c = 3;\nclear a b\nwho', { mode });
    assert.equal(c.error, null, c.error && c.error.message);
    assert.deepEqual(Object.keys(c.env).sort(), ['c'], 'clear a b apaga só a e b');
    const d = await runScript('x = 4;\nclear all\n', { mode });
    assert.deepEqual(Object.keys(d.env), []);
  }
});

test('comando: `;` e `,` terminam; sem `;` o resultado de um comando que devolve valor é exibido como na forma de função', async () => {
  for (const mode of MODES) {
    const a = await runScript('format long; x = pi; disp(x), format short, disp(x)', { mode });
    assert.equal(a.text, '3.141592653589793\n3.1416\n');
    const b = await runScript('x = 1; disp hi; y = 2', { mode: 'debug' });
    assert.equal(b.text, 'hi\ny = 2\n');
  }
});

test('comando: hold on / grid on produzem as mesmas figuras que hold("on") / grid("on")', async () => {
  const snap = (src) => {
    runtime.resetFigures();
    const tr = translate(src, { mode: 'fast', validate: true });
    assert.ok(tr.ok, JSON.stringify(tr.errors));
    return tr.code;
  };
  const rt = Object.freeze({ ...runtime, ...support });
  const exec = async (src) => {
    runtime.resetFigures();
    const mod = await import(`data:text/javascript,${encodeURIComponent(snap(src))}`);
    const env = Object.create(null);
    mod.main(rt, env, { env, decls: Object.create(null), write() {}, display() {}, publish() {} });
    return JSON.stringify(runtime.snapshotFigures());
  };
  const fn = await exec("plot(1:3); hold('on'); plot(3:-1:1); grid('on'); axis('equal'); title('t');");
  const cmd = await exec('plot(1:3); hold on; plot(3:-1:1); grid on; axis equal; title t');
  assert.equal(cmd, fn);
  assert.equal(JSON.parse(cmd)[0].axes[0].traces.length, 2, 'hold on acumulou as duas séries');
});

test('comando: variável não é comando (x -1, x - 1, x \', f (1), [a b]) e a execução dá o valor da expressão', async () => {
  for (const mode of MODES) {
    const r = await runScript("x = 5;\ny = x -1;\nz = [x -1];\nw = [x - 1];\nu = x';\nq = abs (-2);\ndisp(y), disp(z), disp(w), disp(u), disp(q)", { mode });
    assert.equal(r.error, null, r.error && r.error.message);
    assert.equal(r.text, '4\n     5    -1\n4\n5\n2\n', mode);
  }
  const d = await runScript('x = 5;\nx -1\nx - 1', { mode: 'debug' });
  assert.equal(d.text, 'ans = 4\nans = 4\n');
  // workspace anterior (Command Window): `x -1` é expressão se x já existe
  const env = Object.create(null);
  env.x = (await runScript('x = 7;')).env.x;
  const w = await runScript('x -1', { env });
  assert.equal(w.text, 'ans = 6\n');
});

test('comando: ambiguidade `x -1` com x desconhecido vira chamada x(\'-1\'); o erro explica a leitura em pt-BR, en e es', async () => {
  const pt = await runScript('x -1');
  assert.equal(pt.error.code, 'undefinedFunction');
  assert.match(pt.error.message, /sintaxe de comando/);
  assert.match(pt.error.message, /'x -1'/);
  const en = await runScript('x -1', { lang: 'en' });
  assert.match(en.error.message, /Undefined function or variable 'x'\. 'x -1' was read as command syntax/);
  assert.match((await runScript('x -1', { lang: 'es' })).error.message, /sintaxis de comando/);
  // comando comum desconhecido: mensagem sem a dica de operador
  const foo = await runScript('foo bar');
  assert.equal(foo.error.code, 'undefinedFunction');
  assert.match(foo.error.message, /chamada de 'foo' com argumentos de texto/);
  assert.doesNotMatch(foo.error.message, /espaço depois do operador/);
  // erro de nome sem comando não ganha dica
  assert.doesNotMatch((await runScript('foo(1)')).error.message, /comando/);
});

test('comando: diagnóstico estático commandAmbiguous (warning) só quando o primeiro argumento começa com operador colado', () => {
  const codes = (src, o) => analyze(src, o).map((d) => d.code);
  assert.deepEqual(codes('x -1'), ['commandAmbiguous']);
  assert.deepEqual(codes('x +y'), ['commandAmbiguous']);
  assert.deepEqual(codes('x = 1;\nx -1'), []);
  assert.deepEqual(codes('x -1', { knownVariables: ['x'] }), []);
  assert.deepEqual(codes('x - 1'), ['undefinedBeforeUse']);
  assert.deepEqual(codes('format long'), []);
  assert.deepEqual(codes('hold on\ngrid off'), []);
  const d = analyze('y = 2;\nx -1').find((x) => x.code === 'commandAmbiguous');
  assert.deepEqual([d.severity, d.line, d.col, d.params], ['warning', 2, 1, { name: 'x', text: 'x -1' }]);
  assert.match(localizeDiagnostic(d.code, d.params, 'pt-BR'), /sintaxe de comando.*x - 1/);
  assert.match(localizeDiagnostic(d.code, d.params, 'en'), /command syntax.*x - 1/);
  assert.match(localizeDiagnostic(d.code, d.params, 'es'), /sintaxis de comando.*x - 1/);
  // nome de comando que não existe: undefinedBeforeUse no nome (como numa chamada)
  assert.deepEqual(codes('naoexiste arg'), ['undefinedBeforeUse']);
});

test('comando: o lint do editor não dá erro de sintaxe para comandos; unterminated e o resto continuam erros', () => {
  assert.deepEqual(lintDiagnostics('format long\nhold on; grid on\nclose all\nclear a b'), []);
  assert.deepEqual(lintDiagnostics("disp 'abc").map((d) => d.code), ['unterminatedString']);
  assert.deepEqual(lintDiagnostics('hold on\nx = (1').map((d) => [d.code, d.line]), [['unexpectedToken', 2]]);
  const all = allDiagnostics('format long\nx -1');
  assert.deepEqual(all.map((d) => [d.severity, d.code]), [['warning', 'commandAmbiguous']]);
});

test('comando: o formatador não conta colchetes nem `end` dos argumentos e indenta o resto normalmente', () => {
  const src = 'for k = 1:3\nhold on\ndisp end\ntitle [a\nx = [1 2\n3 4];\nend\nformat long\n';
  const f = formatIndentation(src);
  assert.equal(f.ok, true);
  assert.equal(f.text, 'for k = 1:3\n    hold on\n    disp end\n    title [a\n    x = [1 2\n    3 4];\nend\nformat long\n');
  const same = formatIndentation(f.text);
  assert.equal(same.changedLines, 0, 'idempotente');
});

const tokensOf = (src, vars) => {
  const p = createStudioParser(octave, { isFunction: (n) => !!lookup(n) });
  const st = p.startState();
  const out = [];
  for (const line of src.split('\n')) {
    const s = new StringStream(line, 4, 4);
    while (!s.eol()) {
      s.start = s.pos;
      const style = p.token(s, st);
      if (s.pos === s.start) s.next();
      const t = s.current();
      if (t.trim()) out.push([t, style]);
    }
  }
  return out;
};

test('comando: realce do editor mostra o nome como função e os argumentos como texto; variáveis conhecidas não', () => {
  assert.deepEqual(tokensOf('format long'), [['format', 'builtin'], ['long', 'string']]);
  assert.deepEqual(tokensOf('hold on; grid off % c'), [['hold', 'builtin'], ['on', 'string'], [';', null], ['grid', 'builtin'], ['off', 'string'], ['% c', 'comment']]);
  assert.deepEqual(tokensOf("disp 'a b' c"), [['disp', 'builtin'], ["'a b' c", 'string']]);
  assert.deepEqual(tokensOf('clc'), [['clc', 'builtin']]);
  const styles = (src) => tokensOf(src).map(([, s]) => s);
  assert.ok(!styles('a = b').includes('string'));
  assert.ok(!styles('f (1)').includes('string'));
  assert.ok(!styles('[a b] = size(1)').includes('string'));
  assert.ok(!styles('x = 1;\nx -1').includes('string'), 'x atribuída antes');
  assert.ok(styles('y -1').includes('string'), 'y desconhecida: comando');
  assert.ok(!styles('for k = 1:3\nk -1\nend').includes('string'), 'variável do for');
  assert.ok(!styles('function f(a)\na -1\nend').includes('string'), 'parâmetro');
  assert.ok(!styles('real q = 1;\nq -1').includes('string'), 'declarada');
  assert.deepEqual(tokensOf('if 1, hold on, end').map(([t]) => t), ['if', '1', ',', 'hold', 'on', ',', 'end']);
});
