// Chave NA/NF por polo (revisão da PR 635, item 3): `poleControl` = vector (um comando por polo na porta g), `opening` = zero (cada polo abre no primeiro zero da sua corrente depois do comando) e o
// perfil unifilar com três e quatro polos. Referências independentes: três chaves monopolares e os zeros analíticos das correntes RL equilibradas, defasadas de 120°.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {switchBank, expandFaults} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {applyTransfer} from '../assets/js/editor/transfer-apply.js';
import {neutralCarry} from '../assets/js/editor/port-profile.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-poles-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const DT = 1e-5, F = 60, PER = 1 / F, W = 2 * Math.PI * F, R = 8, L = 0.02, PHI = Math.atan2(W * L, R), PH = ['a', 'b', 'c'], Ipk = 380 * Math.sqrt(2 / 3) / Math.hypot(R, W * L), Vpk = 380 * Math.sqrt(2 / 3);
const EVENTS = [{}, {switchingEvents: true}, {switchingEvents: true, diodeLocalization: 'precise'}];
const step = (id, y, t0, before, after) => C(id, 'step', {y}, {t0: String(t0), before: String(before), after: String(after)});
/** Fonte 3φ -> chave(s) -> carga RL em Y aterrada, com uma corrente e a tensão da chave medidas por fase. */
const net = (parts) => [C('VS', 'vsine3', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vll: '380', f: '60', phase: '0'}), ...parts,
  ...PH.flatMap((k) => [C('A' + k, 'ammeter', {p: 'x' + k, n: 'y' + k, i: 'i' + k}, {output: true}), C('RL' + k, 'resistor', {p: 'y' + k, n: 'z' + k}, {R: String(R)}), C('LL' + k, 'inductor', {p: 'z' + k, n: '0'}, {L: String(L)}),
    C('VM' + k, 'voltmeter', {p: 'x' + k, v: 'v' + k}, {output: true}), C('Pi' + k, 'probe', {u: 'i' + k}, {name: 'i' + k}), C('Pv' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})])];
