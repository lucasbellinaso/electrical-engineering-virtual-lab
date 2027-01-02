// withoutPeriodAnalyses (assets/js/fastsim/analysis.js): desliga as análises por período sem escrever chaves que o tipo não tem.
// Antes, um amperímetro com analysisMean ganhava analysisSwitch: false e a validação recusava o modelo
// («Parâmetro desconhecido "analysisSwitch" para o tipo ammeter»), o que quebrava scripts/validation/fastsim-dab-recovery/compare.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutPeriodAnalyses} from '../assets/js/fastsim/analysis.js';

test('só as chaves de análise presentes no componente são desligadas, no netlist, no diagrama e nos submodelos', () => {
  const am = {id: 'AM3', type: 'ammeter', params: {analysisMean: true, analysisPeriod: '2e-05'}};
  const sw = {id: 'MQ1', type: 'mosfet', params: {analysisSwitch: true, Ron: 0.01}};
  const plain = {id: 'R1', type: 'resistor', params: {R: 1}};
  const m = withoutPeriodAnalyses({diagram: {components: [am, sw, plain]}, netlist: {components: [am]}, submodels: {s: {netlist: {components: [sw]}}}});
  assert.deepEqual(m.diagram.components[0].params, {analysisMean: false, analysisPeriod: '2e-05'});
  assert.deepEqual(m.diagram.components[1].params, {analysisSwitch: false, Ron: 0.01});
  assert.equal(m.diagram.components[2], plain, 'componente sem análise fica igual');
  assert.deepEqual(m.netlist.components[0].params, {analysisMean: false, analysisPeriod: '2e-05'});
  assert.deepEqual(m.submodels.s.netlist.components[0].params, {analysisSwitch: false, Ron: 0.01});
  assert.deepEqual(am.params, {analysisMean: true, analysisPeriod: '2e-05'}, 'o modelo original não muda');
});
