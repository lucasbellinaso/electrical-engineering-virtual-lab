// Etapa A4: plano de soltar (transferir, sair, recusar, ambíguo), biblioteca por contexto e mensagens em três idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {SEP_REGION_TYPE, sepLibrary, contextualSymbol, compatibleVariants, SEP_CATALOG} from '../assets/js/editor/regions.js';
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
test('library by context: no global selector, region items with reasons; the cpl variants follow the analysis through the compatibility', () => {
  const known = new Set(reg.typeNames({includeHidden: true}));
  const flat = (lib) => Object.fromEntries(lib.flatMap((g) => g.items).map((i) => [i.id, i]));
  const conv = flat(sepLibrary(null, {known})), inReg = flat(sepLibrary({id: 'SEP1', analysis: 'power-flow'}, {known}));
  assert.equal(conv.sep_region.enabled, true);
  assert.deepEqual([inReg.sep_region.enabled, inReg.sep_region.reason], [false, 'no-nesting']);
  assert.deepEqual(compatibleVariants('cpl_dc', {id: 'SEP1', analysis: 'power-flow'}), ['cpl_ac1', 'cpl_ac3']);
  assert.deepEqual(compatibleVariants('cpl_dc', {id: 'SEP1', analysis: 'transient'}), ['cpl_dc', 'cpl_ac1', 'cpl_ac3']);
  for (const id of ['bus', 'equivalent_grid', 'line', 'fault']) assert.deepEqual([conv[id].enabled, conv[id].reason], [false, 'needs-region'], id);
  assert.deepEqual(['bus', 'equivalent_grid', 'line', 'fault'].map((id) => inReg[id].enabled), [true, true, true, false]);   // a falta não entra no fluxo de potência
  assert.equal(inReg.fault.reason, 'analysis-incompatible');
  const emt = flat(sepLibrary({id: 'SEP1', analysis: 'transient'}, {known}));
  for (const id of ['bus', 'equivalent_grid', 'line', 'fault']) assert.equal(emt[id].enabled, true, `${id} tem modelo EMT`);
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

// ---- geometria dos símbolos unifilares: terminais elétricos, sinais, eixos mecânicos e térmicos têm traços diferentes ----
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {unifilarGeometry} from '../assets/js/editor/view/unifilar-symbol.js';
const geo = (type) => { const d = reg.getType(type), spec = getSpec(type, Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]))); return {spec, g: unifilarGeometry({W: spec.W, H: spec.H, ports: spec.ports})}; };
const len = (s) => Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
const dist = (p, c) => Math.hypot(p.x - c.x, p.y - c.y);

test('unifilar geometry: one individual lead per electrical pin, never a bus between pins; signals and the shaft are not electrical leads', () => {
  const {spec, g} = geo('pmsm');
  const by = (cls) => g.segments.filter((s) => s.cls === cls);
  assert.deepEqual(by('lead').map((s) => s.pin).sort(), ['a', 'b', 'c'], 'um fio por fase');
  assert.deepEqual(g.segments.filter((s) => !['lead', 'shaft', 'signal'].includes(s.cls)), [], 'sem barramento nem traços');
  assert.ok(by('lead').every((s) => s.pin), 'todo fio sai de um pino');
  // nenhum segmento liga dois pinos: as pontas livres dos fios são distintas e cada uma fica no corpo, não em outro pino
  const pins = spec.ports.map((q) => q.offset);
  for (const s of g.segments) assert.ok(!pins.some((p) => p !== s.from && Math.hypot(p.x - s.to.x, p.y - s.to.y) < 1), `segmento de ${s.pin} termina em outro pino`);
  const ends = by('lead').map((s) => `${s.to.x},${s.to.y}`);
  assert.equal(new Set(ends).size, ends.length, 'os fios entram no corpo em pontos distintos');
  assert.ok(by('lead').every((s) => dist(s.to, g.center) < g.r), 'os fios terminam dentro do corpo');
  assert.equal(by('shaft').length, 1);
  assert.deepEqual([by('shaft')[0].pin, by('shaft')[0].to], ['shaft', g.center]);
  const theta = by('signal'); assert.deepEqual(theta.map((s) => s.pin), ['theta']);
  assert.ok(len(theta[0]) <= 12, 'o sinal é só um toco');
  assert.ok(dist(theta[0].to, g.center) > g.r, 'o sinal nunca chega ao corpo');
  // nenhum pino do símbolo some: cada terminal do componente aparece em algum traço
  for (const q of spec.ports) assert.ok(g.segments.some((s) => s.pin === q.id), q.id);
});
test('unifilar geometry: controlled loads keep the control input off the body; a transformer has one lead per pin; single terminals go straight in', () => {
  const ac1 = geo('cpl_ac1').g;
  assert.deepEqual(ac1.segments.filter((s) => s.cls === 'signal').map((s) => s.pin), ['theta']);
  assert.equal(ac1.segments.filter((s) => s.cls === 'lead').length, 2, 'dois pinos elétricos, dois fios');
  const tr = geo('transformer3ph');
  const leads = tr.g.segments.filter((s) => s.cls === 'lead');
  assert.deepEqual(leads.map((s) => s.pin).sort(), tr.spec.ports.filter((q) => q.domain === 'electrical').map((q) => q.id).sort(), 'um fio por pino, neutros incluídos');
  const sides = (xs) => leads.filter((s) => xs(s.from)).map((s) => s.pin).sort();
  assert.deepEqual(sides((p) => p.x < tr.spec.W / 2), ['A', 'B', 'C', 'N'], 'primário: quatro fios independentes');
  const dc = geo('cpl_dc').g;
  assert.deepEqual(dc.segments.map((s) => s.cls), ['lead', 'lead']);
  const wf = geo('wfsm').g;   // campo no topo: o fio vertical próprio, sem misturar com as fases
  assert.equal(wf.segments.filter((s) => s.cls === 'lead').length, 5, 'a b c f fn: um fio por pino');
  assert.ok(wf.segments.every((s) => ![s.from, s.to].some((p) => Number.isNaN(p.x) || Number.isNaN(p.y))));
});

