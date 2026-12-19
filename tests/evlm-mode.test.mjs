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

test('sections, kinds, keyword arguments, conditions, strings, numbers and comments', () => {
  const P = "    Kp = param(2.5e-3, unit='V', min=0, when=method=='srf', group='PI')   % gain";
  const { lines } = tokenize([
    "evlm 1   % EEVL",
    "model m(a, b)",
    "  parameters",
    P,
    "  end",
    "  netlist",
    "    R1 = resistor(p=a, n=b, R=10, disabled=true)",
    "  end",
    "  simulation = transient(tStop=0.02)",
    "end",
  ].join('\n'));
  assert.equal(styleOf(lines, 'model m(a, b)', 'model'), 'keyword');
  assert.equal(styleOf(lines, P, 'param'), 'builtin');
  assert.equal(styleOf(lines, P, '2.5e-3'), 'number');
  assert.equal(styleOf(lines, P, 'unit'), 'atom');
  assert.equal(styleOf(lines, P, 'when'), 'atom');
  assert.equal(styleOf(lines, P, 'method'), 'variableName', 'left side of == is a value, not a keyword argument');
  assert.equal(styleOf(lines, P, "'PI'"), 'string');
  assert.equal(styleOf(lines, P, '% gain'), 'comment');
  assert.equal(styleOf(lines, '    R1 = resistor(p=a, n=b, R=10, disabled=true)', 'resistor'), 'builtin');
  assert.equal(styleOf(lines, '    R1 = resistor(p=a, n=b, R=10, disabled=true)', 'disabled'), 'atom');
  assert.equal(styleOf(lines, '    R1 = resistor(p=a, n=b, R=10, disabled=true)', 'true'), 'atom');
  assert.equal(styleOf(lines, '    R1 = resistor(p=a, n=b, R=10, disabled=true)', 'R1'), 'variableName', 'name before = outside a call');
  assert.equal(styleOf(lines, '  simulation = transient(tStop=0.02)', 'simulation'), 'keyword');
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

test('the example files follow the rule: name = kind(...) (a call may span lines), a block line, end or a fence', () => {
  const BLOCK = /^(evlm \d+|model \w+|(ports|constants|parameters|states|probes|netlist|layout|wires|drawings|external|checks|requirements|files)|variants \w+|case .+|for \w+ = .+|end)$/;
  const LINE = /^[A-Za-z_]\w*(\([^=]*\))?\s*=\s*[A-Za-z_][\w.]*\(.*\)$/s;
  const RESERVED = /^(equations|events|initial|statemachine|domain)\b(?!\s*=)/, OPENERS = /^(state|entry|exit|during|when|for|if|while|function)\b/;
  const strip = (raw) => raw.replace(/('[^']*'|"[^"]*")|\s*%.*$/g, (m, s) => s ?? '').trim();   // comment outside quotes
  const depth = (s) => [...s.replace(/'[^']*'|"[^"]*"/g, '')].reduce((d, c) => d + ('([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0), 0);
  for (const n of readdirSync(EX).filter((f) => f.endsWith('.evlm'))) {
    let fence = 0, open = '', level = 0, reserved = -1;   // reserved: nesting depth inside a reserved section (kept as text)
    for (const raw of readFileSync(new URL(n, EX), 'utf8').split('\n')) {
      if (reserved >= 0) { const w = raw.trim(); if (/^end\b/.test(w)) reserved--; else if (OPENERS.test(w)) reserved++; continue; }
      if (!open && RESERVED.test(raw.trim())) { reserved = 0; continue; }
      const ticks = /^\s*(`{3,})/.exec(raw);
      if (fence) { if (ticks && ticks[1].length >= fence && !raw.trim().slice(ticks[1].length)) fence = 0; continue; }
      if (ticks && !open) { fence = ticks[1].length; continue; }
      const line = strip(raw);
      if (!line) continue;
      open = open ? `${open} ${line}` : line; level += depth(line);
      if (level > 0) continue;                       // a call still open: join the next line
      assert.equal(level, 0, `${n}: unbalanced "${open}"`);
      assert.ok(BLOCK.test(open) || LINE.test(open), `${n}: "${open}"`);
      open = '';
    }
    assert.equal(open, '', `${n}: call not closed`);
  }
});
