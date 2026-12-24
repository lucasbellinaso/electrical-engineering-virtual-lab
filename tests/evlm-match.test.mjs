// `match`, checks of a scenario and what a scenario reproduces (docs/evlm/README.md, `checks` and `scenarios`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateChecks, formatCheck } from '../assets/js/evlm/checks.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { validateEvlm } from '../assets/js/evlm/validate.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { withReferenceFigures } from '../assets/js/fastsim/reference-figures.js';
import { addScenario, fold, unfold, updateScenario } from '../assets/js/fastsim/scenarios.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-match-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const t = Array.from({ length: 101 }, (_, k) => k / 100), ramp = { t, y: Float64Array.from(t, (x) => 10 * x) };
const one = (c, sig = ramp) => evaluateChecks([{ name: 'c', type: 'match', signal: 'v', reference: 'r.csv', ...c }], { signal: () => sig })[0];

test('match: the largest difference at the instants of the reference, between samples too', () => {
  const r = one({ table: { t: [0, 0.255, 1], y: [0, 2.55, 10.05] } });
  assert.equal(r.passed, true); assert.ok(Math.abs(r.measured - 0.05) < 1e-12); assert.equal(r.at, 1); assert.equal(r.points, 3); assert.ok(Math.abs(r.rmse - 0.05 / Math.sqrt(3)) < 1e-12); assert.ok(Math.abs(r.curve.measured[1] - 2.55) < 1e-12);
  const table = { t: [0, 0.5, 1], y: [0, 6, 10] };
  assert.deepEqual([{}, { abs: 1 }, { abs: 0.99 }, { rel: 0.1 }, { rel: 0.09 }, { abs: 0.5, rel: 0.05 }, { before: 0.4 }].map((x) => one({ table, ...x }).passed), [false, true, false, true, false, true, true]);
  assert.equal(one({ table: { t: [0.255], y: [2.5] }, abs: 1e-9 }, { ...ramp, held: true }).passed, true, 'a discrete signal is held');
  assert.equal(one({ table: { t: [0.5], y: [5] } }, { t, y: Float64Array.from(t, () => NaN) }).passed, false, 'NaN never matches');
});

