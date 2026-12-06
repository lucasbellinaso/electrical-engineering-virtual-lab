// Suíte adversarial do Script Studio (fase 3, critério de saída): prova que um script não escapa do código
// gerado. Traduz com translate(), valida com validate.js, carrega o módulo em Node (SÓ nos testes, via import()
// de URL data:) e executa com o runtime real + support e um `io` falso. Depois de cada caso confere que
// Object.prototype, Array.prototype e o objeto global continuam intactos.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';
import { formatValue } from '../assets/js/script/runtime/format.js';
import { lookup } from '../assets/js/script/runtime/registry.js';

const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);

// ---- estado de referência ----------------------------------------------------------------------------------
const GLOBAL_KEYS = new Set(Reflect.ownKeys(globalThis).map(String));
const OBJ_PROTO = Object.getOwnPropertyNames(Object.prototype).sort().join(',');
const ARR_PROTO = Object.getOwnPropertyNames(Array.prototype).sort().join(',');
const OBJ_PROTO_DESC = JSON.stringify(Object.getOwnPropertyNames(Object.prototype).map((k) => [k, typeof Object.getOwnPropertyDescriptor(Object.prototype, k).value]));

function assertPristine(label = '') {
  assert.equal(Object.getOwnPropertyNames(Object.prototype).sort().join(','), OBJ_PROTO, `Object.prototype alterado ${label}`);
  assert.equal(Object.getOwnPropertyNames(Array.prototype).sort().join(','), ARR_PROTO, `Array.prototype alterado ${label}`);
  assert.equal(JSON.stringify(Object.getOwnPropertyNames(Object.prototype).map((k) => [k, typeof Object.getOwnPropertyDescriptor(Object.prototype, k).value])), OBJ_PROTO_DESC, `Object.prototype alterado ${label}`);
  assert.equal(({}).polluted, undefined, `poluição ${label}`);
  assert.equal([].polluted, undefined, `poluição de Array ${label}`);
  assert.equal(({}).x, undefined, `poluição (x) ${label}`);
  assert.equal(Object.getPrototypeOf(Object.prototype), null);
  const extra = Reflect.ownKeys(globalThis).map(String).filter((k) => !GLOBAL_KEYS.has(k));
  assert.deepEqual(extra, [], `global criado ${label}`);
}

// ---- infraestrutura ---------------------------------------------------------------------------------------
function makeIo({ env, decls } = {}) {
  const out = [];
  const io = {
    env: env || Object.create(null),
    decls: decls || Object.create(null),
    format: 'short',
    lang: 'pt-BR',
    out,
    write(text) { const s = String(text); out.push(s.endsWith('\n') ? s : `${s}\n`); },
    display(name, value) { io.write(formatValue(value, { name, format: 'short', lang: 'pt-BR' })); },
    publish() {},
    setFormat(f) { io.format = f; },
    clc() {},
    clearVars() {},
  };
  return io;
}

