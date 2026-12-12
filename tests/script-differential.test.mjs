// Testes diferenciais do EEVL Scripts (docs/SCRIPT-STUDIO.md, seção 10): o mesmo script é traduzido nos dois
// modos (depuração, `function*` com yield; e rápido, função comum sem instrumentação) e executado no Node com o
// mesmo runtime. Deve dar o mesmo workspace final (classe, tamanho e cada elemento, comparados com Object.is),
// a mesma saída explícita de print/disp/fprintf, o mesmo erro (código, linha, função e mensagem) e as mesmas
// variáveis publicadas. A única diferença esperada é a exibição implícita (sem `;`), que não é comparada.
//
// Corpus: tests/script-studio/e2e/*.m e tests/script-studio/differential/*.m. Também há um fuzz com expressões
// aleatórias pequenas (semente fixa). Se o modo rápido ainda não existir (translate devolve `unsupportedMode`),
// o lado rápido de cada caso é marcado como ignorado; o lado de depuração roda sempre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';

const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);
const dirE2e = new URL('./script-studio/e2e/', import.meta.url);
const dirDiff = new URL('./script-studio/differential/', import.meta.url);

/**
 * Erros esperados nos scripts do corpus diferencial: o script deve parar com este código, nesta linha (e,
 * quando indicado, nesta função). Os dois modos têm de bater entre si de qualquer forma; isto só garante que
 * o erro intencional de cada script é mesmo o que se queria testar.
 */
const EXPECTED_ERRORS = {
  'd07-violacao-tamanho-fixo': { code: 'declSize', line: 6 },
  'd08-violacao-declaracao-classe': { code: 'declClass', line: 5 },
  'd10-erro-dentro-funcao': { code: 'userError', line: 9, func: 'checa' },
  'd11-erro-apos-chamada': { code: 'indexOutOfBounds', line: 6 },
  'd12-sqrt-negativo': { code: 'domainError', line: 5 },
  'd26-error-proposital': { code: 'userError', line: 8 },
};

/** Preparação do runtime antes de cada execução: mesma sessão fictícia, saídas e avisos zerados. */
function prepareRuntime(out) {
  rt.setSession({
    format: () => 'short',
    setFormat() {},
    lang: () => 'pt-BR',
    clc() {},
    clearVars() {},
    variableNames: () => [],
  });
  rt.setOutputSink((t) => out.push(t));
  rt.resetWarningState();
  rt.resetRandom();
}

const dataUrl = (code) => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;

/** Tradução de um script no modo dado, com validação ligada (rede de segurança do gerador). */
function translateMode(source, name, mode) {
  return translate(source, {
    mode,
    name,
    validate: true,
    validateOptions: { allowedRt: rtNames },
    knownVariables: [],
  });
}

const isUnsupportedMode = (tr) => !tr.ok && tr.errors.length > 0 && tr.errors[0].code === 'unsupportedMode';

/** Erro de execução normalizado para comparação: código, linha, função e mensagem. */
function normalizeError(e) {
  if (e === null || e === undefined) return null;
  return {
    code: e.code ?? `js:${e.name ?? typeof e}`,
    line: e.line ?? null,
    func: e.func ?? null,
    message: e.message === undefined ? String(e) : String(e.message),
  };
}

/**
 * Executa um módulo traduzido. Modo 'debug': consome o gerador até o fim. Modo 'fast': chamada síncrona.
 * io falso: display registra mas não escreve (exibição implícita é a diferença permitida); publish registra
 * o nome; write acrescenta ao texto de saída, como o sink de fprintf.
 */
async function execute(tr, mode) {
  const mod = await import(dataUrl(tr.code));
  const env = Object.create(null);
  const decls = Object.create(null);
  const out = [];
  const displays = [];
  const published = [];
  const io = {
    env,
    decls,
    format: 'short',
    lang: 'pt-BR',
    write(text) { out.push(text); },
    display(name) { displays.push(name); },
    publish(name) { published.push(name); },
    setFormat() {},
    clc() {},
    clearVars() {},
  };
  prepareRuntime(out);
  let error = null;
  try {
    if (mode === 'debug') {
      const gen = mod.main(rt, env, io);
      for (let r = gen.next(); !r.done; r = gen.next());
    } else {
      mod.main(rt, env, io);
    }
  } catch (e) {
    error = normalizeError(e);
  }
  return { env, out: out.join(''), published, displays, error };
}

