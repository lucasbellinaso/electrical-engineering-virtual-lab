// Netlist <-> graph synchronisation of the analog package (docs/VISUAL-EDITOR.md section 4). EXPERIMENTAL, no DOM,
// no eval/Function. Graph -> text: layoutLines/analysisLines (used by buildNetlist(doc,{layout:true})).
// Text -> graph: parseNetlistText (analogDomain.parse). Numbers and tokens come from the solver's tokenizer
// (tokenizeLine, endOfLineCommentStart, translateMicroSign, parseNumber via parseSpiceNumber); .tran is validated by
// linear-transient.js validateTran. NOTE: analog.js and this module import each other; nothing here may use analog.js
// values at module-evaluation time (only inside functions).
import {tokenizeLine} from '../../../vendor/spice-ts/solver/dist/parser/tokenizer.js';
import {endOfLineCommentStart} from '../../../vendor/spice-ts/solver/dist/parser/end-of-line-comment.js';
import {translateMicroSign} from '../../../vendor/spice-ts/solver/dist/parser/micro-sign.js';
import {validateTran} from '../../circuits/linear-transient.js';
import {LINEAR_NETLIST_LIMITS} from '../../circuits/linear-netlist.js';
import {DIODE_DEFAULTS} from '../../circuits/diode-model.js';
import {ANALOG_DOMAIN_ID, METER_RESISTANCE, SPICE_FORMAT_RELTOL, VGND_STYLES, analogDomain, buildNetlist, formatSpiceNumber, getDescriptor, parseSpiceNumber, validDesignator, validateParams, DEFAULT_TITLE} from './analog.js?v=1.1.113';
import {FORMAT_VERSION, WIRE_PREFIX, JUNCTION_PREFIX, EditorError, checkComponentId, computeNets, createRegistry, endpointPosition, nextId, portsOf, resolveParams, transformPoint, validateState} from '../document.js?v=1.1.113';
import {followEnds, isOrthogonalPath, orthogonalizePath, samePoint, simplifyPath} from '../wire-geometry.js?v=1.1.113';
import {routeOrthogonal} from '../view/wire-route.js?v=1.1.113';

/** Ports of one net closer than this (Manhattan, px) are joined by a new wire; farther clusters get net labels named after the node. */
export const WIRE_MAX_DISTANCE = 200;
/** Gap (px) kept free around automatically placed components. */
export const PLACE_MARGIN = 20;
/** Search radius (px) of the automatic placement around its target. */
export const PLACE_RADIUS = 300;

const KIND_TYPES = ['vgnd', 'voltmeter', 'vprobe', 'ammeter'];
const CARD_TYPES = {R: 'resistor', C: 'capacitor', L: 'inductor', V: 'vsource', I: 'isource', D: 'diode', E: 'opamp_no_power', M: 'n_channel_e_mosfet_transistor', Q: 'npn_bipolar_transistor'};
const MOS_TYPE = {NMOS: 'n_channel_e_mosfet_transistor', PMOS: 'p_channel_e_mosfet_transistor'};
const BJT_TYPE = {NPN: 'npn_bipolar_transistor', PNP: 'pnp_bipolar_transistor'};
/** Nodes of a card in editor port order (E: out inp inn; M: d g s). */
const cardNodes = (t) => (t[0][0].toUpperCase() === 'E' ? [t[1], t[3], t[4]] : 'MQ'.includes(t[0][0].toUpperCase()) ? t.slice(1, 4) : t.slice(1, 3));
const NODE_RE = /^[A-Za-z0-9_.$:-]{1,64}$/;
const INT_RE = /^-?\d+$/;
const ROT_RE = /^r(0|90|180|270)$/;
const PULSE_ARGS = ['v1', 'v2', 'td', 'tr', 'tf', 'pw', 'per'], SIN_ARGS = ['vo', 'va', 'freq', 'td', 'theta', 'phase'];
const lc = (s) => s.toLowerCase();
const nz = (n) => n + 0; // -0 -> 0
/** Note text <-> one whitespace-free token of a `* @note` line: percent-encoded, spaces written as `_` (a literal `_` is %5F). */
export const encodeNoteText = (t) => encodeURIComponent(String(t)).replace(/_/g, '%5F').replace(/%20/g, '_');
export const decodeNoteText = (tok) => { try { return decodeURIComponent(tok.replace(/_/g, '%20')); } catch { return null; } };
const close = (a, b) => a === b || Math.abs(a - b) <= SPICE_FORMAT_RELTOL * Math.abs(b);

/* ============================== graph -> text ============================== */

const fmtNum = (v) => { try { return formatSpiceNumber(v); } catch { return String(v); } };
const placeText = (c) => `${nz(c.position.x)} ${nz(c.position.y)} r${c.rotation}${c.mirror ? ' m' : ''}`;
const endText = (e) => e.componentId !== undefined ? `${e.componentId}.${e.portId}` : e.junctionId !== undefined ? e.junctionId : '-';
const specActive = (spec, params) => !spec.modes || spec.modes.includes(params.mode);

/** `.op`, `.ac`, `.tran` lines of meta.analysis ({op?:true, ac?:{sweep,points,fstart,fstop}, tran?:{tstep,tstop,tstart?,tmax?,uic?}}). */
export function analysisLines(a) {
  if (!a || typeof a !== 'object') return [];
  const out = [];
  if (a.op) out.push('.op');
  if (a.ac) out.push(`.ac ${a.ac.sweep} ${a.ac.points} ${fmtNum(a.ac.fstart)} ${fmtNum(a.ac.fstop)}`);
  if (a.tran) {
    const t = a.tran, parts = ['.tran', fmtNum(t.tstep), fmtNum(t.tstop)];
    if ((t.tstart ?? 0) !== 0 || (t.tmax ?? 0) !== 0) parts.push(fmtNum(t.tstart ?? 0));
    if ((t.tmax ?? 0) !== 0) parts.push(fmtNum(t.tmax));
    if (t.uic) parts.push('UIC');
    out.push(parts.join(' '));
  }
  return out;
}

/**
 * Structured layout comments of a document, canonical order: placements in component order (`@pos`/`@label`/`@ground`/`@note <id> <x> <y> r<rot> <size> <text>` for text notes),
 * `@display` (only components with hidden labels, keys as stored), `@params` (INACTIVE parameters that differ from the default,
 * e.g. `dc` of a PULSE source: they have no card syntax), `@junction`, `@wire <id> <from> <to> <x1> <y1> ... <xn> <yn>`
 * (from/to: `comp.port`, a junction id, or `-` for a free point; the points are the full polyline).
 */
export function layoutLines(doc) {
  const st = doc.state, out = [];
  for (const c of st.components) {
    const kind = getDescriptor(c.type)?.netlist?.kind;
    if (kind === 'ground') out.push(`* @ground ${c.id} ${placeText(c)}`);
    else if (kind === 'label') out.push(`* @label ${c.id} ${c.params.name} ${placeText(c)}`);
    else if (kind === 'note') out.push(`* @note ${c.id} ${nz(c.position.x)} ${nz(c.position.y)} r${c.rotation} ${c.params.size} ${encodeNoteText(c.params.text)}`);
    else out.push(`* @pos ${c.id} ${placeText(c)}`);
  }
  for (const c of st.components) {
    const d = getDescriptor(c.type);
    if (d?.netlist?.tag) out.push(`* @kind ${c.id} ${c.type}${c.type === 'vgnd' && c.params.style !== VGND_STYLES[0] ? ' style=' + c.params.style : ''}`);
  }
  for (const c of st.components) {
    if (!c.display) continue;
    const keys = ['name', 'value'].filter((k) => c.display[k] !== undefined);
    out.push(`* @display ${c.id} ${keys.map((k) => `${k}=${c.display[k] ? 1 : 0}`).join(' ')}`.trimEnd());
  }
  for (const c of st.components) {
    const d = getDescriptor(c.type);
    if (d?.netlist?.kind !== 'card') continue;
    const items = [];
    for (const [k, spec] of Object.entries(d.parameterSchema)) {
      if (k === 'mode' || specActive(spec, c.params)) continue;
      const v = c.params[k];
      if (spec.type === 'pairs') { if (typeof v === 'string' && /^[^\s,]+( [^\s,]+)*$/.test(v) && v !== defaultText(spec)) items.push(`${k}=${v.replace(/ /g, ',')}`); continue; }
      if (v !== undefined && v !== (spec.default)) items.push(`${k}=${typeof v === 'number' ? fmtNum(v) : v}`);
    }
    if (items.length) out.push(`* @params ${c.id} ${items.join(' ')}`);
  }
  for (const j of st.junctions) out.push(`* @junction ${j.id} ${nz(j.position.x)} ${nz(j.position.y)}`);
  for (const w of st.wires) {
    const pts = doc.wirePoints(w.id);
    out.push(`* @wire ${w.id} ${endText(w.from)} ${endText(w.to)} ${pts.map((p) => `${nz(p.x)} ${nz(p.y)}`).join(' ')}`);
  }
  return out;
}
const defaultText = (spec) => spec.default.flatMap((p) => p.map(fmtNum)).join(' ');

/* ============================== text -> graph ============================== */

let cachedRegistry = null;
const defaultRegistry = () => (cachedRegistry ??= createRegistry([analogDomain]));

