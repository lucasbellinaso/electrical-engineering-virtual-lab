import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EXAMPLES} from '../experiments/circuit-editor/examples.js';
import {parseNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {analogDomain, buildNetlist} from '../assets/js/editor/domains/analog.js';
import {applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';

const locales = JSON.parse(readFileSync(new URL('../experiments/circuit-editor/locales.json', import.meta.url), 'utf8'));
test('every example parses without errors, has names in the three languages and its analysis runs', () => {
  assert.ok(EXAMPLES.length >= 6); assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, EXAMPLES.length);
  for (const ex of EXAMPLES) {
    const r = parseNetlistText(ex.text);
    assert.ok(r.ok, `${ex.id}: ${JSON.stringify(r.diagnostics)}`);
    for (const lang of ['pt-BR', 'en', 'es']) assert.ok(locales[lang]?.['ex.' + ex.id], `${ex.id} name in ${lang}`);
    const run = runCircuitAnalysis({kind: ex.analysis, netlist: ex.text});
    assert.ok(run.result, `${ex.id} runs`);
  }
});
test('example values match the hand calculation', () => {
  const op = (id) => runCircuitAnalysis({kind: 'op', netlist: EXAMPLES.find((e) => e.id === id).text}).result;
  const m = op('divider-meters');
  assert.ok(Math.abs(m.branchCurrents.VAM1 - 4e-3) < 1e-9 && Math.abs(m.nodeVoltages.n002 - 4) < 1e-6);
  assert.ok(Math.abs(op('opamp-inverting').nodeVoltages.n003 + 10) < 1e-3);
  const q = op('bjt-bias').nodeVoltages, ib = (12 - q.n002) / 470e3, ic = (12 - q.n003) / 2.2e3;
  assert.ok(Math.abs(ic / ib - 100) < 0.5);
  const z = op('zener-regulator').nodeVoltages.n002;   // reverse breakdown: the node sits just above BV (0.1 V of margin at most), well below the 8.8 V of a plain divider
  assert.ok(z > 5.1 && z < 5.2, String(z));
  const d = op('controlled-sources').nodeVoltages;   // E1 = 5 vin, G1 = 3 iR1 into 1k, E2 = 1k I(R2)
  assert.ok(Math.abs(d.n003 - 10) < 1e-9 && Math.abs(d.n004 - 6) < 1e-9 && Math.abs(d.n006 - 0.5) < 1e-9);
});

test('analog lab amplifier examples run transiently with biased transistor stages', () => {
  const ids = ['lab-bjt-emitter', 'lab-bjt-pnp', 'lab-fet-mosfet', 'lab-fet-depletion'];
  for (const id of ids) {
    const ex = EXAMPLES.find((e) => e.id === id);
    assert.ok(ex, `${id} is present`);
    assert.equal(ex.analysis, 'tran');
    const result = runCircuitAnalysis({kind: 'tran', netlist: ex.text}).result;
    assert.ok(result.time.length > 100, `${id} produced a transient waveform`);
    const output = result.nodeVoltages.output;
    assert.ok(Math.max(...output) - Math.min(...output) > 1e-5, `${id} has a changing output`);
    if (id === 'lab-bjt-emitter') assert.ok(result.nodeVoltages.emitter[0] > 0 && result.nodeVoltages.base[0] > result.nodeVoltages.emitter[0]);
    if (id === 'lab-bjt-pnp') assert.ok(result.nodeVoltages.emitter[0] > result.nodeVoltages.base[0]);
  }
});

// the auto layout must not change the circuit: a ground or label dropped on top of another pin would silently join two nets
const NODES = {E: 4, G: 4, F: 2, H: 2, Q: 3, M: 3};
const cards = (text) => new Map(text.split('\n').slice(1).filter((l) => /^[RCLVIDEGFHQM]/i.test(l)).map((l) => { const t = l.trim().split(/\s+/); return [t[0], t.slice(1, 1 + (NODES[t[0][0].toUpperCase()] ?? 2))]; }));
test('every example keeps its connectivity when opened in the editor (auto layout, no accidental shorts)', () => {
  const registry = createRegistry([analogDomain]);
  for (const ex of EXAMPLES) {
    const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
    assert.ok(applyNetlistText(cs, ex.text, {keepNodeNames: true}).ok, ex.id);
    const A = cards(ex.text), B = cards(buildNetlist(doc).text), map = new Map(), rev = new Map();
    assert.deepEqual([...B.keys()].sort(), [...A.keys()].sort(), ex.id);
    for (const [id, na] of A) na.forEach((n, i) => {
      const m = B.get(id)[i];
      if (n === '0' || m === '0') return assert.equal(n, m, `${ex.id} ${id} pin ${i}`);
      assert.ok((map.get(n) ?? m) === m && (rev.get(m) ?? n) === n, `${ex.id} ${id}: ${n} vs ${m}`);
      map.set(n, m); rev.set(m, n);
    });
  }
});
test('transient and AC examples mark what to plot (the figures show only what is measured)', () => {
  const registry = createRegistry([analogDomain]);
  for (const ex of EXAMPLES.filter((e) => e.analysis === 'tran' || e.analysis === 'ac')) {
    const doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
    assert.ok(applyNetlistText(cs, ex.text, {keepNodeNames: true}).ok, ex.id);
    assert.ok(buildNetlist(doc, {probes: true}).probes.length >= 1, ex.id);
  }
});

// a branch leaving a pin that already carries a wire must not run along the first wire and step aside: the junction dot would sit off the visible corner
const collinearOverlap = (a, b, c, d) => (a.x === b.x && c.x === d.x && a.x === c.x ? Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y))
  : a.y === b.y && c.y === d.y && a.y === c.y ? Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) : 0);
