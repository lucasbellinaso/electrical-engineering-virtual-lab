// Legibility of the automatic layouts (assets/js/editor/wire-quality.js) over every Spice and FastSim example: no wire through the body of a
// component or along its plates, no U-turns, no avoidable crossings, no pin lying on the wire of another net. Per-example ceilings only go down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExample, EXAMPLES_DIR } from './helpers/fastsim-examples.mjs';
import { readdirSync } from 'node:fs';
import { fromJSON, endpointPosition, deepFreeze } from '../assets/js/editor/document.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { analyzeWires, hasUTurn, segmentInRect, crossPoint, wireQualityScore } from '../assets/js/editor/wire-quality.js';
import { boxOf } from '../assets/js/editor/auto-layout.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { mergeTextIntoModel } from '../assets/js/fastsim/text-model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { createFastSimRegistry, getSubSpec } from '../assets/js/fastsim/submodel.js';

import { branchReport } from '../assets/js/editor/wire-junctions.js';
import { bareContacts } from './helpers/editor-wire-hops.mjs';
import { spice, spiceReport, counts, REQUIRED } from './helpers/editor-wire-quality-metrics.mjs';

// Read-only fixtures for the same parser options. The purity regression below still gets a fresh input.
const spiceStates = new Map();
function spiceState(id) {
  if (!spiceStates.has(id)) spiceStates.set(id, deepFreeze(spice(id)));
  return spiceStates.get(id);
}
// Totals over the Spice examples before this work (same metrics, the layout of PR #352, measured on the commit before the adaptive spacing): the reference of the "before / after" line printed below.
const BEFORE = { throughBody: 10, uTurns: 9, crossings: 5, crossingsNearPin: 3, pinsOnWire: 3, overlaps: 2, bends: 67, length: 10500 };
// Ceilings of the SOFT measures per Spice example (a missing field is 0): they only go down.
const SPICE_SOFT_CEILING = {
  'lab-bjt-pnp': { uTurns: 1 },
  'lab-fet-mosfet': { uTurns: 2, crossings: 1 },
  'logic-sr-latch': { uTurns: 2, crossings: 1 },   // hand-drawn layout (stored)
};
// FastSim examples rebuilt from their netlists (GridRouter, not touched by this work): ceilings at the values measured now (the required criteria are not met yet there).
const FAST_CEILING = {
  'widgets-xy.evlm': { crossings: 1, crossingsNearPin: 1 },   // automatic rebuild only; the stored drawing is hand arranged (checked below)
  'inverter-pll-pq.evlm': { throughBody: 7, uTurns: 3, crossings: 1, crossingsNearPin: 1, pinsOnWire: 1 },   // automatic rebuild only (PLL and P/Q control in submodels); the stored drawing is hand arranged and checked in the browser
  'dab-battery.json': { throughBody: 2, uTurns: 2, crossings: 1 }, // rebuild only, stored diagram verified by generator
  'anti-windup.evlm': { throughBody: 2, uTurns: 2, crossings: 1, crossingsNearPin: 1 }, 'buck-submodel.json': { throughBody: 1, uTurns: 2 },
  'inverter-motor.json': { throughBody: 4, uTurns: 5, crossings: 7, crossingsNearPin: 4 },
  'inverter-motor-live.json': { throughBody: 4, uTurns: 5, crossings: 7, crossingsNearPin: 4 },   // the same drawing as inverter-motor.json with an XY control and a speed display in place of the ramp and the torque step
  'pv-generator-live.evlm': { uTurns: 1 },   // automatic rebuild of the bare netlist (two sliders and the instruments around the module)
  'buck-live.evlm': { uTurns: 1 },   // automatic rebuild of the bare netlist (knob, switch and instruments around a buck); the stored layout is the editor's
  'hvdc-elo-emt.evlm': { uTurns: 1 }, 'hvdc-elo-fluxo.evlm': { throughBody: 4, uTurns: 3 },   // the native station has symbol pins off the grid; stored drawing checked by tests/sep-drawing-rules.test.mjs
    // point-to-point HVDC link (two VSC stations from the library and a DC line); automatic rebuild only, the stored single-line drawing has no U-turn
  'pv-generator.evlm': { uTurns: 1 },   // automatic rebuild only; the stored layout of the example is hand arranged
  'pv-boost-mrac.evlm': { throughBody: 6, uTurns: 1, crossings: 5, crossingsNearPin: 4 },   // automatic rebuild only, measured again when the averaged converters and the energy measurement came in (twice the blocks); the stored drawing, hand arranged, has none of these (test below)
  'rectifier-12-pulse.json': { throughBody: 3, uTurns: 2 },   // measured when added (12 diodes, three-winding transformer, GridRouter)
  'rectifier-12-pulse-scr.json': { throughBody: 6, uTurns: 6, crossings: 1 }, // automatic rebuild only, without stored gate labels
  'pendulum-observer.evlm': { throughBody: 3, uTurns: 1, crossings: 1, crossingsNearPin: 1, overlaps: 1 }, 'rl-pi.evlm': { uTurns: 2 },
  'maquina-rede-falta-emt.evlm': { uTurns: 2, crossings: 3, crossingsNearPin: 3, throughBody: 1 }, 'maquina-rede-falta-rms.evlm': { uTurns: 1, crossings: 2, crossingsNearPin: 2 },   // sibling EMT/RMS examples; automatic rebuild only, the stored single-line drawing is hand arranged
  'motor-afundamento-emt.evlm': { uTurns: 2 }, 'motor-afundamento-rms.evlm': { uTurns: 1 },   // sibling EMT/RMS motor examples; automatic rebuild only, the stored single-line drawing is hand arranged
  'ieee30-gd-faltas.evlm': { throughBody: 2, uTurns: 7, crossings: 5, crossingsNearPin: 4 },   // 92 parts; automatic rebuild only (the stored drawing is arranged by scripts/lib/ieee30-example.mjs)
  'distribution-feeder.evlm': { uTurns: 4 },   // automatic rebuild only; the stored single-line drawing is hand arranged (checked below)
  'voltage-regulator.evlm': { uTurns: 1 },   // idem
  'swer-line.evlm': { uTurns: 4, crossings: 1 },   // idem
  // auto-layout of the bare netlist (110 blocks, three submodel instances); this test ignores `layout`/`wires`, so the ceiling is the automatic result with the unit symbol of the example (electrical pins on the right), measured with the straight shafts of the auto-layout (no net labels on mechanical nets): 5/4/6/6/0/0, was 9/9/9/9/1/3 with the default pin sides. The hand-arranged stored drawing is checked below.
  'synchronous-generators.evlm': { throughBody: 5, uTurns: 4, crossings: 6, crossingsNearPin: 6 },
};

