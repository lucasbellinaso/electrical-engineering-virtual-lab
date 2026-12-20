// Estruturas do EEVL Scripts (runtime/struct.js, fn-struct.js, rt.setPath/rt.peekPath): escalares com campos nomeados,
// aninhadas, arrays 1×N, exibição, workspace e snapshot. Cada script roda nos modos de depuração e rápido, com o mesmo resultado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { snapshotValue, wsEntry, summarizeValue, MAX_FULL_ELEMENTS, Conductor } from '../assets/js/script/exec/conductor.js';
import { makeStruct, deepElementCount, MAX_SNAPSHOT_DEPTH } from '../assets/js/script/runtime/struct.js';
import { varInfo, menuPlan } from '../experiments/scripts/ws-core.js';
import { localizeError } from '../assets/js/script/messages/index.js';
import { formatRuntimeMessage } from '../assets/js/script/runtime/errors.js';

const rt = { ...runtime, ...support };

async function run(src, mode) {
  const r = translate(src, { mode });
  if (!r.ok) return { compile: r.errors.map((e) => e.code) };
  const mod = await import(`data:text/javascript;base64,${Buffer.from(r.code).toString('base64')}`);
  const env = Object.create(null);
  let out = '';
  const io = {
    env, decls: Object.create(null), format: 'short', lang: 'pt-BR', write(t) { out += t; },
    display(n, v) { out += `${rt.formatValue(v, { name: n })}\n`; }, publish() {}, setFormat() {}, clc() {}, clearVars() {},
  };
  rt.setSession({ format: () => 'short', setFormat() {}, lang: () => 'pt-BR', clc() {}, clearVars() {}, variableNames: () => Object.keys(env) });
  rt.setOutputSink((t) => { out += t; });
  rt.setActiveIo(io);
  let err = null;
  try {
    if (mode === 'fast') await mod.main(rt, env, io);
    else { const g = mod.main(rt, env, io); while (!g.next().done); }
  } catch (e) { err = `${e.code}@${e.line}`; } finally { rt.setOutputSink(null); rt.setSession(null); }
  return { out, err, env };
}

/** Roda nos dois modos; devolve o da depuração depois de conferir que o rápido deu a mesma saída e o mesmo erro. */
async function both(src) {
  const d = await run(src, 'debug');
  const f = await run(src, 'fast');
  assert.deepEqual(f.compile, d.compile, src);
  if (d.compile) return d;
  assert.equal(f.err, d.err, src);
  // o modo rápido não exibe atribuições sem ';' (só disp/fprintf): compara as linhas de disp
  if (!/[^;]\s*$/m.test(src.replace(/%.*$/gm, ''))) assert.equal(f.out, d.out, src);
  return d;
}

const lines = (out) => out.trim().split('\n').map((l) => l.trim());

test('ponto cria a estrutura, os campos e os níveis aninhados; leitura por ponto e por índice', async () => {
  const r = await both(`r.a = 1;
r.b.c = [1 2 3];
r.b.c(end+1) = 4;
r.b.d = 'texto';
disp(r.a + 1); disp(r.b.c(4)); disp(r.b.d); disp(numel(r.b.c)); disp(class(r)); disp(isstruct(r.b)); disp(isfield(r, 'b'));`);
  assert.equal(r.err, null);
  assert.deepEqual(lines(r.out), ['2', '4', 'texto', '4', 'struct', '1', '1']);
  assert.deepEqual(r.env.r.fields, ['a', 'b']);
  assert.deepEqual(r.env.r.elems[0].get('b').fields, ['c', 'd']);
});

test('struct(), struct com pares nome-valor, isstruct, isfield e isequal (campos em qualquer ordem)', async () => {
  const r = await both(`s = struct('Kp', 10, 'nome', 'PI');
t.nome = 'PI'; t.Kp = 10;
u = struct();
disp(isequal(s, t)); disp(isequal(s, struct('Kp', 11, 'nome', 'PI'))); disp(isequal(s, 1));
disp(isfield(s, 'Kp')); disp(isfield(s, 'Ki')); disp(isfield(1, 'Kp')); disp(isstruct(u)); disp(numel(u)); disp(isstruct('a'));`);
  assert.equal(r.err, null);
  assert.deepEqual(lines(r.out), ['1', '0', '0', '1', '0', '0', '1', '1', '0']);
  assert.deepEqual(r.env.u.fields, []);
});

