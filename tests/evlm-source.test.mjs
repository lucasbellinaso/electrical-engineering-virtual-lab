// Spans of the .evlm syntax tree and edits by exact characters (assets/js/evlm/parser.js, assets/js/evlm/source.js), and the origin of each
// IR item in the text (assets/js/evlm/expand.js). The text is the document: the editor changes only the characters it edits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseEvlm } from '../assets/js/evlm/parser.js';
import { formatExpr } from '../assets/js/evlm/format.js';
import { expandEvlm } from '../assets/js/evlm/expand.js';
import { sourceText, lineRange, applyEdits, argumentOf, indentAt, lineBreakOf } from '../assets/js/evlm/source.js';

const DIRS = [new URL('../docs/evlm/examples/', import.meta.url), new URL('../experiments/fast-sim/examples/', import.meta.url)];
// every file in the 1.0 form (the Fast Sim examples join when they are converted)
const files = DIRS.flatMap((d) => readdirSync(d).filter((n) => n.endsWith('.evlm')).map((n) => [n, readFileSync(new URL(n, d), 'utf8')]))
  .filter(([, t]) => /^(\s*%.*\n)*\s*evlm \d/.test(t));
const read = (n) => files.find(([f]) => f === n)[1];
const EXPR = new Set(['number', 'string', 'name', 'call', 'binary', 'unary', 'list', 'map', 'group']);

/** Every node with a span in a tree, as [node, path]. */
function nodes(root) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.span) out.push(n);
    for (const [k, v] of Object.entries(n)) if (k !== 'span' && typeof v === 'object') walk(v);
  };
  walk(root);
  return out;
}
/** A span's characters read again give the same node. */
function check(text, n) {
  const s = text.slice(...n.span);
  if (n.type === 'statement') {
    const t = parseEvlm(s, { fragment: true });
    return t.errors.length === 0 && t.items[0]?.name === n.name && formatExpr(t.items[0].value) === formatExpr(n.value);
  }
  if (EXPR.has(n.type)) {
    const t = parseEvlm(`x = ${s}`, { fragment: true });
    return t.errors.length === 0 && formatExpr(t.items[0].value) === formatExpr(n);
  }
  if (n.type === 'section') return s.startsWith(n.name) && /\bend$/.test(s);
  if (n.type === 'model' || n.type === 'for' || n.type === 'variants') return s.startsWith(n.type) && /\bend$/.test(s);
  if (n.type === 'fence') return /^`{3,}/.test(s) && /`{3,}$/.test(s);
  return true;
}

test('every node of every example points at the exact characters it was written with', () => {
  let count = 0;
  for (const [name, text] of files) {
    const tree = parseEvlm(text);
    assert.deepEqual(tree.errors.filter((e) => e.code === 'E113'), [], name);
    for (const n of nodes(tree.model)) {
      count++;
      assert.ok(check(text, n), `${name}:${n.line} ${n.type}: ${JSON.stringify(text.slice(...n.span).slice(0, 80))}`);
    }
  }
  assert.ok(count > 1500, `nodes checked: ${count}`);
});

test('spans are offsets in the original text, also with \\r\\n line breaks', () => {
  for (const [name, text] of files) {
    const crlf = text.replace(/\n/g, '\r\n'), tree = parseEvlm(crlf);
    for (const n of nodes(tree.model).filter((x) => x.type === 'statement')) assert.ok(check(crlf, n), `${name}:${n.line}`);
    assert.equal(applyEdits(crlf, []), crlf, 'no edit gives the same text, byte for byte');
    assert.equal(lineBreakOf(crlf), '\r\n');
  }
});

