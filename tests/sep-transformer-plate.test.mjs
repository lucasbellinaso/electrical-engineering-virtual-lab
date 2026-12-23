// Transformador trifásico por dados de placa (`input = plate`): editar a placa deriva n, r, ll, lm e rpar na mesma edição; modo elétrico (padrão) não muda nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveNameplate} from '../assets/js/editor/transformer-nameplate.js';
import {evalConstant} from '../assets/js/fastsim/sample-rate.js';

import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
const reg = createRegistry([fastsimDomain]);
const d = reg.getType('transformer3ph');
const base = {windings: '2', conn1: 'D', conn2: 'Y', level: 'equivalent', view: 'uni', inputMode: 'plate', Snom: '10e6', Vn1: '69000', Vn2: '13800', zpct: '8', xr: '10', i0pct: '1', p0pct: '0.2', fn: '60'};
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t * Math.abs(b), `${m}: ${a} vs ${b}`);

test('campos de placa só aparecem em modo placa; elétricos só em modo elétrico', () => {
  const vis = (p) => Object.entries(d.params).filter(([, s]) => !s.when || Object.entries(s.when).every(([k, v]) => v.includes(String(p[k] ?? d.params[k]?.default)))).map(([k]) => k);
  const plate = vis(base), elec = vis({...base, inputMode: 'electrical'});
  for (const k of ['Snom', 'Vn1', 'Vn2', 'zpct', 'xr', 'i0pct', 'p0pct']) { assert.ok(plate.includes(k), k); assert.ok(!elec.includes(k), k); }
  for (const k of ['n2', 'r1', 'll1', 'lm', 'rpar']) { assert.ok(!plate.includes(k), k); assert.ok(elec.includes(k), k); }
  assert.equal(d.params.inputMode.default, 'electrical');
  assert.ok(!vis({...base, view: 'conv'}).includes('inputMode'), 'o transformador comum (perfil convencional) não oferece a placa');
});

test('derive: placa -> parâmetros do modelo iguais a deriveNameplate', () => {
  const out = d.derive(base, 'zpct');
  const ref = deriveNameplate({Snom: 10e6, Vn1: 69000, Vn2: 13800, zpu: 0.08, xr: 10, i0pu: 0.01, p0pu: 0.002, f: 60, conn1: 'D', conn2: 'Y'}).params;
  for (const k of ['n1', 'n2', 'r1', 'r2', 'll1', 'll2', 'lm', 'rpar']) near(evalConstant(out.set[k]), ref[k], 1e-9, k);
  near(evalConstant(out.set.n2), (13800 / Math.sqrt(3)) / 69000, 1e-9, 'relação D–Y');
});

test('derive: modo elétrico, campo alheio ou valor em digitação não derivam; placa inválida dá erro; 3 enrolamentos voltam ao modo elétrico', () => {
  assert.deepEqual(d.derive({...base, inputMode: 'electrical'}, 'zpct'), {});
  assert.deepEqual(d.derive(base, 'tap'), {});
  assert.match(d.derive({...base, zpct: '8*'}, 'zpct').error, /zpct/);   // expressão: recusada (senão o modelo oculto ficaria desatualizado)
  assert.match(d.derive({...base, Snom: 'Sn'}, 'Snom').error, /Snom/);
  assert.ok(d.derive({...base, zpct: '0'}, 'zpct').error);
  assert.equal(d.derive({...base, windings: '3'}, 'windings').set.inputMode, 'electrical');
  assert.equal(d.derive({...base, view: 'conv'}, 'view').set.inputMode, 'electrical');
});

test('i0 = 0 e P0 = 0 (padrão): sem ramo de magnetização (lm = 0, rpar = 0); com P0 > 0 só a perda no núcleo', () => {
  const z = d.derive({...base, i0pct: '0', p0pct: '0'}, 'i0pct').set;
  assert.equal(z.lm, '0'); assert.equal(z.rpar, '0');
  const p = d.derive({...base, i0pct: '0', p0pct: '0.2'}, 'p0pct').set;
  assert.equal(p.lm, '0'); assert.ok(evalConstant(p.rpar) > 0);
  const defaults = d.derive({...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), inputMode: 'plate', view: 'uni'}, 'inputMode').set;
  assert.equal(defaults.lm, '0'); assert.equal(defaults.rpar, '0');
});