/** Lexical pass: title, logical cards (continuations joined, comments stripped) and `* @name args` directives. */
function lex(text, D) {
  const lines = translateMicroSign(text.replace(/\r\n?/g, '\n'), true).split('\n');
  const cards = [], dirs = [];
  let ended = false, last = null;
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i], t = raw.trim();
    if (!t) continue;
    if (t[0] === '*') {
      const m = /^\*\s*@([A-Za-z]+)(?:\s+(.*))?$/.exec(t);
      if (m) dirs.push({line: i + 1, name: m[1].toLowerCase(), args: (m[2] ?? '').split(/\s+/).filter(Boolean)});
      continue;
    }
    if (t[0] === ';') continue;
    const cut = endOfLineCommentStart(raw), body = raw.slice(0, cut).trim();
    if (!body) continue;
    const column = raw.indexOf(body[0]) + 1;
    if (body[0] === '+') {
      if (last) last.text += ' ' + body.slice(1).trim();
      else D(i + 1, 'error', 'orphan-continuation', 'Continuation line without a card.', column);
      continue;
    }
    if (ended) { D(i + 1, 'error', 'card-after-end', 'Cards after .end are not supported.', column); last = null; continue; }
    if (/^\.end$/i.test(body)) { ended = true; last = null; continue; }
    last = {line: i + 1, column, text: body, raw};
    cards.push(last);
  }
  return {title: lines[0].trim(), cards, dirs};
}

/** Parse a number token; returns undefined when it is not a SPICE number. */
const tryNum = (tok) => { try { return parseSpiceNumber(tok); } catch { return undefined; } };

/** V/I source card tail -> {params, defaulted:[names]} or throws {code,message,token}. */
function parseSource(t) {
  const bad = (code, message, token) => { throw {code, message, token}; };
  const num = (tok, what) => { const v = tok === undefined ? undefined : tryNum(tok); if (v === undefined) bad('invalid-number', `Invalid number for ${what}: ${tok ?? '(missing)'}`, tok); return v; };
  let dc, ac, wave, i = 0;
  while (i < t.length) {
    const key = t[i].toUpperCase();
    if (key === 'DC') { if (dc !== undefined) bad('duplicate-dc', 'Duplicate DC value.', t[i]); dc = num(t[i + 1], 'DC'); i += 2; }
    else if (key === 'AC') {
      if (ac) bad('duplicate-ac', 'Duplicate AC specification.', t[i]);
      const mag = num(t[i + 1], 'AC magnitude');
      i += 2;
      let phase = 0;
      if (i < t.length && tryNum(t[i]) !== undefined) { phase = tryNum(t[i]); i++; }
      ac = {mag, phase};
    } else if (key === 'PULSE' || key === 'SIN' || key === 'PWL') {
      if (wave) bad('unsupported-source', 'Only one PULSE/SIN/PWL per source.', t[i]);
      if (t[i + 1] !== '(') bad('syntax', `Expected ${key}( ... ).`, t[i]);
      const close = t.indexOf(')', i + 2);
      if (close < 0) bad('syntax', `Missing ")" after ${key}(.`, t[i]);
      wave = {kind: key, args: t.slice(i + 2, close).map((a) => num(a, `${key} argument`))};
      i = close + 1;
    } else if (i === 0 && tryNum(t[0]) !== undefined) { dc = tryNum(t[0]); i++; }
    else bad('unexpected-token', `Unexpected token on source card: ${t[i]}`, t[i]);
  }
  if (wave && ac) bad('unsupported-source', 'AC cannot be combined with PULSE/SIN/PWL in the editor.', 'AC');
  const params = {}, defaulted = [];
  if (dc !== undefined) params.dc = dc;
  if (wave) {
    const n = wave.args.length;
    if (wave.kind === 'PWL') {
      if (n < 2 || n % 2) bad('invalid-args', 'PWL needs an even number (>= 2) of arguments.', 'PWL');
      params.mode = 'pwl'; params.points = wave.args.map(fmtNum).join(' ');
    } else {
      const names = wave.kind === 'PULSE' ? PULSE_ARGS : SIN_ARGS;
      if (n < 2 || n > names.length) bad('invalid-args', `${wave.kind} needs 2 to ${names.length} arguments.`, wave.kind);
      params.mode = wave.kind.toLowerCase();
      names.forEach((k, j) => { if (j < n) params[k] = wave.args[j]; else defaulted.push(k); });
    }
  } else if (ac) { params.mode = 'ac'; params.acMag = ac.mag; params.acPhase = ac.phase; if (dc === undefined) params.dc = 0; }
  else { params.mode = 'dc'; if (dc === undefined) bad('missing-value', 'Source without a value.'); }
  return {params, defaulted};
}

function parseModel(tokens) {
  const t = tokens.filter((x) => x !== '(' && x !== ')');
  if (t.length < 3) throw {code: 'syntax', message: 'Expected .model <name> D(IS=.. N=.. [CJO VJ M TT]), NMOS|PMOS(VTO=.. KP=.. LAMBDA=.. [CGS CGD]) or NPN|PNP(IS=.. BF=.. BR=.. [CJE VJE MJE CJC VJC MJC TF TR]).'};
  const kind = t[2].toUpperCase();
  if (!['D', 'NMOS', 'PMOS', 'NPN', 'PNP'].includes(kind)) throw {code: 'unsupported-model', message: `Unsupported .model type "${t[2]}" (supported: D, NMOS, PMOS, NPN, PNP).`, token: t[2]};
  const bjt = kind === 'NPN' || kind === 'PNP';
  const allowed = kind === 'D' ? ['IS', 'N', 'CJO', 'VJ', 'M', 'TT'] : bjt ? ['IS', 'BF', 'BR', 'CJE', 'VJE', 'MJE', 'CJC', 'VJC', 'MJC', 'TF', 'TR'] : ['VTO', 'KP', 'LAMBDA', 'CGS', 'CGD'];
  const par = kind === 'D' ? {is: DIODE_DEFAULTS.Is, n: DIODE_DEFAULTS.n, cjo: 0, vj: 1, m: 0.5, tt: 0}
    : bjt ? {is: 1e-16, bf: 100, br: 1, cje: 0, vje: 0.75, mje: 0.33, cjc: 0, vjc: 0.75, mjc: 0.33, tf: 0, tr: 0}
    : {vto: 0, kp: 2e-5, lambda: 0, cgs: 0, cgd: 0}, seen = new Set(); // SPICE level 1 defaults (as mosfet-model.js MOSFET_DEFAULTS)
  for (const tok of t.slice(3)) {
    const m = /^([^=]+)=(.+)$/.exec(tok);
    if (!m) throw {code: 'syntax', message: `Expected PARAM=value in .model, received "${tok}".`, token: tok};
    const key = m[1].toUpperCase();
    if (!allowed.includes(key)) throw {code: 'unsupported-model-param', message: `Unsupported ${kind} model parameter "${m[1]}" (supported: ${allowed.join(', ')}).`, token: tok};
    if (seen.has(key)) throw {code: 'duplicate-model-param', message: `Duplicate ${kind} model parameter ${key}.`, token: tok};
    seen.add(key);
    const v = tryNum(m[2]);
    if (v === undefined) throw {code: 'invalid-number', message: `Invalid number for ${key}: ${m[2]}`, token: tok};
    par[key.toLowerCase()] = v;
  }
  return {name: lc(t[1]), kind, ...par};
}

function parseAnalysis(tokens) {
  const name = tokens[0].toLowerCase();
  const nums = (list) => list.map((s) => { const v = tryNum(s); if (v === undefined) throw {code: 'invalid-number', message: `Invalid number in ${name} card: ${s}`, token: s}; return v; });
  if (name === '.ac') {
    if (tokens.length !== 5 || !['dec', 'oct', 'lin'].includes(tokens[1].toLowerCase())) throw {code: 'syntax', message: 'Expected .ac dec|oct|lin <points> <fstart> <fstop>.'};
    const [points, fstart, fstop] = nums(tokens.slice(2));
    if (!Number.isSafeInteger(points) || points < 1) throw {code: 'invalid-analysis', message: '.ac point count must be a positive integer.'};
    if (!(fstart > 0) || !(fstop >= fstart)) throw {code: 'invalid-analysis', message: '.ac requires 0 < fstart <= fstop (Hz).'};
    return {key: 'ac', value: {sweep: tokens[1].toLowerCase(), points, fstart, fstop}};
  }
  const tok = tokens.slice(1);
  let uic = false;
  if (tok.length && /^uic$/i.test(tok.at(-1))) { uic = true; tok.pop(); }
  if (tok.length < 2 || tok.length > 4) throw {code: 'syntax', message: 'Expected .tran <tstep> <tstop> [tstart [tmax]] [UIC].'};
  const v = {}, names = ['tstep', 'tstop', 'tstart', 'tmax'];
  nums(tok).forEach((x, i) => { v[names[i]] = x; });
  try { return {key: 'tran', value: validateTran({...v, uic})}; } catch (e) { throw {code: 'invalid-analysis', message: e.message}; }
}

