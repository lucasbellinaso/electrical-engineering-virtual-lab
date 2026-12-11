// Power converter controller block of EEVL Spice (assets/js/editor/domains/analog-power-controller.js) and its averaged model
// (assets/js/circuits/power-controller-model.js). Checked: ports per kind / compensation / IC pins, the generated netlist and the
// text -> diagram -> text round trip, and the closed-loop behavior of each kind against the hand calculation: regulated output
// Vref·(1 + R1/R2), power balance of the lossless switches, and the PFC line current in phase with the line.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {powerControllerPortIds, powerControllerPortsOf, powerControllerLines, powerControllerName, checkPowerControllerParams}
  from '../assets/js/editor/domains/analog-power-controller.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {isInternalNode} from '../assets/js/circuits/internal-nodes.js';

const reg = createRegistry([analogDomain]);
const P = (componentId, portId) => ({componentId, portId});
const docOf = (state) => fromJSON({format: FORMAT, ...state}, reg);
const deck = (params, nodes, body, tran) => {
  const [x, sub] = powerControllerLines('X1', nodes, params);
  return ['controller', body, x, sub, tran, '.end', ''].join('\n');
};
const tran = (netlist) => { const r = runCircuitAnalysis({kind: 'tran', netlist}); assert.ok(r.result?.converged, r.error?.message ?? r.result?.reason); return r.result; };
const avg = (r, f, from) => { const t = r.time; let s = 0, w = 0; for (let i = 1; i < t.length; i++) if (t[i] > from) { const dt = t[i] - t[i - 1]; s += f(i) * dt; w += dt; } return s / w; };

test('ports per kind, compensation and IC pins; symbol pins on the 10 px grid; parameter checks', () => {
  assert.deepEqual(powerControllerPortIds({}), ['vin', 'sw', 'fb', 'gnd']);
  assert.deepEqual(powerControllerPortIds({kind: 'boost', comp: 'external'}), ['in', 'sw', 'out', 'fb', 'gnd', 'comp']);
  assert.deepEqual(powerControllerPortIds({kind: 'pfc_boost', comp: 'external', aux: 'ic'}),
    ['lin', 'sw', 'out', 'fb', 'vsense', 'gnd', 'comp', 'en', 'ovp', 'vref', 'vcc', 'vreg', 'gate', 'cs', 'zcd']);
  assert.deepEqual(powerControllerPortIds({kind: 'flyback'}), ['in', 'sw', 'out', 'ret', 'aux', 'fb', 'gnd']);
  assert.deepEqual(powerControllerPortIds({kind: 'pfc_flyback', comp: 'external'}), ['lin', 'sw', 'out', 'ret', 'aux', 'fb', 'vsense', 'gnd', 'comp']);
  assert.equal(checkPowerControllerParams({kind: 'flyback', Nps: '0'})?.param, 'Nps');
  for (const params of [{}, {kind: 'boost'}, {kind: 'pfc_boost', aux: 'ic', comp: 'external'}, {kind: 'flyback'}, {kind: 'pfc_flyback', aux: 'ic', comp: 'external'}])
    for (const p of powerControllerPortsOf(params)) assert.ok(p.offset.x % 10 === 0 && p.offset.y % 10 === 0, `${p.id} ${JSON.stringify(p.offset)}`);
  assert.equal(checkPowerControllerParams({kind: 'boost', Ilim: '0'})?.param, 'Ilim');
  assert.equal(checkPowerControllerParams({kind: 'boost', Ilim: '5'}), null);
  assert.match(powerControllerName({}), /^EEVL_PWRCTRL_BUCK_[0-9A-F]{8}$/);
  assert.equal(powerControllerName({Vref: '1.25'}), powerControllerName({}));
  assert.notEqual(powerControllerName({Vref: 0.8}), powerControllerName({}));
});