// simulado de verdade: com i0 = 0 a corrente a vazio do primário é ~0 (antes: lm = 0,1 H a 37 pu)
import {runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {C, makeLoader} from './helpers/harness.mjs';
const dir = mkdtempSync(join(tmpdir(), 'eevl-plate-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net) => Object.fromEntries(PH.map((k) => [k, net + k]));
const plateParams = (i0pct, p0pct) => {
  const set = d.derive({...base, i0pct, p0pct}, 'i0pct').set;
  return {...set, conn1: 'D', conn2: 'Y', level: 'equivalent'};
};
test('EMT e fluxo ABC com a placa padrão (i0 = 0): sem corrente de magnetização; com carga, fluxo coerente', async () => {
  const tr = (p) => C('T', 'transformer3ph', {A: 'ga', B: 'gb', C: 'gc', ...abc('s')}, p);
  const parts = [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), tr(plateParams('0', '0')),
    C('CY', 'cpl_ac3', {...abc('s'), theta: 'th', n: '0'}, {conn: 'Y', pqmode: 'pq', P: 3e6, Q: 1e6, Imax: 1e5, Vmin: 100}), C('TH', 'constant', {y: 'th'}, {})];
  const run = async (i0) => {
    const ps = parts.map((c) => (c.id === 'T' ? tr(plateParams(i0, '0')) : c));
    const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: ps.map((c) => c.id), Sbase: 10e6, representation: 'abc', mode: 'steady', analysis: 'power-flow'});
    return solveRegionFlow(await resolveComponents({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: ps}}, {}, {loader}), n.region);
  };
  const r0 = await run('0'), r1 = await run('1');
  assert.ok(r0.ok && r1.ok, JSON.stringify([r0.diagnostics, r1.diagnostics]));
  assert.ok(r0.totals.loss.P < r1.totals.loss.P + 1 && r0.totals.loss.P > 0);   // sem magnetização, só as perdas série
});

test('EMT: com i0 = 0 a corrente a vazio do primário é desprezível; com i0 = 1% é da ordem de 1% da nominal', async () => {
  const noLoad = async (i0pct) => {
    const comps = [C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: String(69000 * Math.sqrt(2 / 3)), f: '60'}),
      ...PH.map((k, i) => C('R' + k, 'resistor', {p: 'ABC'[i], n: 'p' + k}, {R: '1'})),
      C('T', 'transformer3ph', {A: 'pa', B: 'pb', C: 'pc', a: 'sa', b: 'sb', c: 'sc'}, {...plateParams(i0pct, '0'), conn1: 'Y', conn2: 'Y', grounding1: 'solid', grounding2: 'solid'}),
      ...PH.map((k) => C('Z' + k, 'resistor', {p: 's' + k, n: '0'}, {R: '1e9'})),
      C('VM', 'voltmeter', {p: 'A', n: 'pa', v: 'dv'}, {}), C('P', 'probe', {u: 'dv'}, {name: 'dv'})];
    const res = await runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components: comps}, simulation: {tStop: 0.1, dt: 2e-5, decimation: 1}}, {}, {loader});
    return Math.max(...res.signals.dv.slice(res.signals.dv.length >> 1).map(Math.abs));   // queda no resistor de 1 Ω = corrente [A]
  };
  const Inom = 10e6 / (Math.sqrt(3) * 69000);
  const i0 = await noLoad('0'), i1 = await noLoad('1');
  assert.ok(i0 < 1e-3 * Inom, `i0=0: ${i0} A`);
  assert.ok(i1 > 5e-3 * Inom && i1 < 2e-2 * Inom, `i0=1%: ${i1} A (Inom ${Inom})`);
});

// texto EVLM só com a placa (sem n/R/L/lm derivados): a compilação deriva, em qualquer origem; placa simbólica é erro
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {resolveComponents as resolveAll} from '../assets/js/fastsim/runner.js';
const PL = {inputMode: 'plate', Snom: '10e6', Vn1: '69000', Vn2: '13800', zpct: '8', xr: '10', i0pct: '0', p0pct: '0', fn: '60'};
const plateModel = (extra = {}, tr = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 'p', netlist: {components: [
  C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: String(69000 * Math.sqrt(2 / 3)), f: '60'}),
  C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', a: 'sa', b: 'sb', c: 'sc'}, {...PL, conn1: 'D', conn2: 'Y', grounding2: 'solid', ...tr}),
  ...['a', 'b', 'c'].map((k) => C('R' + k, 'resistor', {p: 's' + k, n: '0'}, {R: '1e9'}))]}, simulation: {tStop: 0.02, dt: 2e-5, decimation: 1}, ...extra});
