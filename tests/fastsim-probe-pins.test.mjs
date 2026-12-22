// Probes on a pin of a submodel instance and on a net named in the text: recorded in the drawn model as in the text (docs/FAST-SIM.md, section 13).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { compileEvlm } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'fs-probe-pins-')));
const INNER = 'R2 = resistor(p=p, n=n, R=2)\nR3 = resistor(p=p, n=n, R=2)';
const text = (probes, inner = INNER) => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV = vdc(p=x, n=gnd, V=6)\nR1 = resistor(p=x, n=y, R=1)\nX = box(p=y, n=gnd)\nR4 = resistor(p=y, n=gnd, R=1)\nend\nprobes\n${probes}\nend\nsimulation = transient(tStop=1e-4, dt=1e-5)\nmodel box\nports\np = electrical()\nn = electrical()\nend\nnetlist\n${inner}\nend\nend\nend\n`;
const run = async (model) => { const log = [], r = await runModel(model, {}, { loader, onLog: (m) => log.push(m) }); return { last: Object.fromEntries(Object.entries(r.signals).map(([k, s]) => [k, +s.at(-1).toFixed(9)])), signals: r.signals, warnings: log.filter((m) => /^aviso: sonda/.test(m)) }; };
const drawn = (t) => createEvlmDocument(t).view.model, written = (t) => compileEvlm(t, { engine: FASTSIM_ENGINE }).model;

test('voltage and current at the pins of a submodel, drawn and written', async () => {
  const t = text("A = probe(net=X.p, vars=['v', 'i'])\nB = probe(net=X.n, vars=['i'])\nC = probe(net=X.p)\nD = probe(net=R1.p, vars=['i'])");
  for (const m of [drawn(t), written(t)]) { const r = await run(m); assert.deepEqual(r.last, { A_v: 2, A_i: 2, B_i: -2, C: 2, D_i: 4 }); assert.deepEqual(r.warnings, []); }
});

test('the current of a pin counts every branch inside, also of a submodel inside it', async () => {
  const nested = 'Y = leaf(a=p, b=n)\nR3 = resistor(p=p, n=n, R=2)\nend\nmodel leaf\nports\na = electrical()\nb = electrical()\nend\nnetlist\nR2 = resistor(p=a, n=b, R=2)\nend';
  assert.deepEqual((await run(drawn(text("A = probe(net=X.p, vars=['i'])", nested)))).last, { A_i: 2 });
});

test('several currents on the same pin, inside and around it: each one is right, in any order', async () => {
  const nested = 'Y = leaf(a=p, b=n)\nR3 = resistor(p=p, n=n, R=2)\nend\nmodel leaf\nports\na = electrical()\nb = electrical()\nend\nnetlist\nR2 = resistor(p=a, n=b, R=4)\nR5 = resistor(p=a, n=b, R=4)\nend';
  const base = (await run(drawn(text('vy = probe(net=R1.n)\nC = probe(net=R1.p)', nested)))).signals;
  const all = [['A', 'X.p', 2], ['B', 'X.p', 2], ['D', 'X.n', -2], ['E', 'X/Y.a', 1], ['F', 'X/R3.p', 1], ['H', 'X/Y/R2.p', 0.5], ['I', 'X/Y.a', 1], ['J', 'R4.p', 2], ['K', 'X/Y/R2.p', 0.5]];
  const orders = [all, [...all].reverse(), [...all.slice(3), ...all.slice(0, 3)], [all[5], all[0], all[3], all[1], all[7], all[2], all[8], all[4], all[6]]];
  for (const list of orders) {
    const m = drawn(text('vy = probe(net=R1.n)\nC = probe(net=R1.p)', nested));
    m.probes.push(...list.map(([name, net]) => ({ name, net, vars: ['i'] })));
    const r = await run(m);
    assert.deepEqual(r.warnings, []);
    for (const [name, , i] of list) assert.equal(r.last[`${name}_i`], i, `${name} in ${list.map((x) => x[0]).join('')}`);
    for (const k of ['vy', 'C']) assert.ok(Array.from(r.signals[k]).every((x, n) => Math.abs(x - base[k][n]) < 1e-9), k);
  }
});

test('cuts that cross each other are refused, never read wrong', async () => {
  // p and q are the same net inside: the current of p goes on through q, so both at once need a node between them that the flat model does not have
  const t = text("A = probe(net=X.p, vars=['i'])\nB = probe(net=X.q, vars=['i'])").replace('X = box(p=y, n=gnd)', 'X = box(p=y, q=z, n=gnd)').replace('R4 = resistor(p=y', 'R4 = resistor(p=z').replace('p = electrical()\n', 'p = electrical()\nq = electrical(net=p)\n');
  const r = await run(drawn(t));
  assert.equal(r.last.A_i, 4); assert.equal(r.last.B_i, undefined); assert.match(r.warnings.join(), /pino 'X\.q'/);
});

test('two pins on the same net inside and outside: the current of one is not a branch, so the reason and no number', async () => {
  const t = text("A = probe(net=X.p, vars=['v', 'i'])").replace('X = box(p=y, n=gnd)', 'X = box(p=y, q=y, n=gnd)').replace('p = electrical()\n', 'p = electrical()\nq = electrical(net=p)\n');
  const r = await run(drawn(t));
  assert.deepEqual(r.last, { A_v: 2 }); assert.match(r.warnings.join(), /'i' não pode ser medida no pino 'X\.p'/);
});

test('a net named in the text is recorded in the drawn model, and is the same net', async () => {
  const t = text('vy = probe(net=y)\nvx = probe(net=x)'), m = drawn(t);
  assert.deepEqual((await run(m)).last, { vy: 2, vx: 6 }); assert.deepEqual((await run(written(t))).last, { vy: 2, vx: 6 });
  assert.match(printEvlmModel(m).text, /vy = probe\(net=R1\.n\)/, 'printed again without the names of the text, the pin stays');
  // the diagram and the text keep the line as the person wrote it
  const doc = createEvlmDocument(t), e = structuredClone(doc.view.model); e.diagram.components.find((c) => c.id === 'R1').params.R = '2';
  applyDiagram(doc, e, doc.view.viewRevision);
  assert.equal(doc.text, t.replace('R1 = resistor(p=x, n=y, R=1)', 'R1 = resistor(p=x, n=y, R=2)'));
});

test('a net name that is also the name of another net of the drawing records the net of the text', async () => {
  const t = text('p = probe(net=n1)').replaceAll('n=y', 'n=n1').replaceAll('p=y', 'p=n1');
  assert.deepEqual((await run(drawn(t))).last, { p: 2 });
});

test('a current on a net name still asks for a pin, and a probe changes no signal', async () => {
  const r = await run(drawn(text("A = probe(net=y, vars=['v', 'i'])")));
  assert.deepEqual(r.last, { A_v: 2 }); assert.match(r.warnings.join(), /precisa de um pino/);
  const one = await run(drawn(text('C = probe(net=R1.p)'))), two = await run(drawn(text("C = probe(net=R1.p)\nA = probe(net=X.p, vars=['v'])")));
  assert.deepEqual(two.signals.C, one.signals.C);
});
