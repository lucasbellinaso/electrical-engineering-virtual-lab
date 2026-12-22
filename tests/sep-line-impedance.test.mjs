// Impedância configurada no fio agrupado de uma Região SEP: matrizes, inserção em série num trecho (com derivação), volta ao fio, pu pela base da zona, e a mesma impedância em EMT, no fluxo de
// sequência positiva e no fluxo ABC/012. Referências: o componente `line` em série por km (já validado em sep-line.test.mjs), a solução analítica de duas barras e o EMT do mesmo desenho.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {componentPorts, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {seriesPlacement} from '../assets/js/editor/series-insert.js';
import {impedanceText} from '../assets/js/editor/domains/fastsim-view.js';
import {lineMatrices, phaseToSequence} from '../assets/js/editor/line-parameters.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-limp-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const W = 2 * Math.PI * 60, PH = ['a', 'b', 'c'], Z = {lineModel: 'impedance', R1t: 0.6, X1t: 1.9, R0t: 1.75, X0t: 5.6, fX: 60}, PORTS = {ports: ['P', 'Q']};

test('matrizes: R + jX total por sequência; vazio = ligação ideal e sequência zero igual à positiva; combinações sem modelo são recusadas', () => {
  const m = lineMatrices({...Z, model: 'impedance'}), R = phaseToSequence(m.R), L = phaseToSequence(m.L);
  near(R.x1, 0.6, 1e-12); near(R.x0, 1.75, 1e-12); near(L.x1 * W, 1.9, 1e-12); near(L.x0 * W, 5.6, 1e-12); assert.equal(m.C, null);
  const eq = lineMatrices({model: 'impedance', R1t: 1, X1t: 2, R0t: '', X0t: ''}); assert.ok(Math.abs(eq.R[0][1]) + Math.abs(eq.L[0][1]) < 1e-15, 'sem acoplamento');
  assert.deepEqual(lineMatrices({model: 'impedance'}).R.flat().concat(lineMatrices({model: 'impedance', R1t: '', X1t: ''}).L.flat()).every((v) => v === 0), true);
  for (const bad of [{R1t: -1}, {X1t: 1, X0t: 0}, {X1t: 0, X0t: 1}, {R1t: 1, R0t: 2}, {X1t: 1, fX: 0}, {R1t: NaN}]) assert.throws(() => lineMatrices({model: 'impedance', ...bad}), {name: 'LineError'}, JSON.stringify(bad));
  assert.deepEqual(['0.5pu|0.1pu', '1|2', '|', '3|', '|x', 'R|0.1pu'].map((s) => { const [R1t, X1t] = s.split('|'); return impedanceText({R1t, X1t}); }), ['0.5 + j0.1 pu', '1 + j2 Ω', '0 Ω', '3 Ω', 'j(x) Ω', 'R Ω + j0.1 pu']);
});

test('lugar no fio: meio do trecho mais longo, livre de cruzamentos, dos dois lados e girado; curto demais não cabe', () => {
  const turned = [{rotation: 0, p: {x: 0, y: 10}, q: {x: 40, y: 10}}, {rotation: 90, p: {x: 10, y: 0}, q: {x: 10, y: 40}}];
  const h = seriesPlacement([{x: 0, y: 0}, {x: 100, y: 0}], turned); assert.deepEqual([h.rotation, h.reversed, h.position, h.before.at(-1), h.after[0]], [0, false, {x: 30, y: -10}, {x: 30, y: 0}, {x: 70, y: 0}]);
  const v = seriesPlacement([{x: 0, y: 200}, {x: 0, y: 0}, {x: 60, y: 0}], turned); assert.deepEqual([v.rotation, v.reversed], [90, true]); assert.equal(v.after.length, 3);
  const free = seriesPlacement([{x: 0, y: 0}, {x: 200, y: 0}], turned, {paths: [[{x: 100, y: -50}, {x: 100, y: 50}]]}); assert.ok(free.after[0].x <= 90 || free.before.at(-1).x >= 110);
  const exact = seriesPlacement([{x: 0, y: 0}, {x: 40, y: 0}], turned); assert.deepEqual([exact.before.length, exact.after.length], [1, 1]);
  assert.equal(seriesPlacement([{x: 0, y: 0}, {x: 30, y: 0}, {x: 30, y: 30}], turned), null);
});

