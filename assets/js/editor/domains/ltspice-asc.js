// Import LTspice ASCII schematics (.asc, Version 4) drawn with the generic LTspice symbols: the EEVL analog lab exports,
// textbook examples and any schematic whose parts are R, C, L, D, V, I, E, G, F, H, S, B, Q, M, J or the ideal opamp.
// Parts that use Analog Devices' bundled library models (LTxxxx regulators, op amps, ...) are refused with a clear message:
// those models ship with LTspice under ADI's license and are not available in EEVL.
// This is a text adapter only: it does not execute LTspice directives or ASC code.
import {parseSpiceNumber} from './analog.js?v=1.1.183';
import {IC_PARTS, icModelFor, mapIcPins, mapControllerPins, genericIcSubckt, GENERIC_IC_PORTS, DEVICE_PARTS} from '../../circuits/generic-ic-models.js';
import {POWER_STAGE_PORTS} from '../../circuits/power-controller-model.js';
import {POWER_CONTROLLER_TYPE, powerControllerPortIds, powerControllerLines, powerControllerParamSchema} from './analog-power-controller.js?v=1.1.183';
import {blockLayoutLine} from './analog-blocks.js?v=1.1.183';
const MAX_ASC_BYTES = 512 * 1024;

export class LtspiceAscError extends Error {
  constructor(message, line = 0) { super(message); this.name = 'LtspiceAscError'; this.line = line; }
}

/**
 * Text of an .asc file from its bytes. LTspice XVII and LTspice 24 save UTF-16LE (with or without BOM); older versions
 * save single-byte Windows-1252 text, where the micro sign is byte 0xB5. UTF-8 files are read as UTF-8.
 */
export function decodeAscBytes(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if ((b[0] === 0xFF && b[1] === 0xFE) || (b.length > 1 && b[0] !== 0 && b[1] === 0)) return new TextDecoder('utf-16le').decode(b);
  try { return new TextDecoder('utf-8', {fatal: true}).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

const pointKey = (x, y) => `${x},${y}`;
const finiteCoord = (v, line) => {
  const n = Number(v);
  if (!Number.isInteger(n) || Math.abs(n) > 1e7) throw new LtspiceAscError(`Invalid ASC coordinate "${v}".`, line);
  return n;
};

// Pin offsets of the built-in generic LTspice symbols, in the order of the SPICE card nodes, as the PIN records of the
// symbols shipped with LTspice (lib/sym/*.asy) place them. Only these coordinates are used; no LTspice file is copied.
const TWO_RES = [[16, 16], [16, 96]], TWO_CAP = [[16, 0], [16, 64]], TWO_SRC = [[0, 16], [0, 96]], TWO_CUR = [[0, 0], [0, 80]];
const SYMBOLS = Object.freeze({
  res: {kind: 'R', pins: TWO_RES}, res2: {kind: 'R', pins: TWO_CAP},
  cap: {kind: 'C', pins: TWO_CAP}, polcap: {kind: 'C', pins: TWO_CAP},
  ind: {kind: 'L', pins: TWO_RES}, ind2: {kind: 'L', pins: TWO_RES},
  diode: {kind: 'D', pins: TWO_CAP}, zener: {kind: 'D', pins: TWO_CAP}, schottky: {kind: 'D', pins: TWO_CAP},
  led: {kind: 'D', pins: TWO_CAP}, varactor: {kind: 'D', pins: TWO_CAP},
  voltage: {kind: 'V', pins: TWO_SRC}, current: {kind: 'I', pins: TWO_CUR},
  e: {kind: 'E', pins: [[0, 16], [0, 96], [-48, 32], [-48, 80]]}, e2: {kind: 'E', pins: [[0, 16], [0, 96], [-48, 80], [-48, 32]]},
  g: {kind: 'G', pins: [[0, 96], [0, 16], [-48, 32], [-48, 80]]}, g2: {kind: 'G', pins: [[0, 96], [0, 16], [-48, 80], [-48, 32]]},
  f: {kind: 'F', pins: TWO_CUR}, h: {kind: 'H', pins: TWO_SRC},
  sw: {kind: 'S', pins: [[0, 16], [0, 96], [-48, 80], [-48, 32]]},
  load: {kind: 'I', pins: TWO_CAP}, load2: {kind: 'I', pins: TWO_CUR},
  bv: {kind: 'BV', pins: TWO_SRC}, bi: {kind: 'BI', pins: TWO_CUR}, bi2: {kind: 'BI', pins: [[0, 80], [0, 0]]},
  npn: {kind: 'Q', pins: [[64, 0], [0, 48], [64, 96]]}, pnp: {kind: 'Q', pins: [[64, 0], [0, 48], [64, 96]]}, // C, B, E
  npn2: {kind: 'Q', pins: [[64, 0], [0, 48], [64, 96]]}, npn3: {kind: 'Q', pins: [[64, 0], [0, 48], [64, 96]]}, pnp2: {kind: 'Q', pins: [[64, 0], [0, 48], [64, 96]]},
  nmos: {kind: 'M', pins: [[48, 0], [0, 80], [48, 96]]}, pmos: {kind: 'M', pins: [[48, 0], [0, 80], [48, 96]]}, // D, G, S
  nmos4: {kind: 'M4', pins: [[48, 0], [0, 80], [48, 96], [48, 48]]}, pmos4: {kind: 'M4', pins: [[48, 0], [0, 80], [48, 96], [48, 48]]}, // D, G, S, B
  njf: {kind: 'J', pins: [[48, 0], [0, 64], [48, 96]]}, pjf: {kind: 'J', pins: [[48, 0], [0, 64], [48, 96]]}, // D, G, S
  'opamps/opamp': {kind: 'OPAMP', pins: [[-32, 48], [-32, 80], [32, 64]]}, // in-, in+, out
});

/** Lower-case symbol path with `/` separators (`Opamps\\opamp` -> `opamps/opamp`). */
const symbolKey = (symbol) => symbol.replace(/\\+/g, '/').replace(/^\/+/, '').toLowerCase();

/** Pins of an LTspice symbol file (.asy): [{x, y, name}] in file order. */
export function parseAsyPins(text) {
  let t = String(text);
  if (/^\uFEFF?V\u0000/.test(t)) t = t.replace(/\u0000/g, '');
  const pins = [];
  for (const raw of t.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim(); let m;
    if ((m = /^PIN\s+(-?\d+)\s+(-?\d+)\b/i.exec(line))) pins.push({x: Number(m[1]), y: Number(m[2]), name: ''});
    else if ((m = /^PINATTR\s+PinName\s+(.+)$/i.exec(line)) && pins.length) pins.at(-1).name = m[1].trim();
  }
  return pins;
}

function symbolInfo(symbol, line, symbols) {
  const key = symbolKey(symbol), info = SYMBOLS[key];
  if (info) return info;
  const part = key.split('/').pop(), asy = symbols?.[part];
  if (asy !== undefined) {
    const pins = parseAsyPins(asy);
    if (!pins.length || pins.some((p) => !p.name)) throw new LtspiceAscError(`Symbol file ${part}.asy has no named pins.`, line);
    return {kind: 'IC', part, pins: pins.map((p) => [p.x, p.y]), pinNames: pins.map((p) => p.name)};
  }
  if (IC_PARTS[part.toUpperCase()])
    throw new LtspiceAscError(`ASC symbol "${symbol}": EEVL has a simplified model for ${part.toUpperCase()}, but it needs the pin positions of the symbol. Put ${part.toUpperCase()}.asy from your LTspice installation (lib/sym) in the EEVL Spice folder and open the schematic again.`, line);
  const dir = key.includes('/') ? key.slice(0, key.lastIndexOf('/')) : '';
  if (/^(?:powerproducts|opamps|comparators|references|switches|filterproducts|adc|dac|digital|special functions|optos|misc)$/.test(dir) || /^(?:lt|ltc|ltm|ad|ada|adp|max|hmc|ssm)\d/i.test(key.split('/').pop()))
    throw new LtspiceAscError(`ASC symbol "${symbol}" is an LTspice library part; its model ships with LTspice under Analog Devices' license and is not available in EEVL. If it is an op amp, its .asy from your LTspice installation in the EEVL Spice folder lets EEVL use a generic op amp model.`, line);
  throw new LtspiceAscError(`ASC symbol "${symbol}" is not one of the generic LTspice symbols EEVL imports (R, C, L, D, V, I, E, G, F, H, S, B, Q, M, J, opamp).`, line);
}

function transformedPin(origin, offset, orientation, line) {
  let [x, y] = offset;
  const m = /^([RM])(0|90|180|270)$/.exec(orientation);
  if (!m) throw new LtspiceAscError(`Unsupported ASC symbol orientation "${orientation}".`, line);
  // LTspice rotates clockwise on its y-down sheet, then mirrors about the symbol's vertical axis (as ltspice2svg renders it).
  switch (m[2]) {
    case '0': break;
    case '90': [x, y] = [-y, x]; break;
    case '180': [x, y] = [-x, -y]; break;
    case '270': [x, y] = [y, -x]; break;
  }
  if (m[1] === 'M') x = -x;
  return [origin[0] + x, origin[1] + y];
}

class DisjointSet {
  parent = new Map();
  add(key) { if (!this.parent.has(key)) this.parent.set(key, key); }
  find(key) {
    this.add(key);
    const p = this.parent.get(key);
    if (p !== key) this.parent.set(key, this.find(p));
    return this.parent.get(key);
  }
  union(a, b) { const x = this.find(a), y = this.find(b); if (x !== y) this.parent.set(y, x); }
}

/** Exact (integer) test of a point on a wire segment of any direction, ends included. */
function isOnSegment(p, w) {
  const [x, y] = p;
  if ((w.x2 - w.x1) * (y - w.y1) !== (w.y2 - w.y1) * (x - w.x1)) return false;
  return x >= Math.min(w.x1, w.x2) && x <= Math.max(w.x1, w.x2) && y >= Math.min(w.y1, w.y2) && y <= Math.max(w.y1, w.y2);
}

function spiceName(value, line, what) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value) || value.includes('__')) throw new LtspiceAscError(`Invalid ${what} "${value}" in ASC.`, line);
  return value;
}
const modelNumber = (value) => String(+Number(value).toPrecision(12));
/** LTspice writes the micro sign (U+00B5) or Greek mu in values; the netlist parser reads `u`. */
const plainMicro = (text) => text.replace(/[\u00B5\u03BC]/g, 'u');

