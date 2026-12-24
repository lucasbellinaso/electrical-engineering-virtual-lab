// Legibility of the automatic layouts (assets/js/editor/wire-quality.js) over every Spice and FastSim example: no wire through the body of a
// component or along its plates, no U-turns, no avoidable crossings, no pin lying on the wire of another net. Per-example ceilings only go down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExample, parseEvlmModel } from './helpers/fastsim-examples.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { createRegistry, fromJSON } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText, symbolBodyBox } from '../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { analyzeWires, hasUTurn, segmentInRect, crossPoint, wireQualityScore } from '../assets/js/editor/wire-quality.js';
import { boxOf } from '../assets/js/editor/auto-layout.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { parseModelText, printModelText, mergeTextIntoModel } from '../assets/js/fastsim/text-model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { createFastSimRegistry, getSubSpec } from '../assets/js/fastsim/submodel.js';

const reg = createRegistry([analogDomain]);
const spice = (id, text = EXAMPLES.find((e) => e.id === id).text) => parseNetlistText(text, { keepNodeNames: true }).state;
const spiceReport = (state) => analyzeWires(state, reg, { bodyOf: (c) => symbolBodyBox(reg, c) });
const counts = (a) => ({ throughBody: a.throughBody.length, uTurns: a.uTurns.length, crossings: a.crossings.length, crossingsNearPin: a.crossingsNearPin.length, pinsOnWire: a.pinsOnWire.length, overlaps: a.overlaps.length, bends: a.bends, length: a.length });

// Totals over the Spice examples before this work (same metrics, the layout of PR #352, measured on the commit before the adaptive spacing): the reference of the "before / after" line printed below.
const BEFORE = { throughBody: 10, uTurns: 9, crossings: 5, crossingsNearPin: 3, pinsOnWire: 3, overlaps: 2, bends: 67, length: 10500 };
// REQUIRED criteria: no ceilings, no tolerance. Every Spice example must have none of these (a hop next to a pin or a junction counts as a defect, it reads as a connection).
const REQUIRED = ['throughBody', 'pinsOnWire', 'overlaps', 'crossingsNearPin'];
// Ceilings of the SOFT measures per Spice example (a missing field is 0): they only go down.
const SPICE_SOFT_CEILING = {
  'lab-bjt-pnp': { uTurns: 1 },
  'lab-fet-mosfet': { uTurns: 2, crossings: 1 },
  'logic-sr-latch': { uTurns: 2, crossings: 1 },   // hand-drawn layout (stored)
};
// FastSim examples rebuilt from their netlists (GridRouter, not touched by this work): ceilings at the values measured now (the required criteria are not met yet there).
const FAST_CEILING = {
  'inverter-pll-pq.evlm': { throughBody: 7, uTurns: 3, crossings: 1, crossingsNearPin: 1, pinsOnWire: 1 },   // automatic rebuild only (PLL and P/Q control in submodels); the stored drawing is hand arranged and checked in the browser
  'dab-battery.json': { throughBody: 2, uTurns: 2, crossings: 1 }, // rebuild only, stored diagram verified by generator
  'anti-windup.evlm': { throughBody: 2, uTurns: 2, crossings: 1, crossingsNearPin: 1 }, 'buck-submodel.json': { throughBody: 1, uTurns: 2 },
  'inverter-motor.json': { throughBody: 4, uTurns: 5, crossings: 7, crossingsNearPin: 4 },
  'pv-generator.evlm': { uTurns: 1 },   // automatic rebuild only; the stored layout of the example is hand arranged
  'pv-boost-mrac.evlm': { throughBody: 6, uTurns: 1, crossings: 5, crossingsNearPin: 4 },   // automatic rebuild only, measured again when the averaged converters and the energy measurement came in (twice the blocks); the stored drawing, hand arranged, has none of these (test below)
  'rectifier-12-pulse.json': { throughBody: 3, uTurns: 2 },   // measured when added (12 diodes, three-winding transformer, GridRouter)
  'rectifier-12-pulse-scr.json': { throughBody: 6, uTurns: 6, crossings: 1 }, // automatic rebuild only, without stored gate labels
  'pendulum-observer.evlm': { throughBody: 3, uTurns: 1, crossings: 1, crossingsNearPin: 1, overlaps: 1 }, 'rl-pi.evlm': { uTurns: 2 },
  'maquina-rede-falta-emt.evlm': { uTurns: 2, crossings: 3, crossingsNearPin: 3, throughBody: 1 }, 'maquina-rede-falta-rms.evlm': { uTurns: 1, crossings: 2, crossingsNearPin: 2 },   // sibling EMT/RMS examples; automatic rebuild only, the stored single-line drawing is hand arranged
  'ieee30-gd-faltas.evlm': { throughBody: 2, uTurns: 7, crossings: 5, crossingsNearPin: 4 },   // 92 parts; automatic rebuild only (the stored drawing is arranged by scripts/lib/ieee30-example.mjs)
  'distribution-feeder.evlm': { uTurns: 4 },   // automatic rebuild only; the stored single-line drawing is hand arranged (checked below)
  'voltage-regulator.evlm': { uTurns: 1 },   // idem
  'swer-line.evlm': { uTurns: 4, crossings: 1 },   // idem
  // auto-layout of the bare netlist (110 blocks, three submodel instances); this test ignores `layout`/`wires`, so the ceiling is the automatic result with the unit symbol of the example (electrical pins on the right), measured with the straight shafts of the auto-layout (no net labels on mechanical nets): 5/4/6/6/0/0, was 9/9/9/9/1/3 with the default pin sides. The hand-arranged stored drawing is checked below.
  'synchronous-generators.evlm': { throughBody: 5, uTurns: 4, crossings: 6, crossingsNearPin: 6 },
};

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
    const a = spiceReport(spice(ex.id)), c = counts(a);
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