// Rebuilt examples are created once, lazily, in this process only. fromJSON returns a deeply frozen state.
// Capture the symbol bodies immediately: getSubSpec uses a global per-type registry that subsequent examples can overwrite.
let rebuiltCases;
function fastCases() {
  return rebuiltCases ??= readdirSync(EXAMPLES_DIR, {withFileTypes: true}).filter(e => e.isFile()).map(e => e.name).map(name => {
    const model = parseExample(name).model, subs = model.submodels ?? {}, reg = createFastSimRegistry(subs);
    delete model.layout; delete model.wiring;
    const state = fromJSON(buildDiagram({ model, subs }).diagram, reg).state;
    const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return { W: s.W, H: s.H }; };
    const bodies = new Map(state.components.map(c => {
      const b = boxOf(c, sizeOf(c));
      return [c.id, { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }];
    }));
    return { name, state, reg, bodyOf: c => bodies.get(c.id) };
  });
}
const bends = (state, reg) => state.wires.reduce((n, w) => n + Math.max(0, [endpointPosition(state, reg, w.from), ...w.vertices, endpointPosition(state, reg, w.to)].length - 2), 0);
// Wire ends resting on unrelated wires: same per-example ceilings as the original junction regression.
// synchronous-generators.evlm: 0 (the straight shafts no longer leave a stub on a label pin).
const TOUCH_CEILING = { 'anti-windup.evlm': 2, 'inverter-motor.json': 6, 'inverter-motor-live.json': 6, 'pendulum-observer.evlm': 1, 'inverter-pll-pq.evlm': 1 };

