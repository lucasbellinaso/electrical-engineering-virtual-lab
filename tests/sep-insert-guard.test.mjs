// Etapa L2b: a inserção dentro de uma Região SEP revalida a compatibilidade com o destino real; incompatível é recusado sem alterar o documento.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, EditorError} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {SEP_REGION_TYPE} from '../assets/js/editor/regions.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';

const reg = createRegistry([fastsimDomain]);
function scene() {
  const doc = createDocument({domain: 'fastsim', registry: reg}), st = createCommandStack(doc);
  st.addComponent({id: 'SEP1', type: SEP_REGION_TYPE, position: {x: 0, y: 0}, params: {width: 300, height: 200}});   // análise padrão: fluxo de potência
  st.addComponent({id: 'SEP2', type: SEP_REGION_TYPE, position: {x: 250, y: 0}, params: {width: 300, height: 200}});
  return {doc, st, tools: createRegionTools(doc, st)};
}
const insert = (st, tools, type, point) => st.transaction('insert', (s) => { const id = s.addComponent({type, position: point}); return {id, ...tools.assignOnInsert(s, id, point)}; });
const members = (doc, id) => regionsOfState(doc.state).regions.find((r) => r.id === id).members;

test('inserção compatível dentro da região associa o componente', () => {
  const {doc, st, tools} = scene();
  const r = insert(st, tools, 'resistor', {x: 50, y: 100});
  assert.equal(r.region, 'SEP1');
  assert.deepEqual(members(doc, 'SEP1'), [r.id]);
});
test('inserção incompatível é recusada com o motivo e o documento fica intacto (inclusive o desfazer)', () => {
  const {doc, st, tools} = scene();
  const before = JSON.stringify(doc.state);
  assert.throws(() => insert(st, tools, 'cpl_dc', {x: 50, y: 100}), (e) => e instanceof EditorError && e.code === 'analysis-incompatible' && /análise/.test(e.message));
  assert.equal(JSON.stringify(doc.state), before);
  assert.equal(doc.state.components.filter((c) => c.type === 'cpl_dc').length, 0);
});
test('fora de região, e em sobreposição ambígua, a inserção segue sem associar', () => {
  const {doc, st, tools} = scene();
  assert.equal(insert(st, tools, 'cpl_dc', {x: 900, y: 500}).region, null);
  const amb = insert(st, tools, 'resistor', {x: 270, y: 100});
  assert.deepEqual([amb.region, amb.reason], [null, 'ambiguous']);
  assert.deepEqual(members(doc, 'SEP1'), []);
});
