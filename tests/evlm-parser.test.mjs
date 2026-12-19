// Reader of the .evlm 1.0 candidate (assets/js/evlm/parser.js, docs/evlm/GRAMATICA.md): the example files and every code snippet of the
// reference parse without errors; calls span lines; brackets are read as rows of items; syntax errors carry code, line, column and a
// message that says what to write instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseEvlm, listItems, evlmMessage, EVLM_SECTIONS } from '../assets/js/evlm/parser.js';

const DOCS = new URL('../docs/evlm/', import.meta.url);
const EX = new URL('examples/', DOCS);
const kinds = (r) => r.errors.map((e) => e.kind);

test('the example files parse without errors', () => {
  const files = readdirSync(EX).filter((n) => n.endsWith('.evlm'));
  assert.ok(files.length >= 2);
  for (const n of files) {
    const r = parseEvlm(readFileSync(new URL(n, EX), 'utf8'));
    if (n.includes('futuro')) assert.deepEqual(r.errors.map((e) => e.code), ['E114'], n);   // a sketch of a reserved section
    else assert.deepEqual(r.errors, [], n);
    assert.equal(r.version, 1, n);
    assert.ok(r.model?.items.length >= 3, n);
  }
});

test('the PLL example: sections, a multi-line param with a condition, variants with two cases', () => {
  const r = parseEvlm(readFileSync(new URL('pll_lab.evlm', EX), 'utf8'));
  const items = r.model.items;
  const params = items.find((i) => i.type === 'section' && i.name === 'parameters');
  const range = params.statements.find((s) => s.name === 'range');
  assert.equal(range.value.type, 'call');
  assert.equal(range.value.callee, 'param');
  assert.equal(range.value.args[0].value, 20);
  const when = range.value.kwargs.find((k) => k.name === 'when').value;
  assert.deepEqual([when.type, when.op, when.left.name, when.right.value], ['binary', '==', 'method', 'dsogi']);
  const choices = params.statements.find((s) => s.name === 'method').value.kwargs.find((k) => k.name === 'choices').value;
  assert.deepEqual(listItems(choices).map((v) => v.value), ['srf', 'dsogi']);
  const variants = items.find((i) => i.type === 'variants');
  assert.equal(variants.param, 'method');
  assert.deepEqual(variants.cases.map((c) => c.value.value), ['srf', 'dsogi']);
  const ctl = variants.cases[0].items.find((i) => i.type === 'section').statements[0].value;
  assert.deepEqual(listItems(ctl.kwargs.find((k) => k.name === 'args').value).map((v) => v.name), ['Kp', 'Ki', 'w0', 'Vpk', 'Ts']);
  assert.ok(variants.cases[0].items.some((i) => i.type === 'fence' && i.lang === 'evls' && i.target === 'functions'));
});

