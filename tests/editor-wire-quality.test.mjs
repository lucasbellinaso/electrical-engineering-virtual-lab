// Legibility of the automatic layouts (assets/js/editor/wire-quality.js) over every Spice and Fast Sim example: no wire through the body of a
// component or along its plates, no U-turns, no avoidable crossings, no pin lying on the wire of another net. Per-example ceilings only go down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRegistry, fromJSON } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText, symbolBodyBox } from '../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { analyzeWires, hasUTurn, segmentInRect, crossPoint, wireQualityScore } from '../assets/js/editor/wire-quality.js';
import { boxOf } from '../assets/js/editor/auto-layout.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { createFastsimRegistry, getSubSpec } from '../assets/js/fastsim/submodel.js';

const reg = createRegistry([analogDomain]);
const spice = (id, text = EXAMPLES.find((e) => e.id === id).text) => parseNetlistText(text, { keepNodeNames: true }).state;
const spiceReport = (state) => analyzeWires(state, reg, { bodyOf: (c) => symbolBodyBox(reg, c) });
const counts = (a) => ({ throughBody: a.throughBody.length, uTurns: a.uTurns.length, crossings: a.crossings.length, crossingsNearPin: a.crossingsNearPin.length, pinsOnWire: a.pinsOnWire.length, overlaps: a.overlaps.length, bends: a.bends, length: a.length });

// Totals over the Spice examples before this work (same metrics, the layout of PR #346): the reference of the "before / after" line printed below.
const BEFORE = { throughBody: 46, uTurns: 28, crossings: 18, crossingsNearPin: 16, pinsOnWire: 12, overlaps: 7, bends: 133, length: 12424 };
// Ceilings per Spice example (a missing field is 0): they only go down. The D flip-flop (twenty controlled sources) is the crowded one that is left.
const SPICE_CEILING = {
  'lab-bjt-emitter': { uTurns: 1, crossings: 1, crossingsNearPin: 1 },
  'lab-bjt-pnp': { uTurns: 1 },
  'lab-fet-mosfet': { uTurns: 1, crossings: 1, crossingsNearPin: 1 },
  'logic-sr-latch': { uTurns: 2, crossings: 1 },   // hand-drawn layout (stored)
  'logic-d-flipflop': { throughBody: 8, uTurns: 5, crossings: 3, crossingsNearPin: 2, pinsOnWire: 3, overlaps: 2 },   // three pins still rest on a wire in this crowded diagram (drawn with a hop)
  'logic-latch-block': { throughBody: 1 },
  'logic-flipflop-block': { throughBody: 1 },
};
// Fast Sim examples rebuilt from their netlists (GridRouter, unchanged by this work): ceilings at the values measured now.
const FAST_CEILING = {
  'anti-windup.evlm': { throughBody: 1, uTurns: 2, crossings: 1, crossingsNearPin: 1 }, 'buck-submodel.json': { throughBody: 1, uTurns: 2 },
  'inverter-motor.json': { throughBody: 4, uTurns: 5, crossings: 7, crossingsNearPin: 4 },
  'pendulum-observer.evlm': { throughBody: 3, uTurns: 1, crossings: 1, crossingsNearPin: 1, overlaps: 1 }, 'rl-pi.evlm': { uTurns: 2 },
};
// Pins that still rest on a wire of another net after the clearance pass (wire-clearance.js): before it: 11 in the Fast Sim examples and 4 in the Spice ones.

test('metrics: U-turns, segments through a rect, proper crossings', () => {
  assert.ok(hasUTurn([{ x: 0, y: 0 }, { x: -10, y: 0 }, { x: -10, y: 50 }, { x: 0, y: 50 }]));
  assert.ok(!hasUTurn([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 50 }, { x: 40, y: 50 }]));   // a Z step is fine
  const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
  assert.ok(segmentInRect({ x: -5, y: 5 }, { x: 15, y: 5 }, r)); assert.ok(!segmentInRect({ x: -5, y: 10 }, { x: 15, y: 10 }, r)); assert.ok(!segmentInRect({ x: -5, y: 5 }, { x: 0, y: 5 }, r));
  assert.deepEqual(crossPoint({ x: 0, y: 5 }, { x: 10, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }), { x: 5, y: 5 });
  assert.equal(crossPoint({ x: 0, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 0 }, { x: 5, y: 10 }), null);   // meeting at an end is not a crossing
});

test('Spice examples: wire legibility stays under the per-example ceilings and better than before in total', () => {
  const total = { throughBody: 0, uTurns: 0, crossings: 0, crossingsNearPin: 0, pinsOnWire: 0, overlaps: 0, bends: 0, length: 0 };
  for (const ex of EXAMPLES) {
    const c = counts(spiceReport(spice(ex.id)));
    for (const k of Object.keys(total)) total[k] += c[k];
    const ceil = SPICE_CEILING[ex.id] ?? {};
    for (const k of ['throughBody', 'uTurns', 'crossings', 'crossingsNearPin', 'pinsOnWire', 'overlaps']) assert.ok(c[k] <= (ceil[k] ?? 0), `${ex.id}: ${k} = ${c[k]} (ceiling ${ceil[k] ?? 0})`);
  }
  console.log('  [wire quality] Spice examples, before -> after:', Object.keys(total).map((k) => `${k} ${BEFORE[k]} -> ${total[k]}`).join(', '));
  for (const k of ['throughBody', 'uTurns', 'crossings', 'crossingsNearPin', 'pinsOnWire', 'overlaps', 'bends', 'length']) assert.ok(total[k] < BEFORE[k], `${k}: ${total[k]} is not below ${BEFORE[k]}`);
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

test('Fast Sim examples (rebuilt from their netlists): legibility ceilings', () => {
  const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
  const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return { W: s.W, H: s.H }; };
  for (const f of readdirSync(dir)) {
    const text = f.endsWith('.json') ? printModelText(JSON.parse(readFileSync(new URL(f, dir), 'utf8'))) : readFileSync(new URL(f, dir), 'utf8');
    const model = parseModelText(text).model, subs = model.submodels ?? {}, r = createFastsimRegistry(subs);
    delete model.layout; delete model.wiring;
    const state = fromJSON(buildDiagram({ model, subs }).diagram, r).state;
    const c = counts(analyzeWires(state, r, { bodyOf: (k) => { const b = boxOf(k, sizeOf(k)); return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; } }));
    const ceil = FAST_CEILING[f] ?? {};
    for (const k of ['throughBody', 'uTurns', 'crossings', 'crossingsNearPin', 'pinsOnWire', 'overlaps']) assert.ok(c[k] <= (ceil[k] ?? 0), `${f}: ${k} = ${c[k]} (ceiling ${ceil[k] ?? 0})`);
  }
});
