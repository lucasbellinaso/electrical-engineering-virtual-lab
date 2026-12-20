// Etapa G (revisão): robustez de groupsummary, join, rmmissing e fillmissing. Cada caso roda em Run e Fast Run com a mesma saída e é
// conferido contra uma referência independente escrita à mão neste arquivo (laços simples, ou valor analítico).
import test from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from './helpers/run-script.mjs';

async function both(src) {
  const d = await runScript(src, { mode: 'debug' }), f = await runScript(src, { mode: 'fast' });
  assert.equal(d.error, null, `Run: ${JSON.stringify(d.error)}`);
  assert.equal(f.error, null, `Fast Run: ${JSON.stringify(f.error)}`);
  assert.equal(f.text, d.text, 'a mesma saída nos dois modos');
  return d;
}
async function fails(src, code) {
  for (const mode of ['debug', 'fast']) {
    const r = await runScript(src, { mode });
    assert.equal(r.error?.code, code, `${mode}: ${src} -> ${JSON.stringify(r.error)}`);
  }
  const msgs = {};
  for (const lang of ['pt-BR', 'en', 'es']) msgs[lang] = (await runScript(src, { lang })).error.message;
  assert.notEqual(msgs.en, msgs['pt-BR']); assert.notEqual(msgs.es, msgs['pt-BR']);
  return msgs;
}
const nums = (text) => text.trim().split(/\s+/).map((t) => (t === 'NaN' ? NaN : t === 'Inf' ? Infinity : t === '-Inf' ? -Infinity : Number(t)));
const rows = (t) => t.split('\n').filter((l) => l.trim()).map(nums);
const same = (a, b, msg) => {
  assert.equal(a.length, b.length, `${msg}: tamanhos ${a.length} vs ${b.length}`);
  a.forEach((x, i) => assert.ok(Object.is(x, b[i]) || (Number.isNaN(x) && Number.isNaN(b[i])) || x === b[i], `${msg}[${i}]: ${x} vs ${b[i]}`));
};
const lit = (a) => `[${a.map((x) => (Number.isNaN(x) ? 'NaN' : x === Infinity ? 'Inf' : x === -Infinity ? '-Inf' : String(x))).join('; ')}]`;
const close = (x, y, rel, msg) => assert.ok(x === y || Math.abs(x - y) <= rel * Math.abs(y), `${msg}: ${x} vs ${y}`);

// PRNG determinístico (mulberry32)
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- 1. várias chaves: ordenação lexicográfica estável ------------------------------------------------------------------------------
test('groupsummary: duas chaves ordenam lexicograficamente (A, depois B), sem reordenar as chaves secundárias', async () => {
  const r = await both(`T = table([1; 2; 1; 2], [2; 2; 1; 1], [10; 20; 30; 40], 'VariableNames', {'A', 'B', 'x'});
G = groupsummary(T, {'A', 'B'}, 'sum', 'x'); fprintf('%.17g ', G.A'); fprintf('\\n'); fprintf('%.17g ', G.B'); fprintf('\\n'); fprintf('%.17g ', G.GroupCount'); fprintf('\\n'); fprintf('%.17g ', G.sum_x'); fprintf('\\n');`);
  const o = rows(r.text);
  same(o[0], [1, 1, 2, 2], 'A'); same(o[1], [1, 2, 1, 2], 'B'); same(o[2], [1, 1, 1, 1], 'GroupCount'); same(o[3], [30, 10, 40, 20], 'sum');
});

