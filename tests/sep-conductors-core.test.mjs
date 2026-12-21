// Etapa U1: núcleo puro dos condutores identificados (sem DOM, sem editor).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalSet, defaultConductors, bundleDomain, parseBundleDomain, isIdentifiedBundle, checkBundleDomains, suggestAdapter,
  flattenNets, resolveGroupMembers, selectConductors, permuteConductors, hasNeutral, withoutNeutral, COMMON_SETS,
} from '../assets/js/editor/conductors.js';
import {checkPortCompatibility} from '../assets/js/editor/document.js';

const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));

test('conjunto canônico: a ordem de entrada não importa', () => {
  for (const set of ['ABC', 'ABCN', 'AB', 'AN']) for (const p of perms([...set])) {
    assert.equal(canonicalSet(p.join('')).set, set);
    assert.equal(canonicalSet(p).set, set);
  }
});

test('conjunto: recusa vazio, id desconhecido e repetição', () => {
  assert.equal(canonicalSet('').code, 'conductors-empty');
  assert.equal(canonicalSet([]).code, 'conductors-empty');
  assert.equal(canonicalSet(null).code, 'conductors-empty');
  assert.deepEqual([canonicalSet('ABX').code, canonicalSet('ABX').conductor], ['conductor-invalid', 'X']);
  assert.deepEqual([canonicalSet('AAB').code, canonicalSet('AAB').conductor], ['conductor-duplicate', 'A']);
});

test('tamanho padrão da porta: 3 -> ABC, 4 -> ABCN, outros exigem conjunto explícito', () => {
  assert.equal(defaultConductors(3), 'ABC');
  assert.equal(defaultConductors(4), 'ABCN');
  for (const n of [1, 2, 5]) assert.equal(defaultConductors(n), null);
});

test('domínio canônico e ida e volta', () => {
  for (const s of COMMON_SETS) {
    const d = bundleDomain(s);
    assert.equal(d.domain, `b.e#${s}`);
    const p = parseBundleDomain(d.domain);
    assert.deepEqual([p.identified, p.set, p.size], [true, s, s.length]);
    assert.equal(isIdentifiedBundle(d.domain), true);
  }
  assert.equal(bundleDomain('CBA').domain, 'b.e#ABC');
  assert.equal(bundleDomain('ABC', 's').code, 'bundle-kind-unsupported');
  assert.equal(bundleDomain('AAB').code, 'conductor-duplicate');
});

test('parse: feixe anônimo legado, e formas inválidas', () => {
  assert.deepEqual(parseBundleDomain('b.eee'), {identified: false, codes: 'eee', size: 3});
  assert.equal(isIdentifiedBundle('b.eee'), false);
  for (const bad of ['b.e#CBA', 'b.e#', 'b.e#ABX', 'b.s#ABC', 'e#ABC', 'b.', 'b.e1', '', null, undefined, 3]) assert.equal(parseBundleDomain(bad), null, String(bad));
});

test('compatibilidade: só por igualdade de conjunto (ABC ≠ ABCN ≠ AB)', () => {
  assert.equal(checkBundleDomains('b.e#ABC', 'b.e#ABC').ok, true);
  const r = checkBundleDomains('b.e#ABC', 'b.e#ABCN');
  assert.deepEqual([r.ok, r.code, r.expected, r.found, r.adapter], [false, 'bundle-mismatch', 'ABC', 'ABCN', 'neutral']);
  const s = checkBundleDomains('b.e#ABC', 'b.e#AB');
  assert.deepEqual([s.code, s.expected, s.found, s.adapter], ['bundle-mismatch', 'ABC', 'AB', 'select']);
  assert.equal(checkBundleDomains('b.e#AB', 'b.e#BC').adapter, undefined);
});

test('compatibilidade: anônimo só liga a si mesmo e nunca a identificado', () => {
  assert.equal(checkBundleDomains('b.eee', 'b.eee').ok, true);
  assert.equal(checkBundleDomains('b.eee', 'b.ee').code, 'bundle-mismatch');
  assert.equal(checkBundleDomains('b.eee', 'b.e#ABC').code, 'bundle-identity-mismatch');
  assert.equal(checkBundleDomains('b.e#ABC', 'b.eee').code, 'bundle-identity-mismatch');
  assert.equal(checkBundleDomains('xyz', 'b.e#ABC').code, 'bundle-domain-invalid');
});

test('comportamento atual de checkPortCompatibility para feixes anônimos permanece (regressão)', () => {
  const eee = {kind: 'bundle', domain: 'b.eee'}, ee = {kind: 'bundle', domain: 'b.ee'};
  assert.equal(checkPortCompatibility(eee, {...eee}).ok, true);
  assert.equal(checkPortCompatibility(eee, ee).ok, false);
  // coerência: o núcleo novo concorda com o editor atual nos feixes anônimos
  assert.equal(checkBundleDomains('b.eee', 'b.ee').ok, checkPortCompatibility(eee, ee).ok);
});

test('sugestão de adaptador', () => {
  assert.equal(suggestAdapter('ABC', 'ABCN'), 'neutral');
  assert.equal(suggestAdapter('ABCN', 'ABC'), 'neutral');
  assert.equal(suggestAdapter('ABC', 'AB'), 'select');
  assert.equal(suggestAdapter('ABCN', 'AN'), 'select');
  assert.equal(suggestAdapter('AB', 'ABC'), null);
  assert.equal(suggestAdapter('ABC', 'ABC'), null);
  assert.equal(suggestAdapter('ABC', 'AX'), null);
});

