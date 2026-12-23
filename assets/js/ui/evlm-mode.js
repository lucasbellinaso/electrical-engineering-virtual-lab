// Highlighting of the proposed .evlm model language (docs/evlm/README.md) as a CodeMirror 6 legacy stream mode.
// Code inside Markdown-style fences (```evls init, ```c PI1, ```c file=x.h, ```base64 file=x.wasm ...) is handed to the mode of the
// fence's language, the way Markdown highlights code blocks: `evls`/`m` -> the EEVL Scripts (Octave) mode, `c`/`h` -> the C mode; any
// other language is shown as plain text. A fence closes on a line made only of at least as many backticks as opened it.
// Pure module: the inner modes are passed in (from the vendored CodeMirror: `octave`, `cLanguage`), so Node tests can drive it.

/** Words that open or close a block, and the reserved names of the model-level lines (title = text(...), simulation = transient(...)). */
export const EVLM_SECTIONS = Object.freeze(['evlm', 'model', 'end', 'ports', 'constants', 'parameters', 'states', 'scenarios', 'probes', 'netlist', 'layout', 'wires',
  'drawings', 'external', 'checks', 'requirements', 'files', 'variant', 'variants', 'case', 'for', 'equations', 'events', 'initial',
  'statemachine', 'domain', 'state', 'entry', 'exit', 'during', 'title', 'description', 'simulation', 'analysis', 'init', 'functions', 'post']);
/** Literal and reserved words (inherit, continuous, auto, none replace magic numbers; gnd is the reference net). Every other construct is a call (`name = kind(arg, key=value)`): the kind is styled by the `name(` rule and the name of a
 * keyword argument (`key=` inside parentheses, not `key==`) as an atom. */
export const EVLM_WORDS = Object.freeze(['true', 'false', 'inf', 'pi', 'none', 'inherit', 'continuous', 'auto', 'gnd']);
const SECTION = new Set(EVLM_SECTIONS), WORD = new Set(EVLM_WORDS);
const FENCE_OPEN = /^\s*(`{3,})\s*([A-Za-z0-9_+-]*)/, NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[a-zA-Zµ]?/;

function copy(mode, state) {
  if (!state || state === true) return state;
  if (mode?.copyState) return mode.copyState(state);
  const out = {};
  for (const [k, v] of Object.entries(state)) out[k] = Array.isArray(v) ? v.concat() : v;
  return out;
}

/** The legacy mode object for StreamLanguage.define. `languages` maps a fence language to a legacy mode (e.g. {evls: octave, c: cLanguage}). */
export function createEvlmMode({octave = null, c = null, languages = {}} = {}) {
  const inner = {evls: octave, m: octave, octave, c, h: c, ...languages};
  return {
    name: 'evlm',
    startState: () => ({fence: null, lang: '', mode: null, inner: null, depth: 0}),
    copyState: (s) => ({fence: s.fence, lang: s.lang, mode: s.mode, inner: s.mode ? copy(s.mode, s.inner) : null, depth: s.depth}),
    blankLine(s, indent) { if (s.mode?.blankLine) s.mode.blankLine(s.inner, indent); },
    token(stream, s) {
      if (s.fence) {
        if (stream.sol() && new RegExp(`^\\s*\`{${s.fence},}\\s*$`).test(stream.string)) { stream.skipToEnd(); s.fence = null; s.lang = ''; s.mode = null; s.inner = null; return 'keyword'; }
        if (!s.mode) { stream.skipToEnd(); return s.lang === 'base64' ? 'string' : null; }
        const at = stream.pos, style = s.mode.token(stream, s.inner);
        if (stream.pos === at) stream.next();   // a mode that consumed nothing must not stall the line
        return style;
      }
      if (stream.sol()) {
        const m = FENCE_OPEN.exec(stream.string);
        if (m && stream.string.slice(0, m.index + m[0].length).trim().startsWith('`')) {
          stream.skipToEnd();
          s.fence = m[1].length; s.lang = m[2].toLowerCase(); s.mode = inner[s.lang] ?? null;
          s.inner = s.mode?.startState ? s.mode.startState(0) : null;
          return 'keyword';
        }
      }
      if (stream.eatSpace()) return null;
      const ch = stream.peek();
      if (ch === '%') { stream.skipToEnd(); return 'comment'; }
      if (ch === "'" || ch === '"') {
        stream.next();
        for (;;) {
          const n = stream.next();
          if (n === undefined) break;
          if (n === ch) { if (stream.peek() === ch) { stream.next(); continue; } break; }
        }
        return 'string';
      }
      if (/[\d.+-]/.test(ch) && stream.match(NUMBER)) return 'number';
      const w = stream.match(/^[A-Za-z_][A-Za-z0-9_.]*/);
      if (w) {
        const word = w[0];
        if (s.depth > 0 && /^\s*=(?!=)/.test(stream.string.slice(stream.pos))) return 'atom';   // keyword argument (same color as true/false in the shared editor theme)
        if (SECTION.has(word)) return 'keyword';
        if (WORD.has(word)) return 'atom';
        if (stream.peek() === '(') return 'builtin';   // kind of the line: component, parameter, port, wire, drawing...
        return 'variableName';
      }
      const c = stream.next();
      if (c === '(' || c === '[' || c === '{') s.depth++;
      else if ((c === ')' || c === ']' || c === '}') && s.depth > 0) s.depth--;
      return null;
    },
  };
}
