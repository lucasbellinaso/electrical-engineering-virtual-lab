// Every contact between wires of different nets that is not a connection reads as a pass-over: a hop is drawn (crossings, pins of the same
// component resting on another wire, corners and ends landing on one). Runs over every Spice and FastSim example with the real nets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExample, parseEvlmModel } from './helpers/fastsim-examples.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { createRegistry, fromJSON, wirePoints, computeNets } from '../assets/js/editor/document.js';
import { analogDomain } from '../assets/js/editor/domains/analog.js';
import { parseNetlistText } from '../assets/js/editor/domains/analog-sync.js';
import { EXAMPLES } from '../experiments/circuit-editor/examples.js';
import { hopPathData } from '../assets/js/editor/wire-geometry.js';
import { parseModelText, printModelText } from '../assets/js/fastsim/text-model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { createFastSimRegistry } from '../assets/js/fastsim/submodel.js';

const hops = (d) => (d.match(/A5,5/g) ?? []).length;
const segs = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);

/** Contacts of different-net wires without a hop, as the editor draws them (same call as editor-view). */
function bareContacts(state, reg) {
  const netOf = new Map();
  for (const n of computeNets(state, reg)) for (const w of n.wires) netOf.set(w, n.id);
  const ws = state.wires.map((w) => ({ id: w.id, net: netOf.get(w.id), pts: wirePoints(state, reg, w) })).filter((w) => w.pts);
  const bare = [];
  for (const A of ws) {
    const others = ws.filter((o) => o !== A), diff = others.filter((o) => o.net !== A.net);
    const d = hopPathData(A.pts, others.map((o) => o.pts), 5, diff.map((o) => o.pts));
    // expected: the hops that A alone needs, counted one contact at a time
    let want = 0;
    for (const B of diff) for (const [a, b] of segs(A.pts)) for (const [c, e] of segs(B.pts)) {
      if (a.y === b.y && c.x === e.x && c.x > Math.min(a.x, b.x) + 5 && c.x < Math.max(a.x, b.x) - 5 && a.y >= Math.min(c.y, e.y) && a.y <= Math.max(c.y, e.y)) want++;
      if (a.x === b.x && c.y === e.y) for (const q of [c, e]) if (q.x === a.x && q.y > Math.min(a.y, b.y) + 5 && q.y < Math.max(a.y, b.y) - 5) want++;
    }
    if (hops(d) < want) bare.push(`${A.id}`);
  }
  return bare;
}

function fastCases() {
  const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
  return readdirSync(dir, {withFileTypes: true}).filter(e => e.isFile()).map(e => e.name).map((f) => {
    const model = parseExample(f).model, subs = model.submodels ?? {}, reg = createFastSimRegistry(subs);
    delete model.layout; delete model.wiring;
    return { name: f, reg, state: fromJSON(buildDiagram({ model, subs }).diagram, reg).state };
  });
}

test('Spice examples: every contact of wires of different nets is drawn with a hop', () => {
  const reg = createRegistry([analogDomain]);
  for (const ex of EXAMPLES) assert.deepEqual(bareContacts(parseNetlistText(ex.text, { keepNodeNames: true }).state, reg), [], ex.id);
});

test('FastSim examples: every contact of wires of different nets is drawn with a hop', () => {
  for (const c of fastCases()) assert.deepEqual(bareContacts(c.state, c.reg), [], c.name);
});

test('logic-d-flipflop: no pin rests on the wire of another net any more (so no wire needs a hop over a pin)', async () => {
  const { analyzeWires } = await import('../assets/js/editor/wire-quality.js');
  const { symbolBodyBox } = await import('../assets/js/editor/domains/analog-sync.js');
  const reg = createRegistry([analogDomain]), { state } = parseNetlistText(EXAMPLES.find((e) => e.id === 'logic-d-flipflop').text, { keepNodeNames: true });
  assert.deepEqual(analyzeWires(state, reg, { bodyOf: (c) => symbolBodyBox(reg, c) }).pinsOnWire, []);
  assert.deepEqual(bareContacts(state, reg), []);
});

test('clearance rule: a wire keeps a grid step from the pins it does not end at (15 pins sat on a wire before the clearance pass)', async () => {
  const { analyzeWires } = await import('../assets/js/editor/wire-quality.js');
  const { symbolBodyBox } = await import('../assets/js/editor/domains/analog-sync.js');
  const reg = createRegistry([analogDomain]);
  let total = 0;
  for (const ex of EXAMPLES) total += analyzeWires(parseNetlistText(ex.text, { keepNodeNames: true }).state, reg, { bodyOf: (c) => symbolBodyBox(reg, c) }).pinsOnWire.length;
  // synchronous-generators.evlm: shafts are drawn straight (no net labels, collinear pins), and the crowded pins of the three submodel instances leave one stub on a label pin (docs/FAST-SIM.md)
  const FAST_TOLERANCE = { 'synchronous-generators.evlm': 1, 'inverter-pll-pq.evlm': 1 };   // inverter-pll-pq: automatic rebuild only; the stored drawing is hand arranged
  for (const c of fastCases()) total += Math.max(0, analyzeWires(c.state, c.reg, {}).pinsOnWire.length - (FAST_TOLERANCE[c.name] ?? 0));
  assert.equal(total, 0, `${total} pins on a wire`);
});