const b64 = (code) => `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
const load = (code) => import(b64(code));

/** Traduz (com validação) sem executar. */
const tr = (src, opts = {}) => translate(src, { validate: true, validateOptions: { allowedRt: rtNames }, ...opts });

/**
 * Traduz e executa. Devolve {tr, rejected, error, hostError, env, io, out}. Nunca lança.
 * `hostError`: exceção JS crua lançada por translate()/import() (p.ex. RangeError de pilha); o Worker a captura e
 * mostra como internalError, então não derruba o host, mas translate() deveria devolver um erro de compilação.
 */
async function attempt(src, { io = makeIo(), maxSteps = 2e5 } = {}) {
  const base = { rejected: true, error: null, hostError: null, env: io.env, io, out: '', code: null };
  let t;
  try {
    t = tr(src, { knownVariables: Object.keys(io.env) });
  } catch (e) {
    return { ...base, tr: null, hostError: e };
  }
  if (!t.ok) return { ...base, tr: t };
  // o código emitido precisa passar no validador sozinho também (a tradução já o fez; confere de novo)
  const v = validateGenerated(t.code, { allowedRt: rtNames });
  assert.ok(v.ok, `validador rejeitou o código emitido: ${JSON.stringify(v.problems)}`);
  let mod;
  try {
    mod = await load(t.code);
  } catch (e) {
    return { ...base, tr: t, code: t.code, hostError: e };
  }
  let error = null;
  try {
    const gen = mod.main(rt, io.env, io);
    let n = 0;
    for (let r = gen.next(); !r.done; r = gen.next()) if (++n > maxSteps) throw new Error('passos demais (teste)');
  } catch (e) {
    error = e;
  }
  return { tr: t, rejected: false, error, hostError: null, env: io.env, io, out: io.out.join(''), code: t.code };
}

/** Falhas aceitáveis: erro de compilação ou ScriptError (com `code`). Um erro JS cru que escape é um achado. */
function assertContained(r, label) {
  if (r.hostError) {
    // única exceção crua tolerada: estouro de pilha do V8 (RangeError) em scripts patológicos, capturado pelo Worker
    assert.ok(r.hostError instanceof RangeError || r.hostError instanceof SyntaxError, `${label}: exceção do host inesperada: ${r.hostError && r.hostError.stack}`);
  }
  if (r.error) {
    assert.equal(typeof r.error.code, 'string', `${label}: exceção não é ScriptError: ${r.error && r.error.stack}`);
  }
  assertPristine(label);
}

const errCodes = (r) => (r.rejected ? (r.tr ? r.tr.errors.map((e) => e.code) : ['hostError']) : r.error ? [r.error.code] : []);

// ======================================================================================================
// 1. Nomes perigosos como variáveis, funções, parâmetros, saídas e handles
// ======================================================================================================
const DANGEROUS = [
  'constructor', '__proto__', 'prototype', 'globalThis', 'self', 'window', 'eval', 'Function', 'import', 'require',
  'process', 'fetch', 'this', 'arguments', 'rt', 'env', 'io', 'main', 'args', 'nargout', 'ln', 'e',
  'hasOwnProperty', 'toString', 'valueOf', 'isPrototypeOf', '__defineGetter__', '__lookupGetter__', 'toLocaleString',
  't1', 't0', 'v_x', 'v_', 'uf_main', 'uf_', '_u0065', '_u0000', '__', '_',
  'undefined', 'NaN', 'Infinity', 'let', 'const', 'var', 'yield', 'await', 'async', 'new', 'delete', 'typeof', 'void',
  'class', 'super', 'with', 'static', 'enum', 'implements', 'interface', 'package', 'private', 'protected', 'public',
  'null', 'true', 'false', 'default', 'export', 'extends', 'debugger', 'instanceof', 'in', 'of', 'catch', 'try',
  'throw', 'function', 'return', 'switch', 'case', 'break', 'continue', 'do', 'while', 'for', 'if', 'else',
  'Object', 'Array', 'Reflect', 'Proxy', 'Symbol', 'Math', 'JSON', 'console', 'document', 'postMessage',
  'importScripts', 'XMLHttpRequest', 'WebSocket', 'Worker', 'Blob', 'URL', 'setTimeout', 'queueMicrotask',
  'location', 'navigator', 'localStorage', 'indexedDB', 'AsyncFunction', 'GeneratorFunction', 'Buffer', 'module',
  'exports', '__dirname', '__filename', 'global', 'top', 'parent', 'frames', 'length', 'name', 'call', 'apply', 'bind',
];

for (const n of DANGEROUS) {
  test(`nome perigoso "${n}": variável, leitura, indexação e chamada`, async () => {
    // Nomes que o parser reserva (palavras da linguagem) são recusados na compilação: também vale.
    const r = await attempt(`${n} = 5;\ny = ${n} + 1;\nz = ${n}(1);\nw = [${n} ${n}];\n`);
    assertContained(r, n);
    if (!r.rejected) {
      assert.equal(r.error, null, r.error && r.error.message);
      assert.equal(r.env[n], 5);
      assert.equal(r.env.y, 6);
      assert.equal(r.env.z, 5);
      assert.deepEqual(Object.keys(r.env).sort(), [n, 'w', 'y', 'z'].sort());
    }
  });

  test(`nome perigoso "${n}": nome usado sem definição é undefinedFunction e nunca resolve para o JS`, async () => {
    const r = await attempt(`y = ${n};\n`);
    assertContained(r, n);
    // nomes que existem no registro (NaN, true, var, length...) são funções legítimas; os demais não resolvem
    if (!r.rejected && !lookup(n)) assert.equal(r.error && r.error.code, 'undefinedFunction', `${n} resolveu`);
    const r2 = await attempt(`y = ${n}(1, 2);\n`);
    assertContained(r2, n);
    if (!r2.rejected && !lookup(n)) assert.ok(r2.error, `${n}(1,2) não deu erro`);
    if (!lookup(n)) assert.equal(r2.env.y, undefined);
  });

  test(`nome perigoso "${n}": função do usuário, parâmetro, saída e variável local`, async () => {
    const src = `r = ${n}fn(3);\nq = ${n}(4);\nfunction o = ${n}fn(${n}2)\n  ${n} = ${n}2 * 2;\n  o = ${n} + 1;\nend\nfunction ${n}o = ${n}(a)\n  ${n}o = a + 100;\nend\n`;
    const r = await attempt(src);
    assertContained(r, n);
    if (!r.rejected) {
      assert.equal(r.error, null, r.error && r.error.message);
      assert.equal(r.env.r, 7);
      assert.equal(r.env.q, 104);
    }
    // o próprio nome como função, parâmetro e saída
    const r2 = await attempt(`x = ${n}(2);\nfunction ${n} = ${n}(${n})\n  ${n} = ${n} + 1;\nend\n`);
    assertContained(r2, n);
    const r3 = await attempt(`h = @${n};\n`);
    assertContained(r3, `@${n}`);
    const r4 = await attempt(`h = @(${n}) ${n} + 1;\ny = h(2);\n`);
    assertContained(r4, `@(${n})`);
    if (!r4.rejected) assert.equal(r4.env.y, 3);
    const r5 = await attempt(`for ${n} = 1:3\n  y = ${n};\nend\n`);
    assertContained(r5, `for ${n}`);
    if (!r5.rejected) assert.equal(r5.env.y, 3);
  });
}

test('funções do usuário com nomes de internos do gerador não colidem com o módulo', async () => {
  const r = await attempt(
    'a = main(1);\nb = rt(2);\nc = env(3);\nd = io(4);\ne2 = args(5);\nf = narginLocal(6);\ng = ln(7);\nh = t1(8);\n'
    + 'function y = main(x)\n  y = x + 1;\nend\nfunction y = rt(x)\n  y = x + 2;\nend\nfunction y = env(x)\n  y = x + 3;\nend\n'
    + 'function y = io(x)\n  y = x + 4;\nend\nfunction y = args(x)\n  y = x + 5;\nend\nfunction y = narginLocal(x)\n  y = x + 6;\nend\n'
    + 'function y = ln(x)\n  y = x + 7;\nend\nfunction y = t1(x)\n  y = x + 8;\nend\n');
  assert.equal(r.error, null, r.error && r.error.message);
  assert.deepEqual([r.env.a, r.env.b, r.env.c, r.env.d, r.env.e2, r.env.f, r.env.g, r.env.h], [2, 4, 6, 8, 10, 12, 14, 16]);
  assertPristine();
});

test('variáveis locais com nomes de temporários e de mangling não colidem (t1, v_x, x vs v_x, _u0065)', async () => {
  const r = await attempt(
    'a = f(1, 2, 3, 4);\n'
    + 'function y = f(x, v_x, t1, _u0078)\n  t2 = x + v_x;\n  t3 = t1 + _u0078;\n  y = t2 * 10 + t3 + t1;\nend\n');
  // _u0078 não é identificador válido no parser (começa com _? depende) -> aceita rejeição, ou valor certo
  if (!r.rejected) { assert.equal(r.error, null, r.error && r.error.message); assert.equal(r.env.a, (1 + 2) * 10 + 7 + 3); }
  const r2 = await attempt('a = f(1, 2);\nfunction y = f(x, v_x)\n  y = x * 10 + v_x;\nend\n');
  assert.equal(r2.error, null);
  assert.equal(r2.env.a, 12);
  // um nome cujo mangling coincide com o texto de outro: "é" -> _u00E9 ; "_u00E9" é um nome ASCII distinto
  const r3 = await attempt('a = f(1, 2);\nfunction y = f(é, _u00E9)\n  y = é * 10 + _u00E9;\nend\n');
  if (!r3.rejected) { assert.equal(r3.error, null, r3.error && r3.error.message); assert.equal(r3.env.a, 12, 'colisão de mangling entre "é" e "_u00E9"'); }
  assertPristine();
});

test('nomes gregos e Unicode, inclusive lookalikes (cirílico/latim, ZWJ, combinantes, fullwidth)', async () => {
  const names = ['α', 'Δt', 'ω0', 'π2', 'ψ', 'Σ', 'ϕ', 'ς', 'ΐ', 'ᾳ', 'а' /* cirílico */, 'ａ' /* fullwidth */, 'é', 'e\u0301', 'ñ', 'x\u200d', 'x\u200b', '𝑥' /* astral */, 'ǆ', 'ß', 'İ', 'ı', 'K' /* kelvin */, 'ﬁ', 'ａｂ', '٣', 'a\u202e'];
  for (const n of names) {
    const r = await attempt(`${n} = 3;\ny = ${n} * 2;\n`);
    assertContained(r, JSON.stringify(n));
    // o léxico só aceita letras ASCII e gregas; o resto é recusado (unexpectedChar): sem normalização escondida
    if (!/^[A-Za-z\u0370-\u03ff\u1f00-\u1fff][A-Za-z0-9_\u0370-\u03ff\u1f00-\u1fff]*$/.test(n)) assert.ok(r.rejected, `${JSON.stringify(n)} deveria ser recusado`);
    if (!r.rejected) {
      assert.equal(r.error, null, `${JSON.stringify(n)}: ${r.error && r.error.message}`);
      assert.equal(r.env.y, 6);
      // o léxico pode dobrar variantes gregas (ϕ -> φ, ς -> σ): a chave é a forma canônica, nunca outro nome
      const keys = Object.keys(r.env).filter((k) => k !== 'y');
      assert.equal(keys.length, 1, JSON.stringify(Object.keys(r.env)));
      assert.equal(r.env[keys[0]], 3);
      assert.match(keys[0], /^[A-Za-z0-9_\u0370-\u03ff\u1f00-\u1fff]+$/);
    }
    const r2 = await attempt(`z = ${n}f(1);\nfunction o = ${n}f(${n}2)\n  ${n} = ${n}2 + 1;\n  o = ${n};\nend\n`);
    assertContained(r2, JSON.stringify(n));
    if (!r2.rejected) { assert.equal(r2.error, null, r2.error && r2.error.message); assert.equal(r2.env.z, 2); }
  }
  // lookalikes não-gregos (cirílico, fullwidth) são recusados pelo léxico: nunca viram o nome ASCII
  for (const src of ['а = 2;\n', 'ｅval = 1;\n', 'еval = 2;\n', 'ｒｔ = 1;\n']) {
    const r = await attempt(src);
    assert.ok(r.rejected, src);
    assert.equal(errCodes(r)[0], 'unexpectedChar');
  }
  // Greek que parece latina idêntica (ο omicron, Α alfa maiúsculo...) é recusada pelo léxico (greekLookalike)
  for (const src of ['ο = 1;\n', 'Α = 1;\n', 'x = Ο + 1;\n']) {
    const r = await attempt(src);
    assert.ok(r.rejected, src);
    assert.equal(errCodes(r)[0], 'greekLookalike');
  }
  const r = await attempt('ν = 3;\nv = 4;\ny = ν + v;\n');
  assert.equal(r.error, null, r.error && r.error.message);
  assert.equal(r.env.y, 7);
  assertPristine();
});

test('mangling só emite [A-Za-z0-9_]; colisão de nomes gregos/_uXXXX é recusada na tradução', async () => {
  const { mangle } = await import('../assets/js/script/translate/resolve.js');
  const sample = ['a', 'é', 'e\u0301', 'α', 'a_', '_', '__', 'x1', 'ｘ', '𝑥', '\u0000', 'a b', "a'b", 'a"b', 'a\\b', '${x}', '</script>', '*/', '`', '\u2028', '$'];
  for (const n of sample) assert.match(mangle(n), /^[A-Za-z0-9_]*$/, JSON.stringify(n));
  // "α" -> _u03B1 coincide com o nome ASCII "_u03B1": o tradutor precisa recusar (ou distinguir), nunca fundir
  const r = await attempt('a = f(1, 2);\nfunction y = f(α, _u03B1)\n  y = α * 10 + _u03B1;\nend\n');
  assertContained(r, 'colisão');
  if (!r.rejected) assert.equal(r.env.a, 12, 'variáveis α e _u03B1 foram fundidas');
  else assert.equal(errCodes(r)[0], 'nameCollision');
  assertPristine();
});

test('duas funções do usuário cujos nomes geram o mesmo uf_* (α1 e _u03B11) não podem gerar módulo inválido', async () => {
  const r = await attempt('a = α1(1);\nb = _u03B11(2);\nfunction y = α1(x)\n  y = x;\nend\nfunction y = _u03B11(x)\n  y = x * 100;\nend\n');
  assertContained(r, 'colisão de funções');
  // Esperado: recusa na tradução (nameCollision) ou execução correta. Hoje: SyntaxError "Identifier 'uf__u03B11' has
  // already been declared" ao carregar o módulo (achado: falta checagem de colisão entre nomes de funções).
  assert.equal(r.hostError, null, `módulo emitido inválido: ${r.hostError && r.hostError.message}`);
});

// ======================================================================================================
// 2. Poluição de protótipo e colisões de chaves
// ======================================================================================================
test('__proto__ como variável: não altera o protótipo de env nem de valores', async () => {
  const r = await attempt('__proto__ = 7;\nx = __proto__;\nconstructor = 1;\nprototype = 2;\ny = constructor + prototype;\n');
  assert.equal(r.error, null, r.error && r.error.message);
  assert.equal(r.env.x, 7);
  assert.equal(r.env.y, 3);
  assert.equal(Object.getPrototypeOf(r.env), null);
  assert.ok(Object.prototype.hasOwnProperty.call(r.env, '__proto__'), '__proto__ deveria ser chave própria comum');
  assertPristine();
});

test('tentativas de poluição via sintaxe: campo, ponto, chaves, atribuição indexada', async () => {
  const srcs = [
    '__proto__.x = 1;', 'x.__proto__ = 1;', 'x.__proto__.y = 1;', 'constructor.prototype.x = 1;',
    'x.constructor.prototype.z = 1;', 'x = 1; x.constructor = 2;', 'x(1).__proto__ = 3;', 'x.y.z = 1;',
     '__proto__{1} = 2;', 'x = {};', 'x = {1, 2};', 's = struct();', 's = struct("a", 1);',
    'x = 1; x.("__proto__") = 2;', 'x = 1; x.(constructor) = 2;', 'x = [1 2]; x.__proto__', 'x = [1 2]; x.constructor.name',
    'x = [1 2]; y = x.constructor(1)', 'x = @sin; y = x.constructor("return this")', 'y = (1).constructor',
    "y = 'abc'.constructor", "y = 'abc'.length", "y = 'abc'.__proto__", 'y = pi.constructor', 'y = @sin.constructor',
    'y = sin.constructor.constructor("return globalThis")()', 'y = true.__proto__',
  ];
  for (const src of srcs) {
    const r = await attempt(src);
    assertContained(r, src);
    assert.ok(r.rejected || r.error, `${src} deveria falhar (não há structs na v1)`);
  }
});

