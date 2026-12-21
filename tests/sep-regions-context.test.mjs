// Etapa A4: plano de soltar (transferir, sair, recusar, ambíguo), biblioteca por contexto e mensagens em três idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {SEP_REGION_TYPE, sepLibrary, contextualSymbol, SEP_CATALOG} from '../assets/js/editor/regions.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';
import {REGION_MESSAGES, regionMessage} from '../assets/js/editor/region-messages.js';
import {regionFromComponent} from '../assets/js/editor/region-component.js';

const reg = createRegistry([fastsimDomain]);
function scene() {
  const doc = createDocument({domain: 'fastsim', registry: reg}), st = createCommandStack(doc);
  st.addComponent({id: 'SEP1', type: SEP_REGION_TYPE, position: {x: 0, y: 0}, params: {width: 300, height: 200}});
  st.addComponent({id: 'SEP2', type: SEP_REGION_TYPE, position: {x: 250, y: 0}, params: {width: 300, height: 200}});   // sobrepõe SEP1 em x 250..300
  const r = st.addComponent({type: 'resistor', position: {x: 50, y: 100}});
  const out = st.addComponent({type: 'resistor', position: {x: 700, y: 100}});
  const cpl = st.addComponent({type: 'cpl_dc', position: {x: 800, y: 100}});
  st.setParam('SEP1', 'members', JSON.stringify([r]));
  return {doc, st, r, out, cpl, tools: createRegionTools(doc, st)};
}

test('drop plan: join, already inside, leave, nothing', () => {
  const {out, r, tools} = scene();
  assert.deepEqual([tools.dropPlan([out], {x: 100, y: 100}).status, tools.dropPlan([out], {x: 100, y: 100}).to], ['transfer', 'SEP1']);
  assert.equal(tools.dropPlan([r], {x: 100, y: 100}).status, 'unchanged');
  assert.deepEqual([tools.dropPlan([r], {x: 900, y: 500}).status, tools.dropPlan([r], {x: 900, y: 500}).to], ['transfer', null]);
  assert.equal(tools.dropPlan([out], {x: 900, y: 500}).status, 'none');
});
test('drop plan: incompatible component is refused with the reason; overlapping regions are ambiguous', () => {
  const {cpl, out, tools} = scene();
  const refused = tools.dropPlan([cpl], {x: 100, y: 100});   // cpl_dc só vale em transitório; a região é de fluxo de potência
  assert.equal(refused.status, 'refused');
  assert.equal(refused.issues[0].code, 'analysis-incompatible');
  const amb = tools.dropPlan([out], {x: 270, y: 100});
  assert.deepEqual([amb.status, amb.candidates.slice().sort()], ['ambiguous', ['SEP1', 'SEP2']]);
});
test('applyDrop writes the member lists in one go and undo restores them', () => {
  const {doc, st, r, out, tools} = scene();
  st.transaction('associar', (s) => tools.applyDrop(s, tools.dropPlan([out], {x: 100, y: 100})));
  assert.deepEqual(JSON.parse(doc.getComponent('SEP1').params.members).sort(), [r, out].sort());
  st.undo();
  assert.deepEqual(JSON.parse(doc.getComponent('SEP1').params.members), [r]);
  st.transaction('sair', (s) => tools.applyDrop(s, tools.dropPlan([r], {x: 900, y: 500})));
  assert.deepEqual(JSON.parse(doc.getComponent('SEP1').params.members), []);
  assert.equal(regionFromComponent(doc.getComponent('SEP1')).region.members.length, 0);
});
test('library by context: no global selector, region items with reasons, the cpl variants follow the analysis', () => {
  const known = new Set(reg.typeNames({includeHidden: true}));
  const flat = (lib) => Object.fromEntries(lib.flatMap((g) => g.items).map((i) => [i.id, i]));
  const conv = flat(sepLibrary(null, {known})), inReg = flat(sepLibrary({id: 'SEP1', analysis: 'power-flow'}, {known}));
  assert.equal(conv.sep_region.enabled, true);
  assert.deepEqual([inReg.sep_region.enabled, inReg.sep_region.reason], [false, 'no-nesting']);
  assert.deepEqual(inReg.cpl.variants, ['cpl_ac1', 'cpl_ac3']);
  assert.deepEqual(flat(sepLibrary({id: 'SEP1', analysis: 'transient'}, {known})).cpl.variants, ['cpl_dc', 'cpl_ac1', 'cpl_ac3']);
  assert.equal(conv.bus.reason, 'not-implemented');
  for (const it of Object.values(inReg)) if (it.ref) assert.ok(known.has(it.ref), it.ref);
});
test('contextual symbol: unifilar only inside a region and only where the catalog declares one', () => {
  assert.deepEqual(contextualSymbol('vsine3p', {id: 'SEP1'}), {context: 'unifilar', key: 'source'});
  assert.deepEqual(contextualSymbol('vsine3p', null), {context: 'default', key: null});
  assert.equal(contextualSymbol('resistor', {id: 'SEP1'}).context, 'default');
  for (const k of new Set(SEP_CATALOG.map((i) => i.symbol).filter(Boolean))) assert.ok(['source', 'machine', 'transformer', 'load'].includes(k), k);
});
test('A4 messages exist in pt-BR, en and es with the same placeholders', () => {
  for (const code of ['transfer-refused', 'drop-ambiguous', 'joined', 'left']) {
    const ph = (l) => (REGION_MESSAGES[l][code].match(/\{\w+\}/g) ?? []).sort().join();
    assert.ok(REGION_MESSAGES.en[code] && REGION_MESSAGES.es[code], code);
    assert.equal(ph('en'), ph('pt-BR')); assert.equal(ph('es'), ph('pt-BR'));
  }
  assert.match(regionMessage({code: 'joined', component: 'R1', region: 'SEP1'}, 'es'), /R1.*SEP1/);
});
