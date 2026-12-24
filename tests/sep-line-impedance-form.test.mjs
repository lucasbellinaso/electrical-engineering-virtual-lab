// Leitura dos campos da janela "Impedância da linha" (experiments/fast-sim/line-impedance.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {readImpedance} from '../experiments/fast-sim/line-impedance.js';

test('vazio e zero são o conector comum; números, vírgula, notação de engenharia, expressão e pu viram parâmetros', () => {
  assert.equal(readImpedance({}).empty, true); assert.equal(readImpedance({R1t: '0', X1t: '0,0'}, 'pu').empty, true);
  assert.deepEqual(readImpedance({R1t: '0,5', X1t: '2'}), {ok: true, params: {R1t: '0.5', X1t: '2', R0t: '', X0t: ''}, empty: false});
  assert.equal(readImpedance({R1t: '100m'}).params.R1t, '0.1'); assert.equal(readImpedance({X1t: '2*xl'}).params.X1t, '2*xl');
  assert.deepEqual(readImpedance({R1t: '0,02', X1t: '10', R0t: '0', X0t: '30'}, '%').params, {R1t: '0.02%', X1t: '10%', R0t: '0', X0t: '30%'});
});
test('recusas: negativo, texto em pu, unidade escrita no campo e sequências incompatíveis', () => {
  assert.deepEqual(readImpedance({R1t: '-1'}), {ok: false, field: 'R1t', key: 'limp.badValue'}); assert.equal(readImpedance({X1t: 'abc'}, 'pu').field, 'X1t'); assert.equal(readImpedance({X1t: '0.1pu'}).field, 'X1t');
  for (const bad of [{X1t: '1', X0t: '0'}, {R1t: '1', R0t: '2'}]) assert.equal(readImpedance(bad).key, 'limp.badSequence');
});

test('desenho: a impedância posta no fio agrupado não escreve o nome (só o valor); a linha por comprimento e a convencional escrevem', () => {
  const {nameHidden} = createFastSimRegistry().getType('line');
  assert.equal(nameHidden({view: 'uni', lineModel: 'impedance'}), true);
  for (const p of [{view: 'uni', lineModel: 'pi'}, {view: 'conv', lineModel: 'impedance'}, {}]) assert.equal(nameHidden(p), false);
});
