// Branch points of the wires (assets/js/editor/wire-junctions.js): a wire that leaves a pin together with another and parts from it later
// gets its dot where they part; no wire end or dot sits on the middle of a wire it is not joined to. Runs over every Spice and FastSim example.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExample, parseEvlmModel } from './helpers/fastsim-examples.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { createRegistry, fromJSON, computeNets, endpointPosition } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText } from '../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { branchReport, splitSharedRuns } from '../assets/js/editor/wire-junctions.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';

const spiceReg = createRegistry([analogDomain]);
const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
const bends = (state, reg) => state.wires.reduce((n, w) => n + Math.max(0, [endpointPosition(state, reg, w.from), ...w.vertices, endpointPosition(state, reg, w.to)].length - 2), 0);
const fastCases = () => readdirSync(dir, {withFileTypes: true}).filter(e => e.isFile()).map(e => e.name).map((f) => {
  const model = parseExample(f).model, subs = model.submodels ?? {}, reg = createFastSimRegistry(subs);
  delete model.layout; delete model.wiring;
  return { name: f, reg, state: fromJSON(buildDiagram({ model, subs }).diagram, reg).state };
});

// Wire ends that still land on the middle of another net's wire (a pin or corner on a line that is not joined to it), per example: a ceiling
// that only goes down. They come from components placed on a line of another net, which the router can only go around when there is room.
const TOUCH_CEILING = { 'lab-bjt-pnp': 1, 'lab-fet-mosfet': 1, 'logic-d-flipflop': 4, 'anti-windup.evlm': 2, 'inverter-motor.json': 6, 'pendulum-observer.evlm': 1, 'inverter-pll-pq.evlm': 1 };
// synchronous-generators.evlm: 0 (with the electrical pins of the unit symbol on the right, the straight shafts no longer leave a stub on a label pin)
// Wires of one pin that still run together (collinear) because the point where they part is on a third wire: lab-bjt-emitter (collector wire
// crossing the base wire at the pin's lead).
const OVERLAP_CEILING = { 'lab-bjt-emitter': 1 };

