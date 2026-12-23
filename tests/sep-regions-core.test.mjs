import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../assets/js/editor/regions.js';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
const rect = (x, y, w = 400, h = 300) => ({x, y, w, h});
const mk = (id, x, y, extra = {}) => R.normalizeRegion({id, rect: rect(x, y), ...extra}).region;

test('normalizeRegion completes defaults and keeps sorted unique members', () => {
  const {region, diagnostics} = R.normalizeRegion({id: 'SEP1', rect: rect(0, 0), members: ['b', 'a', 'a']});
  assert.deepEqual(diagnostics, []);
  assert.equal(region.mode, 'steady'); assert.equal(region.fNom, 60); assert.equal(region.Sbase, 100e6);
  assert.deepEqual(region.members, ['a', 'b']);
  assert.equal(region.showFlow.enabled, false);
});
test('normalizeRegion rejects bad id, rect and size; reports invalid settings', () => {
  assert.equal(R.normalizeRegion({id: '1x', rect: rect(0, 0)}).region, null);
  assert.equal(R.normalizeRegion({id: 'a__b', rect: rect(0, 0)}).region, null);
  assert.equal(R.normalizeRegion({id: 'A', rect: {x: 0.5, y: 0, w: 200, h: 100}}).diagnostics[0].code, 'region-rect-invalid');
  assert.equal(R.normalizeRegion({id: 'A', rect: {x: 0, y: 0, w: 10, h: 10}}).diagnostics[0].code, 'region-too-small');
  const {region, diagnostics} = R.normalizeRegion({id: 'A', rect: rect(0, 0), mode: 'rms', representation: 'abc', fNom: -1});
  assert.equal(region.representation, 'positive');
  assert.deepEqual(diagnostics.map((d) => d.code).sort(), ['region-fnom-invalid', 'region-representation-incompatible']);
});
test('two regions may hold 50 and 60 Hz and different base powers independently', () => {
  const a = mk('A', 0, 0, {fNom: 50, Sbase: 50e6}), b = mk('B', 500, 0, {fNom: 60, Sbase: 100e6});
  assert.equal(a.fNom, 50); assert.equal(b.Sbase, 100e6);
});
test('settings: positive-sequence fault is blocked, ABC and 012 power flow are accepted; unavailable analyses warn', () => {
  assert.ok(R.checkRegionSettings({...mk('A', 0, 0), analysis: 'short-circuit', representation: 'positive'}).some((d) => d.code === 'region-fault-needs-abc-012'));
  for (const representation of ['abc', '012']) assert.deepEqual(R.checkRegionSettings({...mk('A', 0, 0), analysis: 'power-flow', representation}), []);
  assert.deepEqual(R.checkRegionSettings(mk('A', 0, 0)), []);
  assert.equal(R.checkRegionSettings({...mk('A', 0, 0), analysis: 'steady-state'})[0].code, 'analysis-unavailable');
});
test('adapterMode maps to the pure adapter modes', () => {
  assert.equal(R.adapterMode(mk('A', 0, 0)), 'flow');
  assert.equal(R.adapterMode({...mk('A', 0, 0), analysis: 'short-circuit', representation: 'abc'}), 'linear');
  assert.equal(R.adapterMode(mk('A', 0, 0, {mode: 'rms', analysis: 'rms-dynamics', representation: 'positive'})), 'rms');
  assert.equal(R.adapterMode(mk('A', 0, 0, {mode: 'emt', analysis: 'transient', representation: 'abc'})), null);
});
test('changeMode validates first and preserves data of the other modes', () => {
  const r = mk('A', 0, 0);
  const bad = R.changeMode(r, {mode: 'rms', representation: 'abc'});
  assert.equal(bad.region, r); assert.ok(bad.diagnostics.length);
  const ok = R.changeMode(r, {mode: 'emt'});
  assert.equal(ok.region.mode, 'emt'); assert.equal(ok.region.representation, 'single'); assert.equal(ok.region.analysis, 'transient');
  assert.deepEqual(ok.region.extra.steady, {representation: 'positive', analysis: 'power-flow'});
  assert.deepEqual(ok.region.members, r.members); assert.deepEqual(ok.region.rect, r.rect);
});
test('move returns the delta and members; resize never transfers members and respects the minimum', () => {
  const r = mk('A', 0, 0, {members: ['R1', 'R2']});
  const m = R.moveRegion(r, 23, -17);
  assert.deepEqual(m.delta, {x: 20, y: -20}); assert.deepEqual(m.moved, ['R1', 'R2']); assert.equal(m.region.rect.x, 20);
  const s = R.resizeRegion(r, 'se', 100, 50).region;
  assert.deepEqual(s.rect, {x: 0, y: 0, w: 500, h: 350}); assert.deepEqual(s.members, r.members);
  const w = R.resizeRegion(r, 'w', 1000, 0).region;
  assert.equal(w.rect.w, R.MIN_SIZE.w); assert.equal(w.rect.x + w.rect.w, 400);
  assert.ok(R.resizeRegion(r, 'zz', 1, 1).diagnostics.length);
});
test('set validation: duplicates, double membership, unknown members and nesting are errors; partial overlap is allowed', () => {
  const a = mk('A', 0, 0, {members: ['R1']}), b = mk('B', 300, 100, {members: ['R2']});
  assert.deepEqual(R.validateRegionSet([a, b], ['R1', 'R2']), []);
  const inner = R.normalizeRegion({id: 'C', rect: {x: 50, y: 50, w: 200, h: 100}, members: ['R1']}).region;
  const codes = R.validateRegionSet([a, inner, mk('A', 900, 900)], ['R1']).map((d) => d.code).sort();
  assert.deepEqual(codes, ['member-in-two-regions', 'region-id-duplicate', 'region-nested']);
  assert.equal(R.validateRegionSet([a], ['X'])[0].code, 'member-unknown');
});
test('membership is explicit: position never defines it; assign, prune and rename', () => {
  let rs = [mk('A', 0, 0, {members: ['R1']}), mk('B', 500, 0)];
  assert.equal(R.regionOfComponent(rs, 'R1'), 'A'); assert.equal(R.regionOfComponent(rs, 'R9'), null);
  rs = R.assignMembers(rs, ['R1', 'R3'], 'B').regions;
  assert.deepEqual(rs.map((r) => r.members), [[], ['R1', 'R3']]);
  rs = R.renameMember(rs, 'R3', 'R30'); assert.deepEqual(rs[1].members, ['R1', 'R30']);
  rs = R.pruneMembers(rs, ['R1']); assert.deepEqual(rs[1].members, ['R1']);
  assert.deepEqual(R.assignMembers(rs, ['R1'], null).regions.map((r) => r.members), [[], []]);
});
test('drop target: none, single, ambiguous in overlap and explicit choice', () => {
  const rs = [mk('A', 0, 0), mk('B', 300, 100)];
  assert.equal(R.resolveDropTarget(rs, {x: 900, y: 900}).status, 'none');
  assert.equal(R.resolveDropTarget(rs, {x: 10, y: 10}).id, 'A');
  const amb = R.resolveDropTarget(rs, {x: 350, y: 150});
  assert.equal(amb.status, 'ambiguous'); assert.deepEqual(amb.candidates, ['B', 'A']);
  assert.equal(R.resolveDropTarget(rs, {x: 350, y: 150}, {choice: 'A'}).id, 'A');
});
test('active region follows the last interaction; hover and library do not change it; click outside restores', () => {
  const rs = [mk('A', 0, 0, {members: ['R1']}), mk('B', 500, 0, {members: ['R2']})];
  let c = null;
  c = R.nextActiveRegion(rs, c, {kind: 'background', point: {x: 10, y: 10}}); assert.equal(c, 'A');
  assert.equal(R.nextActiveRegion(rs, c, {kind: 'hover', point: {x: 600, y: 10}}), 'A');
  assert.equal(R.nextActiveRegion(rs, c, {kind: 'library'}), 'A');
  c = R.nextActiveRegion(rs, c, {kind: 'component', componentId: 'R2'}); assert.equal(c, 'B');
  assert.equal(R.nextActiveRegion(rs, c, {kind: 'component', componentId: 'R9'}), null);
  c = R.nextActiveRegion(rs, 'B', {kind: 'connection', endpoints: ['R1'], point: {x: 5, y: 5}}); assert.equal(c, 'A');
  assert.equal(R.nextActiveRegion(rs, 'B', {kind: 'connection', endpoints: ['R1', 'R2'], point: {x: 10, y: 10}}), 'A');
  assert.equal(R.nextActiveRegion(rs, 'B', {kind: 'background', point: {x: 2000, y: 2000}}), null);
  assert.equal(R.nextActiveRegion(rs, 'gone', {kind: 'hover'}), null);
});
test('library: region-only items stay visible and disabled outside with reason; future items never insertable; no nesting', () => {
  const outside = R.sepLibrary(null), flat = (l) => l.flatMap((g) => g.items);
  const bus = flat(outside).find((i) => i.id === 'bus'); assert.deepEqual([bus.enabled, bus.reason], [false, 'needs-region']);
  assert.equal(flat(outside).find((i) => i.id === 'sep_region').enabled, true);
  const inside = R.sepLibrary(mk('A', 0, 0));
  assert.equal(flat(inside).find((i) => i.id === 'sep_region').enabled, false);
  assert.equal(flat(inside).find((i) => i.id === 'sep_region').reason, 'no-nesting');
  for (const id of ['voltage_regulator', 'recloser', 'relay']) assert.deepEqual([flat(outside).find((i) => i.id === id).enabled, flat(outside).find((i) => i.id === id).reason], [false, 'not-implemented'], id);
  // os itens compartilhados saíram da biblioteca visual, mas a compatibilidade deles continua a mesma
  assert.equal(R.compatibility('switch_spdt', mk('A', 0, 0)).reason, 'analysis-incompatible');   // the changeover contact has no power flow model
  assert.equal(R.compatibility('switch', null).ok, true);
  assert.deepEqual(outside.map((g) => g.group), ['region', 'buses', 'lines', 'transformers', 'switching', 'measurement'], 'só grupos com itens exclusivos');
});
test('library: every item is exclusive to the region (or a boundary item such as Conversores), so no component appears twice in the palette (zero duplicates)', () => {
  const known = new Set(FASTSIM_CATEGORIES.flatMap((c) => c.types));
  const lib = R.sepLibrary(null).flatMap((g) => g.items);
  for (const it of lib) {
    const compat = R.SEP_COMPAT.find((c) => c.id === it.id);
    assert.ok(['region', 'boundary'].includes(compat.scope), `${it.id} is shared: it belongs to its original category`);
    // unica exceção declarada: o item com `preset` (Transformador de SEP) é a forma de SEP de um tipo compartilhado, só na categoria SEP e só dentro de uma região
    if (it.ref && it.ref !== R.SEP_REGION_TYPE && !compat.preset && it.id !== 'converters') assert.ok(!known.has(it.ref), `${it.ref} already exists in another category`);
  }
  assert.deepEqual(R.SEP_LIBRARY_LAYOUT.flatMap((g) => g.ids).sort(), R.SEP_COMPAT.filter((i) => i.scope !== 'shared').map((i) => i.id).sort());
  for (const shared of ['vsine', 'induction_motor', 'pmsm', 'transformer3ph', 'resistor', 'inductor', 'capacitor', 'cpl', 'switch', 'voltmeter', 'ammeter', 'power_meter']) {
    assert.ok(!lib.some((i) => i.id === shared), shared);
    assert.ok(R.SEP_COMPAT.some((i) => i.id === shared), `${shared} keeps its compatibility entry`);
  }
  assert.equal(R.SEP_CATALOG, R.SEP_COMPAT, 'SEP_CATALOG stays as the read alias');
});
test('catalog entries are references to existing FastSim types, never duplicate definitions', () => {
  const known = new Set(FASTSIM_CATEGORIES.flatMap((c) => c.types));
  const ids = R.SEP_CATALOG.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const i of R.SEP_CATALOG) if (i.ref && i.ref !== R.SEP_REGION_TYPE) {
    assert.ok(i.ref in fastsimDomain.types, `${i.ref} is not a FastSim type`);
    assert.equal(known.has(i.ref), i.scope !== 'region' || !!i.preset, `${i.ref}: um item exclusivo só aparece na categoria SEP, um compartilhado só na original (o item com preset é a forma de SEP de um tipo compartilhado)`);
  }
});
test('constant-power load is ONE component with a type selector: every variant resolves to the same item', () => {
  const it = R.catalogItemForType('cpl_dc');
  assert.deepEqual(it.loadModels, ['constant-power', 'zip']);
  assert.deepEqual(it.variantLoadModels, {cpl_dc: ['constant-power']}, 'a carga CC não tem ZIP');
  for (const t of ['cpl_dc', 'cpl_ac1', 'cpl_ac3']) assert.equal(R.catalogItemForType(t), it, t);
  assert.deepEqual(R.itemTypes(it), ['cpl_dc', 'cpl_ac1', 'cpl_ac3']);
});
test('regression: variants cpl_ac1 and cpl_ac3 get their own compatibility and the contextual symbol', () => {
  const flow = mk('A', 0, 0), emt = mk('B', 0, 0, {mode: 'emt', analysis: 'transient', representation: 'abc'});
  assert.equal(R.compatibility('cpl_dc', flow).reason, 'analysis-incompatible');   // a DC load does not take part in AC power flow
  assert.equal(R.compatibility('cpl_ac1', flow).reason, 'analysis-incompatible');   // the single-phase load has no flow model
  for (const t of ['cpl_ac1', 'cpl_ac3']) { assert.equal(R.compatibility(t, emt).ok, true, t); assert.equal(R.contextualSymbol(t, flow).key, 'load', t); }
  assert.equal(R.compatibility('cpl_ac3', flow).ok, true);
  assert.equal(R.compatibility('cpl_dc', emt).ok, true);
  assert.deepEqual(R.compatibleVariants('cpl_dc', flow), ['cpl_ac3']);
  assert.equal(R.checkTransfer([{id: 'C3', type: 'cpl_ac3'}, {id: 'C0', type: 'cpl_dc'}], flow).issues.map((i) => i.component).join(), 'C0');
});
test('catalog covers every type of each FastSim variant family it references', () => {
  for (const it of R.SEP_CATALOG) {
    if (!it.ref || it.ref === R.SEP_REGION_TYPE) continue;
    const fam = fastsimDomain.types[it.ref]?.variants;
    const siblings = fam ? fam.options.map((o) => o.type) : [it.ref];
    assert.deepEqual([...R.itemTypes(it)].sort(), [...new Set([it.ref, ...siblings])].sort(), `${it.id}: variants out of sync with the FastSim family`);
  }
});
test('regression: going to EMT and back restores the previous representation and analysis', () => {
  const flow = mk('A', 0, 0, {representation: 'single'});
  const emt = R.changeMode(flow, {mode: 'emt'}).region;
  assert.deepEqual([emt.representation, emt.analysis], ['single', 'transient']);
  const back = R.changeMode(R.changeMode(emt, {representation: 'abc'}).region, {mode: 'steady'}).region;
  assert.deepEqual([back.mode, back.representation, back.analysis], ['steady', 'single', 'power-flow']);
  const again = R.changeMode(back, {mode: 'emt'}).region;
  assert.equal(again.representation, 'abc');   // EMT also gets its own last choice back
  assert.equal(R.changeMode(emt, {mode: 'steady', analysis: 'steady-state'}).region.analysis, 'steady-state');   // an explicit choice wins
});
test('regression: a region can not be transferred into another region', () => {
  const t = R.checkTransfer([{id: 'SEP2', type: R.SEP_REGION_TYPE}], mk('A', 0, 0));
  assert.deepEqual([t.ok, t.issues[0].code], [false, 'no-nesting']);
  assert.equal(R.checkTransfer([{id: 'SEP2', type: R.SEP_REGION_TYPE}], null).ok, true);
});
test('regression: assigning to a missing region changes nothing and keeps the origin', () => {
  const rs = [mk('A', 0, 0, {members: ['R1']})];
  const r = R.assignMembers(rs, ['R1'], 'nope');
  assert.equal(r.regions, rs); assert.deepEqual(r.regions[0].members, ['R1']); assert.equal(r.diagnostics[0].code, 'region-unknown');
});
test('regression: null, zero, negative and non-finite fNom and Sbase are diagnosed; Vbase may be null', () => {
  for (const bad of [null, 0, -50, NaN, Infinity]) {
    const f = R.normalizeRegion({id: 'A', rect: rect(0, 0), fNom: bad}), s = R.normalizeRegion({id: 'A', rect: rect(0, 0), Sbase: bad});
    assert.equal(f.diagnostics[0]?.code, 'region-fnom-invalid', String(bad)); assert.equal(f.region.fNom, 60);
    assert.equal(s.diagnostics[0]?.code, 'region-sbase-invalid', String(bad)); assert.equal(s.region.Sbase, 100e6);
    assert.ok(R.checkRegionSettings({...mk('A', 0, 0), fNom: bad}).some((d) => d.code === 'region-fnom-invalid'));
    assert.ok(R.checkRegionSettings({...mk('A', 0, 0), Sbase: bad}).some((d) => d.code === 'region-sbase-invalid'));
  }
  assert.deepEqual(R.normalizeRegion({id: 'A', rect: rect(0, 0), Vbase: null}).diagnostics, []);
  assert.equal(R.normalizeRegion({id: 'A', rect: rect(0, 0), Vbase: 0}).diagnostics[0].code, 'region-vbase-invalid');
});
test('transfer check explains the incompatibility and contextual symbol keeps identity', () => {
  const flow = mk('A', 0, 0);
  const t = R.checkTransfer([{id: 'S1', type: 'switch_spdt'}, {id: 'R1', type: 'resistor'}], flow);
  assert.equal(t.ok, false); assert.deepEqual(t.issues.map((i) => [i.component, i.code]), [['S1', 'analysis-incompatible']]);
  assert.equal(R.checkTransfer([{id: 'S1', type: 'switch'}], null).ok, true);
  assert.deepEqual(R.contextualSymbol('transformer3ph', flow), {context: 'unifilar', key: 'transformer'});
  assert.deepEqual(R.contextualSymbol('transformer3ph', null), {context: 'default', key: null});
  assert.deepEqual(R.contextualSymbol('gain', flow), {context: 'default', key: null});
});
test('input regions are never mutated', () => {
  const a = mk('A', 0, 0, {members: ['R1']}), snap = structuredClone(a);
  R.moveRegion(a, 10, 10); R.resizeRegion(a, 'se', 10, 10); R.changeMode(a, {mode: 'emt'}); R.assignMembers([a], ['R2'], 'A'); R.assignMembers([a], ['R1'], 'zz'); R.pruneMembers([a], []);
  assert.deepEqual(a, snap);
});

test('Transformador de SEP: item da categoria SEP com o mesmo tipo transformer3ph e preset de placa; só habilitado dentro de uma região', () => {
  const find = (lib) => lib.flatMap((g) => g.items).find((i) => i.id === 'sep_transformer');
  const out = find(R.sepLibrary(null)), inn = find(R.sepLibrary({id: 'SEP1', mode: 'emt', analysis: 'transient', representation: 'single'}));
  assert.equal(out.ref, 'transformer3ph'); assert.equal(out.enabled, false); assert.equal(out.reason, 'needs-region');
  assert.deepEqual(inn.preset, {inputMode: 'plate'}); assert.equal(inn.enabled, true);
  assert.equal(R.catalogItemForType('transformer3ph').id, 'transformer3ph', 'o tipo continua resolvendo para o item compartilhado');
});