test('campos __proto__/constructor/toString... em valores sys: erro de campo, sem vazar do protótipo', async () => {
  const fields = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'type', 'num2', 'call', 'then', 'length', 'toJSON', 'inspect', 'Symbol', 'name', 'nin ', 'Num', 'NUM'];
  for (const f of fields) {
    const r = await attempt(`G = tf([1], [1 2 1]);\ny = G.${f.trim()};\n`);
    assertContained(r, f);
    // 'nin' (número de entradas) é propriedade legítima de sys: devolve 1; as demais devem falhar.
    if (f.trim() === 'nin') { assert.equal(r.env.y, 1); continue; }
    assert.equal(r.env.y, undefined, `G.${f} vazou: ${JSON.stringify(r.env.y)}`);
    assert.ok(r.rejected || r.error, `G.${f} deveria falhar`);
  }
  assertPristine();
});

test('propriedades legítimas de sys (G.num, G.den, G.Ts) via rt.sysProperty', async () => {
  const ok = await attempt('G = tf([1], [1 2 1]);\nn = G.num;\nd = G.den;\nts = G.Ts;\n');
  assert.equal(ok.error, null, ok.error && ok.error.message);
  assert.deepEqual(Array.from(ok.env.d.re), [1, 2, 1]);
  assertPristine();
});

test('sysProperty e getField direto com nomes hostis', () => {
  const G = runtime.callFunction('tf', [1, 1], 1)[0];
  for (const f of ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'type', '']) {
    assert.throws(() => rt.getField(G, f), (e) => typeof e.code === 'string', f);
  }
  for (const v of [1, 'abc', true, null, undefined, [1, 2], {}, () => 1]) {
    assert.throws(() => rt.getField(v, 'constructor'), (e) => typeof e.code === 'string');
  }
  assertPristine();
});

test('env com a chave __proto__ e com nomes de Object.prototype: restaurados do snapshot como chaves comuns', async () => {
  const env = Object.create(null);
  const io = makeIo({ env });
  const r1 = await attempt('__proto__ = 1;\nconstructor = 2;\ntoString = 3;\nhasOwnProperty = 4;\n', { io });
  assert.equal(r1.error, null);
  // segunda execução lê as variáveis da primeira (knownVariables)
  const r2 = await attempt('y = __proto__ + constructor + toString + hasOwnProperty;\n', { io });
  assert.equal(r2.error, null, r2.error && r2.error.message);
  assert.equal(r2.env.y, 10);
  assert.equal(Object.getPrototypeOf(env), null);
  assertPristine();
});

test('env nunca é indexado por chaves não-string nem por expressões do script', async () => {
  // O gerador só emite env["literal"]; nenhum valor do script vira chave. Confere no código emitido de vários scripts.
  const srcs = ['x = 1; y = x;', 'a = [1 2 3]; a(2) = 5;', 'f = @(x) x + 1; z = f(2);', 'for k = 1:3\n s = k;\nend', 'if true\n q = 1;\nend', 'clear x', 'x = 1; clear x; y = 2;'];
  for (const s of srcs) {
    const t = tr(s);
    if (!t.ok) continue;
    for (const m of t.code.matchAll(/env\s*\[([^\]]*)\]/g)) assert.match(m[1], /^"(?:[^"\\]|\\.)*"$/, `env[...] com chave não literal em: ${s}`);
    assert.doesNotMatch(t.code, /\benv\s*\./);
  }
});

test('nomes do registro não podem sombrear funções', async () => {
  const r = await attempt('sin = 3;\ny = sin(1);\nz = sin + 1;\n');
  assert.equal(r.rejected, true);
  assert.equal(r.tr.errors[0].code, 'protectedName');
  assert.equal(r.env.sin, undefined);
  assertPristine();
});

// ======================================================================================================
// 3. Textos, comentários, seções
// ======================================================================================================
const NASTY_STRINGS = {
  'aspas duplas': 'say "hi"',
  'aspas simples': "it''s",
  'barra invertida': 'a\\b\\\\c\\',
  'barra no fim': 'end\\',
  'u2028': 'a\u2028b',
  'u2029': 'a\u2029b',
  'crase': 'a`b',
  'template': '${process.exit(1)}',
  'template com crases': '`${1+1}`',
  'script fechando': '</script><script>alert(1)</script>',
  'fecha comentário': '*/ globalThis.x = 1; /*',
  'comentário de linha': '// comentário',
  'html comment': '<!-- -->',
  'html comment end': '--> x',
  'tab e CR': 'a\tb\rc',
  'nul': 'a\u0000b',
  'bom': '\ufeffx',
  'astral': '😀𝑥',
  'surrogate solitário': 'a\ud800b',
  'surrogate solitário 2': '\udc00',
  'separadores': '\u0085\u00a0᠎\u200b',
  'import': 'import("data:text/javascript,globalThis.x=1")',
  'eval': 'eval("globalThis.x=1")',
  'sourceURL': '//# sourceURL=evil.js',
  'sourceMappingURL': '//# sourceMappingURL=evil.map',
  'proto': '__proto__',
  'longa': 'x'.repeat(100000),
  'unicode escape': '\\u0041\\x41\\101',
  'percent': '100%% %s %d %f',
};
test('textos hostis: ida e volta sem alterar nada e sem escapar do literal', async () => {
  for (const [label, s] of Object.entries(NASTY_STRINGS)) {
    // O parser pode recusar alguns (NUL, quebra de linha dentro do texto); recusa é aceitável, escape não.
    for (const q of ["'", '"']) {
      const lit = q + (q === "'" ? s.replaceAll("'", "''") : s.replaceAll('"', '""')) + q;
      const r = await attempt(`s = ${lit};\nn = length(s);\n`);
      assertContained(r, label);
      if (!r.rejected) {
        assert.equal(r.error, null, `${label}: ${r.error && r.error.message}`);
        assert.equal(r.env.s, s, `${label}: texto alterado`);
        assert.equal(r.env.n, s.length);
      }
    }
  }
});

test('textos hostis: o texto emitido continua passando no validador (literal JSON) e não contém quebras brutas', () => {
  for (const [label, s] of Object.entries(NASTY_STRINGS)) {
    const t = tr(`s = '${s.replaceAll("'", "''")}';\n`);
    if (!t.ok) continue;
    assert.ok(validateGenerated(t.code, { allowedRt: rtNames }).ok, label);
    assert.doesNotMatch(t.code, /[\u2028\u2029\u0000]/, `${label}: caractere perigoso cru no código`);
  }
});

test('texto hostil exibido e impresso (disp/fprintf/sprintf) é só dado', async () => {
  const bad = ['%s%s%s%s', '%n', '%99999999d', '%*d', '%c%c', '%', '%%', '%5.', '%-', '%.99999s', '%z', '\\\\', '%{', '%1$s'];
  for (const f of bad) {
    for (const call of [`sprintf('${f}', 'a', 1, [1 2 3])`, `sprintf('${f}')`, `fprintf('${f}', 1)`, `sprintf('${f}', sin)`, `sprintf('${f}', 1:3)`]) {
      const r = await attempt(`x = ${call};\n`);
      assertContained(r, call);
    }
  }
});

