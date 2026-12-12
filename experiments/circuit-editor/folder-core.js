// Pure helpers of the circuit editor's folder column (no DOM, no File System Access): which files are netlists / libraries, which
// subcircuits a text defines, the {name: text} map that `.include` / `.lib` read, and the text edit that places a subcircuit instance.
// The panel itself (folder-panel.js) reads the disk; everything decided here is tested in Node (tests/circuit-editor-folder.test.mjs).
import {splitTokens, expandNetlistText} from '../../assets/js/circuits/netlist-expand.js';
import {parseNetlist} from '../../assets/js/circuits/nonlinear-netlist.js';
import {parseNetlistText} from '../../assets/js/editor/domains/analog-sync.js?v=1.1.183';

/** Files that are circuits: a click opens them in the editor. */
export const CIRCUIT_EXTENSIONS = Object.freeze(['cir', 'sp', 'spice', 'net', 'ckt', 'txt', 'asc']);
/** Files that only hold definitions (models, subcircuits): a click lists what they define. */
export const LIBRARY_EXTENSIONS = Object.freeze(['lib', 'inc', 'mod', 'sub', 'subckt', 'lb', 'asy']);
/** LTspice files (schematic .asc, symbol .asy): saved as UTF-16LE or Windows-1252, so they are read as bytes. */
export const isLtspiceFile = (name) => /\.(?:asc|asy)$/i.test(String(name));
export const FOLDER_LIMITS = Object.freeze({fileBytes: 256 * 1024, totalBytes: 8 * 1024 * 1024, files: 400, depth: 6});

const ext = (name) => (/\.([^.\\/]+)$/.exec(String(name))?.[1] ?? '').toLowerCase();
export const isCircuitFile = (name) => CIRCUIT_EXTENSIONS.includes(ext(name));
export const isLibraryFile = (name) => LIBRARY_EXTENSIONS.includes(ext(name));
/** Text files the folder column reads (circuits and libraries). */
export const isNetlistFile = (name) => isCircuitFile(name) || isLibraryFile(name);

/** Cards of a text with continuation lines joined and comments dropped, keeping the 1-based line where each card starts. */
function cardsOf(text) {
  const out = [];
  let last = null;
  String(text).replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (!t || t[0] === '*' || t[0] === ';') return;
    const body = t.replace(/\s;.*$/, '').trim();
    if (body[0] === '+') { if (last) last.text += ' ' + body.slice(1).trim(); return; }
    last = {line: i + 1, text: body};
    out.push(last);
  });
  return out;
}

/**
 * Subcircuits defined by a text: [{name, ports, params: [[name, default]], line, models: [names]}]. Nested definitions are reported too
 * (a nested one is only visible inside its parent, so it is flagged `nested: true` and not offered for insertion).
 */
export function scanSubcircuits(text) {
  const found = [], stack = [];
  for (const c of cardsOf(text)) {
    const w = splitTokens(c.text), head = (w[0] ?? '').toLowerCase();
    if (head === '.subckt' && w[1]) {
      const ports = [], params = [];
      let inParams = false;
      for (const t of w.slice(2)) {
        if (/^params:?$/i.test(t)) { inParams = true; continue; }
        const eq = t.indexOf('=');
        if (eq > 0) { inParams = true; params.push([t.slice(0, eq), t.slice(eq + 1)]); } else if (!inParams) ports.push(t);
      }
      const sub = {name: w[1], ports, params, line: c.line, nested: stack.length > 0};
      found.push(sub); stack.push(sub);
    } else if (head === '.ends') stack.pop();
  }
  return found;
}

/** `.model` names defined at any level of a text. */
export function scanModels(text) {
  return cardsOf(text).map((c) => splitTokens(c.text)).filter((w) => (w[0] ?? '').toLowerCase() === '.model' && w[1]).map((w) => w[1]);
}

