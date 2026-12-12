import test from 'node:test';
import assert from 'node:assert/strict';
import {folderCatalog, filterCatalog, suggestPinRoles, insertModelText, insertSubcircuitText} from '../experiments/circuit-editor/folder-core.js';

const files = {
  'lib/diodes.lib': '* diodes\n.model D1N4148 D(Is=2.5n Rs=0.5 N=1.8)\n.model DSCH D(Is=1u)\n',
  'lib/amps.sub': '.subckt OPA2 IN+ IN- VCC VEE OUT\nR1 IN+ IN- 1Meg\n.model LOCAL D(Is=1f)\n.ends\n',
  'q/bjt.lib': '.model Q2N2222 NPN(Is=14f Bf=200)\n.model Q2N2907 PNP(Is=1p Bf=100)\n.model IRF NMOS(Vto=3 Kp=20)\n',
};
test('catalog lists the global models and the top-level subcircuits with file and pins; local models are hidden', () => {
  const c = folderCatalog(files);
  assert.deepEqual(c.map((i) => `${i.type}:${i.kind}:${i.name}`).sort(), ['model:D:D1N4148', 'model:D:DSCH', 'model:NMOS:IRF', 'model:NPN:Q2N2222', 'model:PNP:Q2N2907', 'subckt:SUBCKT:OPA2'].sort());
  assert.deepEqual(c.find((i) => i.name === 'OPA2').ports, ['IN+', 'IN-', 'VCC', 'VEE', 'OUT']);
  assert.equal(c.find((i) => i.name === 'LOCAL'), undefined);
});
test('filter by words (name, file, pins) and by kind', () => {
  const c = folderCatalog(files);
  assert.deepEqual(filterCatalog(c, '2n').map((i) => i.name).sort(), ['Q2N2222', 'Q2N2907']);
  assert.deepEqual(filterCatalog(c, '', 'D').map((i) => i.name), ['D1N4148', 'DSCH']);
  assert.deepEqual(filterCatalog(c, 'amps vcc').map((i) => i.name), ['OPA2']);
  assert.equal(filterCatalog(c, 'zzz').length, 0);
});
test('ambiguous: the same name in two files is flagged', () => {
  const c = folderCatalog({'a.lib': '.model DX D(Is=1n)\n', 'b.lib': '.model DX D(Is=2n)\n'});
  assert.ok(c.every((i) => i.ambiguous));
});
test('pin roles are suggested by name', () => {
  const r = Object.fromEntries(suggestPinRoles(['IN+', 'IN-', 'VCC', 'VEE', 'OUT', 'X']).map((x) => [x.pin, x.role]));
  assert.deepEqual(r, {'IN+': 'in+', 'IN-': 'in-', VCC: 'vcc', VEE: 'vee', OUT: 'out', X: ''});
});
test('a model is inserted as a D / Q / M card with the include of its file; names do not clash', () => {
  const base = 'title\nR1 a b 1k\n.end\n';
  const d = insertModelText(base, {kind: 'D', name: 'D1N4148'}, 'lib/diodes.lib');
  assert.match(d.text, /\.include "diodes\.lib"\nD1 D1_a D1_k D1N4148\n\* @params D1 libraryFile=diodes\.lib libraryModel=D1N4148 modelLevel=folder-diode\n\.end/);
  const q = insertModelText(d.text, {kind: 'NPN', name: 'Q2N2222'}, 'q/bjt.lib');
  assert.match(q.text, /Q1 Q1_c Q1_b Q1_e Q2N2222/);
  const m = insertModelText(q.text, {kind: 'NMOS', name: 'IRF'}, 'q/bjt.lib');
  assert.match(m.text, /M1 M1_d M1_g M1_s M1_s IRF/); assert.equal((m.text.match(/\.include "bjt\.lib"/g) ?? []).length, 1);
  assert.throws(() => insertModelText(base, {kind: 'SUBCKT', name: 'X'}, 'a.lib'), RangeError);
});
test('the subcircuit insertion still works (same flow)', () => {
  const r = insertSubcircuitText('t\n.end\n', {name: 'OPA2', ports: ['IN+', 'OUT']}, 'lib/amps.sub');
  assert.match(r.text, /X1 X1_IN\+ X1_OUT OPA2/);
});

test('with a model of the folder the fields of the local model are hidden; at the other levels they stay', async () => {
  const A = await import('../assets/js/editor/domains/analog.js');
  const active = (id, over) => { const d = A.getDescriptor(id), p = {...A.defaultParams(id), ...over}; return Object.entries(d.parameterSchema).filter(([, s]) => A.isParameterActive(s, p)).map(([k]) => k); };
  assert.deepEqual(active('diode', {modelLevel: 'folder-diode'}), ['symbolStyle', 'modelLevel', 'libraryFile', 'libraryModel', 'measureV', 'measureI']);
  for (const id of ['n_channel_e_mosfet_transistor', 'p_channel_e_mosfet_transistor']) assert.deepEqual(active(id, {modelLevel: 'folder-mos'}), ['symbolStyle', 'modelLevel', 'libraryFile', 'libraryModel', 'w', 'l']);
  for (const id of ['npn_bipolar_transistor', 'pnp_bipolar_transistor']) assert.deepEqual(active(id, {bjtModel: 'folder-bjt'}), ['symbolStyle', 'bjtModel', 'libraryFile', 'libraryModel']);
  for (const k of ['is', 'n', 'cjo', 'bv']) assert.ok(active('diode', {modelLevel: 'spice-diode'}).includes(k), k);
  for (const k of ['vto', 'kp', 'lambda']) assert.ok(active('n_channel_e_mosfet_transistor', {modelLevel: 'mos-level1'}).includes(k) || active('n_channel_e_mosfet_transistor', {}).includes(k), k);
  for (const k of ['is', 'bf', 'br']) assert.ok(active('npn_bipolar_transistor', {}).includes(k), k);
});
