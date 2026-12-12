import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist, getDescriptor, validateParams} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const TXT = (vg) => `t\nV1 vcc 0 DC 100\nVG g 0 DC ${vg}\nR1 vcc c 10\nXZ1 c g 0 EEVL_IGBT Vth=5 Kp=1 Bf=20\n* @kind Z1 igbt\n.end\n`;

test('IGBT do Spice: componente de 3 pinos, volta pelo texto e conduz acima de Vth', () => {
  const d = getDescriptor('igbt');
  assert.deepEqual(d.ports.map((p) => p.id), ['c', 'g', 'e']);
  assert.ok(validateParams('igbt', {vth: 4, kp: 2, bf: 30}).ok);
  const registry = createRegistry([analogDomain]);
  const r = parseNetlistText(TXT(12));
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const z = r.state.components.find((c) => c.type === 'igbt');
  assert.equal(z.id, 'Z1'); assert.equal(z.params.vth, 5);
  assert.ok(!r.state.components.some((c) => c.type === 'npn_bipolar_transistor' || c.type === 'pnp_bipolar_transistor'), 'não é achatado');
  const out = buildNetlist(fromJSON({format: FORMAT, ...r.state}, registry), {layout: true}).text;
  assert.match(out, /^XZ1 \S+ \S+ \S+ EEVL_IGBT Vth=5 Kp=1 Bf=20/m);
  assert.match(out, /@kind Z1 igbt/);
  const again = parseNetlistText(out);
  assert.ok(again.ok, JSON.stringify(again.diagnostics));
  assert.equal(buildNetlist(fromJSON({format: FORMAT, ...again.state}, registry), {layout: true}).text, out, 'ponto fixo');
  const vc = (vg) => {
    const p = parseNetlistText(TXT(vg));
    const net = buildNetlist(fromJSON({format: FORMAT, ...p.state}, registry)).text;
    const collector = net.match(/^R1 \S+ (\S+) 10$/m)[1].toLowerCase();   // nó do coletor: o outro terminal de R1
    return runCircuitAnalysis({kind: 'op', netlist: net}).result.nodeVoltages[collector];
  };
  assert.ok(vc(0) > 99, 'desligado: coletor perto de 100 V');
  assert.ok(vc(12) < 5, 'ligado: coletor cai para poucos volts');
});
