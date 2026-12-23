// Etapa L2c: o botão da paleta é da FAMÍLIA; habilita com ao menos uma variante compatível e arma a primeira delas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibleVariants, compatibility} from '../assets/js/editor/regions.js';

const region = (analysis, representation = 'positive') => ({id: 'SEP1', analysis, mode: analysis === 'transient' ? 'emt' : 'steady', representation});
test('carga de potência constante: em fluxo de potência a família serve com a variante trifásica, não com a CC nem a monofásica', () => {
  for (const rep of ['positive', 'abc', '012']) {
    assert.deepEqual(compatibleVariants('cpl_dc', region('power-flow', rep)), ['cpl_ac3'], rep);
    assert.equal(compatibility('cpl_ac1', region('power-flow', rep)).ok, false);
    assert.equal(compatibility('cpl_dc', region('power-flow', rep)).ok, false);   // a instância CC continua recusada no destino
    assert.equal(compatibility('cpl_ac3', region('power-flow', rep)).ok, true);
  }
  assert.deepEqual(compatibleVariants('cpl_dc', region('transient')), ['cpl_dc', 'cpl_ac1', 'cpl_ac3']);
});
test('família sem variante válida (diodo em fluxo de potência) fica indisponível com o motivo', () => {
  assert.deepEqual(compatibleVariants('diode', region('power-flow')), []);
  assert.deepEqual(compatibleVariants('switch', region('power-flow')), ['switch', 'switch_nc']);
  assert.equal(compatibility('switch_spdt', region('power-flow')).reason, 'analysis-incompatible');
});