test('achatamento: uma rede escalar por condutor, chaves determinísticas', () => {
  const f = flattenNets('N7', 'b.e#ABCN');
  assert.deepEqual(f.nets.map((n) => n.key), ['N7#A', 'N7#B', 'N7#C', 'N7#N']);
  assert.deepEqual(f.nets.map((n) => n.conductor), ['A', 'B', 'C', 'N']);
  assert.deepEqual(flattenNets('N7', bundleDomain('CA').domain).nets.map((n) => n.key), ['N7#A', 'N7#C']);
  // anônimo: posicional, como o model.js atual
  assert.deepEqual(flattenNets('N7', 'b.eee').nets.map((n) => n.key), ['N7[0]', 'N7[1]', 'N7[2]']);
  assert.equal(flattenNets('', 'b.e#ABC').code, 'root-invalid');
  assert.equal(flattenNets('N7', 'b.e#X').code, 'bundle-domain-invalid');
});

test('membros do grupo: cobrem exatamente o conjunto, ligando por nome', () => {
  const ok = resolveGroupMembers('b.e#ABC', {C: 'c', A: 'a', B: 'b'});
  assert.deepEqual(ok.members, {A: 'a', B: 'b', C: 'c'});
  assert.equal(resolveGroupMembers('b.e#ABC', {A: 'a', B: 'b'}).code, 'group-conductor-missing');
  assert.equal(resolveGroupMembers('b.e#ABC', {A: 'a', B: 'b', C: 'c', N: 'n'}).code, 'group-conductor-unknown');
  assert.equal(resolveGroupMembers('b.e#ABC', {A: 'a', B: 'a', C: 'c'}).code, 'group-pin-duplicate');
  assert.equal(resolveGroupMembers('b.e#ABC', {A: 'a', B: '', C: 'c'}).code, 'group-conductor-missing');
  assert.equal(resolveGroupMembers('b.e#ABC', [1]).code, 'group-members-invalid');
  assert.equal(resolveGroupMembers('b.eee', {}).code, 'bundle-domain-invalid');
});

test('seletor de fases: só subconjunto próprio, explícito', () => {
  assert.deepEqual(selectConductors('ABC', 'AB'), {ok: true, from: 'ABC', to: 'AB', kept: ['A', 'B'], dropped: ['C']});
  assert.deepEqual(selectConductors('ABCN', 'ABC').dropped, ['N']);
  assert.equal(selectConductors('AB', 'ABC').code, 'select-not-subset');
  assert.equal(selectConductors('ABC', 'ABC').code, 'select-identity');
  assert.equal(selectConductors('ABC', 'Z').code, 'conductor-invalid');
});

test('permutação: bijeção explícita (ACB), identidade sinalizada, não-bijeção recusada', () => {
  const acb = permuteConductors('ABC', {A: 'A', B: 'C', C: 'B'});
  assert.deepEqual([acb.ok, acb.identity, acb.map], [true, false, {A: 'A', B: 'C', C: 'B'}]);
  assert.equal(permuteConductors('ABC', {A: 'A', B: 'B', C: 'C'}).identity, true);
  assert.equal(permuteConductors('ABC', {A: 'A', B: 'A', C: 'B'}).code, 'permutation-not-bijective');
  assert.equal(permuteConductors('ABC', {A: 'A', B: 'B'}).code, 'permutation-invalid');
  assert.equal(permuteConductors('ABC', {A: 'A', B: 'B', C: 'X'}).code, 'permutation-invalid');
  assert.equal(permuteConductors('ABC', {A: 'A', B: 'B', C: 'C', N: 'N'}).code, 'permutation-invalid');
});

test('permutação: só A, B e C trocam; N e G permanecem fixos', () => {
  const ok = permuteConductors('ABCN', {A: 'A', B: 'C', C: 'B', N: 'N'});
  assert.deepEqual([ok.ok, ok.identity], [true, false]);
  assert.equal(permuteConductors('ABC', {A: 'C', B: 'A', C: 'B'}).ok, true);
  for (const [set, order, c] of [
    ['ABCN', {A: 'N', B: 'B', C: 'C', N: 'A'}, 'N'],
    ['ABCN', {A: 'A', B: 'B', C: 'N', N: 'C'}, 'N'],
    ['ABCN', {A: 'N', B: 'B', C: 'C', N: 'A'}, 'N'],
    ['ANG', {A: 'G', N: 'N', G: 'A'}, 'G'],
    ['ANG', {A: 'G', N: 'N', G: 'A'}, 'G'],
  ]) { const r = permuteConductors(set, order); assert.equal(r.ok, false); assert.equal(r.code, 'permutation-fixed-conductor', JSON.stringify(order)); }
  // casos da revisão: NBCA e GNA
  assert.equal(permuteConductors('ABCN', {A: 'N', B: 'B', C: 'C', N: 'A'}).code, 'permutation-fixed-conductor');
  assert.equal(permuteConductors('ANG', {A: 'G', N: 'N', G: 'A'}).code, 'permutation-fixed-conductor');
  assert.equal(permuteConductors('ANG', {A: 'A', N: 'G', G: 'N'}).code, 'permutation-fixed-conductor');
  assert.equal(permuteConductors('ABCNG', {A: 'A', B: 'C', C: 'B', N: 'N', G: 'G'}).ok, true);
});

test('neutro', () => {
  assert.equal(hasNeutral('ABCN'), true);
  assert.equal(hasNeutral('ABC'), false);
  assert.equal(withoutNeutral('ABCN'), 'ABC');
  assert.equal(withoutNeutral('AN'), 'A');
  assert.equal(withoutNeutral('N'), null);
});

test('propriedade: toda permutação de um conjunto gera o mesmo domínio e o mesmo achatamento', () => {
  for (const s of COMMON_SETS) {
    const ref = JSON.stringify(flattenNets('R', bundleDomain(s).domain));
    for (const p of perms([...s])) assert.equal(JSON.stringify(flattenNets('R', bundleDomain(p).domain)), ref);
  }
});