test('metrics: U-turns, segments through a rect, proper crossings', () => {
  assert.ok(hasUTurn([{ x: 0, y: 0 }, { x: -10, y: 0 }, { x: -10, y: 50 }, { x: 0, y: 50 }]));
  assert.ok(!hasUTurn([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 50 }, { x: 40, y: 50 }]));   // a Z step is fine
  const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
  assert.ok(segmentInRect({ x: -5, y: 5 }, { x: 15, y: 5 }, r)); assert.ok(!segmentInRect({ x: -5, y: 10 }, { x: 15, y: 10 }, r)); assert.ok(!segmentInRect({ x: -5, y: 5 }, { x: 0, y: 5 }, r));
  assert.deepEqual(crossPoint({ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }), { x: 5, y: 5 });
  assert.equal(crossPoint({ x: 0, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }), null);   // meeting at an end is not a crossing
});

test('Spice examples: the required criteria hold with no tolerance, the soft measures stay under their ceilings and better than before in total', () => {
  const total = { throughBody: 0, uTurns: 0, crossings: 0, crossingsNearPin: 0, pinsOnWire: 0, overlaps: 0, bends: 0, length: 0 };
  for (const ex of EXAMPLES) {
    const a = spiceReport(spiceState(ex.id)), c = counts(a);
    for (const k of Object.keys(total)) total[k] += c[k];
    for (const k of REQUIRED) assert.equal(c[k], 0, `${ex.id}: required criterion ${k} = ${c[k]}`);
    assert.equal(a.bodyOverlaps.length, 0, `${ex.id}: bodies overlap`);
    const ceil = SPICE_SOFT_CEILING[ex.id] ?? {};
    for (const k of ['uTurns', 'crossings']) assert.ok(c[k] <= (ceil[k] ?? 0), `${ex.id}: ${k} = ${c[k]} (ceiling ${ceil[k] ?? 0})`);
  }
  console.log('  [wire quality] Spice examples, before -> after:', Object.keys(total).map((k) => `${k} ${BEFORE[k]} -> ${total[k]}`).join(', '));
  for (const k of ['throughBody', 'uTurns', 'crossingsNearPin', 'pinsOnWire', 'overlaps', 'bends']) assert.ok(total[k] < BEFORE[k], `${k}: ${total[k]} is not below ${BEFORE[k]}`);
  assert.ok(total.length <= BEFORE.length * 1.25, `length ${total.length}: the wider spacing may cost at most 25% of wire`);   // the price of the clearances: the D flip-flop is spaced further apart
});

test('the stored layout of logic-d-flipflop is clean: nothing through a body, no U-turn, no crossing, no pin on a wire', () => {
  const a = spiceReport(spiceState('logic-d-flipflop'));
  assert.deepEqual([a.throughBody, a.uTurns, a.crossings, a.crossingsNearPin, a.pinsOnWire, a.overlaps, a.bodyOverlaps].map((l) => l.length), [0, 0, 0, 0, 0, 0, 0]);
});

test('lab-fet-depletion (the example of the report): no wire through or along the capacitor, no U, no crossing, no pin on a wire', () => {
  const a = spiceReport(spiceState('lab-fet-depletion'));
  assert.deepEqual([a.throughBody, a.uTurns, a.crossings, a.pinsOnWire, a.overlaps, a.bodyOverlaps].map((l) => l.length), [0, 0, 0, 0, 0, 0]);
});

test('lab-bjt-pnp (ground next to the crossing): no pin on another net wire, no crossing, no overlap', () => {
  const a = spiceReport(spiceState('lab-bjt-pnp'));
  assert.deepEqual([a.pinsOnWire, a.crossings, a.crossingsNearPin, a.overlaps].map((l) => l.length), [0, 0, 0, 0]);
});

test('every example keeps the same circuit: the score function is a pure measure (no state change)', () => {
  const state = spice('lab-fet-depletion'), before = JSON.stringify(state);
  wireQualityScore(spiceReport(state));
  assert.equal(JSON.stringify(state), before);
});

