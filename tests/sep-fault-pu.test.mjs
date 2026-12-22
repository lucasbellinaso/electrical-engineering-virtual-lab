// Impedância da falta em pu ou % (revisão da PR 635, item 2): Rf, Rg, Lf e Lg com a base da zona da falta; X em pu vale na frequência nominal da região.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createDocument, fromJSON} from '../assets/js/editor/document.js?v=1.1.183';
import {createCommandStack} from '../assets/js/editor/commands.js?v=1.1.183';
import '../assets/js/fastsim/pu-guard.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-fpu-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const VB = 13800, SB = 10e6, ZB = VB ** 2 / SB, PH = ['a', 'b', 'c'], SEQ = {Rf: 0.02, Rg: 0.05, Lf: 0.08, Lg: 0.04}, PU = {Rf: '0.02pu', Rg: '5%', Lf: '8%', Lg: '0.04 pu'};
const si = (f) => ({Rf: String(SEQ.Rf * ZB), Rg: String(SEQ.Rg * ZB), Lf: String(SEQ.Lf * ZB / (2 * Math.PI * f)), Lg: String(SEQ.Lg * ZB / (2 * Math.PI * f))});
const parts = (fault, {uni = false, f = 60, members = ['E', 'F1'], anchor = 'E.a'} = {}) => [
  C('E', 'equivalent_grid', {a: 's0', b: 's1', c: 's2', n: '0'}, {Vn: String(VB), Scc: '250e6', xr: '8', f: String(f)}),
  ...PH.map((k, q) => C('A' + k, 'ammeter', {p: 's' + q, n: 't' + q, i: 'i' + k}, {output: true})), ...PH.map((k) => C('P' + k, 'probe', {u: 'i' + k}, {name: 'i' + k})),
  ...(uni ? [C('MX', 'mux', {u1: 't0', u2: 't1', u3: 't2', y: 'BF'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('F1', 'fault', {F: 'BF', Fn: '0'}, {t_on: '0.02', faultType: 'abg', ...fault, view: 'uni'})]
    : [C('F1', 'fault', {a: 't0', b: 't1', c: 't2', n: '0'}, {t_on: '0.02', faultType: 'abg', ...fault})]),
  C('SEP1', 'sep_region', {}, {width: 400, height: 300, mode: 'emt', f_nom: f, S_base: SB, V_base: VB, anchor, members: JSON.stringify([...members, 'Aa', 'Ab', 'Ac'])})];
const model = (p) => ({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, p), simulation: {tStop: 0.08, dt: 2e-5, decimation: 1}});
const run = async (p) => (await runModel(model(p), {}, {loader})).signals;

test('pu e % viram SI com a base da zona, em 60 e 50 Hz, nos dois perfis; a resposta é a dos mesmos valores em SI', async () => {
  for (const f of [60, 50]) for (const uni of [false, true]) {
    const c = toNetlist(model(parts(PU, {uni, f})), reg, {resolvePu: true}).components.find((x) => x.id === 'F1').params, want = si(f);
    for (const k of Object.keys(PU)) assert.ok(Math.abs(Number(c[k]) - Number(want[k])) <= 1e-9 * Number(want[k]), `${k} ${f} Hz: ${c[k]} vs ${want[k]}`);
    const a = await run(parts(PU, {uni, f})), b = await run(parts(want, {uni, f})), top = Math.max(...b.ia.map(Math.abs));
    assert.ok(top > 100); for (const k of PH) for (let n = 0; n < b.ia.length; n++) assert.ok(Math.abs(a['i' + k][n] - b['i' + k][n]) <= 1e-7 * top, `i${k}[${n}]`);
  }
});

test('fora da região ou sem base a simulação para com o motivo; outros parâmetros da falta não aceitam pu', () => {
  const go = (o, p = PU) => toNetlist(model(parts(p, o)), reg, {resolvePu: true});
  assert.throws(() => go({members: ['E']}), /F1: .*precisa de uma Região SEP/); assert.throws(() => go({anchor: ''}), /precisa da base da zona de F1/);
  assert.throws(() => go({}, {t_on: '0.05pu'}), /só vale para R, L e C .*Rf, Rg, Lf e Lg da falta/);
});

test('a zona passa por amperímetros e pelos polos de uma chave (aberta ou fechada), e as fases da falta e da rede são uma barra', () => {
  const at = (type, poles, anchor) => { const p = parts(PU, {members: ['E', 'F1', 'SW'], anchor}).filter((c) => !/^P/.test(c.id));   // chave entre os amperímetros e a falta
    const F = p.find((c) => c.id === 'F1'); F.ports = {a: 'u0', b: 'u1', c: 'u2', n: '0'};
    const wired = poles === '3' ? {p: 't0', n: 'u0', p2: 't1', n2: 'u1', p3: 't2', n3: 'u2'} : {p: 't1', n: 'u1'};
    return toNetlist(model([...p, C('K', 'constant', {y: 'cmd'}, {value: '0'}), C('SW', type, {...wired, g: 'cmd'}, {poles}), ...PH.map((k, q) => C('RL' + k, 'resistor', {p: 'u' + q, n: '0'}, {R: '1e3'}))]), reg, {resolvePu: true}).components.find((x) => x.id === 'F1').params; };
  for (const type of ['switch', 'switch_nc']) for (const [poles, anchor] of [['3', 'E.a'], ['3', 'E.c'], ['1', 'E.a']]) assert.ok(Math.abs(Number(at(type, poles, anchor).Rf) - SEQ.Rf * ZB) < 1e-9 * ZB, `${type} ${poles} ${anchor}`);
});

test('digitação no editor: aceita em membro com base, recusa fora da região', () => {
  const open = (o) => { const doc = createDocument({registry: reg, state: fromJSON(diagramOf(reg, parts({}, o)), reg).state}); return {doc, stack: createCommandStack(doc)}; };
  const {doc, stack} = open({});
  for (const [k, v] of Object.entries(PU)) { stack.setParam('F1', k, v); assert.equal(doc.getComponent('F1').params[k], v); }
  const out = open({members: ['E']}); assert.throws(() => out.stack.setParam('F1', 'Lf', '8%'), /precisa de uma Região SEP/); assert.equal(out.doc.getComponent('F1').params.Lf, '0');
});