test('branches at a shared pin do not overlap each other (Zener example: R1.b to R2.a is a straight wire from the dot)', () => {
  const registry = createRegistry([analogDomain]);
  const open = (id) => { const doc = createDocument({domain: 'analog', registry}); applyNetlistText(createCommandStack(doc), EXAMPLES.find((e) => e.id === id).text, {keepNodeNames: true}); return doc; };
  const overlaps = (doc) => {
    const ws = doc.state.wires.map((w) => doc.wirePoints(w.id)); let n = 0;
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) for (let a = 1; a < ws[i].length; a++) for (let b = 1; b < ws[j].length; b++) if (collinearOverlap(ws[i][a - 1], ws[i][a], ws[j][b - 1], ws[j][b]) > 0) n++;
    return n;
  };
  const z = open('zener-regulator'), r2 = z.state.wires.find((w) => w.from.componentId === 'R1' && w.to.componentId === 'R2');
  const pts = z.wirePoints(r2.id);
  assert.equal(pts.length, 2, JSON.stringify(pts));   // straight: no step
  assert.equal(pts[0].y, pts[1].y);
  assert.equal(overlaps(z), 0);
  for (const id of ['divider-meters', 'rectifier', 'bjt-bias', 'opamp-inverting', 'switch', 'controlled-sources', 'lab-fet-mosfet']) assert.equal(overlaps(open(id)), 0, id);
});

test('all examples: wires are orthogonal, end exactly on every connection dot, and overlap little (regression ceiling)', () => {
  const registry = createRegistry([analogDomain]);
  let overlapping = 0;
  for (const ex of EXAMPLES) {
    const doc = createDocument({domain: 'analog', registry});
    applyNetlistText(createCommandStack(doc), ex.text, {keepNodeNames: true});
    const ws = doc.state.wires.map((w) => ({w, p: doc.wirePoints(w.id)}));
    for (const {w, p} of ws) for (let i = 1; i < p.length; i++) assert.ok(p[i].x === p[i - 1].x || p[i].y === p[i - 1].y, `${ex.id} ${w.id} is orthogonal`);
    for (const d of doc.connectionDots()) {   // every wire that reaches a dotted pin ends exactly on the dot
      const at = (e) => (d.kind === 'port' ? `${e.componentId}.${e.portId}` === d.id : e.junctionId === d.id);
      for (const {w, p} of ws) {
        if (at(w.from)) assert.deepEqual([p[0].x, p[0].y], [d.x, d.y], `${ex.id} ${w.id} starts on the dot ${d.id}`);
        if (at(w.to)) assert.deepEqual([p.at(-1).x, p.at(-1).y], [d.x, d.y], `${ex.id} ${w.id} ends on the dot ${d.id}`);
      }
    }
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
      let hit = false;
      for (let a = 1; a < ws[i].p.length; a++) for (let b = 1; b < ws[j].p.length; b++) if (collinearOverlap(ws[i].p[a - 1], ws[i].p[a], ws[j].p[b - 1], ws[j].p[b]) > 0) hit = true;
      if (hit) overlapping++;
    }
  }
  assert.ok(overlapping <= 18, `wire pairs running on top of each other: ${overlapping} (was 91 before the branch fix)`);
});
