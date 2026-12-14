// Shared auto-layout (assets/js/editor/auto-layout.js) through the Fast Sim adapter: connectivity, incremental edits, wires round trip, metrics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fromJSON, computeNets } from '../assets/js/editor/document.js';
import { layoutMetrics, layoutMetricsByClass, portClass, bodyOverlaps } from '../assets/js/editor/auto-layout.js';
import { getSpec } from '../assets/js/editor/domains/fastsim.js';
import { createFastsimRegistry, getSubSpec } from '../assets/js/fastsim/submodel.js';
import { toNetlist } from '../assets/js/fastsim/model.js';
import { buildDiagram } from '../assets/js/fastsim/netlist-diagram.js';
import { parseModelText, printModelText, mergeTextIntoModel, sameTopology } from '../assets/js/fastsim/text-model.js';

const ex = (n) => JSON.parse(readFileSync(new URL(`../experiments/fast-sim/examples/${n}.json`, import.meta.url), 'utf8'));
const exText = (n) => readFileSync(new URL(`../experiments/fast-sim/examples/${n}.evlm`, import.meta.url), 'utf8');
const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return { W: s.W, H: s.H }; };
const log = (...a) => console.log('  [metrics]', ...a);

/** Rebuilds a diagram from the netlist alone (positions dropped) and checks it against the netlist with the editor's own connectivity. */
function rebuild(model, router = 'grid') {
  const text = printModelText(model);
  const parsed = parseModelText(text);
  assert.ok(parsed.ok, JSON.stringify(parsed.errors));
  delete parsed.model.layout;
  const subs = parsed.model.submodels;
  const r = buildDiagram({ model: parsed.model, subs, router });
  const reg = createFastsimRegistry(subs);
  const { state } = fromJSON(r.diagram, reg);
  assert.ok(sameTopology(toNetlist({ diagram: r.diagram }, reg), parsed.model.netlist), 'diagram netlist == text netlist');
  assert.deepEqual(bodyOverlaps(state, reg, sizeOf, 0), [], 'no overlapping component bodies');
  return { r, state, reg, metrics: layoutMetrics(state, reg), parsed };
}

test('examples rebuilt from their netlists keep the connectivity (both routers)', () => {
  for (const name of ['inverter-motor', 'buck-submodel']) {
    for (const router of ['grid', 'pair']) {
      const t = Date.now();
      const { r, metrics } = rebuild(ex(name), router);
      log(name, router, JSON.stringify({ ms: Date.now() - t, comps: r.diagram.components.length, labels: r.stats.labelsAdded, ...metrics }), r.warnings.length ? `warnings=${r.warnings.length}` : '');
    }
  }
  const t = parseModelText(exText('rl-pi')); delete t.model.layout;
  const { metrics } = (() => { const r = buildDiagram({ model: t.model }); const reg = createFastsimRegistry({}); return { metrics: layoutMetrics(fromJSON(r.diagram, reg).state, reg) }; })();
  log('rl-pi (text only)', JSON.stringify(metrics));
});

/** Seeded random small netlists: electrical meshes with a reference net and a signal chain with fan-out and feedback. */
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function randomNetlist(seed) {
  const rnd = lcg(seed), pick = (a) => a[Math.floor(rnd() * a.length)];
  const comps = [], nets = ['0', 'a', 'b', 'c', 'd'].slice(0, 3 + Math.floor(rnd() * 3));
  const nE = 2 + Math.floor(rnd() * 5);
  for (let i = 0; i < nE; i++) {
    const type = pick(['resistor', 'inductor', 'capacitor', 'resistor']);
    const p = pick(nets); let n = pick(nets); if (n === p) n = nets[(nets.indexOf(p) + 1) % nets.length];
    comps.push({ id: `E${i + 1}`, type, params: {}, ports: { p, n } });
  }
  comps.push({ id: 'V1', type: 'vdc', params: {}, ports: { p: nets[1], n: '0' } });
  const nS = 2 + Math.floor(rnd() * 5), outs = [];
  for (let i = 0; i < nS; i++) {
    const type = pick(['gain', 'integrator', 'saturation', 'gain']);
    const u = outs.length && rnd() < 0.8 ? pick(outs) : `s_in${i}`;
    const y = `s${i + 1}`; outs.push(y);
    comps.push({ id: `B${i + 1}`, type, params: {}, ports: { u, y } });
  }
  if (rnd() < 0.5) comps.push({ id: 'PRB1', type: 'probe', params: { name: 'x' }, ports: { u: pick(outs) } });
  return { components: comps };
}
test('random small netlists (seeded): the diagram reproduces the connectivity, no overlaps', () => {
  const sum = { grid: { crossings: 0, length: 0, bends: 0, labels: 0 }, pair: { crossings: 0, length: 0, bends: 0, labels: 0 } };
  for (const router of ['grid', 'pair']) for (let seed = 1; seed <= 25; seed++) {
    const netlist = randomNetlist(seed);
    const r = buildDiagram({ model: { netlist }, router });
    const reg = createFastsimRegistry({});
    const { state } = fromJSON(r.diagram, reg);
    assert.ok(sameTopology(toNetlist({ diagram: r.diagram }, reg), toNetlist({ netlist }, reg)), `seed ${seed} ${router}`);
    assert.deepEqual(bodyOverlaps(state, reg, sizeOf, 0), [], `seed ${seed} ${router}`);
    const m = layoutMetrics(state, reg);
    for (const k of ['crossings', 'length', 'bends']) sum[router][k] += m[k];
    sum[router].labels += r.stats.labelsAdded;
  }
  log('25 random netlists', JSON.stringify(sum));
});

