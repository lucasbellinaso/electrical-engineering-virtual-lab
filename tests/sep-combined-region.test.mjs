// Recursos da Região SEP usados juntos: transformador por placa, chave, linha sem pino de terra e máquina na mesma rede, contra a rede equivalente escrita com os parâmetros elétricos e os aterramentos por fora.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {deriveNameplate} from '../assets/js/editor/transformer-nameplate.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {checkSepProfile} from '../assets/js/editor/sep-profile.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-combined-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k])), upper = (net) => ({A: net + 'a', B: net + 'b', C: net + 'c'});
const study = async (parts, o) => solveRegionFlow(await resolveComponents({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}}, {}, {loader}),
  normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 10e6, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}).region);

const PLATE = {windings: '2', conn1: 'D', conn2: 'Y', view: 'uni', inputMode: 'plate', Snom: '10e6', Vn1: '69000', Vn2: '13800', zpct: '8', xr: '10', i0pct: '1', p0pct: '0.2', fn: '60'};
const {params: ELECTRICAL} = deriveNameplate({Snom: 10e6, Vn1: 69000, Vn2: 13800, zpu: 0.08, xr: 10, i0pu: 0.01, p0pu: 0.002, f: 60, conn1: 'D', conn2: 'Y'});
const LINE = {lineModel: 'pi', len: 20, R1: 0.12, L1: 1e-3, C1: 1e-8, R0: 0.35, L0: 3e-3, C0: 5e-9}, GEN = {Rs: 0.2, Ls: 0.15, Maf: 0.2, Rf: 0.5, Lf: 0.5, p: 2, J: 10, B: 0, flowPm: -2e6, flowIf: 180};
const poles = {p: 'sa', n: 'ma', p2: 'sb', n2: 'mb', p3: 'sc', n3: 'mc'};
/** `news`: placa, estado escolhido na chave sem comando, linha com terra interna e máquina com o eixo e o campo abertos. */
const network = (news, faults = []) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}),
  C('T', 'transformer3ph', {...upper('g'), ...abc('s'), n: '0'}, news ? PLATE : {conn1: 'D', conn2: 'Y', ...ELECTRICAL}),
  C('S', 'switch', news ? poles : {...poles, g: 'cmd'}, {poles: '3', Ron: 1e-3, ...(news ? {flowState: 'closed'} : {})}), ...(news ? [] : [C('K', 'constant', {y: 'cmd'}, {value: 1})]),
  C('L', 'line', {...abc('m'), ...abc('x', '2'), ...(news ? {} : {g: '0'})}, {...LINE, ...(news ? {grounding: 'solid'} : {})}),
  C('GS', 'wfsm', {...abc('x'), ...(news ? {} : {shaft: 'sh', f: 'f', fn: '0'})}, GEN), C('R', 'resistor', {p: 'xa', n: '0'}, {R: 200}), ...faults];

test('placa, chave, linha sem pino de terra e gerador na mesma rede: iguais ao circuito com tudo escrito', async () => {
  const fault = C('F', 'fault', {...abc('x'), n: '0'}, {faultType: 'ag', Rf: 0.1, Rg: 0});
  for (const [o, faults] of [[{}, []], [{representation: '012'}, []], [{solver: {method: 'sweep'}}, []], [{analysis: 'short-circuit'}, [fault]]]) {
    const a = await study(network(true, faults), o), b = await study(network(false, faults), o); assert.ok(a.ok && b.ok, JSON.stringify([a.diagnostics, b.diagnostics]));
    assert.equal(a.buses.length, 4); a.buses.forEach((x, k) => x.phases.forEach((v, j) => near(v.V / b.buses[k].Vnom, b.buses[k].phases[j].V / b.buses[k].Vnom, 1e-7)));
    if (faults.length) { near(a.faults[0].phases[0].I / b.faults[0].phases[0].I, 1, 1e-7); assert.ok(a.faults[0].phases[0].I > 500); } else assert.ok(a.elements.find((e) => e.id === 'GS').machine.angle < 0);
  }
  const one = [true, false].map((news) => network(news).filter((c) => c.id !== 'R')), [p, q] = [await study(one[0], {representation: 'positive'}), await study(one[1], {representation: 'positive'})]; assert.ok(p.ok && q.ok); p.buses.forEach((x, k) => near(x.V / q.buses[k].V, 1, 1e-7));
});

test('perfil SEP de um componente personalizado aceita as máquinas e a chave que o fluxo resolve', () => {
  const issues = (pieces, representations) => checkSepProfile({sep: {analyses: ['power-flow'], representations}, diagram: {components: pieces.map(([type, params = {}], k) => ({id: `X${k}`, type, params}))}}, {}).issues.filter((i) => i.code === 'sep-profile-piece').map((i) => [i.type, i.representation]);
  assert.deepEqual(issues([['induction_motor'], ['pmsm'], ['wfsm'], ['switch', {poles: '3'}]], ['positive', 'abc', '012']), []);
  assert.deepEqual(issues([['switch', {poles: '1'}]], ['positive', 'abc']), [['switch', 'positive']]); assert.deepEqual(issues([['switch', {poles: '2'}]], ['abc']), [['switch', 'abc']]); assert.deepEqual(issues([['dc_machine']], ['abc']).length, 1);
});
