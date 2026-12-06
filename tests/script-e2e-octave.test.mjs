// Comparação ponta a ponta: scripts inteiros (tradutor + runtime do Script Studio, modo de depuração) contra
// o GNU Octave. Os scripts ficam em tests/script-studio/e2e/*.m e as referências (valor final de cada
// variável) em tests/script-studio/e2e/expected.json, gerado por scripts/build-e2e-refs.mjs.
// Não usa Worker: o módulo emitido é carregado por import() de uma URL data: (só nos testes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';

const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);
const dirE2e = new URL('./script-studio/e2e/', import.meta.url);
const expected = JSON.parse(readFileSync(new URL('expected.json', dirE2e), 'utf8'));
const TOL = 1e-12;

/**
 * Diferenças conhecidas entre o Script Studio e o Octave, mantidas para a suíte ficar verde. Cada uma
 * descreve o comportamento observado; o teste confere que ele continua igual (se mudar, o teste falha e
 * esta entrada deve ser revista). `error`: o script para com este código de erro na linha indicada.
 */
// Diferenças conhecidas em relação ao Octave (cada uma com o erro e a linha). complex() e logical() faltavam no
// registro e foram acrescentados na integração da fase 3 (fn-env.js); hoje os 27 scripts batem.
const KNOWN_DIFFERENCES = [];

/** Tradução + execução de um script; devolve o workspace (env) e o erro de execução, se houver. */
async function runScript(source, name) {
  const tr = translate(source, { mode: 'debug', name, validate: true, validateOptions: { allowedRt: rtNames }, knownVariables: [] });
  assert.ok(tr.ok, `tradução falhou: ${JSON.stringify(tr.errors)}`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(tr.code).toString('base64')}`);
  const env = Object.create(null);
  const io = {
    env,
    decls: Object.create(null),
    format: 'short',
    lang: 'pt-BR',
    write() {},
    display() {},
    publish() {},
    setFormat() {},
    clc() {},
    clearVars() {},
  };
  let error = null;
  try {
    const gen = mod.main(rt, env, io);
    for (let r = gen.next(); !r.done; r = gen.next());
  } catch (e) {
    error = e;
  }
  return { env, error };
}

const num = (x) => (x === 'Inf' ? Infinity : x === '-Inf' ? -Infinity : x === 'NaN' ? NaN : x);

/** Tolerância relativa por elemento; piso absoluto = TOL × maior |elemento finito| da variável. */
function close(a, b, scale) {
  if (Number.isNaN(b)) return Number.isNaN(a);
  if (!Number.isFinite(b)) return a === b;
  return Math.abs(a - b) <= TOL * Math.max(Math.abs(b), scale);
}

/** Confere uma variável do Script Studio contra a referência do Octave. */
function checkVar(name, got, ref) {
  assert.equal(rt.classOf(got), ref.class, `${name}: classe`);
  assert.deepEqual(rt.sizeOf(got), ref.size, `${name}: tamanho`);
  const m = rt.toMatrix(got);
  const re = ref.re.map(num);
  const im = ref.im ? ref.im.map(num) : null;
  assert.equal(m.re.length, re.length, `${name}: número de elementos`);
  // Complexo com parte imaginária zero continua complexo no Script Studio (questão 4): aceito quando o
  // Octave devolve real e a parte imaginária do Script Studio é toda zero.
  if (im) assert.ok(m.im, `${name}: esperava complexo`);
  else if (m.im) assert.ok(m.im.every((v) => v === 0), `${name}: parte imaginária deveria ser zero`);
  const scale = Math.max(...re.concat(im || []).filter(Number.isFinite).map(Math.abs), 0);
  for (let k = 0; k < re.length; k++) {
    assert.ok(close(m.re[k], re[k], scale), `${name}: re[${k}] = ${m.re[k]}, Octave ${re[k]}`);
    if (im) assert.ok(close(m.im[k], im[k], scale), `${name}: im[${k}] = ${m.im[k]}, Octave ${im[k]}`);
  }
}

const scriptFiles = readdirSync(dirE2e).filter((f) => f.endsWith('.m')).sort();

test('toda referência tem um script e vice-versa', () => {
  const ids = scriptFiles.map((f) => f.replace(/\.m$/, ''));
  assert.deepEqual(Object.keys(expected.scripts).sort(), ids.sort());
});

for (const f of scriptFiles) {
  const id = f.replace(/\.m$/, '');
  test(`Octave ${expected.octave}: ${id}`, async () => {
    const ref = expected.scripts[id];
    assert.ok(ref, `sem referência para ${id}`);
    const source = readFileSync(new URL(f, dirE2e), 'utf8');
    const known = KNOWN_DIFFERENCES.find((d) => d.script === id);
    const { env, error } = await runScript(source, id);

    if (known) {
      assert.ok(error, 'diferença conhecida: esperava erro de execução');
      assert.equal(error.code, known.error, `código do erro (${error.message})`);
      assert.equal(error.line, known.line, 'linha do erro');
      return;
    }
    assert.equal(error, null, error && `${error.code}: ${error.message} (linha ${error.line})`);

    const names = Object.keys(env).filter((n) => n !== 'ans').sort();
    assert.deepEqual(names, Object.keys(ref.vars), 'variáveis do workspace');
    for (const name of names) checkVar(name, env[name], ref.vars[name]);
  });
}