/** Referência: ordenação lexicográfica por laços; chaves {num|text|null (ausente)}. Devolve grupos [{key, rows}] na ordem esperada. */
function referenceGroups(keyCols, includeMissing) {
  const n = keyCols[0].length;
  const isMissing = (v) => v === null || (typeof v === 'number' && Number.isNaN(v));
  const cmpOne = (a, b) => {
    const ma = isMissing(a), mb = isMissing(b);
    if (ma || mb) return ma && mb ? 0 : ma ? 1 : -1; // ausente no fim (números); '' tratado abaixo
    return a < b ? -1 : a > b ? 1 : 0;
  };
  const rows = Array.from({ length: n }, (_, i) => i).filter((i) => includeMissing || !keyCols.some((c) => c[i] === '' || isMissing(c[i])));
  // ordenação por inserção estável (independente do Array.prototype.sort): compara chave a chave
  const less = (x, y) => { for (const c of keyCols) { const k = cmpOne(c[x] === '' ? '' : c[x], c[y] === '' ? '' : c[y]); if (k) return k < 0; } return false; };
  const sorted = [];
  for (const r of rows) { let p = sorted.length; while (p > 0 && less(r, sorted[p - 1])) p--; sorted.splice(p, 0, r); }
  const groups = [];
  for (const r of sorted) {
    const last = groups.at(-1);
    const eq = last && keyCols.every((c) => (isMissing(c[r]) && isMissing(c[last.rows[0]])) || c[r] === c[last.rows[0]]);
    if (eq) last.rows.push(r); else groups.push({ rows: [r] });
  }
  const gm = (g) => keyCols.some((c) => c[g.rows[0]] === '' || isMissing(c[g.rows[0]]));
  return [...groups.filter((g) => !gm(g)), ...groups.filter(gm)];
}