test('the buck example: map arguments of a C block, a submodel, fences with attributes', () => {
  const r = parseEvlm(readFileSync(new URL('buck_isr.evlm', EX), 'utf8'));
  const isr = r.model.items.find((i) => i.type === 'model');
  assert.equal(isr.name, 'isr');
  const pi = isr.items.find((i) => i.name === 'netlist').statements.find((s) => s.name === 'PI1').value;
  assert.deepEqual(pi.kwargs.find((k) => k.name === 'inputs').value.entries.map((e) => [e.key, e.value.name]), [['vo', 'adc'], ['vref', 'ref']]);
  assert.equal(pi.kwargs.find((k) => k.name === 'Ts').value.name, 'inherit');
  const fence = r.model.items.find((i) => i.type === 'fence');
  assert.deepEqual([fence.lang, fence.attrs.file], ['c', 'limit.c']);
  assert.match(fence.text, /^#include "limit\.h"/);
  const files = r.model.items.find((i) => i.name === 'files').statements;
  assert.deepEqual(files.map((s) => s.value.kwargs.find((k) => k.name === 'name').value.value), ['limit.h', 'observer.wasm']);
});

test('every evlm snippet of the reference parses (as a model body)', () => {
  const md = readFileSync(new URL('README.md', DOCS), 'utf8');
  const blocks = [];   // top-level Markdown code blocks with no language, read with the fence rule (a ```` block may hold ``` lines)
  for (let i = 0, lines = md.split('\n'); i < lines.length; i++) {
    const open = /^(`{3,})(.*)$/.exec(lines[i]);
    if (!open) continue;
    let j = i + 1;
    while (j < lines.length && !new RegExp(`^\`{${open[1].length},}\\s*$`).test(lines[j])) j++;
    if (open[1].length === 3 && !open[2].trim()) blocks.push(lines.slice(i + 1, j).join('\n'));
    i = j;
  }
  let tried = 0;
  for (const b of blocks) {
    if (/\.\.\.|←|^E1\d\d|^\{"/m.test(b) || b.startsWith('evlm ')) continue;
    tried++;
    const r = parseEvlm(b, { fragment: true });
    assert.deepEqual(r.errors.map((e) => `${e.line}:${e.col} ${e.message}`), [], b);
  }
  assert.ok(tried >= 10, `only ${tried} snippets checked`);
  const full = /^````\n(evlm 1\n[\s\S]*?)^````$/m.exec(md)[1];
  assert.deepEqual(parseEvlm(full).errors, [], 'minimal example');
});

test('brackets: comma lists, matrices, spaces as separators, rows on new lines', () => {
  const r = parseEvlm(`evlm 1
model m
  x = f(
    [1 -2],            % two elements
    [1 - 2],           % one element
    [P, Ts],
    [0 0; 15 -20],
    [a,
     b,],
    [1 2
     3 4],
  )
end`);
  assert.deepEqual(r.errors, []);
  const rows = r.model.items[0].value.args.map((a) => a.rows.map((row) => row.length));
  assert.deepEqual(rows, [[2], [1], [2], [2, 2], [2], [2, 2]]);
  assert.deepEqual(listItems(r.model.items[0].value.args[2]).map((v) => v.name), ['P', 'Ts']);
});

test('calls span lines with a trailing comma and comments between arguments; positions are 1-based', () => {
  const r = parseEvlm("evlm 1\nmodel m\n  ports\n    a = input()\n  end\n  p = param(\n    2,        % value\n    unit='V', % unit\n  )\nend\n");
  assert.deepEqual(r.errors, []);
  const p = r.model.items[1];
  assert.deepEqual([p.name, p.line, p.col, p.value.kwargs[0].name, p.value.kwargs[0].line], ['p', 6, 3, 'unit', 8]);
  assert.deepEqual([r.model.items[0].name, r.model.items[0].statements[0].name], ['ports', 'a']);
  assert.ok(r.comments.some((c) => c.text === '% value' && c.line === 7));
});

test('operators: precedence, right-associative power, unary minus, comparisons', () => {
  const r = parseEvlm('x = f(a + b*c^2^3 > -d && ~e)', { fragment: true });
  assert.deepEqual(r.errors, []);
  const e = r.items[0].value.args[0];
  assert.equal(e.op, '&&');
  assert.equal(e.left.op, '>');
  const pow = e.left.left.right.right;            // c^(2^3)
  assert.deepEqual([pow.op, pow.left.name, pow.right.op], ['^', 'c', '^']);
  assert.equal(e.left.right.op, '-');
  assert.equal(e.right.op, '~');
});

test('syntax errors say what to write instead', () => {
  const r = parseEvlm(`evlm 2
model m(a, b)
  # comment
  x = param(10k, True)
  y = f(4u7, 1meg)
  z = g(a=1, 2, a=3)
  w = h({a, b}, {c: 1, c: 2})
  ports
    a = input(
end`);
  const got = r.errors.map((e) => [e.code, e.kind, e.line]);
  for (const want of [['E113', 'versionTooNew', 1], ['E113', 'headerPorts', 2], ['E113', 'hashComment', 3], ['E113', 'siSuffix', 4],
    ['E113', 'pythonBool', 4], ['E105', 'positionalAfterKeyword', 6], ['E105', 'duplicateKeyword', 6], ['E113', 'listBraces', 7],
    ['E105', 'duplicateKey', 7], ['E113', 'unclosed', 9]]) {
    assert.ok(got.some((g) => g.join() === want.join()), `${want.join()} in ${JSON.stringify(got)}`);
  }
  const fixes = r.errors.filter((e) => e.kind === 'siSuffix').map((e) => e.params.fix);
  assert.deepEqual(fixes, ['10e3', '4.7e-6', '1e6']);
  assert.match(r.errors.find((e) => e.kind === 'listBraces').message, /\[a, b\]/);
});

test('missing version, unclosed fence, unknown line, text after end', () => {
  assert.ok(kinds(parseEvlm('model m\nend')).includes('version'));
  const fence = parseEvlm('evlm 1\nmodel m\n  ```c PI1\n  d = 1;\nend\n');
  assert.ok(kinds(fence).includes('unclosedFence'));
  const junk = parseEvlm('evlm 1\nmodel m\n  ports\n    a = input()\n  end\n  42\nend\nmore');
  assert.deepEqual(kinds(junk), ['expected', 'lineAfter']);
  assert.equal(junk.errors[0].line, 6);
});

test('fence text is literal: end, % and quotes inside do not end the model', () => {
  const r = parseEvlm("evlm 1\nmodel m\n  ```evls functions\n  function y = f(x) % it's\n    y = x;\n  end\n  ```\n  p = param(1)\nend\n");
  assert.deepEqual(r.errors, []);
  assert.equal(r.model.items[0].text, "function y = f(x) % it's\n  y = x;\nend");
  assert.equal(r.model.items[1].name, 'p');
});

test('messages in the three languages', () => {
  for (const lang of ['pt-BR', 'en', 'es']) {
    const r = parseEvlm('evlm 1\nmodel m\n  x = f(10k)\nend', { lang });
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0].message, /10e3/);
  }
  assert.match(evlmMessage('hashComment', {}, 'en'), /%/);
  assert.ok(EVLM_SECTIONS.includes('requirements'));
});