/** Layout directive parsing: returns warnings through D and fills `L`. */
function parseDirectives(dirs, D) {
  const L = {placements: new Map(), order: [], display: new Map(), params: new Map(), kinds: new Map(), junctions: [], wires: [], notes: [], present: false};
  const place = (a, line, what) => {
    const [xs, ys, rs, ms] = a;
    if (a.length < 3 || a.length > 4 || !INT_RE.test(xs) || !INT_RE.test(ys) || !ROT_RE.test(rs) || (ms !== undefined && ms !== 'm') || !Number.isSafeInteger(+xs) || !Number.isSafeInteger(+ys)) {
      D(line, 'warning', 'bad-layout', `${what}: expected <x> <y> r<0|90|180|270> [m].`); return null;
    }
    return {x: nz(+xs), y: nz(+ys), rot: Number(rs.slice(1)), mirror: ms === 'm'};
  };
  const addPlacement = (kind, id, p, line, extra = {}) => {
    if (!p) return;
    const k = lc(id);
    if (L.placements.has(k)) { D(line, 'error', 'duplicate-id', `Duplicate layout line for "${id}".`); return; }
    L.placements.set(k, {kind, id, ...p, ...extra, line}); L.order.push(k);
  };
  for (const d of dirs) {
    const {line, args} = d;
    switch (d.name) {
      case 'pos': L.present = true; if (args.length < 4) D(line, 'warning', 'bad-layout', '@pos: expected <id> <x> <y> r<rot> [m].'); else addPlacement('pos', args[0], place(args.slice(1), line, '@pos'), line); break;
      case 'ground': L.present = true; if (args.length < 4) D(line, 'warning', 'bad-layout', '@ground: expected <id> <x> <y> r<rot> [m].'); else addPlacement('ground', args[0], place(args.slice(1), line, '@ground'), line); break;
      case 'label': L.present = true; if (args.length < 5) D(line, 'warning', 'bad-layout', '@label: expected <id> <name> <x> <y> r<rot> [m].'); else addPlacement('label', args[0], place(args.slice(2), line, '@label'), line, {name: args[1]}); break;
      case 'note': {
        L.present = true;
        const text = args.length === 6 ? decodeNoteText(args[5]) : null, size = Number(args[4]), syntax = '@note: expected <id> <x> <y> r<rot> <size 8-96> <text>.';
        const pl = args.length === 6 ? place(args.slice(1, 4), line, '@note') : null;   // `place` already warns about a bad position
        if (args.length !== 6) D(line, 'warning', 'bad-layout', syntax);
        else if (pl && (!text || !/^[A-Za-z][A-Za-z0-9_]*$/.test(args[0]) || !(size >= 8 && size <= 96))) D(line, 'warning', 'bad-layout', syntax);
        else if (pl && L.notes.some((n) => lc(n.id) === lc(args[0]))) D(line, 'error', 'duplicate-id', `Duplicate layout line for "${args[0]}".`);
        else if (pl) L.notes.push({id: args[0], x: pl.x, y: pl.y, rot: pl.rot, size, text, line});
        break;
      }
      case 'kind': {   // `* @kind <id> <type> [style=circle]`: a V / R card that is really a grounded source or a meter
        L.present = true;
        const kv = Object.fromEntries(args.slice(2).map((a) => a.split('=')));
        if (args.length < 2 || !KIND_TYPES.includes(args[1]) || (kv.style !== undefined && !VGND_STYLES.includes(kv.style))) D(line, 'warning', 'bad-layout', `@kind: expected <id> ${KIND_TYPES.join('|')} [style=${VGND_STYLES.join('|')}].`);
        else L.kinds.set(lc(args[0]), {type: args[1], style: kv.style, line});
        break;
      }
      case 'display': {
        L.present = true;
        const disp = {};
        let ok = args.length >= 2;
        for (const a of args.slice(1)) { const m = /^(name|value)=([01])$/.exec(a); if (m) disp[m[1]] = m[2] === '1'; else ok = false; }
        if (!ok) D(line, 'warning', 'bad-layout', '@display: expected <id> name=0|1 value=0|1.'); else L.display.set(lc(args[0]), disp);
        break;
      }
      case 'params': {
        L.present = true;
        const kv = {};
        let ok = args.length >= 2;
        for (const a of args.slice(1)) { const m = /^([A-Za-z][A-Za-z0-9_]*)=(\S+)$/.exec(a); if (m) kv[m[1]] = m[2]; else ok = false; }
        if (!ok) D(line, 'warning', 'bad-layout', '@params: expected <id> name=value ...'); else L.params.set(lc(args[0]), {kv, line});
        break;
      }
      case 'junction':
        L.present = true;
        if (args.length !== 3 || !INT_RE.test(args[1]) || !INT_RE.test(args[2])) D(line, 'warning', 'bad-layout', '@junction: expected <id> <x> <y>.');
        else L.junctions.push({id: args[0], position: {x: nz(+args[1]), y: nz(+args[2])}, line});
        break;
      case 'wire': {
        L.present = true;
        const coords = args.slice(3);
        if (args.length < 7 || coords.length % 2 || !coords.every((c) => INT_RE.test(c))) { D(line, 'warning', 'bad-layout', '@wire: expected <id> <from> <to> <x1> <y1> ... <xn> <yn>.'); break; }
        const pts = []; for (let i = 0; i < coords.length; i += 2) pts.push({x: nz(+coords[i]), y: nz(+coords[i + 1])});
        L.wires.push({id: args[0], from: args[1], to: args[2], pts, line});
        break;
      }
      default: D(line, 'warning', 'unknown-layout', `Unknown layout comment @${d.name}.`);
    }
  }
  return L;
}

/* ---------------- geometry helpers ---------------- */

const rectOverlap = (a, b, m) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
/** Local symbol box of an analog type (origin = position). */
function localBox(reg, type) {
  const d = getDescriptor(type);
  if (d?.netlist?.kind === 'label') return {x: 0, y: -10, w: 60, h: 20};
  if (d?.symbol?.width) return {x: 0, y: 0, w: d.symbol.width, h: d.symbol.height};
  if (d?.symbol?.bbox) return {...d.symbol.bbox};
  const xs = reg.getType(type).ports.map((p) => p.offset.x), ys = reg.getType(type).ports.map((p) => p.offset.y);
  return {x: Math.min(...xs) - 10, y: Math.min(...ys) - 10, w: Math.max(...xs) - Math.min(...xs) + 20, h: Math.max(...ys) - Math.min(...ys) + 20};
}
/** Box and ports of a type under (rotation, mirror), relative to the position. */
function shapeOf(reg, type, rotation, mirror) {
  const b = localBox(reg, type), O = {x: 0, y: 0};
  const cs = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => transformPoint({x, y}, rotation, mirror, O));
  const x0 = Math.min(...cs.map((p) => p.x)), y0 = Math.min(...cs.map((p) => p.y));
  return {box: {x: x0, y: y0, w: Math.max(...cs.map((p) => p.x)) - x0, h: Math.max(...cs.map((p) => p.y)) - y0},
    ports: reg.getType(type).ports.map((p) => ({id: p.id, off: transformPoint(p.offset, rotation, mirror, O)}))};
}
const boxOf = (reg, c) => { const s = shapeOf(reg, c.type, c.rotation, c.mirror).box; return {x: s.x + c.position.x, y: s.y + c.position.y, w: s.w, h: s.h}; };
const inset = (b) => ({x: b.x + 2, y: b.y + 2, width: Math.max(b.w - 4, 1), height: Math.max(b.h - 4, 1)});
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const snap10 = (v) => Math.floor(v / 10 + 0.5) * 10;

/* ---------------- working document ---------------- */

