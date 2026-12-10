import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {metersOf, meterValues, readingText, tranSignals, acSignals} from '../assets/js/circuits/meter-signals.js';
import {netlistLines, validateParams, defaultParams, formatSpiceNumber, validDesignator, getDescriptor} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText, layoutLines} from '../assets/js/editor/domains/analog-sync.js';

const NET = 'meters\nV1 N001 0 DC 12 AC 1 0\nR1 N001 N002 1k\nR2 N002 0 1k\nRVM2 N002 0 1t\nRVM1 N001 N002 1t\nVAM1 N002 N003 DC 0\nR3 N003 0 1k\n.end\n';
const comps = ['V1', 'R1', 'R2', 'RVM2', 'RVM1', 'VAM1', 'R3'].map((id) => ({id, type: {RVM2: 'voltmeter', RVM1: 'voltmeter', VAM1: 'ammeter'}[id] ?? 'resistor', params: {RVM2: {symbolStyle: 'circle'}, RVM1: {symbolStyle: 'differential'}}[id] ?? {}}));

test('defaults: 12 V sources, 1 kOhm, 10 uF, 1 mH', () => {
  assert.equal(defaultParams('vsource').dc, 12); assert.equal(defaultParams('vgnd').dc, 12); assert.equal(defaultParams('vgnd').style, 'circle');
  assert.equal(defaultParams('resistor').value, 1e3); assert.equal(defaultParams('capacitor').value, 1e-5); assert.equal(defaultParams('inductor').value, 1e-3);
});
test('cards: grounded DC source and meters are plain SPICE', () => {
  assert.deepEqual(netlistLines('vgnd', 'V1', ['N001'], {}), ['V1 N001 0 DC 12']);
  assert.deepEqual(netlistLines('voltmeter', 'RVM2', ['N001'], {symbolStyle: 'circle'}), ['RVM2 N001 0 1t']);   // grounded (the default)
  assert.deepEqual(netlistLines('voltmeter', 'RVM1', ['N001'], {}), ['RVM1 N001 0 1t']);
  assert.deepEqual(netlistLines('voltmeter', 'RVM1', ['a', 'b'], {symbolStyle: 'differential'}), ['RVM1 a b 1t']);
  assert.deepEqual(netlistLines('ammeter', 'VAM1', ['a', 'b'], {}), ['VAM1 a b DC 0']);
  assert.equal(validateParams('vgnd', {style: 'square'}).ok, false);
  assert.ok(validDesignator('ammeter', 'VAM7') && !validDesignator('ammeter', 'V7') && validDesignator('voltmeter', 'RVM2'));
  assert.equal(getDescriptor('vgnd').ports.length, 1);
});
test('readings: operating point, transient and AC of the meters', () => {
  const meters = metersOf(comps, NET);
  assert.deepEqual(meters.map((m) => [m.id, m.kind, m.plus, m.minus]), [['RVM2', 'volt', 'n002', '0'], ['RVM1', 'volt', 'n001', 'n002'], ['VAM1', 'amp', 'n002', 'n003']]);
  const op = runCircuitAnalysis({kind: 'op', netlist: NET}).result, vals = meterValues(op, meters);
  assert.ok(Math.abs(vals.get('RVM2') - 4) < 1e-6 && Math.abs(vals.get('RVM1') - 8) < 1e-6 && Math.abs(vals.get('VAM1') - 4e-3) < 1e-8);
  assert.equal(readingText(vals.get('VAM1'), 'amp', formatSpiceNumber), '4mA'); assert.equal(readingText(vals.get('RVM1'), 'volt', formatSpiceNumber), '8V');
  const tran = runCircuitAnalysis({kind: 'tran', netlist: NET.replace('.end', '.tran 1u 100u\n.end')}).result;
  const tv = tranSignals(tran, meters, 'volt'), ta = tranSignals(tran, meters, 'amp');
  assert.deepEqual(tv.nodes, ['RVM2', 'RVM1']); assert.deepEqual(ta.nodes, ['VAM1']);
  assert.ok(Math.abs(tv.nodeVoltages.RVM1.at(-1) - 8) < 1e-6 && Math.abs(ta.nodeVoltages.VAM1.at(-1) - 4e-3) < 1e-8);
  const ac = runCircuitAnalysis({kind: 'ac', netlist: NET.replace('.end', '.ac dec 2 10 100\n.end')}).result;
  const sv = acSignals(ac, meters, 'volt'), sa = acSignals(ac, meters, 'amp');
  assert.ok(Math.abs(sv.magnitudeDb.RVM1[0] - 20 * Math.log10(2 / 3)) < 1e-4);   // N002 sees R2 || (R3 via the ammeter) = 500 ohm: V(N002) = 1/3, so the meter across R1 reads 2/3
  assert.ok(Math.abs(sa.magnitudeDb.VAM1[0] - 20 * Math.log10(1 / 3000)) < 1e-4);
  assert.ok(Math.abs(sv.phaseDeg.RVM2[0]) < 1e-6);
});
test('text <-> diagram: @kind keeps the grounded source (with its figure) and the meters', () => {
  const text = 'rt\nV1 N001 0 DC 12\nR1 N001 N002 1k\nRVM1 N001 N002 1t\nVAM1 N002 N003 DC 0\nR2 N003 0 1k\n* @kind V1 vgnd style=circle\n* @kind RVM1 voltmeter style=differential\n* @kind VAM1 ammeter\n.end\n';
  const r = parseNetlistText(text);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const byId = Object.fromEntries(r.state.components.map((c) => [c.id, c]));
  assert.equal(byId.V1.type, 'vgnd'); assert.equal(byId.V1.params.style, 'circle'); assert.equal(byId.V1.params.dc, 12);
  assert.equal(byId.RVM1.type, 'voltmeter'); assert.equal(byId.VAM1.type, 'ammeter');
  // a card that no longer fits its @kind stays a plain component and warns
  const bad = parseNetlistText(text.replace('V1 N001 0 DC 12', 'V1 N001 N005 DC 12').replace('R2 N003 0 1k', 'R2 N003 0 1k\nR9 N005 0 1k'));
  assert.equal(Object.fromEntries(bad.state.components.map((c) => [c.id, c])).V1.type, 'vsource');
  assert.ok(bad.diagnostics.some((d) => d.severity === 'warning' && d.code === 'bad-layout'));
});
