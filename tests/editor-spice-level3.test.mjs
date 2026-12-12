import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, validateParams, isParameterActive, getDescriptor} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {genericIcSubckt} from '../assets/js/circuits/generic-ic-models.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const registry = createRegistry([analogDomain]);
const roundTrip = (text) => {
  const r = parseNetlistText(text); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const out = buildNetlist(fromJSON({format: FORMAT, ...r.state}, registry), {layout: true}).text;
  const again = parseNetlistText(out); assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...again.state}, registry), {layout: true}).text, out, 'fixed point');
  return {state: r.state, out};
};

test('MOSFET level 3: parameters active only in that level, one X instance + @kind, round trip for N and P channel', () => {
  const d = getDescriptor('n_channel_e_mosfet_transistor');
  assert.ok(d.parameterSchema.modelLevel.values.includes('mos-level3'));
  const l3 = {modelLevel: 'mos-level3'}, l1 = {modelLevel: 'mos-level1'};
  for (const k of ['cgs3', 'cgd3', 'cds3', 'tt']) { assert.ok(isParameterActive(d.parameterSchema[k], l3), k); assert.ok(!isParameterActive(d.parameterSchema[k], l1), k); }
  for (const k of ['cgs', 'cgd']) { assert.ok(!isParameterActive(d.parameterSchema[k], l3), k); assert.ok(isParameterActive(d.parameterSchema[k], l1), k); }
  assert.equal(validateParams('n_channel_e_mosfet_transistor', {modelLevel: 'mos-level3', cgs3: 0}).ok, false, 'a zero capacitance is refused');
  for (const [type, sub, vto] of [['n_channel_e_mosfet_transistor', 'EEVL_NMOS3', 1], ['p_channel_e_mosfet_transistor', 'EEVL_PMOS3', -1]]) {
    const T = `t\nV1 vcc 0 DC 10\nVG g 0 DC 5\nR1 vcc d 100\nXM1 d g 0 ${sub} W=20u L=2u Vto=${vto} Kp=100u Lambda=0 Cgs=100p Cgd=10p Cds=10p Tt=10n\n* @kind M1 ${type}\n${genericIcSubckt(sub)}\n.end\n`;
    const {state, out} = roundTrip(T);
    const m = state.components.find((c) => c.type === type);
    assert.equal(m.id, 'M1'); assert.equal(m.params.modelLevel, 'mos-level3'); assert.equal(m.params.cgs3, 1e-10); assert.equal(m.params.cds3, 1e-11); assert.equal(m.params.tt, 1e-8);
    assert.match(out, new RegExp(`^XM1 \\S+ \\S+ \\S+ ${sub} W=20u L=2u Vto=${vto} Kp=100u Lambda=0 Cgs=100p Cgd=10p Cds=10p Tt=10n`, 'm'));
    assert.match(out, new RegExp(`@kind M1 ${type}`));
  }
});

test('IGBT level 3: Cge / Cgc / Cce and the body diode transit time, one X instance, round trip; the basic level is unchanged', () => {
  const basic = `t\nV1 vcc 0 DC 100\nVG g 0 DC 12\nR1 vcc c 10\nXZ1 c g 0 EEVL_IGBT Vth=5 Kp=1 Bf=20\n* @kind Z1 igbt\n.end\n`;
  assert.equal(parseNetlistText(basic).state.components.find((c) => c.type === 'igbt').params.modelLevel, 'basic');
  assert.match(roundTrip(basic).out, /^XZ1 \S+ \S+ \S+ EEVL_IGBT Vth=5 Kp=1 Bf=20$/m);
  const T = `t\nV1 vcc 0 DC 100\nVG g 0 DC 12\nR1 vcc c 10\nXZ1 c g 0 EEVL_IGBT3 Vth=5 Kp=1 Bf=20 Cge=2n Cgc=200p Cce=150p Tt=200n\n* @kind Z1 igbt\n${genericIcSubckt('EEVL_IGBT3')}\n.end\n`;
  const {state, out} = roundTrip(T);
  const z = state.components.find((c) => c.type === 'igbt');
  assert.equal(z.params.modelLevel, 'detailed');
  for (const [k, v] of Object.entries({cge: 2e-9, cgc: 2e-10, cce: 1.5e-10, tt: 2e-7})) assert.ok(Math.abs(z.params[k] / v - 1) < 1e-9, k);
  assert.match(out, /^XZ1 \S+ \S+ \S+ EEVL_IGBT3 Vth=5 Kp=1 Bf=20 Cge=2n Cgc=200p Cce=150p Tt=200n$/m);
  const op = runCircuitAnalysis({kind: 'op', netlist: T});
  assert.ok(op.result.nodeVoltages.c < 5, 'still conducts above Vth');
});

test('MOSFET level 3: the body diode has reverse recovery (the overshoot grows with Tt)', () => {
  const net = (tt) => `t\nVS in 0 PULSE(-5 5 2u 1n 1n 4u 10u)\nR1 in d 10\nVG g 0 DC 0\nXM1 d g 0 EEVL_NMOS3 W=20u L=2u Vto=1 Kp=100u Lambda=0 Cgs=1p Cgd=1p Cds=1p Tt=${tt}\n${genericIcSubckt('EEVL_NMOS3')}\n.tran 5n 6u\n.end\n`;
  const peak = (tt) => { const r = runCircuitAnalysis({kind: 'tran', netlist: net(tt)}); assert.ok(r.result.converged, r.result.reason); return Math.max(...r.result.nodeVoltages?.d ?? r.result.signals?.d ?? []); };
  assert.ok(peak('100n') > peak('1p') + 1, 'with a large Tt the node rises above the 5 V source while the stored charge is removed');
});
