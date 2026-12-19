// Automatic formatter of .evlm (assets/js/evlm/format.js): the example files are already formatted; formatting twice changes nothing;
// formatting never changes the tree or drops a comment; long calls break one argument per line, short ones join; operators, lists and
// maps get one spelling; comment text is kept as written; a text with syntax errors comes back unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { formatEvlm, formatExpr } from '../assets/js/evlm/format.js';
import { parseEvlm } from '../assets/js/evlm/parser.js';

const EX = new URL('../docs/evlm/examples/', import.meta.url);
const examples = readdirSync(EX).filter((n) => n.endsWith('.evlm')).map((n) => [n, readFileSync(new URL(n, EX), 'utf8')]);
/** The tree without positions, comments or fence indentation: what the model means. */
const meaning = (text) => JSON.stringify(parseEvlm(text).model, (k, v) => (['line', 'col', 'endLine', 'span'].includes(k) ? undefined : v));
const commentTexts = (text) => parseEvlm(text).comments.map((c) => c.text.trim()).sort();

test('the example files are already formatted', () => {
  for (const [n, text] of examples) {
    const r = formatEvlm(text);
    assert.deepEqual(r.errors.map((e) => e.code).filter((c) => c !== 'E114'), [], n);
    assert.equal(r.text, text, n);
    assert.equal(r.changed, false, n);
  }
});

test('formatting is idempotent and keeps the meaning and every comment', () => {
  const messy = `evlm 1   %   header
%  file comment

model   m
  ports   % ports
    a = input( )
    y=output(unit='V')
  end
  p = param( 2*pi*f ,unit = 'Hz' , when = k==1  ,)
  q = param(
    1,     % one
    % before label
    label='Q',
  )   % after
  m2 = f([0 0 ; 15 -20], [P , Ts], {a : b}, -x^2, (a+b)*c)


  netlist
    R1 = resistor(p=a, n=gnd, R=1e3)
  end
end
`;
  const once = formatEvlm(messy);
  assert.deepEqual(once.errors, []);
  assert.equal(formatEvlm(once.text).text, once.text, 'idempotent');
  assert.equal(meaning(once.text), meaning(messy), 'same tree');
  assert.deepEqual(commentTexts(once.text), commentTexts(messy), 'same comments');
  assert.equal(once.text, `evlm 1  %   header
%  file comment

model m
  ports  % ports
    a = input()
    y = output(unit='V')
  end
  p = param(2*pi*f, unit='Hz', when=k == 1)
  q = param(
    1,  % one
    % before label
    label='Q',
  )  % after
  m2 = f([0 0; 15 -20], [P, Ts], {a: b}, -x^2, (a + b)*c)

  netlist
    R1 = resistor(p=a, n=gnd, R=1e3)
  end
end
`);
});

test('a call longer than the width breaks one argument per line; a short multi-line call without comments joins', () => {
  const long = `evlm 1\nmodel m\n  x = block(${Array.from({ length: 12 }, (_, i) => `argument${i}=${i}`).join(', ')})\nend\n`;
  const out = formatEvlm(long).text.split('\n');
  assert.equal(out[2], '  x = block(');
  assert.equal(out[3], '    argument0=0,');
  assert.equal(out[14], '    argument11=11,');
  assert.equal(out[15], '  )');
  const short = formatEvlm('evlm 1\nmodel m\n  x = f(\n    a=1,\n    b=2,\n  )\nend\n').text;
  assert.equal(short, 'evlm 1\nmodel m\n  x = f(a=1, b=2)\nend\n');
  const narrow = formatEvlm('evlm 1\nmodel m\n  x = f(a=1, b=2)\nend\n', { width: 10 }).text;
  assert.match(narrow, /x = f\(\n {4}a=1,\n {4}b=2,\n {2}\)/);
});

test('fences keep their text and are re-indented with the block', () => {
  const src = 'evlm 1\nmodel m\nvariants k\ncase 1\n```evls functions\nfunction y = f(x)\n  y = x; % end\nend\n```\nend\nend\n';
  const out = formatEvlm(src).text;
  assert.equal(out, 'evlm 1\nmodel m\n  variants k\n    case 1\n      ```evls functions\n      function y = f(x)\n        y = x; % end\n      end\n      ```\n  end\nend\n');
});

test('a text with syntax errors comes back unchanged, with the errors', () => {
  const bad = 'evlm 1\nmodel m\n  x = f(10k)\nend\n';
  const r = formatEvlm(bad);
  assert.equal(r.text, bad);
  assert.equal(r.changed, false);
  assert.equal(r.errors[0].kind, 'siSuffix');
});

test('expressions: one spelling for operators, lists, maps and strings', () => {
  const e = (s) => formatExpr(parseEvlm(`x = ${s}`, { fragment: true }).items[0].value);
  assert.equal(e('a+b*c'), 'a + b*c');
  assert.equal(e("method=='srf'&&on"), "method == 'srf' && on");
  assert.equal(e('[1,2;3,4]'), '[1 2; 3 4]');
  assert.equal(e('[a b]'), '[a, b]');
  assert.equal(e('{x:1,y:z}'), '{x: 1, y: z}');
  assert.equal(e('"it\'s"'), "'it''s'");
  assert.equal(e('f(a,b=2)'), 'f(a, b=2)');
});

test('for blocks and indexed names are formatted', () => {
  const out = formatEvlm('evlm 1\nmodel m\n  netlist\n  for k=1 : 2:N   % loop\n  S( k )=switch(p=a,n=sw(k))\n  end\n  end\nend\n').text;
  assert.equal(out, 'evlm 1\nmodel m\n  netlist\n    for k = 1:2:N  % loop\n      S(k) = switch(p=a, n=sw(k))\n    end\n  end\nend\n');
});
