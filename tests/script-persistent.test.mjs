// `persistent` / `static`: variáveis que mantêm o valor entre chamadas da função (docs/SCRIPT-GRAMMAR.md regra 9).
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { compileScript, loadModule, createScriptContext, bindFunction, runMain } from '../assets/js/script/exec/function-module.js';

const rt = { ...runtime, ...support };

async function run(src, mode) {
  const r = translate(src, { mode });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  let out = '';
  const io = {
    env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write(t) { out += t; }, display() {}, publish() {}, setFormat() {}, clc() {},
    clearVars() {},
  };
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => [] });
  rt.setOutputSink((t) => { out += t; });
  rt.setActiveIo(io);
  try {
    if (mode === 'fast') mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); while (!g.next().done); }
  } finally { rt.setOutputSink(null); rt.setSession(null); }
  return out.replace(/\s+/g, ' ').trim();
}
const both = (name, src, expected) => {
  for (const mode of ['fast', 'debug']) test(`${name} (${mode})`, async () => { assert.equal(await run(src, mode), expected); });
};

both('contador entre chamadas', 'for k=1:3, disp(c()); end\nfunction n = c()\n  persistent k = 0\n  k = k + 1; n = k;\nend', '1 2 3');
both('static é sinônimo', 'c(); disp(c())\nfunction n = c()\n  static k = 0, j = 10;\n  k = k + 1; j = j + 1; n = k + j;\nend', '14');
both('lista sem inicializador e idioma isempty', 'for k=1:3, disp(c()); end\nfunction n = c()\n  persistent a b\n  if isempty(a), a = 5; end\n  a = a + 1; n = a + numel(b);\nend', '6 7 8');
both('inicializador avaliado uma vez', 'for k=1:3, f(); end\ndisp(g(0))\nfunction f()\n  persistent z = bump()\nend\nfunction r = bump()\n  persistent n = 0;\n  n = n + 1; r = n;\nend\nfunction r = g(~)\n  r = bump();\nend', '2');
both('valores matriciais', 'f(); f(); disp(f())\nfunction n = f()\n  persistent k = zeros(2,1);\n  k(1) = k(1) + 1; n = k(1) + numel(k);\nend', '5');
both('estado salvo com return antecipado', 'f(); f(); disp(f());\nfunction n = f()\n  persistent k = 0;\n  k = k + 1; n = k;\n  if k > 0\n    return\n  end\n  n = -1;\nend', '3');
both('declaração repetida em laço', 'disp(f())\nfunction n = f()\n  n = 0;\n  for i = 1:3\n    persistent q = 0;\n    q = q + 1;\n  end\n  n = q;\nend', '3');

for (const mode of ['fast', 'debug']) {
  test(`persistent no nível do script é erro (${mode})`, () => {
    const r = translate('persistent a = 1', { mode });
    assert.equal(r.ok, false);
    assert.equal(r.errors[0].code, 'persistentOutsideFunction');
    for (const lang of ['en', 'es', 'pt-BR']) assert.ok(translate('persistent a', { mode, lang }).errors[0].message.length > 10);
  });
  test(`conflito com parâmetro, saída ou atribuição anterior (${mode})`, () => {
    for (const body of ['function f(a)\n persistent a\nend', 'function y = f()\n persistent y\nend', 'function f()\n a = 1;\n persistent a\nend']) {
      const r = translate(body, { mode });
      assert.equal(r.ok, false, body);
      assert.equal(r.errors[0].code, 'persistentConflict');
    }
  });
  test(`combinação com tipo não é suportada (${mode})`, () => {
    const r = translate('function f()\n persistent real x = 0\nend', { mode });
    assert.equal(r.ok, false);
    assert.equal(r.errors[0].code, 'persistentTypeNotSupported');
  });
  test(`nomes perigosos são só chaves (${mode})`, async () => {
    const src = 'a=f(); b=f(); disp(b)\nfunction n = f()\n  persistent __proto__x constructor_ toString\n  if isempty(toString), toString = 0; end\n  toString = toString + 1; n = toString;\nend';
    assert.equal(await run(src, mode), '2');
  });
  test(`persistent dentro de função de região parfor é rejeitado (${mode})`, () => {
    const src = 'y = zeros(1,3);\nparfor (i = 1:3)\n  y(i) = f(i);\nend\nfunction r = f(x)\n  persistent k = 0;\n  k = k + 1; r = x + k;\nend';
    const r = translate(src, { mode });
    assert.equal(r.ok, false);
  });
}