test('two wires that leave a pin together get a junction where they part, and keep the connectivity', () => {
  // use the latch example, whose stored layout had exactly this case, through the splitter
  const latch = parseNetlistText(EXAMPLES.find((e) => e.id === 'logic-sr-latch').text);
  const before = branchReport(latch.state, spiceReg);
  assert.deepEqual(before.overlaps, []); assert.deepEqual(before.strayDots, []);
  const raw = JSON.parse(JSON.stringify(latch.state));
  // undo the fix by merging: the original text had W7 E2.out->LBL1 along 440..520 and W9 E2.out -> ... along 440..460
  const w7 = raw.wires.find((w) => w.id === 'W7'), w13 = raw.wires.find((w) => w.id === 'W13'), w9 = raw.wires.find((w) => w.id === 'W9');
  assert.ok(w7 && w13 && w9);
  raw.wires = raw.wires.filter((w) => w.id !== 'W13').map((w) => (w.id === 'W7' ? { ...w, from: { componentId: 'E2', portId: 'out' }, vertices: [] } : w.id === 'W9' ? { ...w, from: { componentId: 'E2', portId: 'out' }, vertices: [{ x: 460, y: -100 }, { x: 460, y: -30 }, ...w9.vertices.slice(2)] } : w));
  raw.junctions = raw.junctions.filter((j) => j.id !== 'J1');
  const overlapped = branchReport(raw, spiceReg);
  assert.equal(overlapped.overlaps.length, 1, 'the two wires of E2.out overlap before the split');
  assert.equal(overlapped.strayDots.length, 1);
  const { state, split } = splitSharedRuns(raw, spiceReg);
  assert.equal(split, 1);
  const j = state.junctions.find((x) => !raw.junctions.some((y) => y.id === x.id));
  assert.deepEqual(j.position, { x: 460, y: -100 }, 'the junction sits where the wires part, not on the pin');
  assert.deepEqual(branchReport(state, spiceReg).overlaps, []);
  const nets = (s) => computeNets(s, spiceReg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`).sort().join()).sort();
  assert.deepEqual(nets(state), nets(raw), 'same nets');
});

test('Spice examples: no wires running together from one pin, no dot off its branch, touches under the ceiling', () => {
  for (const ex of EXAMPLES) {
    const { state } = parseNetlistText(ex.text);
    const b = branchReport(state, spiceReg);
    assert.ok(b.overlaps.length <= (OVERLAP_CEILING[ex.id] ?? 0), `${ex.id}: wires running together ${JSON.stringify(b.overlaps)}`);
    assert.ok(b.strayDots.length <= (OVERLAP_CEILING[ex.id] ?? 0), `${ex.id}: dots at ${JSON.stringify(b.strayDots)}`);
    assert.ok(b.touches.length <= (TOUCH_CEILING[ex.id] ?? 0), `${ex.id}: wire ends on the middle of a wire ${JSON.stringify(b.touches)}`);
  }
});

test('FastSim examples (rebuilt from their netlists): the same checks', () => {
  for (const c of fastCases()) {
    const b = branchReport(c.state, c.reg);
    assert.deepEqual(b.overlaps, [], c.name); assert.deepEqual(b.strayDots, [], c.name);
    assert.ok(b.touches.length <= (TOUCH_CEILING[c.name] ?? 0), `${c.name}: ${JSON.stringify(b.touches)}`);
  }
});

test('stored FastSim diagrams keep dots on real branch points', () => {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const raw = JSON.parse(readFileSync(new URL(f, dir), 'utf8')), subs = raw.submodels ?? {}, reg = createFastSimRegistry(subs);
    if (!raw.diagram) continue;
    const b = branchReport(fromJSON(raw.diagram, reg).state, reg);
    assert.deepEqual(b.overlaps, [], f); assert.deepEqual(b.strayDots, [], f); assert.deepEqual(b.touches, [], f);
  }
});

test('auto-layout bends: regression ceiling over the Spice and FastSim examples (was 249 and 101; the clearance pass of wire-clearance.js adds a few bends to take wires off pins)', () => {
  let spice = 0, fast = 0;
  for (const ex of EXAMPLES) spice += bends(parseNetlistText(ex.text).state, spiceReg);
  for (const c of fastCases()) {
    const count = bends(c.state, c.reg);
    if (c.name === 'dab-battery.json') assert.ok(count <= 39, 'DAB bends ' + count);
    else if (c.name === 'rectifier-12-pulse-scr.json') assert.ok(count <= 40, 'SCR bridge bends ' + count);
    else if (c.name === 'synchronous-generators.evlm') assert.ok(count <= 65, 'synchronous generators bends ' + count);   // 110 blocks and three submodel instances; auto-layout of the bare netlist (the unit symbol has the electrical pins on the right; 65 with the straight shafts, 59 before them)
    else if (c.name === 'pv-generator.evlm') assert.ok(count <= 9, 'PV generator bends ' + count);   // 14 elements with probes and a power product; auto-layout of the bare netlist
    else if (c.name === 'pv-boost-mrac.evlm') assert.ok(count <= 38, 'PV boost bends ' + count);   // two converters, switched and averaged, with their sources and energy measurement (24 with the switched ones only); auto-layout of the bare netlist (the stored drawing is hand arranged)
    else if (c.name === 'inverter-pll-pq.evlm') assert.ok(count <= 36, 'inverter PLL example bends ' + count);   // PLL and P/Q control as submodels plus the region; auto-layout of the bare netlist (a hand arranged drawing is a later cleanup)
    else if (c.name === 'ieee30-gd-faltas.evlm') assert.ok(count <= 70, 'IEEE 30 bus bends ' + count);   // 92 parts, 30 buses; auto-layout of the bare netlist (the stored drawing is arranged by the generator)
    else if (c.name === 'distribution-feeder.evlm') assert.ok(count <= 25, 'distribution feeder bends ' + count);   // single-line feeder of 20 parts; auto-layout of the bare netlist (the stored drawing is hand arranged)
    else if (c.name.startsWith('maquina-rede-falta-')) assert.ok(count <= (c.name.endsWith('emt.evlm') ? 12 : 6), c.name + ' bends ' + count);   // two sibling EMT/RMS examples (the EMT one with its measurement chain of 8 blocks); auto-layout of the bare netlist measured 10 and 4 (the stored drawing is hand arranged)
    else if (c.name === 'voltage-regulator.evlm') assert.ok(count <= 12, 'voltage regulator bends ' + count);   // single-line drawing of 8 parts; idem
    else if (c.name === 'swer-line.evlm') assert.ok(count <= 26, 'SWER line bends ' + count);   // single-line drawing of 19 parts; idem
    else fast += count; // Keep the original examples' combined ceiling unchanged.
  }
  console.log('  [bends]', JSON.stringify({ spice, fast }));
  assert.ok(spice <= 125, `spice ${spice}`);
  assert.ok(fast <= 116, `fast ${fast}`);   // 106 + 10 of the three nlss-* examples (auto-layout, no stored layout)
});
