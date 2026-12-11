import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist, getDescriptor, descriptorPortsOf} from '../assets/js/editor/domains/analog.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const ids = (c, params) => descriptorPortsOf(getDescriptor(c), params).map((p) => p.id);

test('switch: ports follow the control form (two inputs, one pin, written signal)', () => {
  assert.deepEqual(ids('switch', {}), ['p', 'n', 'cp', 'cn']);
  assert.deepEqual(ids('switch', {control: 'two'}), ['p', 'n', 'cp', 'cn']);
  assert.deepEqual(ids('switch', {control: 'pin'}), ['p', 'n', 'cp']);
  assert.deepEqual(ids('switch', {control: 'name', signal: 'vc'}), ['p', 'n']);
  assert.equal(getDescriptor('switch').name, 'Switch');
});

const TXT = (kind, ctl) => `t\nV1 a 0 DC 5\nV2 c 0 DC 3\nR1 a 0 1k\nS1 a b ${ctl} 0 s1_m\nR2 b 0 1k\n.model s1_m SW(VT=2.5 VH=0 RON=1 ROFF=1e6)\n${kind}.end\n`;

test('one control input: pin and written signal come back from the netlist text and produce the same card', () => {
  const registry = createRegistry([analogDomain]);
  for (const [kind, ctl, control] of [['* @kind S1 switch control=pin\n', 'c', 'pin'], ['* @kind S1 switch control=name signal=c\n', 'c', 'name']]) {
    const r = parseNetlistText(TXT(kind, ctl));
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const sw = r.state.components.find((c) => c.type === 'switch');
    assert.equal(sw.params.control, control);
    if (control === 'name') assert.equal(sw.params.signal, 'c');
    const doc = fromJSON({format: FORMAT, ...r.state}, registry);
    if (control === 'name') {   // the written signal is the name of a net label on the control source's net
      const st = createCommandStack(doc), v2 = doc.state.components.find((c) => c.id === 'V2'), at = doc.ports('V2')[0].position;
      const lab = st.addComponent({type: 'netlabel', position: {x: at.x + 60, y: at.y - 60}, params: {name: 'c'}});
      st.addWire({from: {componentId: 'V2', portId: doc.ports('V2')[0].id}, to: {componentId: lab, portId: 'p'}, vertices: []});
    }
    const out = buildNetlist(doc, {layout: true}).text;
    assert.ok(/^S1 \S+ \S+ c 0 s1_m$/m.test(out) || /^S1 \S+ \S+ \S+ 0 S1_m$/mi.test(out), out);
    assert.match(out, new RegExp(`@kind S1 switch control=${control}`));
    const v = runCircuitAnalysis({kind: 'op', netlist: out}).result.nodeVoltages;
    assert.ok(Object.values(v).some((x) => Math.abs(x - 5 * 1000 / 1001) < 1e-3), `switch on: ${JSON.stringify(v)}`);   // V(c) = 3 V > VT: closed
  }
});

test('a switch with two inputs (default) keeps the old card and needs no @kind', () => {
  const r = parseNetlistText(TXT('', 'c').replace('S1 a b c 0', 'S1 a b c d').replace('V2 c 0 DC 3', 'V2 c 0 DC 3\nR3 d 0 1k'));
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const sw = r.state.components.find((c) => c.type === 'switch');
  assert.ok(sw.params.control === undefined || sw.params.control === 'two');
  const out = buildNetlist(fromJSON({format: FORMAT, ...r.state}, createRegistry([analogDomain])), {layout: true}).text;
  assert.ok(!/@kind S1 switch/.test(out));
});

test('the written signal must exist in the circuit', () => {
  const r = parseNetlistText(TXT('* @kind S1 switch control=name signal=c\n', 'c'));
  const st = structuredClone(r.state); st.components.find((c) => c.type === 'switch').params.signal = 'nope';
  assert.throws(() => buildNetlist(fromJSON({format: FORMAT, ...st}, createRegistry([analogDomain]))), (e) => e.code === 'unknown-signal');
});
