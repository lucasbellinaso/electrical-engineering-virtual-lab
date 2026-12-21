// Etapa B1: bases, unidades e zonas da Região SEP (docs/evlm/PROPOSTA-REGIAO-SEP.md, seção 4), em funções puras.
import test from 'node:test';
import assert from 'node:assert/strict';
import {baseValues, scaleOf, makeQuantity, toSI, display, redefineBase, percentToPu, rebaseImpedance, formZones, BaseError} from '../assets/js/editor/bases.js';

const near = (a, b, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const codes = (r) => r.diagnostics.map((d) => d.code);
const FEEDER = {
  buses: [{id: 'A'}, {id: 'B'}, {id: 'C'}],
  transformers: [{id: 'T1', windings: [{bus: 'A', Vn: 230e3}, {bus: 'B', Vn: 69e3}]}, {id: 'T2', windings: [{bus: 'B', Vn: 69e3}, {bus: 'C', Vn: 13.8e3}]}],
};

test('the table of the proposal: 100 MVA, 230 / 69 / 13.8 kV', () => {
  const r = formZones(FEEDER, {anchor: {bus: 'A', Vb: 230e3}, Sb: 100e6});
  assert.equal(r.ok, true); assert.deepEqual(r.diagnostics, []);
  const want = {A: [230e3, 251.02, 529], B: [69e3, 836.74, 47.61], C: [13.8e3, 4183.70, 1.9044]};
  for (const [bus, [Vb, Ib, Zb]] of Object.entries(want)) {
    const b = r.busBase.get(bus);
    near(b.Vb, Vb); near(b.Ib, Ib, 1e-5); near(b.Zb, Zb, 1e-9);
  }
});
test('three-phase and single-phase base values, with the sqrt(3) only in the three-phase current', () => {
  const t = baseValues({Sb: 100e6, Vb: 230e3, phases: 'three'}), s = baseValues({Sb: 100e6, Vb: 230e3, phases: 'single'});
  near(t.Zb, 529); near(s.Zb, 529); near(t.Ib, 100e6 / (Math.sqrt(3) * 230e3)); near(s.Ib, 100e6 / 230e3);
  assert.throws(() => baseValues({Sb: 0, Vb: 1}), (e) => e instanceof BaseError && e.code === 'sbase-invalid');
  assert.throws(() => baseValues({Sb: 1, Vb: -1}), (e) => e.code === 'vbase-invalid');
  assert.throws(() => baseValues({Sb: 1, Vb: 1, phases: 'two'}), (e) => e.code === 'phases-invalid');
});
test('SI and pu are equivalent; changing only the display unit keeps the physical circuit', () => {
  const base = {Sb: 100e6, Vb: 69e3};
  const z = makeQuantity('impedance', 0.1, 'pu', base);   // 0,1 pu em 47,61 ohm
  near(toSI(z), 4.761); near(display(z, 'ohm'), 4.761); near(display(z, 'mohm'), 4761);
  const zOhm = makeQuantity('impedance', 4.761, 'ohm');
  near(display(zOhm, 'pu', base), 0.1);
  const s = makeQuantity('power', 50, 'MVA'); near(display(s, 'pu', base), 0.5); near(display(s, 'kVA'), 50000);
  const v = makeQuantity('voltage', 1.05, 'pu', base); near(display(v, 'kV'), 72.45);
  const i = makeQuantity('current', 836.74, 'A'); near(display(i, 'pu', base), 836.74 / scaleOf('current', base));
  assert.deepEqual([z.value, z.unit, z.base.Vb], [0.1, 'pu', 69e3], 'a grandeza guardada não muda');
  assert.throws(() => makeQuantity('impedance', 1, 'pu'), (e) => e.code === 'base-missing');
  assert.throws(() => makeQuantity('power', 1, 'ohm'), (e) => e.code === 'unit-invalid');
  assert.throws(() => display(zOhm, 'pu'), (e) => e.code === 'base-missing');
});
test('redefining a base: physical conversion versus deliberate reinterpretation of pu data', () => {
  const old = {Sb: 100e6, Vb: 69e3}, next = {Sb: 50e6, Vb: 69e3};
  const z = makeQuantity('impedance', 0.1, 'pu', old);
  const phys = redefineBase(z, next);   // o físico se conserva: 4,761 ohm = 0,05 pu em 50 MVA
  near(toSI(phys), toSI(z)); near(phys.value, 4.761 / (69e3 ** 2 / 50e6)); near(phys.value, 0.05);
  const reint = redefineBase(z, next, {mode: 'reinterpret'});   // o número se conserva, o físico muda
  assert.equal(reint.value, 0.1); near(toSI(reint), 0.1 * 69e3 ** 2 / 50e6);
  const ohm = makeQuantity('impedance', 5, 'ohm');
  assert.equal(redefineBase(ohm, next).value, 5);
  assert.throws(() => redefineBase(ohm, next, {mode: 'reinterpret'}), (e) => e.code === 'reinterpret-needs-pu');
  assert.throws(() => redefineBase(z, next, {mode: 'x'}), (e) => e.code === 'mode-invalid');
});
test('plate impedance: percent first, then the change of base (Sb and Vb)', () => {
  near(rebaseImpedance(percentToPu(8), {Sb: 50e6, Vb: 69e3}, {Sb: 100e6, Vb: 69e3}), 0.16);
  // tensão-base diferente do lado da placa: (Vb,placa / Vb,nova)^2
  near(rebaseImpedance(0.1, {Sb: 100e6, Vb: 69e3}, {Sb: 100e6, Vb: 66e3}), 0.1 * (69 / 66) ** 2);
  near(rebaseImpedance(0.2, {Sb: 25e6, Vb: 13.8e3}, {Sb: 100e6, Vb: 13.8e3}), 0.8);
  // a impedância física é a mesma nas duas bases
  const plate = {Sb: 50e6, Vb: 69e3}, target = {Sb: 100e6, Vb: 66e3}, zp = 0.08;
  near(zp * baseValues(plate).Zb, rebaseImpedance(zp, plate, target) * baseValues(target).Zb);
  assert.throws(() => rebaseImpedance(0.1, {Sb: 0, Vb: 1}, {Sb: 1, Vb: 1}), (e) => e.code === 'base-invalid');
});
test('zones: lines and impedances keep a zone; each transformer winding starts another', () => {
  const net = {buses: [{id: 'A1'}, {id: 'A2'}, {id: 'B1'}], ties: [{id: 'L1', a: 'A1', b: 'A2'}],
    transformers: [{id: 'T1', windings: [{bus: 'A2', Vn: 138e3}, {bus: 'B1', Vn: 13.8e3}]}]};
  const r = formZones(net, {anchor: {bus: 'A1', Vb: 138e3}, Sb: 100e6, phases: 'three'});
  assert.equal(r.zones.length, 2);
  assert.deepEqual(r.zones.map((z) => z.buses), [['A1', 'A2'], ['B1']]);
  assert.equal(r.busBase.get('A1').zone, r.busBase.get('A2').zone);
  near(r.busBase.get('B1').Vb, 13.8e3);   // 138/13,8 kV de linha: sem novo sqrt(3) para Δ/Y
});
test('tap and phase shift do not change the bases; a tertiary winding is propagated by its nominal line voltage', () => {
  const net = {buses: [{id: 'P'}, {id: 'S'}, {id: 'T'}], transformers: [{id: 'T1', tap: 1.025, shiftDeg: 30, group: 'Dyn11', windings: [{bus: 'P', Vn: 230e3, tap: 1.05}, {bus: 'S', Vn: 69e3}, {bus: 'T', Vn: 13.8e3}]}]};
  const r = formZones(net, {anchor: {bus: 'P', Vb: 230e3}, Sb: 100e6});
  assert.deepEqual(r.diagnostics, []);
  near(r.busBase.get('S').Vb, 69e3); near(r.busBase.get('T').Vb, 13.8e3);
  assert.ok(r.edges.every((e) => e.residual === 1));
});
test('a manual base in another winding may differ from the nominal ratio: the residual ratio is kept', () => {
  const net = {buses: [{id: 'A'}, {id: 'B', Vb: 66e3}, {id: 'C'}], transformers: [{id: 'T1', windings: [{bus: 'A', Vn: 230e3}, {bus: 'B', Vn: 69e3}]}, {id: 'T2', windings: [{bus: 'B', Vn: 69e3}, {bus: 'C', Vn: 13.8e3}]}]};
  const r = formZones(net, {anchor: {bus: 'A', Vb: 230e3}, Sb: 100e6});
  assert.equal(r.ok, true);
  const res = r.diagnostics.find((d) => d.code === 'base-residual-ratio');
  assert.equal(res.severity, 'info'); assert.equal(res.transformer, 'T1');
  near(res.residual, (66 / 230) / (69 / 230));
  assert.equal(r.zones.find((z) => z.buses.includes('B')).source, 'manual');
  near(r.busBase.get('C').Vb, 66e3 * 13.8 / 69);   // a partir da base manual de B
});
test('incompatible bases in the same zone name the buses involved', () => {
  const net = {buses: [{id: 'A', Vb: 230e3}, {id: 'B', Vb: 220e3}], ties: [{id: 'L1', a: 'A', b: 'B'}]};
  const r = formZones(net, {Sb: 100e6});
  assert.equal(r.ok, false);
  const d = r.diagnostics.find((x) => x.code === 'base-incompatible-in-zone');
  assert.deepEqual(d.buses, ['A', 'B']); assert.deepEqual(d.voltages.map((v) => v.Vb).sort(), [220e3, 230e3]);
  assert.equal(r.busBase.get('A').Vb, null, 'nenhuma escolha silenciosa');
  const same = formZones({buses: [{id: 'A', Vb: 230e3}, {id: 'B', Vb: 230e3}], ties: [{id: 'L1', a: 'A', b: 'B'}]}, {});
  assert.equal(same.ok, true);
});
test('a loop with inconsistent nominal ratios is reported with every path and never resolved by traversal order', () => {
  const loop = (order) => {
    const trs = [{id: 'T1', windings: [{bus: 'A', Vn: 230e3}, {bus: 'B', Vn: 69e3}]}, {id: 'T2', windings: [{bus: 'A', Vn: 230e3}, {bus: 'C', Vn: 69e3}]}, {id: 'T3', windings: [{bus: 'B', Vn: 69e3}, {bus: 'C', Vn: 75e3}]}];
    return {buses: [{id: 'A'}, {id: 'B'}, {id: 'C'}], transformers: order.map((i) => trs[i])};
  };
  const r = formZones(loop([0, 1, 2]), {anchor: {bus: 'A', Vb: 230e3}, Sb: 100e6});
  assert.equal(r.ok, false);
  const conflicts = r.diagnostics.filter((d) => d.code === 'base-loop-inconsistent');
  assert.ok(conflicts.length >= 1);
  assert.ok(conflicts[0].candidates.length >= 2 && conflicts[0].candidates.every((c) => c.path.length >= 2), 'caminhos mostrados');
  for (const z of r.zones.filter((x) => x.status === 'conflict')) assert.equal(z.Vb, null);
  // a ordem de entrada não muda o resultado
  const strip = (x) => JSON.stringify({z: x.zones.map((z) => [z.id, z.Vb, z.status]), d: x.diagnostics.map((d) => [d.code, d.zone ?? ''])});
  for (const order of [[2, 1, 0], [1, 2, 0], [2, 0, 1]]) assert.equal(strip(formZones(loop(order), {anchor: {bus: 'A', Vb: 230e3}, Sb: 100e6})), strip(r));
  // uma decisão explícita para as zonas do laço o resolve, e a diferença fica como relação residual
  const decisions = Object.fromEntries(conflicts[0].zones.map((z) => [z, 69e3]));
  const fixed = formZones(loop([0, 1, 2]), {anchor: {bus: 'A', Vb: 230e3}, Sb: 100e6, decisions});
  assert.equal(fixed.ok, true, JSON.stringify(fixed.diagnostics));
  assert.ok(conflicts[0].zones.every((z) => fixed.zones.find((x) => x.id === z).source === 'decision'));
  const resid = fixed.diagnostics.find((d) => d.code === 'base-residual-ratio' && d.transformer === 'T3');
  near(resid.residual, (69 / 69) / (75 / 69));
});
test('a consistent loop is fine, and a zone without anchor asks for one', () => {
  const net = {buses: [{id: 'A'}, {id: 'B'}, {id: 'C'}], transformers: [{id: 'T1', windings: [{bus: 'A', Vn: 230e3}, {bus: 'B', Vn: 69e3}]}, {id: 'T2', windings: [{bus: 'A', Vn: 230e3}, {bus: 'C', Vn: 13.8e3}]}, {id: 'T3', windings: [{bus: 'B', Vn: 69e3}, {bus: 'C', Vn: 13.8e3}]}]};
  const ok = formZones(net, {anchor: {bus: 'A', Vb: 230e3}});
  assert.deepEqual(ok.diagnostics, []); near(ok.busBase.get('C').Vb, 13.8e3);
  const none = formZones(FEEDER, {Sb: 100e6});
  assert.equal(none.ok, false);
  assert.deepEqual(none.diagnostics.map((d) => d.code), ['base-unanchored', 'base-unanchored', 'base-unanchored']);
  assert.equal(none.busBase.get('A').Vb, null);
  assert.equal(formZones({buses: [{id: 'X'}, {id: 'Y'}]}, {anchor: {bus: 'X', Vb: 1e3}}).diagnostics.map((d) => d.code).join(), 'base-unanchored');
});
test('invalid input is reported, never thrown, and never silently accepted', () => {
  const r = formZones({buses: [{id: 'A'}], ties: [{id: 'L', a: 'A', b: 'Z'}], transformers: [{id: 'T', windings: [{bus: 'A', Vn: -1}, {bus: 'A', Vn: 1e3}]}]}, {anchor: {bus: 'Q', Vb: 1e3}});
  assert.ok(['bus-unknown', 'winding-voltage-invalid'].every((c) => codes(r).includes(c)));
  assert.ok(codes(formZones({buses: [{id: 'A', Vb: 0}]})).includes('base-voltage-invalid'));
  const same = formZones({buses: [{id: 'A'}, {id: 'B'}], ties: [{id: 'L', a: 'A', b: 'B'}], transformers: [{id: 'T', windings: [{bus: 'A', Vn: 1e3}, {bus: 'B', Vn: 2e3}]}]}, {anchor: {bus: 'A', Vb: 1e3}});
  assert.ok(codes(same).includes('transformer-same-zone'));
});

// ---- regressões da revisão da PR #603 ----
const PAR = (r1, r2, ids = ['T1', 'T2']) => ({buses: [{id: 'P'}, {id: 'S'}], transformers: [
  {id: ids[0], windings: [{bus: 'P', Vn: 230e3}, {bus: 'S', Vn: r1}]}, {id: ids[1], windings: [{bus: 'P', Vn: 230e3}, {bus: 'S', Vn: r2}]}]});
const shape = (r) => JSON.stringify({ok: r.ok, z: r.zones.map((z) => [z.id, z.Vb, z.status]), d: r.diagnostics.map((d) => [d.code, d.zone ?? ''])});

test('parallel transformers with incompatible ratios are a conflict, whatever their names or order', () => {
  const a = formZones(PAR(69e3, 66e3), {anchor: {bus: 'P', Vb: 230e3}, Sb: 100e6});
  assert.equal(a.ok, false);
  assert.ok(codes(a).includes('base-loop-inconsistent'));
  const d = a.diagnostics.find((x) => x.code === 'base-loop-inconsistent');
  assert.equal(d.edges.length, 1); assert.deepEqual(d.zones, ['Z:S']);
  assert.equal(a.busBase.get('S').Vb, null, 'nenhuma das duas relações é escolhida');
  // trocar os nomes e a ordem dos transformadores não muda o resultado
  assert.equal(shape(formZones(PAR(66e3, 69e3), {anchor: {bus: 'P', Vb: 230e3}, Sb: 100e6})), shape(a));
  assert.equal(shape(formZones(PAR(69e3, 66e3, ['T9', 'A1']), {anchor: {bus: 'P', Vb: 230e3}, Sb: 100e6})), shape(a));
  const swapped = PAR(69e3, 66e3); swapped.transformers.reverse();
  assert.equal(shape(formZones(swapped, {anchor: {bus: 'P', Vb: 230e3}, Sb: 100e6})), shape(a));
  // com a mesma relação em paralelo não há conflito
  assert.deepEqual(formZones(PAR(69e3, 69e3), {anchor: {bus: 'P', Vb: 230e3}}).diagnostics, []);
  // uma decisão explícita resolve e registra a relação residual do outro transformador
  const fixed = formZones(PAR(69e3, 66e3), {anchor: {bus: 'P', Vb: 230e3}, decisions: {'Z:S': 69e3}});
  assert.equal(fixed.ok, true);
  const resid = fixed.diagnostics.filter((x) => x.code === 'base-residual-ratio');
  assert.equal(resid.length, 1); near(resid[0].residual, 69 / 66);
});
test('parallel transformers between two manual bases keep each residual ratio instead of failing', () => {
  const net = PAR(69e3, 66e3); net.buses = [{id: 'P', Vb: 230e3}, {id: 'S', Vb: 69e3}];
  const r = formZones(net, {});
  assert.equal(r.ok, true);
  assert.equal(r.diagnostics.filter((d) => d.code === 'base-residual-ratio').length, 1);
});
test('invalid base power and phases are structured diagnostics, never exceptions', () => {
  for (const [opts, code] of [[{Sb: 0}, 'sbase-invalid'], [{Sb: -1e6}, 'sbase-invalid'], [{Sb: NaN}, 'sbase-invalid'], [{Sb: 100e6, phases: 'two'}, 'phases-invalid']]) {
    let r; assert.doesNotThrow(() => { r = formZones(FEEDER, {anchor: {bus: 'A', Vb: 230e3}, ...opts}); });
    assert.equal(r.ok, false); assert.ok(codes(r).includes(code), code);
    assert.ok([...r.busBase.values()].every((b) => b.Zb === undefined && b.Ib === undefined), 'sem Zb e Ib com opção inválida');
    near(r.busBase.get('B').Vb, 69e3);   // a propagação das tensões segue valendo
  }
});
test('invalid manual decisions are reported (negative, zero, NaN, unknown zone)', () => {
  const run = (dec) => formZones({buses: [{id: 'A'}]}, {anchor: {bus: 'A', Vb: 1e3}, decisions: dec});
  for (const v of [-2, 0, NaN, Infinity, '69e3']) {
    const r = run({'Z:A': v});
    assert.equal(r.ok, false, String(v)); assert.deepEqual(r.diagnostics.filter((d) => d.code === 'decision-invalid').map((d) => d.zone), ['Z:A']);
  }
  assert.ok(codes(run({'Z:X': 1e3})).includes('decision-zone-unknown'));
  assert.equal(run({'Z:A': 1e3}).ok, true);
});