const pins = (ports = {}) => ({p: 'sa', n: 'xa', p2: 'sb', n2: 'xb', p3: 'sc', n3: 'xc', g: 'cmd', ...ports});
const bundled = (type, params) => [C('MP', 'mux', {u1: 'sa', u2: 'sb', u3: 'sc', y: 'BP'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('MQ', 'mux', {u1: 'xa', u2: 'xb', u3: 'xc', y: 'BQ'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('SW', type, {P: 'BP', Q: 'BQ', g: 'cmd'}, {poles: '3', ...params, view: 'uni'})];
const vec = (waves) => [...waves.map((w, k) => step('ST' + k, 'q' + k, ...w)), C('CV', 'mux', Object.fromEntries([...waves.map((_, k) => ['u' + (k + 1), 'q' + k]), ['y', 'cmd']]), {n: waves.length})];
const model = (parts, tStop, ev) => ({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts), simulation: {tStop, dt: DT, decimation: 1, ...ev}});
const full = (parts, tStop, ev) => runModel(model(parts, tStop, ev), {}, {loader}), run = async (parts, tStop = 0.08, ev = {}) => (await full(parts, tStop, ev)).signals;
const same = (a, b, tol = 1e-9) => { for (const n of ['ia', 'ib', 'ic', 'va', 'vb', 'vc']) { assert.equal(a[n].length, b[n].length); const top = n[0] === 'i' ? Ipk : Vpk; for (let k = 0; k < a[n].length; k++) assert.ok(Math.abs(a[n][k] - b[n][k]) <= tol * top, `${n}(${(k * DT).toFixed(5)}): ${a[n][k]} vs ${b[n][k]}`); } };
const peak = (a, t0, t1) => a.slice(Math.round(t0 / DT), Math.round(t1 / DT)).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
/** Primeiro zero, depois de t, da corrente de regime da fase k: sen(ωt − φ − 120°k) = 0. */
const nextZero = (t, k) => { const a = PHI + k * 2 * Math.PI / 3, n = Math.ceil((W * t - a) / Math.PI); return (a + n * Math.PI) / W; };
/** Instante em que a corrente se extingue: última amostra acima da fuga. */
const extinct = (i) => { let k = i.length - 1; while (k > 0 && Math.abs(i[k]) < 1e-3 * Ipk) k--; return k * DT; };

test('portas, perfil unifilar e parâmetros; o caso simples não é expandido', () => {
  const ids = (params, type = 'switch') => componentPorts(reg, {type, params}).map((p) => p.id);
  for (const type of ['switch', 'switch_nc']) {
    assert.deepEqual(ids({poles: '3'}, type), ['p', 'n', 'g', 'p2', 'n2', 'p3', 'n3']);
    assert.deepEqual(ids({poles: '3', view: 'uni'}, type), ['P', 'Q', 'g']); assert.deepEqual(ids({poles: '4', view: 'uni'}, type), ['P', 'Q', 'g', 'Pn', 'Qn']);
    assert.deepEqual(ids({poles: '3', view: 'uni', symbolStyle: 'name', signal: 's'}, type), ['P', 'Q']);
    for (const poles of ['1', '2']) assert.deepEqual(ids({poles, view: 'uni'}, type), ids({poles}, type));
    assert.deepEqual(neutralCarry(type, {poles: '4'}, {poles: '4', view: 'uni'}), {p4: 'Pn', n4: 'Qn'}); assert.deepEqual(neutralCarry(type, {poles: '3'}, {poles: '3', view: 'uni'}), {});
    assert.deepEqual(reg.getType(type).params.poleControl.when, {poles: ['2', '3', '4'], symbolStyle: ['pin', 'name']});
  }
  assert.equal(reg.getType('switch_spdt').params.opening, undefined);
  const c = {id: 'S', type: 'switch', params: {poles: '3'}, ports: pins()}, flat = {components: [c], nets: []};
  assert.deepEqual(switchBank(c), [c]); assert.equal(expandFaults(flat), flat);
  assert.deepEqual(switchBank({...c, params: {poles: '1', poleControl: 'vector'}, ports: {p: 'a', n: 'b', g: 'g'}}).length, 1);
  const count = (params, t, ports = pins()) => switchBank({...c, params: {poles: '3', ...params}, ports}).filter((x) => x.type === t).length;
  assert.deepEqual([count({poleControl: 'vector'}, 'switch'), count({poleControl: 'vector'}, 'demux'), count({opening: 'zero'}, 'thyristor'), count({opening: 'zero', poleControl: 'vector'}, 'thyristor')], [3, 1, 6, 6]);
  const {p2, n2, ...two} = pins(); assert.equal(count({opening: 'zero'}, 'switch', two), 2);   // um polo solto fica de fora
  for (const bad of [{Ron: '0'}, {Roff: '1e-4'}]) assert.throws(() => count({opening: 'zero', ...bad}, 'switch'), /0 < Ron < Roff/);
});

for (const ev of EVENTS) test(`comando vetorial = três chaves monopolares, NA e NF, com e sem atraso, nos dois perfis (${JSON.stringify(ev)})`, async () => {
  const waves = [[0.02, 0, 1], [0.0312, 1, 0], [0.0447, 0, 1]];
  for (const type of ['switch', 'switch_nc']) for (const delay of [{}, {tdOn: '1e-3', tdOff: '2.5e-3'}]) {
    const ref = await run(net([...waves.map((w, k) => step('ST' + k, 'q' + k, ...w)), ...PH.map((k, q) => C('SW' + k, type, {p: 's' + k, n: 'x' + k, g: 'q' + q}, delay))]), 0.08, ev);
    assert.ok(peak(ref.ia, 0.07, 0.08) > 0.5 * Ipk === (type === 'switch'), 'a referência manobra a fase A');
    same(ref, await run(net([...vec(waves), C('SW', type, pins(), {poles: '3', poleControl: 'vector', ...delay})]), 0.08, ev));
    same(ref, await run(net([...vec(waves), ...bundled(type, {poleControl: 'vector', ...delay})]), 0.08, ev));
  }
});

test('comando escalar comum: o perfil unifilar é a mesma resposta do convencional', async () => {
  for (const type of ['switch', 'switch_nc']) same(await run(net([step('ST', 'cmd', 0.03, 0, 1), C('SW', type, pins(), {poles: '3'})])), await run(net([step('ST', 'cmd', 0.03, 0, 1), ...bundled(type, {})])));
});

for (const ev of EVENTS) test(`abertura no zero: correntes defasadas, cada polo se extingue no próprio zero analítico (${JSON.stringify(ev)})`, async () => {
  const closed = await run(net([step('ST', 'cmd', 1, 1, 0), C('SW', 'switch', pins(), {poles: '3'})]), 0.13, ev);
  for (const t0 of [0.1003, 0.1025, 0.1049]) for (const [type, wave] of [['switch', [t0, 1, 0]], ['switch_nc', [t0, 0, 1]]]) {
    const S = await run(net([step('ST', 'cmd', ...wave), ...(type === 'switch' ? [C('SW', type, pins(), {poles: '3', opening: 'zero'})] : bundled(type, {opening: 'zero'}))]), 0.13, ev);
    const zeros = PH.map((_, k) => nextZero(t0, k)), ends = PH.map((k) => extinct(S['i' + k]));
    ends.forEach((t, k) => assert.ok(Math.abs(t - zeros[k]) <= 4 * DT, `${type} ${t0} i${PH[k]}: ${t} vs ${zeros[k]}`));
    const sorted = [...ends].sort((a, b) => a - b); assert.ok(sorted[1] - sorted[0] > 0.15 * PER && sorted[2] - sorted[1] > 0.15 * PER, 'os três instantes são distintos (60° elétricos)');
    // até o zero a corrente é a da chave fechada; depois, só a fuga; sem sobretensão
    for (const [q, k] of PH.entries()) {
      for (let n = 0; n < Math.round(zeros[q] / DT) - 3; n++) assert.ok(Math.abs(S['i' + k][n] - closed['i' + k][n]) <= 2e-3 * Ipk, `i${k}(${n * DT})`);
      assert.ok(peak(S['i' + k], zeros[q] + 4 * DT, 0.13) < 1e-3 * Ipk); 
      // sem eventos, a corrente que resta no passo do zero pode dar um pico de UMA amostra na carga isolada; com eventos, nenhum
      const high = S['v' + k].filter((v) => Math.abs(v) > 1.05 * Vpk).length; assert.ok(high <= (ev.switchingEvents ? 0 : 1), `v${k}: ${high} amostras`);
    }
  }
  // a abertura imediata corta a corrente das três fases no mesmo passo; com eventos, a sobretensão na indutância aparece na amostra do corte
  const cut = await run(net([step('ST', 'cmd', 0.1025, 1, 0), C('SW', 'switch', pins(), {poles: '3'})]), 0.11, ev);
  assert.ok(peak(cut.ib, 0.1024, 0.10251) > 0.9 * Ipk); for (const k of PH) assert.ok(peak(cut['i' + k], 0.1025 + 2 * DT, 0.11) < 1e-3 * Ipk);
  if (ev.switchingEvents) assert.ok(peak(cut.vb, 0.1, 0.11) > 50 * Vpk);
});

for (const ev of EVENTS) test(`vetorial com abertura no zero: só o polo comandado abre; refechamento antes do zero mantém a corrente (${JSON.stringify(ev)})`, async () => {
  const t0 = 0.0525, S = await run(net([...vec([[1, 0, 1], [t0, 0, 1], [1, 0, 1]]), C('SW', 'switch_nc', pins(), {poles: '3', poleControl: 'vector', opening: 'zero'})]), 0.09, ev), shut = await run(net([step('ST', 'cmd', 1, 0, 1), C('SW', 'switch_nc', pins(), {poles: '3'})]), 0.09, ev);
  assert.ok(Math.abs(extinct(S.ib) - nextZero(t0, 1)) <= 4 * DT); for (const k of ['a', 'c']) for (let n = 0; n < S.ia.length; n++) assert.ok(Math.abs(S['i' + k][n] - shut['i' + k][n]) <= 1e-3 * Ipk);
  // A: pulso de abertura de 1 ms que termina antes do zero de A
  const t1 = nextZero(0.05, 0) - 3e-3, blip = await run(net([C('P1', 'step', {y: 'u1'}, {t0: String(t1), before: '0', after: '1'}), C('P2', 'step', {y: 'u2'}, {t0: String(t1 + 1e-3), before: '0', after: '1'}), C('SB', 'sum', {u1: 'u1', u2: 'u2', y: 'cmd'}, {signs: '+-'}),
    C('S1', 'switch_nc', {p: 'sa', n: 'xa', g: 'cmd'}, {opening: 'zero'}), C('S2', 'switch_nc', {p: 'sb', n: 'xb', g: 'cmd'}, {}), C('S3', 'switch_nc', {p: 'sc', n: 'xc', g: 'cmd'}, {})]), 0.09, ev);
  for (let n = 0; n < blip.ia.length; n++) assert.ok(Math.abs(blip.ia[n] - shut.ia[n]) <= 4 * W * DT * Ipk, `ia(${n * DT}): ${blip.ia[n]} vs ${shut.ia[n]}`);
});

test('comando já ligado em t = 0: nenhum passo aberto por ruído de arredondamento', async () => {
  for (const ev of EVENTS) for (const type of ['switch', 'switch_nc']) { const cmd = step('ST', 'cmd', 1, type === 'switch' ? 1 : 0, 0); same(await run(net([cmd, C('SW', type, pins(), {poles: '3'})]), 0.02, ev), await run(net([cmd, C('SW', type, pins(), {poles: '3', opening: 'zero'})]), 0.02, ev), 1e-6); }
});

test('resistência do polo: Ron fechado e Roff aberto, iguais em immediate e zero, em CC e depois da extinção em CA; a falta extinta tem 1 GΩ', async () => {
  const meas = (src, parts) => [src, C('A', 'ammeter', {p: 's', n: 'x', i: 'i'}, {output: true}), ...parts, C('VM', 'voltmeter', {p: 'x', v: 'v'}, {output: true}), C('Pi', 'probe', {u: 'i'}, {name: 'i'}), C('Pv', 'probe', {u: 'v'}, {name: 'v'})];
  const ohm = (S, res, t0, t1, what) => { for (let k = Math.round(t0 / DT); k < Math.round(t1 / DT); k++) assert.ok(Math.abs(S.i[k] * res - S.v[k]) <= 1e-6 * 100, `${what} (${k * DT}): ${S.i[k]} A, ${S.v[k]} V`); };
  const DC = C('V', 'vdc', {p: 's', n: '0'}, {V: '100'}), AC = C('V', 'vsine', {p: 's', n: '0'}, {Vpk: '100', f: '60'});
  // Roff/Ron pequeno em metade dos casos: a compensação e o limite de detecção do arco não dependem de Roff >> Ron
  for (const ev of EVENTS) for (const [Ron, Roff] of [[2, 1e6], [2, 5]]) for (const type of ['switch', 'switch_nc']) for (const opening of ['immediate', 'zero']) {
    const sw = C('SW', type, {p: 'x', n: '0', g: 'cmd'}, {Ron: String(Ron), Roff: String(Roff), opening}), nc = type === 'switch_nc', what = `${type} ${opening} ${Roff}`;
    const S = await run(meas(DC, [step('ST', 'cmd', 0.01, nc ? 1 : 0, nc ? 0 : 1), sw]), 0.02, ev);
    ohm(S, Roff, 1e-3, 0.0099, what + ' aberta'); ohm(S, Ron, 0.0101, 0.0199, what + ' fechada');
    const X = await run(meas(AC, [step('ST', 'cmd', 0.0195, nc ? 0 : 1, nc ? 1 : 0), sw]), 0.05, ev), z = 0.025;
    ohm(X, Ron, 1e-3, 0.0194, what + ' fechada CA'); ohm(X, Ron, 0.0197, opening === 'zero' ? z - 3 * DT : 0.0197, what + ' arco'); ohm(X, Roff, opening === 'zero' ? z + 3 * DT : 0.0197, 0.05, what + ' extinta');
  }
  const F1 = await run(meas(C('V', 'vsine', {p: 's', n: '0'}, {Vpk: '1e4', f: '60'}), [C('F', 'fault', {a: 'x', b: '0', c: '0', n: '0'}, {faultType: 'ag', Rf: '1', Rg: '0', t_on: '0.01', t_off: '0.02'})]), 0.05);
  for (let k = Math.round(0.03 / DT); k < Math.round(0.05 / DT); k++) assert.ok(Math.abs(F1.i[k] * 1e9 - F1.v[k]) < 1, `falta ${k}: ${F1.i[k]} A, ${F1.v[k]} V`);
});

test('tdOff conta até o início da abertura; tdOn atrasa o fechamento com opening = zero', async () => {
  const S = await run(net([step('ST', 'cmd', 0.05, 1, 0), C('SW', 'switch', pins(), {poles: '3', opening: 'zero', tdOff: '6e-3'})]), 0.09);
  PH.forEach((k, q) => assert.ok(Math.abs(extinct(S['i' + k]) - nextZero(0.056, q)) <= 4 * DT, k));
  const wave = step('ST', 'cmd', 0.02, 0, 1), on = {poles: '3', tdOn: '3e-3'};
  same(await run(net([wave, C('SW', 'switch', pins(), on)])), await run(net([wave, C('SW', 'switch', pins(), {...on, opening: 'zero'})])), 2e-3);
});

test('registro do comando por polo; vetor com outro tamanho é recusado', async () => {
  const {signals: S, times} = await full(net([...vec([[0.02, 0, 1], [0.03, 0, 1], [0.04, 0, 1]]), C('SW', 'switch', pins(), {poles: '3', poleControl: 'vector', opening: 'zero', analysisSwitch: true})]), 0.06, {switchingEvents: true});
  const names = Object.keys(S).filter((n) => /^analysis_SW.*_switch$/.test(n)).sort(); assert.deepEqual(names, ['analysis_SW_p2_switch', 'analysis_SW_p3_switch', 'analysis_SW_switch']);
  ['', '_p2', '_p3'].forEach((s, k) => { assert.deepEqual([...S[`analysis_SW${s}_switch`]], [0, 1]); assert.ok(Math.abs(times[`analysis_SW${s}_switch`][1] - (0.02 + 0.01 * k)) < 2 * DT); });
  await assert.rejects(() => run(net([step('ST', 'cmd', 0.02, 0, 1), C('SW', 'switch', pins(), {poles: '3', poleControl: 'vector'})]), 0.01));
  await assert.rejects(() => run(net([...vec([[0.02, 0, 1], [0.03, 0, 1]]), C('SW', 'switch', pins(), {poles: '3', poleControl: 'vector'})]), 0.01));
});

test('transferência conv -> uni -> conv: tetrapolar, o neutro vai para Pn/Qn, a resposta não muda e cada passo se desfaz', async () => {
  const parts = net([step('ST', 'cmd', 0.02, 1, 0), C('SW', 'switch', pins({p4: '0', n4: 'nn'}), {poles: '4', opening: 'zero'}), C('RN', 'resistor', {p: 'nn', n: '0'}, {R: '1'})]);
  const doc = createDocument({registry: reg, state: fromJSON(diagramOf(reg, parts), reg).state}), stack = createCommandStack(doc), env = {doc, stack, registry: reg}, before = JSON.stringify(doc.state);
  const now = async () => (await runModel({format: 'eevl-fastsim-model', version: 1, simulation: {tStop: 0.04, dt: DT, decimation: 1}, diagram: {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: doc.state.components, junctions: doc.state.junctions, wires: doc.state.wires, meta: {}, counters: doc.state.counters}}, {}, {loader})).signals;
  const at = (pin) => doc.state.wires.filter((w) => [w.from, w.to].some((e) => e.componentId === 'SW' && e.portId === pin)).length, ref = await now();
  applyTransfer(env, ['SW'], 'uni', {choices: {'SW.P': 'insert-adapters', 'SW.Q': 'insert-adapters'}});
  assert.equal(doc.getComponent('SW').params.view, 'uni'); assert.ok(['P', 'Q', 'Pn', 'Qn', 'g'].every((x) => at(x) >= 1) && at('p') + at('n3') + at('p4') === 0);
  same(ref, await now()); const mid = JSON.stringify(doc.state);
  applyTransfer(env, ['SW'], 'conv'); assert.ok(['p', 'n2', 'p4', 'n4', 'g'].every((x) => at(x) >= 1)); same(ref, await now());
  stack.undo(); assert.equal(JSON.stringify(doc.state), mid); stack.undo(); assert.equal(JSON.stringify(doc.state), before);
});