const stateOf = (W) => ({version: FORMAT_VERSION, domain: ANALOG_DOMAIN_ID, components: W.comps, junctions: W.junctions, wires: W.wires, meta: W.meta, counters: W.counters});
const wirePts = (W, w) => [endpointPosition(stateOf(W), W.reg, w.from), ...w.vertices, endpointPosition(stateOf(W), W.reg, w.to)];
const nodeEnd = (e) => e.componentId !== undefined ? `${e.componentId}.${e.portId}` : e.junctionId;
function newId(W, kind, prefix) {
  const st = stateOf(W);
  let r = nextId(st, kind, prefix);
  const taken = (id) => kind === 'component' && W.comps.some((c) => lc(c.id) === lc(id));
  while (taken(r.id)) { st.counters = {...st.counters, component: {...st.counters.component, [prefix]: r.n}}; r = nextId(st, kind, prefix); }
  if (kind === 'component') W.counters = {...W.counters, component: {...W.counters.component, [prefix]: r.n}};
  else W.counters = {...W.counters, [kind]: r.n};
  return r.id;
}
function addComponent(W, type, position, rotation, params = {}) {
  const d = W.reg.getType(type);
  const id = newId(W, 'component', d.prefix);
  const c = {id, type, domainId: d.domainId, position: {x: position.x, y: position.y}, rotation, mirror: false, params: resolveParams(d, params)};
  W.comps.push(c); W.rec.set(id, {id, kind: getDescriptor(type).netlist.kind, auto: true});
  return c;
}
function addWire(W, from, to) {
  const a = endpointPosition(stateOf(W), W.reg, from), b = endpointPosition(stateOf(W), W.reg, to);
  const pa = from.componentId ? portsOf(W.reg, W.comps.find((c) => c.id === from.componentId)).find((p) => p.id === from.portId) : null;
  const pb = to.componentId ? portsOf(W.reg, W.comps.find((c) => c.id === to.componentId)).find((p) => p.id === to.portId) : null;
  const {points} = routeOrthogonal(a, b, {obstacles: W.comps.map((c) => inset(boxOf(W.reg, c))), existingWires: W.wires.map((w) => wirePts(W, w)), startDir: pa?.dir, endDir: pb?.dir});
  const id = newId(W, 'wire', WIRE_PREFIX);
  W.wires.push({id, from, to, vertices: points.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
  return id;
}

/** Group key of a port (node name, '0' ground) or null when neutral. Labels only count when their name is a node used by a card (or "0"). */
function groupOf(W, c, portId) {
  const r = W.rec.get(c.id);
  if (r.kind === 'ground') return '0';
  if (r.kind === 'label') { const k = lc(c.params.name); return k === '0' || W.nodeNames.has(k) ? k : null; }
  if (r.kind === 'card') return r.nodes[W.reg.getType(c.type).ports.findIndex((p) => p.id === portId)];
  return null;
}
/** Port clusters: union over wires/junctions/coincidence (computeNets) and same-named labels. */
function clusters(W) {
  const parent = new Map();
  const find = (k) => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(k) !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const ports = [];
  for (const c of W.comps) for (const p of W.reg.getType(c.type).ports) { const k = `${c.id}.${p.id}`; parent.set(k, k); ports.push({key: k, c, portId: p.id}); }
  for (const n of computeNets(stateOf(W), W.reg)) for (let i = 1; i < n.ports.length; i++) union(`${n.ports[0].componentId}.${n.ports[0].portId}`, `${n.ports[i].componentId}.${n.ports[i].portId}`);
  const byName = new Map();
  for (const c of W.comps) if (W.rec.get(c.id).kind === 'label') { const k = lc(c.params.name), key = `${c.id}.p`; if (byName.has(k)) union(byName.get(k), key); else byName.set(k, key); }
  return {find, ports};
}

/** Remove dead ends and merge degree-2 junctions among `queue` (junction ids touched by a removal). */
function tidy(W, queue) {
  const q = [...queue];
  while (q.length) {
    const jid = q.shift(), j = W.junctions.find((x) => x.id === jid);
    if (!j) continue;
    const inc = W.wires.filter((w) => w.from.junctionId === jid || w.to.junctionId === jid);
    const deg = inc.reduce((n, w) => n + (w.from.junctionId === jid) + (w.to.junctionId === jid), 0);
    if (deg === 0) { W.junctions = W.junctions.filter((x) => x !== j); continue; }
    if (deg === 1) {
      const w = inc[0], other = w.from.junctionId === jid ? w.to : w.from;
      W.wires = W.wires.filter((x) => x !== w); W.junctions = W.junctions.filter((x) => x !== j);
      if (other.junctionId !== undefined) q.push(other.junctionId);
      continue;
    }
    if (deg === 2 && inc.length === 2) {
      const [w1, w2] = inc, p1 = wirePts(W, w1), p2 = wirePts(W, w2);
      const in1 = w1.to.junctionId === jid, in2 = w2.from.junctionId === jid;
      const a = in1 ? w1.from : w1.to, b = in2 ? w2.to : w2.from;
      const ka = nodeEnd(a), kb = nodeEnd(b);
      if (ka === kb && ka !== undefined) continue;
      const left = in1 ? p1.slice(0, -1) : p1.slice(1).reverse(), right = in2 ? p2.slice(1) : p2.slice(0, -1).reverse();
      const pts = simplifyPath([...left, {...j.position}, ...right]);
      W.junctions = W.junctions.filter((x) => x !== j);
      W.wires = W.wires.filter((w) => w !== w2).map((w) => w === w1 ? {id: w1.id, from: a, to: b, vertices: pts.slice(1, -1)} : w);
    }
  }
}

/** Free-space search: best (lowest cost) non-overlapping placement of `type` around `center`. Returns {position,rotation} or null. */
function searchSpot(W, type, {center, cost, rotations = [0, 90, 180, 270], exclude = null, margin = PLACE_MARGIN, radius = PLACE_RADIUS}) {
  const others = W.comps.filter((c) => c.id !== exclude).map((c) => boxOf(W.reg, c));
  let best = null, bestCost = Infinity;
  for (const rot of rotations) {
    const sh = shapeOf(W.reg, type, rot, false);
    for (let dy = -radius; dy <= radius; dy += 10) for (let dx = -radius; dx <= radius; dx += 10) {
      const pos = {x: center.x + dx, y: center.y + dy};
      const b = {x: sh.box.x + pos.x, y: sh.box.y + pos.y, w: sh.box.w, h: sh.box.h};
      if (others.some((o) => rectOverlap(b, o, margin))) continue;
      const c = cost(pos, sh);
      if (c < bestCost) { bestCost = c; best = {position: pos, rotation: rot}; }
    }
  }
  return best;
}
/** Where a new unanchored component goes: right of everything, top aligned (or (100,100) on an empty sheet). */
function freeTarget(W) {
  const boxes = W.comps.map((c) => boxOf(W.reg, c));
  if (!boxes.length) return {x: 100, y: 100};
  return {x: Math.ceil((Math.max(...boxes.map((b) => b.x + b.w)) + 60) / 10) * 10, y: snap10(Math.min(...boxes.map((b) => b.y)))};
}

/* ---------------- value comparison (keep previous values within the formatter tolerance) ---------------- */

function sameValue(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return close(a, b);
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.split(/\s+/).filter(Boolean), y = b.split(/\s+/).filter(Boolean);
    if (x.length === y.length && x.length && x.every((t, i) => { const p = tryNum(t), q = tryNum(y[i]); return p !== undefined && q !== undefined && close(p, q); })) return true;
  }
  return false;
}
const jsonSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---------------- user node names (keepNodeNames) ---------------- */

/** Why a V / R card cannot become the `@kind` type (null when it can). */
function kindConflict(rec, kd, letter, to, head) {
  if (letter !== to.netlist.letter) return `the card letter is ${letter}, not ${to.netlist.letter}`;
  if (!validDesignator(kd.type, head)) return `the name must start with ${to.netlist.prefix}`;
  if (to.ports.length === 1 && (rec.nodes[1] !== '0' || rec.nodes[0] === '0')) return 'the second node must be 0 (ground) and the first one must not be';
  if (to.netlist.meter === 'amp' && !(rec.params.mode === 'dc' && rec.params.dc === 0)) return 'an ammeter is a 0 V DC source';
  if (to.netlist.meter === 'volt' && !(Math.abs((rec.params.value ?? 0) - METER_RESISTANCE) <= 1e-9 * METER_RESISTANCE)) return `a voltmeter is a ${formatSpiceNumber(METER_RESISTANCE)} ohm resistor`;
  return null;
}
/** True for node names the user chose: not ground (`0`) and not the automatic pattern N<digits>. */
export const isUserNodeName = (name) => name !== '0' && !/^n\d+$/i.test(name);
const isUserNode = isUserNodeName;

/** Ports of a node ordered to carry its label: card ports with no wire attached first (their lead is free). The first clean spot wins. */
function keepLabel(ports, labelAt) {
  const cards = ports.filter((p) => p.kind === 'card');
  const pool = (cards.length ? cards : ports).slice().sort((a, b) => Number(a.wired) - Number(b.wired));
  try {
    for (const p of pool) if (labelAt(p, true)) return;
    if (pool.length) labelAt(pool[0], false);
  } catch (e) { if (!(e instanceof EditorError)) throw e; /* name not accepted as a label: the node keeps its automatic name */ }
}

/** Net labels wired into a net whose cards agree on one user node name `g` take that name (spelling of the text). */
function renameStaleLabels(W, live) {
  const cl = clusters(W), groupsByRoot = new Map(), labelsByRoot = new Map();
  for (const p of cl.ports) {
    const r = W.rec.get(p.c.id), root = cl.find(p.key);
    if (r.kind === 'card') { const g = groupOf(W, p.c, p.portId); if (g) { if (!groupsByRoot.has(root)) groupsByRoot.set(root, new Set()); groupsByRoot.get(root).add(g); } }
    else if (r.kind === 'label' && groupOf(W, p.c, p.portId) === null) { if (!labelsByRoot.has(root)) labelsByRoot.set(root, []); labelsByRoot.get(root).push(p.c.id); }
  }
  const spell = new Map();
  for (const r of live) r.nodes.forEach((n, i) => { if (!spell.has(n)) spell.set(n, r.spelling[i]); });
  const rename = new Map();
  for (const [root, ids] of labelsByRoot) {
    const gs = groupsByRoot.get(root);
    if (gs?.size !== 1) continue;
    const [g] = gs;
    if (isUserNodeName(g)) for (const id of ids) rename.set(id, spell.get(g) ?? g);
  }
  if (!rename.size) return;
  W.comps = W.comps.map((c) => rename.has(c.id) ? {...c, params: {...c.params, name: rename.get(c.id)}} : c);
  for (const n of rename.values()) W.nodeNames.add(n.toLowerCase());
}

/* ---------------- main entry ---------------- */

/**
 * parseNetlistText(text, {previousDoc?, registry?}) -> {ok, state, diagnostics, summary}.
 *  - ok is false when any diagnostic has severity 'error'; `state` is still returned (valid cards kept, offending cards ignored)
 *    but must not be applied: applyNetlistText refuses it (invalid text never destroys the diagram).
 *  - state: document state (version 4, domain 'analog'); `fromJSON({format:FORMAT, ...state}, registry)` accepts it.
 *  - diagnostics: [{line, column?, severity:'error'|'warning', code, message}] (line is 1-based; 0 = no line).
 *  - keepNodeNames (default false): node names chosen by the user (anything but `0` and the automatic pattern N<digits>) are kept in the
 *    drawing as net labels with that name (one per node, attached at one port of the node, placed by the same lead rules as the
 *    labels of far clusters); a label already wired into the node's net is renamed to the node name when the text renamed the node.
 *  - summary (with previousDoc): {added, removed, changed, renamed:[[old,new]], rebuilt:{wiresDropped,wiresAdded,labelsAdded,groundsAdded}}.
 * Full contract and policies: docs/API.md and docs/VISUAL-EDITOR.md section 4.
 */
export function parseNetlistText(text, {previousDoc = null, registry = null, keepNodeNames = false} = {}) {
  const diagnostics = [];
  const D = (line, severity, code, message, column) => diagnostics.push({line, ...(column ? {column} : {}), severity, code, message});
  const finish = (state, summary) => ({ok: !diagnostics.some((d) => d.severity === 'error'), ...(state ? {state} : {}), diagnostics, ...(summary ? {summary} : {})});
  if (typeof text !== 'string') { D(0, 'error', 'invalid-input', 'Netlist text must be a string.'); return finish(); }
  const lim = LINEAR_NETLIST_LIMITS;
  if (text.length > lim.maxCharacters || text.split('\n').length > lim.maxLines) { D(0, 'error', 'netlist-limit', 'Netlist exceeds the size limits.'); return finish(); }
  if (!text.trim()) { D(1, 'error', 'empty-netlist', 'Empty netlist: the first line is the title.'); return finish(); }
  const reg = registry ?? previousDoc?.registry ?? defaultRegistry();
  const prev = previousDoc ? previousDoc.state : null;
  const {title, cards, dirs} = lex(text, D);
  if (/^[RCLVIDEMQ]\w*\s+\S+\s+\S+/i.test(title) || title.startsWith('.')) D(1, 'warning', 'title-looks-like-card', 'The first line is the title (not a card); it looks like a card.');
  const L = parseDirectives(dirs, D);

  /* ---- cards ---- */
  const recs = [], byId = new Map(), models = new Map(), analysis = {};
  const claim = (id, line) => { if (byId.has(lc(id))) { D(line, 'error', 'duplicate-id', `Duplicate component id "${id}".`); return false; } return true; };
  for (const card of cards) {
    const tokens = tokenizeLine(card.text), head = tokens[0];
    const err = (code, message, token) => D(card.line, 'error', code, message, token ? (card.raw.indexOf(token) + 1 || card.column) : card.column);
    if (head[0] === '.') {
      const name = head.toLowerCase();
      try {
        if (name === '.model') { const m = parseModel(tokens); if (models.has(m.name)) err('duplicate-model', `Duplicate .model "${m.name}".`); else models.set(m.name, {...m, line: card.line, used: false}); }
        else if (name === '.op') { if (tokens.length !== 1) err('syntax', '.op takes no arguments.'); else analysis.op = true; }
        else if (name === '.ac' || name === '.tran') {
          const {key, value} = parseAnalysis(tokens);
          if (analysis[key]) err('duplicate-analysis', `Duplicate ${name} card.`); else analysis[key] = value;
        } else err('unsupported-directive', `Unsupported directive ${head} (supported: .model D/NMOS/PMOS/NPN/PNP, .op, .ac, .tran, .end).`);
      } catch (e) { if (e.code) err(e.code, e.message, e.token); else throw e; }
      continue;
    }
    const letter = head[0].toUpperCase(), type = CARD_TYPES[letter];
    if (!type) { err('unsupported-card', `Unsupported card "${head}" (supported: R C L V I D E M Q).`); continue; }
    const rec = {id: head, type, kind: 'card', line: card.line, nodes: [], params: {}};
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(head) || head.includes('__') || !validDesignator(type, head)) { err('invalid-name', `Invalid element name "${head}" (letters, digits and _; no "__").`); continue; }
    if (letter === 'Q') {
      // BJT: Q c b e model (no substrate node, no area); polarity and IS/BF/BR come from the .model
      if (tokens.length !== 5) { err('syntax', 'Expected Qname collector base emitter modelName (no substrate node, no area).'); continue; }
      const bad = tokens.slice(1, 4).find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      rec.model = lc(tokens[4]); rec.params = {};
      rec.nodes = tokens.slice(1, 4).map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = tokens.slice(1, 4);
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (letter === 'E' || letter === 'M') {
      // op-amp (E out 0 inp inn gain) and MOSFET (M d g s b model [W= L=]); everything else is rejected, never guessed
      if (tokens.length < 6 || (letter === 'E' && tokens.length !== 6)) { err('syntax', letter === 'E' ? 'Expected Ename out 0 inp inn <gain>.' : 'Expected Mname d g s b modelName [W=.. L=..].'); continue; }
      const nn = letter === 'E' ? [tokens[1], tokens[3], tokens[4]] : tokens.slice(1, 4);
      const bad = [...nn, tokens[2], tokens[4]].find((n) => !NODE_RE.test(n));
      if (bad) { err('invalid-node', `Invalid node name "${bad}".`, bad); continue; }
      if (letter === 'E' && tokens[2] !== '0') { err('unsupported-controlled-source', 'Only E out 0 inp inn <gain> (output referred to ground) is editable.', tokens[2]); continue; }
      if (letter === 'M' && lc(tokens[4]) !== lc(tokens[3])) { err('unsupported-mosfet-bulk', 'The editor MOSFET has 3 terminals: the bulk must equal the source node.', tokens[4]); continue; }
      if (letter === 'E') {
        const g = tryNum(tokens[5]); if (g === undefined) { err('invalid-number', `Invalid number: ${tokens[5]}`, tokens[5]); continue; }
        rec.params = {gain: g};
      } else {
        rec.model = lc(tokens[5]); rec.params = {};
        let bad2 = false;
        for (const tok of tokens.slice(6)) {
          const m = /^(W|L)=(.+)$/i.exec(tok), v = m ? tryNum(m[2]) : undefined;
          if (!m || v === undefined) { err(m ? 'invalid-number' : 'unsupported-mosfet-param', m ? `Invalid number: ${tok}` : `Unsupported MOSFET instance parameter "${tok}" (supported: W, L).`, tok); bad2 = true; break; }
          rec.params[m[1].toLowerCase()] = v;
        }
        if (bad2) continue;
      }
      rec.nodes = nn.map((n) => (n === '0' ? '0' : lc(n)));
      rec.spelling = nn;
      if (!claim(head, card.line)) continue;
      byId.set(lc(head), rec); recs.push(rec);
      continue;
    }
    if (tokens.length < 4) { err('syntax', 'Expected <name> <node> <node> <value>.'); continue; }
    const nodes = tokens.slice(1, 3);
    const badNode = nodes.find((n) => !NODE_RE.test(n));
    if (badNode) { err('invalid-node', `Invalid node name "${badNode}".`, badNode); continue; }
    const tail = tokens.slice(3);
    let params, problems = [];
    try {
      if (letter === 'R') { if (tail.length !== 1) throw {code: 'syntax', message: 'Expected <name> n1 n2 <value>.'}; const v = tryNum(tail[0]); if (v === undefined) throw {code: 'invalid-number', message: `Invalid number: ${tail[0]}`, token: tail[0]}; params = {value: v}; }
      else if (letter === 'C' || letter === 'L') {
        const v = tryNum(tail[0]); if (v === undefined) throw {code: 'invalid-number', message: `Invalid number: ${tail[0]}`, token: tail[0]};
        params = {value: v};
        if (tail.length > 2 || (tail.length === 2 && !/^ic=/i.test(tail[1]))) throw {code: 'syntax', message: 'Expected <name> n1 n2 <value> [IC=<value>].'};
        if (tail.length === 2) { const ic = tryNum(tail[1].slice(3)); if (ic === undefined) throw {code: 'invalid-number', message: `Invalid number: ${tail[1]}`, token: tail[1]}; params.ic = formatSpiceNumber(ic); }
      } else if (letter === 'D') {
        if (tail.length !== 1) throw {code: 'syntax', message: 'Expected Dname anode cathode modelName.'};
        rec.model = lc(tail[0]); params = {};
      } else { const r = parseSource(tail); params = r.params; if (r.defaulted.length) D(card.line, 'warning', 'defaulted-args', `Missing waveform arguments use the editor defaults: ${r.defaulted.join(', ')}.`, card.column); }
    } catch (e) { if (!e.code) throw e; err(e.code, e.message, e.token); continue; }
    rec.params = params; rec.nodes = nodes.map((n) => (n === '0' ? '0' : lc(n)));
    rec.spelling = nodes;
    const kd = L.kinds.get(lc(head));
    if (kd) {
      const to = getDescriptor(kd.type), why = kindConflict(rec, kd, letter, to, head);
      if (why) D(kd.line, 'warning', 'bad-layout', `@kind ${head}: ${why}; the card stays a plain ${rec.type}.`);
      else {
        rec.type = kd.type;
        if (kd.type === 'vgnd') rec.params = {...rec.params, style: kd.style ?? VGND_STYLES[0]}; else rec.params = {};
        if (to.ports.length === 1) { rec.nodes = [rec.nodes[0]]; rec.spelling = [rec.spelling[0]]; }
      }
    }
    if (!claim(head, card.line)) continue;
    byId.set(lc(head), rec); recs.push(rec);
  }
  // diodes: parameters come from the .model
  for (const rec of recs.filter((r) => r.type === 'diode')) {
    const m = models.get(rec.model);
    if (!m || m.kind !== 'D') { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not a diode model.` : `Unknown diode model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.params = {is: m.is, n: m.n, cjo: m.cjo, vj: m.vj, m: m.m, tt: m.tt};
  }
  // BJTs: polarity and IS/BF/BR come from the .model
  for (const rec of recs.filter((r) => r.model && r.id[0].toUpperCase() === 'Q')) {
    const m = models.get(rec.model);
    if (!m || !BJT_TYPE[m.kind]) { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not an NPN/PNP model.` : `Unknown BJT model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.type = BJT_TYPE[m.kind]; rec.params = {is: m.is, bf: m.bf, br: m.br, cje: m.cje, vje: m.vje, mje: m.mje, cjc: m.cjc, vjc: m.vjc, mjc: m.mjc, tf: m.tf, tr: m.tr};
  }
  // MOSFETs: polarity and VTO/KP/LAMBDA come from the .model; W/L from the card (descriptor defaults when absent)
  for (const rec of recs.filter((r) => r.model && r.id[0].toUpperCase() === 'M')) {
    const m = models.get(rec.model);
    if (!m || !MOS_TYPE[m.kind]) { D(rec.line, 'error', m ? 'wrong-model-kind' : 'unknown-model', m ? `Model "${rec.model}" is not an NMOS/PMOS model.` : `Unknown MOSFET model "${rec.model}".`); byId.delete(lc(rec.id)); rec.dead = true; continue; }
    m.used = true; rec.type = MOS_TYPE[m.kind];
    rec.params = {w: rec.params.w, l: rec.params.l, vto: m.vto, kp: m.kp, lambda: m.lambda, cgs: m.cgs, cgd: m.cgd};
    for (const k of ['w', 'l']) if (rec.params[k] === undefined) delete rec.params[k];
  }
  for (const m of models.values()) if (!m.used) D(m.line, 'warning', 'unused-model', `Model "${m.name}" is not used by any component.`);
  // validate parameters with the analog schema; invalid cards are ignored
  for (const rec of recs.filter((r) => !r.dead)) {
    const v = validateParams(rec.type, rec.params);
    if (!v.ok) {
      for (const e of v.errors) D(rec.line, 'error', 'param-' + e.code, `${rec.id}: parameter "${e.param}" ${e.code === 'range' ? 'is out of range' : e.code === 'unknown-param' ? 'is unknown' : 'is invalid'}.`);
      byId.delete(lc(rec.id)); rec.dead = true;
    }
  }
  const live = recs.filter((r) => !r.dead);
  if (analysis.tran && analysis.ac === undefined) { /* nothing */ }

  /* ---- symbols from the layout comments (grounds, labels) and orphan checks ---- */
  const symbols = [];
  for (const k of L.order) {
    const pl = L.placements.get(k), r = byId.get(k);
    if (pl.kind === 'pos') {
      if (!r) { D(pl.line, 'warning', 'orphan-layout', `@pos refers to "${pl.id}", which has no card.`); }
      continue;
    }
    if (r) { D(pl.line, 'error', 'duplicate-id', `Duplicate component id "${pl.id}".`); continue; }
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(pl.id) || pl.id.includes('__')) { D(pl.line, 'error', 'invalid-name', `Invalid component id "${pl.id}".`); continue; }
    if (pl.kind === 'label' && !NODE_RE.test(pl.name)) { D(pl.line, 'warning', 'bad-layout', `@label ${pl.id}: invalid label name "${pl.name}".`); continue; }
    const rec = {id: pl.id, type: pl.kind === 'ground' ? 'ground' : 'netlabel', kind: pl.kind, line: pl.line, nodes: [], params: pl.kind === 'label' ? {name: pl.name} : {}};
    byId.set(k, rec); symbols.push(rec);
  }
  if (diagnostics.some((d) => d.code === 'duplicate-id' && d.severity === 'error')) { /* keep going: state is still built */ }

  /* ---- match with the previous document ---- */
  const prevComps = prev ? prev.components : [];
  const prevById = new Map(prevComps.map((c) => [lc(c.id), c]));
  const renames = new Map(); // old id -> new id
  const matchOf = new Map(); // rec -> prev comp
  for (const r of [...live, ...symbols]) { const p = prevById.get(lc(r.id)); if (p && p.type === r.type) matchOf.set(r, p); }
  if (prev) {
    // rename policy: an unmatched card pairs with an unmatched previous card of the same type and the same nodes (lower-cased)
    const sig = prevNodeSignatures(previousDoc);
    const usedPrev = new Set([...matchOf.values()].map((p) => p.id));
    for (const r of live) {
      if (matchOf.has(r)) continue;
      const cand = prevComps.find((p) => !usedPrev.has(p.id) && p.type === r.type && sig.get(p.id) === `${r.id[0].toUpperCase()}|${r.nodes.join(' ')}`
        && !live.some((o) => o !== r && lc(o.id) === lc(p.id)));
      if (cand) { matchOf.set(r, cand); usedPrev.add(cand.id); renames.set(cand.id, r.id); }
    }
  }
  const matchedPrevIds = new Set([...matchOf.values()].map((p) => p.id));

  /* ---- working document ---- */
  const nodeNames = new Set(live.flatMap((r) => r.nodes));
  const meta = prev ? JSON.parse(JSON.stringify(prev.meta)) : {};
  if (title && title !== DEFAULT_TITLE) meta.title = title; else delete meta.title;
  if (Object.keys(analysis).length) meta.analysis = analysis; else if (L.present || !prev) delete meta.analysis;
  const W = {reg, comps: [], junctions: [], wires: [], meta, counters: prev ? JSON.parse(JSON.stringify(prev.counters)) : {component: {}, wire: 0, junction: 0}, rec: new Map(), nodeNames};
  const order = [];
  if (prev) {
    const bySlot = new Map([...matchOf].map(([r, p]) => [p.id, r]));
    for (const p of prevComps) { const r = bySlot.get(p.id); if (r) order.push(r); }
    // previous grounds/labels not described by the text carry over when the text has no layout; visual-only types always do
    for (const r of live) if (!matchOf.has(r)) order.push(r);
    for (const r of symbols) if (!matchOf.has(r)) order.push(r);
  } else {
    for (const k of L.order) { const r = byId.get(k); if (r && !r.dead && !order.includes(r)) order.push(r); }
    for (const r of live) if (!order.includes(r)) order.push(r);
  }
  const carried = [];
  if (prev) for (const p of prevComps) {
    if (matchedPrevIds.has(p.id)) continue;
    const kind = getDescriptor(p.type)?.netlist?.kind, visual = !getDescriptor(p.type)?.simulatable;
    if (kind === 'note') continue;   // notes are rebuilt below (from the @note lines, or from the previous document when the text has no layout)
    if (visual || (!L.present && (kind === 'ground' || kind === 'label'))) carried.push(p);
  }
  const pending = [];                              // new components to place automatically
  const comps = [];
  for (const r of order) {
    const d = reg.getType(r.type), p = matchOf.get(r);
    const base = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
    const params = {...base, ...r.params};
    // inactive source parameters stored by @params
    const extra = L.params.get(lc(r.id));
    if (extra && r.kind === 'card') {
      for (const [k, raw] of Object.entries(extra.kv)) {
        const spec = d.params[k];
        if (!spec || k in r.params) { D(extra.line, 'warning', 'bad-layout', `@params ${r.id}: "${k}" ignored.`); continue; }
        const val = spec.type === 'number' ? tryNum(raw) : raw.replace(/,/g, ' ');
        try { if (val === undefined) throw 0; resolveParams({...d, params: {[k]: spec}}, {[k]: val}); params[k] = val; } catch { D(extra.line, 'warning', 'bad-layout', `@params ${r.id}: invalid value for "${k}".`); }
      }
    }
    for (const [k, v] of Object.entries(params)) if (typeof v === 'number' && close(base[k], v)) params[k] = base[k]; // schema defaults are exact
    if (p) for (const [k, v] of Object.entries(params)) if (k in p.params && sameValue(p.params[k], v)) params[k] = p.params[k];
    try { resolveParams(d, params); } catch (e) { D(r.line ?? 0, 'error', 'param-invalid', `${r.id}: ${e.message}`); continue; }
    const pl = L.placements.get(lc(r.id));
    const comp = {id: r.id, type: r.type, domainId: d.domainId, position: {x: 0, y: 0}, rotation: 0, mirror: false, params};
    let placed = false;
    if (pl) { comp.position = {x: pl.x, y: pl.y}; comp.rotation = pl.rot; comp.mirror = pl.mirror; placed = true; const disp = L.display.get(lc(r.id)); if (disp) comp.display = disp; else if (p?.display && !pl) comp.display = p.display; }
    else if (p) { comp.position = {...p.position}; comp.rotation = p.rotation; comp.mirror = p.mirror; if (p.display) comp.display = {...p.display}; placed = true; }
    if (p && !pl && L.display.has(lc(r.id))) comp.display = L.display.get(lc(r.id));
    if (!placed) pending.push(comp);
    comps.push(comp); W.rec.set(r.id, r);
  }
  {
    const taken = new Set(comps.map((c) => lc(c.id)));
    for (const p of carried) taken.add(lc(p.id));
    const notes = L.present ? L.notes : prevComps.filter((c) => getDescriptor(c.type)?.netlist?.kind === 'note').map((c) => ({id: c.id, x: c.position.x, y: c.position.y, rot: c.rotation, size: c.params.size, text: c.params.text, line: 0}));
    const nd = reg.getType('note');
    for (const n of notes) {
      if (taken.has(lc(n.id))) { D(n.line, 'error', 'duplicate-id', `Duplicate component id "${n.id}".`); continue; }
      taken.add(lc(n.id));
      comps.push({id: n.id, type: 'note', domainId: nd.domainId, position: {x: n.x, y: n.y}, rotation: n.rot, mirror: false, params: {text: n.text, size: n.size}});
      W.rec.set(n.id, {id: n.id, kind: 'note'});
    }
  }
  for (const p of carried) { comps.push(JSON.parse(JSON.stringify(p))); W.rec.set(p.id, {id: p.id, kind: getDescriptor(p.type)?.netlist?.kind ?? 'visual'}); }
  // reuse previous objects when nothing changed (structural sharing, cheap equality in the command)
  W.comps = comps.map((c) => { const p = prevById.get(lc(c.id)); return p && p.id === c.id && jsonSame(p, c) ? p : c; });
  W.comps.forEach((c) => W.rec.set(c.id, W.rec.get(c.id)));
  const compById = () => new Map(W.comps.map((c) => [c.id, c]));

  // automatic placement of components without layout
  const pendingIds = new Set(pending.map((c) => c.id));
  const placedIds = new Set(W.comps.filter((c) => !pendingIds.has(c.id)).map((c) => c.id));
  const stateBefore = W.comps;
  const posOf = (c, portId) => portsOf(reg, c).find((q) => q.id === portId).position;
  for (const pc of pending) {
    const c = W.comps.find((x) => x.id === pc.id), r = W.rec.get(c.id), d = reg.getType(c.type);
    const anchors = d.ports.map((port, i) => {
      const g = r.kind === 'card' ? r.nodes[i] : r.kind === 'label' ? lc(c.params.name) : null;
      if (!g || g === '0') return [];
      return W.comps.filter((o) => placedIds.has(o.id) && o.id !== c.id).flatMap((o) => {
        const orr = W.rec.get(o.id);
        return reg.getType(o.type).ports.filter((q, j) => (orr.kind === 'card' ? orr.nodes[j] : orr.kind === 'label' ? lc(o.params.name) : null) === g).map((q) => posOf(o, q.id));
      });
    });
    const flat = anchors.flat();
    const target = flat.length ? {x: snap10(flat.reduce((s, a) => s + a.x, 0) / flat.length), y: snap10(flat.reduce((s, a) => s + a.y, 0) / flat.length)} : freeTarget(W);
    const cost = (pos, sh) => {
      if (!flat.length) return dist(pos, target);
      let s = 0;
      sh.ports.forEach((sp, i) => { const q = {x: pos.x + sp.off.x, y: pos.y + sp.off.y}; if (anchors[i].length) s += Math.min(...anchors[i].map((a) => dist(q, a))); });
      return s + 0.001 * dist(pos, target);
    };
    const spot = searchSpot(W, c.type, {center: target, cost, exclude: c.id}) ?? {position: freeTarget(W), rotation: 0};
    const idx = W.comps.indexOf(c);
    W.comps[idx] = {...c, position: spot.position, rotation: spot.rotation};
    placedIds.add(c.id);
  }
  void stateBefore; void compById;

  /* ---- candidate geometry: text (when the text has layout) or the previous document ---- */
  const idMap = (id) => renames.get(id) ?? id;
  const canon = new Map(W.comps.map((c) => [lc(c.id), c.id]));
  const portExists = (id, pid) => { const c = W.comps.find((x) => x.id === id); return c && reg.getType(c.type).ports.some((q) => q.id === pid); };
  const useText = L.present;
  const srcJ = useText ? L.junctions.map((j) => ({id: j.id, position: j.position, line: j.line})) : (prev?.junctions ?? []).map((j) => ({id: j.id, position: {...j.position}}));
  const seenJ = new Set();
  for (const j of srcJ) {
    if (seenJ.has(j.id) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(j.id) || j.id.includes('__')) { D(j.line ?? 0, 'warning', 'bad-layout', `Junction "${j.id}" ignored.`); continue; }
    seenJ.add(j.id); W.junctions.push({id: j.id, position: j.position});
  }
  const ends = (s) => {
    if (s === '-') return {point: true};
    const m = /^(.+)\.([A-Za-z][A-Za-z0-9_]*)$/.exec(s);
    if (m) { const id = canon.get(lc(m[1])); return id && portExists(id, m[2]) ? {componentId: id, portId: m[2]} : null; }
    return W.junctions.some((j) => j.id === s) ? {junctionId: s} : null;
  };
  const srcW = useText ? L.wires.map((w) => ({id: w.id, from: ends(w.from), to: ends(w.to), pts: w.pts, line: w.line, stale: false}))
    : (prev?.wires ?? []).map((w) => {
      const f = (e) => e.componentId !== undefined ? (canon.has(lc(idMap(e.componentId))) && portExists(canon.get(lc(idMap(e.componentId))), e.portId) ? {componentId: canon.get(lc(idMap(e.componentId))), portId: e.portId} : null) : e;
      const pts = [...[w.from, w.to].map(() => null)];
      void pts;
      return {id: w.id, from: f(w.from), to: f(w.to), vertices: w.vertices, free: [w.from.point, w.to.point], line: 0};
    });
  const seenW = new Set(), pairKey = new Set();
  for (const w of srcW) {
    const bad = (why) => D(w.line ?? 0, 'warning', 'stale-wire', `Wire "${w.id}" dropped: ${why}.`);
    if (seenW.has(w.id) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(w.id) || w.id.includes('__')) { bad('invalid or duplicate id'); continue; }
    if (!w.from || !w.to) { bad('unknown endpoint'); continue; }
    let from = w.from, to = w.to, pts;
    if (useText) {
      from = w.from.point ? {point: {...w.pts[0]}} : w.from; to = w.to.point ? {point: {...w.pts.at(-1)}} : w.to;
      pts = w.pts;
    } else {
      from = w.from.point !== undefined ? {point: {...w.from.point}} : w.from; to = w.to.point !== undefined ? {point: {...w.to.point}} : w.to;
      pts = [null, ...w.vertices, null];
    }
    const st = stateOf(W), a = endpointPosition(st, reg, from), b = endpointPosition(st, reg, to);
    if (!a || !b) { bad('unresolved endpoint'); continue; }
    let path = useText ? pts : [a, ...w.vertices.map((v) => ({...v})), b];
    if (!samePoint(path[0], a) || !samePoint(path.at(-1), b)) { path = orthogonalizePath(followEnds(path, a, b)); if (useText) D(w.line, 'warning', 'stale-wire-geometry', `Wire "${w.id}" geometry did not match its endpoints and was adjusted.`); }
    if (!isOrthogonalPath(path)) path = orthogonalizePath(path);
    const ka = nodeEnd(from), kb = nodeEnd(to);
    if (ka !== undefined && ka === kb) { bad('identical endpoints'); continue; }
    const pk = ka !== undefined && kb !== undefined ? [ka, kb].sort().join('|') : null;
    if (pk && pairKey.has(pk)) { bad('duplicate wire'); continue; }
    if (pk) pairKey.add(pk);
    seenW.add(w.id); W.wires.push({id: w.id, from, to, vertices: path.slice(1, -1).map((p) => ({x: p.x, y: p.y}))});
  }
  const bumpCounters = () => {
    for (const c of W.comps) { const d = reg.getType(c.type), m = new RegExp(`^${d.prefix}(\\d+)$`).exec(c.id); if (m) W.counters.component[d.prefix] = Math.max(W.counters.component[d.prefix] ?? 0, +m[1]); }
    for (const w of W.wires) { const m = /^W(\d+)$/.exec(w.id); if (m) W.counters.wire = Math.max(W.counters.wire, +m[1]); }
    for (const j of W.junctions) { const m = /^J(\d+)$/.exec(j.id); if (m) W.counters.junction = Math.max(W.counters.junction, +m[1]); }
  };
  bumpCounters();
  const rebuilt = {wiresDropped: 0, wiresAdded: 0, labelsAdded: 0, groundsAdded: 0};
  const wires0 = W.wires.length;

  /* ---- keep the geometry that agrees with the node connectivity; drop what does not ---- */
  let relocated = new Set();
  for (let iter = 0; iter < 200; iter++) {
    const cl = clusters(W), byRoot = new Map();
    for (const p of cl.ports) { const g = groupOf(W, p.c, p.portId); if (g === null || g === undefined) continue; const r = cl.find(p.key); if (!byRoot.has(r)) byRoot.set(r, []); byRoot.get(r).push({...p, g}); }
    let bad = null;
    for (const list of byRoot.values()) if (new Set(list.map((x) => x.g)).size > 1) { bad = list; break; }
    if (!bad) break;
    const count = new Map(); for (const x of bad) count.set(x.g, (count.get(x.g) ?? 0) + 1);
    let top = null; for (const x of bad) if (top === null || count.get(x.g) > count.get(top)) top = x.g;
    const minority = bad.filter((x) => x.g !== top);
    const touched = new Set(); let removed = false;
    for (const m of minority) {
      for (const w of [...W.wires]) if ((w.from.componentId === m.c.id && w.from.portId === m.portId) || (w.to.componentId === m.c.id && w.to.portId === m.portId)) {
        W.wires = W.wires.filter((x) => x !== w); removed = true;
        for (const e of [w.from, w.to]) if (e.junctionId !== undefined) touched.add(e.junctionId);
      }
    }
    if (removed) { tidy(W, touched); continue; }
    // no wire to drop: ports of different nodes coincide; move one component to free space
    const mv = minority.map((m) => m.c).find((c) => !relocated.has(c.id) && W.rec.get(c.id).kind !== 'visual');
    if (!mv) { D(0, 'error', 'geometry-conflict', 'Ports of different nodes coincide and cannot be separated.'); break; }
    relocated.add(mv.id);
    const spot = searchSpot(W, mv.type, {center: {...mv.position}, cost: (pos) => dist(pos, mv.position), exclude: mv.id});
    if (!spot) { D(0, 'error', 'geometry-conflict', `No free space to separate ${mv.id}.`); break; }
    W.comps = W.comps.map((c) => c.id === mv.id ? {...c, position: spot.position, rotation: spot.rotation} : c);
    D(0, 'warning', 'moved-overlap', `${mv.id} was moved: its ports coincided with ports of another node.`);
  }
  rebuilt.wiresDropped = Math.max(0, wires0 - W.wires.length);
  // drop junctions left without wires
  tidy(W, W.junctions.map((j) => j.id));
  void bumpCounters;

  /* ---- keepNodeNames: a label wired into the net of a renamed node follows the new name ---- */
  if (keepNodeNames) renameStaleLabels(W, live);

  /* ---- connect what the text connects but the geometry does not ---- */
  const cl = clusters(W), groups = new Map();
  const wiredKeys = new Set(W.wires.flatMap((w) => [w.from, w.to]).filter((e) => e.componentId !== undefined).map((e) => `${e.componentId}.${e.portId}`));
  for (const p of cl.ports) {
    const g = groupOf(W, p.c, p.portId);
    if (g === null || g === undefined) continue;
    if (!groups.has(g)) groups.set(g, []);
    const port = portsOf(reg, W.comps.find((c) => c.id === p.c.id)).find((q) => q.id === p.portId);
    groups.get(g).push({key: p.key, wired: wiredKeys.has(p.key), root: cl.find(p.key), c: p.c, portId: p.portId, pos: port.position, dir: port.dir, kind: W.rec.get(p.c.id).kind});
  }
  const spelling = new Map();
  for (const r of live) r.nodes.forEach((n, i) => { if (!spelling.has(n)) spelling.set(n, r.spelling[i]); });
  for (const [g, ports] of [...groups].sort((a, b) => (a[0] === '0' ? -1 : b[0] === '0' ? 1 : 0))) {
    const byRoot = new Map();
    for (const p of ports) { if (!byRoot.has(p.root)) byRoot.set(p.root, []); byRoot.get(p.root).push(p); }
    if (g === '0') {
      for (const list of byRoot.values()) {
        if (list.some((p) => p.kind === 'ground' || (p.kind === 'label'))) continue;
        const pin = [...list].sort((a, b) => b.pos.y - a.pos.y || a.pos.x - b.pos.x)[0];
        const gd = reg.getType('ground');
        let spot = null;
        for (const off of [[0, 30], [0, 40], [0, 50], [20, 30], [-20, 30], [40, 30], [-40, 30], [20, 40], [-20, 40], [0, 60], [60, 30], [-60, 30]]) {
          const c0 = {type: 'ground', rotation: 0, mirror: false, position: {x: pin.pos.x + off[0] - 10, y: pin.pos.y + off[1]}};
          const b = boxOf(reg, c0);
          if (!W.comps.some((o) => rectOverlap(b, boxOf(reg, o), 4))) { spot = c0.position; break; }
        }
        spot ??= {x: pin.pos.x - 10, y: pin.pos.y + 30};
        const gc = addComponent(W, 'ground', spot, 0);
        rebuilt.groundsAdded++;
        addWire(W, {componentId: pin.c.id, portId: pin.portId}, {componentId: gc.id, portId: gd.ports[0].id}); rebuilt.wiresAdded++;
      }
      continue;
    }
    const cls = [...byRoot.values()];
    const labelName = spelling.get(g) ?? g;
    let addedLabel = false;
    // strict (keepNodeNames): the label's pin may not coincide with another port (coincident ports join nets) and the other leads are
    // tried when the pin's own lead is crowded; without a clean spot nothing is added and false is returned
    const labelAt = (pin, strict = false) => {
      const d0 = pin.dir.x || pin.dir.y ? pin.dir : {x: 1, y: 0};
      const dirs = strict ? [d0, {x: d0.y, y: d0.x}, {x: -d0.y, y: -d0.x}, {x: -d0.x, y: -d0.y}] : [d0];
      let found = null;
      for (const dir of dirs) {
        const rot = dir.x > 0 ? 0 : dir.y > 0 ? 90 : dir.x < 0 ? 180 : 270;
        for (let k = 2; k <= 8 && !found; k++) {
          const c0 = {type: 'netlabel', rotation: rot, mirror: false, position: {x: pin.pos.x + dir.x * k * 10, y: pin.pos.y + dir.y * k * 10}};
          if (W.comps.some((o) => rectOverlap(boxOf(reg, c0), boxOf(reg, o), 0))) continue;
          if (strict) {
            const pp = portsOf(reg, {...c0, id: '_', params: {name: labelName}}).map((q) => q.position);
            if (W.comps.some((o) => portsOf(reg, o).some((q) => pp.some((r) => samePoint(q.position, r))))) continue;
          }
          found = c0;
        }
        if (found) break;
      }
      if (strict && !found) return false;
      addedLabel = true;
      const rot0 = d0.x > 0 ? 0 : d0.y > 0 ? 90 : d0.x < 0 ? 180 : 270;
      const c0 = found ?? {position: {x: pin.pos.x + d0.x * 20, y: pin.pos.y + d0.y * 20}, rotation: rot0};
      const lc0 = addComponent(W, 'netlabel', c0.position, c0.rotation, {name: labelName});
      rebuilt.labelsAdded++;
      addWire(W, {componentId: pin.c.id, portId: pin.portId}, {componentId: lc0.id, portId: 'p'}); rebuilt.wiresAdded++;
      return true;
    };
    const root = cls.reduce((a, b) => (b.length > a.length ? b : a), cls[0]);
    const tree = [root], rest = cls.filter((x) => x !== root);
    let treeLabelled = root.some((p) => p.kind === 'label');
    while (rest.length) {
      let best = null;
      for (const t of tree.flat()) for (let i = 0; i < rest.length; i++) for (const b of rest[i]) {
        const dd = dist(t.pos, b.pos);
        if (!best || dd < best.d) best = {d: dd, a: t, b, i};
      }
      const [cluster] = rest.splice(best.i, 1);
      if (best.d <= WIRE_MAX_DISTANCE) { addWire(W, {componentId: best.a.c.id, portId: best.a.portId}, {componentId: best.b.c.id, portId: best.b.portId}); rebuilt.wiresAdded++; }
      else {
        if (!treeLabelled && !cluster.some((p) => p.kind === 'label')) { labelAt(best.a); treeLabelled = true; }
        if (!cluster.some((p) => p.kind === 'label')) labelAt(best.b);
        else if (!treeLabelled) { labelAt(best.a); treeLabelled = true; }
      }
      tree.push(cluster);
    }
    if (keepNodeNames && isUserNode(g) && !addedLabel && !ports.some((p) => p.kind === 'label')) keepLabel(ports, labelAt);
  }

  /* ---- finish ---- */
  bumpCounters();
  const out = {version: FORMAT_VERSION, domain: ANALOG_DOMAIN_ID, components: W.comps, junctions: W.junctions, wires: W.wires, meta: W.meta, counters: W.counters};
  // reuse previous wire/junction objects
  if (prev) {
    out.wires = out.wires.map((w) => { const p = prev.wires.find((x) => x.id === w.id); return p && jsonSame(p, w) ? p : w; });
    out.junctions = out.junctions.map((j) => { const p = prev.junctions.find((x) => x.id === j.id); return p && jsonSame(p, j) ? p : j; });
  }
  const plain = JSON.parse(JSON.stringify(out));
  try { validateState(plain, reg); }
  catch (e) { if (!(e instanceof EditorError)) throw e; D(0, 'error', 'invalid-document', e.message); return finish(null); }
  if (!prev) return finish(plain);
  const summary = {added: [], removed: [], changed: [], renamed: [...renames], rebuilt};
  const newIds = new Set(plain.components.map((c) => c.id));
  for (const c of plain.components) { const p = prevById.get(lc(c.id)); if (!p || p.id !== c.id) { if (![...renames.values()].includes(c.id)) summary.added.push(c.id); } else if (!jsonSame(p, c)) summary.changed.push(c.id); }
  for (const p of prevComps) if (!newIds.has(p.id) && !renames.has(p.id)) summary.removed.push(p.id);
  return finish(plain, summary);
}

/** Node signature `type|n1 n2 ...` of every card of the previous document (from its own netlist); empty when it cannot be built. */
function prevNodeSignatures(previousDoc) {
  const sig = new Map();
  let text;
  try { text = buildNetlist(previousDoc).text; } catch { return sig; }
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l[0] === '.' || l[0] === '*') continue;
    const t = tokenizeLine(l), type = CARD_TYPES[t[0][0].toUpperCase()];
    if (type) sig.set(t[0], `${t[0][0].toUpperCase()}|${cardNodes(t).map((n) => (n === '0' ? '0' : lc(n))).join(' ')}`);
  }
  return sig;
}

/**
 * Domain-agnostic diff-apply: parse `text` with the document's domain package (previousDoc = the current document) and, when
 * there are no errors, replace the state in ONE undoable history entry (stack.applyState). With errors the document is NOT
 * changed. Returns {ok, changed, diagnostics, summary}.
 */
export function applyNetlistText(stack, text, {label = 'aplicar netlist', keepNodeNames = false} = {}) {
  const doc = stack.doc, pkg = doc.registry.getPackage(doc.domain);
  if (typeof pkg.parse !== 'function') throw new EditorError('no-parser', `O domínio "${doc.domain}" não implementa parse.`);
  const r = pkg.parse(text, {previousDoc: doc, registry: doc.registry, keepNodeNames});
  if (!r.ok || !r.state) return {ok: false, changed: false, diagnostics: r.diagnostics};
  const changed = stack.applyState(r.state, label);
  return {ok: true, changed, diagnostics: r.diagnostics, summary: r.summary};
}
