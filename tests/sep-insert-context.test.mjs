// Etapa U (interface adiada): inserção por contexto dos componentes compartilhados. Numa região unifilar, o resistor, o indutor e o capacitor da paleta nascem como o banco trifásico
// (variante `phases=3`) e os itens com perfil unifilar (transformador, fontes, máquinas, bancos) nascem `uni`; na região por fase, fora de região ou em sobreposição, nada muda.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegionTools, BANK_OF} from '../assets/js/editor/view/region-interaction.js';

const reg = createRegistry([fastsimDomain]);
const EMT = {mode: 'emt', representation: 'single', analysis: 'transient'};
function scene(params = EMT) {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), st = createCommandStack(doc);
  st.addComponent({type: 'sep_region', id: 'SEP1', position: {x: 0, y: 0}, params: {width: 600, height: 400, ...params}});
  return {doc, st, tools: createRegionTools(doc, st)};
}
/** O que o editor faz ao inserir (editor-view.js, place): tipo do contexto, parâmetros do contexto e associação à região. */
const insert = ({st, tools}, type, position) => st.transaction('inserir', (s) => {
  const real = tools.insertTypeFor(type, position), id = s.addComponent({type: real, position, params: tools.insertParams(real, position)});
  tools.assertInserted(real, tools.assignOnInsert(s, id, position));
  return id;
});
const IN = {x: 100, y: 100}, OUT = {x: 900, y: 900};

test('região unifilar: R, L e C nascem como o banco trifásico, no perfil unifilar, dentro da região', () => {
  assert.deepEqual(BANK_OF, {resistor: 'resistor3ph', inductor: 'inductor3ph', capacitor: 'capacitor3ph'});
  for (const [type, bank] of Object.entries(BANK_OF)) {
    const k = scene(), id = insert(k, type, IN), c = k.doc.getComponent(id);
    assert.equal(c.type, bank);
    assert.equal(c.params.view, 'uni');
    assert.deepEqual(JSON.parse(k.doc.getComponent('SEP1').params.members), [id]);
    assert.ok(k.doc.ports(id).some((p) => p.kind === 'bundle'), `${bank} tem porta de grupo`);
    k.st.undo(); assert.equal(k.doc.getComponent(id) ?? null, null, 'um só desfazer');
  }
});

test('região unifilar: transformador, fontes, máquinas e bancos com perfil unifilar nascem uni', () => {
  for (const type of ['transformer3ph', 'vsine3p', 'isine3p', 'induction_motor', 'pmsm', 'cpl_ac3', 'capacitor3ph', 'switch']) {
    const k = scene(), id = insert(k, type, IN);
    assert.equal(k.doc.getComponent(id).type, type);
    assert.equal(k.doc.getComponent(id).params.view, 'uni', type);
  }
});

test('o que não tem perfil unifilar não ganha view e o seu tipo não muda (diodo, fonte monofásica)', () => {
  for (const type of ['diode', 'vsine', 'ground']) {
    const k = scene(), id = insert(k, type, IN);
    assert.equal(k.doc.getComponent(id).type, type);
    assert.equal(k.doc.getComponent(id).params.view, undefined, type);
  }
});

test('região por fase, fora de região e região sobreposta: o tipo e os parâmetros ficam como estavam', () => {
  const abc = scene({...EMT, representation: 'abc', drawing: 'conv'}), idA = insert(abc, 'capacitor', IN);
  assert.equal(abc.doc.getComponent(idA).type, 'capacitor'); assert.equal(abc.tools.insertTypeFor('resistor', IN), 'resistor');
  assert.deepEqual(abc.tools.insertParams('transformer3ph', IN), {});
  const k = scene(); assert.equal(k.tools.insertTypeFor('resistor', OUT), 'resistor'); assert.deepEqual(k.tools.insertParams('transformer3ph', OUT), {});
  k.st.addComponent({type: 'sep_region', id: 'SEP2', position: {x: 300, y: 200}, params: {width: 600, height: 400, ...EMT}});
  assert.equal(k.tools.insertTypeFor('resistor', {x: 400, y: 300}), 'resistor', 'sobreposição: nada se decide pela ordem');
  assert.deepEqual(k.tools.insertParams('transformer3ph', {x: 400, y: 300}), {});
});

test('um item exclusivo da região segue nascendo no perfil da região (barra, linha, falta, rede equivalente)', () => {
  for (const [representation, view] of [['single', 'uni'], ['abc', 'conv']]) for (const type of ['equivalent_grid', 'line', 'fault']) {
    const k = scene({...EMT, representation, drawing: view});
    const c = k.doc.getComponent(insert(k, type, IN)); assert.equal(c.params.view, view, `${type} ${representation}`);
    if (type === 'line') { assert.equal(c.params.grounding, 'solid'); assert.ok(!k.doc.ports(c.id).some((p) => /^g$/i.test(p.id)), 'a linha nasce sem pino de terra'); }
  }
});
