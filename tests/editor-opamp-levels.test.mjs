import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist, getDescriptor, descriptorPortsOf, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const ids = (params) => descriptorPortsOf(getDescriptor('opamp_no_power'), params).map((p) => p.id);

test('op-amp: one component; supply pins only for the levels with rails; old levels keep three pins', () => {
  assert.equal(getDescriptor('opamp_no_power').name, 'Op-amp');
  assert.deepEqual(ids({}), ['right1', 'left1', 'left2']);
  assert.deepEqual(ids({modelLevel: 'gbw-opamp', supply: 'pins'}), ['right1', 'left1', 'left2']);
  assert.deepEqual(ids({modelLevel: 'ideal-opamp', supply: 'none'}), ['right1', 'left1', 'left2']);
  assert.deepEqual(ids({modelLevel: 'ideal-opamp', supply: 'pins'}), ['right1', 'left1', 'left2', 'vcc', 'vee']);
  assert.deepEqual(ids({modelLevel: 'basic-opamp', supply: 'pins'}), ['right1', 'left1', 'left2', 'vcc', 'vee']);
  assert.ok(validateParams('opamp_no_power', {modelLevel: 'basic-opamp', gain: 1e5, gbw: 1e6, rout: 50}).ok);
});

// inverting amplifier (gain -10) from 0.2 V; rails 5 V: -2 V; from 1 V it saturates at -5 V
const TXT = (supply, vin) => `t\nV1 i 0 DC ${vin}\nR1 i n1 1k\nR2 n1 o 10k\n${supply === 'pins'
  ? 'XE1 0 n1 vcc vee o EEVL_OPAMP Aol=1e6 GBW=1e9 SR=1e12 Vsat=0 Rout=1m\nVcc vcc 0 DC 5\nVee vee 0 DC -5'
  : 'XE1 0 n1 vcc_E1 vee_E1 o EEVL_OPAMP Aol=1e6 GBW=1e9 SR=1e12 Vsat=0 Rout=1m\nVE1_vp vcc_E1 0 DC 5\nVE1_vn vee_E1 0 DC -5'}\n* @kind E1 opamp_no_power level=ideal supply=${supply}\n.end\n`;

test('level 1 (ideal): imported as the component, writes the same instance back, closed-loop gain and rail clamp', () => {
  const registry = createRegistry([analogDomain]);
  for (const supply of ['none', 'pins']) {
    const r = parseNetlistText(TXT(supply, 0.2));
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const op = r.state.components.find((c) => c.type === 'opamp_no_power');
    assert.equal(op.id, 'E1'); assert.equal(op.params.modelLevel, 'ideal-opamp'); assert.equal(op.params.supply, supply);
    if (supply === 'none') assert.deepEqual([op.params.vplus ?? 15, op.params.vminus ?? -15], [5, -5]);
    assert.ok(!r.state.components.some((c) => c.type === 'vsource' && /^VE1_/i.test(c.id)), 'the rail sources are absorbed');
    const doc = fromJSON({format: FORMAT, ...r.state}, registry), out = buildNetlist(doc, {layout: true}).text;
    assert.match(out, /^XE1 \S+ \S+ \S+ \S+ \S+ EEVL_OPAMP Aol=/m);
    assert.match(out, new RegExp(`@kind E1 opamp_no_power level=ideal supply=${supply}`));
    const again = parseNetlistText(out);
    assert.ok(again.ok, JSON.stringify(again.diagnostics));
    assert.equal(buildNetlist(fromJSON({format: FORMAT, ...again.state}, registry), {layout: true}).text, out, 'fixed point');
    const v = (vin) => { const o = buildNetlist(doc).text.replace(/DC 0\.2/, `DC ${vin}`); return Object.values(runCircuitAnalysis({kind: 'op', netlist: o}).result.nodeVoltages); };
    assert.ok(v(0.2).some((x) => Math.abs(x + 2) < 1e-3), 'gain -10: -2 V');
    assert.ok(v(1).some((x) => Math.abs(x + 5) < 1e-3), 'clamped at the negative rail');
  }
});