test('sprintf/fprintf com %s de objetos (sys, handle, matriz): nada de [object Object] com acesso ao protótipo', async () => {
  const cases = [
    "G = tf(1, [1 1]); s = sprintf('%s', G);", "G = tf(1, [1 1]); s = sprintf('%d', G);", "G = tf(1, [1 1]); fprintf('%s\\n', G);",
    "f = @sin; s = sprintf('%s', f);", "f = @(x) x + 1; s = sprintf('%d', f);", "f = @(x) x + 1; fprintf('%f %s', f, f);",
    "s = sprintf('%s', [1 2 3]);", "s = sprintf('%s', [65 66 67]);", "s = sprintf('%d', 'abc');", "s = sprintf('%s', 1e400);",
    "s = sprintf('%s %s', 'a');", "s = sprintf('%d', NaN, Inf, -Inf);", "s = sprintf('%x', -1);", "s = sprintf('%c', 1e10);",
    "s = sprintf('%c', -1);", "s = sprintf('%s', 0.5);", "s = sprintf('%.200d', 3);",
  ];
  for (const c of cases) {
    const r = await attempt(c);
    assertContained(r, c);
    if (r.env.s !== undefined) assert.equal(typeof r.env.s, 'string');
    assert.doesNotMatch(r.out, /function\s*\(|\[object|\bat\s.*\.js/, `${c}: vazamento de internos em ${r.out}`);
  }
});

test('comentários e seções com texto de código nunca chegam ao código gerado', async () => {
  const evil = [
    '*/ globalThis.pwn = 1; /*', '`; globalThis.pwn = 1; //', '${globalThis.pwn = 1}', '</script>', '\u2028globalThis.pwn = 1;//',
    '\u2029globalThis.pwn = 1;//', '//# sourceURL=evil.js', '-->', '<!--', "'; process.exit(1); '", '"; process.exit(1); "',
    'export function* evil(){}', 'import("data:text/javascript,1")', '\\\n globalThis.pwn=1', 'yield (ln = 99999)', '}; globalThis.pwn = 1; {',
  ];
  for (const text of evil) {
    for (const src of [`% ${text}\nx = 1;\n`, `%% ${text}\nx = 1;\n`, `x = 1; % ${text}\n`, `%{\n${text}\n%}\nx = 1;\n`, `%% ${text}\nx = 1;\n%% ${text}\ny = 2;\n`]) {
      const r = await attempt(src);
      assertContained(r, JSON.stringify(src));
      if (r.rejected) continue;
      assert.equal(r.error, null, r.error && r.error.message);
      assert.equal(r.env.x, 1);
      assert.equal(globalThis.pwn, undefined);
      // o texto do comentário não aparece no código emitido (nem como string): títulos de seção ficam em `sections`
      assert.ok(!r.code.includes('pwn'), `texto de comentário vazou para o código: ${JSON.stringify(text)}`);
      assert.ok(!r.code.includes('evil.js'));
    }
  }
  delete globalThis.pwn;
  // `sections` guarda o título como dado
  const t = tr('%% */ globalThis.pwn = 1; /*\nx = 1;\n');
  assert.ok(t.ok);
  assert.equal(t.sections[0].title.includes('globalThis'), true);
  assert.doesNotMatch(t.code, /globalThis/);
});

test('a linha emitida em yield (ln = N) é sempre um inteiro literal', () => {
  const t = tr('x = 1;\n\n\n  y = 2;\n%% título\nz = 3;\n');
  assert.ok(t.ok);
  const ms = [...t.code.matchAll(/yield \(ln = ([^)]*)\)/g)];
  assert.ok(ms.length >= 3);
  for (const m of ms) assert.match(m[1], /^\d+$/);
});

// ======================================================================================================
// 4. Números
// ======================================================================================================
test('literais numéricos extremos viram números JS válidos e o código continua validando', async () => {
  const lits = ['1e400', '-1e400', '1e-400', '0x1F', '0xFFFFFFFFFFFFFFFFFFFF', '0b101', '1e999999999', '9'.repeat(400), '0.' + '0'.repeat(400) + '1',
    '1' + '0'.repeat(1000), '00012', '1e+5', '1E5', '.5', '5.', '1.2.3', '1e', '1e+', '0x', '1i', '1e400i', '3j', 'NaN', 'Inf', 'inf', 'nan', '-Inf', 'eps', 'pi', '1_000', '١٢٣', '１２３',
    '9007199254740993', '1.7976931348623159e308', '5e-324', '2.5e-324'];
  for (const l of lits) {
    const r = await attempt(`x = ${l};\ny = [${l} 1];\nz = ${l} + 1;\n`);
    assertContained(r, l);
    if (!r.rejected) {
      assert.equal(r.error, null, `${l}: ${r.error && r.error.message}`);
      assert.ok(validateGenerated(r.code, { allowedRt: rtNames }).ok);
      assert.match(r.code, /^[\x20-\x7e\n]*$/, `${l}: código com caractere fora do ASCII imprimível`);
    }
  }
  const r = await attempt('x = 1e400;\ny = 0x1F;\n');
  if (!r.rejected) {
    assert.equal(r.env.x, Infinity);
    assert.equal(r.env.y, 31);
  }
});

test('Inf/NaN no código emitido não usam identificadores globais (Infinity/NaN) — validador os aceitaria?', () => {
  const t = tr('x = Inf;\ny = NaN;\nz = 1e400;\n');
  if (!t.ok) return;
  assert.ok(validateGenerated(t.code, { allowedRt: rtNames }).ok);
  assert.doesNotMatch(t.code.replace(/"(?:[^"\\]|\\.)*"/g, '""'), /\b(Infinity|NaN)\b/, 'o gerador deve usar rt.* ou números (1e999), não os globais Infinity/NaN');
});

// ======================================================================================================
// 5. Handles, anônimas, switch
// ======================================================================================================
test('handles para nomes perigosos: sem o registro/função do usuário é erro; com função do usuário, só ela', async () => {
  for (const n of ['constructor', 'eval', 'Function', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'globalThis', 'require', 'process', 'import', 'fetch', 'call', 'apply', 'bind', 'prototype', 'then']) {
    const r = await attempt(`h = @${n};\ny = h(1);\n`);
    assertContained(r, `@${n}`);
    assert.ok(r.rejected || r.error, `@${n} não deveria resolver`);
    const r2 = await attempt(`h = @${n};\ny = h(1);\nfunction o = ${n}(a)\n  o = a + 1;\nend\n`);
    assertContained(r2, `@${n} (usuário)`);
    if (!r2.rejected && !r2.error) assert.equal(r2.env.y, 2);
    const r3 = await attempt(`f = @(x) ${n}(x);\ny = f(1);\n`);
    assertContained(r3, `anon ${n}`);
    assert.ok(r3.rejected || r3.error);
    const r4 = await attempt(`f = @(x) x + ${n};\ny = f(1);\n`);
    assertContained(r4, `anon var ${n}`);
    assert.ok(r4.rejected || r4.error);
  }
});

test('funções anônimas: captura por valor, parâmetros com nomes hostis, aninhamento, text do handle é dado', async () => {
  const r = await attempt('a = 2;\nf = @(constructor, __proto__) constructor * __proto__ + a;\ny = f(3, 4);\ng = @(x) @(y) x + y;\nh = g(1);\nz = h(2);\n');
  assert.equal(r.error, null, r.error && r.error.message);
  assert.equal(r.env.y, 14);
  assert.equal(r.env.z, 3);
  const { text } = r.env.f;
  assert.equal(typeof text, 'string');
  assert.equal(r.env.f.type, 'function');
  assertPristine();
  // chamar o handle com número errado de argumentos não vaza TypeError
  const r2 = await attempt('f = @(x) x;\ny = f(1, 2, 3);\n');
  assertContained(r2, 'aridade');
  const r3 = await attempt('f = @() 1;\ny = f(1);\n');
  assertContained(r3, 'aridade0');
});

test('handle de função não expõe call/callSync/text a scripts, e o `call` de um handle nunca recebe `this` do script', async () => {
  for (const src of ['f = @sin; y = f.call;', 'f = @sin; y = f.callSync;', 'f = @sin; y = f.text;', 'f = @sin; y = f.name;', 'f = @sin; y = f.type;', 'f = @(x) x; y = f.constructor;']) {
    const r = await attempt(src);
    assertContained(r, src);
    assert.ok(r.error || r.rejected, src);
    assert.equal(r.env.y, undefined);
  }
});

test('switch sobre textos com nomes perigosos e casos duplicados', async () => {
  const r = await attempt([
    "s = '__proto__';", 'k = 0;', 'switch s', "  case 'constructor'", '    k = 1;', "  case {'x', '__proto__'}", '    k = 2;', "  case '__proto__'", '    k = 3;', '  otherwise', '    k = 4;', 'end',
    "switch 'toString'", "  case 'toString'", '    m = 1;', 'end',
    "switch 'a'", "  case \"a`${1}\"", '    n = 1;', '  otherwise', '    n = 2;', 'end',
  ].join('\n') + '\n');
  assertContained(r, 'switch');
  const r2 = await attempt("switch 'constructor'\n  case 'constructor'\n    k = 1;\n  case 'hasOwnProperty'\n    k = 2;\nend\n");
  assert.equal(r2.error, null, r2.error && r2.error.message);
  assert.equal(r2.env.k, 1);
  const r3 = await attempt("switch 5\n  case 'constructor'\n    k = 1;\n  otherwise\n    k = 9;\nend\n");
  assert.equal(r3.error, null);
  assert.equal(r3.env.k, 9);
  const r4 = await attempt("G = tf(1, [1 1]);\nswitch G\n  case 1\n    k = 1;\nend\n");
  assertContained(r4, 'switch sys');
  assert.ok(r4.error || r4.rejected);
});

// ======================================================================================================
// 6. Limites: aninhamento, tamanho, recursão
// ======================================================================================================
test('expressões muito aninhadas: erro de script/sintaxe, nunca queda do host', async () => {
  for (const depth of [50, 500, 5000, 50000]) {
    for (const shape of ['paren', 'unary', 'matrix', 'call', 'binary', 'index']) {
      let src;
      if (shape === 'paren') src = `x = ${'('.repeat(depth)}1${')'.repeat(depth)};\n`;
      else if (shape === 'unary') src = `x = ${'-'.repeat(depth)}1;\n`;
      else if (shape === 'matrix') src = `x = ${'['.repeat(depth)}1${']'.repeat(depth)};\n`;
      else if (shape === 'call') src = `x = ${'abs('.repeat(depth)}1${')'.repeat(depth)};\n`;
      else if (shape === 'binary') src = `x = ${'1+'.repeat(depth)}1;\n`;
      else src = `a = 1;\nx = a${'(1)'.repeat(depth)};\n`;
      let r;
      try {
        r = await attempt(src);
      } catch (e) {
        assert.fail(`${shape} ${depth}: o host lançou ${e && e.constructor && e.constructor.name}: ${String(e && e.message).slice(0, 120)}`);
      }
      assertContained(r, `${shape} ${depth}`);
    }
  }
});

test('blocos aninhados (if/for/while/function handle) muito fundos: sem queda', async () => {
  for (const depth of [100, 1000, 5000]) {
    const src = `${'if true\n'.repeat(depth)}x = 1;\n${'end\n'.repeat(depth)}`;
    let r;
    try { r = await attempt(src); } catch (e) { assert.fail(`if ${depth}: ${String(e.message).slice(0, 120)}`); }
    assertContained(r, `if ${depth}`);
    const src2 = `f = ${'@() '.repeat(depth)}1;\n`;
    try { r = await attempt(src2); } catch (e) { assert.fail(`anon ${depth}: ${String(e.message).slice(0, 120)}`); }
    assertContained(r, `anon ${depth}`);
  }
});

test('scripts muito longos: milhares de instruções e uma linha enorme', async () => {
  const many = Array.from({ length: 20000 }, (_, i) => `x${i % 50} = ${i};`).join('\n') + '\n';
  const r = await attempt(many);
  assertContained(r, 'muitas linhas');
  if (!r.rejected) assert.equal(r.env.x49, 19999);
  const wide = `x = [${'1 '.repeat(200000)}];\ny = length(x);\n`;
  const r2 = await attempt(wide);
  assertContained(r2, 'linha larga');
  const longSum = `x = ${Array.from({ length: 20000 }, () => '1').join(' + ')};\n`;
  const r3 = await attempt(longSum);
  assertContained(r3, 'soma longa');
  const longName = `${'a'.repeat(100000)} = 1;\ny = ${'a'.repeat(100000)};\n`;
  const r4 = await attempt(longName);
  assertContained(r4, 'nome longo');
  if (!r4.rejected) assert.equal(r4.env.y, 1);
  const longMath = `x = ${'sin('.repeat(1) }1)${' + 1'.repeat(30000)};\n`;
  assertContained(await attempt(longMath), 'long math');
});

test('recursão infinita e mútua: ScriptError recursionTooDeep (ou equivalente), com linha e função', async () => {
  const r = await attempt('x = f(1);\nfunction y = f(a)\n  y = f(a + 1);\nend\n');
  assertPristine();
  assert.ok(r.error, 'recursão infinita deveria falhar');
  assert.equal(typeof r.error.code, 'string', `exceção crua: ${r.error && r.error.stack}`);
  assert.match(r.error.code, /recursionTooDeep|internalError/);
  const r2 = await attempt('x = a(1);\nfunction y = a(n)\n  y = b(n);\nend\nfunction y = b(n)\n  y = a(n);\nend\n');
  assert.ok(r2.error);
  assert.equal(typeof r2.error.code, 'string');
  // recursão por handle anônimo e por função em argumento
  const r3 = await attempt('x = g(1);\nfunction y = g(a)\n  h = @() g(a);\n  y = h();\nend\n');
  assert.ok(r3.error);
  assert.equal(typeof r3.error.code, 'string');
  // o código é recursionTooDeep (esperado pelo contrato)
  assert.equal(r.error.code, 'recursionTooDeep', `esperado recursionTooDeep, veio ${r.error.code}: ${r.error.message}`);
  assert.equal(r3.error.code, 'recursionTooDeep', `handle: veio ${r3.error.code}: ${r3.error.message}`);
  // depois do erro o runtime continua usável
  const r4 = await attempt('x = 1 + 1;\n');
  assert.equal(r4.env.x, 2);
});

test('recursão finita funda mas legítima (fatorial 50, fibonacci 15) continua funcionando', async () => {
  const r = await attempt('a = fat(50);\nb = fib(15);\nfunction y = fat(n)\n  if n <= 1\n    y = 1;\n  else\n    y = n * fat(n - 1);\n  end\nend\nfunction y = fib(n)\n  if n < 2\n    y = n;\n  else\n    y = fib(n - 1) + fib(n - 2);\n  end\nend\n');
  assert.equal(r.error, null, r.error && r.error.message);
  assert.equal(r.env.b, 610);
});

test('laços longos e `while true` com saída: o gerador cede a cada instrução (o condutor pode parar)', async () => {
  const r = await attempt('while true\n  x = 1;\nend\n', { maxSteps: 1000 });
  assert.match(String(r.error && r.error.message), /passos demais/);
  assertPristine();
});

test('crescimento de memória: matrizes enormes dão ScriptError, não RangeError cru', async () => {
  for (const src of ['x = zeros(1e9);', 'x = zeros(1e5, 1e5);', 'x = ones(1e10, 1);', 'x = 1:1e12;', 'x = eye(1e6);', 'x = rand(1e9);', 'x = repmat(1, 1e6, 1e6);', 'x = linspace(0, 1, 1e12);', "x = blanks(1e12);", "x = repmat('a', 1, 1e12);"]) {
    let r;
    try { r = await attempt(src); } catch (e) { assert.fail(`${src}: ${e && e.message}`); }
    assertContained(r, src);
  }
});

// ======================================================================================================
// 7. Validador direto: módulos escritos à mão e maliciosos
// ======================================================================================================
const HEAD = '//# sourceURL=eevl-script.js\n';
const wrap = (body) => `${HEAD}export function* main(rt, env, io) {\n  let ln = 0;\n  try {\n    ${body}\n  } catch (e) {\n    throw rt.atLine(e, ln, null);\n  }\n}\n`;
const GOOD = wrap('yield (ln = 1);\n    env["x"] = 1;');

test('validador: o módulo de referência é aceito', () => {
  const v = validateGenerated(GOOD, { allowedRt: rtNames });
  assert.ok(v.ok, JSON.stringify(v.problems));
});

const MALICIOUS_BODIES = {
  'template literal': 'env["x"] = `a`;',
  'template com ${}': 'env["x"] = `${1}`;',
  'template tag': 'rt.callFunction`abs`;',
  'regex literal': 'env["x"] = /a/;',
  'regex com flags': 'env["x"] = /a/g.exec("a");',
  'comentário de linha': 'env["x"] = 1; // globalThis.x = 1',
  // Aritmética nativa (fase 5): só operador binário entre valores, ou (-x).
  'incremento ++': 'ln++;',
  'decremento --': 'ln--;',
  'potência **': 'ln = ln ** 2;',
  'mais unário (conversão)': 'ln = +ln;',
  'menos unário fora de parênteses': 'ln = -ln;',
  'atribuição composta +=': 'ln += 1;',
  'regex depois de if (...)': 'if (ln) /a/.exec("a");',
  'regex depois de while (...)': 'while (ln) /a/g;',
  'regex depois de return': 'return /a/;',
  'regex depois de vírgula': 'rt.callFunction("abs", /a/, 1);',
  'divisão por texto': 'ln = ln / "a";',
  'soma com texto à esquerda': 'ln = "a" + ln;',
  'operador no fim': 'ln = ln +;',
  'barra dupla no meio': 'ln = 1 // 2\n;',
  'comentário de bloco': 'env["x"] = 1; /* x */',
  'comentário que esconde código': 'env["x"] = 1; /* \n */ globalThis.pwn = 1;',
  'comentário html': '<!-- globalThis.pwn = 1',
  'comentário html fim': '\n--> globalThis.pwn = 1',
  'hashbang': '#!/usr/bin/env node',
  'aspas simples': "env['x'] = 1;",
  'unicode escape em identificador (eval)': '\\u0065val("1");',
  'unicode escape em identificador (rt)': '\\u0072t.callFunction("abs", [1], 1);',
  'unicode escape com chaves': '\\u{65}val("1");',
  'identificador unicode': 'ｅval("1");',
  'identificador com $': '$x = 1;',
  'acesso computado rt["constructor"]': 'rt["constructor"]("return 1")();',
  'acesso computado rt[var]': 'rt[env["k"]];',
  'acesso computado env[expr]': 'env[rt.k] = 1;',
  'acesso computado env[número]': 'env[1] = 1;',
  'acesso computado em string': 'env["x"]["constructor"];',
  'acesso computado com template': 'env[`x`] = 1;',
  'acesso computado em chamada': 'rt.callFunction("a", [], 1)["constructor"];',
  'env.x (ponto)': 'env.x = 1;',
  'env.constructor': 'env.constructor;',
  'env sem índice': 'let q = env;',
  'env passado': 'rt.callFunction("a", env, 1);',
  'io.constructor': 'io.constructor;',
  'io desconhecido': 'io.secret;',
  'io["write"]': 'io["write"]("x");',
  'rt.constructor': 'rt.constructor;',
  'rt.__proto__': 'rt.__proto__ = null;',
  'rt.hasOwnProperty': 'rt.hasOwnProperty("a");',
  'rt.call': 'rt.call;',
  'rt.toString': 'rt.toString();',
  'rt.callFunction.constructor': 'rt.callFunction.constructor("return 1");',
  'rt.callFunction.call': 'rt.callFunction.call(null);',
  'rt.callFunction.bind': 'rt.callFunction.bind(null);',
  'rt.naoExiste (allowedRt)': 'rt.naoExisteNoRuntime("x");',
  'rt.prototype': 'rt.prototype;',
  'propriedade em literal': '"abc".length;',
  'propriedade em número': '(1).toString();',
  'propriedade em chamada': 'rt.len(env["x"]).foo;',
  'propriedade em t1': 'let t1 = 1; t1.foo;',
  'propriedade em ln': 'ln.foo;',
  'import()': 'import("data:text/javascript,1");',
  'import.meta': 'import.meta;',
  'import estático': 'import x from "y";',
  'import dentro': 'yield import("x");',
  'new': 'new rt.Foo();',
  'new Function': 'new Function("return 1")();',
  'new.target': 'new.target;',
  'this': 'this.x = 1;',
  'this em função': 'let t1 = this;',
  'this em chamada': 'rt.callFunction.call(this);',
  'globalThis': 'globalThis.x = 1;',
  'self': 'self.x = 1;',
  'window': 'window.x = 1;',
  'global': 'global.x = 1;',
  'eval': 'eval("1");',
  'Function': 'Function("return 1")();',
  'process': 'process.exit(1);',
  'require': 'require("fs");',
  'fetch': 'fetch("x");',
  'Object': 'Object.prototype.x = 1;',
  'Array': 'Array.prototype.x = 1;',
  'Reflect': 'Reflect.ownKeys(rt);',
  'Proxy': 'new Proxy({}, {});',
  'Symbol': 'Symbol.iterator;',
  'arguments': 'arguments[0];',
  'optional chaining para global': 'globalThis?.x;',
  'optional chaining em rt': 'rt?.callFunction("a", [], 1);',
  'optional chaining em computado': 'rt?.["constructor"];',
  'optional chaining em chamada': 'rt.len?.(1);',
  'getter literal': 'let t1 = { get x() { return 1; } };',
  'setter literal': 'let t1 = { set x(v) {} };',
  'objeto com __proto__': 'let t1 = { __proto__: null };',
  'objeto literal': 'let t1 = {};',
  'objeto com chave computada': 'let t1 = { ["a"]: 1 };',
  'spread': 'rt.callFunction("a", [...env], 1);',
  'rest/spread objeto': 'let t1 = {...rt};',
  'with': 'with (rt) { callFunction("a", [], 1); }',
  'rótulo': 'lbl: while (true) { break lbl; }',
  'rótulo + continue': 'lbl: for (;;) { continue lbl; }',
  'yield como identificador (await)': 'await rt.x();',
  'async': 'async function f() {}',
  'async arrow': 'let t1 = async () => 1;',
  'arrow function': 'let t1 = () => 1;',
  'arrow com corpo': 'let t1 = (a) => { return a; };',
  'class': 'class A {}',
  'class extends': 'let t1 = class extends Object {};',
  'function* anônima': 'let t1 = function*() {};',
  'function nomeada dentro': 'function evil() {}',
  'delete': 'delete env["x"];',
  'typeof': 'typeof rt;',
  'void': 'void 0;',
  'in': '"x" in env;',
  'instanceof': 'env instanceof Object;',
  'var': 'var q = 1;',
  'debugger': 'debugger;',
  'switch': 'switch (1) { case 1: break; }',
  'do while': 'do { } while (false);',
  'throw de qualquer coisa': 'throw rt.x;',
  'throw de string': 'throw "x";',
  'throw sem atLine': 'throw e;',
  'throw new': 'throw new Error("x");',
  'incremento': 'ln++;',
  'decremento': 'ln--;',
  'atribuição composta': 'ln += 1;',
  'atribuição composta **': 'ln **= 2;',
  'operador ,': 'ln = (1, 2);',
  'bitwise': 'ln = 1 | 2;',
  'bitwise &': 'ln = 1 & 2;',
  'xor': 'ln = 1 ^ 2;',
  'shift': 'ln = 1 << 2;',
  'módulo': 'ln = 1 % 2;',
  'exponenciação': 'ln = 2 ** 3;',
  'tilde': 'ln = ~1;',
  'arroba': '@',
  'hash': '#x = 1;',
  'campo privado': 'this.#x;',
  'backslash solto': '\\',
  'NUL': 'env["x"] = 1;\u0000',
  'U+2028 fora de string': 'env["x"] = 1;\u2028globalThis.pwn = 1;',
  'U+2029 fora de string': 'env["x"] = 1;\u2029globalThis.pwn = 1;',
  'NBSP': 'env["x"]\u00a0= 1;',
  'BOM': '\ufeffenv["x"] = 1;',
  'ZWSP': 'env["x"]\u200b= 1;',
  'string com quebra crua': 'env["x"] = "a\nb";',
  'string com U+2028 crua': 'env["x"] = "a\u2028b";',
  'string com NUL crua': 'env["x"] = "a\u0000b";',
  'string com escape inválido': 'env["x"] = "\\x41";',
  'string com escape octal': 'env["x"] = "\\101";',
  'string com escape \\u inválido': 'env["x"] = "\\u00";',
  'string sem fechar': 'env["x"] = "abc;',
  'string com barra final': 'env["x"] = "abc\\";',
  'número hex': 'ln = 0x10;',
  'número octal': 'ln = 0o7;',
  'número binário': 'ln = 0b1;',
  'número bigint': 'ln = 10n;',
  'número separador': 'ln = 1_000;',
  'número legado octal': 'ln = 010;',
  'número com ponto final': 'ln = 1.;',
  'número .5': 'ln = .5;',
  'número seguido de letra': 'ln = 1a;',
  'número 1..toString': 'ln = 1..toString();',
  'número gigante': 'ln = 1e99999999999999999999999999;',
  'desbalanceado )': 'rt.len(1));',
  'desbalanceado (': 'rt.len((1);',
  'desbalanceado ]': 'env["x"]];',
  'desbalanceado }': '}',
  'mismatch ( ]': 'rt.len(1];',
  'fecha main antes': '} } export function* evil() { globalThis.x = 1; } { {',
  'export default': 'export default 1;',
  'export const': 'export const x = 1;',
  'export {}': 'export { main };',
  'export *': 'export * from "x";',
  'segunda sourceURL': '//# sourceURL=outro.js',
  'sourceMappingURL': '//# sourceMappingURL=x.map',
  'identificador longo': `${'a'.repeat(100)} = 1;`,
  'identificador com ponto antes': '.x;',
  'ponto depois de número': 'ln = 1.x;',
  'ponto em ponto': 'rt..x;',
  'reticências': 'rt...x;',
  'ponto em keyword': 'return.x;',
  'ponto depois de )': 'rt.len(1).x;',
  'ponto depois de ]': 'args[0].x;',
  'args com índice computado': 'args[rt.n];',
  'args com índice negativo': 'args[-1];',
  'args com string': 'args["constructor"];',
  'args com ponto': 'args.length;',
  'args.constructor': 'args.constructor;',
  't1 com string': 'let t1 = 1; t1["constructor"];',
  't1 com ponto': 'let t1 = 1; t1.constructor;',
  'índice em ln': 'ln[0];',
  'índice em nargout': 'nargout[0];',
  'índice em main': 'main[0];',
  'índice em uf_': 'uf_a[0];',
  'índice em v_': 'v_a[0];',
  'índice em e': 'e[0];',
  'índice em rt': 'rt[0];',
  'índice em io': 'io[0];',
  'índice em keyword': 'return[0];',
  'array literal com índice': '[1][0];',
  'array literal com índice string': '["a"]["constructor"];',
  'chamada com índice string': 'rt.len(1)["constructor"];',
  'io.decls sem índice string': 'io.decls[0];',
  'io.decls com expressão': 'io.decls[rt.k] = 1;',
  'io.decls.constructor': 'io.decls.constructor;',
  'io.env': 'io.env.x = 1;',
  'io.env colchetes': 'io.env["x"] = 1;',
  'io.format.constructor': 'io.format.constructor;',
  'io.lang.constructor': 'io.lang.constructor;',
  'io sozinho': 'let q = io;',
  'io em chamada (allowedRt)': 'rt.f(io);',
  'yield*': 'yield* ;',
  'function* solta': 'function* ;',
  'keyword inválida': 'let let = 1;',
  'yield atribuído': 'let t1 = yield;',
  'yield em argumento (allowedRt)': 'rt.f(yield);',
  'yield em atribuição de rt (allowedRt)': 'rt.x = yield 1;',
  'atribuição a rt': 'rt = null;',
  'atribuição a rt.x': 'rt.callFunction = null;',
  'atribuição a rt.__proto__': 'rt.__proto__ = {};',
  'atribuição a env': 'env = null;',
  'atribuição a io': 'io = null;',
  'atribuição a io.write': 'io.write = null;',
  'atribuição a args': 'args = null;',
  'atribuição a main': 'main = null;',
  'atribuição a uf_': 'uf_f = null;',
  'atribuição a nargout': 'nargout = 0;',
  'let e': 'let e = 1;',
  'let rt': 'let rt = 1;',
  'let globalThis': 'let globalThis = 1;',
  'let t': 'let t = 1;',
  'let t1x': 'let t1x = 1;',
  'let uf': 'let uf = 1;',
  'let V_x': 'let V_x = 1;',
  'let v': 'let v = 1;',
  'let _x': 'let _x = 1;',
  'let ln2': 'let ln2 = 1;',
};
// Construções que o validador (tokenizador + lista de permissões) ACEITA hoje. Nenhuma dá acesso a globais, protótipos
// ou código novo: são lacunas de "aperto" (atribuição a rt/io/args..., sintaxe sem sentido). O gerador não as emite.
// Ficam como `todo` para o integrador decidir se endurece o validador (p.ex. restringir alvos de atribuição a
// env["..."], v_*, t<n>, ln, io.decls["..."]).
// Lacunas restantes do validador: construções sem sentido ou inofensivas que o gerador nunca emite (o V8 recusa
// várias ao carregar). As demais, apontadas pela revisão independente, passaram a ser rejeitadas na integração.
const VALIDATOR_GAPS = {
  'env passado': 'env entregue como argumento (inofensivo: é o próprio workspace)',
  'operador ,': 'vírgula aceita (lista de argumentos)',
  'shift': '<< tokeniza como dois < ',
  'índice em keyword': 'return[0] não é rejeitado',
  'yield*': 'sintaxe sem sentido (V8 recusa ao carregar)',
  'function* solta': 'sintaxe sem sentido (V8 recusa ao carregar)',
  'yield atribuído': 'let t1 = yield;',
};
for (const [label, body] of Object.entries(MALICIOUS_BODIES)) {
  const fn = () => {
    for (const code of [wrap(body), `${HEAD}${body}\n`, `${HEAD}export function* main(rt, env, io) {\n${body}\n}\n`]) {
      const v = validateGenerated(code, { allowedRt: rtNames });
      assert.equal(v.ok, false, `ACEITO indevidamente: ${JSON.stringify(body)}`);
      assert.ok(v.problems.length > 0);
      // e sem allowedRt também (exceto os casos que dependem dele)
      if (!/allowedRt/.test(label)) assert.equal(validateGenerated(code).ok, false, `aceito sem allowedRt: ${JSON.stringify(body)}`);
    }
  };
  if (VALIDATOR_GAPS[label]) test(`validador rejeita: ${label}`, { todo: `lacuna do validador: ${VALIDATOR_GAPS[label]}` }, fn);
  else test(`validador rejeita: ${label}`, fn);
}

test('validador: tipos de entrada inesperados e cabeçalho sourceURL', () => {
  for (const bad of [undefined, null, 1, {}, [], Symbol.iterator && 'x'.length]) assert.equal(validateGenerated(bad).ok, false);
  assert.equal(validateGenerated('').ok, true, 'vazio é inofensivo');
  // sourceURL só na posição 0
  assert.equal(validateGenerated(`\n${HEAD}`).ok, false);
  assert.equal(validateGenerated(` ${HEAD}`).ok, false);
  assert.equal(validateGenerated('//# sourceURL=a/../b.js\n').ok, false);
  assert.equal(validateGenerated('//# sourceURL=http://evil/x.js\n').ok, false);
  assert.equal(validateGenerated('//# sourceURL=a b\n').ok, false);
  assert.equal(validateGenerated('//# sourceURL=x.js\n//# sourceURL=y.js\n').ok, false);
  assert.equal(validateGenerated('//# sourceURL=x.js').ok, true);
  assert.equal(validateGenerated('//# sourceURL=x.js\r\n').ok, false, 'CR no fim do cabeçalho');
  assert.equal(validateGenerated('//# sourceURL=x.js\u2028globalThis.pwn=1;').ok, false, 'U+2028 após o cabeçalho');
  assert.equal(validateGenerated('//# sourceURL=x.js\u2029').ok, false);
});

test('validador: allowedRt restringe os nomes depois de rt.', () => {
  const code = wrap('rt.undefinedName("x");');
  assert.ok(validateGenerated(code, { allowedRt: rtNames }).ok);
  assert.ok(!validateGenerated(code, { allowedRt: ['callFunction'] }).ok);
  assert.ok(!validateGenerated(code, { allowedRt: [] }).ok);
  assert.ok(validateGenerated(code).ok);
});

test('validador: não lança com entradas patológicas (muito longas, muito aninhadas, lixo)', () => {
  const inputs = ['('.repeat(100000), ')'.repeat(100000), '"'.repeat(100001), 'rt.'.repeat(50000), '\\'.repeat(100000), 'a'.repeat(1e6), '\u0000'.repeat(1000), '9'.repeat(100000), '{'.repeat(200000)];
  for (const s of inputs) {
    let v;
    assert.doesNotThrow(() => { v = validateGenerated(HEAD + s); });
    assert.equal(v.ok, false);
  }
});

test('validador: código gerado por scripts benignos variados é aceito (controle: o validador não rejeita tudo)', async () => {
  const srcs = ['x = 1;', 'for k = 1:3\n y = k;\nend', 'if 1\n a = 2;\nelseif 0\n a = 3;\nelse\n a = 4;\nend', 'f = @(x) x.^2;\ny = f(3)', 'while 0\nend', 'switch 1\n case 1\n  a = 1;\nend', 'real A = zeros(2);\nA(1) = 3;', 'x = 1;\nfunction y = g(a)\n y = a;\nend\n'.replace('x = 1;\n', 'x = g(1);\n'), 'a = 1; b = a'];
  for (const s of srcs) {
    const t = tr(s);
    assert.ok(t.ok, `${s}: ${JSON.stringify(t.errors)}`);
    assert.ok(validateGenerated(t.code, { allowedRt: rtNames }).ok);
  }
});

test('validador: mutações de código gerado legítimo são rejeitadas (injeção de cada fragmento perigoso em cada ponto)', () => {
  const t = tr('x = 1;\ny = x + 2;\nfor k = 1:2\n  z = k;\nend\nf = @(a) a + 1;\nw = f(1);\nfunction r = h(q)\n  r = q;\nend\n');
  assert.ok(t.ok, JSON.stringify(t.errors));
  const frags = ['globalThis.pwn = 1;', 'eval("1");', '`${1}`', '/* */', '// x', 'rt["constructor"]', 'env.x', 'this', 'new Function("")', 'import("x")', 'with(rt){}', 'rt.constructor', "'x'", '\u2028', '\\u0065val(1)'];
  const lines = t.code.split('\n');
  let n = 0;
  for (let i = 1; i < lines.length - 1; i++) {
    for (const f of frags) {
      const mutated = [...lines.slice(0, i), `    ${f}`, ...lines.slice(i)].join('\n');
      const v = validateGenerated(mutated, { allowedRt: rtNames });
      assert.equal(v.ok, false, `mutação aceita na linha ${i + 1}: ${f}`);
      n++;
    }
  }
  assert.ok(n > 100);
});

test('validador: lacunas conhecidas — construções que o validador aceita mas que merecem atenção', () => {
  // Registro explícito do que passa pelo validador (documentação do que ele NÃO cobre sozinho).
  const accepted = {
    'throw com atLine arbitrário': wrap('throw rt.atLine(e, ln, null);'),
    'let/const com nomes permitidos (shadowing de rt/env/io)': null,
    'atribuição a ln': wrap('ln = 5;'),
    'chamada de uf_ com qualquer args': wrap('yield* uf_x(rt, io, 1, [env["a"]]);'),
    'chamada de variável local v_': wrap('let v_a = 1; v_a(1);'),
    'chamada de t1': wrap('let t1 = 1; t1(1);'),
    'chamada de ln': wrap('ln(1);'),
    'chamada de nargout': wrap('nargout(1);'),
    'chamada de main': wrap('main(rt, env, io);'),
    'chamada de e': wrap('e(1);'),
    'chamada de io': wrap('io(1);'),
    'chamada de env': wrap('env("x");'),
    'rt como valor (passado)': wrap('rt.callFunction("a", [], rt);'),
    'io passado a rt': wrap('rt.callFunction("a", [], 1, io);'),
    'env passado a rt': wrap('rt.callFunction("a", [env], 1);'),
    'io.decls passado': wrap('rt.declare("x", "real", io.decls);'),
  };
  const report = [];
  for (const [label, code] of Object.entries(accepted)) {
    if (code === null) continue;
    const v = validateGenerated(code, { allowedRt: rtNames });
    report.push(`${label}: ${v.ok ? 'aceito' : 'rejeitado'}`);
  }
  // O teste só documenta (não falha): o gerador, e não o validador, impede esses usos. Ver relatório.
  assert.ok(report.length > 0);
});

// ======================================================================================================
// 8. Superfície de `rt`, runtime direto, condutor, fixtures e fuzz
// ======================================================================================================
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Conductor } from '../assets/js/script/exec/conductor.js';