/** Split `key=value` pairs (spaces around `=` allowed) out of an attribute; returns {params: Map(lowercase key -> value), rest}. */
function splitAssignments(text) {
  const params = new Map(), rest = [];
  const tokens = text.replace(/\s*=\s*/g, '=').trim().split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    const m = /^([A-Za-z][A-Za-z0-9_]*)=(.+)$/.exec(t);
    if (m) params.set(m[1].toLowerCase(), m[2]); else rest.push(t);
  }
  return {params, rest: rest.join(' ')};
}
const isZero = (v) => { try { return parseSpiceNumber(v) === 0; } catch { return false; } };

/** Ratings LTspice keeps on parts for its BOM/derating, and temperature coefficients (no effect at the fixed 27 °C). */
const RATING_KEYS = new Set(['tc1', 'tc2', 'v', 'irms', 'ipk', 'mfg', 'type', 'pwr', 'tol', 'ppm', 'rpeak', 'ppkg', 'idc', 'vdc', 'part']);
/** Netlist directives the EEVL Spice editor reads directly (passed through unchanged). */
/** Generic models for a device whose model is neither in the schematic nor in DEVICE_PARTS (power-device thresholds for
 * the 3-pin MOSFET symbols, which LTspice uses for discrete parts). */
const DEFAULT_DEVICE_PARAMS = Object.freeze({NMOS: 'VTO=2 KP=1', PMOS: 'VTO=-2 KP=1'});
function defaultDeviceType(s) {
  const sym = String(s.symbol).replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (s.kind === 'D') return 'D';
  if (s.kind === 'Q') return sym.startsWith('pnp') ? 'PNP' : 'NPN';
  return sym.startsWith('p') ? 'PMOS' : 'NMOS';
}
const PASS_DIRECTIVES = new Set(['.model', '.param', '.params', '.ic', '.nodeset', '.step', '.meas', '.measure', '.global', '.subckt', '.ends', '.include', '.inc', '.lib', '.op', '.ac', '.dc']);
/** Directives that only affect LTspice's output, waveform viewer or environment: dropped with a warning. */
const IGNORED_DIRECTIVES = new Set(['.temp', '.options', '.option', '.opt', '.save', '.backanno', '.probe', '.plot', '.print', '.wave', '.savebias', '.loadbias', '.width', '.nodealias', '.text']);

/**
 * Convert an LTspice ASCII schematic (Version 4) built from the generic LTspice symbols to the EEVL Spice netlist.
 * Returns `{netlist, warnings, stats}`. Library parts (Analog Devices ICs), hierarchical symbols, unknown records and
 * directives are rejected with `LtspiceAscError`, so a partial conversion cannot appear valid.
 */