test('FastSim examples (rebuilt from their netlists): legibility ceilings', () => {
  for (const {name: f, state, reg, bodyOf} of fastCases()) {
    const c = counts(analyzeWires(state, reg, { bodyOf }));
    const ceil = FAST_CEILING[f] ?? {};
    for (const k of ['throughBody', 'uTurns', 'crossings', 'crossingsNearPin', 'pinsOnWire', 'overlaps']) assert.ok(c[k] <= (ceil[k] ?? 0), `${f}: ${k} = ${c[k]} (ceiling ${ceil[k] ?? 0})`);
  }
});

test('FastSim examples: every contact of wires of different nets is drawn with a hop', () => {
  for (const c of fastCases()) assert.deepEqual(bareContacts(c.state, c.reg), [], c.name);
});

test('FastSim examples (rebuilt from their netlists): no overlaps or stray dots, touches under the ceiling', () => {
  for (const c of fastCases()) {
    const b = branchReport(c.state, c.reg);
    assert.deepEqual(b.overlaps, [], c.name); assert.deepEqual(b.strayDots, [], c.name);
    assert.ok(b.touches.length <= (TOUCH_CEILING[c.name] ?? 0), `${c.name}: ${JSON.stringify(b.touches)}`);
  }
});

test('FastSim clearance rule: a wire keeps a grid step from the pins it does not end at', () => {
  let total = 0;
  // synchronous-generators.evlm: shafts are drawn straight (no net labels, collinear pins), and the crowded pins of the three submodel instances leave one stub on a label pin (docs/FAST-SIM.md)
  const FAST_TOLERANCE = { 'synchronous-generators.evlm': 1, 'inverter-pll-pq.evlm': 1 };   // inverter-pll-pq: automatic rebuild only; the stored drawing is hand arranged
  for (const c of fastCases()) total += Math.max(0, analyzeWires(c.state, c.reg, {}).pinsOnWire.length - (FAST_TOLERANCE[c.name] ?? 0));
  assert.equal(total, 0, `${total} pins on a wire`);
});

test('FastSim auto-layout bends: regression ceilings (was 101; the clearance pass adds a few bends to take wires off pins)', () => {
  let fast = 0;
  for (const c of fastCases()) {
    const count = bends(c.state, c.reg);
    if (c.name === 'dab-battery.json') assert.ok(count <= 39, 'DAB bends ' + count);
    else if (c.name === 'rectifier-12-pulse-scr.json') assert.ok(count <= 40, 'SCR bridge bends ' + count);
    else if (c.name === 'synchronous-generators.evlm') assert.ok(count <= 65, 'synchronous generators bends ' + count);   // 110 blocks and three submodel instances; auto-layout of the bare netlist (the unit symbol has the electrical pins on the right; 65 with the straight shafts, 59 before them)
    else if (c.name === 'inverter-motor-live.json') assert.ok(count <= 50, 'live inverter bends ' + count);   // inverter-motor.json plus the XY control and the speed instruments
    else if (c.name === 'buck-live.evlm') assert.ok(count <= 14, 'live buck bends ' + count);   // 19 parts with knob, switch and instruments; auto-layout of the bare netlist
    else if (c.name === 'pv-generator-live.evlm') assert.ok(count <= 10, 'live PV generator bends ' + count);   // PV generator with two sliders and displays; auto-layout of the bare netlist
    else if (c.name === 'pv-generator.evlm') assert.ok(count <= 9, 'PV generator bends ' + count);   // 14 elements with probes and a power product; auto-layout of the bare netlist
    else if (c.name === 'pv-boost-mrac.evlm') assert.ok(count <= 38, 'PV boost bends ' + count);   // two converters, switched and averaged, with their sources and energy measurement (24 with the switched ones only); auto-layout of the bare netlist (the stored drawing is hand arranged)
    else if (c.name === 'inverter-pll-pq.evlm') assert.ok(count <= 36, 'inverter PLL example bends ' + count);   // PLL and P/Q control as submodels plus the region; auto-layout of the bare netlist (a hand arranged drawing is a later cleanup)
    else if (c.name === 'ieee30-gd-faltas.evlm') assert.ok(count <= 70, 'IEEE 30 bus bends ' + count);   // 92 parts, 30 buses; auto-layout of the bare netlist (the stored drawing is arranged by the generator)
    else if (c.name === 'widgets-xy.evlm') assert.ok(count <= 26, c.name + ' bends ' + count);   // widgets around an alpha-beta transform (25 parts); auto-layout of the bare netlist
    else if (c.name.startsWith('hvdc-elo-')) assert.ok(count <= (c.name.endsWith('emt.evlm') ? 6 : 16), c.name + ' bends ' + count);   // sibling HVDC link examples (five parts and two grounds); auto-layout of the bare netlist
    else if (c.name === 'distribution-feeder.evlm') assert.ok(count <= 25, 'distribution feeder bends ' + count);   // single-line feeder of 20 parts; auto-layout of the bare netlist (the stored drawing is hand arranged)
    else if (c.name.startsWith('maquina-rede-falta-')) assert.ok(count <= (c.name.endsWith('emt.evlm') ? 12 : 6), c.name + ' bends ' + count);   // two sibling EMT/RMS examples (the EMT one with its measurement chain of 8 blocks); auto-layout of the bare netlist measured 10 and 4 (the stored drawing is hand arranged)
    else if (c.name.startsWith('motor-afundamento-')) assert.ok(count <= (c.name.endsWith('emt.evlm') ? 14 : 8), c.name + ' bends ' + count);   // two sibling EMT/RMS motor examples (the EMT one with its measurement chain); auto-layout of the bare netlist (the stored drawing is hand arranged)
    else if (c.name === 'voltage-regulator.evlm') assert.ok(count <= 12, 'voltage regulator bends ' + count);   // single-line drawing of 8 parts; idem
    else if (c.name === 'swer-line.evlm') assert.ok(count <= 26, 'SWER line bends ' + count);   // single-line drawing of 19 parts; idem
    else fast += count; // Keep the original examples' combined ceiling unchanged.
  }
  console.log('  [bends]', JSON.stringify({ fast }));
  assert.ok(fast <= 120, `fast ${fast}`);   // 106 + 10 of the three nlss-* examples + 4 of filtros-medicao (auto-layout of the bare netlist)
});

