// Transformador trifásico por dados de placa (`input = plate`): editar a placa deriva n, r, ll, lm e rpar na mesma edição; modo elétrico (padrão) não muda nada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveNameplate} from '../assets/js/editor/transformer-nameplate.js';
import {evalConstant} from '../assets/js/fastsim/sample-rate.js';

import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
const reg = createRegistry([fastsimDomain]);
const d = reg.getType('transformer3ph');
const base = {windings: '2', conn1: 'D', conn2: 'Y', level: 'equivalent', view: 'uni', inputMode: 'plate', Snom: '10e6', Vn1: '69000', Vn2: '13800', zpct: '8', xr: '10', i0pct: '1', p0pct: '0.2', fn: '60'};
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t * Math.abs(b), `${m}: ${a} vs ${b}`);

test('campos de placa só aparecem em modo placa; elétricos só em modo elétrico', () => {
  const vis = (p) => Object.entries(d.params).filter(([, s]) => !s.when || Object.entries(s.when).every(([k, v]) => v.includes(String(p[k] ?? d.params[k]?.default)))).map(([k]) => k);
  const plate = vis(base), elec = vis({...base, inputMode: 'electrical'});
  for (const k of ['Snom', 'Vn1', 'Vn2', 'zpct', 'xr', 'i0pct', 'p0pct']) { assert.ok(plate.includes(k), k); assert.ok(!elec.includes(k), k); }
  for (const k of ['n2', 'r1', 'll1', 'lm', 'rpar']) { assert.ok(!plate.includes(k), k); assert.ok(elec.includes(k), k); }
  assert.equal(d.params.inputMode.default, 'electrical');
  assert.ok(!vis({...base, view: 'conv'}).includes('inputMode'), 'o transformador comum (perfil convencional) não oferece a placa');
});

test('derive: placa -> parâmetros do modelo iguais a deriveNameplate', () => {
  const out = d.derive(base, 'zpct');
  const ref = deriveNameplate({Snom: 10e6, Vn1: 69000, Vn2: 13800, zpu: 0.08, xr: 10, i0pu: 0.01, p0pu: 0.002, f: 60, conn1: 'D', conn2: 'Y'}).params;
  for (const k of ['n1', 'n2', 'r1', 'r2', 'll1', 'll2', 'lm', 'rpar']) near(evalConstant(out.set[k]), ref[k], 1e-9, k);
  near(evalConstant(out.set.n2), (13800 / Math.sqrt(3)) / 69000, 1e-9, 'relação D–Y');
});

test('derive: modo elétrico, campo alheio ou valor em digitação não derivam; placa inválida dá erro; 3 enrolamentos voltam ao modo elétrico', () => {
  assert.deepEqual(d.derive({...base, inputMode: 'electrical'}, 'zpct'), {});
  assert.deepEqual(d.derive(base, 'tap'), {});
  assert.deepEqual(d.derive({...base, zpct: '8*'}, 'zpct'), {});
  assert.ok(d.derive({...base, zpct: '0'}, 'zpct').error);
  assert.deepEqual(d.derive({...base, windings: '3'}, 'windings'), {set: {inputMode: 'electrical'}});
  assert.deepEqual(d.derive({...base, view: 'conv'}, 'view'), {set: {inputMode: 'electrical'}});
});
