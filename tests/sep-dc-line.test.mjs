// HVDC, fatia 2 (plano 12.1): barra e linha CC. Núcleo puro, domínio dos pinos e regime permanente da linha contra a solução nodal resistiva independente.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {dcLineMatrices} from '../assets/js/editor/dc-line-parameters.js';
import {groupsOf, compileMap, expandGroupPins, groupDomain, dcLinePins} from '../assets/js/editor/port-profile.js';
import {checkBundleDomains, parseBundleDomain} from '../assets/js/editor/conductors.js';
import {SEP_COMPAT, classifyType, sepLibrary} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-dcline-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const near = (a, b, rel, msg = '') => assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-12), `${msg}: ${a} vs ${b}`);
const BASE = {len: 100, R: 0.01, L: 1e-3, Lm: 0.2e-3, C: 15e-9, Rr: 0.02, Lr: 1.5e-3};

test('matrizes: R e L por condutor, retorno sem capacitância, Lm entre todos; o modelo série não lê C', () => {
  const m = dcLineMatrices({conductors: 'PMN', ...BASE});
  assert.deepEqual(m.list, ['P', 'M', 'N']);
  assert.deepEqual(m.R, [[1, 0, 0], [0, 2, 0], [0, 0, 1]]);
  m.L.forEach((row, i) => row.forEach((x, j) => near(x, [[0.1, 0.02, 0.02], [0.02, 0.15, 0.02], [0.02, 0.02, 0.1]][i][j], 1e-12)));
  assert.deepEqual(m.C.map((x) => x / 100), [15e-9, 0, 15e-9]);
  const pn = dcLineMatrices({conductors: 'PN', ...BASE, Rr: undefined, Lr: undefined});
  assert.deepEqual([pn.list, pn.L.length], [['P', 'N'], 2]);
  assert.equal(dcLineMatrices({conductors: 'PR', ...BASE, model: 'series', C: undefined}).C, null);
});
test('entradas recusadas com código: conjunto, comprimento, valores, retorno ausente e Lm não passivo', () => {
  const bad = (o, code) => assert.throws(() => dcLineMatrices({conductors: 'PN', ...BASE, ...o}), (e) => e.code === code, JSON.stringify(o));
  bad({conductors: 'ABC'}, 'dc-line-invalid-conductors'); bad({conductors: 'P'}, 'dc-line-invalid-conductors'); bad({len: 0}, 'dc-line-invalid-input'); bad({R: -1}, 'dc-line-invalid-input');
  bad({L: 0}, 'dc-line-invalid-input'); bad({C: 0}, 'dc-line-invalid-input'); bad({model: 'x'}, 'dc-line-invalid-input'); bad({Lm: 1e-3}, 'dc-line-not-passive'); bad({Lm: 1.5e-3}, 'dc-line-not-passive');
  assert.throws(() => dcLineMatrices({conductors: 'PMN', ...BASE, Rr: undefined}), (e) => e.code === 'dc-line-invalid-input');
  assert.throws(() => dcLineMatrices({conductors: 'PR', ...BASE, Lr: 0}), (e) => e.code === 'dc-line-invalid-input');
});