for (const file of ['synchronous-generators.evlm', 'distribution-feeder.evlm', 'swer-line.evlm', 'voltage-regulator.evlm', 'pv-boost-mrac.evlm', 'widgets-xy.evlm']) test(`${file}: the stored drawing (layout + wires, hand arranged) is clean and is restored exactly, without re-routing`, () => {
  const parsed = parseExample(file);
  assert.ok(parsed.ok && parsed.warnings.length === 0, JSON.stringify([parsed.errors, parsed.warnings]));
  const merged = mergeTextIntoModel(null, parsed);
  assert.deepEqual([merged.mode, merged.layout.placed, merged.layout.netsRouted, merged.layout.labelsAdded, merged.warnings], ['generated', 0, 0, 0, []], 'the stored wires are consistent with the netlist (nothing placed or re-routed)');
  const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return { W: s.W, H: s.H }; };
  const subs = merged.model.submodels, r = createFastSimRegistry(subs);
  const levels = [['main', merged.model.diagram], ...Object.entries(subs).map(([k, m]) => [k, m.diagram])];
  for (const [name, diagram] of levels) {
    const state = fromJSON({ ...diagram, components: diagram.components.filter((c) => c.type !== 'sep_region' && c.type !== 'note') }, r).state;   // the region is the frame around its members, and a note is a text: not obstacles
    const a = analyzeWires(state, r, { bodyOf: (k) => { const b = boxOf(k, sizeOf(k)); return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; } });
    assert.deepEqual([a.throughBody, a.uTurns, a.crossings, a.crossingsNearPin, a.pinsOnWire, a.overlaps, a.bodyOverlaps].map((l) => l.length), [0, 0, 0, 0, 0, 0, 0], `${name}: stored drawing`);
    // the shaft chain (machine, speed meter, torque source) and the nets of the shafts are straight, with no net label on them
    for (const c of state.components) if (c.type === 'label') assert.ok(!/^(sa|sb|sm1|sm2|sm\d?)$/.test(c.params.name), `${name}: label on a shaft net (${c.params.name})`);
  }
});
