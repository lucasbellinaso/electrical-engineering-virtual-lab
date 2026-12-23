// Etapa C5 (parte 6): barra, rede equivalente, linha e falta na biblioteca SEP: inserção só dentro de uma região e já no perfil de portas dela, recusa de sair da região,
// zonas de base que atravessam a linha e textos da interface nos três idiomas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';
import {analyzeRegionBases} from '../assets/js/editor/region-bases.js';

const reg = createRegistry([fastsimDomain]), ITEMS = ['busbar', 'equivalent_grid', 'line', 'fault'];
const EMT = {mode: 'emt', representation: 'single', analysis: 'transient'};
function scene(params = {}) {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  st.addComponent({type: 'sep_region', id: 'SEP1', position: {x: 0, y: 0}, params: {width: 600, height: 400, ...params}});
  return {doc, st, tools: createRegionTools(doc, st)};
}
/** O que o editor faz ao inserir (editor-view.js, place). */
const insert = ({st, tools}, type, position) => st.transaction('inserir', (s) => {
  const id = s.addComponent({type, position, params: tools.insertParams(type, position)});
  tools.assertInserted(type, tools.assignOnInsert(s, id, position));
  return id;
});

test('dentro da região: entra em members com o perfil unifilar; na representação por fase, com os pinos convencionais', () => {
  for (const [representation, view] of [['single', 'uni'], ['abc', 'conv']]) for (const type of ITEMS) {
    const k = scene({...EMT, representation, drawing: view}), id = insert(k, type, {x: 100, y: 100}), c = k.doc.getComponent(id);
    assert.deepEqual(JSON.parse(k.doc.getComponent('SEP1').params.members), [id], type);
    if (type !== 'busbar') assert.equal(c.params.view, view, `${type} ${representation}`);
    assert.equal(k.doc.ports(id).some((p) => p.kind === 'bundle'), type === 'busbar' || view === 'uni', type);
    k.st.undo(); assert.equal(k.doc.getComponent(id) ?? null, null, 'um só desfazer');
  }
});

test('fora da região, entre regiões sobrepostas ou com análise incompatível: a inserção é desfeita com o motivo', () => {
  const k = scene(EMT), n = () => k.doc.state.components.length;
  for (const type of ITEMS) assert.throws(() => insert(k, type, {x: 900, y: 100}), (e) => e.code === 'needs-region' && n() === 1, type);
  assert.throws(() => insert(scene(), 'fault', {x: 100, y: 100}), (e) => e.code === 'analysis-incompatible');   // o padrão da região é o fluxo de potência
  k.st.addComponent({type: 'sep_region', id: 'SEP2', position: {x: 300, y: 200}, params: {width: 600, height: 400, ...EMT}});
  assert.throws(() => insert(k, 'line', {x: 400, y: 300}), (e) => e.code === 'ambiguous' && !/undefined|\{/.test(e.message));
  assert.ok(insert(k, 'resistor', {x: 900, y: 900}), 'os itens compartilhados continuam livres');
  assert.deepEqual(k.tools.insertParams('transformer3ph', {x: 400, y: 300}), {}, 'sobreposição: nada se decide pela ordem');
  const born = k.tools.insertParams('transformer3ph', {x: 100, y: 100});
  assert.deepEqual([born.view, born.grounding1, born.n1, born.n2, born.lm], ['uni', 'solid', '69000', '13800', '0'], 'região de destino único (unifilar): o item compartilhado nasce uni, com placa de 69/13,8 kV');
  assert.deepEqual(k.tools.insertParams('capacitor3ph', {x: 100, y: 100}), {view: 'uni'}, 'sem valores próprios de inserção, só o perfil');
});

test('arrastar para fora da região é recusado; dentro dela, não', () => {
  const k = scene(EMT), id = insert(k, 'line', {x: 100, y: 100}), r = insert(k, 'resistor', {x: 200, y: 300});
  assert.deepEqual([k.tools.dropPlan([id], {x: 900, y: 100}).status, k.tools.dropPlan([id], {x: 900, y: 100}).issues[0].code], ['refused', 'needs-region']);
  assert.equal(k.tools.dropPlan([id], {x: 200, y: 200}).status, 'unchanged');
  assert.equal(k.tools.dropPlan([r], {x: 900, y: 100}).status, 'transfer');
});

test('bases: a linha liga as duas pontas e as três fases na mesma zona', () => {
  const abc = (s, k = '') => Object.fromEntries(['a', 'b', 'c'].map((p) => [p + k, s + p]));
  const comps = [{id: 'E', type: 'equivalent_grid', params: {}, pins: {...abc('s'), n: '0'}}, {id: 'LN', type: 'line', params: {}, pins: {...abc('s'), ...abc('r', '2'), g: '0'}}, {id: 'F', type: 'fault', params: {}, pins: {...abc('r'), n: '0'}}];
  const r = analyzeRegionBases({id: 'SEP1', members: ['E', 'LN', 'F'], Sbase: 100e6, Vbase: 138e3, base: {phases: 'three', anchor: 'E.a', points: [], decisions: []}}, comps, {reference: new Set(['0'])});
  assert.deepEqual(r.diagnostics, []); assert.equal(r.zones.length, 1);
  for (const pin of ['E.b', 'LN.c2', 'F.a']) assert.equal(r.pins.get(pin).Vb, 138e3, pin);
});

test('interface: nome, parâmetros visíveis e opções dos quatro tipos em pt-BR, en e es', () => {
  const L = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const lang of ['pt-BR', 'en', 'es']) for (const type of ITEMS) {
    assert.ok(L[lang][`type.${type}`], `${lang} ${type}`);
    for (const [name, s] of Object.entries(reg.getType(type).params)) {
      if (s.hidden) continue;
      assert.ok(L[lang][`param.${type}.${name}`], `${lang} param.${type}.${name}`);
      if (s.type === 'enum' && type !== 'busbar') for (const o of s.options) assert.ok(L[lang][`opt.${type}.${o}`], `${lang} opt.${type}.${o}`);
    }
  }
});