test('logic-d-flipflop WITHOUT its stored layout (the algorithm alone, adaptive spacing): the required criteria hold', () => {
  const text = EXAMPLES.find((e) => e.id === 'logic-d-flipflop').text.split('\n').filter((l) => !/^\* @(pos|ground|label|junction|wire) /.test(l)).join('\n');
  const t0 = Date.now(), a = spiceReport(spice('logic-d-flipflop', text)), ms = Date.now() - t0;
  console.log(`  [wire quality] D flip-flop laid out from scratch in ${ms} ms:`, JSON.stringify(counts(a)));
  for (const k of REQUIRED) assert.equal(a[k].length, 0, `from scratch: required criterion ${k} = ${a[k].length}`);
  assert.equal(a.bodyOverlaps.length, 0);
  assert.ok(ms < 45000, `latency ${ms} ms`);
});

test('the stored layout of logic-d-flipflop is clean: nothing through a body, no U-turn, no crossing, no pin on a wire', () => {
  const a = spiceReport(spice('logic-d-flipflop'));
  assert.deepEqual([a.throughBody, a.uTurns, a.crossings, a.crossingsNearPin, a.pinsOnWire, a.overlaps, a.bodyOverlaps].map((l) => l.length), [0, 0, 0, 0, 0, 0, 0]);
});

test('lab-fet-depletion (the example of the report): no wire through or along the capacitor, no U, no crossing, no pin on a wire', () => {
  const a = spiceReport(spice('lab-fet-depletion'));
  assert.deepEqual([a.throughBody, a.uTurns, a.crossings, a.pinsOnWire, a.overlaps, a.bodyOverlaps].map((l) => l.length), [0, 0, 0, 0, 0, 0]);
});

test('lab-bjt-pnp (ground next to the crossing): no pin on another net wire, no crossing, no overlap', () => {
  const a = spiceReport(spice('lab-bjt-pnp'));
  assert.deepEqual([a.pinsOnWire, a.crossings, a.crossingsNearPin, a.overlaps].map((l) => l.length), [0, 0, 0, 0]);
});

test('every example keeps the same circuit: the score function is a pure measure (no state change)', () => {
  const state = spice('lab-fet-depletion'), before = JSON.stringify(state);
  wireQualityScore(spiceReport(state));
  assert.equal(JSON.stringify(state), before);
});

test('FastSim examples (rebuilt from their netlists): legibility ceilings', () => {
  const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
  const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return { W: s.W, H: s.H }; };
  for (const f of readdirSync(dir, {withFileTypes: true}).filter(e => e.isFile()).map(e => e.name)) {
    const model = parseExample(f).model, subs = model.submodels ?? {}, r = createFastSimRegistry(subs);
    delete model.layout; delete model.wiring;
    const state = fromJSON(buildDiagram({ model, subs }).diagram, r).state;
    const c = counts(analyzeWires(state, r, { bodyOf: (k) => { const b = boxOf(k, sizeOf(k)); return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; } }));
    const ceil = FAST_CEILING[f] ?? {};
    for (const k of ['throughBody', 'uTurns', 'crossings', 'crossingsNearPin', 'pinsOnWire', 'overlaps']) assert.ok(c[k] <= (ceil[k] ?? 0), `${f}: ${k} = ${c[k]} (ceiling ${ceil[k] ?? 0})`);
  }
});

for (const file of ['synchronous-generators.evlm', 'distribution-feeder.evlm', 'swer-line.evlm', 'voltage-regulator.evlm', 'pv-boost-mrac.evlm']) test(`${file}: the stored drawing (layout + wires, hand arranged) is clean and is restored exactly, without re-routing`, () => {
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