test('static continua sendo identificador comum fora de declaração', async () => {
  assert.equal(await run('static = 3; disp(static + 1)', 'fast'), '4');
});

test('segurança: nomes __proto__ e constructor viram só chaves do Map', async () => {
  const src = 'x = 0;\nfunction n = __proto__()\n  persistent constructor = 0;\n  constructor = constructor + 1; n = constructor;\nend';
  const r = translate(src, { mode: 'fast' });
  // `__proto__` não é um nome de função válido para exportar, mas a variável `constructor` só aparece como v_constructor e em string JSON.
  assert.ok(r.ok || r.errors.length);
  if (r.ok) assert.ok(!/\.constructor|\["constructor"\]/.test(r.code.replace(/"constructor"/g, '')));
});

test('contextos independentes: dois bindFunction do mesmo módulo; reset entre execuções', async () => {
  const c = compileScript('x = 1;\nfunction y = cnt(a)\n  persistent n = 0\n  n = n + a; y = n;\nend', { exportFunctions: ['cnt'] });
  assert.ok(c.ok, JSON.stringify(c.errors));
  const mod = await loadModule(c.code, { loader: (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) });
  const c1 = createScriptContext(), c2 = createScriptContext();
  const f1 = bindFunction(mod, c1, 'cnt'), f2 = bindFunction(mod, c2, 'cnt');
  assert.deepEqual([f1([1]), f1([1]), f2([10]), f1([5]), f2([10])], [[1], [2], [10], [7], [20]]);
  // nova execução (novo contexto) começa do zero
  const f3 = bindFunction(mod, createScriptContext(), 'cnt');
  assert.deepEqual(f3([1]), [1]);
  // reset do contexto (nova execução) zera o armazenamento de uma ligação nova
  c1.reset();
  assert.deepEqual(bindFunction(mod, c1, 'cnt')([3]), [3]);
});

test('clear all zera as persistentes do contexto', async () => {
  const c = compileScript('x = 1;\nfunction y = cnt()\n  persistent n = 0\n  n = n + 1; y = n;\nend', { exportFunctions: ['cnt'] });
  const mod = await loadModule(c.code, { loader: (code) => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) });
  const ctx = createScriptContext();
  const f = bindFunction(mod, ctx, 'cnt');
  f([]); f([]);
  ctx.io.clearVars(null);
  assert.deepEqual(f([]), [1]);
});

test('depuração: variável persistente visível no quadro da função', async () => {
  const r = translate('f(); f();\nfunction f()\n  persistent k = 0;\n  k = k + 1;\nend', { mode: 'debug' });
  assert.ok(r.ok);
  assert.match(r.code, /rt\.enterFrame\(io, "f", \["k"\]/);
});

test('validador: acesso direto ao armazenamento não é permitido; só rt.persist*', async () => {
  const { validateGenerated } = await import('../assets/js/script/translate/validate.js');
  const tr = translate('f();\nfunction f()\n  persistent k = 0;\nend', { mode: 'debug' });
  assert.equal(validateGenerated(tr.code, { mode: 'debug' }).ok, true);
  assert.equal(validateGenerated(tr.code.replace('rt.persistLoad(io', 'io.persist.get(io'), { mode: 'debug' }).ok, false);
  assert.equal(validateGenerated(tr.code.replace('rt.persistSave(io, "f", "k", v_k);', 'rt.persistSave(io, "f", "k", v_k.constructor);'), { mode: 'debug' }).ok, false);
});