test('perfil: pinos por condutor, domínio CC das portas P e Q, mapa de compilação e expansão por nome; CA nunca liga', () => {
  assert.deepEqual(dcLinePins({conductors: 'PMN'}), {set: 'PMN', end1: ['p', 'm', 'n'], end2: ['p2', 'm2', 'n2'], g: 'g'});
  const sides = groupsOf('line_dc', {view: 'uni', conductors: 'PMN'});
  assert.deepEqual(sides.map((s) => [s.group, s.pins, groupDomain(s)]), [['P', ['p', 'm', 'n'], 'b.d#PMN'], ['Q', ['p2', 'm2', 'n2'], 'b.d#PMN']]);
  assert.deepEqual(compileMap('line_dc', {view: 'uni', conductors: 'PN'}, 'Q'), {conductors: {P: 'p2', N: 'n2'}});
  assert.deepEqual(compileMap('line_dc', {view: 'uni', conductors: 'PN'}, 'G'), {pin: 'g'});
  assert.deepEqual(expandGroupPins('line_dc', {view: 'uni', conductors: 'PR'}, {P: 'bus1', Q: 'bus2', G: 'gnd'}).ports, {p: 'bus1.P', r: 'bus1.R', p2: 'bus2.P', r2: 'bus2.R', g: 'gnd'});
  assert.equal(checkBundleDomains('b.e#ABC', 'b.d#PN').code, 'bundle-system-mismatch');
  assert.equal(checkBundleDomains(groupDomain(sides[0]), 'b.d#PN').code, 'bundle-mismatch');
  assert.deepEqual(groupsOf('line_dc', {conductors: 'PN'}), [], 'no perfil convencional não há porta agrupada');
});
test('editor: pinos do componente nos dois perfis e a barra CC com domínio b.d#...', () => {
  const comp = (type, params) => ({id: 'X', type, domainId: reg.getType(type).domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, s]) => [k, s.default])), ...params}});
  const ids = (c) => componentPorts(reg, c).map((p) => p.id);
  assert.deepEqual(ids(comp('line_dc', {conductors: 'PMN'})), ['p', 'm', 'n', 'p2', 'm2', 'n2', 'g']);
  assert.deepEqual(ids(comp('line_dc', {conductors: 'PN', lineModel: 'series'})), ['p', 'n', 'p2', 'n2']);
  const uni = componentPorts(reg, comp('line_dc', {conductors: 'PN', view: 'uni'}));
  assert.deepEqual(uni.map((p) => [p.id, p.domain ?? p.kind]), [['P', 'b.d#PN'], ['Q', 'b.d#PN'], ['G', 'electrical']].map(([a, b]) => [a, uni.find((q) => q.id === a).domain ?? b]));
  assert.equal(parseBundleDomain(uni[0].domain)?.system, 'dc');
  const bus = componentPorts(reg, comp('busbar', {conductors: 'PMN', taps: 3}));
  assert.ok(bus.every((p) => parseBundleDomain(p.domain)?.set === 'PMN' && parseBundleDomain(p.domain).system === 'dc'));
  assert.equal(checkBundleDomains(bus[0].domain, comp('busbar', {conductors: 'ABC'}) && componentPorts(reg, comp('busbar', {conductors: 'ABC'}))[0].domain).code, 'bundle-system-mismatch');
  assert.equal(parseBundleDomain(componentPorts(reg, comp('busbar', {conductors: 'ABCN'}))[0].domain).system, 'ac', 'a barra CA não mudou');
});
test('catálogo: a linha CC é item exclusivo da região, classificado, e a paleta o oferece', () => {
  assert.equal(classifyType('line_dc'), 'catalog');
  assert.ok(SEP_COMPAT.some((i) => i.id === 'dc_line' && i.scope === 'region' && i.ref === 'line_dc'));
  const lib = sepLibrary({id: 'SEP1', analysis: 'transient', mode: 'emt', representation: 'abc'}, {known: new Set(reg.typeNames({includeHidden: true}))}).flatMap((g) => g.items);
  assert.equal(lib.find((i) => i.id === 'dc_line').enabled, true);
});