/* fonte – TR1? – barra: rede equivalente, barra, e uma carga; W1 liga a rede à barra e W2 deriva de uma junção no meio dele */
const place = (stack, type, x, y, params = {}, rotation = 0) => stack.addComponent({type, position: {x, y}, rotation, params: {...(['busbar', 'ground', 'sep_region'].includes(type) ? {} : {view: 'uni'}), ...params}});
const portAt = (doc, id, port) => doc.ports(id).find((p) => p.id === port).position;
function drawing({gap = 160} = {}) {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), s = createCommandStack(doc);
  const g = place(s, 'equivalent_grid', 100, 100, {Vn: '13800', Scc: '200e6', xr: '10'}), S = portAt(doc, g, 'S');
  const r = place(s, 'resistor3ph', S.x + gap, S.y - 50, {R: '40', connection: 'Yg'}), P = portAt(doc, r, 'P');
  assert.equal(P.y, S.y);
  for (const [id, pin] of [[g, 'Sn'], [r, 'N']]) { const p = portAt(doc, id, pin), o = componentPorts(reg, {type: 'ground', params: {}, rotation: 0, mirror: false})[0].offset; place(s, 'ground', p.x - o.x, p.y - o.y); }
  const w = s.addWire({from: {componentId: g, portId: 'S'}, to: {componentId: r, portId: 'P'}});
  const region = place(s, 'sep_region', 0, 0, {members: JSON.stringify([g, r]), width: 900, height: 600, V_base: 13800, anchor: `${g}.a`, S_base: 10e6});
  return {doc, s, g, r, w, region};
}
const netOf = (doc, id, pin) => toNetlist({diagram: doc.toJSON()}, reg).components.find((c) => c.id === id)?.ports[pin];

