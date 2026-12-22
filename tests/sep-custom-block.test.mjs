// D5 (docs/COMPONENTES-PERSONALIZADOS.md, 3.6): componente sem declaração SEP não entra na região, em nenhuma análise, pela paleta, pela inserção e pela transferência; fora dela nada muda; os auxiliares permitidos seguem livres.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibility, compatibleVariants, checkTransfer, classifyType, REGION_ANALYSES} from '../assets/js/editor/regions.js';
import {regionMessage} from '../assets/js/editor/region-messages.js';

const regionOf = (analysis) => ({id: 'SEP1', analysis, representation: 'positive', mode: 'steady'});
test('tipo personalizado (sub.x) é recusado em toda análise da região, com o mesmo motivo na paleta e na transferência', () => {
  assert.equal(classifyType('sub.exemplo'), 'unclassified');
  for (const analysis of Object.values(REGION_ANALYSES).flat()) {
    const region = regionOf(analysis);
    assert.deepEqual(compatibility('sub.exemplo', region), {ok: false, reason: 'no-sep-profile'}, analysis);
    assert.deepEqual(compatibleVariants('sub.exemplo', region), [], `paleta cinza em ${analysis}`);
    const t = checkTransfer([{id: 'X1', type: 'sub.exemplo'}], region);
    assert.equal(t.ok, false); assert.equal(t.issues[0].code, 'no-sep-profile');
  }
});
test('fora da região o componente personalizado é livre; os auxiliares permitidos e o catálogo seguem aceitos dentro dela', () => {
  assert.deepEqual(compatibility('sub.exemplo', null), {ok: true});
  assert.equal(checkTransfer([{id: 'X1', type: 'sub.exemplo'}], null).ok, true);
  for (const t of ['gain', 'label', 'probe', 'mech_ground', 'thermal_ground', 'transformer']) assert.equal(compatibility(t, regionOf('transient')).ok, true, t);
  assert.equal(compatibility('resistor', regionOf('power-flow')).ok, true);
});
test('o motivo tem texto nos três idiomas', () => {
  for (const lang of ['pt-BR', 'en', 'es']) { const m = regionMessage({code: 'no-sep-profile'}, lang); assert.ok(m && !/no-sep-profile/.test(m) && m.length > 10, `${lang}: ${m}`); }
});
