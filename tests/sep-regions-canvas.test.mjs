// Etapa A3: Região SEP no Canvas (lógica sem DOM): acerto do quadro, propriedades do inspetor, membros ao mover, redimensionar, remoção.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {regionFrameHit, SEP_REGION_TYPE, HEADER_HEIGHT} from '../assets/js/editor/regions.js';
import {sepRegionDescriptor, regionFromComponent, componentFromRegion} from '../assets/js/editor/region-component.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {SEP_REGION_PARAMS} from '../assets/js/editor/region-component.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';

const reg = createRegistry([fastsimDomain]);
const fresh = () => { const doc = createDocument({domain: 'fastsim', registry: reg}); return {doc, st: createCommandStack(doc)}; };
const withRegion = () => {
  const {doc, st} = fresh();
  st.addComponent({id: 'SEP1', type: SEP_REGION_TYPE, position: {x: 100, y: 100}, params: {width: 300, height: 200}});
  const r = st.addComponent({type: 'resistor', position: {x: 150, y: 180}});
  const o = st.addComponent({type: 'resistor', position: {x: 600, y: 180}});
  st.setParam('SEP1', 'members', JSON.stringify([r]));
  return {doc, st, r, o, tools: createRegionTools(doc, st)};
};

test('frame hit: header and border select the region, the empty interior does not', () => {
  const rect = {x: 100, y: 100, w: 300, h: 200};
  assert.equal(regionFrameHit(rect, {x: 200, y: 100 + HEADER_HEIGHT - 2}), true);
  assert.equal(regionFrameHit(rect, {x: 101, y: 200}), true);
  assert.equal(regionFrameHit(rect, {x: 250, y: 200}), false);
  assert.equal(regionFrameHit(rect, {x: 50, y: 50}), false);
});
test('inspector: mode change picks valid representation/analysis and finalize keeps the departing mode in extra', () => {
  const p = {mode: 'emt', representation: 'positive', analysis: 'power-flow', extra: '{}'};
  const d = sepRegionDescriptor.derive(p, 'mode');
  assert.deepEqual(d.set, {representation: 'single', analysis: 'transient'});
  const f = sepRegionDescriptor.finalize({mode: 'steady', representation: 'positive', analysis: 'power-flow', extra: '{}'}, {mode: 'emt'});
  assert.deepEqual(JSON.parse(f.extra).steady, {representation: 'positive', analysis: 'power-flow'});
  assert.deepEqual(sepRegionDescriptor.finalize({mode: 'steady'}, {label: 'x'}), {});
  assert.deepEqual(sepRegionDescriptor.derive(p, 'label'), {});
});
test('inspector: check rejects invalid frequency and power base, accepts the defaults', () => {
  const ok = {mode: 'steady', representation: 'positive', analysis: 'power-flow', f_nom: 60, S_base: 100e6, V_base: 0};
  assert.equal(sepRegionDescriptor.check(ok), null);
  assert.equal(sepRegionDescriptor.check({...ok, f_nom: 0}).param, 'f_nom');
  assert.equal(sepRegionDescriptor.check({...ok, S_base: -1}).param, 'S_base');
});
test('moving a region carries its members and only them', () => {
  const {doc, r, o, tools} = withRegion();
  assert.deepEqual(new Set(tools.withMembers(['SEP1'])), new Set(['SEP1', r]));
  assert.deepEqual(tools.withMembers([o]), [o]);
});
test('resize from the north-west handle moves the origin and keeps members', () => {
  const {doc, st, r, tools} = withRegion();
  const start = regionFromComponent(doc.getComponent('SEP1')).region;
  tools.applyResize('SEP1', start, 'nw', -40, -20);
  const c = doc.getComponent('SEP1');
  assert.deepEqual([c.position.x, c.position.y, c.params.width, c.params.height], [60, 80, 340, 220]);
  assert.deepEqual(JSON.parse(c.params.members), [r]);
  st.undo(); st.undo(); st.undo();
  assert.deepEqual([doc.getComponent('SEP1').position.x, doc.getComponent('SEP1').params.width], [100, 300]);
});
test('removing a member also drops it from the region list, and undo restores both', () => {
  const {doc, st, r} = withRegion();
  st.removeComponent([r]);
  assert.deepEqual(JSON.parse(doc.getComponent('SEP1').params.members), []);
  st.undo();
  assert.deepEqual(JSON.parse(doc.getComponent('SEP1').params.members), [r]);
});
test('nesting is refused after a move, partial overlap is allowed', () => {
  const {doc, st, tools} = withRegion();
  st.addComponent({id: 'SEP2', type: SEP_REGION_TYPE, position: {x: 350, y: 100}, params: {width: 300, height: 200}});
  tools.assertNoNesting();   // sobreposição parcial vale
  st.addComponent({id: 'SEP3', type: SEP_REGION_TYPE, position: {x: 120, y: 120}, params: {width: 120, height: 80}});
  assert.throws(() => tools.assertNoNesting(), /./);
});
test('region UI strings exist in pt-BR, en and es', () => {
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  const keys = Object.keys(loc['pt-BR']).filter((k) => /sep_region|^cat\.sep$/.test(k));
  assert.ok(keys.length >= 10);
  for (const l of ['en', 'es']) for (const k of keys) assert.ok(loc[l]?.[k], `${l}:${k}`);
});

const BASE = ['evlm 1', 'model rede', '  netlist', '    R1 = resistor(p=a, n=gnd, R=1)', '    V1 = vdc(p=a, n=gnd, V=1)', '  end'];
const withRegions = (...lines) => [...BASE, '  drawings', ...lines.map((l) => '    ' + l), '  end', 'end', ''].join('\n');
const nesting = (...l) => validateEvlm(withRegions(...l), {lang: 'en', engine: FASTSIM_ENGINE}).issues.filter((i) => i.code === 'E121').length;
test('regression: the EVLM validator uses the same default size as the editor (no false nesting)', () => {
  assert.deepEqual([SEP_REGION_PARAMS.width.default, SEP_REGION_PARAMS.height.default], [480, 320]);
  // SEP2 sai do retângulo padrão 480x320 de SEP1: sobreposição parcial, nunca aninhamento
  assert.equal(nesting('SEP1 = sep_region(x=0, y=0)', 'SEP2 = sep_region(width=120, height=80, x=470, y=10)'), 0);
  assert.equal(nesting('SEP1 = sep_region(x=0, y=0)', 'SEP2 = sep_region(width=120, height=80, x=300, y=10)'), 1);
});
test('regression: changing the mode keeps other data already stored for the departing mode', () => {
  const extra = JSON.stringify({steady: {representation: 'positive', analysis: 'power-flow', custom: {a: 1}}, rms: {x: 2}});
  const f = sepRegionDescriptor.finalize({mode: 'steady', representation: 'three-phase', analysis: 'power-flow', extra}, {mode: 'emt'});
  const out = JSON.parse(f.extra);
  assert.deepEqual(out.steady, {representation: 'three-phase', analysis: 'power-flow', custom: {a: 1}});
  assert.deepEqual(out.rms, {x: 2});
});