test('semântica de valor: cópias, argumentos de função e matrizes guardadas em campos não se alteram', async () => {
  const r = await both(`r.a = 1;
r2 = r; r2.a = 100;
c = g(r);
A = zeros(1, 3); A(1) = 5; s.m = A; A(2) = 7;
for k = 1:3
  A(k) = -k;
end
B = s.m; B(3) = 9;
disp(r.a); disp(c.a); disp(s.m);
function o = g(o)
  o.a = -1;
end`);
  assert.equal(r.err, null);
  assert.deepEqual(lines(r.out), ['1', '-1', '5     0     0']);
});

test('arrays de estruturas 1xN: crescer por índice, campos novos vazios nos outros elementos, fatias, remoção, [s, t] e for', async () => {
  const r = await both(`s(2).p.q = 1;
s(3).z = 5;
disp(numel(s)); disp(size(s)); disp(isempty(s(1).p)); disp(isempty(s(2).z));
s(end+1).z = 8; disp(s(end).z);
q = s(2:3); disp(size(q));
s(1) = [];
disp(numel(s)); disp(s(1).p.q);
a.x = 1; b.x = 2; v = [a, b, a]; disp(size(v));
total = 0;
for e = v
  total = total + e.x;
end
disp(total)
w = struct('x', 3); w(3) = struct('x', 4); disp(isempty(w(2).x)); disp(w(3).x)`);
  assert.equal(r.err, null);
  assert.deepEqual(lines(r.out), ['3', '1     3', '1', '1', '8', '1     2', '3', '1', '1     3', '4', '1', '4']);
});

test('atribuição múltipla em campos e r.x(end+1) num campo que ainda não existe', async () => {
  const r = await both(`[r.a, r.b] = size(ones(2, 3));
m.x(end+1) = 7; m.x(end+1) = 8;
disp([r.a r.b]); disp(m.x)`);
  assert.equal(r.err, null);
  assert.deepEqual(lines(r.out), ['2     3', '7     8']);
});

test('erros claros, na linha certa, nos dois modos', async () => {
  const cases = [
    ['x = 1;\nx.a = 2;', 'fieldOnNonStruct@2'],
    ['s.a = 1;\ny = s.b;', 'noSuchField@2'],
    ["s(2).a = 1;\ny = s.a;", 'structArrayField@2'],
    ["s(2).a = 1;\ns.a = 3;", 'structArrayField@2'],
    ['a.x = 1; b.y = 2;\nv = [a, b];', 'structMismatch@2'],
    ['a.x = 1;\nv = [a; a];', 'structShape@2'],
    ['s.a = 1;\ns(2) = 3;', 'structAssignValue@2'],
    ["s = struct('a');", 'structArgs@1'],
    ["s = struct('1a', 2);", 'badFieldName@1'],
    ['s.a = 1;\ny = s + 1;', 'typeError@2'],
    ['s.x = 1;\ns.__proto__.p = 1;', 'badFieldName@2'],
  ];
  for (const [src, code] of cases) assert.equal((await both(src)).err, code, src);
  // a(1)(2) = v continua recusado na compilação, também dentro de um caminho com campos
  assert.deepEqual((await run('s.a(1)(2) = 1;', 'debug')).compile, ['nestedIndexAssign']);
});

test('nenhum campo vem do protótipo: os campos ficam num Map e só nomes que começam por letra são aceitos', async () => {
  const r = await both("s.x = 1;\ndisp(isfield(s, 'constructor')); disp(isfield(s, '__proto__')); disp(isfield(s, 'toString'));\nc.constructor.prototype = 2; disp(c.constructor.prototype)");
  assert.equal(r.err, null);
  assert.deepEqual(lines(r.out), ['0', '0', '0', '2']);
  assert.equal(({}).prototype, undefined);
  assert.equal(Object.getPrototypeOf({}).constructor, Object);
  assert.ok(r.env.c.elems[0] instanceof Map);
});

test('exibição: struct com campos, nomes alinhados, valores curtos inteiros e os demais resumidos; disp mostra só os campos', async () => {
  const s = rt.callFunction('struct', ['Kp', 10, 'nome', 'PI', 'v', rt.fromRows([[1, 2.5, 3]]), 'M', rt.callFunction('eye', [3])[0], 'ok', true], 1)[0];
  assert.equal(rt.formatValue(s, { name: 's' }), [
    's =',
    '  struct com campos:',
    '      Kp: 10',
    "    nome: 'PI'",
    '       v: [1.0000 2.5000 3.0000]',
    '       M: [3×3 double]',
    '      ok: 1',
  ].join('\n'));
  assert.equal(rt.formatDisp(s).split('\n')[0], '      Kp: 10');
  assert.equal(rt.formatValue(rt.callFunction('struct', [], 1)[0], { name: 'z', lang: 'en' }), 'z =\n  struct with no fields.');
  const r = await run("a(3).x = 1;\na\n", 'debug');
  assert.equal(r.out, 'a =\n  array de estruturas 1×3 com campos:\n    x\n');
  const nested = await run("p.sub.q = 1;\np\n", 'debug');
  assert.match(nested.out, /sub: \[1×1 struct\]/);
});