test('inserção em série: só o trecho escolhido muda, a derivação fica do lado certo, desfazer e voltar ao fio restauram a rede', () => {
  const {doc, s, g, r, w} = drawing(), A = portAt(doc, g, 'S');
  // derivação: um segundo resistor ligado a 40 px da fonte
  const j = s.splitWire(w, {x: A.x + 40, y: A.y}), r2 = place(s, 'resistor3ph', A.x + 100, A.y + 150, {R: '80', connection: 'Y'});
  s.addWire({from: {junctionId: j}, to: {componentId: r2, portId: 'P'}});
  const tail = doc.state.wires.find((x) => [x.from, x.to].some((e) => e.componentId === r)), withBranch = doc.state;
  const ln = s.insertSeries(tail.id, {type: 'line', params: {view: 'uni', lineModel: 'impedance', R1t: '1', X1t: '2'}, ...PORTS}), n = (id, pin) => netOf(doc, id, pin);
  assert.match(ln, /^LN\d+$/); assert.equal(doc.ports(ln).length, 2);
  for (const k of PH) { assert.equal(n(g, k), n(r2, k), 'a derivação segue do lado da fonte'); assert.equal(n(ln, k), n(g, k)); assert.equal(n(ln, k + '2'), n(r, k)); assert.notEqual(n(g, k), n(r, k)); }
  fromJSON(JSON.stringify(doc.toJSON()), reg);
  s.undo(); assert.equal(doc.state, withBranch); s.redo();
  s.bypassSeries(ln, ['P', 'Q']); assert.equal(n(g, 'a'), n(r, 'a')); assert.ok(!doc.state.components.some((c) => c.id === ln));
  assert.deepEqual([doc.state.wires.length, doc.state.junctions.length], [withBranch.wires.length, withBranch.junctions.length]);
});
test('trecho do tamanho exato do símbolo: os pinos encostam e continuam ligados; menor que ele é recusado sem mudar nada', () => {
  const a = drawing({gap: 40}), ln = a.s.insertSeries(a.w, {type: 'line', params: {view: 'uni', lineModel: 'impedance', X1t: '2'}, ...PORTS});
  assert.equal(a.doc.state.wires.length, 0); assert.equal(netOf(a.doc, ln, 'a'), netOf(a.doc, a.g, 'a')); assert.equal(netOf(a.doc, ln, 'a2'), netOf(a.doc, a.r, 'a'));
  a.s.bypassSeries(ln, ['P', 'Q']); assert.equal(netOf(a.doc, a.g, 'a'), netOf(a.doc, a.r, 'a')); assert.equal(a.doc.state.wires.length, 1);
  const b = drawing({gap: 30}), was = b.doc.state;
  assert.throws(() => b.s.insertSeries(b.w, {type: 'line', params: {view: 'uni', lineModel: 'impedance'}, ...PORTS}), {code: 'series-no-room'}); assert.equal(b.doc.state, was);
});
test('pu: vale pela base da zona e da região, igual ao valor em ohms; sem base é recusado', () => {
  const {doc, s, w, region} = drawing(), tools = createRegionTools(doc, s), ln = s.insertSeries(w, {type: 'line', params: {view: 'uni', lineModel: 'impedance', R1t: '0.05pu', X1t: '10%', R0t: '0.1pu', X0t: '0.3pu'}, ...PORTS});
  tools.assignOnInsert(s, ln, {x: 200, y: 150}); assert.ok(JSON.parse(doc.getComponent(region).params.members).includes(ln));
  const Zb = 13800 ** 2 / 10e6, p = toNetlist({diagram: doc.toJSON()}, reg, {resolvePu: true}).components.find((c) => c.id === ln).params;
  for (const [k, v] of [['R1t', 0.05], ['X1t', 0.1], ['R0t', 0.1], ['X0t', 0.3]]) near(Number(p[k]), v * Zb, 1e-8, k);
  s.setParam(region, 'V_base', 0); s.setParam(region, 'anchor', '');
  assert.throws(() => toNetlist({diagram: doc.toJSON()}, reg, {resolvePu: true}), /base/);
});

const abc = (net, suffix = '') => Object.fromEntries(PH.map((k) => [k + suffix, net + k]));
const model = (parts, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...extra});
const flow = async (parts, representation, Sbase = 10e6) => {
  const n = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase, representation, mode: 'steady', analysis: 'power-flow'}); assert.deepEqual(n.diagnostics, []);
  return solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), n.region);
};
const circuit = (p, R = {a: 40, b: 60, c: 90}) => [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 200e6, xr: 10}), C('LN', 'line', {...abc('s'), ...abc('r', '2')}, p), ...PH.map((k) => C(`R${k}`, 'resistor', {p: 'r' + k, n: '0'}, {R: R[k]})), C('RB', 'resistor3ph', abc('r'), {R: 500, connection: 'Y'})];
const bus = (r, pin) => r.buses.find((b) => b.pins.includes(pin)), near3 = (a, b, tol, msg) => near(a / b, 1, tol, msg);

