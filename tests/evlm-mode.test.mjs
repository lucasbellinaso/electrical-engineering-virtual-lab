// Highlighting mode of the proposed .evlm language (assets/js/ui/evlm-mode.js) and the example files of docs/evlm/: fences hand their
// text to the C or EEVL Scripts mode, so `end` or `%` inside code never closes or comments an .evlm section; every fence is closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { StringStream, octave, cLanguage } from '../assets/vendor/codemirror/index.js';
import { createEvlmMode } from '../assets/js/ui/evlm-mode.js';

const mode = createEvlmMode({ octave, c: cLanguage });
/** [{line, tokens: [[text, style]]}] and the final state. */
function tokenize(text) {
  const state = mode.startState(), out = [];
  for (const line of text.split('\n')) {
    const tokens = [];
    if (!line.trim()) { mode.blankLine(state, 2); out.push({ line, tokens }); continue; }
    const s = new StringStream(line, 4, 2);
    while (!s.eol()) { const a = s.pos, style = mode.token(s, state); tokens.push([line.slice(a, s.pos), style]); s.start = s.pos; }
    out.push({ line, tokens });
  }
  return { lines: out, state };
}
const styleOf = (lines, lineText, tokenText) => lines.find((l) => l.line.trim() === lineText.trim())?.tokens.find(([t]) => t.trim() === tokenText)?.[1];
const EX = new URL('../docs/evlm/examples/', import.meta.url);

test('sections, attributes, types, strings, numbers and comments', () => {
  const { lines } = tokenize([
    "evlm 1   % EEVL",
    "model m(a, b)",
    "  parameters",
    "    Kp = 2.5e-3  min=0 group='PI'   % [V] gain",
    "  end",
    "  netlist",
    "    R1 = resistor(p=a, n=b, R=10) disabled",
    "  end",
    "end",
  ].join('\n'));
  assert.equal(styleOf(lines, 'model m(a, b)', 'model'), 'keyword');
  assert.equal(styleOf(lines, '    Kp = 2.5e-3  min=0 group=\'PI\'   % [V] gain', '2.5e-3'), 'number');
  assert.equal(styleOf(lines, '    Kp = 2.5e-3  min=0 group=\'PI\'   % [V] gain', 'group'), 'atom');
  assert.equal(styleOf(lines, '    Kp = 2.5e-3  min=0 group=\'PI\'   % [V] gain', "'PI'"), 'string');
  assert.equal(styleOf(lines, '    Kp = 2.5e-3  min=0 group=\'PI\'   % [V] gain', '% [V] gain'), 'comment');
  assert.equal(styleOf(lines, '    R1 = resistor(p=a, n=b, R=10) disabled', 'resistor'), 'builtin');
  assert.equal(styleOf(lines, '    R1 = resistor(p=a, n=b, R=10) disabled', 'disabled'), 'atom');
});

test('code in fences goes to the C and EEVL Scripts modes; end and % inside do not belong to the .evlm', () => {
  const { lines, state } = tokenize([
    'model m',
    '  ```c PI1',
    '  float e = vref - vo; /* end */',
    '  int pct = 5 % 3;',
    '  ```',
    '  ```evls functions',
    '  function y = f(x)',
    '    y = x; % end',
    '  end',
    '  ```',
    '  ```base64 file=x.wasm sha256=00',
    '  AGFzbQEAAAA=',
    '  ```',
    'end',
  ].join('\n'));
  assert.equal(styleOf(lines, '```c PI1', '```c PI1'), 'keyword');
  const cLine = lines.find((l) => l.line.includes('float e'));
  assert.ok(cLine.tokens.some(([t, s]) => t === 'float' && s === 'type'), JSON.stringify(cLine.tokens));
  assert.ok(cLine.tokens.some(([t, s]) => t.includes('end') && s === 'comment'), 'C comment');
  const mod = lines.find((l) => l.line.includes('pct')).tokens.find(([t]) => t === '%');
  assert.notEqual(mod?.[1], 'comment', '% is the C operator, not an .evlm comment');
  const fnEnd = lines.find((l) => l.line === '  end' && lines.indexOf(l) > 5);
  assert.equal(fnEnd.tokens.find(([t]) => t === 'end')[1], 'keyword', 'end of the script function, styled by the Octave mode');
  assert.equal(styleOf(lines, 'AGFzbQEAAAA=', 'AGFzbQEAAAA='), 'string');
  assert.equal(state.fence, null, 'every fence closed');
});

test('the example files of docs/evlm close every fence and highlight their C and scripts', () => {
  const files = readdirSync(EX).filter((n) => n.endsWith('.evlm'));
  assert.ok(files.length >= 2);
  for (const n of files) {
    const text = readFileSync(new URL(n, EX), 'utf8');
    const { lines, state } = tokenize(text);
    assert.equal(state.fence, null, `${n}: open fence at the end`);
    assert.match(lines[0].line, /^evlm \d+/, `${n}: version line first`);
    const opened = lines.filter((l) => /^\s*```[a-z]/.test(l.line)).length, closed = lines.filter((l) => /^\s*```\s*$/.test(l.line)).length;
    assert.equal(opened, closed, n);
  }
});
