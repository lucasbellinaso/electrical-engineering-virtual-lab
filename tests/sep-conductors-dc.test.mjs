// HVDC, fatia 1 (plano 12.1): identidade dos condutores CC e bases da zona CC. Sem editor e sem motor: só o núcleo puro.
import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalDcSet, canonicalSet, bundleDomain, parseBundleDomain, checkBundleDomains, flattenNets, resolveGroupMembers, DC_SETS} from '../assets/js/editor/conductors.js';
import {dcBases, symmetricBipoleBases} from '../assets/js/power-systems/dc-bases.js';

test('perfis CC: só PR, PN e PMN; a ordem de entrada não importa; id e conjunto inválidos são recusados com código', () => {
  assert.deepEqual(DC_SETS, ['PR', 'PN', 'PMN']);
  for (const [input, set] of [['RP', 'PR'], ['NP', 'PN'], ['NMP', 'PMN'], [['N', 'M', 'P'], 'PMN']]) assert.equal(canonicalDcSet(input).set, set);
  assert.equal(canonicalDcSet('PX').code, 'conductor-invalid');
  assert.equal(canonicalDcSet('PP').code, 'conductor-duplicate');
  assert.equal(canonicalDcSet('').code, 'conductors-empty');
  for (const bad of ['P', 'PM', 'MN', 'PNR', 'PMNR']) assert.equal(canonicalDcSet(bad).code, 'dc-set-unsupported', bad);
});
test('o sistema faz parte da identidade: b.e#... é CA e b.d#... é CC; N do CA e N do CC não se confundem', () => {
  assert.equal(bundleDomain('NP', 'd').domain, 'b.d#PN');
  assert.equal(bundleDomain('ABCN', 'e').domain, 'b.e#ABCN');
  assert.equal(canonicalSet('PN').code, 'conductor-invalid', 'P não existe no CA');
  assert.deepEqual(parseBundleDomain('b.d#PMN'), {identified: true, codes: 'd', system: 'dc', set: 'PMN', list: ['P', 'M', 'N'], size: 3});
  assert.equal(parseBundleDomain('b.e#ABC').system, 'ac');
  assert.equal(parseBundleDomain('b.d#NP'), null, 'só a forma canônica');
  assert.equal(parseBundleDomain('b.d#PX'), null);
  assert.equal(parseBundleDomain('b.x#PN'), null);
  assert.equal(bundleDomain('PN', 'x').code, 'bundle-kind-unsupported');
});
test('ligações: CC liga em CC do mesmo perfil; CA nunca liga em CC, e o motivo é de sistema, sem adaptador', () => {
  assert.deepEqual(checkBundleDomains('b.d#PN', 'b.d#PN'), {ok: true});
  const sys = checkBundleDomains('b.e#ABC', 'b.d#PN');
  assert.deepEqual([sys.ok, sys.code, sys.expected, sys.found, sys.adapter], [false, 'bundle-system-mismatch', 'ac', 'dc', undefined]);
  assert.equal(checkBundleDomains('b.e#AN', 'b.d#PN').code, 'bundle-system-mismatch', 'N do CA não liga no N do CC');
  for (const [a, b] of [['b.d#PN', 'b.d#PMN'], ['b.d#PN', 'b.d#PR'], ['b.d#PR', 'b.d#PMN']]) {
    const r = checkBundleDomains(a, b);
    assert.deepEqual([r.ok, r.code, r.adapter], [false, 'bundle-mismatch', undefined], `${a} × ${b}: retorno metálico e polo negativo não se inferem`);
  }
  assert.equal(checkBundleDomains('b.e#ABC', 'b.e#ABCN').adapter, 'neutral', 'o CA mantém a sugestão de adaptador');
});
test('achatamento e membros: uma rede por condutor CC, sem unir M, R, neutro CA nem terra', () => {
  assert.deepEqual(flattenNets('L1', 'b.d#PMN').nets, [{conductor: 'P', key: 'L1#P'}, {conductor: 'M', key: 'L1#M'}, {conductor: 'N', key: 'L1#N'}]);
  const keysAc = flattenNets('L1', 'b.e#ABCN').nets.map((n) => n.key), keysDc = flattenNets('L1', 'b.d#PN').nets.map((n) => n.key);
  assert.ok(keysAc.includes('L1#N') && keysDc.includes('L1#N'), 'mesmo texto de chave só dentro do próprio feixe: o domínio decide');
  const ok = resolveGroupMembers('b.d#PN', {P: 'p', N: 'n'});
  assert.equal(ok.ok, true);
  assert.equal(resolveGroupMembers('b.d#PN', {P: 'p', R: 'r'}).code, 'group-conductor-unknown');
  assert.equal(resolveGroupMembers('b.d#PN', {P: 'p'}).code, 'group-conductor-missing');
});
test('bases CC: bipolo ±320 kV e 1 GW dá 1,5625 kA nas duas convenções, e Zb difere (409,6 ohm contra 204,8 ohm)', () => {
  const b = symmetricBipoleBases({Vpole: 320e3, Ptotal: 1e9});
  assert.equal(b.ok, true);
  assert.deepEqual([b.poleToPole.Vb, b.poleToPole.Pb, b.poleToGround.Vb, b.poleToGround.Pb], [640e3, 1e9, 320e3, 500e6]);
  assert.equal(b.poleToPole.Ib, 1562.5);
  assert.equal(b.poleToGround.Ib, 1562.5);
  assert.ok(Math.abs(b.poleToPole.Zb - 409.6) < 1e-9);
  assert.ok(Math.abs(b.poleToGround.Zb - 204.8) < 1e-9);
  assert.ok(Math.abs(b.poleToPole.Zb - 2 * b.poleToGround.Zb) < 1e-9);
  // sem fator trifásico: Ib = P/V, Zb = V²/P, e Zb·Ib² = Pb
  const z = dcBases({V: 100e3, P: 50e6, terminals: 'pole-return', scope: 'total'});
  assert.ok(Math.abs(z.Zb * z.Ib ** 2 - z.Pb) < 1e-6);
});
test('bases CC: entradas inválidas são recusadas com código, sem inferir tensão polo–terra', () => {
  const ok = {V: 1e5, P: 1e6, terminals: 'pole-pole', scope: 'total'};
  for (const [patch, code] of [[{V: 0}, 'dc-base-voltage-invalid'], [{V: NaN}, 'dc-base-voltage-invalid'], [{P: -1}, 'dc-base-power-invalid'], [{P: '5'}, 'dc-base-power-invalid'],
    [{terminals: undefined}, 'dc-base-terminals-invalid'], [{terminals: 'ac'}, 'dc-base-terminals-invalid'], [{scope: undefined}, 'dc-base-scope-invalid']]) assert.equal(dcBases({...ok, ...patch}).code, code, JSON.stringify(patch));
  assert.equal(symmetricBipoleBases({Vpole: 0, Ptotal: 1}).code, 'dc-base-voltage-invalid');
  // a potência inválida com tensão válida é diagnosticada como potência (e não como tensão)
  for (const Ptotal of [0, -1, undefined, NaN, '1']) assert.equal(symmetricBipoleBases({Vpole: 320e3, Ptotal}).code, 'dc-base-power-invalid', String(Ptotal));
  for (const Vpole of [0, -1, undefined]) assert.equal(symmetricBipoleBases({Vpole, Ptotal: 1e9}).code, 'dc-base-voltage-invalid', String(Vpole));
});
test('bases CC: grandezas extremas não estouram no produto intermediário e o resultado é sempre finito', () => {
  const big = dcBases({V: 1e200, P: 1e200, terminals: 'pole-pole', scope: 'total'});
  assert.deepEqual([big.ok, big.Ib, big.Zb], [true, 1, 1e200 / 1]);
  assert.equal(dcBases({V: 1e-300, P: 1e300, terminals: 'pole-pole', scope: 'total'}).code, 'dc-base-out-of-range');
});