test('fluxo: sequência positiva analítica; ABC e 012 iguais à linha em série por km de mesmos dados', async () => {
  const bal = [C('V', 'vsine3', {...abc('s'), n: '0'}, {Vll: 13800}), C('LN', 'line', {...abc('s'), ...abc('r', '2')}, Z), C('RB', 'resistor3ph', abc('r'), {R: 40, connection: 'Y'})];
  const r = await flow(bal, 'positive'); assert.ok(r.ok, JSON.stringify(r.diagnostics)); near3(bus(r, 'LN.a2').V, 13800 * 40 / Math.hypot(40.6, 1.9), 1e-9);
  const km = {lineModel: 'series', len: 5, R1: 0.6 / 5, L1: 1.9 / 5 / W, R0: 1.75 / 5, L0: 5.6 / 5 / W};
  for (const rep of ['abc', '012']) { const [x, y] = [await flow(circuit(Z), rep), await flow(circuit(km), rep)]; assert.ok(x.ok && y.ok); bus(x, 'LN.a2').phases.forEach((f, k) => near3(f.V, bus(y, 'LN.a2').phases[k].V, 1e-9)); near3(x.totals.loss.P, y.totals.loss.P, 1e-7); }
});
const rms = (x, dt) => { const N = Math.round(1 / 60 / dt); let s = 0; for (let j = x.length - N; j < x.length; j++) s += x[j] ** 2; return Math.sqrt(s / N); };
for (const [name, p] of [['R + jX com sequência zero própria', Z], ['só resistiva', {lineModel: 'impedance', R1t: 2}], ['só reativa', {lineModel: 'impedance', X1t: 2}], ['não preenchida (ligação ideal)', {lineModel: 'impedance'}]]) {
  test(`EMT igual ao fluxo ABC, fase a fase: ${name}`, async () => {
    const parts = circuit(p), r = await flow(parts, 'abc'), dt = 1e-5; assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const meters = ['s', 'r'].flatMap((net) => PH.flatMap((k) => [C(`VM${net}${k}`, 'voltmeter', {p: net + k, n: '0', v: `v${net}${k}`}), C(`PR${net}${k}`, 'probe', {u: `v${net}${k}`}, {name: `v${net}${k}`})]));
    const {signals} = await runModel(model([...parts, ...meters], {simulation: {decimation: 1, tStop: 0.3, dt}}), {}, {loader});
    PH.forEach((k, j) => { for (const [net, pin] of [['s', 'EQ.a'], ['r', 'RB.a']]) near3(rms(signals[`v${net}${k}`], dt), bus(r, pin).phases[j].V, 2e-3, `${net}${k}`); });
    if (name.startsWith('não')) PH.forEach((k, j) => { assert.equal(bus(r, 'EQ.a'), bus(r, 'RB.a')); near(Math.max(...signals[`vs${k}`].map((v, i) => Math.abs(v - signals[`vr${k}`][i]))), 0, 1e-3); });
  });
}

test('linha de impedância zero é o próprio fio: mesma solução para qualquer S_base e número de células, em sequência positiva, ABC e 012', async () => {
  // caso da revisão da PR 698: fonte ideal de 13,8 kV e 1 Ω por fase dão E/R = 7967,43 A, qualquer que seja a potência-base
  const ideal = (p) => [C('V', 'vsine3', {...abc('s'), n: '0'}, {Vll: 13800}), ...(p ? [C('LN', 'line', {...abc('s'), ...abc('r', '2')}, p)] : []), C('RB', 'resistor3ph', abc(p ? 'r' : 's'), {R: 1, connection: 'Y'})];
  const wired = (p) => (p ? circuit(p) : circuit({}).filter((x) => x.id !== 'LN').map((x) => ({...x, ports: Object.fromEntries(Object.entries(x.ports).map(([k, n]) => [k, n.replace(/^r/, 's')]))})));
  for (const Sbase of [500, 10e6, 1e9]) for (const rep of ['positive', 'abc', '012']) {
    const wire = await flow(ideal(null), rep, Sbase), grid = rep === 'positive' ? null : await flow(wired(null), rep, Sbase); assert.ok(wire.ok);
    for (const p of [{}, {R1t: 0, X1t: 0}, {R1t: 0, X1t: 0, R0t: 0, X0t: 0, sections: 5}, {sections: 20}].map((q) => ({lineModel: 'impedance', ...q}))) {
      const r = await flow(ideal(p), rep, Sbase); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics.map((d) => d.code), wire.diagnostics.map((d) => d.code));
      assert.equal(bus(r, 'RB.a').V, bus(wire, 'RB.a').V); near3(bus(r, 'RB.a').V, 13800, 1e-9); near3(r.totals.load.P, 13800 ** 2, 1e-9);
      if (grid) { const g = await flow(wired(p), rep, Sbase); assert.ok(g.ok); bus(g, 'RB.a').phases.forEach((f, k) => near3(f.V, bus(grid, 'RB.a').phases[k].V, 1e-12)); }
    }
  }
});