test('netlist and round trip: one X card, the generated .subckt, `* @block` without defaults; internal nodes hidden', () => {
  for (const params of [{}, {kind: 'boost', comp: 'external', Ilim: 8}, {kind: 'pfc_boost', aux: 'ic', Rs: 0.015}, {kind: 'pfc_flyback', comp: 'external', aux: 'ic', Nps: 3.9736}]) {
    const doc = createDocument({domain: 'analog', registry: reg}), cs = createCommandStack(doc);
    const x = cs.addComponent({type: 'power_controller', position: {x: 300, y: 200}, params});
    const g = cs.addComponent({type: 'ground', position: {x: 40, y: 600}});
    powerControllerPortIds(params).forEach((p, i) => {
      if (p === 'gnd') { cs.addWire({from: P(x, p), to: P(g, 'gnd')}); return; }
      const rl = cs.addComponent({type: 'resistor', position: {x: 600, y: 60 * i}});
      cs.addWire({from: P(x, p), to: P(rl, 'a')}); cs.addWire({from: P(rl, 'b'), to: P(g, 'gnd')});
    });
    const t1 = buildNetlist(doc, {layout: true}).text;
    assert.equal(t1.match(/^\.subckt /gm).length, 1);
    assert.match(t1, /^X1 (?:N\d+ |0 )+EEVL_PWRCTRL_[A-Z_]+_[0-9A-F]{8}$/m);
    const r = parseNetlistText(t1, {registry: reg});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    assert.equal(r.state.components.filter((c) => c.type === 'power_controller').length, 1);
    assert.equal(buildNetlist(docOf(r.state), {layout: true}).text, t1, JSON.stringify(params));
  }
  assert.ok(isInternalNode('x1_eevl_vt') && isInternalNode('x1_eevl_ipk'));
});

test('buck: output Vref·(1 + R1/R2) and the input draws the output power', () => {
  const r = tran(deck({Vref: 0.8}, ['vin', 'sw', 'fb', '0'], 'V1 vin 0 12\nL1 sw out 4.7u\nC1 out 0 47u\nRl out 0 2\nR1 out fb 31.25k\nR2 fb 0 10k', '.tran 10u 5m'));
  const vo = r.nodeVoltages.out.at(-1);
  assert.ok(Math.abs(vo / 3.3 - 1) < 0.01, `v(out) = ${vo}`);
  const pin = -12 * r.branchCurrents.V1.at(-1);
  assert.ok(Math.abs(pin / (vo * vo / 2) - 1) < 0.01, `input ${pin} W, output ${vo * vo / 2} W`);
});

test('boost: output regulated, inductor current = input current, power balance', () => {
  const r = tran(deck({kind: 'boost', Ilim: 8}, ['in', 'sw', 'out', 'fb', '0'], 'V1 in 0 12\nL1 in sw 22u\nC1 out 0 100u\nRl out 0 12\nR1 out fb 18.2k\nR2 fb 0 1k', '.tran 10u 20m'));
  const vo = r.nodeVoltages.out.at(-1), il = r.branchCurrents.L1.at(-1);
  assert.ok(Math.abs(vo / 24 - 1) < 0.01, `v(out) = ${vo}`);
  assert.ok(Math.abs(il / (vo * vo / 12 / 12) - 1) < 0.01, `I(L1) = ${il} A, output ${vo * vo / 12} W`);
  assert.ok(Math.abs(il + r.branchCurrents.V1.at(-1)) < 1e-6);
});

test('PFC boost (critical conduction): regulated output, unity power factor, line current in phase', () => {
  const body = ['V1 pin nin SIN(0 167 600)', 'Rcm nin 0 100Meg', 'D5 pin lin DB', 'D6 0 nin DB', 'D7 0 pin DB', 'D8 nin lin DB', 'C6 lin 0 0.1u',
    'R3 lin vs 1Meg', 'L1 lin sw 450u', 'C5 out 0 10u', 'Rload out 0 2k', 'R6 out fb 3Meg', 'R5 fb 0 9.53k', 'R2 vc vcz 4.7k', 'C2 vcz 0 470n', 'C7 vc 0 68n',
    '.model DB D(Is=90p Rs=40m Cjo=30p N=1.4 TT=5u)'].join('\n');
  const r = tran(deck({kind: 'pfc_boost', comp: 'external', gm: 170e-6, Rea: 1.06e6, Rs: 0.015}, ['lin', 'sw', 'out', 'fb', 'vs', '0', 'vc'], body, '.tran 33u 120m 80m'));
  const from = r.time.at(-1) - 10 / 600, line = (i) => r.nodeVoltages.pin[i] - r.nodeVoltages.nin[i], il = r.branchCurrents.V1;
  const p = avg(r, (i) => -line(i) * il[i], from), vrms = Math.sqrt(avg(r, (i) => line(i) ** 2, from)), irms = Math.sqrt(avg(r, (i) => il[i] ** 2, from));
  const vo = avg(r, (i) => r.nodeVoltages.out[i], from);
  assert.ok(Math.abs(vo / (1.25 * (1 + 3e6 / 9.53e3)) - 1) < 0.01, `average output ${vo} V`);
  assert.ok(p / (vrms * irms) > 0.99, `power factor ${p / (vrms * irms)}`);
  assert.ok(p > vo * vo / 2000 && vo * vo / 2000 / p > 0.97, `input ${p} W, output ${vo * vo / 2000} W`);
  assert.ok(Math.max(...r.branchCurrents.L1) > 0.8, 'the inductor carries the averaged current');
});