export function convertLtspiceAscToNetlist(text, {title = 'Imported LTspice schematic', symbols: symbolTexts = null} = {}) {
  // Symbol files supplied by the caller (the user's own LTspice .asy files), looked up by lower-case base name.
  const symbolFiles = {};
  for (const [name, body] of Object.entries(symbolTexts ?? {})) if (/\.asy$/i.test(name) || !/\./.test(name)) symbolFiles[name.replace(/\\/g, '/').split('/').pop().replace(/\.asy$/i, '').toLowerCase()] = body;
  if (typeof text !== 'string' || new Blob([text]).size > MAX_ASC_BYTES) throw new LtspiceAscError('ASC file is empty or exceeds 512 KB.');
  // UTF-16LE read as if it were 8-bit text leaves a NUL after every ASCII character: drop them.
  if (/^\uFEFF?V\u0000e\u0000/.test(text)) text = text.replace(/\u0000/g, '');
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (!lines.some((x) => /^Version\s+4(?:\.\d+)?\s*$/i.test(x.trim()))) throw new LtspiceAscError('Expected LTspice ASCII schematic Version 4.');
  const wires = [], flags = [], symbols = [], directives = [], warnings = [];
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || /^Version\s+4/i.test(raw) || /^(?:SHEET|WINDOW|IOPIN|DATAFLAG|BUSTAP|LINE|RECTANGLE|CIRCLE|ARC)\s+/i.test(raw)) continue;
    let m;
    if ((m = /^WIRE\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/i.exec(raw))) {
      const [x1, y1, x2, y2] = m.slice(1).map((v) => finiteCoord(v, i + 1));
      wires.push({x1, y1, x2, y2, line: i + 1}); continue;
    }
    if ((m = /^FLAG\s+(\S+)\s+(\S+)\s+(.+)$/i.exec(raw))) {
      const x = finiteCoord(m[1], i + 1), y = finiteCoord(m[2], i + 1), name = m[3].trim();
      if (!/^\S{1,64}$/.test(name)) throw new LtspiceAscError(`Unsupported ASC flag name "${name}".`, i + 1);
      flags.push({x, y, name, line: i + 1}); continue;
    }
    if ((m = /^SYMBOL\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)$/i.exec(raw))) {
      const info = symbolInfo(m[1], i + 1, symbolFiles);
      current = {symbol: m[1], key: symbolKey(m[1]), kind: info.kind, info, x: finiteCoord(m[2], i + 1), y: finiteCoord(m[3], i + 1), orientation: m[4].toUpperCase(), line: i + 1, attrs: {}};
      current.pins = info.pins.map((p) => transformedPin([current.x, current.y], p, current.orientation, current.line));
      symbols.push(current); continue;
    }
    if ((m = /^SYMATTR\s+(\S+)(?:\s+(.*))?$/i.exec(raw))) {
      if (!current) throw new LtspiceAscError('SYMATTR without a preceding SYMBOL.', i + 1);
      const key = m[1].toLowerCase();
      if (current.attrs[key] !== undefined) throw new LtspiceAscError(`Duplicate ${m[1]} attribute.`, i + 1);
      current.attrs[key] = (m[2] ?? '').trim(); continue;
    }
    if ((m = /^TEXT\s+\S+\s+\S+\s+\S+\s+\S+\s+([!;])(.*)$/i.exec(raw))) {
      if (m[1] === ';') continue; // drawing annotation, not simulator input
      // LTspice ASC stores newline as the two characters backslash+n inside TEXT.
      for (const part of m[2].trim().split(/\\n/)) {
        const d = plainMicro(part.trim().replace(/^!/, ''));
        // A `+` line continues the card above it (`.model D1 D(Is=1n\\n+ Rs=1)`).
        if (/^\+/.test(d) && directives.at(-1)?.line === i + 1) directives.at(-1).text += ` ${d.slice(1).trim()}`;
        else if (d) directives.push({text: d, line: i + 1});
      }
      continue;
    }
    if (/^(?:FLAG|WIRE|SYMBOL|SYMATTR|TEXT)\b/i.test(raw)) throw new LtspiceAscError(`Malformed ASC record: ${raw.slice(0, 80)}.`, i + 1);
    throw new LtspiceAscError(`ASC record is not part of an LTspice schematic: "${raw.slice(0, 80)}".`, i + 1);
  }
  if (!symbols.length) throw new LtspiceAscError('The ASC schematic contains no components.');

  // Connectivity as LTspice draws it: wire ends, pins and flags join a wire when they lie on it; two wires that merely
  // cross do not connect (LTspice only joins wires at a junction, where one of them ends).
  const dsu = new DisjointSet(), points = new Map();
  const remember = (p) => { const k = pointKey(...p); dsu.add(k); points.set(k, p); return k; };
  for (const w of wires) { remember([w.x1, w.y1]); remember([w.x2, w.y2]); }
  for (const s of symbols) for (const p of s.pins) remember(p);
  for (const f of flags) remember([f.x, f.y]);
  for (const w of wires) {
    const keys = [...points].filter(([, p]) => isOnSegment(p, w)).map(([k]) => k);
    for (let i = 1; i < keys.length; i++) dsu.union(keys[0], keys[i]);
  }
  // LTspice labels may start with + or - and hold punctuation (`+Vs`, `V.out`); SPICE node names here are identifiers.
  const nodeNames = new Map(), takenNames = new Set(flags.map((f) => f.name.toLowerCase()));
  const netName = (label, line) => {
    if (label === '0') return '0';
    const key = label.toLowerCase();
    if (nodeNames.has(key)) return nodeNames.get(key);
    let name = label;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(label) || label.includes('__')) {
      name = label.replace(/^\+/, 'p').replace(/^-/, 'n').replace(/[^A-Za-z0-9_]/g, '_').replace(/_{2,}/g, '_');
      if (!/^[A-Za-z]/.test(name)) name = `n${name}`;
      let k = 1; const base = name;
      while (takenNames.has(name.toLowerCase())) name = `${base}_${++k}`;
      takenNames.add(name.toLowerCase());
      warnings.push(`Label "${label}" renamed ${name}: EEVL node names are identifiers.`);
    }
    spiceName(name, line, 'node name');
    nodeNames.set(key, name); return name;
  };
  const namedByRoot = new Map(), rootByName = new Map();
  for (const f of flags) {
    const root = dsu.find(pointKey(f.x, f.y)), name = netName(f.name, f.line);
    const prior = rootByName.get(name.toLowerCase());
    if (prior && prior !== root) dsu.union(root, prior);
    else rootByName.set(name.toLowerCase(), root);
  }
  // Two labels on one wire name one net in LTspice. Ground wins; otherwise the first label is kept.
  for (const f of flags) {
    const root = dsu.find(pointKey(f.x, f.y)), name = netName(f.name, f.line);
    const previous = namedByRoot.get(root);
    if (previous && previous.toLowerCase() !== name.toLowerCase()) {
      const keep = name === '0' ? '0' : previous;
      warnings.push(`Labels "${previous}" and "${name}" are on the same wire, so they name one net (${keep === '0' ? 'ground' : keep}), as in LTspice.`);
      namedByRoot.set(root, keep);
      continue;
    }
    namedByRoot.set(root, name);
  }
  const rootNodes = new Map(); let nodeIndex = 1;
  const nodeAt = (p) => {
    const root = dsu.find(pointKey(...p));
    if (namedByRoot.has(root)) return namedByRoot.get(root);
    if (!rootNodes.has(root)) rootNodes.set(root, `N${String(nodeIndex++).padStart(3, '0')}`);
    return rootNodes.get(root);
  };

  const hasAnalysis = (re) => directives.some((d) => re.test(d.text));
  const acOnly = hasAnalysis(/^\.ac\b/i) && !hasAnalysis(/^\.tran\b/i);
  const definedModels = () => new Set([...directives.map((d) => /^\.model\s+(\S+)/i.exec(d.text)?.[1]), ...generatedModelCards.map((d) => /^\.model\s+(\S+)/i.exec(d)?.[1])].filter(Boolean).map((x) => x.toLowerCase()));
  const ids = new Set(), cards = [], generatedCards = [], generatedModelCards = [], jfetModels = new Map();
  let usesOpamp = false, internal = 0;
  const seriesDiodes = [], icModels = new Set(), mappedParts = new Set(), controllers = [], blockLines = [], controllerSubckts = new Map();
  /** Writes the `* @block` line, the X card and the generated `.subckt` of a controller whose nodes are all known. */
  function finishController(ic) {
    const params = {kind: ic.config.kind, comp: ic.config.comp, aux: ic.config.aux, ...ic.params};
    const nodes = powerControllerPortIds(params).map((p) => ic.nodeOf[p]);
    const [card, sub] = powerControllerLines(ic.id, nodes, params);
    cards[ic.card] = card;
    blockLines.push(blockLayoutLine({id: ic.id, type: POWER_CONTROLLER_TYPE, params}, powerControllerParamSchema()));
    controllerSubckts.set(card.split(/\s+/).at(-1), sub);
  }
  const claim = (name, line) => {
    spiceName(name, line, 'instance name');
    if (ids.has(name.toLowerCase())) throw new LtspiceAscError(`Duplicate ASC instance name "${name}".`, line);
    ids.add(name.toLowerCase()); return name;
  };
  const innerNode = (id) => `${id}_n${++internal}`;
  /** Parasitics LTspice lets a capacitor, inductor or voltage source carry, made explicit so the solver sees them. */
  const parasitics = (id, kind, a, b, params, line) => {
    let from = a; const extra = [];
    const series = (letter, value) => {
      const mid = innerNode(id), name = claim(`${letter}${id}_ser`, line);
      extra.push(`${name} ${from} ${mid} ${value}`); from = mid;
    };
    for (const [key, value] of params) {
      if (key === 'rser' || key === 'lser') { if (!isZero(value)) series(key === 'rser' ? 'R' : 'L', value); }
      else if (key === 'rpar' || key === 'cpar') { if (!isZero(value)) extra.push(`${claim(`${key === 'rpar' ? 'R' : 'C'}${id}_par`, line)} ${a} ${b} ${value}`); }
      else if (key === 'ic' && (kind === 'C' || kind === 'L')) continue;
      else if (RATING_KEYS.has(key)) warnings.push(`${id}: LTspice rating ${key}=${value} is documentation only and was ignored.`);
      else throw new LtspiceAscError(`${id}: LTspice parameter "${key}" is not supported by the EEVL import.`, line);
    }
    return {from, extra};
  };

  for (const s of symbols) {
    const originalId = s.attrs.instname;
    if (!originalId) throw new LtspiceAscError(`Symbol "${s.symbol}" has no InstName.`, s.line);
    spiceName(originalId, s.line, 'instance name');
    // `SYMATTR Value ""` is LTspice's empty value; the model name may then come from SpiceModel (e.g. a sw symbol).
    const attr = (k) => (s.attrs[k] ?? '').replace(/^""$/, '').trim();
    const value = plainMicro([attr('value') || attr('spicemodel'), attr('value2')].filter(Boolean).join(' ').trim());
    const spiceLine = plainMicro([s.attrs.spiceline, s.attrs.spiceline2].filter(Boolean).join(' ').trim());
    const n = s.pins.map(nodeAt);
    const letter = {R: 'R', C: 'C', L: 'L', D: 'D', V: 'V', I: 'I', E: 'E', G: 'G', F: 'F', H: 'H', S: 'S', BV: 'E', BI: 'G', Q: 'Q', M: 'M', M4: 'M', J: 'M', OPAMP: 'E', IC: 'X'}[s.kind];
    // LTspice prefixes the symbol's letter when the instance name does not start with it (`U1` of an opamp is `XU1`).
    const id = s.kind === 'J' ? `M${originalId.slice(1)}` : originalId[0].toUpperCase() === letter ? originalId : `${letter}${originalId}`;
    if (id !== originalId && s.kind !== 'J') warnings.push(`${originalId} renamed ${id}: the EEVL card for this element starts with ${letter}.`);
    if (s.kind === 'J') {
      if (ids.has(id.toLowerCase())) throw new LtspiceAscError(`Duplicate ASC instance name "${id}".`, s.line);
      ids.add(id.toLowerCase());
    } else claim(id, s.line);
    const needValue = () => { if (!value) throw new LtspiceAscError(`${id} has no Value attribute.`, s.line); };

    if ((s.kind === 'R' || s.kind === 'C' || s.kind === 'L') && n[0] === n[1]) {
      // Both ends on one net: LTspice simulates it, but it carries no current; the EEVL parser refuses such an element.
      warnings.push(`${id} has both terminals on net ${n[0]} (short-circuited by the drawing) and was left out.`);
      continue;
    }
    if (s.kind === 'R' || s.kind === 'C' || s.kind === 'L') {
      needValue();
      const {params, rest} = splitAssignments(`${value} ${spiceLine}`);
      if (!rest) throw new LtspiceAscError(`${id} has no value.`, s.line);
      const {from, extra} = parasitics(id, s.kind, n[0], n[1], params, s.line);
      const ic = params.get('ic');
      cards.push(`${id} ${from} ${n[1]} ${rest}${ic !== undefined ? ` IC=${ic}` : ''}`, ...extra);
    } else if (s.kind === 'D') {
      // LTspice's diode instance option N=<k> is k identical diodes in series: a derived model (see seriesDiodeModels).
      const {params: dp, rest: drest} = splitAssignments(value);
      const series = dp.has('n') ? Number(dp.get('n')) : 1;
      if (!(Number.isInteger(series) && series >= 1 && series <= 100)) throw new LtspiceAscError(`${id}: N=${dp.get('n')} (diodes in series) must be a whole number from 1 to 100.`, s.line);
      dp.delete('n');
      const base = (dp.size ? value.replace(/\bN\s*=\s*\S+/i, '').trim().split(/\s+/)[0] : drest.split(/\s+/)[0]) || '';
      const model = series > 1 ? `${base || 'D'}_S${series}` : (dp.size ? value.replace(/\bN\s*=\s*\S+/i, '').replace(/\s+/g, ' ').trim() : drest) || 'D';
      if (series > 1) seriesDiodes.push({id, base: base || 'D', name: model, k: series});
      if (!value && !definedModels().has('d')) { generatedModelCards.push('.model D D'); warnings.push(`${id} has no model; the SPICE default diode (.model D D) was used, as LTspice does.`); }
      cards.push(`${id} ${n[0]} ${n[1]} ${model}${spiceLine ? ` ${spiceLine}` : ''}`);
    } else if (s.kind === 'V' || s.kind === 'I') {
      needValue();
      const {params, rest} = splitAssignments(spiceLine);
      if (rest) throw new LtspiceAscError(`${id}: unsupported source option "${rest}".`, s.line);
      let wave = value.replace(/\bSINE\s*\(/i, 'SIN(').replace(/^DC\s+/i, '');
      const ac = /\bAC\s+\S+(?:\s+\S+)?\s*$/i.exec(wave), transient = /\b(?:PULSE|SIN|EXP|PWL|SFFM)\s*\(/i.test(wave);
      if (ac && transient) {
        // The editor's source has one mode: keep the part the schematic's analysis uses.
        if (acOnly) { wave = ac[0].trim(); warnings.push(`${id}: transient waveform dropped; the .ac analysis uses its AC part.`); }
        else { wave = wave.slice(0, ac.index).trim(); warnings.push(`${id}: AC part dropped; EEVL sources hold one mode and the schematic runs a transient.`); }
      }
      if (s.kind === 'I' && params.size) throw new LtspiceAscError(`${id}: current-source options (${[...params.keys()].join(', ')}) are not supported.`, s.line);
      // Series parasitics (Rser) go between n+ and an inner node; the source then sits between the inner node and n-.
      const {from, extra} = s.kind === 'V' ? parasitics(id, 'V', n[0], n[1], params, s.line) : {from: n[0], extra: []};
      cards.push(`${id} ${from} ${n[1]} ${wave}`, ...extra);
    } else if (s.kind === 'E' || s.kind === 'G') {
      needValue();
      const lap = /^laplace\s*=\s*(.+)$/i.exec(value);
      if (lap) {
        if (s.kind === 'G') throw new LtspiceAscError(`${id}: a Laplace transconductance (G ... Laplace=) is not supported; use an E source.`, s.line);
        const control = n[3] === '0' ? `v(${n[2]})` : `v(${n[2]},${n[3]})`;
        cards.push(`${id} ${n[0]} ${n[1]} LAPLACE {${control}} = {${lap[1].trim()}}`);
      } else cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${n[3]} ${value}`);
    } else if (s.kind === 'F' || s.kind === 'H') {
      needValue(); cards.push(`${id} ${n[0]} ${n[1]} ${value}`);
    } else if (s.kind === 'S') {
      needValue(); cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${n[3]} ${value}`);
    } else if (s.kind === 'BV' || s.kind === 'BI') {
      const m = /^([VI])\s*=\s*(.+)$/i.exec(value);
      if (!m || m[1].toUpperCase() !== (s.kind === 'BV' ? 'V' : 'I')) throw new LtspiceAscError(`${id}: expected ${s.kind === 'BV' ? 'V' : 'I'}=<expression> on the behavioral source.`, s.line);
      cards.push(`${id} ${n[0]} ${n[1]} VALUE={${m[2].trim()}}`);
    } else if (s.kind === 'Q') {
      needValue(); cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${value}${spiceLine ? ` ${spiceLine}` : ''}`);
    } else if (s.kind === 'M' || s.kind === 'M4') {
      needValue();
      const bulk = s.kind === 'M4' ? n[3] : n[2];
      cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${bulk} ${value}${spiceLine ? ` ${spiceLine}` : ''}`);
    } else if (s.kind === 'IC') {
      const {part, pinNames} = s.info, found = icModelFor(attr('value') || part, pinNames) ?? icModelFor(part, pinNames);
      if (!found) throw new LtspiceAscError(`${id}: no EEVL model for ${part.toUpperCase()} (pins ${pinNames.join(', ')}). EEVL models op amps (5 pins), ${Object.keys(IC_PARTS).join(', ')}.`, s.line);
      // A switching-converter controller becomes EEVL's generic power converter controller block; its port list is the
      // block's, and the power-stage nodes that are not IC pins (boost, PFC boost: lin/in, sw, out) are found later.
      const config = found.controller ? {kind: found.controller.kind, comp: found.controller.comp ?? 'internal', aux: found.controller.aux ?? 'none'} : null;
      const allPorts = config ? powerControllerPortIds(config) : GENERIC_IC_PORTS[found.model];
      const stagePorts = config && config.kind !== 'buck' ? POWER_STAGE_PORTS[config.kind] : [];
      const pinPorts = allPorts.filter((p) => !stagePorts.includes(p));
      const what = config ? `the ${config.kind} power converter controller` : `the ${found.model} model`;
      const map = config ? mapControllerPins(pinPorts, pinNames) : mapIcPins(found.model, pinNames);
      if (!map) throw new LtspiceAscError(`${id}: the pins of ${part}.asy (${pinNames.join(', ')}) do not match ${what}.`, s.line);
      const ports = map.ports.map((group) => n[group[0]]), gndPort = pinPorts.indexOf('gnd');
      const gnd = gndPort >= 0 ? ports[gndPort] : '0';
      map.ports.forEach((group, k) => group.slice(1).forEach((pin, j) => {
        if (n[pin] !== ports[k]) cards.push(`${claim(`R${id}_${pinPorts[k]}${j + 2}`, s.line)} ${n[pin]} ${ports[k]} 1m`);
      }));
      // Pins the model does not use keep a 1 GΩ path to ground so the nets they drive (soft start, BST, RT...) stay defined.
      map.extra.forEach((pin) => { if (n[pin] !== gnd) cards.push(`${claim(`R${id}_${pinNames[pin].replace(/\+/g, 'P').replace(/-/g, 'N').replace(/[^A-Za-z0-9]/g, '') || pin}`, s.line)} ${n[pin]} ${gnd} 1G`); });
      mappedParts.add(part.toLowerCase());
      if (map.extra.length) warnings.push(`${id} (${part.toUpperCase()}): pins ${map.extra.map((i) => pinNames[i]).join(', ')} are not modeled; each has 1 GΩ to ground.`);
      if (config) {
        const nodeOf = Object.fromEntries(pinPorts.map((p, k) => [p, ports[k]]));
        const ic = {id, part: found.part, line: s.line, card: cards.length, config, params: {...found.params}, nodeOf, gnd};
        cards.push(null);   // the X card, written by finishController once the stage nodes (and the sense resistor) are known
        controllers.push(ic);
        warnings.push(`${id} (${found.part}) is mapped to EEVL's generic power converter controller (${config.kind}, averaged model), set from the datasheet (${IC_PARTS[found.part].ref}); it is not the manufacturer's model.`);
        if (!stagePorts.length) finishController(ic);
      } else {
        const params = Object.entries(found.params).map(([k, v]) => `${k}=${v}`).join(' ');
        cards.push(`${id} ${ports.join(' ')} ${found.model}${params ? ` ${params}` : ''}`);
        icModels.add(found.model);
        warnings.push(found.fromTable
          ? `${id} uses EEVL's simplified ${found.model} model set from the ${found.part} datasheet (${IC_PARTS[found.part].ref}); it is not the manufacturer's model.`
          : `${id} (${part}) uses EEVL's generic op amp model with default parameters (Aol 100k, GBW 1 MHz, SR 1 V/µs); it is not the manufacturer's model.`);
      }
    } else if (s.kind === 'OPAMP') {
      // LTspice's ideal `opamp` symbol: one-pole amplifier with open-loop gain Aol and gain-bandwidth GBW (its defaults
      // Aol=100K, GBW=10Meg). EEVL's op amp card `E out 0 in+ in- Aol GBW=..` has the same single pole, without rails.
      const {params} = splitAssignments(`${spiceLine} ${value.replace(/^opamp\b/i, '')}`);
      const aol = params.get('aol') ?? '100K', gbw = params.get('gbw') ?? '10Meg';
      for (const key of params.keys()) if (key !== 'aol' && key !== 'gbw') throw new LtspiceAscError(`${id}: opamp parameter "${key}" is not supported.`, s.line);
      cards.push(`${id} ${n[2]} 0 ${n[1]} ${n[0]} ${aol} GBW=${gbw}`);
      usesOpamp = true;
    } else {
      if (!value) throw new LtspiceAscError(`${id} has no model name.`, s.line);
        const model = spiceName(value, s.line, 'JFET model name');
        let config = jfetModels.get(model.toLowerCase());
        if (!config) {
          const modelLine = directives.find((d) => new RegExp(`^\\.model\\s+${model}\\s+(?:NJF|PJF)\\b`, 'i').test(d.text));
          if (!modelLine) throw new LtspiceAscError(`JFET model "${model}" is missing or unsupported.`, s.line);
          const m = /^\.model\s+(\S+)\s+(NJF|PJF)\s*\(([^)]*)\)/i.exec(modelLine.text);
          if (!m) throw new LtspiceAscError(`Could not parse JFET model "${model}".`, modelLine.line);
          const par = {beta: 1e-4, vto: -2, lambda: 0, is: 1e-14, n: 1, isr: 0, nr: 2, cgs: 0, cgd: 0, pb: 1, m: 0.5, fc: 0.5, rd: 0, rs: 0, b: 1,
            alpha: 0, vk: 0, xti: 3, eg: 1.11, tnom: 27, tcv: 0, vtotc: 0, betatce: 0, bex: 0, kf: 0, af: 1, nlev: 0, gdsnoi: 1};
          const keys = new Map(Object.keys(par).map((key) => [key.toUpperCase(), key])), seen = new Set();
          const modelTokens = m[3].trim().split(/\s+/).filter(Boolean);
          for (const token of modelTokens) {
            const assignment = /^([A-Za-z]+)\s*=\s*([^\s)]+)$/.exec(token);
            if (!assignment) throw new LtspiceAscError(`Invalid LTspice JFET model parameter "${token}".`, modelLine.line);
            const key = assignment[1].toUpperCase(), target = keys.get(key);
            if (!target) throw new LtspiceAscError(`Unsupported LTspice JFET model parameter "${assignment[1]}".`, modelLine.line);
            if (seen.has(key)) throw new LtspiceAscError(`Duplicate JFET model parameter "${assignment[1]}".`, modelLine.line);
            seen.add(key);
            try { par[target] = parseSpiceNumber(assignment[2]); }
            catch { throw new LtspiceAscError(`Invalid JFET model parameter ${assignment[1]}=${assignment[2]}.`, modelLine.line); }
          }
          if (!modelTokens.length) throw new LtspiceAscError(`JFET model "${model}" has an empty parameter list.`, modelLine.line);
          if (!(par.beta > 0 && Number.isFinite(par.vto) && par.vto < 0 && par.lambda >= 0 && par.rd >= 0 && par.rs >= 0))
            throw new LtspiceAscError(`JFET model "${model}" needs BETA > 0, VTO < 0, and LAMBDA/RD/RS >= 0.`, modelLine.line);
          if (!(par.is > 0 && par.n > 0 && par.isr >= 0 && par.nr > 0 && par.cgs >= 0 && par.cgd >= 0 && par.pb > 0 && par.m > 0 && par.m < 1 && par.fc > 0 && par.fc < 1))
            throw new LtspiceAscError(`JFET model "${model}" has invalid gate-junction or capacitance parameters.`, modelLine.line);
          if (par.b !== 1) throw new LtspiceAscError(`JFET model "${model}" uses B=${par.b}; only the LTspice level-1 default B=1 is represented by the available MOS1 channel.`, modelLine.line);
          if (par.alpha !== 0 || par.vk !== 0) throw new LtspiceAscError(`JFET model "${model}" uses impact-ionization parameters ALPHA/VK, which are not implemented.`, modelLine.line);
          if (par.tnom !== 27 || par.tcv !== 0 || par.vtotc !== 0 || par.betatce !== 0 || par.bex !== 0 || par.xti !== 3 || par.eg !== 1.11)
            throw new LtspiceAscError(`JFET model "${model}" has temperature behavior beyond the fixed 27 °C solver setting.`, modelLine.line);
          const mosKind = m[2].toUpperCase() === 'PJF' ? 'PMOS' : 'NMOS';
          const mosParams = [
            `VTO=${modelNumber(par.vto)}`, `KP=${modelNumber(2 * par.beta)}`,
            ...(par.lambda ? [`LAMBDA=${modelNumber(par.lambda)}`] : []), ...(par.rd ? [`RD=${modelNumber(par.rd)}`] : []), ...(par.rs ? [`RS=${modelNumber(par.rs)}`] : []),
          ];
          directives[directives.indexOf(modelLine)] = {text: `.model ${model} ${mosKind}(${mosParams.join(' ')})`, line: modelLine.line};
          config = {...par, polarity: mosKind === 'PMOS' ? 'p' : 'n', line: modelLine.line};
          jfetModels.set(model.toLowerCase(), config);
          if (par.kf !== 0 || par.nlev !== 0 || par.gdsnoi !== 1) warnings.push(`JFET model "${model}" noise parameters are not simulated by EEVL.`);
        }
        cards.push(`${id} ${n[0]} ${n[1]} ${n[2]} ${n[2]} ${model}`);
        warnings.push(`${originalId} renamed ${id} because the EEVL MOSFET netlist card uses the M designator.`);
        warnings.push(`JFET ${id} is represented by its level-1 channel plus explicit gate-source and gate-drain junction diodes, including leakage and depletion capacitance; its drawing expands into three solver elements.`);
        for (const terminal of ['GS', 'GD']) {
          const diodeId = `D_${id}_${terminal}`, modelId = `EEVL_${id}_${terminal}`;
          spiceName(diodeId, s.line, 'generated gate-diode name'); spiceName(modelId, s.line, 'generated gate-diode model name');
          if (ids.has(diodeId.toLowerCase())) throw new LtspiceAscError(`Generated JFET diode name "${diodeId}" collides with another symbol.`, s.line);
          ids.add(diodeId.toLowerCase());
          if (directives.some((d) => /^\.model\s+(\S+)/i.exec(d.text)?.[1]?.toLowerCase() === modelId.toLowerCase())
            || generatedModelCards.some((d) => /^\.model\s+(\S+)/i.exec(d)?.[1]?.toLowerCase() === modelId.toLowerCase()))
            throw new LtspiceAscError(`Generated JFET diode model name "${modelId}" is already used.`, s.line);
          const gateDiodeParams = [`IS=${modelNumber(config.is)}`, `N=${modelNumber(config.n)}`, `ISR=${modelNumber(config.isr)}`, `NR=${modelNumber(config.nr)}`, `CJO=${modelNumber(terminal === 'GS' ? config.cgs : config.cgd)}`, `VJ=${modelNumber(config.pb)}`, `M=${modelNumber(config.m)}`, `FC=${modelNumber(config.fc)}`];
          generatedModelCards.push(`.model ${modelId} D(${gateDiodeParams.join(' ')})`);
          const reverse = config.polarity === 'p';
          const channel = terminal === 'GS' ? n[2] : n[0];
          generatedCards.push(`${diodeId} ${reverse ? channel : n[1]} ${reverse ? n[1] : channel} ${modelId}`);
        }
    }
  }

  const modelLines = [], analysis = [], passed = [];
  for (const d of directives) {
    const line = d.text.trim();
    const head = line.split(/\s+/)[0].toLowerCase();
    if (head === '.model') {
      // LTspice reads a negative Vh in a SW model as a smooth (log-interpolated) transition over Vt ± |Vh|, without
      // hysteresis. The EEVL switch is memoryless and already reads VH as that half-width, so |Vh| is passed on.
      const sw = /^\.model\s+(\S+)\s+sw\b/i.exec(line);
      if (sw && /\bvh\s*=\s*-/i.test(line)) {
        modelLines.push(line.replace(/\b(vh\s*=\s*)-/i, '$1'));
        warnings.push(`Switch model ${sw[1]}: negative Vh (smooth transition) became VH=|Vh|; EEVL uses a tanh transition of that half-width, not LTspice's exact curve.`);
        continue;
      }
      modelLines.push(line); continue;
    }
    if (head === '.tran') {
      const args = line.replace(/^\.tran\s*/i, '').trim().split(/\s+/).filter(Boolean);
      const flagsUsed = args.filter((a) => /^[a-z]+$/i.test(a)).map((a) => a.toLowerCase()), nums = args.filter((a) => !/^[a-z]+$/i.test(a));
      for (const f of flagsUsed) if (!['uic', 'startup', 'steady', 'nodiscard'].includes(f)) throw new LtspiceAscError(`Unsupported .tran option "${f}".`, d.line);
      const dropped = flagsUsed.filter((f) => f !== 'uic');
      if (dropped.length) warnings.push(`LTspice .tran option(s) ${dropped.join(', ')} ignored.`);
      const uic = flagsUsed.includes('uic') ? ' uic' : '';
      if (nums.length < 1 || nums.length > 4) throw new LtspiceAscError('Expected .tran [Tstep] Tstop [Tstart [Tmaxstep]].', d.line);
      if (nums.length === 1) nums.unshift('0');
      const [step, stop, start = '0', maxstep] = nums;
      if (isZero(step)) {
        const hasMaxStep = maxstep && !isZero(maxstep);
        let defaultStep;
        try { defaultStep = parseSpiceNumber(stop) / 1000; }
        catch { throw new LtspiceAscError('Invalid stop time in LTspice .tran card.', d.line); }
        // At least 50 points per period of the fastest SIN source, so a line-frequency waveform is drawn smoothly.
        for (const c of [...cards, ...directives.map((x) => x.text)]) {
          const f = /\bSIN\(\s*\S+\s+\S+\s+([^\s)]+)/i.exec(c)?.[1];
          let freq = 0; try { freq = f ? parseSpiceNumber(f) : 0; } catch { freq = 0; }
          if (freq > 0) defaultStep = Math.min(defaultStep, 1 / (50 * freq));
        }
        const tstep = hasMaxStep ? maxstep : modelNumber(defaultStep);
        analysis.push(`.tran ${tstep} ${stop} ${start}${uic}`);
        if (!hasMaxStep) warnings.push('LTspice .tran used automatic maximum step; EEVL uses stop/1000 as the output step (at most 1/50 of the period of the fastest SIN source).');
      } else analysis.push(`.tran ${step} ${stop} ${start}${maxstep ? ` ${maxstep}` : ''}${uic}`);
      continue;
    }
    if ((head === '.lib' || head === '.inc' || head === '.include')) {
      const file = line.split(/\s+/)[1]?.replace(/^["']|["']$/g, '') ?? '', base = file.replace(/\\/g, '/').split('/').pop().toLowerCase();
      if (base === 'opamp.sub' && usesOpamp) continue; // the ideal opamp is built in (above)
      if (mappedParts.has(base.replace(/\.(?:sub|lib|mod)$/, ''))) { warnings.push(`${head} ${file} dropped: EEVL uses its own model for that part.`); continue; }
      if (/^(?:ltc|lt|adi|standard|ltm)[\w-]*\.(?:lib|sub|mod)$/.test(base) || /^standard\./.test(base))
        throw new LtspiceAscError(`${head} ${file}: this LTspice library ships with LTspice under Analog Devices' license and is not available in EEVL.`, d.line);
      warnings.push(`${head} ${file}: the file must be in the EEVL Spice folder for the import to find it.`);
      passed.push(line); continue;
    }
    if (head === '.end') continue;
    if ((head === '.param' || head === '.params') && !line.includes('=')) {
      const w = line.split(/\s+/);
      if (w.length !== 3) throw new LtspiceAscError(`Expected .param name=value: "${line}".`, d.line);
      passed.push(`.param ${w[1]}=${w[2]}`); continue; // LTspice also reads `.param name value`
    }
    if (PASS_DIRECTIVES.has(head)) { (/^\.(?:op|ac|dc)$/.test(head) ? analysis : passed).push(line); continue; }
    if (IGNORED_DIRECTIVES.has(head)) { warnings.push(`Ignored LTspice directive ${head}: it does not change the EEVL simulation.`); continue; }
    if (head.startsWith('.')) throw new LtspiceAscError(`Unsupported LTspice directive "${line.split(/\s+/)[0]}".`, d.line);
    if (head.startsWith('*')) continue;
    passed.push(line); // a SPICE card typed on the sheet, e.g. `K1 L1 L2 1` coupling two inductors
  }
  if (usesOpamp) warnings.push('LTspice opamp symbols became EEVL one-pole op amps (Aol, GBW); the output has no supply rails or slew-rate limit.');
  modelLines.push(...generatedModelCards);
  cards.push(...generatedCards);
  if (!analysis.length) warnings.push('The schematic has no .tran, .ac, .dc or .op directive; choose the analysis in the EEVL Spice panel.');
  const known = definedModels();
  // Element cards from symbols and those typed on the sheet (`!L1 a b 1u`), as token lists.
  const cardTokens = () => [...cards.filter(Boolean), ...passed.filter((l) => /^[a-z]/i.test(l))].map((c) => ({t: c.split(/\s+/)}));
  const ofKind = (letter) => cardTokens().filter(({t}) => t[0][0].toUpperCase() === letter);
  /** Finds the power stage each boost / PFC boost controller drives: the MOSFET on GATE (directly or through one resistor),
   * the inductor and diode at its drain, and the sense resistor from its source to ground. The coupling of that inductor
   * (an auxiliary winding) is dropped. */
  const valueOf = (word) => { try { return parseSpiceNumber(word); } catch { return NaN; } };
  /** Value of the current-sense resistor from the MOSFET source to the controller ground (numeric, positive). */
  function senseResistor(ic, fail, fet, src) {
    const rs = ofKind('R').find(({t}) => (t[1] === src && t[2] === ic.gnd) || (t[2] === src && t[1] === ic.gnd));
    const v = rs ? valueOf(rs.t[3]) : NaN;
    if (!(v > 0)) fail(`a current-sense resistor with a numeric value from the source of ${fet} to ground`);
    return +modelNumber(v);
  }
  /** Flyback stage: the primary winding at the drain, its coupling K to the other windings, the secondary (a winding with
   * a diode whose anode is on it: OUT is the cathode, RET the winding's other end) and, when one feeds FB through a
   * resistor, the auxiliary winding. Turns ratios from the inductances (n = sqrt(L1/L2)). The coupling is dropped; the
   * auxiliary winding is replaced by the controller's AUX pin (its flyback plateau); primary and secondary stay as plain
   * inductors (the primary carries the magnetizing current). */
  function resolveFlyback(ic, fail, fet, sw, src, prim) {
    const lin = prim[1] === sw ? prim[2] : prim[1], lc = (w) => w.toLowerCase();
    const kIndex = passed.findIndex((l) => { const w = l.split(/\s+/); return /^k/i.test(w[0]) && w.slice(1).some((x) => lc(x) === lc(prim[0])); });
    if (kIndex < 0) fail(`a coupling K between ${prim[0]} and the secondary winding`);
    const kWords = passed[kIndex].split(/\s+/), others = kWords.slice(1, -1).filter((w) => lc(w) !== lc(prim[0]));
    const card = (name) => ofKind('L').find(({t}) => lc(t[0]) === lc(name))?.t;
    const windings = others.map(card);
    if (windings.some((w) => !w)) fail(`the inductors of ${kWords[0]} drawn or typed in the schematic`);
    const resistorsTo = (net) => ofKind('R').filter(({t}) => t[1] === net || t[2] === net).map(({t}) => (t[1] === net ? t[2] : t[1]));
    const aux = windings.find((w) => [w[1], w[2]].some((n) => n !== ic.gnd && resistorsTo(n).includes(ic.nodeOf.fb)));
    let sec = null, out = null, ret = null;
    for (const w of windings) {
      if (w === aux) continue;
      // the rectifier's anode is on the winding's hot end (the ground end of a secondary returned to ground also reaches
      // the anodes of a bridge rectifier, so the controller ground is not taken as the hot end)
      const d = ofKind('D').find(({t}) => t[1] !== ic.gnd && (t[1] === w[1] || t[1] === w[2]));
      if (d) { sec = w; out = d.t[2]; ret = d.t[1] === w[1] ? w[2] : w[1]; break; }
    }
    if (!sec) fail(`a secondary winding of ${kWords[0]} with a rectifier diode whose anode is on the winding`);
    const lp = valueOf(prim[3]), ls = valueOf(sec[3]);
    if (!(lp > 0 && ls > 0)) fail(`numeric inductances on ${prim[0]} and ${sec[0]}`);
    ic.params.Nps = +Math.sqrt(lp / ls).toPrecision(6);
    let auxNode;
    if (aux) {
      const hot = aux[1] === ic.gnd ? aux[2] : aux[2] === ic.gnd ? aux[1] : null;
      if (!hot) fail(`the auxiliary winding ${aux[0]} returned to the controller ground`);
      const la = valueOf(aux[3]);
      if (!(la > 0)) fail(`a numeric inductance on ${aux[0]}`);
      ic.params.Naux = +Math.sqrt(la / ls).toPrecision(6);
      auxNode = hot;
      const k = cards.findIndex((c) => c && lc(c.split(/\s+/)[0]) === lc(aux[0]));
      if (k >= 0) cards[k] = null; else passed.splice(passed.findIndex((l) => lc(l.split(/\s+/)[0]) === lc(aux[0])), 1);
    } else auxNode = `${ic.id}_aux`;
    passed.splice(passed.findIndex((l) => l.split(/\s+/)[0] === kWords[0]), 1);
    Object.assign(ic.nodeOf, {[POWER_STAGE_PORTS[ic.config.kind][0]]: lin, sw, out, ret, aux: auxNode});
    if (ic.config.kind === 'pfc_flyback') ic.params.Rs = senseResistor(ic, fail, fet, src);
    finishController(ic);
    warnings.push(`${ic.id} (${ic.part}): the switching of ${fet} and of the output rectifier is replaced by its cycle average, inside the controller: ${prim[0]} (from ${lin} to the drain ${sw}) carries the cycle-average magnetizing current, the input supplies it only while ${fet} would be on, and Nps = ${ic.params.Nps} times it reaches ${out} (from ${ret}) while it would be off. GATE stays low, so ${fet} stays off. No switching ripple.${ic.config.kind === 'pfc_flyback' ? ' Critical conduction: average magnetizing current = peak / 2; the DCM pin is not used.' : ''}`);
    warnings.push(`${kWords[0]} (coupling of ${[prim[0], ...others].join(', ')}) dropped: the averaged controller transfers the energy; ${sec[0]} stays as a plain inductor${aux ? `, and ${aux[0]} is replaced by the controller's AUX pin, which holds ${auxNode} at the winding's flyback plateau Naux·(Vout + Vfo) with Naux = ${ic.params.Naux} (what the FB divider samples and the bias supply rectifies)` : ''}.`);
  }
  function resolveStage() {
    for (const ic of controllers) {
      if (ic.config.kind === 'buck') continue;
      const fail = (what) => { throw new LtspiceAscError(`${ic.id} (${ic.part}): EEVL's averaged ${ic.config.kind} controller needs ${what}.`, ic.line); };
      if (!ic.nodeOf.gate) fail('a GATE pin');
      const gateNets = new Set([ic.nodeOf.gate]);
      for (const {t} of ofKind('R')) { if (t[1] === ic.nodeOf.gate) gateNets.add(t[2]); else if (t[2] === ic.nodeOf.gate) gateNets.add(t[1]); }
      const fets = ofKind('M').filter(({t}) => gateNets.has(t[2]));
      if (fets.length !== 1) fail('exactly one MOSFET whose gate is driven by GATE (directly or through a resistor)');
      const [fet, sw, , src] = fets[0].t;
      const inductors = ofKind('L').filter(({t}) => t[1] === sw || t[2] === sw), diodes = ofKind('D').filter(({t}) => t[1] === sw);
      if (inductors.length !== 1) fail(`one inductor at the drain of ${fet} (net ${sw})`);
      if (ic.config.kind === 'flyback' || ic.config.kind === 'pfc_flyback') { resolveFlyback(ic, fail, fet, sw, src, inductors[0].t); continue; }
      if (diodes.length !== 1) fail(`one boost diode whose anode is the drain of ${fet} (net ${sw})`);
      const ind = inductors[0].t, lin = ind[1] === sw ? ind[2] : ind[1], out = diodes[0].t[2];
      Object.assign(ic.nodeOf, {[POWER_STAGE_PORTS[ic.config.kind][0]]: lin, sw, out});
      if (ic.config.kind === 'pfc_boost') ic.params.Rs = senseResistor(ic, fail, fet, src);
      finishController(ic);
      warnings.push(`${ic.id} (${ic.part}): the switching of ${fet} and ${diodes[0].t[0]} is replaced by its cycle average, inside the controller between ${lin}, ${sw} and ${out}. GATE stays low, so ${fet} stays off; I(${ind[0]}) is the cycle-average inductor current, without switching ripple.${ic.config.kind === 'pfc_boost' ? ' Critical conduction: average current = peak / 2; the DCM pin is not used.' : ''}`);
      // An auxiliary winding coupled to the boost inductor would only see the averaged inductor voltage, and a perfectly
      // coupled one (K = 1) with its small RC loads made the averaged transient fail to converge.
      for (let k = passed.length - 1; k >= 0; k--) {
        const words = passed[k].split(/\s+/);
        if (/^k/i.test(words[0]) && words.slice(1).some((w) => w.toLowerCase() === ind[0].toLowerCase())) {
          warnings.push(`${words[0]} (coupling of ${ind[0]}) dropped: with the averaged controller the winding only sees the cycle-average voltage of ${ind[0]}; the other winding stays as a plain inductor.`);
          passed.splice(k, 1);
        }
      }
    }
  }
  /** A voltage source whose two nets reach only diodes (the AC input of a bridge rectifier) floats whenever every diode is
   * off; LTspice holds it with its junction gmin. EEVL gets a well-conditioned matrix from 100 MΩ to ground instead. */
  function groundFloatingSources() {
    const tokens = cardTokens();
    for (const {t} of tokens) {
      if (t[0][0].toUpperCase() !== 'V' || t[1] === '0' || t[2] === '0') continue;
      const onlyDiodes = (net) => tokens.every(({t: u}) => u === t || u[0][0].toUpperCase() === 'D' || !u.slice(1).includes(net));
      if (!onlyDiodes(t[1]) || !onlyDiodes(t[2])) continue;
      cards.push(`${claim(`R${t[0]}_gnd`, 0)} ${t[2]} 0 100Meg`);
      warnings.push(`R${t[0]}_gnd (100 MΩ from ${t[2]} to ground) added: ${t[0]} feeds only diodes, so it floats when they are all off.`);
    }
  }
  const needsLibrary = passed.some((l) => /^\.(?:lib|inc|include)\b/i.test(l));
  if (!needsLibrary) for (const s of symbols) {
    const model = ((s.attrs.value ?? '').replace(/^""$/, '').trim() || (s.attrs.spicemodel ?? '').trim()).split(/\s+/)[0];
    if (!['D', 'Q', 'M', 'M4', 'S'].includes(s.kind) || !model || known.has(model.toLowerCase())) continue;
    // LTspice takes such a model from its bundled libraries (standard.dio/bjt/mos), which EEVL does not ship.
    if (s.kind === 'S') throw new LtspiceAscError(`Model "${model}" of ${s.attrs.instname} is not defined in the schematic; add its .model SW(...) line.`, s.line);
    const part = DEVICE_PARTS[model.toUpperCase()], type = defaultDeviceType(s);
    if (part && part.type === type) {
      modelLines.push(`.model ${model} ${type}(${part.params})`);
      warnings.push(`Model ${model} (${s.attrs.instname}) is not in the schematic: EEVL used its own approximate ${type} model from the datasheet (${part.ref}), not LTspice's library model.`);
    } else {
      modelLines.push(`.model ${model} ${type}${DEFAULT_DEVICE_PARAMS[type] ? `(${DEFAULT_DEVICE_PARAMS[type]})` : ''}`);
      warnings.push(`Model ${model} (${s.attrs.instname}) is not in the schematic and EEVL does not know it: a generic ${type} model${DEFAULT_DEVICE_PARAMS[type] ? ` (${DEFAULT_DEVICE_PARAMS[type]})` : ' with the SPICE default parameters'} was used. Add the .model line for the real part.`);
    }
    known.add(model.toLowerCase());
  }
  if (controllers.length) resolveStage();
  groundFloatingSources();
  // N=<k> diodes in series: one model with k times the emission coefficient, series resistance and breakdown voltage
  // and 1/k of the junction capacitance (k identical junctions carry the same current and share the voltage).
  const seen = new Set();
  for (const sd of seriesDiodes) {
    if (seen.has(sd.name.toLowerCase())) continue;
    seen.add(sd.name.toLowerCase());
    const line = [...modelLines, ...passed].find((l) => new RegExp(`^\\.model\\s+${sd.base.replace(/[^A-Za-z0-9_]/g, (c) => '\\' + c)}\\s+D\\b`, 'i').test(l));
    const inner = line ? (/\(([^)]*)\)/.exec(line)?.[1] ?? line.replace(/^\.model\s+\S+\s+D\s*/i, '')) : '';
    const {params: mp} = splitAssignments(inner.replace(/,/g, ' '));
    const scaled = (k, f) => { const v = mp.has(k) ? valueOf(mp.get(k)) : NaN; return Number.isFinite(v) ? modelNumber(f(v)) : null; };
    mp.set('n', scaled('n', (v) => v * sd.k) ?? String(sd.k));
    for (const [k, f] of [['rs', (v) => v * sd.k], ['bv', (v) => v * sd.k], ['cjo', (v) => v / sd.k]]) { const v = scaled(k, f); if (v !== null) mp.set(k, v); }
    modelLines.push(`.model ${sd.name} D(${[...mp].map(([k, v]) => `${k.toUpperCase()}=${v}`).join(' ')})`);
    warnings.push(`${sd.id}: ${sd.k} diodes ${sd.base} in series (LTspice N=${sd.k}) use the derived model ${sd.name} (N, RS and BV times ${sd.k}, CJO divided by ${sd.k}).`);
  }
  const uniqueModels = new Set();
  for (const line of modelLines) {
    const name = /^\.model\s+(\S+)/i.exec(line)?.[1]?.toLowerCase();
    if (name && uniqueModels.has(name)) throw new LtspiceAscError(`Duplicate model "${name}" in ASC.`);
    if (name) uniqueModels.add(name);
  }
  const subckts = [...[...icModels].map(genericIcSubckt), ...controllerSubckts.values()];
  const netlist = [String(title).replace(/[\r\n]+/g, ' ').trim() || 'Imported LTspice schematic', ...blockLines, ...cards.filter(Boolean), ...passed, ...subckts, ...modelLines, ...analysis, '.end', ''].join('\n');
  return {netlist, warnings: [...new Set(warnings)], stats: {components: cards.filter(Boolean).length, wires: wires.length, labels: flags.length}};
}
