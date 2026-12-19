// Shafts (rotational mechanical nets) in the shared auto-layout: never drawn with net labels, always a straight wire between collinear pins
// (a 90-degree turn needs the gearbox with angle = 90). See docs/FAST-SIM.md ("Eixos") and docs/VISUAL-EDITOR.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromJSON, endpointPosition, componentPorts } from '../assets/js/editor/document.js';
import { parseModelText } from '../assets/js/fastsim/text-model.js';
import { parseEvlmModel } from '../assets/js/evlm/fastsim-view.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { createFastsimRegistry } from '../assets/js/fastsim/submodel.js';

const example = parseEvlmModel(readFileSync(new URL('../experiments/fast-sim/examples/synchronous-generators.evlm', import.meta.url), 'utf8')).model;

/** Mechanical (shaft) wires of a diagram and the label components sitting on a mechanical net. */
function shaftReport(diagram, reg) {
  const { state } = fromJSON(diagram, reg), byId = new Map(state.components.map((c) => [c.id, c]));
  const domainOfEnd = (e) => (e.componentId ? componentPorts(reg, byId.get(e.componentId)).find((p) => p.id === e.portId)?.domain : undefined);
  const wires = state.wires.filter((w) => domainOfEnd(w.from) === 'mechanical' || domainOfEnd(w.to) === 'mechanical');
  const bent = wires.filter((w) => {
    const pts = [endpointPosition(state, reg, w.from), ...w.vertices, endpointPosition(state, reg, w.to)];
    return !(pts.every((p) => p.x === pts[0].x) || pts.every((p) => p.y === pts[0].y));
  });
  const labels = state.components.filter((c) => reg.getType(c.type).netLabel && reg.getType(c.type).ports[0].domain === 'mechanical');
  return { wires, bent, labels };
}

test('synchronous-generators: no label on a shaft and every shaft wire is a straight segment', () => {
  const model = structuredClone(example); delete model.layout; delete model.wiring;
  const subs = model.submodels, reg = createFastsimRegistry(subs);
  const r = buildDiagram({ model, subs });
  const rep = shaftReport(r.diagram, reg);
  assert.ok(rep.wires.length >= 2, 'the speed meter, the torque source and the motor shaft are wired');
  assert.deepEqual(rep.labels.map((c) => c.id), []);
  assert.deepEqual(rep.bent.map((w) => w.id), []);
  assert.deepEqual(r.warnings, []);
});

test('the submodel of the example (gen_unit) has no shaft label either', () => {
  const subs = example.submodels, reg = createFastsimRegistry(subs);
  const sub = structuredClone(subs.gen_unit);
  const r = buildDiagram({ model: sub, subs });
  const rep = shaftReport(r.diagram, reg);
  assert.deepEqual(rep.labels.map((c) => c.id), []);
  assert.deepEqual(rep.bent.map((w) => w.id), []);
});

const textModel = (body) => {
  const p = parseModelText(`model t\n  netlist\n${body.map((l) => `    ${l}`).join('\n')}\n  end\nend\n`);
  assert.ok(p.ok, JSON.stringify(p.errors));
  return p.model;
};

test('in line: motor, meter, inertia and torque source, in any order of the netlist: straight shaft, no label', () => {
  for (const order of [false, true]) {
    const lines = [
      'V1   = vdc(p=a, n=0, V=100)',
      'M1   = dc_machine(a=a, b=0, shaft=s1)',
      'SPM  = speed_meter(p=s1, p2=s2, w=wm)',
      'J2   = inertia(p=s2, p2=s3)',
      'TLM  = shaft_torque(p=s3, u=tl)',
      'C1   = constant(y=tl, value=0)',
    ];
    const model = textModel(order ? lines.reverse() : lines), reg = createFastsimRegistry({});
    const r = buildDiagram({ model, subs: {} });
    const rep = shaftReport(r.diagram, reg);
    assert.equal(rep.wires.length, 3);
    assert.deepEqual(rep.labels, []);
    assert.deepEqual(rep.bent, [], `order ${order}`);
    assert.deepEqual(r.warnings, []);
  }
});

test('a 90-degree gearbox turns the shaft: both shafts straight, still no label', () => {
  const model = textModel([
    'V1   = vdc(p=a, n=0, V=100)',
    'M1   = dc_machine(a=a, b=0, shaft=s1)',
    'GB1  = gearbox(p=s1, n=s2, angle=90, ratio=2)',
    'J2   = inertia(p=s2, p2=s3)',
    'TLM  = shaft_torque(p=s3, u=tl)',
    'C1   = constant(y=tl, value=0)',
  ]);
  const reg = createFastsimRegistry({});
  const r = buildDiagram({ model, subs: {} });
  const rep = shaftReport(r.diagram, reg);
  assert.equal(rep.wires.length, 3);
  assert.deepEqual(rep.labels, []);
  assert.deepEqual(rep.bent, []);
});