test('flyback: output regulated through the auxiliary winding plateau, d/(1 - d) = Nps·(Vout + Vfo)/Vin, power balance', () => {
  // primary-side regulation: AUX = Naux·(Vout + Vfo) = 1.25·(1 + 18.2k/1k) V, so Vout = 24 − 0.5 V
  const r = tran(deck({kind: 'flyback', Ilim: 8}, ['in', 'sw', 'out', '0', 'aux', 'fb', '0'], 'V1 in 0 48\nL1 in sw 100u\nC1 out 0 200u\nRl out 0 12\nR1 aux fb 18.2k\nR2 fb 0 1k', '.tran 10u 20m'));
  const vo = r.nodeVoltages.out.at(-1), d = r.nodeVoltages.x1_eevl_d.at(-1), iin = -r.branchCurrents.V1.at(-1), il = r.branchCurrents.L1.at(-1);
  assert.ok(Math.abs(vo / 23.5 - 1) < 0.005, `v(out) = ${vo}`);
  assert.ok(Math.abs(r.nodeVoltages.aux.at(-1) - (vo + 0.5)) < 5e-3, 'AUX = Naux·(Vout + Vfo), less the divider current through 1 Ω');
  assert.ok(Math.abs(d / (1 - d) / (4 * (vo + 0.5) / 48) - 1) < 5e-3, `duty ${d}`);   // within the 0.1 Ω current-measuring drop
  assert.ok(Math.abs(iin / (d * il) - 1) < 1e-3, 'the input supplies the magnetizing current only while the switch is on');
  const pout = vo * vo / 12, loss = vo / 12 * 0.5;
  assert.ok(Math.abs(48 * iin / (pout + loss) - 1) < 2e-3, `input ${48 * iin} W, output ${pout} W + diode ${loss} W`);
});

test('PFC flyback (critical conduction): isolated output regulated from AUX, high power factor', () => {
  const body = ['V1 pin nin SIN(0 167 600)', 'Rcm nin 0 100Meg', 'D5 pin lin DB', 'D6 0 nin DB', 'D7 0 pin DB', 'D8 nin lin DB', 'C6 lin 0 0.22u',
    'R3 lin vs 1Meg', 'L1 lin sw 300u', 'C5 out sret 200u', 'Rload out sret 12', 'Rret sret 0 1Meg', 'R6 aux fb 100k', 'R5 fb 0 5.49k', 'C7 vc 0 0.22u',
    '.model DB D(Is=90p Rs=40m Cjo=30p N=1.4 TT=5u)'].join('\n');
  const r = tran(deck({kind: 'pfc_flyback', comp: 'external', Rs: 0.03, Nps: 3.9736}, ['lin', 'sw', 'out', 'sret', 'aux', 'fb', 'vs', '0', 'vc'], body, '.tran 20u 60m 30m'));
  const from = r.time.at(-1) - 6 / 600, line = (i) => r.nodeVoltages.pin[i] - r.nodeVoltages.nin[i], il = r.branchCurrents.V1;
  const p = avg(r, (i) => -line(i) * il[i], from), vrms = Math.sqrt(avg(r, (i) => line(i) ** 2, from)), irms = Math.sqrt(avg(r, (i) => il[i] ** 2, from));
  const vo = avg(r, (i) => r.nodeVoltages.out[i] - r.nodeVoltages.sret[i], from), target = 1.25 * (1 + 100 / 5.49) - 0.5;
  assert.ok(Math.abs(vo / target - 1) < 0.01, `average output ${vo} V, target ${target} V`);
  assert.ok(p / (vrms * irms) > 0.95, `power factor ${p / (vrms * irms)}`);
  assert.ok(p > vo * vo / 12 && vo * vo / 12 / p > 0.95, `input ${p} W, output ${vo * vo / 12} W`);
});
