// Paridade dos modos (requisito 1) nos casos achados pela revisão independente da fase 4: clear/who dentro
// de funções, funções anônimas e handles; limite de recursão fixo (500, como o RecursionLimit do MATLAB).
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';

const rt = { ...runtime, ...support };

async function run(src, mode) {
  const r = translate(src, { mode });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  let out = '';
  const io = {
    env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write(t) { out += t; }, display() {}, publish() {}, setFormat() {}, clc() {},
    clearVars(names) { for (const k of names || Object.keys(env)) delete env[k]; },
  };
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars: (n) => io.clearVars(n), variableNames: () => Object.keys(env) });
  rt.setOutputSink((t) => { out += t; });
  rt.setActiveIo(io);
  let err = null;
  try {
    if (mode === 'fast') mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); while (!g.next().done); }
  } catch (e) { err = `${e.code}@${e.line}`; } finally { rt.setOutputSink(null); rt.setSession(null); }
  return { out, err, vars: Object.keys(env).sort() };
}

const REC = (n) => `r = f(${n});\nfunction y = f(n)\nif n == 0\n  y = 0;\nelse\n  y = 1 + f(n-1);\nend\nend`;
const CASES = {
  'clear dentro de função': "x = 1; y = 2; f(); disp(x)\nfunction f()\n  clear('x');\nend",
  'clear() dentro de função e uso depois': "x = 1; f(); x = x + 5; disp(x)\nfunction f()\n  clear();\nend",
  'clear em função anônima': "x = 1; y = 2; h = @() clear('x'); h(); disp(x)",
  'handle @clear': 'x = 1; y = 2; h = @clear; h(); disp(y)',
  'who dentro de função': 'x = 1; y = 2; f();\nfunction f()\n  a = 1; who();\nend',
  'handle @who': 'x = 1; y = 2; h = @who; h();',
  'clear em bloco do script': "x = 1; y = 2;\nif true\n  clear('x');\nend\nwho();",
  // Declaração que muda o valor guardado: a análise de tipos não pode tratar a variável como number.
  'complex z = 1 usa o complexo guardado': 'complex z = 1\nw = z + 1;\ndisp(w)\ndisp(class(z)); disp(imag(z)); disp(isreal(w))',
  'complex declarada depois, atribuída num laço': 'complex q;\nfor k = 1:3\n  q = k;\nend\ndisp(q * q); disp(isreal(q))',
  'real e int declaradas continuam rápidas e iguais': 'real a = 2; int n = 3; s = 0;\nfor k = 1:n\n  s = s + a * k;\nend\ndisp(s)',
  'recursão 400 (cabe)': REC(400),
  'recursão 600 (passa do limite)': REC(600),
};

for (const [name, src] of Object.entries(CASES)) {
  test(`depuração e rápido iguais: ${name}`, async () => {
    const d = await run(src, 'debug');
    const f = await run(src, 'fast');
    assert.deepEqual(f, d);
  });
}

test('recursão acima de 500 níveis é recursionTooDeep nos dois modos, com a linha da chamada', async () => {
  for (const mode of ['debug', 'fast']) assert.equal((await run(REC(600), mode)).err, 'recursionTooDeep@6');
});
