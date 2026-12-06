// Fast mode (phase 4): the same scripts run in debug and fast mode must give equal final workspaces, equal
// explicit output and equal error code + line. Also: generated-code shape, implicit display, validator, timing.
// Modules are loaded in Node (tests only) through import() of data: URLs, like tests/script-translate.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { translate } from '../assets/js/script/translate/translate.js';
import { validateGenerated } from '../assets/js/script/translate/validate.js';
import { EMITTED_RT_FAST } from '../assets/js/script/translate/codegen-fast.js';
import { formatValue } from '../assets/js/script/runtime/format.js';
import { CORPUS } from './fixtures/script-fast-corpus.mjs';

const rt = Object.freeze({ ...runtime, ...support });
const rtNames = Object.keys(rt);

function makeIo(env = Object.create(null)) {
  const out = [];
  const published = [];
  const io = {
    env, decls: Object.create(null), format: 'short', lang: 'pt-BR', out, published,
    write(text) { const s = String(text); out.push(s.endsWith('\n') ? s : `${s}\n`); },
    display(name, value) { io.write(formatValue(value, { name, format: io.format, lang: io.lang })); },
    publish(name) { published.push(name); },
    setFormat(f) { io.format = f; },
    clc() {},
    clearVars(names) {
      if (names === null || names === undefined) { for (const k of Object.keys(env)) delete env[k]; for (const k of Object.keys(io.decls)) delete io.decls[k]; }
      else for (const n of names) { delete env[n]; delete io.decls[n]; }
    },
  };
  return io;
}

const load = (code) => import(`data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`);

/** Normalizes workspace values: function values keep only their descriptive fields; time-based names are dropped. */
function normalize(env) {
  const o = {};
  for (const k of Object.keys(env).sort()) {
    if (k.startsWith('tm_')) continue;
    const v = env[k];
    // `owner` é contabilidade interna da escrita sem cópia (quem pode escrever no array), não faz parte do valor.
    if (v && typeof v === 'object' && v.type === 'function') o[k] = { type: 'function', kind: v.kind, name: v.name, text: v.text, nargin: v.nargin };
    else o[k] = v && typeof v === 'object' && v.type === 'matrix' ? { ...v, owner: null } : v;
  }
  return o;
}

async function run(src, mode, { env } = {}) {
  const io = makeIo(env);
  const t = translate(src, { mode, validate: true, knownVariables: Object.keys(io.env) });
  assert.ok(t.ok, `translation failed (${mode}): ${JSON.stringify(t.errors)}`);
  const mod = await load(t.code);
  runtime.setSession({
    format: () => io.format, setFormat: (f) => io.setFormat(f), lang: () => io.lang,
    clc: () => io.clc(), clearVars: (n) => io.clearVars(n), variableNames: () => Object.keys(io.env),
  });
  runtime.setOutputSink((x) => io.write(x));
  runtime.resetWarningState();
  support.setActiveIo(io);
  let error = null;
  try {
    if (mode === 'debug') { const g = mod.main(rt, io.env, io); for (let r = g.next(); !r.done; r = g.next()); }
    else mod.main(rt, io.env, io);
  } catch (e) { error = e; } finally { runtime.setOutputSink(null); runtime.setSession(null); support.setActiveIo(null); }
  return { io, env: io.env, out: io.out.join(''), error, code: t.code };
}

const errKey = (e) => (e ? { code: e.code, line: e.line, func: e.func, params: JSON.stringify(e.params) } : null);

// ---- differential corpus --------------------------------------------------------------------------------------
for (const [name, src] of CORPUS) {
  test(`differential: ${name}`, async () => {
    const d = await run(src, 'debug');
    const f = await run(src, 'fast');
    assert.deepEqual(errKey(f.error), errKey(d.error), 'error code/line/func');
    if (d.error) assert.equal(typeof d.error.line, 'number');
    assert.deepStrictEqual(normalize(f.env), normalize(d.env), 'final workspace');
    assert.equal(f.out, d.out, 'explicit output');
    assert.deepEqual(f.io.published, d.io.published, 'published names');
  });
}