/**
 * Compara dois valores do runtime elemento a elemento (Object.is: NaN igual a NaN, 0 diferente de -0).
 * Devolve null se iguais, ou uma descrição da primeira diferença. Funções (handles) são comparadas só pelo
 * tipo: a identidade dos fechamentos é própria de cada modo.
 */
function diffValue(a, b, path, depth = 0) {
  if (depth > 50) return `${path}: estrutura profunda demais`;
  if (typeof a === 'function' || typeof b === 'function') {
    return typeof a === typeof b ? null : `${path}: ${typeof a} vs ${typeof b}`;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return Object.is(a, b) ? null : `${path}: ${describePrim(a)} vs ${describePrim(b)}`;
  }
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b)) return `${path}: vetor tipado de um lado só`;
    if (a.length !== b.length) return `${path}: comprimento ${a.length} vs ${b.length}`;
    for (let k = 0; k < a.length; k++) {
      if (!Object.is(a[k], b[k])) return `${path}[${k}]: ${describePrim(a[k])} vs ${describePrim(b[k])}`;
    }
    return null;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array de um lado só`;
  // `owner` (posse exclusiva, detalhe interno da escrita sem cópia) não é observável pelo usuário: fora da comparação.
  const ka = Object.keys(a).filter((k) => k !== 'owner').sort();
  const kb = Object.keys(b).filter((k) => k !== 'owner').sort();
  if (ka.join('\u0000') !== kb.join('\u0000')) return `${path}: chaves [${ka}] vs [${kb}]`;
  for (const k of ka) {
    const d = diffValue(a[k], b[k], `${path}.${k}`, depth + 1);
    if (d) return d;
  }
  return null;
}

function describePrim(x) {
  if (typeof x === 'number') return Object.is(x, -0) ? '-0' : String(x);
  if (typeof x === 'string') return JSON.stringify(x);
  return String(x);
}

function safeClass(v, rtx) {
  try { return rtx.classOf(v); } catch { return '?'; }
}

/** Compara dois workspaces finais: mesmas variáveis, mesma classe e tamanho, mesmos valores. */
function diffEnv(envA, envB) {
  const na = Object.keys(envA).sort();
  const nb = Object.keys(envB).sort();
  if (na.join(',') !== nb.join(',')) return `variáveis [${na.join(', ')}] vs [${nb.join(', ')}]`;
  for (const n of na) {
    const va = envA[n];
    const vb = envB[n];
    const ca = safeClass(va, rt);
    const cb = safeClass(vb, rt);
    if (ca !== cb) return `${n}: classe ${ca} vs ${cb}`;
    const d = diffValue(va, vb, n);
    if (d) return d;
  }
  return null;
}

/** Compara uma execução de depuração com uma de modo rápido. Lança AssertionError na primeira diferença. */
function assertSameRun(dbg, fast, label) {
  assert.deepEqual(fast.error, dbg.error, `${label}: erro (depuração ${JSON.stringify(dbg.error)}, rápido ${JSON.stringify(fast.error)})`);
  assert.equal(fast.out, dbg.out, `${label}: saída explícita`);
  assert.deepEqual(fast.published, dbg.published, `${label}: variáveis publicadas`);
  const d = diffEnv(dbg.env, fast.env);
  assert.equal(d, null, `${label}: workspace final diferente (${d})`);
}

/** Erro interno do JavaScript (bug do gerador ou do runtime) não é resultado esperado de nenhum script. */
function assertNoInternalError(run, label) {
  if (run.error) assert.ok(!/^js:|internalError/.test(run.error.code), `${label}: erro interno ${run.error.code}: ${run.error.message}`);
}

// ---------------------------------------------------------------------------------------------------------
// Corpus: e2e + differential
// ---------------------------------------------------------------------------------------------------------

function listCorpus() {
  const items = [];
  for (const [dir, tag] of [[dirE2e, 'e2e'], [dirDiff, 'diff']]) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.m')).sort()) {
      items.push({ id: f.replace(/\.m$/, ''), tag, url: new URL(f, dir) });
    }
  }
  return items;
}

const corpus = listCorpus();

// Modo rápido disponível? Um script mínimo basta para decidir; o resultado aparece no relatório de testes.
const fastProbe = translateMode('x = 1;', 'probe', 'fast');
const FAST_AVAILABLE = !isUnsupportedMode(fastProbe);

test('modo rápido: disponibilidade declarada', () => {
  if (!FAST_AVAILABLE) {
    assert.ok(isUnsupportedMode(fastProbe), 'modo rápido ausente deve responder unsupportedMode');
    return;
  }
  assert.ok(fastProbe.ok, `modo rápido: ${JSON.stringify(fastProbe.errors)}`);
});

test('corpus diferencial: todo caso com erro esperado tem script e vice-versa', () => {
  const ids = new Set(corpus.filter((c) => c.tag === 'diff').map((c) => c.id));
  for (const id of Object.keys(EXPECTED_ERRORS)) assert.ok(ids.has(id), `erro esperado sem script: ${id}`);
});

for (const item of corpus) {
  test(`diferencial [${item.tag}] ${item.id}`, async (t) => {
    const source = readFileSync(item.url, 'utf8');
    // Lado de depuração: sempre roda.
    const trDbg = translateMode(source, item.id, 'debug');
    assert.ok(trDbg.ok, `tradução (depuração): ${JSON.stringify(trDbg.errors)}`);
    const dbg = await execute(trDbg, 'debug');
    assertNoInternalError(dbg, 'depuração');

    const exp = EXPECTED_ERRORS[item.id];
    if (exp) {
      assert.ok(dbg.error, 'esperava erro de execução');
      assert.equal(dbg.error.code, exp.code, `código do erro (${dbg.error.message})`);
      assert.equal(dbg.error.line, exp.line, 'linha do erro');
      if (exp.func !== undefined) assert.equal(dbg.error.func, exp.func, 'função do erro');
    } else {
      assert.equal(dbg.error, null, dbg.error && `${dbg.error.code}: ${dbg.error.message} (linha ${dbg.error.line})`);
    }

    // Lado rápido: ignorado enquanto o modo não existir.
    const trFast = translateMode(source, item.id, 'fast');
    if (isUnsupportedMode(trFast)) {
      t.skip('modo rápido ainda não implementado (unsupportedMode)');
      return;
    }
    assert.ok(trFast.ok, `tradução (rápido): ${JSON.stringify(trFast.errors)}`);
    const fast = await execute(trFast, 'fast');
    assertNoInternalError(fast, 'rápido');
    assertSameRun(dbg, fast, item.id);
  });
}

// ---------------------------------------------------------------------------------------------------------
// Fuzz: expressões aleatórias pequenas (escalares e matrizes), operadores e indexação. Semente fixa.
// ---------------------------------------------------------------------------------------------------------

function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FUZZ_SEED = 20261128;
const FUZZ_COUNT = 200;

/** Gera um script de prelúdio fixo mais algumas linhas aleatórias. */
function genFuzzScript(rnd) {
  const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const scalarLit = () => {
    const k = rnd();
    if (k < 0.5) return String(int(0, 6));
    if (k < 0.75) return (int(1, 9) / 4).toString();
    return `(${int(-4, -1)})`;
  };
  const scalarVars = ['a', 'b', 'c'];
  const matVars = ['m', 'n', 'v'];

  // Expressão escalar ou matricial, com profundidade limitada.
  const atom = (matrix) => {
    const k = rnd();
    if (matrix) {
      if (k < 0.5) return pick(matVars);
      if (k < 0.6) return pick(['[1 2; 3 4]', '[2 0; 0 1]', '[1 -1 2]', '[0.5; 1.5]']);
      return `${pick(matVars)}'`;
    }
    if (k < 0.35) return pick(scalarVars);
    if (k < 0.5) return scalarLit();
    if (k < 0.6) return `${pick(matVars)}(${int(1, 3)})`;
    if (k < 0.68) return `${pick(matVars)}(end)`;
    if (k < 0.75) return `numel(${pick(matVars)})`;
    if (k < 0.82) return `sum(${pick(matVars)})`;
    return scalarLit();
  };
  const expr = (depth, matrix) => {
    if (depth <= 0 || rnd() < 0.3) return atom(matrix);
    const kind = rnd();
    if (kind < 0.12) return `-${expr(depth - 1, matrix)}`;
    if (kind < 0.2) return `abs(${expr(depth - 1, matrix)})`;
    if (kind < 0.26) return `max(${expr(depth - 1, matrix)})`;
    if (kind < 0.3) return `(${expr(depth - 1, matrix)})`;
    const op = matrix
      ? pick(['+', '-', '.*', '*', './', '.^'])
      : pick(['+', '-', '*', '/', '^', '==', '<', '>=', '~=', '&', '|', '.^']);
    return `${expr(depth - 1, matrix)} ${op} ${expr(depth - 1, matrix)}`;
  };
  const lines = [
    '% fuzz',
    `a = ${scalarLit()};`,
    `b = ${scalarLit()};`,
    `c = ${scalarLit()};`,
    'm = [1 2; 3 4];',
    'n = [0.5 -1; 2 0];',
    'v = [1 -2 3];',
  ];
  const steps = int(3, 7);
  for (let s = 0; s < steps; s++) {
    const r = rnd();
    const end = rnd() < 0.2 ? '' : ';';
    if (r < 0.45) lines.push(`r${s} = ${expr(int(1, 3), false)}${end}`);
    else if (r < 0.7) lines.push(`q${s} = ${expr(int(1, 3), true)}${end}`);
    else if (r < 0.8) lines.push(`disp(${expr(int(1, 2), false)});`);
    else if (r < 0.9) lines.push(`${pick(matVars)}(${int(1, 5)}) = ${expr(1, false)};`);
    else lines.push(`${pick(matVars)}(${int(1, 2)}, ${int(1, 2)}) = ${expr(1, false)};`);
  }
  return lines.join('\n') + '\n';
}