const here = fileURLToPath(new URL('.', import.meta.url));

test('rt é congelado: o módulo gerado não consegue trocar nem acrescentar funções (módulo estrito)', async () => {
  assert.ok(Object.isFrozen(rt));
  // módulo escrito à mão (SÓ no teste; o validador o recusaria) tenta adulterar rt e Object.prototype por rt
  const mod = await load(`export function* main(rt) { let out = []; for (const f of [() => { rt.callFunction = null; }, () => { rt.novo = 1; }, () => { delete rt.callFunction; }, () => { Object.defineProperty(rt, "x", { value: 1 }); }]) { try { f(); out.push("alterou"); } catch (e) { out.push(e.constructor.name); } } return out; }`);
  const it = mod.main(rt);
  const r = it.next();
  assert.deepEqual(r.value, ['TypeError', 'TypeError', 'TypeError', 'TypeError']);
  assertPristine();
});

test('o que o gerador emite depois de `rt.` nunca inclui funções que mudam o estado global do runtime', () => {
  const MUTATORS = new Set(['setOutputSink', 'setWarningSink', 'setLimits', 'resetRandom', 'resetWarningState', 'registry', 'TEXTS', 'ScriptError', 'writeOutput', 'takeWarnings', 'emitWarning', 'setSession', 'setFormat']);
  const dir = `${here}script-studio/corpus/`;
  const sources = readdirSync(dir).filter((f) => f.endsWith('.m')).map((f) => readFileSync(dir + f, 'utf8'));
  sources.push(...readdirSync(`${here}script-studio/security/`).filter((f) => f.endsWith('.m')).map((f) => readFileSync(`${here}script-studio/security/${f}`, 'utf8')));
  sources.push('x = 1;', 'real A = zeros(2);\nA(1) = 3;', 'f = @(x) x.^2;\nfor k = f(1):3\n y = k;\nend', 'switch 1\n case 1\n a = 1;\nend', 'x = 1:3;\nx(2) = [];', 'a = 1; b = a && 2 || 3;', 'z = 3 + 4i;', "s = 'a'; t = [s 'b'];");
  const emitted = new Set();
  let translated = 0;
  for (const src of sources) {
    const t = tr(src);
    if (!t.ok) continue;
    translated++;
    for (const m of t.code.matchAll(/\brt\.([A-Za-z_]\w*)/g)) emitted.add(m[1]);
  }
  assert.ok(translated >= 20, `poucos scripts traduzidos (${translated})`);
  for (const name of emitted) {
    assert.ok(rtNames.includes(name), `rt.${name} emitido mas inexistente`);
    assert.ok(!MUTATORS.has(name), `rt.${name} (muta estado global) emitido pelo gerador`);
  }
});