test('corpus exercises both successes and errors', async () => {
  let errs = 0;
  for (const [, src] of CORPUS) if ((await run(src, 'fast')).error) errs++;
  assert.ok(errs >= 20, `expected many error cases, got ${errs}`);
  assert.ok(CORPUS.length - errs >= 40);
});

// ---- known values (guards against both modes being wrong the same way) ------------------------------------------
test('fast: known final values', async () => {
  const r = await run('s = 0; for k = 1:10, s = s + k; end; f = @(x) x.^2; a = f(3); [q, w] = two(2);\nfunction [a, b] = two(x)\n  a = x; b = x * 2;\nend\n', 'fast');
  assert.equal(r.error, null);
  assert.equal(r.env.s, 55);
  assert.equal(r.env.k, 10);
  assert.equal(r.env.a, 9);
  assert.equal(r.env.q, 2);
  assert.equal(r.env.w, 4);
  assert.equal(r.env.f.kind, 'anonymous');
});

test('fast: error line values', async () => {
  const r = await run('a = 1;\nb = 2;\nc = [1 2] * [3 4];\n', 'fast');
  assert.equal(r.error.line, 3);
  assert.equal(r.error.func, null);
  assert.equal(r.env.a, 1);
  assert.equal(r.env.b, 2);
  assert.equal('c' in r.env, false);
  const g = await run('r = f(1);\nfunction r = f(x)\n  y = 1;\n  r = y + [1 2] * [3 4];\nend\n', 'fast');
  assert.equal(g.error.line, 4);
  assert.equal(g.error.func, 'f');
});

test('fast: clear / who see the workspace', async () => {
  const r = await run('a = 1; b = 2;\nclear("a");\nc = 3;\nwho();\n', 'fast');
  assert.equal(r.error, null);
  assert.deepEqual(Object.keys(r.env).sort(), ['b', 'c']);
  assert.match(r.out, /b {2}c/);
});

test('fast: knownVariables are read from env', async () => {
  const env = Object.create(null);
  env.x = 41;
  const r = await run('y = x + 1;', 'fast', { env });
  assert.equal(r.env.y, 42);
});

// ---- no implicit display -------------------------------------------------------------------------------------------
test('fast: no implicit display, debug displays; ans still assigned', async () => {
  const src = 'x = 5\ny = x + 1\nx\n3 + 4\nreal z = 2\nf();\nfunction f()\n  q = 1\n  q\nend\n';
  const d = await run(src, 'debug');
  const f = await run(src, 'fast');
  assert.equal(f.error, null);
  assert.equal(f.out, '');
  assert.match(d.out, /x = 5/);
  assert.equal(f.env.ans, 7);
  assert.equal(f.env.z, 2);
  assert.equal(f.env.y, 6);
});

test('fast: disp/print of plain variable publish; fprintf and disp print', async () => {
  const r = await run('q = 1:3;\ndisp(q);\nprint(q);\nfprintf("n=%d\\n", 4);\ndisp(q + 1);\n', 'fast');
  assert.deepEqual(r.io.published, ['q', 'q']);
  assert.match(r.out, /n=4/);
});