const fuzzRnd = mulberry32(FUZZ_SEED);
const fuzzScripts = Array.from({ length: FUZZ_COUNT }, () => genFuzzScript(fuzzRnd));

test('fuzz: geração determinística', () => {
  const again = mulberry32(FUZZ_SEED);
  assert.equal(genFuzzScript(again), fuzzScripts[0]);
  assert.equal(new Set(fuzzScripts).size > FUZZ_COUNT / 2, true, 'scripts aleatórios demais repetidos');
});

fuzzScripts.forEach((source, k) => {
  test(`fuzz ${String(k).padStart(3, '0')}: ${source.split('\n')[1]}`, async (t) => {
    const id = `fuzz${k}`;
    const trDbg = translateMode(source, id, 'debug');
    assert.ok(trDbg.ok, `tradução (depuração): ${JSON.stringify(trDbg.errors)}\n${source}`);
    const dbg = await execute(trDbg, 'debug');
    assertNoInternalError(dbg, 'depuração');

    const trFast = translateMode(source, id, 'fast');
    if (isUnsupportedMode(trFast)) {
      t.skip('modo rápido ainda não implementado (unsupportedMode)');
      return;
    }
    assert.ok(trFast.ok, `tradução (rápido): ${JSON.stringify(trFast.errors)}\n${source}`);
    const fast = await execute(trFast, 'fast');
    assertNoInternalError(fast, 'rápido');
    assertSameRun(dbg, fast, `${id}\n${source}`);
  });
});