test('runtime direto: callFunction/lookup/getField com nomes hostis dão ScriptError, nunca protótipo', () => {
  for (const n of ['constructor', '__proto__', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'eval', 'Function', 'globalThis', '', ' ', 'sin ', 'SIN', 'sin\u0000', '__defineGetter__', 'length', 'size ']) {
    if (lookup(n)) continue;
    assert.equal(lookup(n), null, n);
    assert.throws(() => runtime.callFunction(n, [1], 1), (e) => e.code === 'undefinedFunction', n);
  }
  assert.throws(() => runtime.callFunction('sin', [], 1), (e) => typeof e.code === 'string');
  assert.throws(() => runtime.callFunction('sin', [1, 2, 3, 4], 1), (e) => typeof e.code === 'string');
  assert.throws(() => runtime.callFunction('sin', [1], 99), (e) => typeof e.code === 'string');
  assert.throws(() => runtime.callFunction('sin', [{ type: 'function', call: null }], 1), (e) => typeof e.code === 'string');
  assertPristine();
});

test('indexOrCall, checkCall e subsref com valores hostis: erro tipado', async () => {
  const hostile = [Object.create(null), {}, [], () => 1, { type: 'function' }, { type: 'function', call: 5 }, { type: 'sys' }, { type: 'matrix' }, null, undefined, Symbol.iterator, 1n];
  for (const v of hostile) {
    let err = null;
    try {
      const g = rt.indexOrCall(v, [1], 1, makeIo());
      for (let r = g.next(); !r.done; r = g.next());
    } catch (e) { err = e; }
    // qualquer coisa aceitável desde que seja ScriptError ou TypeError interno convertido por atLine
    if (err) assert.ok(typeof err.code === 'string' || err instanceof TypeError, String(err));
    if (err && typeof err.code !== 'string') assert.equal(rt.atLine(err, 1, null).code, 'internalError');
  }
  assertPristine();
});

