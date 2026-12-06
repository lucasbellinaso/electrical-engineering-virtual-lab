// Pure helpers of the circuit editor's folder column (no DOM, no File System Access): which files are netlists / libraries, which
// subcircuits a text defines, the {name: text} map that `.include` / `.lib` read, and the text edit that places a subcircuit instance.
// The panel itself (folder-panel.js) reads the disk; everything decided here is tested in Node (tests/circuit-editor-folder.test.mjs).
import {splitTokens} from '../../assets/js/circuits/netlist-expand.js';

/** Files that are circuits: a click opens them in the editor. */
export const CIRCUIT_EXTENSIONS = Object.freeze(['cir', 'sp', 'spice', 'net', 'ckt', 'txt']);
/** Files that only hold definitions (models, subcircuits): a click lists what they define. */
export const LIBRARY_EXTENSIONS = Object.freeze(['lib', 'inc', 'mod', 'sub', 'subckt', 'lb']);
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
