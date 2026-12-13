// Analysis directives that wrap a run instead of describing the circuit: `.step`, `.meas`, `.ic` and `.nodeset`. Pure text work.
//   .step [lin|dec|oct] param <name> <start> <stop> <inc|points>      sweeps a `.param` (re-expanding the netlist at every value)
//   .step [lin|dec|oct] <R|C|L|V|I name> <start> <stop> <inc|points>   sweeps the value of one element (V/I: its DC value)
//   .step [param] <name> list <v1> <v2> ...                            explicit values
//   .meas ...                                                          see measure.js
//   .ic v(node)=<volts> ...                                            node voltages forced in the t = 0 operating point (transient)
//   .options tsave=<s>                                interval between the recorded points of a transient (0 = all); ngspice ignores it
//   .nodeset v(node)=<volts> ...                                       starting guess of the DC Newton iteration (a hint, never a constraint)
// extractDirectives(text) blanks those cards (line numbers stay) and returns them parsed, with `diagnostics` for what is wrong.
import {parseNumber} from '../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {splitTokens} from './netlist-expand.js';
import {parseMeasure} from './measure.js';

export const STEP_LIMITS = Object.freeze({maxValues: 200});
const NAMES = new Set(['.step', '.meas', '.measure', '.ic', '.nodeset', '.print', '.options', '.option']);
const num = (s) => { const v = parseNumber(String(s)); if (!Number.isFinite(v)) throw new Error('not finite'); return v; };

/** Values of a `.step` sweep: lin (start..stop by inc), dec / oct (points per decade / octave), or an explicit list. */
export function stepValues({sweep, start, stop, inc, list}) {
  if (list) return list;
  if (!(stop >= start)) throw {code: 'step-range', message: '.step: stop must not be below start.'};
  const out = [];
  if (sweep === 'lin') {
    if (!(inc > 0)) throw {code: 'step-range', message: '.step: the increment must be > 0.'};
    const n = Math.floor((stop - start) / inc * (1 + 1e-9)) + 1;
    if (n > STEP_LIMITS.maxValues) throw {code: 'step-limit', message: `.step has ${n} values (limit ${STEP_LIMITS.maxValues}).`};
    for (let k = 0; k < n; k++) out.push(start + k * inc);
  } else {
    if (!(start > 0) || !(Number.isInteger(inc) && inc >= 1)) throw {code: 'step-range', message: `.step ${sweep}: start must be > 0 and the points a whole number >= 1.`};
    const base = sweep === 'dec' ? 10 : 2, n = Math.floor(Math.log(stop / start) / Math.log(base) * inc * (1 + 1e-9)) + 1;
    if (n > STEP_LIMITS.maxValues) throw {code: 'step-limit', message: `.step has ${n} values (limit ${STEP_LIMITS.maxValues}).`};
    for (let k = 0; k < n; k++) out.push(start * base ** (k / inc));
  }
  return out;
}

function parseStep(tokens) {
  const bad = (message, code = 'step-syntax') => { throw {code, message}; };
  let t = tokens.slice(1), sweep = 'lin';
  if (t.length && /^(lin|dec|oct)$/i.test(t[0])) { sweep = t[0].toLowerCase(); t = t.slice(1); }
  let kind = 'element';
  if (t.length && t[0].toLowerCase() === 'param') { kind = 'param'; t = t.slice(1); }
  if (t.length < 3) bad('Expected .step [lin|dec|oct] [param] <name> <start> <stop> <inc>  or  .step <name> list <v1> <v2> ...');
  const name = t[0];
  if (kind === 'element' && !/^[RCLVI][\w.$]*$/i.test(name)) kind = 'param';   // a bare name that is not an element is a parameter (LTspice style)
  if (kind === 'param' && !/^[A-Za-z_][\w.$]*$/.test(name)) bad(`Invalid parameter name "${name}".`);
  const read = (s) => { try { return num(s); } catch { return bad(`Invalid number "${s}" in .step.`, 'step-number'); } };
  if (t[1].toLowerCase() === 'list') {
    if (t.length < 3) bad('.step list needs at least one value.');
    const list = t.slice(2).map(read);
    if (list.length > STEP_LIMITS.maxValues) bad(`.step has ${list.length} values (limit ${STEP_LIMITS.maxValues}).`, 'step-limit');
    return {kind, name, values: stepValues({list}), sweep: 'list'};
  }
  if (t.length !== 4) bad('Expected .step [lin|dec|oct] [param] <name> <start> <stop> <inc>.');
  const [start, stop, inc] = [read(t[1]), read(t[2]), read(t[3])];
  return {kind, name, values: stepValues({sweep, start, stop, inc}), sweep};
}

function parseNodeValues(tokens, what) {
  const out = {};
  for (const w of tokens.slice(1)) {
    const m = /^v\(([^()]+)\)=(.+)$/i.exec(w);
    if (!m) throw {code: 'ic-syntax', message: `Expected ${what} v(<node>)=<volts>, got "${w}".`};
    let v; try { v = num(m[2]); } catch { throw {code: 'ic-number', message: `Invalid number "${m[2]}" in ${what}.`}; }
    out[m[1].trim().toLowerCase()] = v;
  }
  if (!Object.keys(out).length) throw {code: 'ic-syntax', message: `Expected ${what} v(<node>)=<volts> ...`};
  return out;
}