const n2Of = async (m) => Number((await resolveAll(m, {}, {loader})).find((c) => c.id === 'T').params.n2);
test('texto EVLM só com a placa: a compilação deriva n2 (D–Y), e mudar Vn2 no texto muda o modelo', async () => {
  const {text} = printEvlmModel(plateModel()), c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.ok(c.model, JSON.stringify(c.errors ?? c.diagnostics ?? {}).slice(0, 300));
  assert.ok(!/\bn2=/.test(text), 'o texto não carrega n2 derivado');
  near(await n2Of(c.model), (13800 / Math.sqrt(3)) / 69000, 1e-9, 'n2 D–Y');
  const c2 = compileEvlm(text.replace('inputMode=plate', 'inputMode=plate, Vn2=6900'), {engine: FASTSIM_ENGINE});
  near(await n2Of(c2.model), (6900 / Math.sqrt(3)) / 69000, 1e-9, 'n2 depois de mudar Vn2 no texto');
});
test('placa inválida no modelo é recusada explicitamente (não simula com valores velhos); expressão resolvida pelo init vale', async () => {
  const sym = plateModel({}, {Snom: 'Sn'}); sym.parameters = {Sn: 10e6};
  near(await n2Of(sym), (13800 / Math.sqrt(3)) / 69000, 1e-9, 'Snom por parâmetro do modelo, avaliado antes da derivação');
  await assert.rejects(resolveAll(plateModel({}, {zpct: '0'}), {}, {loader}), /zpct/);
});

test('sair do modo placa materializa os valores elétricos (a física não muda); placa simbólica é erro explícito; placa com 3 enrolamentos é recusada no modelo', async () => {
  const ref = d.derive(base, 'zpct').set;
  // importado só com placa: os elétricos estão nos padrões; trocar para elétrico grava os da placa
  const stale = {...base, inputMode: 'electrical', n2: '1', r1: '0', ll1: '0', lm: '0.1', rpar: '1e8'};
  const out = d.derive(stale, 'inputMode');
  for (const k of ['n1', 'n2', 'r1', 'r2', 'll1', 'll2', 'lm', 'rpar']) assert.equal(out.set[k], ref[k], k);
  // e pelo perfil (voltar ao convencional, também na transferência de região): inputMode volta a elétrico junto com os valores
  const conv = d.derive({...base, view: 'conv'}, 'view');
  assert.equal(conv.set.inputMode, 'electrical'); assert.equal(conv.set.n2, ref.n2);
  assert.match(d.derive({...stale, Snom: 'Sn'}, 'inputMode').error, /Snom/);
  assert.match(d.derive({...base, view: 'conv', zpct: 'x'}, 'view').error, /zpct/);
  // 2 -> 3 enrolamentos: os enrolamentos 1 e 2 guardam os valores da placa (antes só voltava inputMode, e n2 caía para 1 etc.); placa simbólica é erro
  const to3 = d.derive({...stale, inputMode: 'plate', windings: '3'}, 'windings');
  assert.equal(to3.set.inputMode, 'electrical'); for (const k of ['n1', 'n2', 'r1', 'r2', 'll1', 'll2', 'lm', 'rpar']) assert.equal(to3.set[k], ref[k], k);
  assert.match(d.derive({...stale, inputMode: 'plate', windings: '3', Snom: 'Sn'}, 'windings').error, /Snom/);
  const three = plateModel({}, {windings: '3'});
  for (const k of ['t1', 't2', 't3']) three.netlist.components.find((c) => c.id === 'T').ports[k] = 'st' + k;
  for (const k of ['t1', 't2', 't3']) three.netlist.components.push(C('Rt' + k, 'resistor', {p: 'st' + k, n: '0'}, {R: '1e9'}));
  await assert.rejects(resolveAll(three, {}, {loader}), /windings = 2/);
});

// pelo fluxo real de edição (commands.setParam): componente que veio com a placa e os elétricos nos padrões
import {createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
test('edição real: 2 -> 3 enrolamentos, elétrico e convencional mantêm a física da placa (literal) e recusam a simbólica', () => {
  const mk = (extra = {}) => {
    const doc = createDocument({domain: 'fastsim', registry: reg}), st = createCommandStack(doc);
    const id = st.addComponent({type: 'transformer3ph', position: {x: 100, y: 100}, params: {...PL, view: 'uni', conn1: 'Y', conn2: 'Y', ...extra}});
    return {doc, st, id};
  };
  const ref = d.derive({...base, ...PL, conn1: 'Y', conn2: 'Y'}, 'zpct').set;
  for (const [name, value] of [['windings', '3'], ['inputMode', 'electrical'], ['view', 'conv']]) {
    const {doc, st, id} = mk();
    st.setParam(id, name, value);
    const p = doc.getComponent(id).params;
    assert.equal(p.inputMode, 'electrical', name);
    for (const k of ['n1', 'n2', 'r1', 'll1', 'lm', 'rpar']) assert.equal(p[k], ref[k], `${name}: ${k}`);
  }
  const {doc, st, id} = mk({Snom: 'Sn'});
  assert.throws(() => st.setParam(id, 'windings', '3'), /Snom/);
  assert.equal(doc.getComponent(id).params.windings, '2', 'a troca recusada não muda nada');
});
