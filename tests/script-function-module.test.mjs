import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileScript, loadModule, createScriptContext, runMain, bindFunction, toRuntime, fromRuntime } from '../assets/js/script/exec/function-module.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fm-'));
let seq = 0;
// Em Node o caminho de Blob não existe: o módulo gerado vai a um arquivo temporário (só em teste).
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('init script: entradas injetadas e variáveis lidas', async () => {
  const c = compileScript('a = 2*x; b = [1 2; 3 4]*a;', { knownVariables: ['x'] });
  assert.ok(c.ok, JSON.stringify(c.errors));
  const mod = await loadModule(c.code, { loader });
  const ctx = createScriptContext();
  const r = await runMain(mod, ctx, { inputs: { x: 3 } });
  assert.ok(r.ok);
  assert.equal(r.vars.a, 6);
  assert.deepEqual(r.vars.b, [[6, 12], [18, 24]]);
  assert.equal(r.vars.x, 3);
});

test('init script: saída, texto ignorado e matriz de entrada', async () => {
  const c = compileScript('disp(7); s = "oi"; y = sum(v);', { knownVariables: ['v'] });
  const ctx = createScriptContext();
  const r = await runMain(await loadModule(c.code, { loader }), ctx, { inputs: { v: [1, 2, 3] } });
  assert.equal(r.vars.y, 6);
  assert.ok(r.skipped.some((s) => s.name === 's'));
  assert.ok(r.output.join('').includes('7'));
});

test('init script: erro de execução é reportado', async () => {
  const c = compileScript('a = naoexiste(1);');
  assert.ok(c.ok || c.errors.length);
  if (c.ok) {
    const r = await runMain(await loadModule(c.code, { loader }), createScriptContext(), {});
    assert.equal(r.ok, false);
    assert.ok(r.error.code);
  }
});

const CTRL = `
function [y, S] = ctrl(u, t, S)
  e = u - t;
  S = S + 0.001*e;
  y = 2*e + 5*S;
end
`;

test('funções: compila uma vez e chama 10000 vezes acumulando estado', async () => {
  const c = compileScript(CTRL, { exportFunctions: ['ctrl'] });
  assert.ok(c.ok, JSON.stringify(c.errors));
  const mod = await loadModule(c.code, { loader });
  assert.ok(Object.isFrozen(mod.__userFunctions));
  const ctx = createScriptContext();
  const call = bindFunction(mod, ctx, 'ctrl', { nargin: 3, nargout: 2 });
  let S = 0, y;
  for (let k = 0; k < 10000; k++) [y, S] = call([1, 0.5, S]);
  assert.ok(Math.abs(S - 10000 * 0.001 * 0.5) < 1e-9);
  assert.ok(Math.abs(y - (2 * 0.5 + 5 * S)) < 1e-9);
});

test('funções: vetores como Float64Array', async () => {
  const c = compileScript('function [y, z] = f(v, k)\n y = v*k;\n z = sum(v);\nend', { exportFunctions: ['f'] });
  const call = bindFunction(await loadModule(c.code, { loader }), createScriptContext(), 'f', { nargout: 2 });
  const [y, z] = call([Float64Array.of(1, 2, 3), 2]);
  assert.deepEqual([...y], [2, 4, 6]);
  assert.equal(z, 6);
});

test('erros: sintaxe e função exportada desconhecida', () => {
  const s = compileScript('a = (1 + ;');
  assert.equal(s.ok, false);
  assert.ok(s.errors.length && s.errors[0].code);
  const u = compileScript(CTRL, { exportFunctions: ['nada'] });
  assert.equal(u.ok, false);
  assert.equal(u.errors[0].code, 'unknownExportFunction');
});

test('segurança: validador continua rejeitando', () => {
  const opts = { mode: 'fast' };
  assert.equal(validateGenerated('export function main(rt, env, io) { eval("1"); }', opts).ok, false);
  assert.equal(validateGenerated('export const __userFunctions = {"a": process};', opts).ok, false);
  assert.equal(validateGenerated('export const __userFunctions = {"a": uf_a};', opts).ok, true);
  assert.equal(validateGenerated('export const evil = 1;', opts).ok, false);
  assert.equal(validateGenerated('export const __userFunctions = {"a": uf_a}; fetch;', opts).ok, false);
});

test('toRuntime/fromRuntime', () => {
  assert.equal(fromRuntime(toRuntime(4)), 4);
  assert.deepEqual(fromRuntime(toRuntime([[1, 2], [3, 4]])), [[1, 2], [3, 4]]);
  assert.deepEqual(fromRuntime(toRuntime(Float64Array.of(1, 2))), [[1], [2]]);
  assert.equal(fromRuntime('abc'), undefined);
});

test('desempenho: 1e5 chamadas de um PI pequeno', async () => {
  const c = compileScript('function [u, I] = pi_ctrl(e, I)\n I = I + 0.001*e;\n u = 2*e + 5*I;\nend', { exportFunctions: ['pi_ctrl'] });
  const call = bindFunction(await loadModule(c.code, { loader }), createScriptContext(), 'pi_ctrl', { nargin: 2, nargout: 2 });
  let I = 0, u;
  const t0 = performance.now();
  for (let k = 0; k < 1e5; k++) [u, I] = call([1, I]);
  const dt = performance.now() - t0;
  console.log(`PI: ${(1e5 / (dt / 1000)).toFixed(0)} chamadas/s (${dt.toFixed(0)} ms)`);
  assert.ok(Math.abs(I - 100) < 1e-6);
});

test('validador: __proto__/constructor como chave e tabela duplicada são rejeitados; translate recusa nomes exportados perigosos', () => {
  const opts = { mode: 'fast' };
  assert.equal(validateGenerated('export const __userFunctions = {"__proto__": uf_a};', opts).ok, false);
  assert.equal(validateGenerated('export const __userFunctions = {"constructor": uf_a};', opts).ok, false);
  assert.equal(validateGenerated('export const __userFunctions = {"a": uf_a};', opts).ok, true);
  assert.equal(validateGenerated('export const __userFunctions = {"a": uf_a};\nexport const __userFunctions = {"a": uf_a};', opts).ok, false);
  for (const n of ['__proto__', 'constructor', 'prototype']) {
    const r = compileScript(`x=1;\nfunction y=${n}(u)\n y=u;\nend`, { exportFunctions: [n] });
    assert.equal(r.ok, false, n);
    assert.match(JSON.stringify(r.errors), /invalidExportFunction|exportada|exported|exportada/i);
  }
});