// ---- shape of the generated code ----------------------------------------------------------------------------------
test('fast: generated code shape', () => {
  const t = translate('x = 0;\nfor k = 1:3\n  x = x + k;\nend\nf = @(a) a + x;\ny = g(f(1));\nfunction r = g(v)\n  r = v;\nend\n', { mode: 'fast', validate: true });
  assert.ok(t.ok);
  assert.match(t.code, /^\/\/# sourceURL=eevl-script-fast\.js\nexport function main\(rt, env, io\) \{/);
  assert.match(t.code, /\nfunction uf_g\(rt, io, nargout, args\) \{/);
  assert.match(t.code, /ln = 1;/);
  assert.match(t.code, /throw rt\.atLine\(e, ln, null\);/);
  assert.match(t.code, /\} finally \{/);
  assert.match(t.code, /rt\.makeAnonSync\(/);
  assert.match(t.code, /uf_g\(rt, io, 1, /);
  assert.doesNotMatch(t.code, /yield|function\*|env\["x"\] =[^\n]*rt\./);
  assert.doesNotMatch(t.code, /rt\.(indexOrCall|makeAnon|userHandle)\(/);
});

test('fast: debug output is unchanged in shape (still generators)', () => {
  const t = translate('x = 1\n', { mode: 'debug', validate: true });
  assert.match(t.code, /^\/\/# sourceURL=eevl-script\.js\nexport function\* main/);
});

test('fast: every corpus script emits only names of EMITTED_RT_FAST (default validation)', () => {
  for (const [name, src] of CORPUS) {
    const t = translate(src, { mode: 'fast', validate: true });
    if (!t.ok) continue; // compile errors are the same in both modes
    const v = validateGenerated(t.code, { allowedRt: EMITTED_RT_FAST, mode: 'fast' });
    assert.ok(v.ok, `${name}: ${JSON.stringify(v.problems)}`);
    for (const m of t.code.matchAll(/\brt\.([A-Za-z0-9_]+)/g)) assert.ok(EMITTED_RT_FAST.has(m[1]), `${name}: rt.${m[1]}`);
  }
});

test('fast: compile errors are identical in both modes', () => {
  for (const src of ['x = 1;\nreal x\n', 'a(1)(2) = 3;\n', 'break\n', 'x = @pkg.f;\n', 'f(1)\nfunction f(a, a)\nend\n']) {
    const d = translate(src, { mode: 'debug' });
    const f = translate(src, { mode: 'fast' });
    assert.equal(f.ok, d.ok);
    assert.deepEqual(f.errors.map((e) => e.code), d.errors.map((e) => e.code));
  }
});

test('fast: unknown mode is still rejected; name collision of locals is a compile error', () => {
  assert.equal(translate('x = 1;', { mode: 'turbo' }).errors[0].code, 'unsupportedMode');
  const c = translate('_u03C9 = 1; ω = 2;', { mode: 'fast' });
  assert.equal(c.ok, false);
  assert.equal(c.errors[0].code, 'nameCollision');
});

// ---- function values ----------------------------------------------------------------------------------------------
test('fast: function values have call and callSync', async () => {
  const r = await run('f = @(x) x + 1; g = @sin; h = @u;\nfunction y = u(x)\n  y = x * 3;\nend\n', 'fast');
  assert.equal(r.error, null);
  support.setActiveIo(r.io);
  for (const [k, expect] of [['f', 3], ['h', 6]]) {
    const v = r.env[k];
    assert.equal(v.type, 'function');
    assert.equal(v.callSync([2], 1)[0], expect);
    const it = v.call([2], 1, r.io);
    assert.deepEqual(it.next().value, [expect]);
  }
  assert.equal(r.env.g.callSync([0], 1)[0], 0);
  assert.equal(r.env.f.nargin, 1);
  assert.equal(r.env.h.text, '@u');
  assert.throws(() => r.env.f.callSync([1, 2], 1), (e) => e.code === 'tooManyInputs');
  support.setActiveIo(null);
});

// ---- security validator on fast output -----------------------------------------------------------------------------
test('fast: hostile identifiers survive translation and validation', async () => {
  const names = ['constructor', '__proto__', 'fetch', 'self', 'globalThis', 'eval', 'prototype', 'toString', 'hasOwnProperty', 'valueOf', 'window', 'Object', 'Function', 'process', 'undefined', 'e', 'ln', 'args', 'rt', 'env', 'io', 'main', 'yield', 'finally', 'await'];
  const src = `${names.map((n, i) => `${n} = ${i};`).join('\n')}\nr = hostile(1);\nfunction r = hostile(x)\n  constructor = x; __proto__ = 2; eval = 3; env = 4; rt = 5; io = 6;\n  r = constructor + eval + env + rt + io;\nend\n`;
  const t = translate(src, { mode: 'fast', validate: true });
  assert.ok(t.ok, JSON.stringify(t.errors));
  const before = Object.getOwnPropertyNames(Object.prototype).sort().join();
  const f = await run(src, 'fast');
  const d = await run(src, 'debug');
  assert.equal(f.error, null);
  assert.equal(f.env.r, d.env.r);
  assert.deepStrictEqual(normalize(f.env), normalize(d.env));
  assert.equal(Object.getOwnPropertyNames(Object.prototype).sort().join(), before);
  assert.equal(({}).polluted, undefined);
});

test('fast validator: rejects hostile mutations of valid fast output', () => {
  const t = translate('x = 1;\nf = @(a) a;\nr = g(2);\nfunction r = g(v)\n  r = v;\nend\n', { mode: 'fast', validate: true });
  const ok = (c) => validateGenerated(c, { allowedRt: EMITTED_RT_FAST, mode: 'fast' }).ok;
  assert.ok(ok(t.code));
  const bad = [
    t.code.replace('v_x = 1;', 'v_x = this;'),
    t.code.replace('v_x = 1;', 'v_x = rt.setOutputSink;'),
    t.code.replace('v_x = 1;', 'v_x = env.constructor;'),
    t.code.replace('v_x = 1;', 'v_x = rt.constructor.constructor("return 1")();'),
    t.code.replace('v_x = 1;', 'v_x = yield 1;'),
    t.code.replace('function uf_g', 'function* uf_g'),
    t.code.replace('function uf_g', 'function evil'),
    t.code.replace('function uf_g', 'async function uf_g'),
    t.code.replace('v_x = 1;', 'v_x = function () { return 1; };'),
    t.code.replace('v_x = 1;', 'v_x = `a`;'),
    t.code.replace('v_x = 1;', "v_x = 'a';"),
    t.code.replace('v_x = 1;', 'v_x = 2 ** 3;'),
    t.code.replace('v_x = 1;', 'v_x = +v_x;'),
    t.code.replace('v_x = 1;', 'v_x = /a/;'),
    t.code.replace('v_x = 1;', 'v_x = new Object();'),
    t.code.replace('v_x = 1;', 'v_x = globalThis;'),
    t.code.replace('v_x = 1;', 'v_x = rt["constructor"];'),
    t.code.replace('} finally {', '} finally x {'),
    t.code.replace('v_x = 1;', 'v_x = rt.indexOrCall(1, [], 1, io);'),
    t.code.replace('v_x = 1;', 'v_x = rt.makeAnon(1);'),
    `${t.code}\nimport("x");`,
  ];
  bad.forEach((c, i) => assert.equal(ok(c), false, `mutation ${i} accepted`));
  // debug mode rule is untouched: plain function is rejected, function* accepted
  assert.equal(validateGenerated(t.code, { allowedRt: EMITTED_RT_FAST }).ok, false);
});

// ---- speed (informational, printed) -------------------------------------------------------------------------------
test('fast: scalar loop timing (informational)', async () => {
  const src = 's = 0; for k = 1:1e6, s = s + k; end';
  const times = {};
  for (const mode of ['debug', 'fast']) {
    const io = makeIo();
    const t = translate(src, { mode, validate: false });
    const mod = await load(t.code);
    const t0 = performance.now();
    if (mode === 'debug') { const g = mod.main(rt, io.env, io); for (let r = g.next(); !r.done; r = g.next()); } else mod.main(rt, io.env, io);
    times[mode] = performance.now() - t0;
    assert.equal(io.env.s, 500000500000);
  }
  console.log(`# timing 1e6-iteration scalar loop: debug ${times.debug.toFixed(0)} ms, fast ${times.fast.toFixed(0)} ms`);
  assert.ok(times.fast < times.debug * 1.5 + 50, 'fast mode should not be slower than debug');
});

test('fast: unbounded recursion maps to recursionTooDeep like debug', async () => {
  const src = 'r = inf_rec(1);\nfunction r = inf_rec(n)\n  r = inf_rec(n + 1);\nend\n';
  const f = await run(src, 'fast');
  const d = await run(src, 'debug');
  assert.equal(d.error.code, 'recursionTooDeep');
  assert.equal(f.error.code, 'recursionTooDeep');
  assert.equal(f.error.line, d.error.line);
});