// ---- regime permanente contra a solução nodal resistiva independente ----
const run = async (parts, tStop = 1.5) => (await runModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: 2e-4, decimation: 20}}, {}, {loader})).signals;
const text = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const last = (a) => a[a.length - 1];
const meter = (id, net) => [C(`V${id}`, 'voltmeter', {p: net, v: `v${id}`}, {output: true}), C(`P${id}`, 'probe', {u: `v${id}`}, {name: `v${id}`})];
function solve(A, b) {   // Gauss com pivô parcial, independente do motor
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let k = 0; k < n; k++) {
    let p = k; for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
    [M[k], M[p]] = [M[p], M[k]];
    for (let i = k + 1; i < n; i++) { const f = M[i][k] / M[k][k]; for (let j = k; j <= n; j++) M[i][j] -= f * M[k][j]; }
  }
  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let acc = M[i][n]; for (let j = i + 1; j < n; j++) acc -= M[i][j] * x[j]; x[i] = acc / M[i][i]; }
  return x;
}
const rs = {R: 0.01, L: 1e-3, Lm: 0.2e-3, C: 15e-9, Rr: 0.02, Lr: 1.5e-3, len: 100};   // R por condutor: 1 Ω nos polos e 2 Ω no retorno
test('bipolar PN (sem retorno): a queda em cada polo é a de um divisor resistivo; a capacitância e o acoplamento não alteram o regime permanente', async () => {
  const V = 100, Rl = 20, S = await run([C('V1', 'vdc', {p: 'a1', n: '0'}, {V: String(V)}), C('V2', 'vdc', {p: '0', n: 'b1'}, {V: String(V)}),
    C('LD', 'line_dc', {p: 'a1', n: 'b1', p2: 'a2', n2: 'b2', g: '0'}, text({conductors: 'PN', ...rs, sections: 3})),
    C('RA', 'resistor', {p: 'a2', n: '0'}, {R: String(Rl)}), C('RB', 'resistor', {p: '0', n: 'b2'}, {R: String(Rl)}), ...meter('a', 'a2'), ...meter('b', 'b2')]);
  const want = V * Rl / (Rl + 1);
  near(last(S.va), want, 1e-5, 'polo positivo'); near(last(S.vb), -want, 1e-5, 'polo negativo');
});
test('monopolar PR: o laço polo + retorno fecha pela carga (V·Rl/(Rl + Rp + Rr)); o retorno não é aterrado pela linha', async () => {
  const V = 100, Rl = 20, S = await run([C('V1', 'vdc', {p: 'a1', n: '0'}, {V: String(V)}),
    C('LD', 'line_dc', {p: 'a1', r: '0', p2: 'a2', r2: 'r2', g: '0'}, text({conductors: 'PR', ...rs})), C('RL', 'resistor', {p: 'a2', n: 'r2'}, {R: String(Rl)}), ...meter('l', 'a2'), ...meter('r', 'r2')]);
  const I = V / (Rl + 1 + 2);
  near(last(S.vl) - last(S.vr), Rl * I, 1e-4, 'tensão na carga (a regularização tau dá erro relativo da ordem de 1e-5)'); near(last(S.vr), 2 * I, 1e-3, 'queda no retorno');
});
test('bipolar com retorno metálico PMN e cargas desiguais: a corrente no retorno e as tensões batem com a solução nodal independente', async () => {
  const V = 100, R1 = 20, R2 = 35, S = await run([C('V1', 'vdc', {p: 'a1', n: '0'}, {V: String(V)}), C('V2', 'vdc', {p: '0', n: 'b1'}, {V: String(V)}),
    C('LD', 'line_dc', {p: 'a1', m: '0', n: 'b1', p2: 'a2', m2: 'm2', n2: 'b2', g: '0'}, text({conductors: 'PMN', ...rs})),
    C('R1', 'resistor', {p: 'a2', n: 'm2'}, {R: String(R1)}), C('R2', 'resistor', {p: 'm2', n: 'b2'}, {R: String(R2)}), ...meter('a', 'a2'), ...meter('m', 'm2'), ...meter('b', 'b2')]);
  // nós do lado de recebimento: a2, m2, b2; condutância de cada trecho em série com a fonte do lado de envio (a1 = +V, m1 = terra, b1 = −V)
  const gP = 1 / 1, gM = 1 / 2, gN = 1 / 1, A = [[gP + 1 / R1, -1 / R1, 0], [-1 / R1, gM + 1 / R1 + 1 / R2, -1 / R2], [0, -1 / R2, gN + 1 / R2]];
  const x = solve(A, [gP * V, 0, gN * -V]);
  near(last(S.va), x[0], 2e-3, 'a2'); near(last(S.vm), x[1], 5e-3, 'm2'); near(last(S.vb), x[2], 2e-3, 'b2');
  assert.ok(Math.abs(x[1]) > 1e-3, 'o desequilíbrio das cargas move o potencial do retorno');
});

test('conjunto explícito inválido falha na compilação (P, ABC); só o campo ausente vira PN', async () => {
  const mk = (extra) => [C('V1', 'vdc', {p: 'a1', n: '0'}, {V: '100'}), C('V2', 'vdc', {p: '0', n: 'b1'}, {V: '100'}),
    C('LD', 'line_dc', {p: 'a1', n: 'b1', p2: 'a2', n2: 'b2', g: '0'}, text({...rs, sections: 1, ...extra})),
    C('RA', 'resistor', {p: 'a2', n: '0'}, {R: '20'}), C('RB', 'resistor', {p: '0', n: 'b2'}, {R: '20'})];
  for (const bad of ['P', 'ABC']) await assert.rejects(() => run(mk({conductors: bad}), 0.01), /conductors|fora de \[PN, PR, PMN\]/, bad);
  await run(mk({}), 0.01);   // sem o campo: PN por padrão
});