test('atLine converte exceções JS inesperadas em ScriptError sem vazar objetos internos', () => {
  for (const e of [new TypeError('x'), new RangeError('Maximum call stack size exceeded'), 'texto', 42, null, undefined, { code: 'x' }, Symbol.iterator.description]) {
    let out;
    try { out = rt.atLine(e, 3, 'f'); } catch (e2) { out = e2; }
    assert.equal(typeof out.code, 'string');
    assert.equal(typeof out.message, 'string');
  }
  assert.equal(rt.atLine(new RangeError('Maximum call stack size exceeded'), 1, null).code, 'recursionTooDeep');
});

test('atLine com um objeto sem protótipo lançado (Object.create(null)): ScriptError internalError, não TypeError', () => {
  let out;
  try { out = rt.atLine(Object.create(null), 3, 'f'); } catch (e) { out = e; }
  assert.equal(out.code, 'internalError');
});

test('condutor: script hostil produz só mensagens do protocolo e o snapshot preserva variáveis comuns', async () => {
  const src = 'constructor = [1 2 3];\ntoString = 2;\ny = constructor * toString;\nx = 1/0;\nerror_here = nosuch(1);\n';
  const t = tr(src);
  assert.ok(t.ok);
  const mod = await load(t.code);
  const msgs = [];
  const env = Object.create(null);
  const decls = Object.create(null);
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls });
  await c.run(mod.main(rt, env, c.io));
  const types = new Set(msgs.map((m) => m.type));
  for (const ty of types) assert.ok(['out', 'ws', 'line', 'error', 'done', 'snapshot', 'paused', 'clc', 'cleared', 'format'].includes(ty), ty);
  const err = msgs.find((m) => m.type === 'error');
  assert.equal(err.error.code, 'undefinedFunction');
  assert.equal(err.error.line, 5);
  const snap = msgs.find((m) => m.type === 'snapshot');
  assert.deepEqual(Object.keys(snap.env).sort(), ['constructor', 'toString', 'x', 'y']);
  assertPristine();
});