test('groupsummary: 2, 3 e 4 chaves numéricas embaralhadas e repetidas conferem com a referência por laços (chaves, contagens e estatísticas)', async () => {
  for (const nk of [2, 3, 4]) for (const seed of [1, 2, 3]) {
    const rand = rng(seed * 100 + nk), n = 60;
    const keys = Array.from({ length: nk }, () => Array.from({ length: n }, () => Math.floor(rand() * 3)));
    const x = Array.from({ length: n }, () => Math.round(rand() * 1000) / 10);
    const names = keys.map((_, k) => `K${k + 1}`);
    const src = `T = table(${keys.map((k) => lit(k)).join(', ')}, ${lit(x)}, 'VariableNames', {${[...names, 'x'].map((s) => `'${s}'`).join(', ')}});
G = groupsummary(T, {${names.map((s) => `'${s}'`).join(', ')}}, {'sum', 'max', 'min'}, 'x');
${names.map((s) => `fprintf('%.17g ', G.${s}'); fprintf('\\n');`).join(' ')} fprintf('%.17g ', G.GroupCount'); fprintf('\\n'); fprintf('%.17g ', G.sum_x'); fprintf('\\n'); fprintf('%.17g ', G.max_x'); fprintf('\\n'); fprintf('%.17g ', G.min_x'); fprintf('\\n');`;
    const o = rows((await both(src)).text);
    const groups = referenceGroups(keys, true);
    keys.forEach((c, k) => same(o[k], groups.map((g) => c[g.rows[0]]), `${nk} chaves, seed ${seed}, chave ${k + 1}`));
    same(o[nk], groups.map((g) => g.rows.length), 'GroupCount');
    same(o[nk + 1], groups.map((g) => g.rows.reduce((s, r) => s + x[r], 0)).map((v) => v), 'sum');
    same(o[nk + 2], groups.map((g) => Math.max(...g.rows.map((r) => x[r]))), 'max');
    same(o[nk + 3], groups.map((g) => Math.min(...g.rows.map((r) => x[r]))), 'min');
  }
});

test('groupsummary: chaves lógicas, textuais e mistas, e a associação entre chave, contagem e estatística', async () => {
  const s = ['b', 'a', 'b', 'a', 'c', 'a'], f = [1, 0, 0, 1, 1, 0], k = [2, 2, 1, 2, 1, 1], x = [1, 2, 3, 4, 5, 6];
  const r = await both(`S = {${s.map((t) => `'${t}'`).join('; ')}}; F = logical(${lit(f)}); K = ${lit(k)};
T = table(S, F, K, ${lit(x)}, 'VariableNames', {'S', 'F', 'K', 'x'});
G = groupsummary(T, {'S', 'F', 'K'}, 'sum', 'x');
for i = 1:height(G); fprintf('%s %d %d %d %g|', G.S{i}, G.F(i), G.K(i), G.GroupCount(i), G.sum_x(i)); end; fprintf('\\n');
H = groupsummary(T, {'F', 'S'}, 'max', 'x');
for i = 1:height(H); fprintf('%d %s %d %g|', H.F(i), H.S{i}, H.GroupCount(i), H.max_x(i)); end; fprintf('\\n');`);
  const groups = referenceGroups([s, f, k], true).map((g) => `${s[g.rows[0]]} ${f[g.rows[0]]} ${k[g.rows[0]]} ${g.rows.length} ${g.rows.reduce((a, rr) => a + x[rr], 0)}|`).join('');
  const groups2 = referenceGroups([f, s], true).map((g) => `${f[g.rows[0]]} ${s[g.rows[0]]} ${g.rows.length} ${Math.max(...g.rows.map((rr) => x[rr]))}|`).join('');
  assert.deepEqual(r.text.replace(/\n/g, ''), groups + groups2);
});

test('groupsummary: ausentes em várias posições das chaves, com IncludeMissingGroups true e false', async () => {
  const a = [1, NaN, 1, 2, NaN, 2, 1, 2], b = ['x', 'y', '', 'x', 'x', 'y', 'x', 'x'], x = [1, 2, 3, 4, 5, 6, 7, 8];
  const base = `T = table(${lit(a)}, {${b.map((t) => `'${t}'`).join('; ')}}, ${lit(x)}, 'VariableNames', {'a', 'b', 'x'});`;
  for (const include of [true, false]) {
    const r = await both(`${base}
G = groupsummary(T, {'a', 'b'}, 'sum', 'x', 'IncludeMissingGroups', ${include});
for i = 1:height(G); fprintf('%g %d %d %g|', G.a(i), numel(G.b{i}) + 2 * strcmp(G.b{i}, 'x') + 4 * strcmp(G.b{i}, 'y'), G.GroupCount(i), G.sum_x(i)); end; fprintf('\\n');`);
    const groups = referenceGroups([a, b], include).map((g) => `${a[g.rows[0]]} ${b[g.rows[0]].length + 2 * (b[g.rows[0]] === 'x') + 4 * (b[g.rows[0]] === 'y')} ${g.rows.length} ${g.rows.reduce((s, r) => s + x[r], 0)}|`).join('');
    assert.equal(r.text.replace(/\n/g, ''), groups, `IncludeMissingGroups ${include}`);
  }
});

// ---- 2. min, max e range sem estourar a pilha ------------------------------------------------------------------------------------
test('groupsummary: min, max e range de um grupo com 200 mil elementos (e 1 milhão), positivos e negativos', async () => {
  for (const n of [200000, 1000000]) {
    const r = await both(`x = ((1:${n})' - ${n / 2}) .* 3; g = ones(${n}, 1);
G = groupsummary(table(g, x, 'VariableNames', {'g', 'x'}), 'g', {'min', 'max', 'range', 'mean', 'median'}, 'x'); fprintf('%.17g ', [G.min_x G.max_x G.range_x G.mean_x G.median_x]); fprintf('\\n');`);
    same(nums(r.text), [(1 - n / 2) * 3, (n / 2) * 3, (n - 1) * 3, 1.5, 1.5], `${n} elementos`);
  }
});

test('groupsummary: min/max/range com NaN, infinitos e grupo só com ausentes', async () => {
  const r = await both(`T = table([1; 1; 1; 2; 2; 3; 3; 4], [NaN; -5; 7; Inf; -Inf; NaN; NaN; 2], 'VariableNames', {'g', 'x'});
G = groupsummary(T, 'g', {'min', 'max', 'range', 'sum', 'nnz', 'nummissing'}, 'x');
fprintf('%.17g ', G.min_x'); fprintf('\\n'); fprintf('%.17g ', G.max_x'); fprintf('\\n'); fprintf('%.17g ', G.range_x'); fprintf('\\n'); fprintf('%.17g ', G.sum_x'); fprintf('\\n'); fprintf('%.17g ', G.nnz_x'); fprintf('\\n'); fprintf('%.17g ', G.nummissing_x'); fprintf('\\n');`);
  const o = rows(r.text);
  same(o[0], [-5, -Infinity, NaN, 2], 'min'); same(o[1], [7, Infinity, NaN, 2], 'max'); same(o[2], [12, Infinity, NaN, 0], 'range');
  same(o[3], [2, NaN, 0, 2], 'sum'); same(o[4], [2, 2, 0, 1], 'nnz'); same(o[5], [1, 0, 2, 0], 'nummissing');
});

// ---- 3. estatísticas robustas ----------------------------------------------------------------------------------------------------
const STATS = ['mean', 'median', 'var', 'std'];
async function stats(values) {
  const r = await both(`T = table(ones(${values.length}, 1), ${lit(values)}, 'VariableNames', {'g', 'x'});
G = groupsummary(T, 'g', {'mean', 'median', 'var', 'std'}, 'x'); fprintf('%.17g ', [G.mean_x G.median_x G.var_x G.std_x]); fprintf('\\n');`);
  return Object.fromEntries(nums(r.text).map((v, i) => [STATS[i], v]));
}
test('estatísticas de grupo: valores no limite do double não estouram sem necessidade', async () => {
  let s = await stats([1e308, 1e308]); assert.deepEqual(s, { mean: 1e308, median: 1e308, var: 0, std: 0 });
  s = await stats([-1e308, -1e308]); assert.deepEqual(s, { mean: -1e308, median: -1e308, var: 0, std: 0 });
  s = await stats([-1e308, 1e308]);
  assert.equal(s.mean, 0); assert.equal(s.median, 0); assert.equal(s.var, Infinity, 'a variância excede o double (inevitável)');
  close(s.std, 1.4142135623730951e308, 1e-15, 'std de [-1e308 1e308]');
  s = await stats([1e308, -1e308, 1e308, -1e308]);
  assert.equal(s.mean, 0); assert.equal(s.median, 0); assert.equal(s.var, Infinity);
  close(s.std, Math.sqrt(4 / 3) * 1e308, 1e-15, 'std de quatro');
  s = await stats([1.7e308, 1.7e308, 1.7e308]); assert.deepEqual(s, { mean: 1.7e308, median: 1.7e308, var: 0, std: 0 });
});
test('estatísticas de grupo: subnormais, grandes com pequena dispersão, constantes, um elemento e não finitos', async () => {
  let s = await stats([5e-324, 1e-323]);
  assert.equal(s.mean, 1e-323, 'média de subnormais (arredondada ao par)'); // (5e-324+1e-323)/2 = 7.5e-324 -> 1e-323 (par)
  assert.ok(s.std > 0 && s.std <= 1e-323, `std subnormal ${s.std}`);
  s = await stats([1e8 + 1, 1e8 + 2, 1e8 + 3, 1e8 + 4]);
  assert.equal(s.mean, 100000002.5); close(s.var, 5 / 3, 1e-13, 'var com offset grande'); close(s.std, Math.sqrt(5 / 3), 1e-13, 'std com offset grande');
  s = await stats([7, 7, 7, 7]); assert.deepEqual(s, { mean: 7, median: 7, var: 0, std: 0 });
  s = await stats([3]); assert.deepEqual(s, { mean: 3, median: 3, var: 0, std: 0 });
  s = await stats([1, Infinity, 3]); assert.equal(s.mean, Infinity); assert.equal(s.median, 3); assert.ok(Number.isNaN(s.var) && Number.isNaN(s.std), 'var/std com Inf: NaN');
  s = await stats([-Infinity, Infinity]); assert.ok(Number.isNaN(s.mean)); assert.ok(Number.isNaN(s.median));
  s = await stats([2, NaN, 4]); assert.deepEqual(s, { mean: 3, median: 3, var: 2, std: Math.sqrt(2) });
  s = await stats([NaN, NaN]); assert.ok(Object.values(s).every(Number.isNaN), 'grupo só com ausentes');
});
test('estatísticas de grupo: dados comuns conferem com a referência de duas passadas (tolerância 1e-13)', async () => {
  const rand = rng(7);
  for (const n of [2, 3, 10, 101, 1000]) {
    const v = Array.from({ length: n }, () => (rand() - 0.5) * 2e6);
    const s = await stats(v);
    const m = v.reduce((a, b) => a + b, 0) / n, var0 = v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
    const sorted = [...v].sort((a, b) => a - b), med = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    close(s.mean, m, 1e-13, `mean n=${n}`); close(s.var, var0, 1e-13, `var n=${n}`); close(s.std, Math.sqrt(var0), 1e-13, `std n=${n}`); assert.equal(s.median, med);
  }
});

// ---- 4. fillmissing linear sem overflow ------------------------------------------------------------------------------------------
test('fillmissing linear: extremos de sinais opostos e iguais não estouram', async () => {
  const r = await both(`fprintf('%.17g ', fillmissing([-1e308 NaN 1e308], 'linear')); fprintf('\\n'); fprintf('%.17g ', fillmissing([1e308 NaN 1e308], 'linear')); fprintf('\\n'); fprintf('%.17g ', fillmissing([-1e308 NaN -1e308], 'linear')); fprintf('\\n');
fprintf('%.17g ', fillmissing([1.7e308 NaN NaN -1.7e308], 'linear')); fprintf('\\n');`);
  const o = rows(r.text);
  same(o[0], [-1e308, 0, 1e308], 'opostos'); same(o[1], [1e308, 1e308, 1e308], 'iguais +'); same(o[2], [-1e308, -1e308, -1e308], 'iguais -');
  close(o[3][1], 1.7e308 / 3, 1e-14, 'um terço'); close(o[3][2], -1.7e308 / 3, 1e-14, 'dois terços');
});
test('fillmissing linear: SamplePoints de grande magnitude, não uniformes, extrapolação nas duas pontas e posições preenchidas', async () => {
  const r = await both(`fprintf('%.17g ', fillmissing([0 NaN 10], 'linear', 'SamplePoints', [-1e308 0 1e308])); fprintf('\\n');
fprintf('%.17g ', fillmissing([0 NaN 10], 'linear', 'SamplePoints', [1e300 2e300 5e300])); fprintf('\\n');
fprintf('%.17g ', fillmissing([NaN 2 NaN NaN 8 NaN], 'linear', 'SamplePoints', [0 1 2 4 10 11])); fprintf('\\n');
[y, q] = fillmissing([NaN 1 NaN 3 NaN], 'linear', 'EndValues', 'none'); fprintf('%.17g ', y); fprintf('\\n'); fprintf('%.17g ', q); fprintf('\\n');
c = fillmissing([1 NaN; NaN 4; 5 NaN; 7 8], 'linear'); fprintf('%.17g ', c(:)'); fprintf('\\n');`);
  const o = rows(r.text);
  same(o[0], [0, 5, 10], 'SamplePoints enormes'); close(o[1][1], 2.5, 1e-15, 'SamplePoints 1e300');
  [1 + 1 / 3, 2, 2 + 2 / 3, 4, 8, 8 + 2 / 3].forEach((v, i) => close(o[2][i], v, 1e-15, `não uniforme[${i}]`));
  same(o[3], [NaN, 1, 2, 3, NaN], 'EndValues none'); same(o[4], [0, 0, 1, 0, 0], 'posições preenchidas');
  same(o[5], [1, 3, 5, 7, 2, 4, 6, 8], 'matriz coluna a coluna');
});
test('fillmissing: SamplePoints não finitos, repetidos ou não crescentes são recusados', async () => {
  for (const sp of ['[1 Inf 3]', '[NaN 1 2]', '[1 1 2]', '[3 2 1]']) await fails(`y = fillmissing([1 NaN 3], 'linear', 'SamplePoints', ${sp});`, 'badArgument');
});

// ---- 5. métodos sem herança do protótipo -----------------------------------------------------------------------------------------
test('groupsummary: nomes herdados do protótipo não são métodos, em qualquer caixa e dentro de células', async () => {
  for (const m of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', 'Constructor', 'foo', 'MEANX']) {
    const msgs = await fails(`G = groupsummary(table([1; 1], [2; 3], 'VariableNames', {'g', 'x'}), 'g', '${m}', 'x');`, 'badArgument');
    assert.match(msgs.en, /unknown method/); assert.match(msgs['pt-BR'], /método desconhecido/); assert.match(msgs.es, /método desconocido/);
    await fails(`G = groupsummary(table([1; 1], [2; 3], 'VariableNames', {'g', 'x'}), 'g', {'mean', '${m}'}, 'x');`, 'badArgument');
  }
  const r = await both(`G = groupsummary(table([1; 1], [2; 4], 'VariableNames', {'g', 'x'}), 'g', {'MEAN', 'Max'}, 'x'); fprintf('%.17g ', [G.mean_x G.max_x]); fprintf('\\n');`);
  same(nums(r.text), [3, 4], 'caixa mista');
  await fails(`G = groupsummary(table([1; 1], [2; 3], 'VariableNames', {'g', 'x'}), 'g', 5, 'x');`, 'badArgument');
});

// ---- 6. revisão complementar -----------------------------------------------------------------------------------------------------
test('join: chaves compostas sem colisão na representação interna (texto com separadores e números parecidos)', async () => {
  const r = await both(`A = table({'a'; 'a b'; 'x'}, {'b c'; 'c'; 'z'}, 'VariableNames', {'k1', 'k2'});
B = table({'a b'; 'a'; 'x'}, {'c'; 'b c'; 'z'}, [1; 2; 3], 'VariableNames', {'k1', 'k2', 'v'});
C = join(A, B); fprintf('%.17g ', C.v'); fprintf('\\n');
D = table([1; 12], [23; 3], 'VariableNames', {'p', 'q'}); E = table([12; 1], [3; 23], [100; 200], 'VariableNames', {'p', 'q', 'w'}); F = join(D, E); fprintf('%.17g ', F.w'); fprintf('\\n');`);
  same(rows(r.text).flat(), [2, 1, 3, 200, 100], 'chaves compostas');
});
test('join: chaves com NUL no texto não colidem com a combinação de duas chaves', async () => {
  const r = await both(`s = sprintf('a%cb', 0); A = table({s; 'a'}, {'x'; 'b'}, 'VariableNames', {'k1', 'k2'});
B = table({'a'; s}, {'b'; 'x'}, [1; 2], 'VariableNames', {'k1', 'k2', 'v'}); C = join(A, B); fprintf('%.17g ', C.v'); fprintf('\\n');`);
  same(nums(r.text), [2, 1], 'NUL');
});
test('join: tipos incompatíveis e chaves ausentes têm erro claro', async () => {
  await fails("join(table([1; 2], 'VariableNames', {'k'}), table({'a'; 'b'}, [1; 2], 'VariableNames', {'k', 'v'}));", 'badArgument');
  await fails("join(table([NaN; 1], 'VariableNames', {'k'}), table([NaN; 1], [5; 6], 'VariableNames', {'k', 'v'}));", 'joinMissingKey');
});
test('join: sufixos _left/_right respeitam o limite de 63 caracteres e nomes já usados', async () => {
  const long = 'v'.repeat(62);
  const r = await both(`A = table([1; 2], [3; 4], [5; 6], 'VariableNames', {'k', '${long}', 'w_right'}); B = table([2; 1], [7; 8], [9; 10], 'VariableNames', {'k', '${long}', 'w'});
C = join(A, B, 'Keys', 'k'); n = C.Properties.VariableNames; m = 0; u = 0; for i = 1:numel(n); m = max(m, numel(n{i})); d = 1; for j = 1:i-1; if strcmp(n{i}, n{j}); d = 0; end; end; u = u + d; end; fprintf('%.17g ', numel(n)); fprintf('\\n'); fprintf('%.17g ', m); fprintf('\\n'); fprintf('%.17g ', u); fprintf('\\n');`);
  const o = rows(r.text).flat();
  assert.equal(o[0], 5); assert.ok(o[1] <= 63, 'nomes de até 63 caracteres'); assert.equal(o[2], 5, 'nomes únicos');
});
test('groupsummary: nomes de saída longos ou repetidos ficam válidos e únicos', async () => {
  const long = 'x'.repeat(60);
  const r = await both(`T = table([1; 1], [2; 3], 'VariableNames', {'GroupCount', '${long}'}); G = groupsummary(T, 'GroupCount', {'mean', 'sum'}, '${long}');
n = G.Properties.VariableNames; m = 0; u = 0; for i = 1:numel(n); m = max(m, numel(n{i})); d = 1; for j = 1:i-1; if strcmp(n{i}, n{j}); d = 0; end; end; u = u + d; end; fprintf('%.17g ', numel(n)); fprintf('\\n'); fprintf('%.17g ', m); fprintf('\\n'); fprintf('%.17g ', u); fprintf('\\n');`);
  const o = rows(r.text).flat();
  assert.equal(o[0], 4); assert.ok(o[1] <= 63); assert.equal(o[2], 4);
});
test('rmmissing: a 2.ª saída segue a orientação do vetor; esquema preservado quando todas as linhas saem; variável multicoluna', async () => {
  const r = await both(`[y, q] = rmmissing([1 NaN 3]); fprintf('%.17g ', size(q)); fprintf('\\n');
[y2, q2] = rmmissing([NaN; 2; NaN]); fprintf('%.17g ', size(q2)); fprintf('\\n');
T = table([NaN; NaN], {'a'; 'b'}, 'VariableNames', {'x', 's'}); R = rmmissing(T); fprintf('%.17g ', size(R)); fprintf('\\n'); 
M = table([1 2; 3 NaN; 5 6], [7; 8; 9], 'VariableNames', {'m', 'p'}); N = rmmissing(M); fprintf('%.17g ', size(N.m)); fprintf('\\n');
E = rmmissing([NaN NaN]); fprintf('%.17g ', size(E)); fprintf('\\n'); F = rmmissing({'' ; ''}); fprintf('%.17g ', size(F)); fprintf('\\n');`);
  const o = r.text.split('\n').filter((l) => l.trim());
  same(nums(o[0]), [1, 3], 'tf de vetor linha é linha'); same(nums(o[1]), [3, 1], 'tf de vetor coluna é coluna'); same(nums(o[2]), [0, 2], 'esquema preservado');
  same(nums(o[o.length - 3]), [2, 2], 'multicoluna'); same(nums(o[o.length - 2]), [1, 0], 'vetor vazio'); same(nums(o[o.length - 1]), [0, 1], 'célula vazia');
});
test('fillmissing: não altera a entrada e preserva lógicos e estruturas', async () => {
  const r = await both(`x = [1 NaN 3]; y = fillmissing(x, 'linear'); disp(x); disp(y); L = logical([1 0]); disp(class(fillmissing(L, 'previous')));
T = table([1; NaN; 3], 'VariableNames', {'x'}); U = fillmissing(T, 'next'); fprintf('%.17g ', T.x'); fprintf('\\n'); fprintf('%.17g ', U.x'); fprintf('\\n');`);
  const o = r.text.split('\n').filter((l) => l.trim());
  same(nums(o[0]), [1, NaN, 3], 'entrada'); same(nums(o[1]), [1, 2, 3], 'saída'); assert.equal(o[2].trim(), 'logical'); same(nums(o[3]), [1, NaN, 3], 'tabela'); same(nums(o[4]), [1, 3, 3], 'preenchida');
});