test('incremental edit in the text keeps unchanged components and nets', () => {
  const m = ex('buck-submodel');
  const text = printModelText(m);
  const edited = text.replace('  end\n  post', "    PRB9 = probe(u=vo, name='extra')\n    G9 = gain(u=vo, y=extra9, K=2)\n  end\n  post");
  assert.notEqual(edited, text);
  const r = mergeTextIntoModel(m, parseModelText(edited));
  assert.equal(r.mode, 'relaid'); assert.equal(r.layout.placed, 2);
  const before = new Map(m.diagram.components.map((c) => [c.id, c])), after = new Map(r.model.diagram.components.map((c) => [c.id, c]));
  for (const [id, c] of before) { if (c.type.includes('label')) continue; const a = after.get(id); if (!a) continue; assert.deepEqual([a.position, a.rotation, a.mirror], [c.position, c.rotation, c.mirror], id); }
  assert.ok(after.has('PRB9') && after.has('G9'));
  // wires of untouched nets are the same objects (ids and geometry)
  const wires = new Map(r.model.diagram.wires.map((w) => [w.id, JSON.stringify(w)]));
  const kept = m.diagram.wires.filter((w) => wires.get(w.id) === JSON.stringify(w)).length;
  log('incremental: wires kept', kept, 'of', m.diagram.wires.length, 'after', r.model.diagram.wires.length, JSON.stringify(r.layout));
  assert.ok(kept >= m.diagram.wires.length - 6, 'only the nets of the changed pins are re-routed');
  // removing a component again
  const r2 = mergeTextIntoModel(r.model, parseModelText(text));
  assert.ok(!r2.model.diagram.components.some((c) => c.id === 'PRB9'));
  assert.ok(sameTopology(toNetlist(r2.model, createFastsimRegistry(r2.model.submodels)), toNetlist(m, createFastsimRegistry(m.submodels))));
  // a text-only model gets a diagram
  const g = mergeTextIntoModel(null, parseModelText(exText('rl-pi')));
  assert.equal(g.mode, 'generated'); assert.ok(g.model.diagram.wires.length > 0);
  assert.equal(g.model.diagram.components.find((c) => c.id === 'Vs').position.x, 100, 'layout of the text is kept');
});