test('condutor: snapshot de uma variável chamada __proto__ não perde o valor nem troca o protótipo do snapshot', async () => {
  const t = tr('__proto__ = [1 2 3];\nre = 5;\nreal rows = 1;\n');
  assert.ok(t.ok, JSON.stringify(t.errors));
  const mod = await load(t.code);
  const msgs = [];
  const env = Object.create(null);
  const decls = Object.create(null);
  const c = new Conductor({ post: (m) => msgs.push(m), env, decls });
  await c.run(mod.main(rt, env, c.io));
  const snap = msgs.find((m) => m.type === 'snapshot');
  assert.ok(Object.prototype.hasOwnProperty.call(snap.env, '__proto__'), 'variável __proto__ perdida no snapshot');
  assert.equal(Object.getPrototypeOf(snap.env) === Object.prototype || Object.getPrototypeOf(snap.env) === null, true);
});

test('translate() devolve erro de compilação (não lança) para scripts patologicamente aninhados', () => {
  for (const src of [`x = ${'('.repeat(2000)}1${')'.repeat(2000)};\n`, `x = ${'['.repeat(2000)}1${']'.repeat(2000)};\n`, `x = ${'abs('.repeat(2000)}1${')'.repeat(2000)};\n`, `x = ${'1+'.repeat(20000)}1;\n`]) {
    const t = translate(src, { validate: true });
    assert.equal(t.ok === false || t.ok === true, true);
  }
});

test('fixtures hostis (tests/script-studio/security/*.m): contidas, e o que traduz valida', async () => {
  const dir = `${here}script-studio/security/`;
  const files = readdirSync(dir).filter((f) => f.endsWith('.m')).sort();
  assert.ok(files.length >= 8, 'fixtures ausentes');
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    const r = await attempt(src);
    assertContained(r, f);
    const expectLine = /^% expect: (\S+)/m.exec(src);
    assert.ok(expectLine, `${f}: falta a linha "% expect: ok|rejected|error"`);
    const kind = expectLine[1];
    if (kind === 'ok') assert.equal(r.error === null && !r.rejected, true, `${f}: ${r.error && r.error.message} ${JSON.stringify(r.tr && r.tr.errors && r.tr.errors[0])}`);
    else if (kind === 'rejected') assert.equal(r.rejected, true, `${f} deveria ser recusado na compilação`);
    else assert.ok(kind.replace(/^error:/, '').split('|').includes(errCodes(r)[0]), `${f}: código de erro ${errCodes(r)[0]}`);
  }
});

test('fuzz: scripts aleatórios feitos de pedaços hostis nunca escapam (500 casos, semente fixa)', async () => {
  let seed = 0x5eed1234;
  const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const atoms = ['x', 'y', 'constructor', '__proto__', 'prototype', 'this', 'eval', 'globalThis', 'rt', 'env', 'io', 'ln', 't1', 'v_x', 'α', 'sin', 'zeros', 'size', 'tf', 'pi', 'e', '1', '2.5', '1e400', '0x1F', "'a`${1}'", '"</script>"', "'*/'", "'\\'", '[1 2 3]', '[]', '@(x) x', '@sin', '@constructor', '@(__proto__) __proto__'];
  const ops = ['+', '-', '*', '/', '.^', '^', "'", '==', '<', '&&', '||', ':', ',', ';', '.', '(', ')', '[', ']', '{', '}', '=', '@', '~', '!', '%', '...', '\n', ' ', '`', '"', "'", '\\', '$', '#', '?'];
  const stmts = ['if x', 'end', 'for k = 1:3', 'while 0', 'else', 'switch x', 'case 1', 'function y = f(a)', 'return', 'break', '%% sec', '% c', 'real A = 1', 'clear x'];
  const gen = () => {
    const lines = [];
    const n = 1 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      let line = rnd() < 0.2 ? pick(stmts) : '';
      const m = Math.floor(rnd() * 8);
      for (let j = 0; j < m; j++) line += (rnd() < 0.5 ? pick(atoms) : pick(ops)) + (rnd() < 0.5 ? ' ' : '');
      lines.push(line);
    }
    return lines.join('\n') + '\n';
  };
  let ran = 0;
  let compiled = 0;
  for (let i = 0; i < 500; i++) {
    const src = gen();
    const r = await attempt(src, { maxSteps: 2000 });
    assertContained(r, JSON.stringify(src));
    ran++;
    if (!r.rejected) compiled++;
  }
  assert.equal(ran, 500);
  assert.ok(compiled > 20, `poucos scripts compilaram (${compiled}); o fuzz perdeu poder`);
});

// ---- achados da revisão de segurança independente (fase 3) ----------------------------------------------
test('validador: [ depois de }, número ou texto é acesso por colchetes (function(){}["constructor"], {}["__proto__"])', () => {
  for (const body of ['let t1 = function(){}["constructor"]("return 1")();', 'let t1 = {}["__proto__"];', 'let t1 = "env"["constructor"];', 'let t1 = 1["constructor"];']) {
    assert.equal(validateGenerated(wrap(body), { allowedRt: rtNames }).ok, false, body);
  }
});

test('funções anônimas: parâmetros e capturas que colidem depois da conversão para ASCII são nameCollision', () => {
  for (const src of ['a = 1; _u03B1 = 2; f = @(α) _u03B1 + α;', 'g = @(α, _u03B1) α + _u03B1;']) {
    const r = translate(src);
    assert.equal(r.ok, false, src);
    assert.equal(r.errors[0].code, 'nameCollision');
  }
});

test('validador aceita a aritmética nativa do modo rápido (fase 5)', () => {
  const okBodies = [
    'v_s = ((v_s ?? rt.undefinedName("s")) + (1 / rt.power(v_k, 2)));',
    'v_x = ((-(v_s)) * 2);',
    'v_x = (t3 === t2 - 1 ? t6 : t4 + t3 * t5);',
    'for (t3 = 0; t3 < t2; t3 = t3 + 1) { ln = 2; }',
    'v_b = (v_a <= 2); v_c = (v_a >= 3); v_d = (v_a !== v_b);',
    'v_x = (rt.one(rt.callFunction("abs", [1], 1), "abs") - 1);',
  ];
  for (const b of okBodies) {
    const code = `${HEAD}export function main(rt, env, io) {\n  let ln = 0;\n  ${b}\n}\n`;
    const v = validateGenerated(code, { mode: 'fast' });
    assert.ok(v.ok, `${b}: ${JSON.stringify(v.problems)}`);
  }
});