test('workspace e snapshot: cópia clonável, contagem de elementos pelos campos, estrutura com função fica de fora', () => {
  const big = rt.callFunction('zeros', [1, 5], 1)[0];
  const s = rt.setPath(undefined, ['a', 'b'], big);
  const snap = snapshotValue(s);
  assert.equal(snap.type, 'struct');
  assert.notEqual(snap.elems[0].get('a').elems[0].get('b').re, big.re);
  assert.deepEqual(structuredClone(snap).fields, ['a']);
  const e = wsEntry('s', s);
  assert.equal(e.summary, null);
  assert.equal(e.value.type, 'struct');
  const withFn = rt.setPath(undefined, ['f'], { type: 'function', text: '@sin', call() {}, callSync() {} });
  assert.equal(snapshotValue(withFn), null);
  assert.equal(wsEntry('w', withFn).summary.class, 'struct');
  assert.deepEqual(summarizeValue(s).size, [1, 1]);
  assert.deepEqual(varInfo({ value: s }), { cls: 'struct', rows: 1, cols: 1, n: 1, complex: false, hasValue: true });
  assert.equal(menuPlan({ value: s }).copyValue.enabled, false);
  assert.equal(menuPlan({ value: s }).plot.enabled, false);
});

test('mensagens das estruturas existem nos três idiomas', () => {
  const params = { name: 'a', fields: 'b, c', size: '1×2', type: 'um valor real', a: 'x', b: 'y' };
  for (const code of ['noSuchField', 'structArrayField', 'badFieldName', 'fieldOnNonStruct', 'structMismatch', 'structShape', 'structAssignValue', 'structArgs']) {
    for (const lang of ['en', 'es']) {
      const m = localizeError(code, params, lang);
      assert.ok(m && !/Erro|Error \(/.test(m) && m !== formatRuntimeMessage(code, params), `${code} ${lang}: ${m}`);
    }
  }
  assert.match(localizeError('fieldOnNonStruct', params, 'en'), /a real value/);
});

test('tamanho final conferido antes de alocar: s(k) = t, s(k).a = v e [s, t] acima do limite são matrixTooLarge', async () => {
  const saved = rt.setLimits().maxElements;
  rt.setLimits({ maxElements: 10 });
  try {
    for (const [src, code] of [
      ['t.a = 1;\ns(11) = t;', 'matrixTooLarge@2'],
      ['s(11).a = 1;', 'matrixTooLarge@1'],
      ['r.p(11).q = 1;', 'matrixTooLarge@1'],
      ['t.a = 1;\ns(5) = t;\nu = [s, s];', null],
      ['t.a = 1;\ns(5) = t;\nu = [s, s, t];', 'matrixTooLarge@3'],
      ['s(10).a = 1;\ns(end+1).a = 2;', 'matrixTooLarge@2'],
    ]) assert.equal((await both(src)).err, code, src);
  } finally { rt.setLimits({ maxElements: saved }); }
  // com o limite normal, um índice enorme também para antes de alocar (sem RangeError do JavaScript nem memória esgotada)
  assert.equal((await both('s(1e9).a = 1;')).err, 'matrixTooLarge@1');
  assert.equal((await both('t.a = 1;\ns(1e12) = t;')).err, 'matrixTooLarge@2');
});

test('[s, t] junta arrays grandes um elemento por vez, sem espalhar argumentos numa chamada', () => {
  const m = new Map([['a', 1]]);
  const big = makeStruct(['a'], new Array(300000).fill(m)); // acima do limite de argumentos de uma chamada no V8
  const u = rt.horzcat(big, big, rt.callFunction('struct', ['a', 2], 1)[0]);
  assert.equal(u.cols, 600001);
  assert.equal(u.elems[600000].get('a'), 2);
});

test('contagem de elementos: estruturas vazias e sem campos contam o seu tamanho; workspace e snapshot respeitam o limite', () => {
  const blank = makeStruct([], new Array(5).fill(new Map()));
  assert.equal(deepElementCount(blank), 5);
  const empties = rt.setPath(undefined, [[5], 'a'], rt.empty()); // 1×5, campo a vazio em todos
  assert.equal(deepElementCount(empties), 5);
  assert.equal(deepElementCount(rt.setPath(undefined, ['x'], rt.callFunction('zeros', [1, 4], 1)[0])), 5);
  // array sem dados acima do limite do painel: só o resumo vai para a página (a contagem para assim que passa do limite)
  const huge = makeStruct([], new Array(MAX_FULL_ELEMENTS + 1).fill(new Map()));
  const e = wsEntry('h', huge);
  assert.equal(e.value, null);
  assert.equal(e.summary.class, 'struct');
  assert.deepEqual(e.summary.size, [1, MAX_FULL_ELEMENTS + 1]);
  assert.ok(deepElementCount(huge, 10) > 10);
  const nested = makeStruct(['f'], new Array(1000).fill(new Map([['f', rt.callFunction('zeros', [1, 1000], 1)[0]]])));
  assert.equal(deepElementCount(nested), 1000 + 1000 * 1000);
  assert.ok(deepElementCount(nested, 5000) < 1000 + 1000 * 1000); // passou do limite: parou de contar
});

test('estruturas muito aninhadas: contagem sem recursão, limites do workspace e do snapshot, isequal, sem estouro de pilha', async () => {
  const wrap = (v, levels) => { for (let k = 0; k < levels; k++) v = makeStruct(['a'], [new Map([['a', v]])]); return v; };
  const big = rt.callFunction('zeros', [1, 1e6], 1)[0];
  // a contagem é exata em qualquer profundidade (antes, a partir de 66 níveis, a matriz de dentro deixava de contar)
  for (const levels of [65, 66, 1000, 100000]) assert.equal(deepElementCount(wrap(big, levels)), 1e6 + levels, `${levels} níveis`);
  const deepBig = wrap(big, 100000);
  const early = deepElementCount(deepBig, 10);
  assert.ok(early > 10 && early < 1e6, `parada antecipada: ${early}`);
  // além de MAX_SNAPSHOT_DEPTH níveis, conta como acima de qualquer limite
  assert.equal(MAX_SNAPSHOT_DEPTH, 64);
  assert.equal(deepElementCount(wrap(1, 64), Infinity, 64), 65);
  assert.equal(deepElementCount(wrap(1, 65), Infinity, 64), Infinity);
  // workspace: a matriz grande no fundo leva ao resumo; uma estrutura pequena porém funda também
  for (const v of [wrap(big, 66), wrap(1, 65), wrap(1, 100000)]) {
    const e = wsEntry('s', v);
    assert.equal(e.value, null);
    assert.equal(e.summary.class, 'struct');
  }
  assert.notEqual(wsEntry('s', wrap(1, 64)).value, null);
  // snapshot: até 64 níveis a cópia é feita; mais fundo, a variável fica de fora (como um valor opaco), sem recursão sem fim
  assert.notEqual(snapshotValue(wrap(1, 64)), null);
  assert.equal(snapshotValue(wrap(1, 65)), null);
  assert.equal(snapshotValue(wrap(1, 100000)), null);
  const env = Object.create(null);
  env.raso = wrap(1, 3); env.fundo = wrap(1, 100000); env.grande = wrap(big, 10); env.x = 1;
  const c = new Conductor({ post: () => {}, env, decls: Object.create(null), now: () => 0, yieldFn: async () => {} });
  const snap = c.snapshot();
  assert.deepEqual(Object.keys(snap.env).sort(), ['grande', 'raso', 'x']);
  assert.deepEqual(snap.skipped, ['fundo']);
  // isequal compara sem recursão
  assert.equal(rt.callFunction('isequal', [wrap(1, 100000), wrap(1, 100000)], 1)[0], true);
  assert.equal(rt.callFunction('isequal', [wrap(1, 100000), wrap(2, 100000)], 1)[0], false);
  assert.equal(rt.callFunction('isequal', [wrap(1, 100000), wrap(1, 99999)], 1)[0], false);
  // de ponta a ponta: um script monta 100000 níveis, compara e mostra (o resumo só tem o primeiro nível)
  const src = 's = struct(\'a\', 1);\nfor k = 1:100000\n  s = struct(\'a\', s);\nend\ndisp(isequal(s, s))';
  for (const mode of ['debug', 'fast']) {
    const r = await run(src, mode);
    assert.equal(r.err, null, mode);
    assert.equal(r.out, '1\n', mode);
    assert.equal(deepElementCount(r.env.s), 100002); // 100001 níveis e o número
    assert.equal(wsEntry('s', r.env.s).value, null, mode);
  }
});
