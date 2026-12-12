// Soma fundida e atualização no lugar (rt.fuseSum, modo rápido): o resultado tem de ser idêntico bit a bit ao do
// modo de depuração (que usa as operações separadas), incluindo erros, cópia por valor e casos de borda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';

const dump = (env) => JSON.stringify(Object.entries(env).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, v && v.re
  ? [v.rows, v.cols, Array.from(v.re, (x) => Object.is(x, -0) ? '-0' : String(x)), v.im ? Array.from(v.im) : null, v.logical]
  : (Object.is(v, -0) ? '-0' : v)]));

async function same(src) {
  const f = await runScript(src, { mode: 'fast', format: 'short', lang: 'en' });
  const d = await runScript(src, { mode: 'debug', format: 'short', lang: 'en' });
  assert.deepEqual(f.error, d.error, src);
  assert.equal(dump(f.env), dump(d.env), src);
  return f;
}

const cases = {
  'acumula no lugar': 'x = [1 2 3; 4 5 6]; y = [0.1 0.2 0.3; 0.4 0.5 0.6]; for k=1:3, x = x + y; end',
  'passo com escala': 'w = [1 2 3]; g = [0.5 -1 NaN]; lr = 0.1; for k=1:4, w = w - lr*g; end',
  'escala à direita e .*': 'w = [1 2 3]; g = [0.5 -1 2]; lr = 0.3; w = w + g*lr; w = w - lr.*g;',
  'tanh de três termos': 'a = [1;2;3]; b = [0.1;-0.2;7]; c = [0;0;-0]; h = tanh(a + b + c); h = tanh(h + b - a);',
  'tanh com produto de matrizes': 'W = [1 2; 3 4]; v = [0.5; -0.25]; b = [0.1; 0.2]; h = tanh(W*v + b + v);',
  'alias x = x + x': 'x = [1 2 3]; x = x + x; x = x - x;',
  'cópia por valor': 'x = [1 2 3]; for k=1:2, x = x + 1; end; y = x; x = x + [1 1 1]; z = x - y;',
  'cópia por valor com índice': 'x = zeros(1,5); x(2) = 3; y = x; x = x + ones(1,5); w = x + y;',
  'captura em função anônima': 'x = [1 2 3]; x = x + 1; f = @() x; x = x + 10; r = f();',
  'função devolve variável': 'function r = g(a)\n r = a + a; r = r + a;\nend\nx = [1 2 3]; y = g(x); x = x + 1; z = g(x);',
  'zero com sinal e NaN': 'a = [0 -0 NaN Inf]; b = [-0 -0 1 -Inf]; c = a + b; d = a - b; e = tanh(a + b + a);',
  'escalar e vazio': 'a = 3; b = [1 2]; c = a + b + 1; d = zeros(0,3); e = d + d; f = 1 + 2 + b;',
  'complexo': 'a = [1+2i 3]; b = [1 2]; c = a + b + a; d = b + b*1i + b;',
  'lógico': 'a = [1 0 1]; l = a > 0; c = l + a; d = a + l + l;',
  'tamanhos diferentes (broadcast)': 'a = [1 2 3]; b = [1;2;3]; c = a + b + 1;',
  'texto': 'a = [1 2 3]; c = a + "ab" + 1;',
  'inteiros declarados': 'int8 x = [100 100]; x = x + [100 100]; y = [1 2]; y = y + y',
};
for (const [name, src] of Object.entries(cases)) {
  test(`soma fundida: ${name}`, async () => { await same(src); });
}

for (const [name, src] of Object.entries({
  'erro de tamanho': 'a = [1 2 3]; b = [1 2]; c = a + b + a;',
  'variável indefinida': 'a = [1 2 3]; c = a + nada + a;',
  'segundo termo com erro': 'a = [1 2 3]; c = a + (1:2)*(1:2) + a;',
})) {
  test(`soma fundida, erro igual: ${name}`, async () => {
    const f = await same(src);
    assert.ok(f.error, 'esperava erro');
  });
}

test('soma fundida: x é reaproveitada só se pertence à variável', async () => {
  const f = await runScript('x = zeros(1,20); x(1) = 1; x = x + 1; y = x; x = x + 1; a = y(1); b = x(1);', { mode: 'fast', format: 'short', lang: 'en' });
  assert.equal(f.env.a, 2);
  assert.equal(f.env.b, 3);
});

test('soma fundida: funções elementares coincidem com Math.tanh em muitos valores', async () => {
  const src = 'rng(3); a = randn(40,50)*3; b = randn(40,50); c = randn(40,50); h = tanh(a + b + c); k = tanh(a - 0.5*b);';
  await same(src);
});
