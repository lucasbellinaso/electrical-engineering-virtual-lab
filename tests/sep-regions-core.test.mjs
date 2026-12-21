import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../assets/js/editor/regions.js';
import {FASTSIM_CATEGORIES} from '../assets/js/editor/domains/fastsim.js';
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
test('settings: positive-sequence fault and ABC power flow are blocked; unavailable analyses warn', () => {
  assert.ok(R.checkRegionSettings({...mk('A', 0, 0), analysis: 'short-circuit', representation: 'positive'}).some((d) => d.code === 'region-fault-needs-abc-012'));
  assert.ok(R.checkRegionSettings({...mk('A', 0, 0), analysis: 'power-flow', representation: 'abc'}).some((d) => d.code === 'region-flow-representation'));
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
  rs = R.assignMembers(rs, ['R1', 'R3'], 'B');
  assert.deepEqual(rs.map((r) => r.members), [[], ['R1', 'R3']]);
  rs = R.renameMember(rs, 'R3', 'R30'); assert.deepEqual(rs[1].members, ['R1', 'R30']);
  rs = R.pruneMembers(rs, ['R1']); assert.deepEqual(rs[1].members, ['R1']);
  assert.deepEqual(R.assignMembers(rs, ['R1'], null).map((r) => r.members), [[], []]);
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
  const bus = flat(outside).find((i) => i.id === 'bus'); assert.deepEqual([bus.enabled, bus.reason], [false, 'not-implemented']);
  assert.equal(flat(outside).find((i) => i.id === 'sep_region').enabled, true);
  const inside = R.sepLibrary(mk('A', 0, 0));
  assert.equal(flat(inside).find((i) => i.id === 'sep_region').enabled, false);
  assert.equal(flat(inside).find((i) => i.id === 'sep_region').reason, 'no-nesting');
  assert.equal(flat(inside).find((i) => i.id === 'switch').enabled, false);   // switch is not valid for power flow
  assert.equal(flat(inside).find((i) => i.id === 'switch').reason, 'analysis-incompatible');
  assert.equal(flat(outside).find((i) => i.id === 'switch').enabled, true);
  assert.deepEqual(outside.map((g) => g.group), [...R.SEP_GROUPS]);
});
test('catalog entries are references to existing FastSim types, never duplicate definitions', () => {
  const known = new Set(FASTSIM_CATEGORIES.flatMap((c) => c.types));
  const ids = R.SEP_CATALOG.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const i of R.SEP_CATALOG) if (i.ref && i.ref !== R.SEP_REGION_TYPE) assert.ok(known.has(i.ref), `${i.ref} is not a FastSim type`);
});
test('constant-power load keeps room for the ZIP generalisation without changing the contract', () => {
  assert.deepEqual(R.catalogItemForType('cpl_dc').loadModels, ['constant-power']);
});
test('transfer check explains the incompatibility and contextual symbol keeps identity', () => {
  const flow = mk('A', 0, 0);
  const t = R.checkTransfer([{id: 'S1', type: 'switch'}, {id: 'R1', type: 'resistor'}], flow);
  assert.equal(t.ok, false); assert.deepEqual(t.issues.map((i) => [i.component, i.code]), [['S1', 'analysis-incompatible']]);
  assert.equal(R.checkTransfer([{id: 'S1', type: 'switch'}], null).ok, true);
  assert.deepEqual(R.contextualSymbol('transformer3ph', flow), {context: 'unifilar', key: 'transformer'});
  assert.deepEqual(R.contextualSymbol('transformer3ph', null), {context: 'default', key: null});
  assert.deepEqual(R.contextualSymbol('gain', flow), {context: 'default', key: null});
});
test('input regions are never mutated', () => {
  const a = mk('A', 0, 0, {members: ['R1']}), snap = structuredClone(a);
  R.moveRegion(a, 10, 10); R.resizeRegion(a, 'se', 10, 10); R.changeMode(a, {mode: 'emt'}); R.assignMembers([a], ['R2'], 'A'); R.pruneMembers([a], []);
  assert.deepEqual(a, snap);
});