test('an argument edited inside a statement of several lines keeps the comments and every other character', () => {
  const text = read('pll_lab.evlm');
  const range = parseEvlm(text).model.items.find((i) => i.type === 'section' && i.name === 'parameters').statements.find((s) => s.name === 'range');
  assert.ok(range.span[1] - range.span[0] > 60 && sourceText(text, range).includes('% só aparece no DSOGI'), 'a statement of several lines with a comment inside');
  const max = argumentOf(range.value, 'max');
  assert.equal(sourceText(text, max), 'max=100');
  const edited = applyEdits(text, [{ span: max.value.span, text: '50' }]);
  assert.equal(edited.length, text.length - 1);
  assert.equal(edited.slice(0, max.value.span[0]), text.slice(0, max.value.span[0]));
  assert.equal(edited.slice(max.value.span[0] + 2), text.slice(max.value.span[1]));
  assert.match(edited, /max=50,\n\s+when=method == 'dsogi',  % só aparece no DSOGI/);
  const again = parseEvlm(edited).model.items.find((i) => i.type === 'section' && i.name === 'parameters').statements.find((s) => s.name === 'range');
  assert.equal(formatExpr(argumentOf(again.value, 'max').value), '50');
});

test('a statement is removed with its line and its trailing comment; edits that overlap are refused', () => {
  const text = read('buck_interleaved.evlm');
  const n = parseEvlm(text).model.items.find((i) => i.type === 'section' && i.name === 'parameters').statements.find((s) => s.name === 'N');
  const lines = lineRange(text, n.span);
  assert.match(text.slice(...lines), /^ {4}N = param\(4,.*% muda a topologia: a netlist é montada de novo\n$/);
  const removed = applyEdits(text, [{ span: lines, text: '' }]);
  assert.doesNotMatch(removed, /muda a topologia/);
  assert.match(removed, /parameters\n {4}Vdc = param/);
  assert.equal(indentAt(text, n.span[0]), '    ');
  const call = n.value;
  assert.equal(lineRange(text, call.span), null, 'the call shares its line with the name');
  assert.throws(() => applyEdits(text, [{ span: [n.span[0], n.span[1]], text: '' }, { span: [call.span[0], call.span[0] + 3], text: 'x' }]), /overlapping/);
  assert.equal(applyEdits(text, [{ span: [n.span[1], n.span[1]], text: '  % novo' }, { span: [n.span[0], n.span[0]], text: '' }]).includes(')  % novo'), true);
});

test('each IR item points at the statement it was written in, with the for index and the variants case', () => {
  const text = read('buck_interleaved.evlm');
  const r = expandEvlm(text);
  assert.ok(r.ok, JSON.stringify(r.errors));
  const top = r.ir.models[r.ir.root];
  const S = top.components.filter((c) => c.array === 'S');
  assert.deepEqual(S.map((c) => c.name), ['S(1)', 'S(2)', 'S(3)', 'S(4)']);
  for (const [i, c] of S.entries()) {
    assert.equal(sourceText(text, { span: c.source.span }), 'S(k) = switch(p=vin, n=sw(k), g=g(k))', c.name);
    assert.deepEqual(c.source.index, { k: i + 1 });
    assert.match(text.slice(...c.source.loops[0].span), /^for k = 1:N/);
  }
  assert.equal(top.components.find((c) => c.name === 'V1').source.index, undefined);
  assert.equal(sourceText(text, { span: top.parameters.L.source.span }), "L = param(10e-6, unit='H', min=0, label='Indutância de cada fase')");
  // variants: the component comes from the case of the value, and says so
  const pll = read('pll_lab.evlm');
  for (const method of ['srf', 'dsogi']) {
    const m = expandEvlm(pll, { values: { method } }).ir;
    const ctl = m.models[m.root].components.find((c) => c.name === 'CTL');
    assert.deepEqual(ctl.source.case, { param: 'method', value: method });
    assert.ok(sourceText(pll, { span: ctl.source.span }).startsWith('CTL = script('), method);
    assert.ok(ctl.source.line > (method === 'srf' ? 59 : 83), `${method}: line ${ctl.source.line}`);
  }
});
