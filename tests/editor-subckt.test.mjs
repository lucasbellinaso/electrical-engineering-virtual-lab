import test from 'node:test';
import assert from 'node:assert/strict';
import {runCircuitAnalysis} from '../assets/js/circuits/analysis-core.js';
import {parseNetlistText, applyNetlistText} from '../assets/js/editor/domains/analog-sync.js';
import {buildNetlist, analogDomain, defaultParams} from '../assets/js/editor/domains/analog.js';
import {createRegistry, createDocument} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';

const DIV = `Two dividers from one definition
V1 in 0 DC 10
X1 in mid div
X2 mid out div
R3 out 0 1k
.subckt div a b
R1 a m 1k
R2 m b 1k
.ends
.end
`;
const ids = (r) => r.state.components.filter((c) => c.type !== 'ground').map((c) => c.id).sort();
const errs = (t) => parseNetlistText(t).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);

test('subckt: instances are flattened into renamed cards, internal nodes are private to each instance, and the circuit solves', () => {
  const r = parseNetlistText(DIV);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(ids(r), ['R1_X1', 'R1_X2', 'R2_X1', 'R2_X2', 'R3', 'V1']);
  assert.ok(r.diagnostics.some((d) => d.code === 'subckt-flattened' && d.severity === 'warning'));
  const registry = createRegistry([analogDomain]), doc = createDocument({domain: 'analog', registry}), cs = createCommandStack(doc);
  assert.ok(applyNetlistText(cs, DIV, {keepNodeNames: true}).ok);
  const text = buildNetlist(doc).text;
  assert.doesNotMatch(text, /subckt|^X/im, 'the regenerated text is plain cards');
  const sol = runCircuitAnalysis({kind: 'op', netlist: text}).result.nodeVoltages;
  // 10 V across 4 x 1 k in series (the last 1 k is R3 to ground): out = 10 * 1/5 = 2 V ... chain: in -R1-m1-R2- mid -R1-m2-R2- out -R3- 0
  const out = Object.entries(sol).find(([k]) => k !== '0' && Math.abs(sol[k] - 10 / 5) < 1e-9);
  assert.ok(out, JSON.stringify(sol));
});
test('subckt: nested instances, models defined inside are hoisted once, F/H and K names follow the renaming', () => {
  const t = `nested\nV1 a 0 DC 5\nX1 a b amp\nR9 b 0 1k\n.subckt amp in out\nX7 in out stage\nR0 out 0 10k\n.ends\n.subckt stage p q\nD1 p q dm\n.model dm D(IS=1e-14 N=1)\nR1 q 0 100k\n.ends\n.end\n`;
  const r = parseNetlistText(t);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.deepEqual(ids(r), ['D1_X7_X1', 'R0_X1', 'R1_X7_X1', 'R9', 'V1']);
  assert.equal(r.state.components.find((c) => c.type === 'diode').params.is, 1e-14);
  const k = parseNetlistText('xfmr\nV1 a 0 DC 1\nX1 a 0 s tr\nR2 s 0 1k\n.subckt tr p1 s1 s2\nL1 p1 0 1\nL2 s1 s2 4\nK1 L1 L2 0.9\n.ends\n.end\n');
  assert.ok(k.ok, JSON.stringify(k.diagnostics));
  const tr = k.state.components.find((c) => c.type === 'transformer');
  assert.equal(tr.id, 'K1_X1'); assert.deepEqual(tr.params, {...defaultParams('transformer'), l1: 1, l2: 4, k: 0.9, mut: 1.8});
  const fh = parseNetlistText('cc\nV1 a 0 DC 2\nX1 a o sense\nR2 o 0 1k\n.subckt sense i o\nVS i m DC 0\nR1 m 0 1k\nF1 0 o VS 3\n.ends\n.end\n');
  // F on a plain 0 V source cannot be drawn by the controlled source of the editor (controlled by a signal): reported with the renamed names
  const bad = fh.diagnostics.find((d) => d.severity === 'error');
  assert.equal(bad?.code, 'unsupported-control'); assert.match(bad.message, /^F1_X1: .*"VS_X1"/);
});
test('subckt: unsupported or wrong use is reported, never guessed', () => {
  assert.ok(errs('t\nV1 a 0 1\nX1 a b nope\nR1 b 0 1\n.end').includes('unknown-subckt'));
  assert.ok(errs('t\nV1 a 0 1\nX1 a b c d\nR1 b 0 1\n.subckt d p\nR1 p 0 1\n.ends\n.end').includes('subckt-node-count'));
  assert.ok(errs('t\nV1 a 0 1\n.subckt d p\nR1 p 0 1\n.end').includes('unterminated-subckt'));
  assert.ok(errs('t\nV1 a 0 1\nX1 a r\n.subckt r p\nX1 p r\n.ends\n.end').includes('recursive-subckt'));
  assert.ok(errs('t\nV1 a 0 1\nR1 a 0 1\n.ends\n.end').includes('unexpected-ends'));
  assert.ok(errs('t\nV1 a 0 1\nX1 a d\n.subckt d p\n.ic v(p)=1\nR1 p 0 1\n.ends\n.end').includes('unsupported-directive'));
});