test('structural for: indexed instances and nets, a:b and a:step:b ranges; for outside a section is an error', () => {
  const r = parseEvlm(readFileSync(new URL('buck_interleaved.evlm', EX), 'utf8'));
  assert.deepEqual(r.errors, []);
  const loop = r.model.items.find((i) => i.name === 'netlist').statements.find((s) => s.type === 'for');
  assert.deepEqual([loop.variable, loop.range.start.value, loop.range.step, loop.range.stop.name], ['k', 1, null, 'N']);
  const s = loop.statements.find((st) => st.name === 'S');
  assert.deepEqual(s.index.map((x) => x.name), ['k']);
  const pin = s.value.kwargs.find((k) => k.name === 'n').value;
  assert.deepEqual([pin.type, pin.callee, pin.args[0].name], ['call', 'sw', 'k']);   // net sw(k): an indexed net, read as a call
  const n = r.model.items.find((i) => i.name === 'parameters').statements.find((st) => st.name === 'N');
  assert.equal(n.value.kwargs.find((k) => k.name === 'structural').value.name, 'true');
  const step = parseEvlm('netlist\n  for j = 0:2:8\n    for i = 1:3\n      X(i, j) = f(a=1)\n    end\n  end\nend', { fragment: true });
  assert.deepEqual(step.errors, []);
  const outer = step.items[0].statements[0];
  assert.deepEqual([outer.range.start.value, outer.range.step.value, outer.range.stop.value, outer.statements[0].type], [0, 2, 8, 'for']);
  assert.equal(outer.statements[0].statements[0].index.length, 2);
  assert.deepEqual(parseEvlm('for k = 1:3\n  x = f()\nend', { fragment: true }).errors.map((e) => e.kind), ['forOutside']);
});

test('reserved sections are read as text and reported as not supported yet (E114)', () => {
  for (const name of ['equations', 'events', 'initial', 'domain']) {
    const r = parseEvlm(`evlm 1\nmodel m\n  ${name}${name === 'domain' ? ' hydraulic' : ''}\n    when h <= 0 and v < 0\n      reinit(v, -e*v)\n    end\n    p.i + n.i = 0\n  end\n  x = param(1)\nend\n`);
    assert.deepEqual(r.errors.map((e) => [e.code, e.params.name, e.line]), [['E114', name, 3]], name);
    const node = r.model.items[0];
    assert.equal(node.type, 'reserved');
    assert.match(node.text, /reinit\(v, -e\*v\)/);
    assert.equal(r.model.items[1].name, 'x', 'the line after the reserved block is read normally');
  }
  const sm = parseEvlm(readFileSync(new URL('supervisor_futuro.evlm', EX), 'utf8'));
  const node = sm.model.items.find((i) => i.type === 'reserved');
  assert.deepEqual([node.name, node.head], ['statemachine', 'supervisor']);
  assert.equal(sm.model.items.at(-1), node, 'the nested state/entry ... end blocks close inside it');
  assert.equal(parseEvlm('evlm 1\nmodel m\n  initial = param(1)\nend').errors.length, 0, 'initial = ... is an ordinary name');
});

test('reserved values: bus(...) and dotted access, type= on ports', () => {
  const r = parseEvlm(readFileSync(new URL('inverter_bus.evlm', EX), 'utf8'));
  assert.deepEqual(r.errors, []);
  const m = r.model.items.find((i) => i.name === 'netlist').statements.find((s) => s.name === 'M');
  assert.equal(m.value.callee, 'bus');
  assert.deepEqual(m.value.kwargs.map((k) => k.name), ['vabc', 'iabc', 'Vdc', 'theta', 'temperature', 'fault']);
  const ctrl = r.model.items.find((i) => i.type === 'model');
  const port = ctrl.items.find((i) => i.name === 'ports').statements[0].value.kwargs[0];
  assert.deepEqual([port.name, port.value.name], ['type', 'bus']);
  const dq = ctrl.items.find((i) => i.name === 'netlist').statements[0].value.kwargs[0].value;
  assert.equal(dq.name, 'measurements.iabc');
  const fx = parseEvlm('x = input(type=fixed(16, 12))', { fragment: true }).items[0].value.kwargs[0].value;
  assert.deepEqual([fx.callee, fx.args.map((a) => a.value)], ['fixed', [16, 12]]);
});