/** Catalog model cards without treating subcircuit-local names as globally visible. */
export function scanModelDefinitions(text) {
  let depth = 0, librarySection = false;
  const models = [];
  for (const card of cardsOf(text)) {
    const tokens = splitTokens(card.text), directive = (tokens[0] ?? '').toLowerCase();
    if (directive === '.subckt') { depth++; continue; }
    if (directive === '.ends') { depth = Math.max(0, depth - 1); continue; }
    // A named .lib section is only visible when that section is selected.
    if (directive === '.lib' && tokens.length === 2 && /^[A-Za-z_][\w-]*$/.test(tokens[1])) { librarySection = true; continue; }
    if (directive === '.endl') { librarySection = false; continue; }
    if (directive !== '.model' || !tokens[1] || !tokens[2]) continue;
    const kind = tokens[2].replace(/\(.*/, '').toUpperCase();
    models.push({name: tokens[1], kind, line: card.line, nested: depth > 0 || librarySection});
  }
  return models;
}

/** Select globally visible model cards with an unambiguous file basename and model name. */
export function eligibleFolderModels(files, kind) {
  const entries = Object.entries(files ?? {}), wanted = String(kind).toUpperCase();
  const basenameCounts = new Map(), nameCounts = new Map();
  for (const [path] of entries) {
    const base = path.split('/').pop().toLowerCase();
    basenameCounts.set(base, (basenameCounts.get(base) ?? 0) + 1);
  }
  const candidates = entries.flatMap(([path, text]) => scanModelDefinitions(text)
    .filter((model) => !model.nested)
    .map((model) => ({...model, path})));
  for (const model of candidates) {
    const name = model.name.toLowerCase();
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  return candidates.filter((model) => model.kind === wanted && basenameCounts.get(model.path.split('/').pop().toLowerCase()) === 1 && nameCounts.get(model.name.toLowerCase()) === 1);
}

/**
 * Reading plan of a directory listing: the text files to read, under the limits (per file, total, count), in listing order.
 * `entries`: [{path, size, kind}]; returns {read: [path], skipped: [{path, reason}]}.
 */
export function planLibraryReads(entries, limits = FOLDER_LIMITS) {
  const read = [], skipped = [];
  let bytes = 0;
  for (const e of entries) {
    if (e.kind !== 'file' || !isNetlistFile(e.path)) continue;
    if (e.size > limits.fileBytes) { skipped.push({path: e.path, reason: 'file-too-big'}); continue; }
    if (read.length >= limits.files || bytes + e.size > limits.totalBytes) { skipped.push({path: e.path, reason: 'folder-limit'}); continue; }
    bytes += e.size; read.push(e.path);
  }
  return {read, skipped};
}

/**
 * The file map `.include` / `.lib` read: {relative path: text}. Lookup by those directives is by base name, so two files with the
 * same base name in different folders are ambiguous; `duplicates` lists the base names that repeat.
 */
export function buildFilesMap(texts) {
  const files = {}, seen = new Map(), duplicates = new Set();
  for (const [path, text] of texts) {
    files[path] = text;
    const base = path.split('/').pop().toLowerCase();
    if (seen.has(base)) duplicates.add(base); else seen.set(base, path);
  }
  return {files, duplicates: [...duplicates].sort()};
}

const nameTaken = (text, name) => cardsOf(text).some((c) => (splitTokens(c.text)[0] ?? '').toLowerCase() === name.toLowerCase());
/** The first of X1, X2, ... that no card of the text uses. */
export function nextInstanceName(text) {
  for (let n = 1; ; n++) if (!nameTaken(text, 'X' + n)) return 'X' + n;
}
const hasInclude = (text, base) => cardsOf(text).some((c) => {
  const w = splitTokens(c.text), h = (w[0] ?? '').toLowerCase();
  return (h === '.include' || h === '.inc' || h === '.lib') && w[1] && w[1].replace(/^["']|["']$/g, '').split(/[\\/]/).pop().toLowerCase() === base.toLowerCase();
});

/** Replace a simple diode card's model and add its library include; preserve nodes and layout comments. */
export function assignDiodeModelText(text, diodeId, selection, files) {
  if (!/^[Dd][A-Za-z0-9_]*$/.test(diodeId)) throw new TypeError('Invalid diode name');
  const eligible = eligibleFolderModels(files, 'D');
  const match = eligible.find((m) => m.path === selection?.path && m.name.toLowerCase() === String(selection?.name ?? '').toLowerCase());
  if (!match || !/^[A-Za-z][A-Za-z0-9_]*$/.test(match.name)) throw new RangeError('Model is not an unambiguous global diode model');
  if (scanModelDefinitions(text).some((m) => !m.nested && m.name.toLowerCase() === match.name.toLowerCase())) throw new RangeError('A model with this name is already defined in the circuit');
  const base = match.path.split('/').pop();
  if (!/^[^"\\/;$\x00-\x1f]+$/.test(base)) throw new RangeError('Unsupported library filename');
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const indices = [];
  for (let i = 1; i < lines.length; i++) {
    const m = /^\s*([^\s]+)\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)\s*$/.exec(lines[i]);
    if (m && m[1].toLowerCase() === diodeId.toLowerCase()) indices.push({i, match:m});
  }
  if (indices.length !== 1) throw new RangeError('Expected exactly one simple diode card');
  const {i, match:m} = indices[0];
  lines[i] = `${m[1]} ${m[2]} ${m[3]} ${match.name}`;
  const paramLine = new RegExp(`^\\s*\\*\\s*@params\\s+${diodeId}\\s+`, 'i');
  const parameterLines = lines.map((line, index) => paramLine.test(line) ? index : -1).filter((index) => index >= 0);
  if (parameterLines.length > 1) throw new RangeError('Duplicate diode layout parameter comments');
  const reference = `libraryFile=${encodeURIComponent(base)} libraryModel=${match.name} modelLevel=folder-diode`;
  if (parameterLines.length) {
    const index = parameterLines[0];
    lines[index] = lines[index].replace(/\s+(?:library(?:File|Model)|modelLevel)=\S+/gi, '') + ' ' + reference;
  } else {
    const end = lines.findIndex((line, index) => index > 0 && /^\s*\.end\s*$/i.test(line));
    lines.splice(end < 0 ? lines.length : end, 0, `* @params ${diodeId} ${reference}`);
  }
  if (!hasInclude(text, base)) {
    const end = lines.findIndex((line, index) => index > 0 && /^\s*\.end\s*$/i.test(line));
    lines.splice(end < 0 ? lines.length : end, 0, `.include "${base}"`);
  }
  return lines.join('\n');
}

/** Check the complete expanded circuit before offering a folder model as simulatable. */
export function validateDiodeModelSelection(text, diodeId, selection, files) {
  try {
    const candidate = assignDiodeModelText(text, diodeId, selection, files);
    const expanded = expandNetlistText(candidate, {files});
    const errors = expanded.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length) return {ok:false, diagnostics:errors};
    const parsed = parseNetlist(expanded.text);
    const diode = parsed.diodes.find((d) => d.name.toLowerCase() === diodeId.toLowerCase());
    if (!diode || diode.model.toLowerCase() !== selection.name.toLowerCase()) return {ok:false, diagnostics:[{code:'model-mismatch',message:'The diode model could not be resolved.'}]};
    const graph = parseNetlistText(candidate, {files});
    if (!graph.ok) return {ok:false, diagnostics:graph.diagnostics.filter((d) => d.severity === 'error')};
    const component = graph.state.components.find((c) => c.id.toLowerCase() === diodeId.toLowerCase());
    if (component?.params.modelLevel !== 'folder-diode' || component?.params.libraryFile !== selection.path.split('/').pop() || String(component?.params.libraryModel ?? '').toLowerCase() !== selection.name.toLowerCase()) return {ok:false, diagnostics:[{code:'reference-not-preserved',message:'The diagram could not preserve the library model reference.'}]};
    return {ok:true, text:candidate, model:{name:diode.model, is:diode.Is, n:diode.n, rs:diode.rs}};
  } catch (error) {
    return {ok:false, diagnostics:[{code:error.code ?? 'invalid-selection', message:error.message, ...(error.lineNumber ? {line:error.lineNumber} : {})}]};
  }
}

/**
 * Netlist text with an instance of `sub` (from scanSubcircuits) added before `.end`, plus the `.include "<file>"` that defines it when
 * the text does not include that file yet. The instance's pins get the node names `<instance>_<port>` (unconnected until wired). Returns
 * {text, instance}.
 */
export function insertSubcircuitText(text, sub, file) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (/^\s*\.end\s*$/i.test(lines[i])) { end = i; break; }
  if (end < 0) { end = lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length; }
  const instance = nextInstanceName(text), base = file.split('/').pop();
  const add = [];
  if (!hasInclude(text, base)) add.push(`.include "${base}"`);
  add.push([instance, ...sub.ports.map((p) => `${instance}_${p}`), sub.name].join(' '));
  lines.splice(end, 0, ...add);
  return {text: lines.join('\n'), instance};
}

/* ---------------- "Buscar na pasta": catalog of everything the folder offers (models and subcircuits) ---------------- */
/** Model kinds of the catalog and the card each one inserts: D (diode), NPN/PNP (BJT), NMOS/PMOS (MOSFET). */
export const CATALOG_KINDS = Object.freeze(['D', 'NPN', 'PNP', 'NMOS', 'PMOS']);
const MODEL_PINS = Object.freeze({D: ['a', 'k'], NPN: ['c', 'b', 'e'], PNP: ['c', 'b', 'e'], NMOS: ['d', 'g', 's'], PMOS: ['d', 'g', 's']});
const MODEL_LETTER = Object.freeze({D: 'D', NPN: 'Q', PNP: 'Q', NMOS: 'M', PMOS: 'M'});
/**
 * Everything usable from the folder files ({path: text}): the globally visible `.model` cards of the kinds above and the top-level
 * subcircuits. Items: {type: 'model'|'subckt', kind ('D' | 'NPN' | ... | 'SUBCKT'), name, path, ports, params}. Sorted by path, then name.
 * Names are not required to be unique here (the user sees the file); `ambiguous` marks a name defined in more than one file.
 */
export function folderCatalog(files) {
  const items = [];
  for (const [path, text] of Object.entries(files ?? {})) {
    for (const m of scanModelDefinitions(text)) if (!m.nested && CATALOG_KINDS.includes(m.kind)) items.push({type: 'model', kind: m.kind, name: m.name, path, ports: MODEL_PINS[m.kind], params: []});
    for (const sub of scanSubcircuits(text)) if (!sub.nested) items.push({type: 'subckt', kind: 'SUBCKT', name: sub.name, path, ports: sub.ports, params: sub.params});
  }
  const count = new Map();
  for (const it of items) { const k = `${it.type}:${it.name.toLowerCase()}`; count.set(k, (count.get(k) ?? 0) + 1); }
  for (const it of items) it.ambiguous = count.get(`${it.type}:${it.name.toLowerCase()}`) > 1;
  return items.sort((a, b) => a.path.localeCompare(b.path) || a.name.localeCompare(b.name));
}
/** Catalog items whose name, file or pins contain every word of `query` (case-insensitive), optionally of one kind (D, NPN, ..., SUBCKT). */
export function filterCatalog(items, query = '', kind = '') {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return (items ?? []).filter((it) => (!kind || it.kind === kind)
    && words.every((w) => `${it.name} ${it.path} ${it.ports.join(' ')} ${it.kind}`.toLowerCase().includes(w)));
}
/** Pin names of a subcircuit mapped to the roles a simple 2/3-terminal part has, by name (IN+ / OUT / VCC ...): a suggestion the user can edit. */
export function suggestPinRoles(ports) {
  const role = (p) => {
    const n = String(p).toLowerCase().replace(/[^a-z0-9+\-]/g, '');
    if (/^(in\+|inp|ip|noninv|vp|plus|\+)$/.test(n)) return 'in+';
    if (/^(in-|inn|im|inv|vm|minus|-)$/.test(n)) return 'in-';
    if (/^(out|output|o|vout|y)$/.test(n)) return 'out';
    if (/^(vcc|vdd|vs\+|v\+|vpos|vp\+|supply)$/.test(n)) return 'vcc';
    if (/^(vee|vss|vs-|v-|vneg|gnd|ground|0)$/.test(n)) return 'vee';
    return '';
  };
  return ports.map((p) => ({pin: p, role: role(p)}));
}
/**
 * Netlist text with one device of the catalog model added before `.end` (D / Q / M card, pins named <instance>_<pin>, unconnected until
 * wired) plus the `.include` of its file. Returns {text, instance}.
 */
export function insertModelText(text, model, file) {
  const letter = MODEL_LETTER[model.kind], pins = MODEL_PINS[model.kind];
  if (!letter) throw new RangeError('This model kind cannot be inserted');
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (/^\s*\.end\s*$/i.test(lines[i])) { end = i; break; }
  if (end < 0) end = lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
  let n = 1; while (nameTaken(text, letter + n)) n++;
  const instance = letter + n, base = file.split('/').pop(), nodes = pins.map((p) => `${instance}_${p}`);
  if (model.kind === 'NMOS' || model.kind === 'PMOS') nodes.push(`${instance}_s`);   // bulk on the source
  const add = [];
  if (!hasInclude(text, base)) add.push(`.include "${base}"`);
  add.push([instance, ...nodes, model.name].join(' '));
  lines.splice(end, 0, ...add);
  return {text: lines.join('\n'), instance};
}