test('match: what cannot be compared fails, with the reason', () => {
  const why = (c, sig) => { const r = one(c, sig); assert.equal(r.passed, false); return r.reason; };
  assert.equal(why({ table: { t: [0, 2], y: [0, 20] } }), 'notCovered', 'the run ends before the reference'); assert.equal(one({ table: { t: [0, 2], y: [0, 20] }, before: 1 }).passed, true);
  assert.equal(why({ table: { t: [0.5], y: [5] }, after: 0.6 }), 'emptyReference'); assert.equal(why({ tableError: 'x' }), 'table'); assert.equal(why({ table: { t: [0], y: [0] }, rel: Infinity }), 'notFinite');
  assert.match(formatCheck(one({ table: { t: [0, 1], y: [0, 9] }, label: 'Fig. 6' }), 'pt-BR'), /^✗ c Fig\. 6: v difere de r\.csv em até 1, em t = 1 s \(2 pontos\) \(limite ≤ 0\.09\)$/);
  for (const l of ['en', 'es']) assert.ok(!/undefined|\{/.test(formatCheck(one({ table: { t: [0, 2], y: [0, 1] } }), l)));
});

test('match: a reference of zeros, a step, an instant written twice, a start that is not covered, and a small part beside a large one', () => {
  const sig = (f, from = 0) => ({ t: t.slice(from), y: Float64Array.from(t.slice(from), f) }), zeros = { t: [0, 1], y: [0, 0] };
  assert.equal(one({ table: zeros, rel: 0.1 }, sig(() => 0)).passed, true); assert.equal(one({ table: zeros, rel: 0.1 }, sig(() => 1e-9)).passed, false, 'a relative tolerance of zero is no margin'); assert.equal(one({ table: zeros, abs: 1e-6 }, sig(() => 1e-9)).passed, true);
  const step = sig((x) => (x < 0.5 ? 0 : 1)); assert.equal(one({ table: { t: [0, 0.48, 0.51, 1], y: [0, 0, 1, 1] }, abs: 1e-9 }, step).passed, true, 'a point on each side of the step');
  const twice = one({ table: { t: [0, 0.5, 0.5, 1], y: [0, 0, 1, 1] }, abs: 0.1 }, step); assert.deepEqual([twice.passed, twice.at, twice.measured], [false, 0.5, 1], 'the signal has one value at each instant');
  assert.equal(one({ table: { t: [0, 1], y: [0, 10] } }, sig((x) => 10 * x, 10)).reason, 'notCovered');
  // the relative tolerance is of the largest value: 50% wrong in a part a hundred times smaller passes, and a window of that part does not let it
  const wide = { t: [0.2, 0.4, 0.8], y: [1, 1, 100] }, wrong = sig((x) => (x < 0.6 ? 1.5 : 100)); assert.equal(one({ table: wide, rel: 0.01 }, wrong).passed, true); assert.equal(one({ table: wide, rel: 0.01, before: 0.6 }, wrong).passed, false);
});

const MODEL = `evlm 1
model rc
  parameters
    G = param(10)
  end
  scenarios
    a = scenario(label='A', values={G: 10}, shows=['Fig. 6', 'Tabela 5'])
    b = scenario(label='B', values={G: 4})
  end
  netlist
    S = ground(p=gnd)
    V = vdc(p=x, n=gnd, V=G)
    R = resistor(p=x, n=gnd, R=2)
  end
  probes
    vx = probe(net=V.p)
  end
  checks
    sempre = steady(vx, min=1)
    fa = match(vx, reference='fig6.csv', column=2, abs=0.1, scenario='a', label='Fig. 6')
    fb = match(x, reference='fig6.csv', rel=0.01, scenario=['b'])
  end
  \`\`\`csv file=fig6.csv
  t,vb,va
  0,4,10
  1e-3,4,10.05
  \`\`\`
  simulation = transient(tStop=1e-3, dt=1e-5)
end
`;
test('in a model: the check of a scenario only counts in it, and each comparison has its figure', async () => {
  const { view } = createEvlmDocument(MODEL); assert.deepEqual(view.problems.validation, []);
  const run = (G, scenario) => runModel(view.model, { G }, { loader, scenario });
  const a = await run(10, 'a'), b = await run(4, 'b'), none = await run(4, '');
  assert.deepEqual([a, b, none].map((r) => r.checks.map((c) => [c.name, c.passed])), [[['sempre', true], ['fa', true]], [['sempre', true], ['fb', true]], [['sempre', true]]]);
  assert.ok(Math.abs(a.checks[1].measured - 0.05) < 1e-9); assert.equal((await run(4, 'a')).checks[1].passed, false);
  const figs = withReferenceFigures(a), spec = figs[0].ops[0].spec; assert.equal(figs.length, 1); assert.deepEqual([spec.tab, spec.axes[0].title, spec.axes[0].traces.length], ['R1', 'Fig. 6', 2]); assert.deepEqual([spec.axes[0].traces[1].kind, spec.axes[0].traces[1].lineStyle, spec.axes[0].traces[1].marker], ['line', 'none', 'o']);
  assert.deepEqual(withReferenceFigures(b)[0].ops[0].spec.axes[0].traces[0].x.length > 0, true, 'a net without a probe is drawn too'); assert.equal(withReferenceFigures(none).length, 0);
  const own = [{ type: 'fig', ops: [], current: 1 }]; assert.equal(withReferenceFigures({ ...a, figures: own })[1].current, 1, "the author's figure stays in front");
});

test('the text: read, written back the same, kept when the page changes a scenario, and errors where they are', () => {
  const doc = createEvlmDocument(MODEL), m = doc.view.model; assert.deepEqual(m.scenarios[0].shows, ['Fig. 6', 'Tabela 5']);
  const changed = structuredClone(m), current = { G: 20 }; changed.scenarios = fold(updateScenario(unfold(m.scenarios), 'a', { current, base: { G: 10 } }));
  applyDiagram(doc, changed, doc.view.viewRevision); assert.match(doc.text, /a = scenario\(label='A', values=\{G: 20\}, shows=\['Fig\. 6', 'Tabela 5'\]\)/); assert.match(doc.text, /fa = match\(/);
  assert.deepEqual(createEvlmDocument(printEvlmModel(m).text).view.model.scenarios, m.scenarios);
  assert.equal(addScenario(m.scenarios, { label: 'C', current, base: current }).scenarios.at(-1).shows, undefined);
  const at = (from, to) => validateEvlm(MODEL.replace(from, to)).issues.filter((e) => e.severity === 'error').map((e) => e.code);
  assert.deepEqual(at("reference='fig6.csv', column=2", "reference='fig7.csv', column=2"), ['E106']); assert.deepEqual(at("reference='fig6.csv', column=2, ", ''), ['E103']);
  assert.deepEqual(at("scenario='a'", "scenario='z'"), ['E106']); assert.deepEqual(at("scenario='a'", 'scenario=3'), ['E123']); assert.deepEqual(at("shows=['Fig. 6', 'Tabela 5']", 'shows=[1]'), ['E123']); assert.deepEqual(at("shows=['Fig. 6', 'Tabela 5']", "shows='Fig. 6'"), []);
});

test('a column that the table does not have fails the check with the reason', async () => {
  const { view } = createEvlmDocument(MODEL.replace('column=2', 'column=3')), r = await runModel(view.model, { G: 10 }, { loader, scenario: 'a' });
  assert.equal(r.checks[1].reason, 'table'); assert.match(formatCheck(r.checks[1], 'pt-BR'), /column = 3 \(1\.\.2\)/);
});