/** Value in seconds of a `.options tsave=<s>` card. Throws {code, message}. */
export function parseTsave(card) {
  const raw = card.slice(card.indexOf('=') + 1).trim();
  const v = parseNumber(raw);
  if (!Number.isFinite(v) || v < 0) throw {code: 'tsave-number', message: `.options tsave: invalid interval "${raw}".`};
  return v;
}

/**
 * extractDirectives(text) -> {text, step, measures, ic, nodeset, diagnostics}. `text` has the directive cards replaced by `*` lines
 * (same line numbers). `step`: {kind:'param'|'element', name, values, sweep} | null; `measures`: parsed `.meas` cards; `ic` / `nodeset`:
 * {node (lower case): volts}. diagnostics: [{line, severity:'error', code, message}].
 */
export function extractDirectives(text) {
  const diagnostics = [], measures = [], prints = [];
  let step = null, ic = {}, nodeset = {}, tsave;
  const lines = translateMicroSign(String(text).replace(/\r\n?/g, '\n'), true).split('\n');
  const clean = (i) => { const l = lines[i], c = endOfLineCommentStart(l); return (c >= 0 ? l.slice(0, c) : l).trim(); };
  for (let i = 1; i < lines.length; i++) {
    const first = clean(i);
    if (!first || first[0] === '*' || first[0] === ';') continue;
    const head = first.split(/\s+/)[0].toLowerCase();
    if (!NAMES.has(head)) continue;
    let card = first; const cont = [];
    while (i + 1 < lines.length && clean(i + 1).startsWith('+')) { i++; cont.push(i); card += ' ' + clean(i).slice(1); }
    const start = i - cont.length, line = start + 1;
    const option = head === '.options' || head === '.option';
    if (option && !/^\.options?\s+tsave\s*=\s*\S+$/i.test(card)) continue;   // other options stay for the parser to report
    lines[start] = '*'; for (const k of cont) lines[k] = '*';
    const tokens = splitTokens(card);
    try {
      if (option) {
        if (tsave !== undefined) throw {code: 'duplicate-tsave', message: 'Only one .options tsave is supported.'};
        tsave = parseTsave(card);
      } else if (head === '.step') {
        if (step) throw {code: 'duplicate-step', message: 'Only one .step card is supported.'};
        step = parseStep(tokens);
      } else if (head === '.meas' || head === '.measure') {
        const m = parseMeasure(tokens);
        if (measures.some((x) => x.name.toLowerCase() === m.name.toLowerCase())) throw {code: 'duplicate-meas', message: `Duplicate measure name "${m.name}".`};
        measures.push({...m, line});
      } else if (head === '.ic') ic = {...ic, ...parseNodeValues(tokens, '.ic')};
      else if (head === '.nodeset') nodeset = {...nodeset, ...parseNodeValues(tokens, '.nodeset')};
      else {
        if (tokens.length < 3 || !['op', 'dc', 'ac', 'tran'].includes(tokens[1].toLowerCase())) throw {code: 'print-syntax', message: 'Expected .print op|dc|ac|tran <output expression> ...'};
        prints.push({analysis: tokens[1].toLowerCase(), expressions: tokens.slice(2).map(x => x.replace(/^\{([\s\S]*)\}$/, '$1')), line});
      }
    } catch (e) {
      if (!e?.code) throw e;
      diagnostics.push({line, severity: 'error', code: e.code, message: e.message});
    }
  }
  return {text: lines.join('\n'), step, measures, prints, ic, nodeset, tsave, diagnostics};
}

/**
 * Netlist text with the value of element `name` set to `value`: R / C / L (the value field) and V / I (the DC value: `DC x` or a plain
 * number; waveform-only sources have no DC value to sweep). Throws {code, message}.
 */
export function setElementValue(text, name, value) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i');
  const k = lines.findIndex((l, i) => i > 0 && re.test(l));
  if (k < 0) throw {code: 'step-element', message: `.step: element "${name}" is not in the circuit.`};
  if (k + 1 < lines.length && /^\s*\+/.test(lines[k + 1])) throw {code: 'step-element', message: `.step: "${name}" spans several lines; put it on one line.`};
  const tok = lines[k].trim().split(/\s+/), kind = name[0].toUpperCase(), v = String(Number(value.toPrecision(15)));
  if ('RCL'.includes(kind)) {
    if (tok.length < 4) throw {code: 'step-element', message: `.step: "${name}" has no value to sweep.`};
    tok[3] = v;
  } else {
    const d = tok.findIndex((w, i) => i >= 3 && w.toLowerCase() === 'dc');
    if (d >= 0 && tok[d + 1] !== undefined) tok[d + 1] = v;
    else if (tok.length >= 4 && /^[-+.\d]/.test(tok[3])) tok[3] = v;
    else throw {code: 'step-element', message: `.step: "${name}" has no DC value to sweep (waveform source).`};
  }
  lines[k] = tok.join(' ');
  return lines.join('\n');
}
