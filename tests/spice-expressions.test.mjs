// Slice 4 of the EEVL Spice workspace: numeric fields may hold an expression over the workspace variables (hidden `exprs` parameter).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRegistry, createDocument, fromJSON, FORMAT} from '../assets/js/editor/document.js';
import {analogDomain, buildNetlist, readExprs, writeExprs, looksLikeExpression, EXPR_TYPES} from '../assets/js/editor/domains/analog.js';
import {analogViewAdapter} from '../assets/js/editor/domains/analog-view.js';
import {parseNetlistText, layoutLines} from '../assets/js/editor/domains/analog-sync.js';
import {parseField} from '../assets/js/editor/view/inspector.js';
import {evaluateWorkspace, summarizeVars} from '../assets/js/circuits/circuit-workspace.js';
import {resolveExpressions, collectExpressions, ExpressionError} from '../experiments/circuit-editor/expressions.js';

const reg = createRegistry([analogDomain]);
const dir = mkdtempSync(join(tmpdir(), 'exprs-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
// what workspace-worker.js answers: the evaluation plus the variable summary
const run = async (init, ex) => { const r = await evaluateWorkspace(init, ex, {loader}); return r.ok ? {...r, variables: summarizeVars(r.vars)} : r; };
const docOf = (text) => { const r = parseNetlistText(text); assert.ok(r.ok, JSON.stringify(r.diagnostics)); return fromJSON({format: FORMAT, ...r.state}, reg); };
const BASE = '* t\nV1 in 0 DC 1\nR1 in out 1k\nR2 out 0 1k\n';

test('exprs text: read ignores junk, write is stable and empty when there is nothing', () => {
  assert.deepEqual(readExprs(''), {});
  assert.deepEqual(readExprs('{broken'), {});
  assert.deepEqual(readExprs('[1]'), {});
  assert.deepEqual(readExprs('{"value":"Rl/2","x":3,"y":"  "}'), {value: 'Rl/2'});
  assert.equal(writeExprs({}), '');
  assert.equal(writeExprs({value: 'a', dc: 'b'}), '{"dc":"b","value":"a"}');
});

test('what reads as an expression: an identifier with operators and calls; numbers and typos do not', () => {
  for (const ok of ['Rl/2', '2*pi*f0*L', 'sqrt(a^2+b^2)', 'k*1e3']) assert.equal(looksLikeExpression(ok), true, ok);
  for (const no of ['1x', '4.7k5q', '', '12', '$a', 'a;b', 'a=1']) assert.equal(looksLikeExpression(no), false, no);
});

test('inspector parseField: a number stays a number, an expression is kept as such, a typo is refused', () => {
  const schema = {type: 'number', unit: 'Ω'};
  assert.deepEqual(parseField(schema, '4.7k', analogViewAdapter.numbers), {ok: true, value: 4700});
  assert.deepEqual(parseField(schema, 'Rl/2', analogViewAdapter.numbers), {ok: true, expression: 'Rl/2'});
  assert.equal(parseField(schema, '4.7x', analogViewAdapter.numbers).ok, false);
  assert.equal(parseField(schema, 'Rl/2', {parse: Number}).ok, false, 'a domain without expressions refuses it as before');
});

test('only the listed types carry exprs; it is hidden from the inspector', () => {
  for (const t of EXPR_TYPES) assert.equal(analogDomain.types[t].params.exprs.hidden, true, t);
  assert.equal(analogDomain.types.diode.params.exprs, undefined);
  assert.equal(analogDomain.types.voltmeter.params.exprs, undefined);
});

test('exprs survive text -> diagram -> text in `* @params`', () => {
  const doc = docOf(`${BASE}* @params R1 exprs=${encodeURIComponent('{"value":"Rl/2"}')}\n`);
  assert.equal(doc.getComponent('R1').params.exprs, '{"value":"Rl/2"}');
  assert.equal(doc.getComponent('R2').params.exprs, '');
  const lines = layoutLines(doc).filter((l) => l.startsWith('* @params'));
  assert.deepEqual(lines, [`* @params R1 exprs=${encodeURIComponent('{"value":"Rl/2"}')}`]);
  assert.match(buildNetlist(doc).text, /^R1 \S+ \S+ 1k$/m, 'the card keeps the stored number');
});

test('buildNetlist values: the solver card gets the evaluated number, the document is untouched', () => {
  const doc = docOf(BASE);
  const text = buildNetlist(doc, {values: {'R1.value': 2000}}).text;
  assert.match(text, /^R1 \S+ \S+ 2k$/m);
  assert.match(text, /^R2 \S+ 0 1k$/m);
  assert.equal(doc.getComponent('R1').params.value, 1000);
  assert.match(buildNetlist(doc).text, /^R1 \S+ \S+ 1k$/m);
});

test('resolveExpressions: init variables + field expressions -> numbers; undefined variable -> error with its name', async () => {
  const doc = docOf(`${BASE}* @params R1 exprs=${encodeURIComponent('{"value":"Rl/2"}')}\n`);
  assert.deepEqual(collectExpressions(doc.state.components), {'R1.value': 'Rl/2'});
  const note = {id: 'S1', type: 'note', params: {role: 'init', text: 'Rl = 3000;'}};
  const r = await resolveExpressions({components: [...doc.state.components, note], run});
  assert.deepEqual(r.values, {'R1.value': 1500});
  assert.deepEqual(r.variables.map((v) => v.name), ['Rl']);
  assert.match(buildNetlist(doc, {values: r.values}).text, /^R1 \S+ \S+ 1\.5k$/m);
  await assert.rejects(resolveExpressions({components: doc.state.components, run}), (e) => e instanceof ExpressionError && /Rl/.test(e.message));
  assert.equal(await resolveExpressions({components: [], run}), null, 'nothing to run: no Worker, no cost');
});