test('wires section: default printing has none; printing with wires round-trips the drawing exactly', () => {
  for (const name of ['buck-submodel', 'inverter-motor']) {
    const m = ex(name);
    assert.ok(!/^\s*wires\s*$/m.test(printModelText(m)));
    const text = printModelText(m, { wires: true });
    assert.ok(/^\s*wires\s*$/m.test(text));
    const p = parseModelText(text);
    assert.ok(p.ok, JSON.stringify(p.errors));
    const r = mergeTextIntoModel(null, p);
    assert.equal(r.mode, 'generated');
    const key = (x) => JSON.stringify(x), byId = (a) => new Map(a.map((x) => [x.id, key(x)]));
    assert.deepEqual([...byId(r.model.diagram.wires)].sort(), [...byId(m.diagram.wires)].sort());
    assert.deepEqual([...byId(r.model.diagram.junctions)].sort(), [...byId(m.diagram.junctions)].sort());
    const pos = (d) => d.components.map((c) => `${c.id}@${c.position.x},${c.position.y},${c.rotation},${c.mirror},${key(c.params)}`).sort();
    // compare with the document as opened (fromJSON completes the parameters of the saved components)
    assert.deepEqual(pos(r.model.diagram), pos(fromJSON(m.diagram, createFastsimRegistry(m.submodels ?? {})).toJSON()));
    assert.equal(r.layout.netsRouted, 0, 'nothing re-routed');
    assert.equal(printModelText(r.model, { wires: true }), printModelText(parseModelText(printModelText(r.model, { wires: true })).model && r.model, { wires: true }));
  }
  // syntax error in the wires section is reported with line and column
  const bad = parseModelText('model m\n  wires\n    W1 from a to\n  end\nend\n');
  assert.ok(!bad.ok && bad.errors[0].line === 3);
});

test('net-label stubs may turn the label (90/270) so the wire leaves its pin straight, without a U detour', () => {
  const p = parseModelText(printModelText(ex('inverter-motor'))); delete p.model.layout;
  const r = buildDiagram({ model: p.model, subs: p.model.submodels, router: 'grid', priority: false });   // isolates the label rule from the class priorities
  const labels = new Set(r.diagram.components.filter((c) => /label|goto|from/.test(c.type)).map((c) => c.id));
  const stubs = r.diagram.wires.filter((w) => labels.has(w.from.componentId) || labels.has(w.to.componentId));
  const bent = stubs.filter((w) => (w.vertices ?? []).length).length;
  assert.ok(r.diagram.components.some((c) => labels.has(c.id) && (c.rotation === 90 || c.rotation === 270)), 'some label is turned');
  assert.ok(bent <= 18, `label wires with bends: ${bent} (was 21 with the old rotation penalty)`);
});

test('auto-layout orients real components (rotation / mirror) only when it does not worsen the layout; orient:false disables it', () => {
  let better = 0;
  for (const name of ['inverter-motor', 'buck-submodel']) {
    const p = parseModelText(printModelText(ex(name))); delete p.model.layout;
    const reg = createFastsimRegistry(p.model.submodels);
    const run = (orient) => {
      const r = buildDiagram({ model: p.model, subs: p.model.submodels, router: 'grid', orient });
      return { r, m: layoutMetrics(fromJSON(r.diagram, reg).state, reg) };
    };
    const a = run(true), b = run(false);
    const score = (m) => m.length + 60 * m.bends + 300 * m.crossings;
    assert.ok(score(a.m) <= score(b.m), `${name}: ${JSON.stringify(a.m)} vs ${JSON.stringify(b.m)}`);
    if (score(a.m) < score(b.m)) better++;
    const real = (r) => r.diagram.components.filter((c) => !/label|goto|from|ground/.test(c.type));
    assert.ok(real(b.r).every((c) => !c.mirror), `${name}: orient:false keeps mirror=false`);
    assert.deepEqual(bodyOverlaps(fromJSON(a.r.diagram, reg).state, reg, sizeOf, 0), []);
  }
  assert.ok(better >= 1, 'at least one example improves');
});

test('priority classes: power wires are routed first and never get worse than with a single class; power x signal crossings do not grow', () => {
  const p = parseModelText(printModelText(ex('inverter-motor'))); delete p.model.layout;
  const reg = createFastsimRegistry(p.model.submodels);
  const run = (priority) => { const r = buildDiagram({ model: p.model, subs: p.model.submodels, router: 'grid', priority }); return layoutMetricsByClass(fromJSON(r.diagram, reg).state, reg); };
  const a = run(true), b = run(false);
  assert.ok(a.classes.power.length + 30 * a.classes.power.bends <= b.classes.power.length + 30 * b.classes.power.bends, `${JSON.stringify(a.classes.power)} vs ${JSON.stringify(b.classes.power)}`);
  assert.ok((a.crossings['power-signal'] ?? 0) <= (b.crossings['power-signal'] ?? 0));
  assert.equal(portClass({ kind: 'electrical', domain: 'electrical' }), 'power');
  assert.equal(portClass({ kind: 'electrical', domain: 'thermal' }), 'thermal');
  assert.equal(portClass({ kind: 'signal-in', domain: 'signal' }), 'signal');
});
